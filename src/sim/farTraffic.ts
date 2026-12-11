// Far traffic (open items V2, Dec 11): cars all the way down the street.
//
// The real traffic (traffic.ts, streetTraffic.ts) lives within 185 m of a player and the mainland's kerb cars within 300 m.
// The town's long streets are seen far past that, and looked empty beyond. This draws what is out there: cars moving along
// the lanes and standing at the kerbs, as the far level of their kind in the vehicle code's own draw calls (Vehicles.farPut),
// with no physics and no driver. Nothing here is sent over the network: it is decoration, laid out from the shared signal
// clock and fixed seeds, so every browser in a town sees about the same.
//
// Moving cars run on chains: streets joined end to end where one carries straight on into the next (Main St from end to end,
// an island avenue), so a car drives the whole length in view instead of vanishing at every corner. A car follows the one ahead
// in its lane, stops for red lights, and at the chain's end shrinks away into the junction and comes back at the start.
// Where the simulated ring begins they hand over: a far car driving into it becomes a real car where it is (when the budget
// allows; otherwise it shrinks away over 12 m), and a real car driving out of it becomes a far car where it was, with its kind
// and paint (Traffic.onFar). Kerb cars past the parking radius are the same places, kinds and paints progress.ts parks.

import type { Game } from '../core/game';
import type { Vehicle } from '../core/api';
import { RNG, clamp } from '../core/util';
import type { RoadEdge, RoadNode } from '../world/plan';
import { groundAt, setGroundHint, streetSurface } from '../world/plan';
import type { StreetGraph } from '../world/streets';
import { SPECS, type VehicleKind } from '../ent/vehicleSpecs';
import type { FarPut } from '../ent/vehicle';
import { season } from '../world/season';
import { VISITOR_PAINT } from '../world/seasonData';
import { railOff } from './streetTraffic';
import type { Traffic } from './traffic';

/** A mainland kerb place as progress.ts keeps it (its Parked). */
export interface FarKerb { x: number; z: number; h: number; kind: VehicleKind; tint: number; edge: number; v: Vehicle | null; roll: number }
/** progress.ts fills this in: its kerb places, the share of them that are parked, and the street graph's edges (closed or not). */
export const farKerbs: { list: readonly FarKerb[]; share: number; edges: readonly RoadEdge[] } = { list: [], share: 0, edges: [] };

/** Cell size of the buildings grid for the view test, meters. */
const OCC = 4;
/** Sample spacing along a chain, meters. */
const STEP = 4;
/** Beyond each chain's far end: cars out of sight between leaving at the end and coming back at the start. */
const HID = 60;
/** Within this of a player no far car shows (the simulated ring is 185); from FULL out they are full size. */
const R_IN = 172, R_FULL = 184;
/** Kerb cars: progress.ts parks within 300 m (and takes them away past 380): far ones from here out where none stands. */
const KERB_IN = 285;
/** How far out the far cars go, by preset (the cars are drawn to 0.7 x drawDist: 770 / 560 / 364). */
const RANGE: Record<string, number> = { high: 700, medium: 520, low: 330 };
/** Kerb cars by preset (none on phones: their parked radius already reaches most of what they draw). */
const KERB_RANGE: Record<string, number> = { high: 700, medium: 520, low: 0 };

interface Seg { e: RoadEdge; s0: number; fwd: boolean }
interface Stop { s: number; node: RoadNode; e: RoadEdge }
interface FarCar {
  s: number; v: number; mul: number; lane: number; off: number;
  kind: VehicleKind; color: number; keep: number; on: boolean;
  /** Index of the next stop line ahead; braking (for the lamps); was outside the simulated ring last frame. */
  stop: number; brake: boolean; out: boolean;
  /** Seen past the buildings when last asked (occluded()), and on which frame that was. */
  vis: boolean; visF: number;
}
interface Chain {
  id: number; segs: Seg[]; len: number;
  px: Float32Array; pz: Float32Array; tx: Float32Array; tz: Float32Array; py: Float32Array; seg: Uint16Array;
  /** Travel allowed forward (a chain's own sense) and backward. */
  ok: [boolean, boolean];
  stops: [Stop[], Stop[]];
  x0: number; z0: number; x1: number; z1: number;
  /** Meters per car per lane, and the cars when the chain is near enough to run: [direction][lane]. */
  gap: number;
  cars: [FarCar[][], FarCar[][]] | null;
  main: boolean;
}

const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lanesOf = (e: RoadEdge): number => Math.max(1, e.lanes);

/** Cruising speed on an edge, m/s (the rail and grid drivers' middles). */
function speedOf(e: RoadEdge, main: boolean): number {
  if (!main) return e.lanes === 2 ? 11 : 9.5;
  const k = e.kind;
  return k === 'highway' ? 23 : k === 'ramp' ? 14 : k === 'arterial' || k === 'bridge' ? 12.5 : 9.5;
}
/** Meters of lane per car at full density. */
function gapOf(e: RoadEdge, main: boolean): number {
  if (!main) return e.deck ? 90 : e.lanes === 2 ? 95 : 170;
  const k = e.kind;
  return e.deck ? 90 : k === 'highway' ? 150 : k === 'ramp' ? 220 : k === 'arterial' || k === 'bridge' ? 70 : 170;
}

export class FarTraffic {
  readonly stats = { chains: 0, active: 0, cars: 0, drawn: 0, kerbs: 0, handIn: 0, handOut: 0, refused: 0, shrunk: 0, ms: 0 };
  private chains: Chain[] = [];
  /** Edge id -> chain index (-1 none). */
  private chainOf: Int32Array = new Int32Array(0);
  private readonly G: StreetGraph | null;
  private readonly range: number;
  private readonly kerbRange: number;
  private sig = '';
  private sigT = 0;
  /** Kerb places' poses, worked out the first time each is drawn: y, pitch, roll (NaN = not yet). */
  private kerbPose = new Float32Array(0);
  private readonly anchors: { x: number; z: number }[] = [];
  enabled = true;
  private noMove = false;
  private frame = 0;
  /** Kerb places seen past the buildings: 0 not asked yet, 1 hidden, 2 seen. */
  private kerbVis = new Uint8Array(0);
  /**
   * Where the mainland's buildings stand, for the view test: a grid of OCC m cells, 1 where a building lot (streets.ts lots,
   * each pulled in a little so a car glimpsed past a corner is not lost) covers the cell's middle.
   */
  private occ: Uint8Array | null = null;
  private occX = 0; private occZ = 0; private occW = 0; private occH = 0;

  constructor(private readonly game: Game, private readonly traffic: Traffic) {
    this.G = game.plan.streets ?? null;
    const q = game.quality.name, url = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    const forced = url?.get('far');
    this.range = forced === '0' ? 0 : RANGE[q] ?? 520;
    this.kerbRange = forced === '0' ? 0 : KERB_RANGE[q] ?? 0;
    // Probes for measuring: ?farx=nokerb (no far kerb cars), nomove (no moving ones), noocc (no test against the buildings).
    const x = url?.get('farx') ?? '';
    if (x.includes('nokerb')) this.kerbRange = 0;
    this.noMove = x.includes('nomove');
    if (!this.G || this.range <= 0) { this.enabled = false; return; }
    if (!x.includes('noocc')) this.buildOcc();
    traffic.onFar = (v) => this.fromSim(v);
    game.vehicles.farSource = (put) => this.draw(put);
    this.build();
  }

  // ── Chains ────────────────────────────────────────────────────────────────

  /** Which edges are open, as a string: the chains are rebuilt when it changes (a stage opened, the bridge finished). */
  private openSig(): string {
    const G = this.G!;
    let s = '', n = 0, h = 0;
    for (const e of G.edges) { if (!e.closed) { n++; h = (h * 31 + e.id) | 0; } }
    s = `${n}:${h}`;
    return s;
  }

  private usable(e: RoadEdge): boolean {
    const plan = this.game.plan;
    if (e.closed) return false;
    // The island plan's own bridge edge: the street graph's deck edge is the same bridge.
    if (e.id < this.G!.isle.edges && e.id === plan.bridgeEdge) return false;
    return e.len > 8;
  }

  private build(): void {
    const G = this.G!;
    this.sig = this.openSig();
    this.chains = [];
    this.chainOf = new Int32Array(G.edges.length).fill(-1);
    const used = new Uint8Array(G.edges.length);
    // Outward unit direction of e at node n.
    const outDir = (e: RoadEdge, n: number): [number, number] => {
      const atA = e.a === n, p = G.pointAt(e, atA ? Math.min(4, e.len * 0.5) : Math.max(0, e.len - 4));
      return atA ? [p.dx, p.dz] : [-p.dx, -p.dz];
    };
    // The street that carries straight on from e at node n: nearly opposite directions, same kind of street.
    const straight = (e: RoadEdge, n: number): RoadEdge | null => {
      const node = G.nodes[n];
      if (node.control === 'roundabout' || node.edges.length > 4) return null;
      const [ix, iz] = outDir(e, n);
      let best: RoadEdge | null = null, bd = 0.9;
      for (const id of node.edges) {
        const c = G.edges[id];
        // (The same number of lanes: a lane's cars keep their lane the length of the chain.)
        if (c === e || !this.usable(c) || !!c.oneWay !== !!e.oneWay || (c.kind === 'ramp') !== (e.kind === 'ramp') || lanesOf(c) !== lanesOf(e)) continue;
        // One-way streets only join head to tail.
        if (e.oneWay && (e.b === n) === (c.b === n)) continue;
        const [ox, oz] = outDir(c, n), dot = ix * ox + iz * oz;
        if (dot > -bd) continue;
        bd = -dot; best = c;
      }
      return best && bd > 0.9 ? best : null;
    };
    for (const e0 of G.edges) {
      if (used[e0.id] || !this.usable(e0)) continue;
      // Grow both ways from e0: list of [edge, node it is entered from].
      used[e0.id] = 1;
      const list: { e: RoadEdge; from: number }[] = [{ e: e0, from: e0.a }];
      for (let end = e0.b, cur = e0; ;) {
        const c = straight(cur, end);
        if (!c || used[c.id] || straight(c, end) !== cur) break;
        used[c.id] = 1; list.push({ e: c, from: end }); end = G.other(c, end); cur = c;
        if (list.length > 200) break;
      }
      for (let end = e0.a, cur = e0; ;) {
        const c = straight(cur, end);
        if (!c || used[c.id] || straight(c, end) !== cur) break;
        used[c.id] = 1; list.unshift({ e: c, from: G.other(c, end) }); end = G.other(c, end); cur = c;
        if (list.length > 200) break;
      }
      this.addChain(list);
    }
    this.stats.chains = this.chains.length;
  }

  private addChain(list: { e: RoadEdge; from: number }[]): void {
    const G = this.G!, plan = this.game.plan, S = streetSurface();
    const segs: Seg[] = [];
    let len = 0;
    for (const { e, from } of list) { segs.push({ e, s0: len, fwd: e.a === from }); len += e.len; }
    const n = Math.max(2, Math.ceil(len / STEP) + 1);
    const px = new Float32Array(n), pz = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n), py = new Float32Array(n), sg = new Uint16Array(n);
    let k = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const s = Math.min(i * STEP, len);
      while (k < segs.length - 1 && s > segs[k].s0 + segs[k].e.len) k++;
      const sgm = segs[k], ls = clamp(s - sgm.s0, 0, sgm.e.len), es = sgm.fwd ? ls : sgm.e.len - ls;
      const p = G.pointAt(sgm.e, es);
      px[i] = p.x; pz[i] = p.z; tx[i] = sgm.fwd ? p.dx : -p.dx; tz[i] = sgm.fwd ? p.dz : -p.dz; sg[i] = k;
      // On an overpass the ground under the point is the road below unless asked for the upper one (as seat() does).
      const main = sgm.e.id >= G.isle.edges;
      if (main && S) setGroundHint(S.flat(p.x, p.z) + S.liftAt(sgm.e, es) + 0.3);
      py[i] = groundAt(p.x, p.z);
      if (main && S) setGroundHint();
      x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z);
    }
    const ok: [boolean, boolean] = [segs.every((q) => !q.e.oneWay || q.fwd), segs.every((q) => !q.e.oneWay || !q.fwd)];
    // Stop lines at signals: forward, at the node at the end of each seg; backward, at the node at the start of each.
    const stops: [Stop[], Stop[]] = [[], []];
    for (let i = 0; i < segs.length; i++) {
      const q = segs[i], endN = G.nodes[q.fwd ? q.e.b : q.e.a], startN = G.nodes[q.fwd ? q.e.a : q.e.b];
      if (this.signalled(endN)) stops[0].push({ s: q.s0 + q.e.len - this.back(endN, q.e), node: endN, e: q.e });
      if (this.signalled(startN)) stops[1].push({ s: len - q.s0 - this.back(startN, q.e), node: startN, e: q.e });
    }
    stops[1].sort((a, b) => a.s - b.s);
    let gap = Infinity;
    const main = segs[0].e.id >= G.isle.edges;
    for (const q of segs) gap = Math.min(gap, gapOf(q.e, main));
    const c: Chain = { id: this.chains.length, segs, len, px, pz, tx, tz, py, seg: sg, ok, stops, x0, z0, x1, z1, gap, cars: null, main };
    for (const q of segs) this.chainOf[q.e.id] = c.id;
    this.chains.push(c);
    void plan;
  }

  private signalled(n: RoadNode): boolean {
    return n.control === 'signal';
  }

  /** Node centre back to where a stopped car's middle is. */
  private back(n: RoadNode, e: RoadEdge): number {
    const island = n.id < this.G!.isle.nodes;
    return (island ? (e.horiz ? n.hx : n.hz) + 5.6 : n.hx + 6.8) + 2.4;
  }

  /** The light a car arriving at stop `st` sees. */
  private light(st: Stop): 'green' | 'yellow' | 'red' {
    if (st.node.id < this.G!.isle.nodes) return this.game.world.signal(st.node.id, st.e.horiz);
    const r = this.traffic.rails;
    return r ? r.lightFor(st.e, st.node.id) : 'green';
  }

  /** Fill a chain with cars from the shared clock and fixed dice: where they would be had they driven at an even speed. */
  private start(c: Chain): void {
    const g = this.game, T = g.signalTime, dens = clamp(g.quality.density, 0.4, 1);
    const cars: [FarCar[][], FarCar[][]] = [[], []];
    for (let dir = 0; dir < 2; dir++) {
      if (!c.ok[dir]) continue;
      let nl = 1;
      for (const q of c.segs) nl = Math.max(nl, lanesOf(q.e));
      const loop = c.len + HID;
      for (let l = 0; l < nl; l++) {
        const rng = new RNG(((c.segs[0].e.id + 1) * 7919 + dir * 131 + l * 17 + 3) >>> 0);
        const lane: FarCar[] = [];
        const N = Math.max(1, Math.round((loop * dens) / c.gap));
        const sp = speedOf(c.segs[0].e, c.main), base = (T * sp) % loop;
        for (let j = 0; j < N; j++) {
          const u = ((j + rng.range(-0.3, 0.3)) * loop) / N;
          const s = ((u + base) % loop + loop) % loop - HID;
          lane.push(this.newCar(c, dir, l, s, sp, rng));
        }
        lane.sort((a, b) => b.s - a.s);
        cars[dir].push(lane);
      }
    }
    c.cars = cars;
    this.syncStops(c);
  }

  private newCar(c: Chain, dir: number, l: number, s: number, sp: number, rng: RNG): FarCar {
    const S = clamp(dir === 0 ? s : c.len - s, 0, c.len), i = Math.min(c.px.length - 1, Math.round(S / STEP));
    const plan = this.game.plan, d = plan.districtAt(c.px[i], c.pz[i]);
    const kind = this.traffic.kindFor(d, false, c.main, rng);
    const ph = season.phase, vis = (ph === 'summer' || ph === 'fall') && (kind === 'sedan' || kind === 'hatch' || kind === 'van' || kind === 'coupe') && rng.chance(ph === 'summer' ? 0.34 : 0.22);
    const cols = SPECS[kind].colors, color = kind === 'cmax' ? cols[0] : vis ? VISITOR_PAINT[rng.int(0, VISITOR_PAINT.length - 1)] : cols[Math.floor(rng.next() * cols.length)];
    const mul = rng.range(0.9, 1.1), e = c.segs[c.seg[i]].e;
    // (out: false until it is first seen outside the simulated ring, so cars laid out inside it are not handed over.)
    return { s, v: sp * mul, mul, lane: l, off: railOff(e, Math.min(l, lanesOf(e) - 1)), kind, color, keep: rng.next(), on: true, stop: 0, brake: false, out: false, vis: true, visF: -99 };
  }

  /** Each car's next stop line. */
  private syncStops(c: Chain): void {
    if (!c.cars) return;
    for (let dir = 0; dir < 2; dir++) for (const lane of c.cars[dir]) for (const car of lane) {
      const st = c.stops[dir];
      let k = 0;
      while (k < st.length && st[k].s < car.s - 1) k++;
      car.stop = k;
    }
  }

  // ── What the buildings hide ─────────────────────────────────────────────────

  private buildOcc(): void {
    const lots = this.G!.lots;
    if (!lots.length) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const l of lots) { const r = Math.max(l.w, l.d); x0 = Math.min(x0, l.cx - r); z0 = Math.min(z0, l.cz - r); x1 = Math.max(x1, l.cx + r); z1 = Math.max(z1, l.cz + r); }
    const W = Math.ceil((x1 - x0) / OCC) + 1, H = Math.ceil((z1 - z0) / OCC) + 1, g = new Uint8Array(W * H);
    for (const l of lots) {
      const fx = Math.sin(l.h), fz = Math.cos(l.h), hw = l.w / 2 - 3, hd = l.d / 2 - 3;
      if (hw <= 0 || hd <= 0) continue;
      const r = Math.hypot(hw, hd);
      const i0 = Math.max(0, Math.floor((l.cx - r - x0) / OCC)), i1 = Math.min(W - 1, Math.ceil((l.cx + r - x0) / OCC));
      const j0 = Math.max(0, Math.floor((l.cz - r - z0) / OCC)), j1 = Math.min(H - 1, Math.ceil((l.cz + r - z0) / OCC));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * OCC - l.cx, pz = z0 + (j + 0.5) * OCC - l.cz;
        if (Math.abs(px * fx + pz * fz) <= hd && Math.abs(px * fz - pz * fx) <= hw) g[j * W + i] = 1;
      }
    }
    this.occ = g; this.occX = x0; this.occZ = z0; this.occW = W; this.occH = H;
  }

  /** Is the straight line from the eye (ax, az) to a car at (bx, bz) through a building? (Not the eye's 10 m, nor the car's 16.) */
  private occluded(ax: number, az: number, bx: number, bz: number): boolean {
    const g = this.occ!, W = this.occW, H = this.occH, dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 40) return false;
    const n = Math.floor((L - 26) / (OCC * 0.75)), sx = dx / L, sz = dz / L, st = (L - 26) / Math.max(1, n);
    for (let k = 0; k <= n; k++) {
      const t = 10 + k * st, i = Math.floor((ax + sx * t - this.occX) / OCC), j = Math.floor((az + sz * t - this.occZ) / OCC);
      if (i >= 0 && j >= 0 && i < W && j < H && g[j * W + i]) return true;
    }
    return false;
  }

  // ── Every frame ─────────────────────────────────────────────────────────────

  update(dt: number): void {
    if (!this.enabled) return;
    const t0 = performance.now(), g = this.game;
    if ((this.sigT -= dt) <= 0) {
      this.sigT = 1;
      const s = this.openSig();
      if (s !== this.sig) this.build();
    }
    const cam = g.camera.position, R = this.range + 150;
    // Where the simulated rings are: this player, and every other player a host keeps cars round.
    const an = this.anchors;
    an.length = 0;
    an.push({ x: g.player.x, z: g.player.z });
    for (const a of this.traffic.extra) an.push(a);
    let active = 0, cars = 0;
    const night = g.sky.night, keep = 1 - 0.45 * night;
    for (const c of this.chains) {
      const near = cam.x > c.x0 - R && cam.x < c.x1 + R && cam.z > c.z0 - R && cam.z < c.z1 + R;
      if (!near) { c.cars = null; continue; }
      if (!c.cars) this.start(c);
      active++;
      for (let dir = 0; dir < 2; dir++) for (const lane of c.cars![dir]) { this.drive(c, dir, lane, dt, keep); cars += lane.length; }
    }
    this.stats.active = active; this.stats.cars = cars;
    this.stats.ms = performance.now() - t0;
  }

  /** One lane of one direction of a chain, front car first. */
  private drive(c: Chain, dir: number, lane: FarCar[], dt: number, keep: number): void {
    const stops = c.stops[dir], loop = c.len + HID;
    let lead: FarCar | null = null;
    for (let i = 0; i < lane.length; i++) {
      const car = lane[i];
      const S = clamp(dir === 0 ? car.s : c.len - car.s, 0, c.len), si = Math.min(c.seg.length - 1, (S / STEP) | 0);
      const e = c.segs[c.seg[si]].e;
      let want = speedOf(e, c.main) * car.mul;
      // The light ahead: stop at the line unless too close to stop for a yellow.
      while (car.stop < stops.length && stops[car.stop].s < car.s - 1) car.stop++;
      if (car.stop < stops.length) {
        const st = stops[car.stop], d = st.s - car.s;
        if (d < 70) {
          const l = this.light(st);
          if (l === 'red' || (l === 'yellow' && d > 12)) want = Math.min(want, Math.sqrt(Math.max(0, 2 * 3.5 * Math.max(0, d - 0.5))));
        }
      }
      if (lead && lead.on) {
        const gap = lead.s - car.s - 7;
        want = Math.min(want, Math.sqrt(Math.max(0, 2 * 4 * Math.max(0, gap)) + lead.v * lead.v * 0.8));
        if (gap < 0) want = 0;
      }
      const v0 = car.v;
      car.v = want > car.v ? Math.min(want, car.v + 2.6 * dt) : Math.max(want, car.v - 7 * dt);
      car.brake = car.v < v0 - 0.02 || (car.v < 0.3 && want < 0.3);
      car.s += car.v * dt;
      if (car.on) lead = car;
    }
    // Off the far end: back round to the start, behind the last car (and on or off with the hour).
    while (lane.length > 0 && lane[0].s > c.len + 2) {
      const car = lane.shift()!, last = lane.length ? lane[lane.length - 1].s : car.s - loop;
      car.s = Math.min(car.s - loop, last - 9);
      car.stop = 0;
      car.on = car.keep < keep;
      lane.push(car);
    }
  }

  // ── Handing over with the simulation ─────────────────────────────────────────

  /** A real car driving out of the simulated ring (Traffic.onFar, just before it goes): a far car where it was. */
  private fromSim(v: Vehicle): void {
    if (!this.enabled) return;
    const G = this.G!, chainOf = this.chainOf;
    const near = G.nearestEdge(v.x, v.z, (e) => chainOf[e.id] >= 0);
    const e = near.edge;
    if (chainOf[e.id] < 0 || near.d > e.hw + 2) return;
    const c = this.chains[chainOf[e.id]];
    if (!c.cars) return;
    const sg = c.segs.find((q) => q.e === e)!;
    const S = sg.fwd ? sg.s0 + near.s : sg.s0 + e.len - near.s;
    const i = Math.min(c.px.length - 1, Math.round(S / STEP));
    const fx = c.tx[i], fz = c.tz[i], dot = Math.sin(v.h) * fx + Math.cos(v.h) * fz, dir = dot >= 0 ? 0 : 1;
    if (!c.ok[dir]) return;
    const sx = dir === 0 ? fx : -fx, sz = dir === 0 ? fz : -fz;
    const lat = -(v.x - c.px[i]) * sz + (v.z - c.pz[i]) * sx;
    const lanes = c.cars[dir];
    let l = 0;
    for (let k = 1; k < Math.min(lanes.length, lanesOf(e)); k++) if (Math.abs(lat - railOff(e, k)) < Math.abs(lat - railOff(e, l))) l = k;
    const lane = lanes[l], s = dir === 0 ? S : c.len - S, sp = Math.hypot(v.vx, v.vz);
    // A far car of this lane close by stands in for it (the lane keeps its count); else it joins the lane.
    let car: FarCar | null = null;
    for (const o of lane) if (Math.abs(o.s - s) < 14) { car = o; break; }
    if (!car) {
      car = { s, v: sp, mul: 1, lane: l, off: lat, kind: v.spec.kind, color: v.color, keep: 0, on: true, stop: 0, brake: false, out: true, vis: true, visF: -99 };
      let at = lane.length;
      for (let k = 0; k < lane.length; k++) if (lane[k].s < s) { at = k; break; }
      lane.splice(at, 0, car);
    }
    car.s = s; car.v = sp; car.kind = v.spec.kind; car.color = v.color; car.on = true; car.out = true; car.off = lat;
    car.mul = clamp(sp / Math.max(1, speedOf(e, c.main)), 0.85, 1.15);
    const st = c.stops[dir];
    let k = 0;
    while (k < st.length && st[k].s < s - 1) k++;
    car.stop = k;
    this.stats.handOut++;
  }

  // ── Drawing (from Vehicles.sync) ────────────────────────────────────────────

  private draw(put: FarPut): void {
    if (!this.enabled) return;
    this.frame++;
    const g = this.game, cam = g.camera.position, an = this.anchors, night = g.sky.night;
    const R2 = this.range * this.range, lit = night > 0.5;
    const host = !this.traffic.guest && g.state === 'play';
    let drawn = 0, tries = 0;
    for (const c of this.chains) {
      const cars = c.cars;
      if (!cars || this.noMove) continue;
      for (let dir = 0; dir < 2; dir++) for (const lane of cars[dir]) for (let li = 0; li < lane.length; li++) {
        const car = lane[li];
        if (!car.on || car.s <= 0 || car.s >= c.len) continue;
        const S = clamp(dir === 0 ? car.s : c.len - car.s, 0, c.len - 0.01), f = S / STEP, i = Math.min(c.px.length - 2, f | 0), u = f - i;
        const tx0 = c.tx[i], tz0 = c.tz[i];
        const sx = dir === 0 ? tx0 : -tx0, sz = dir === 0 ? tz0 : -tz0;
        const e = c.segs[c.seg[i]].e, want = railOff(e, Math.min(car.lane, lanesOf(e) - 1));
        car.off += clamp(want - car.off, -0.05, 0.05);
        const cx = c.px[i] + (c.px[i + 1] - c.px[i]) * u, cz = c.pz[i] + (c.pz[i + 1] - c.pz[i]) * u;
        const x = cx - sz * car.off, z = cz + sx * car.off;
        const dx = x - cam.x, dz = z - cam.z;
        if (dx * dx + dz * dz > R2) { car.out = true; continue; }
        // The simulated ring: a far car driving into it becomes a real one, if the traffic can take it.
        let dp = Infinity;
        for (const a of an) { const ax = x - a.x, az = z - a.z; dp = Math.min(dp, ax * ax + az * az); }
        dp = Math.sqrt(dp);
        const y = c.py[i] + (c.py[i + 1] - c.py[i]) * u, h = Math.atan2(sx, sz);
        if (dp < R_FULL) {
          // Tried as it crosses, and again while it fades (a driver may have come free), two a frame at most.
          // (Not on the bridge deck: the traffic keeps its own cars the length of it and cannot take one there.)
          if (car.out && host && dp > R_IN && !e.deck) {
            if (tries < 2) {
              tries++;
              if (this.traffic.seatFrom(car.kind, car.color, x, y, z, h, car.v)) {
                lane.splice(li, 1); li--;
                this.stats.handIn++;
                continue;
              }
              if (dp < R_FULL - 4) { car.out = false; this.stats.refused++; }
            }
          } else car.out = false;
        } else car.out = true;
        const k = smooth(R_IN, R_FULL, dp) * smooth(0, 8, Math.min(car.s, c.len - car.s));
        if (k < 0.02) continue;
        // Behind a block of buildings nothing is drawn (looked at again every few frames, a few cars each frame).
        if (this.occ && ((this.frame + li) % 6 === 0 || car.visF < this.frame - 12)) { car.vis = !this.occluded(cam.x, cam.z, x, z); car.visF = this.frame; }
        if (!car.vis) continue;
        const pitch = Math.atan2((c.py[i + 1] - c.py[i]) * (dir === 0 ? 1 : -1), STEP);
        if (put(car.kind, x, y, z, h, pitch, 0, k, car.color, (lit ? 1 : 0) | (car.brake ? 2 : 0) | 4)) drawn++;
      }
    }
    this.stats.drawn = drawn;
    this.stats.kerbs = this.kerbs(put);
  }

  /** The mainland's kerb cars past the parking radius, where no real one stands. */
  private kerbs(put: FarPut): number {
    const K = this.kerbRange, list = farKerbs.list;
    if (K <= 0 || list.length === 0) return 0;
    const g = this.game, pl = g.player, cam = g.camera.position, share = farKerbs.share, edges = farKerbs.edges;
    if (this.kerbPose.length !== list.length * 3) { this.kerbPose = new Float32Array(list.length * 3).fill(NaN); this.kerbVis = new Uint8Array(list.length); }
    const P = this.kerbPose, K2 = K * K, IN2 = KERB_IN * KERB_IN;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.v || !(s.roll < share)) continue;
      const cx = s.x - cam.x, cz = s.z - cam.z;
      if (cx * cx + cz * cz > K2) continue;
      const px = s.x - pl.x, pz = s.z - pl.z;
      if (px * px + pz * pz < IN2) continue;
      const e = edges[s.edge];
      if (!e || e.closed) continue;
      if (Number.isNaN(P[i * 3])) this.kerbPoseOf(s, i);
      if (this.occ) {
        const V = this.kerbVis;
        if ((this.frame + i) % 8 === 0 || V[i] === 0) V[i] = this.occluded(cam.x, cam.z, s.x, s.z) ? 1 : 2;
        if (V[i] === 1) continue;
      }
      const color = s.kind === 'cmax' ? SPECS.cmax.colors[0] : SPECS[s.kind].colors[Math.floor(s.tint * SPECS[s.kind].colors.length)];
      if (put(s.kind, s.x, P[i * 3], s.z, s.h, P[i * 3 + 1], P[i * 3 + 2], 1, color, 0)) n++;
    }
    return n;
  }

  /** Where a kerb car sits: as Vehicles.seat() stands a new car (the ground under its axles and either side). */
  private kerbPoseOf(s: FarKerb, i: number): void {
    const sp = SPECS[s.kind], sn = Math.sin(s.h), co = Math.cos(s.h), half = sp.wheelbase / 2, t = sp.track / 2;
    const yF = groundAt(s.x + sn * half, s.z + co * half), yR = groundAt(s.x - sn * half, s.z - co * half), y = (yF + yR) / 2;
    const gl = Math.max(groundAt(s.x + co * t, s.z - sn * t), y - 0.4), gr = Math.max(groundAt(s.x - co * t, s.z + sn * t), y - 0.4);
    const P = this.kerbPose;
    P[i * 3] = y + clamp((gl + gr) / 2 - y, -0.2, 0.2);
    P[i * 3 + 1] = Math.atan2(yF - yR, sp.wheelbase);
    P[i * 3 + 2] = Math.atan2(gl - gr, sp.track);
  }
}
