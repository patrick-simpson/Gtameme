// Rivals: AI drivers in a race a player starts alone (game/race.ts). Dec 6 push, lane 5.
//
// Three to five made-up locals line up on the grid beside the player, each with a car and a way of driving:
//   cautious    brakes early, leaves room, never rams; a little slower on the straights
//   steady      the middle of the road
//   aggressive  brakes late, carries speed into corners, goes through rather than round
// They follow the route's checkpoints along the streets (the street graph's shortest way between each pair, polylines
// and all), at racing speed: a pure-pursuit line a little right of the middle, a speed plan from the next corners'
// angles and the car's own brakes. They are the town's ordinary cars under the bonnet (Vehicles, physics, walls,
// traffic, damage), so they crash like anybody: a car that is stuck backs out, and one that has made no headway for
// RECOVER_S seconds (wedged, flipped, in the harbour) is put back on the route where it last was, as a marshal would.
// Rubber band, within fair limits: a rival a long way ahead of the player eases off and one a long way behind tries a
// little harder, at most BAND of its own speeds; it never goes faster than its car can.
// Checkpoints count for a rival the way they do for a player (within the ring's reach, or clearly past it on the route),
// and its times run on the race's own clock, so the live order and the podium simply take them in. They are never
// written as records: a route's records stay the players' own times (net/race.ts hears only players' Done frames).
// In a shared town the rival cars are held cars (Vehicle.held, net/held.ts): the others are shown them (ten times a
// second, like any car a player's job is using) but only the racer's browser drives them.

import type { Game } from '../core/game';
import type { Vehicle } from '../core/api';
import type { VehicleKind } from '../ent/vehicleSpecs';
import { groundAt, type RoadEdge } from '../world/plan';
import { RNG, TAU, clamp } from '../core/util';
import type { Pt } from './script';
import { roads } from '../world/roadCond';

export type Style = 'cautious' | 'steady' | 'aggressive';

/** The racer record race.ts keeps for everyone in a race. */
export interface RivalRacer { id: number; name: string; slot: number; count: number; times: number[]; total: number; best: number; how: number }

/** Made-up locals. Never real people. */
const DRIVERS: { name: string; style: Style; kind: VehicleKind; color: number }[] = [
  { name: 'Dot Fenwick', style: 'cautious', kind: 'sedan', color: 0x3b5f8a },
  { name: 'Reverend Lugnut', style: 'aggressive', kind: 'muscle', color: 0x8c1c13 },
  { name: 'Marisol Vega', style: 'steady', kind: 'coupe', color: 0xe0b43a },
  { name: 'Big Toby Crane', style: 'aggressive', kind: 'muscle', color: 0x1f6f43 },
  { name: 'Priya Okafor', style: 'steady', kind: 'sports', color: 0xd8dde3 },
  { name: 'Gus "Grandpa" Hale', style: 'cautious', kind: 'coupe', color: 0x6b4a2e },
  { name: 'Skids McGraw', style: 'aggressive', kind: 'sports', color: 0xff6a13 },
  { name: 'Wren Dalloway', style: 'steady', kind: 'sedan', color: 0x5a2d6e },
  { name: 'Ollie Brine', style: 'cautious', kind: 'coupe', color: 0x2f8fa0 },
  { name: 'Lou "Late Apex" Park', style: 'aggressive', kind: 'coupe', color: 0x111418 },
];

/** Per style: share of top speed, corner speed factor, share of the brakes used, how close behind a car it brakes, lane offset. */
const STYLE: Record<Style, { top: number; corner: number; brake: number; follow: number; lane: number }> = {
  cautious: { top: 0.84, corner: 0.92, brake: 0.5, follow: 16, lane: 2.2 },
  steady: { top: 0.9, corner: 1.0, brake: 0.58, follow: 10, lane: 1.6 },
  aggressive: { top: 0.96, corner: 1.1, brake: 0.66, follow: 0, lane: 0.9 },
};

/** Rubber band: at most this share of a rival's own speeds, either way. */
const BAND = 0.07;
/** Gap (meters along the route) at which the band is at full stretch. */
const BAND_M = 260;
/** No headway for this long: put back on the route. */
const RECOVER_S = 4.5;
/** Below this health a car would burn (weapons.ts): a rival's is held here. */
const FLOOR = 24;
/** After the player is done (finished or out), the rivals still running get this long to finish. */
const LATE_S = 60;

interface Rival {
  r: RivalRacer;
  style: Style; kind: VehicleKind; color: number;
  v: Vehicle | null;
  /** Path cursor (segment index) and distance along the path. */
  seg: number; s: number;
  /** Lane offset now (it swings out to pass). */
  lane: number; passT: number;
  /** Reversing for this long, with this steer. */
  rev: number; revSteer: number;
  /** Slow for this long (pinned): back out. */
  slow: number;
  /** Best s and when it last grew. */
  bestS: number; bestAt: number;
  /** Seconds to the next look for cars ahead, and the speed to keep behind one (Infinity: clear). */
  lookT: number; behind: number;
  recovered: number; maxStuck: number;
  /** Last speed wanted (tests). */
  want: number;
  /** Where it was last put back (s), or -1. */
  backAt: number;
}

const wrap = (a: number): number => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

export class Rivals {
  private list: Rival[] = [];
  /** The route as one polyline: points, cumulative length; cpS[k]: s of checkpoint k (laps unrolled). */
  private px: number[] = []; private pz: number[] = []; private cum: number[] = [];
  private cpS: number[] = [];
  private cps: Pt[] = [];
  private clock = 0;
  private playerDoneAt = -1;
  /** The weather's share of the grip (rain, packed snow), as a driver can see it: corners and brakes are taken by it. */
  private grip = 1;
  /** Where the player stands on the grid (rivals take the other slots). */
  meSlot = 0;
  readonly stats = { races: 0, recovered: 0, finished: 0, retired: 0 };
  /** The last few places a marshal had to step in (tests): x, z, s, and what it was doing. */
  readonly backs: string[] = [];

  constructor(private readonly game: Game) {
    // A rival's car never burns (a hard crash is the marshal's, not the fire's): its health is held over the fire line
    // the moment a hit lands, before the fire code looks (ent/weapons.ts), as the derby's are.
    game.on('impact', (e) => {
      for (const o of [e.vehicle, e.other]) if (o && o.health < FLOOR && this.list.some((x) => x.v === o)) o.health = FLOOR;
    });
  }

  get count(): number { return this.list.length; }
  get racers(): RivalRacer[] { return this.list.map((x) => x.r); }
  nameOf(id: number): string | null { return this.list.find((x) => x.r.id === id)?.r.name ?? null; }
  posOf(id: number): Pt | null { const v = this.list.find((x) => x.r.id === id)?.v; return v ? { x: v.x, z: v.z } : null; }
  allDone(): boolean { return this.list.every((x) => x.r.how !== 0); }

  /**
   * A field of n rivals for a race: cps are the checkpoints in order (laps unrolled), start the marker, slot(k) a grid
   * place. The player takes slot meSlot; the rivals the rest, in order.
   */
  start(n: number, seed: number, start: Pt, cps: Pt[], slot: (k: number) => { x: number; z: number; h: number }): void {
    this.clear();
    if (n <= 0 || cps.length < 1) return;
    const rng = new RNG(seed);
    const pool = DRIVERS.slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    // At least one of each style when there are three or more.
    const field: typeof pool = [];
    for (const st of ['aggressive', 'steady', 'cautious'] as Style[]) { const d = pool.find((x) => x.style === st && !field.includes(x)); if (d && field.length < n) field.push(d); }
    for (const d of pool) if (field.length < n && !field.includes(d)) field.push(d);
    for (let i = field.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [field[i], field[j]] = [field[j], field[i]]; }
    // The player starts in the second row (third place) with three or more rivals: something to pass.
    this.meSlot = n >= 3 ? 2 : n;
    this.build(start, cps, slot(this.meSlot));
    this.clock = 0; this.playerDoneAt = -1;
    field.forEach((d, i) => {
      const k = i < this.meSlot ? i : i + 1, s = slot(k);
      const v = this.spawn(d.kind, s.x, s.z, s.h, d.color);
      const st = STYLE[d.style];
      this.list.push({
        r: { id: -1 - i, name: d.name, slot: k, count: 0, times: [], total: 0, best: 0, how: 0 },
        style: d.style, kind: d.kind, color: d.color, v,
        seg: 0, s: 0, lane: st.lane + (rng.next() - 0.5) * 0.8, passT: 0, rev: 0, revSteer: 0, slow: 0,
        bestS: 0, bestAt: 0, lookT: rng.next() * 0.2, behind: Infinity, recovered: 0, maxStuck: 0, want: 0, backAt: -1,
      });
    });
    this.stats.races++;
  }

  private spawn(kind: VehicleKind, x: number, z: number, h: number, color: number): Vehicle {
    const v = this.game.vehicles.spawn(kind, x, z, h, color);
    v.held = true; v.driver = 'ai';
    v.ctl.accel = 0; v.ctl.steer = 0; v.ctl.handbrake = true;
    return v;
  }

  /** The route's polyline: from the player's grid slot along the streets through every checkpoint. */
  private build(start: Pt, cps: Pt[], from: Pt): void {
    const px = [from.x], pz = [from.z];
    this.cpS = []; this.cps = cps;
    let prev: Pt = start;
    const add = (x: number, z: number): void => {
      const lx = px[px.length - 1], lz = pz[pz.length - 1];
      if (Math.hypot(x - lx, z - lz) < 0.5) return;
      px.push(x); pz.push(z);
    };
    const cpIdx: number[] = [];
    for (const c of cps) {
      for (const q of this.leg(prev, c)) add(q.x, q.z);
      add(c.x, c.z);
      cpIdx.push(px.length - 1);
      prev = c;
    }
    // A little run-out past the finish, straight on.
    const n = px.length;
    if (n >= 2) { const dx = px[n - 1] - px[n - 2], dz = pz[n - 1] - pz[n - 2], L = Math.hypot(dx, dz) || 1; add(px[n - 1] + dx / L * 60, pz[n - 1] + dz / L * 60); }
    const cum = [0];
    for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]));
    this.px = px; this.pz = pz; this.cum = cum;
    this.cpS = cpIdx.map((i) => cum[i]);
  }

  /** The streets between two checkpoints (points after a, up to b): the street graph's shortest way, either direction on one-way streets. */
  private leg(a: Pt, b: Pt): Pt[] {
    const plan = this.game.plan, sg = plan.streets;
    // Straight along one street (every old route's legs are), with only the old grid to go by: that is the way.
    if (!sg && (Math.abs(a.x - b.x) < 3 || Math.abs(a.z - b.z) < 3)) return [];
    const nodes = sg ? sg.nodes : plan.nodes, edges = sg ? sg.edges : plan.edges;
    const near = (p: Pt): number => { let bi = 0, bd = Infinity; for (let i = 0; i < nodes.length; i++) { const d = (nodes[i].x - p.x) ** 2 + (nodes[i].z - p.z) ** 2; if (d < bd) { bd = d; bi = i; } } return bd < 40 * 40 ? bi : -1; };
    const na = near(a), nb = near(b);
    if (na < 0 || nb < 0 || na === nb) return [];
    // A* over the open streets, both ways along every one.
    const N = nodes.length, T = nodes[nb];
    const g = new Float64Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), via = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const h = (i: number): number => Math.hypot(nodes[i].x - T.x, nodes[i].z - T.z);
    const open = [na]; g[na] = 0;
    while (open.length) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (g[open[k]] + h(open[k]) < g[open[bi]] + h(open[bi])) bi = k;
      const cur = open.splice(bi, 1)[0];
      if (cur === nb) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      for (const eid of nodes[cur].edges) {
        const e = edges[eid] as RoadEdge | undefined;
        if (!e || e.closed) continue;
        const nx = e.a === cur ? e.b : e.a;
        if (closed[nx]) continue;
        const ng = g[cur] + e.len;
        if (ng < g[nx]) { g[nx] = ng; came[nx] = cur; via[nx] = eid; open.push(nx); }
      }
    }
    if (came[nb] < 0) return [];
    const chain: number[] = [];
    for (let c = nb; c !== na && c >= 0; c = came[c]) chain.push(c);
    chain.reverse();
    const out: Pt[] = [];
    let at = na;
    for (const nx of chain) {
      const e = edges[via[nx]];
      const pts = sg ? sg.edgePts(e) : [nodes[e.a].x, nodes[e.a].z, nodes[e.b].x, nodes[e.b].z];
      const m = pts.length / 2, fwd = e.a === at;
      for (let k = 1; k < m; k++) { const q = fwd ? k : m - 1 - k; out.push({ x: pts[2 * q], z: pts[2 * q + 1] }); }
      at = nx;
    }
    // (The last point is the node at b, which the caller adds as the checkpoint itself.)
    out.pop();
    return out;
  }

  /** Hold every car on its grid place (the countdown). */
  hold(slot: (k: number) => { x: number; z: number; h: number }): void {
    for (const x of this.list) {
      const v = x.v;
      if (!v) continue;
      const s = slot(x.r.slot);
      v.x = s.x; v.z = s.z; v.h = s.h; v.vx = v.vy = v.vz = 0; v.yawRate = 0;
      v.ctl.accel = 0; v.ctl.steer = 0; v.ctl.handbrake = true;
    }
  }

  /** Where the player is along the route, by their checkpoints. */
  private playerS(count: number, x: number, z: number): number {
    if (count >= this.cpS.length) return this.cum[this.cum.length - 1];
    const c = this.cps[count], prev = count ? this.cpS[count - 1] : 0;
    return Math.max(prev, this.cpS[count] - Math.hypot(x - c.x, z - c.z));
  }

  /**
   * One frame of the race. rt: the race clock (ms). me: the player's checkpoints passed and where they are, done: they
   * have finished or are out. done(r, how, ms, lap) is race.ts's own bookkeeping.
   */
  update(dt: number, rt: number, me: { count: number; x: number; z: number; done: boolean }, lapCps: number, laps: number,
    done: (r: RivalRacer, how: number, ms: number, lap: number) => void): void {
    if (!this.list.length || dt <= 0) return;
    this.clock += dt;
    if (me.done && this.playerDoneAt < 0) this.playerDoneAt = this.clock;
    const pS = me.done ? -1 : this.playerS(me.count, me.x, me.z);
    // (The same factors as the car's tyres: ent/vehicle.ts. Black ice cannot be seen; a rival finds it as a player does.)
    const sky = this.game.sky as { wet?: number; slick?: number } | undefined;
    this.grip = (1 - 0.22 * Math.max(sky?.wet ?? 0, roads.wet)) * (1 - 0.5 * (sky?.slick ?? 0));
    for (const x of this.list) {
      if (x.r.how) { this.coast(x); continue; }
      if (this.playerDoneAt >= 0 && this.clock - this.playerDoneAt > LATE_S) { done(x.r, 2, 0, 0); this.stats.retired++; this.coast(x); continue; }
      let v = x.v;
      // Taken by the player, or gone: out.
      if (v && v.driver === 'player') { x.v = null; v.held = false; done(x.r, 2, 0, 0); this.stats.retired++; continue; }
      if (!v || v.removed || v.sunk || v.wreck) { v = this.recover(x, true); if (!v) continue; }
      if (v.health < FLOOR) v.health = FLOOR;
      this.track(x, v);
      // Checkpoints: within the ring's reach, or clearly past it along the route.
      while (x.r.count < this.cpS.length) {
        const k = x.r.count, c = this.cps[k];
        if (Math.hypot(v.x - c.x, v.z - c.z) > 13 && x.s < this.cpS[k] + 8) break;
        x.r.count++;
        x.r.times[k] = Math.round(rt);
      }
      if (x.r.count >= this.cpS.length) {
        let best = 0;
        for (let l = 0; l < laps; l++) { const t = x.r.times[(l + 1) * lapCps - 1] - (l ? x.r.times[l * lapCps - 1] : 0); if (t > 0 && (!best || t < best)) best = t; }
        done(x.r, 1, Math.round(rt), best);
        this.stats.finished++;
        this.coast(x);
        continue;
      }
      // No headway: put back on the route.
      if (x.s > x.bestS + 4) { x.bestS = x.s; x.bestAt = this.clock; }
      const stuck = this.clock - x.bestAt;
      x.maxStuck = Math.max(x.maxStuck, stuck);
      if (stuck > RECOVER_S) { v = this.recover(x, false); if (!v) continue; }
      const gap = pS < 0 ? 0 : x.s - pS;
      this.drive(x, v, dt, 1 - clamp(gap / BAND_M, -1, 1) * BAND);
    }
  }

  /** Move the path cursor along with the car (never backwards more than a little). */
  private track(x: Rival, v: Vehicle): void {
    const px = this.px, pz = this.pz, cum = this.cum, last = px.length - 2;
    let bestD = Infinity, bestSeg = x.seg, bestT = 0;
    for (let i = Math.max(0, x.seg - 1); i <= Math.min(last, x.seg + 6); i++) {
      const ax = px[i], az = pz[i], bx = px[i + 1], bz = pz[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = clamp(((v.x - ax) * dx + (v.z - az) * dz) / L2, 0, 1), qx = ax + dx * t, qz = az + dz * t, d = (v.x - qx) ** 2 + (v.z - qz) ** 2;
      if (d < bestD - 0.01) { bestD = d; bestSeg = i; bestT = t; }
    }
    x.seg = bestSeg;
    x.s = cum[bestSeg] + bestT * (cum[bestSeg + 1] - cum[bestSeg]);
  }

  /** Point and heading at distance s along the route. */
  private at(s: number): { x: number; z: number; dx: number; dz: number; i: number } {
    const cum = this.cum, n = cum.length;
    s = clamp(s, 0, cum[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const L = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / L;
    const dx = (this.px[hi] - this.px[lo]) / L, dz = (this.pz[hi] - this.pz[lo]) / L;
    return { x: this.px[lo] + (this.px[hi] - this.px[lo]) * t, z: this.pz[lo] + (this.pz[hi] - this.pz[lo]) * t, dx, dz, i: lo };
  }

  private drive(x: Rival, v: Vehicle, dt: number, band: number): void {
    const st = STYLE[x.style], c = v.ctl, sp = v.speed, spec = v.spec;
    if (x.rev > 0) {
      x.rev -= dt;
      c.accel = -0.9; c.steer = x.revSteer; c.handbrake = false;
      return;
    }
    // Pinned (pushing, going nowhere): back out, steering away from where it wants to go.
    if (Math.abs(sp) < 1.2) x.slow += dt; else x.slow = Math.max(0, x.slow - dt * 2);
    // Cars ahead: brake behind (cautious, steady) or swing out and pass.
    if ((x.lookT -= dt) <= 0) { x.lookT = 0.15; this.look(x, v, st.follow); }
    if (x.passT > 0) x.passT -= dt;
    const lane = x.passT > 0 ? x.lane - 3.6 : x.lane;
    const look = 7 + Math.max(0, sp) * 0.55;
    const p = this.at(x.s + look);
    const tx = p.x + -p.dz * lane, tz = p.z + p.dx * lane;
    const want = Math.atan2(tx - v.x, tz - v.z), diff = wrap(want - v.h);
    if (x.slow > 1.3) {
      x.slow = 0;
      x.rev = 1.1;
      x.revSteer = diff > 0 ? 1 : -1;
      return;
    }
    // A long way off its heading (spun, knocked round): slow, full lock.
    const gain = 2.6 / (1 + Math.max(0, sp) / 22);
    c.steer = clamp(-diff * gain, -1, 1);
    // Speed: the top this car and style allow, and no faster than it can still brake for each corner ahead.
    const vmax = spec.topSpeed * st.top * band;
    const dec = spec.brake * st.brake * this.grip;
    let target = vmax;
    const end = x.s + Math.max(40, sp * sp / (2 * dec) + 25);
    for (let i = x.seg + 1; i < this.px.length - 1 && this.cum[i] < end; i++) {
      const ax = this.px[i] - this.px[i - 1], az = this.pz[i] - this.pz[i - 1], bx = this.px[i + 1] - this.px[i], bz = this.pz[i + 1] - this.pz[i];
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const th = Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1));
      if (th < 0.12) continue;
      const vc = Math.sqrt(spec.grip * this.grip * 1.05 * (17 / Math.tan(Math.min(th, 2.6) / 2))) * st.corner * band;
      const d = Math.max(0, this.cum[i] - x.s - 3);
      target = Math.min(target, Math.sqrt(vc * vc + 2 * dec * d));
    }
    if (Math.abs(diff) > 0.9) target = Math.min(target, 8);
    target = Math.min(target, x.behind);
    x.want = target;
    const dv = target - sp;
    c.handbrake = false;
    c.accel = dv > 0 ? Math.min(1, dv * 0.5 + 0.35) : dv < -0.6 && sp > 0.5 ? Math.max(-1, dv * 0.35) : 0;
  }

  /** The nearest car in the lane ahead: keep behind it, or swing out round it. */
  private look(x: Rival, v: Vehicle, follow: number): void {
    x.behind = Infinity;
    const sh = Math.sin(v.h), ch = Math.cos(v.h), reach = 8 + Math.max(0, v.speed) * 1.1;
    let near: Vehicle | null = null, nd = Infinity;
    for (const o of this.game.vehicles.list) {
      if (o === v || o.removed || o.sunk) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const fwd = dx * sh + dz * ch, lat = dx * ch - dz * sh;
      if (fwd < 2 || fwd > reach || Math.abs(lat) > 2.4) continue;
      if (fwd < nd) { nd = fwd; near = o; }
    }
    if (!near) return;
    const os = Math.max(0, near.vx * sh + near.vz * ch);
    if (os > v.speed - 1) return;
    // Swing out and pass; the careful ones also ease off while they do.
    x.passT = 1.6;
    if (follow > 0 && nd < follow) x.behind = Math.max(os + 2, 6);
  }

  /** Done: roll on and stop. */
  private coast(x: Rival): void {
    const v = x.v;
    if (!v || v.removed) return;
    v.ctl.steer = 0;
    v.ctl.accel = v.speed > 0.5 ? -0.35 : 0;
    v.ctl.handbrake = v.speed < 0.5;
  }

  /**
   * Back on the route where it was last making headway, at rest; a fresh car if the old one is gone. The marshal puts it
   * on the first clear stretch from there on (whatever pinned it may still be there): no car within 6 m, no wall.
   */
  private recover(x: Rival, fresh: boolean): Vehicle | null {
    if (x.v) { const v = x.v; this.backs.push(`${x.r.name.slice(0, 6)} ${v.x.toFixed(0)},${v.z.toFixed(0)} s${x.bestS.toFixed(0)}${fresh ? (v.removed ? ' removed' : v.sunk ? ' sunk' : v.wreck ? ' wreck' : '') : ''}`); if (this.backs.length > 12) this.backs.shift(); }
    const list = this.game.vehicles.list, col = this.game.col;
    let p = this.at(Math.max(0, x.bestS - 2));
    // (Pinned again where it was last put back: past the trouble this time.)
    const again = x.backAt >= 0 && Math.abs(x.bestS - x.backAt) < 15;
    for (const ds of again ? [10, 18, 26, 34] : [-2, 8, 16, 24, 32, -12]) {
      const q = this.at(Math.max(0, x.bestS + ds));
      const lane = x.lane * 0.5, qx = q.x - q.dz * lane, qz = q.z + q.dx * lane;
      if (col.pointBlocked(qx, qz, groundAt(qx, qz) + 0.7)) continue;
      if (list.some((o) => o !== x.v && !o.removed && Math.abs(o.x - qx) < 6 && Math.abs(o.z - qz) < 6)) continue;
      p = { ...q, x: qx, z: qz };
      break;
    }
    const h = Math.atan2(p.dx, p.dz);
    let v = x.v;
    if (fresh || !v || v.removed) {
      if (v && !v.removed) { v.held = false; this.game.vehicles.remove(v); }
      v = this.spawn(x.kind, p.x, p.z, h, x.color);
      x.v = v;
    }
    v.x = p.x; v.z = p.z; v.h = h; v.vx = v.vy = v.vz = 0; v.yawRate = 0; v.pitch = 0; v.roll = 0;
    v.y = Math.max(groundAt(p.x, p.z), 0);
    (this.game.vehicles as unknown as { wake?: (v: Vehicle) => void }).wake?.(v);
    if (v.health < 40) v.health = 40;
    x.bestAt = this.clock; x.bestS = Math.max(x.bestS, this.cum[p.i] ?? 0); x.backAt = x.bestS; x.slow = 0; x.rev = 0; x.passT = 0;
    x.seg = Math.max(0, p.i - 1);
    x.recovered++; this.stats.recovered++;
    return v;
  }

  /** Every rival car off the street. */
  clear(): void {
    for (const x of this.list) if (x.v && !x.v.removed) {
      x.v.held = false;
      if (this.game.player.vehicle === x.v) continue;
      this.game.vehicles.remove(x.v);
    }
    this.list = [];
  }

  /** For the tests: each rival's car. */
  cars(): { id: number; name: string; how: number; v: Vehicle | null }[] { return this.list.map((x) => ({ id: x.r.id, name: x.r.name, how: x.r.how, v: x.v })); }

  /** For the tests. */
  info(): Record<string, unknown>[] {
    return this.list.map((x) => ({
      id: x.r.id, name: x.r.name, style: x.style, kind: x.kind, count: x.r.count, how: x.r.how, total: x.r.total,
      s: Math.round(x.s), x: x.v ? +x.v.x.toFixed(1) : null, z: x.v ? +x.v.z.toFixed(1) : null, speed: x.v ? +x.v.speed.toFixed(1) : 0,
      recovered: x.recovered, maxStuck: +x.maxStuck.toFixed(1), want: +x.want.toFixed(1), behind: x.behind < 99 ? +x.behind.toFixed(1) : null, pass: x.passT > 0, rev: x.rev > 0,
      ctl: x.v ? `${x.v.ctl.accel.toFixed(2)}/${x.v.ctl.steer.toFixed(2)}${x.v.ctl.handbrake ? 'H' : ''} slip${x.v.slip.toFixed(2)}` : '',
    }));
  }
  /** Route length, meters (tests). */
  get length(): number { return this.cum.length ? this.cum[this.cum.length - 1] : 0; }
}
