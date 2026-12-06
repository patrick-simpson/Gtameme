// Fire that spreads, and the Port Calamity Fire Department (push Dec 6, lane 4).
//
// THE FIRE. A burning car (health under BURN_AT, ent/weapons.ts) goes up as it always did. What is new is what it leaves:
// a wreck now keeps burning (a "blaze") until somebody puts it out, and every blaze and every burning car warms the parked
// cars beside it: their health runs down, and at BURN_AT the weapons' own rules light them, run their drivers out and blow
// them up. In dry weather (no rain, no snow, no snow on the ground) a blaze now and then lights the grass a few metres off,
// never on a road, in water or inside a wall; grass catches grass, a few generations at most.
// Capped: never more than MAX_BLAZES at once (and no car is warmed while the cap is reached), so the town never burns down
// and the sixteen fire emitters of fx/particles.ts are never all ours.
//
// THE ENGINE. A blaze left burning a few seconds is called in. A red engine (the Mule Wrecker chassis in fire-department
// vermilion with a ladder, a hose reel and a light bar; the department's budget is what it is) is made on a street out of
// sight 120-260 m off, drives there along the streets with its bar going (and the Patrol's siren, audio/trouble.ts), parks
// short of the fire, and its crew of two climbs down and plays water on it: a visible arc from each nozzle, steam and
// splashes where it lands. A blaze under the water goes out in a few seconds; a car alight under it is cooled back above
// BURN_AT and does not go up (weapons.ts lets go of a car that is no longer burning). When nothing near it burns, the crew
// climbs back in and the engine drives off and is taken away out of sight.
//
// MULTIPLAYER. The host (or a browser alone) runs all of it, as it runs the traffic and the police. What the others see is
// carried by what already travels: a car's health, fire and wreck ride the traffic frames (net/shared.ts burnt() hands a
// burning parked car to the traffic so it is sent), and the engine is an ordinary car in vehicles.list. The lingering wreck
// blazes, the grass, the crew and the water are drawn on the host only (no new frame: PROTOCOL_VERSION is unchanged). A
// guest runs none of this.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Look, Person, Vehicle } from '../core/api';
import { RNG, clamp } from '../core/util';
import type { FireHandle } from '../fx/particles';
import { groundAt, isWater, setGroundHint, streetSurface, type RoadEdge } from '../world/plan';
import { Beacons } from './policeAir';
import { KINDS, SPECS } from '../ent/vehicleSpecs';

/** The weapons' own line: under this a car is alight. */
const BURN_AT = 20;
/** Never more fires than this at once (blazes plus cars alight), and no car warmed while there are. */
const MAX_BLAZES = 6;
/** Grass fires at once, within that. */
const MAX_GRASS = 3;
/** A parked car this close (gap, metres) to a fire is warmed; at no gap it loses this much health a second. */
const HEAT_R = 4.2, HEAT_RATE = 7;
/** A wreck burns this long if nobody comes; grass this long. Seconds. */
const WRECK_BURN = 150, GRASS_BURN = 45;
/** Seconds of water a blaze takes to go out. */
const DOUSE_WRECK = 4.5, DOUSE_GRASS = 2.5;
/** A blaze is called in after burning this long. */
const CALL_AFTER = 2.5;
/** The engine parks this far short of the fire; the crew sprays from this far. */
const PARK_AT = 15, SPRAY_AT = 7.5;
const DROPS = 26;
/** Fire-department vermilion: the Mule Wrecker's third paint (vehicleSpecs.ts), so it travels as itself. */
const ENGINE_KIND = 'tow' as const;
/**
 * In the traffic frames an engine's paint nibble is this (the wrecker has three paints, so it is never a paint): a guest
 * dresses the car it shows (vermilion, ladder, light bar, siren), as a cruiser's nibble says "on duty". An older page
 * shows a brick wrecker. No new frame, no new field: PROTOCOL_VERSION is unchanged.
 */
const ENGINE_PAINT = 15;

type BlazeKind = 'wreck' | 'grass';
interface Blaze {
  kind: BlazeKind; x: number; y: number; z: number; v: Vehicle | null; fire: FireHandle;
  life: number; age: number; water: number; gen: number; sparkT: number; truck: Truck | null;
}
interface Hose { p: Person; dx: number; dz: number; on: boolean }
interface Truck {
  v: Vehicle; state: 'drive' | 'work' | 'leave'; target: Blaze | null; t: number; phase: number;
  wp: number[]; wc: number[]; pathT: number; gx: number; gz: number; stuck: number; rev: number;
  crew: Hose[]; rig: THREE.Group; out: number;
  /** Its number in the traffic frames (host of a town), or 0. */
  wid: number;
}

const CREW_LOOK: Look = { skin: 0xc68e6a, hair: 0x2a2018, top: 0x3a2a14, bottom: 0x2a2214, shoes: 0x111111, hat: 0xf2c418, height: 1.04, build: 1.12 };

function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

export class FireDept {
  /** game.systems finds the department by this (audio/trouble.ts gives its engines the siren). */
  readonly tag = 'fire';
  readonly blazes: Blaze[] = [];
  readonly trucks: Truck[] = [];
  /** For audio/trouble.ts: the engines with their bars going, in the police units' shape. */
  readonly units: { v: Vehicle; state: string }[] = [];
  readonly stats = { lit: 0, spread: 0, grass: 0, dispatched: 0, arrived: 0, doused: 0, saved: 0, gone: 0 };
  private readonly rng = new RNG(4471);
  private readonly seen = new WeakSet<Vehicle>();
  private readonly bars: Beacons;
  private readonly drops: THREE.InstancedMesh;
  private readonly m4 = new THREE.Matrix4();
  private readonly camDir = new THREE.Vector3();
  private told = false;
  private hooked = false;
  /** Guest: the host's engines shown here, dressed as engines. */
  private readonly dressed = new Map<Vehicle, THREE.Group>();
  private scanT = 0;

  constructor(private readonly game: Game) {
    this.bars = new Beacons(game);
    const mat = new THREE.MeshBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.75, depthWrite: false });
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4), mat, DROPS * 4);
    this.drops.count = 0; this.drops.frustumCulled = false;
    game.scene.add(this.drops);
  }

  private guest(): boolean { return this.game.net?.shared?.mode === 'guest'; }

  private dry(): boolean {
    const s = this.game.sky;
    return s.weather !== 'rain' && s.weather !== 'snow' && s.wet < 0.15 && s.snowCover < 0.05;
  }

  /** Fires alight right now: the blazes and the cars burning that are not wrecks yet. */
  private burning(): number {
    let n = this.blazes.length;
    for (const v of this.game.vehicles.list) if (!v.wreck && !v.sunk && v.health < BURN_AT) n++;
    return n;
  }

  update(dt: number): void {
    const g = this.game;
    if (g.state !== 'play' && g.state !== 'paused') return;
    if (g.state === 'paused') { this.draw(); return; }
    this.hook();
    if (this.guest()) { this.clearAll(); this.dress(); this.draw(); return; }
    if (this.dressed.size) this.undress();
    this.scan(dt);
    this.spread(dt);
    this.burn(dt);
    this.dispatch();
    for (let i = this.trucks.length - 1; i >= 0; i--) this.drive(this.trucks[i], dt);
    this.draw();
  }

  // ── Fire ───────────────────────────────────────────────────────────────────

  /** New wrecks become blazes (while there is room). */
  private scan(dt: number): void {
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 0.3;
    for (const v of this.game.vehicles.list) {
      if (!v.wreck || v.shared || v.sunk || this.seen.has(v)) continue;
      this.seen.add(v);
      if (this.blazes.length >= MAX_BLAZES) continue;
      this.light('wreck', v.x, v.z, v, 0);
    }
  }

  /** Light a blaze. A test can light one with a car (a wreck) or with null (grass). */
  light(kind: BlazeKind, x: number, z: number, v: Vehicle | null, gen: number): Blaze | null {
    if (this.blazes.length >= MAX_BLAZES) return null;
    const y = v ? v.y : groundAt(x, z);
    const b: Blaze = {
      kind, x, y, z, v, fire: this.game.fx.emitters.fire(x, y + (v ? 0.9 : 0.15), z, kind === 'grass' ? 0.8 : 1.15),
      life: kind === 'grass' ? GRASS_BURN : WRECK_BURN, age: 0, water: 0, gen, sparkT: 3 + this.rng.next() * 3, truck: null,
    };
    this.blazes.push(b);
    if (kind === 'grass') this.stats.grass++; else this.stats.lit++;
    return b;
  }

  /** Every fire warms the parked cars beside it. */
  private spread(dt: number): void {
    const list = this.game.vehicles.list;
    if (this.burning() >= MAX_BLAZES) return;
    const heat = (x: number, z: number, r: number, self: Vehicle | null): void => {
      for (const o of list) {
        if (o === self || o.wreck || o.sunk || o.shared || o.health < BURN_AT || Math.abs(o.speed) > 3 || this.isTruck(o)) continue;
        const dx = o.x - x, dz = o.z - z;
        if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
        const gap = Math.hypot(dx, dz) - r - o.hw * 1.4;
        if (gap >= HEAT_R) continue;
        o.health = Math.max(0, o.health - HEAT_RATE * (1 - Math.max(0, gap) / HEAT_R) * dt);
        if (o.health < BURN_AT) this.stats.spread++;
      }
    };
    for (const b of this.blazes) if (b.water <= 0.01) heat(b.x, b.z, b.kind === 'grass' ? 1.2 : 2.2, b.v);
    for (const v of list) if (!v.wreck && !v.sunk && v.health < BURN_AT && !v.shared) heat(v.x, v.z, 2, v);
  }

  private burn(dt: number): void {
    const g = this.game, dry = this.dry();
    for (let i = this.blazes.length - 1; i >= 0; i--) {
      const b = this.blazes[i];
      b.age += dt; b.life -= dt;
      if (b.v) {
        if (b.v.removed || b.v.sunk) { this.out(i, false); continue; }
        b.x = b.v.x; b.z = b.v.z; b.y = b.v.y;
        b.fire.x = b.x; b.fire.y = b.y + 0.9; b.fire.z = b.z;
      }
      // Rain puts grass out by itself, and wrecks slowly.
      if (!dry) b.life -= dt * (b.kind === 'grass' ? 6 : 1);
      const need = b.kind === 'grass' ? DOUSE_GRASS : DOUSE_WRECK;
      b.fire.scale = (b.kind === 'grass' ? 0.8 : 1.15) * clamp(1 - b.water / need, 0.25, 1);
      if (b.water >= need) { this.out(i, true); continue; }
      if (b.life <= 0) { this.out(i, false); continue; }
      // Dry weather: the grass beside it catches now and then.
      if (dry && b.water <= 0 && (b.sparkT -= dt) <= 0) {
        b.sparkT = 4 + this.rng.next() * 4;
        if (b.gen < 3 && this.rng.next() < 0.45) this.catchGrass(b);
      }
    }
    void g;
  }

  private catchGrass(b: Blaze): void {
    let grass = 0;
    for (const o of this.blazes) if (o.kind === 'grass') grass++;
    if (grass >= MAX_GRASS || this.burning() >= MAX_BLAZES) return;
    const g = this.game, SG = g.plan.streets;
    for (let k = 0; k < 6; k++) {
      const a = this.rng.next() * Math.PI * 2, r = 4 + this.rng.next() * 5;
      const x = b.x + Math.sin(a) * r, z = b.z + Math.cos(a) * r;
      if (isWater(x, z)) continue;
      if (SG && !SG.clearOfRoads(x, z, 1.5)) continue;
      if (!g.col.lineOfSight(b.x, b.y + 0.5, b.z, x, groundAt(x, z) + 0.5, z)) continue;
      if (Math.abs(groundAt(x, z) - b.y) > 2.5) continue;
      let close = false;
      for (const o of this.blazes) if (Math.hypot(o.x - x, o.z - z) < 3.5) close = true;
      if (close) continue;
      this.light('grass', x, z, null, b.gen + 1);
      return;
    }
  }

  private out(i: number, doused: boolean): void {
    const b = this.blazes[i];
    b.fire.stop();
    this.blazes.splice(i, 1);
    if (doused) {
      this.stats.doused++;
      this.game.fx.emitters.splash(b.x, b.z, true);
    }
    if (b.truck && b.truck.target === b) b.truck.target = null;
  }

  private clearAll(): void {
    for (let i = this.blazes.length - 1; i >= 0; i--) this.out(i, false);
    for (const t of [...this.trucks]) this.removeTruck(t);
  }

  // ── The engine ─────────────────────────────────────────────────────────────

  isTruck(v: Vehicle): boolean { for (const t of this.trucks) if (t.v === v) return true; return false; }

  private dispatch(): void {
    const max = this.game.quality.name === 'low' ? 1 : 2;
    let busy = 0;
    for (const t of this.trucks) if (t.state !== 'leave') busy++;
    for (const b of this.blazes) {
      if (b.truck || b.age < CALL_AFTER) continue;
      // An engine on its way or at work near this one takes it on when it is free.
      let near: Truck | null = null;
      for (const t of this.trucks) if (t.state !== 'leave' && ((t.target && Math.hypot(t.target.x - b.x, t.target.z - b.z) < 40) || (t.state === 'work' && Math.hypot(t.v.x - b.x, t.v.z - b.z) < 40))) near = t;
      if (near) continue;
      if (busy >= max) return;
      const t = this.spawnTruck(b.x, b.z);
      if (!t) return;
      t.target = b; b.truck = t; busy++;
    }
  }

  private inView(x: number, z: number): boolean {
    const g = this.game, c = g.camera.position;
    const fw = this.camDir.set(0, 0, -1).applyQuaternion(g.camera.quaternion);
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < 40) return true;
    if ((dx * fw.x + dz * fw.z) / (d || 1) < 0.3) return false;
    return g.col.lineOfSight(c.x, Math.max(c.y, 1.5), c.z, x, 1.5, z);
  }

  private spawnTruck(fx: number, fz: number): Truck | null {
    const g = this.game, SG = g.plan.streets, rng = this.rng;
    if (!SG) return null;
    for (let k = 0; k < 40; k++) {
      const e = rng.pick(SG.edges);
      if (e.deck || e.closed || e.len < 30) continue;
      const es = e.len * rng.range(0.25, 0.75), c = SG.pointAt(e, es), d = Math.hypot(c.x - fx, c.z - fz);
      if (d < 120 || d > (k < 30 ? 260 : 420)) continue;
      // Facing the end of the street nearer the fire, on its own side of the road.
      const A = SG.nodes[e.a], B = SG.nodes[e.b];
      const toB = e.oneWay || Math.hypot(B.x - fx, B.z - fz) < Math.hypot(A.x - fx, A.z - fz), sg = toB ? 1 : -1;
      const dx = c.dx * sg, dz = c.dz * sg, off = e.oneWay ? 0 : e.divided ? e.hw * 0.5 : 1.8;
      const x = c.x - dz * off, z = c.z + dx * off;
      if (isWater(x, z) || (k < 34 && this.inView(x, z)) || g.vehicles.nearest(x, z, 9)) continue;
      const S = streetSurface();
      if (S) setGroundHint(S.flat(x, z) + S.liftAt(e, es) + 0.3);
      let v: Vehicle;
      try { v = g.vehicles.spawn(ENGINE_KIND, x, z, Math.atan2(dx, dz), SPECS[ENGINE_KIND].colors[2]); } finally { if (S) setGroundHint(); }
      const t = this.makeTruck(v, fx, fz);
      this.stats.dispatched++;
      if (!this.told && Math.hypot(g.player.x - fx, g.player.z - fz) < 120) {
        this.told = true;
        g.hud.toast('Somebody called the Fire Department. It was not you. You were busy.', 4);
      }
      return t;
    }
    return null;
  }

  private makeTruck(v: Vehicle, gx: number, gz: number): Truck {
    v.driver = 'ai';
    const t: Truck = {
      v, state: 'drive', target: null, t: 0, phase: this.rng.next(), wp: [], wc: [], pathT: 0, gx, gz, stuck: 0, rev: 0,
      crew: [], rig: this.rig(), out: 0, wid: 0,
    };
    this.trucks.push(t);
    this.units.push({ v, state: 'drive' });
    return t;
  }

  /** What makes a wrecker an engine: a ladder along the top, a hose reel, white stripes. */
  private rig(): THREE.Group {
    const g = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, metalness: 0.8, roughness: 0.3 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.6 });
    const hose = new THREE.MeshStandardMaterial({ color: 0xc9b98a, roughness: 0.9 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o;
    };
    for (const s of [-0.42, 0.42]) add(new THREE.BoxGeometry(0.07, 0.07, 4.6), chrome, s, 0.18, -0.6);
    for (let k = 0; k < 10; k++) add(new THREE.BoxGeometry(0.84, 0.05, 0.05), chrome, 0, 0.18, -2.8 + k * 0.48);
    const reel = add(new THREE.CylinderGeometry(0.42, 0.42, 0.7, 14), hose, 0, -0.35, -2.3);
    reel.rotation.z = Math.PI / 2;
    for (const s of [-1.13, 1.13]) add(new THREE.BoxGeometry(0.02, 0.16, 5.6), white, s, -1.35, -0.1);
    this.game.scene.add(g);
    return g;
  }

  removeTruck(t: Truck): void {
    this.dropTruck(t, true);
    if (!t.v.removed) this.game.vehicles.remove(t.v);
    this.stats.gone++;
  }

  /** The department lets go of an engine: crew, rig, books (and, freeWid, its number on the wire). The car itself stays. */
  private dropTruck(t: Truck, freeWid: boolean): void {
    for (const c of t.crew) this.game.people.remove(c.p);
    t.crew.length = 0;
    t.rig.removeFromParent();
    const i = this.trucks.indexOf(t);
    if (i >= 0) this.trucks.splice(i, 1);
    const u = this.units.findIndex((o) => o.v === t.v);
    if (u >= 0) this.units.splice(u, 1);
    if (t.target) t.target.truck = null;
    for (const b of this.blazes) if (b.truck === t) b.truck = null;
    if (freeWid && t.wid) this.game.net?.shared?.sim?.freeWid(t.wid);
    t.wid = 0;
  }

  private nextTarget(t: Truck): Blaze | null {
    let best: Blaze | null = null, bd = 45;
    for (const b of this.blazes) {
      const d = Math.hypot(b.x - t.v.x, b.z - t.v.z);
      if (d < bd && (!b.truck || b.truck === t)) { bd = d; best = b; }
    }
    return best;
  }

  private drive(t: Truck, dt: number): void {
    const g = this.game, v = t.v;
    t.t += dt;
    if (v.removed || v.sunk) { this.removeTruck(t); return; }
    // Somebody stole the engine (or it caught fire): the department writes it off.
    if (v.driver !== 'ai' || v.wreck) {
      this.dropTruck(t, true);
      if (v.driver === 'player') g.hud.toast('You have stolen a fire engine. The paperwork alone.', 4);
      return;
    }
    const unit = this.units.find((o) => o.v === v);
    if (unit) unit.state = t.state === 'leave' ? 'leave' : 'drive';
    this.place(t);
    if (t.state === 'drive') {
      if (!t.target || !this.blazes.includes(t.target)) { t.target = this.nextTarget(t); if (t.target) t.target.truck = t; }
      if (!t.target) { this.leave(t); return; }
      t.gx = t.target.x; t.gz = t.target.z;
      const d = Math.hypot(t.gx - v.x, t.gz - v.z);
      if (d < PARK_AT || (d < PARK_AT + 10 && Math.abs(v.speed) < 1 && t.stuck > 0.6)) { this.arrive(t); return; }
      // Hopelessly stuck out of sight: the dispatcher's map has a shortcut.
      if (t.t > 75 && !this.inView(v.x, v.z)) { this.hop(t); }
      this.route(t, t.gx, t.gz, 17, dt);
    } else if (t.state === 'work') {
      v.ctl.accel = 0; v.ctl.steer = 0; v.ctl.handbrake = true; v.ctl.horn = false;
      this.work(t, dt);
    } else {
      this.route(t, t.gx, t.gz, 13, dt);
      t.out += dt;
      const p = g.player, far = Math.hypot(v.x - p.x, v.z - p.z);
      if ((far > 160 || Math.hypot(v.x - t.gx, v.z - t.gz) < 20 || t.out > 60) && !this.inView(v.x, v.z)) this.removeTruck(t);
    }
  }

  private hop(t: Truck): void {
    const v = t.v, SG = this.game.plan.streets;
    if (!SG) return;
    const ne = SG.nearestEdge(t.gx, t.gz, (e) => !e.deck && !e.closed), c = SG.pointAt(ne.edge, ne.s);
    const x = c.x - c.dz * 1.8, z = c.z + c.dx * 1.8;
    if (this.inView(x, z) || Math.hypot(x - t.gx, z - t.gz) > 60) return;
    v.x = x; v.z = z; v.y = groundAt(x, z) + 0.3; v.h = Math.atan2(c.dx, c.dz); v.vx = v.vz = v.vy = 0;
    t.wp = []; t.t = 0;
  }

  private arrive(t: Truck): void {
    const g = this.game, v = t.v;
    t.state = 'work'; t.t = 0;
    this.stats.arrived++;
    const s = Math.sin(v.h), c = Math.cos(v.h);
    for (const side of [-1, 1]) {
      const x = v.x - c * side * (v.hw + 0.8) - s * 1.5, z = v.z + s * side * (v.hw + 0.8) - c * 1.5;
      const p = g.people.spawn(x, z, v.h, { ...CREW_LOOK, skin: [0xc68e6a, 0x8d5a3b, 0xe2b594, 0x6b4630][this.rng.int(0, 3)] });
      t.crew.push({ p, dx: 0, dz: 1, on: false });
    }
    if (Math.hypot(g.player.x - v.x, g.player.z - v.z) < 90) g.hud.toast(this.rng.pick([
      'The Fire Department has arrived. Please stand back and look sorry.',
      'Engine No. 9, on scene. Formerly a tow truck. Do not mention it.',
      'Firefighters on scene. They have seen worse. Not much worse.',
    ]), 4);
  }

  /** The crew walk up to the fire and play water on it until nothing near the engine burns. */
  private work(t: Truck, dt: number): void {
    const v = t.v;
    if (!t.target || !this.blazes.includes(t.target)) { t.target = this.nextTarget(t); if (t.target) t.target.truck = t; }
    // Cars alight near the engine are cooled too.
    const cars = this.game.vehicles.list;
    if (!t.target) {
      let hot: Vehicle | null = null;
      for (const o of cars) if (!o.wreck && !o.sunk && !o.shared && o.health < BURN_AT && Math.hypot(o.x - v.x, o.z - v.z) < 40) hot = o;
      if (!hot) { t.t += dt; if (t.t > 1.5) this.leave(t); this.walk(t, null, 0, 0, dt); return; }
      this.walk(t, hot, hot.x, hot.z, dt);
      return;
    }
    t.t = 0;
    const b = t.target;
    if (Math.hypot(b.x - v.x, b.z - v.z) > PARK_AT + 14) { t.state = 'drive'; this.clearHoses(t); return; }
    this.walk(t, null, b.x, b.z, dt);
  }

  /** The crew to their places round (fx, fz), and the water on when they are there. With no fire, back to the engine. */
  private walk(t: Truck, car: Vehicle | null, fx: number, fz: number, dt: number): void {
    const v = t.v, none = !car && !t.target;
    let wet = 0;
    t.crew.forEach((c, k) => {
      const p = c.p;
      let tx: number, tz: number;
      if (none) { tx = v.x; tz = v.z; }
      else {
        const base = Math.atan2(v.x - fx, v.z - fz) + (k === 0 ? -0.45 : 0.45);
        tx = fx + Math.sin(base) * SPRAY_AT; tz = fz + Math.cos(base) * SPRAY_AT;
      }
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      if (d > 0.6) {
        const sp = Math.min(4.2, d * 2);
        p.x += (dx / d) * sp * dt; p.z += (dz / d) * sp * dt; p.y = groundAt(p.x, p.z);
        p.h = Math.atan2(dx, dz); p.pose = sp > 2.5 ? 'run' : 'walk'; p.speed = sp;
        c.on = false;
      } else {
        p.pose = 'stand'; p.speed = 0;
        if (!none) { p.h = Math.atan2(fx - p.x, fz - p.z); c.on = true; wet++; }
      }
      c.dx = fx - p.x; c.dz = fz - p.z;
    });
    if (none) {
      let back = 0;
      for (const c of t.crew) { c.on = false; if (Math.hypot(c.p.x - v.x, c.p.z - v.z) < 2.6) back++; }
      if (back === t.crew.length) this.leave(t);
      return;
    }
    if (!wet) return;
    if (car) {
      const was = car.health;
      car.health = Math.min(100, car.health + 14 * wet * dt);
      if (was < BURN_AT && car.health >= BURN_AT) this.stats.saved++;
    } else if (t.target) t.target.water += dt * wet * 0.6;
    // Cars alight within reach of the water are cooled with it.
    for (const o of this.game.vehicles.list) {
      if (o === car || o.wreck || o.sunk || o.shared || o.health >= BURN_AT + 8) continue;
      if (Math.hypot(o.x - fx, o.z - fz) < 6) {
        if (o.health < BURN_AT && o.health + 10 * wet * dt >= BURN_AT) this.stats.saved++;
        o.health = Math.min(100, o.health + 10 * wet * dt);
      }
    }
    if (this.rng.next() < dt * 6) this.game.fx.emitters.splash(fx + (this.rng.next() - 0.5) * 2, fz + (this.rng.next() - 0.5) * 2, false);
  }

  private clearHoses(t: Truck): void { for (const c of t.crew) c.on = false; }

  private leave(t: Truck): void {
    const g = this.game, v = t.v;
    // Everybody back on board first.
    if (t.crew.length) {
      let back = 0;
      for (const c of t.crew) if (Math.hypot(c.p.x - v.x, c.p.z - v.z) < 2.6) back++;
      if (back < t.crew.length && t.state === 'work') return;
      for (const c of t.crew) g.people.remove(c.p);
      t.crew.length = 0;
    }
    t.state = 'leave'; t.out = 0; t.wp = [];
    if (t.target) { t.target.truck = null; t.target = null; }
    // Back the way it came: a point well off.
    const a = this.rng.next() * Math.PI * 2;
    t.gx = v.x + Math.sin(a) * 260; t.gz = v.z + Math.cos(a) * 260;
  }

  /** The rig and the light bar follow the engine. */
  private place(t: Truck): void { this.placeRig(t.v, t.rig); }
  private placeRig(v: Vehicle, r: THREE.Group): void {
    const h = v.spec.height;
    r.position.set(v.x, v.y + h, v.z);
    r.rotation.set(v.pitch ?? 0, v.h, 0, 'YXZ');
    r.visible = true;
  }

  private draw(): void {
    const bars = this.bars;
    bars.begin();
    let n = 0;
    const m = this.m4, now = this.game.time;
    for (const t of this.trucks) {
      const v = t.v, sh = Math.sin(v.h), ch = Math.cos(v.h);
      if (t.state !== 'leave') bars.bar(v.x + sh * 1.9, v.y + v.spec.height + 0.3, v.z + ch * 1.9, v.h, t.phase);
      for (const c of t.crew) {
        if (!c.on) continue;
        // An arc from the nozzle to the fire, drops running along it.
        const p = c.p, ox = p.x + Math.sin(p.h) * 0.5, oz = p.z + Math.cos(p.h) * 0.5, oy = p.y + 1.25;
        const L = Math.hypot(c.dx, c.dz) || 1, ty = groundAt(p.x + c.dx, p.z + c.dz) + 0.9;
        for (let k = 0; k < DROPS && n < DROPS * 4; k++) {
          const f = ((k / DROPS) + now * 1.6) % 1;
          const x = ox + (c.dx - Math.sin(p.h) * 0.5) * f, z = oz + (c.dz - Math.cos(p.h) * 0.5) * f;
          const y = oy + (ty - oy) * f + Math.sin(f * Math.PI) * (1.2 + L * 0.12);
          const s = 0.6 + f * 1.1;
          m.makeScale(s, s, s).setPosition(x, y, z);
          this.drops.setMatrixAt(n++, m);
        }
      }
    }
    for (const v of this.dressed.keys()) bars.bar(v.x + Math.sin(v.h) * 1.9, v.y + v.spec.height + 0.3, v.z + Math.cos(v.h) * 1.9, v.h, (v.id * 0.37) % 1);
    bars.end();
    this.drops.count = n;
    this.drops.instanceMatrix.needsUpdate = true;
  }

  // ── Multiplayer ─────────────────────────────────────────────────────────────

  /** The engines ride the traffic frames as the police's cruisers do (net/shared.ts CarOwner). */
  private hook(): void {
    const sh = this.game.net?.shared;
    if (this.hooked || !sh) return;
    this.hooked = true;
    sh.fire = {
      each: (fn) => {
        if (sh.mode !== 'host') return;
        const tr = sh.sim;
        for (const t of this.trucks) {
          if (t.v.driver !== 'ai' || t.v.sunk || t.v.removed) continue;
          if (!t.wid && tr) t.wid = tr.takeWid();
          if (t.wid) fn(t.wid, t.v, false, ENGINE_PAINT);
        }
      },
      has: (v) => sh.mode === 'host' && this.trucks.some((t) => t.v === v && t.wid !== 0),
      adopt: (v, wid, paint, host) => {
        if (v.spec.kind !== ENGINE_KIND || paint !== ENGINE_PAINT) return false;
        this.undress();
        const t = this.makeTruck(v, v.x, v.z), tr = sh.sim;
        t.wid = host && tr && tr.holdWid(wid) ? wid : 0;
        v.color = SPECS[ENGINE_KIND].colors[2];
        // A new host takes an engine on where it stands and sends it home (whatever still burns calls its own).
        this.leave(t);
        return true;
      },
      give: (v) => {
        const t = this.trucks.find((o) => o.v === v);
        if (!t || sh.mode !== 'host') return false;
        this.dropTruck(t, true);
        return true;
      },
      handOver: (fn) => {
        for (const t of [...this.trucks]) {
          const keep = t.wid !== 0;
          if (keep) fn(t.wid, t.v, false, ENGINE_PAINT);
          this.dropTruck(t, false);
          if (!keep) this.game.vehicles.remove(t.v);
        }
      },
    };
  }

  /** Guest: every engine of the host's being shown here gets its paint, ladder, light bar and siren. */
  private dress(): void {
    const sh = this.game.net?.shared, kind = KINDS.indexOf(ENGINE_KIND);
    if (!sh) return;
    const live = new Set<Vehicle>();
    sh.eachShown((_wid, v, k, paint) => {
      if (k !== kind || paint !== ENGINE_PAINT || v.removed || v.wreck) return;
      live.add(v);
      let r = this.dressed.get(v);
      if (!r) { r = this.rig(); this.dressed.set(v, r); this.units.push({ v, state: 'drive' }); }
      v.color = SPECS[ENGINE_KIND].colors[2];
      this.placeRig(v, r);
    });
    for (const [v, r] of this.dressed) if (!live.has(v)) {
      r.removeFromParent(); this.dressed.delete(v);
      const u = this.units.findIndex((o) => o.v === v); if (u >= 0) this.units.splice(u, 1);
    }
  }

  private undress(): void {
    for (const [v, r] of this.dressed) {
      r.removeFromParent();
      const u = this.units.findIndex((o) => o.v === v); if (u >= 0) this.units.splice(u, 1);
    }
    this.dressed.clear();
  }

  // ── Driving (sim/police.ts routeG, cut down) ───────────────────────────────

  private route(t: Truck, gx: number, gz: number, vmax: number, dt: number): void {
    const G = this.game.plan.streets, v = t.v;
    if (!G) { this.steer(t, gx, gz, Math.min(vmax, 4 + Math.hypot(gx - v.x, gz - v.z) * 0.5), dt); return; }
    const open = (e: RoadEdge): boolean => !e.closed;
    if ((t.pathT -= dt) <= 0 || t.wp.length < 4) {
      t.pathT = 2;
      const ne = G.nearestEdge(v.x, v.z, open), c = G.pointAt(ne.edge, ne.s);
      const head = Math.sin(v.h) * c.dx + Math.cos(v.h) * c.dz >= 0 ? ne.edge.b : ne.edge.a;
      const ge = G.nearestEdge(gx, gz, open).edge, A = G.nodes[ge.a], B = G.nodes[ge.b];
      const viaA = Math.hypot(A.x - v.x, A.z - v.z) + Math.hypot(A.x - gx, A.z - gz);
      const viaB = Math.hypot(B.x - v.x, B.z - v.z) + Math.hypot(B.x - gx, B.z - gz);
      const path = G.findPath(head, viaA < viaB ? ge.a : ge.b);
      const wp: number[] = [];
      const add = (e: RoadEdge, toNode: number): void => {
        const p = G.edgePts(e), n = p.length / 2, up = e.b === toNode;
        const off = e.oneWay ? 0 : e.divided ? e.hw * 0.5 : 1.8;
        for (let q = 0; q < n; q++) {
          const k = up ? q : n - 1 - q, k0 = Math.max(0, k - 1), k1 = Math.min(n - 1, k + 1);
          let tx = p[k1 * 2] - p[k0 * 2], tz = p[k1 * 2 + 1] - p[k0 * 2 + 1];
          const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
          if (!up) { tx = -tx; tz = -tz; }
          wp.push(p[k * 2] - tz * off, p[k * 2 + 1] + tx * off);
        }
      };
      if (ne.edge.a === head || ne.edge.b === head) add(ne.edge, head);
      for (let k = 0; k + 1 < path.length; k++) {
        const na = G.nodes[path[k]];
        let pick: RoadEdge | null = null;
        for (const id of na.edges) { const e = G.edges[id]; if (!e.closed && G.canLeave(e, na.id) && G.other(e, na.id) === path[k + 1] && (!pick || e.len < pick.len)) pick = e; }
        if (pick) add(pick, path[k + 1]);
      }
      wp.push(gx, gz);
      t.wp = wp;
      const cum = [0];
      for (let k = 1; k < wp.length / 2; k++) cum.push(cum[k - 1] + Math.hypot(wp[k * 2] - wp[k * 2 - 2], wp[k * 2 + 1] - wp[k * 2 - 1]));
      t.wc = cum;
    }
    const wp = t.wp, cum = t.wc, n = wp.length / 2;
    if (n < 2) { this.steer(t, gx, gz, Math.min(vmax, 4 + Math.hypot(gx - v.x, gz - v.z) * 0.5), dt); return; }
    let bi = 0, bd = Infinity, cs = 0;
    for (let k = 0; k + 1 < n; k++) {
      const ax = wp[k * 2], az = wp[k * 2 + 1], bx = wp[k * 2 + 2] - ax, bz = wp[k * 2 + 3] - az, l2 = bx * bx + bz * bz || 1;
      const tt = clamp(((v.x - ax) * bx + (v.z - az) * bz) / l2, 0, 1), d = (ax + bx * tt - v.x) ** 2 + (az + bz * tt - v.z) ** 2;
      if (d < bd) { bd = d; bi = k; cs = cum[k] + tt * Math.sqrt(l2); }
    }
    const end = cum[n - 1];
    let ax = 0, az = 0;
    const at = (s: number): void => {
      s = Math.min(s, end);
      let k = bi;
      while (k < n - 1 && cum[k + 1] < s) k++;
      const f = k < n - 1 ? (s - cum[k]) / ((cum[k + 1] - cum[k]) || 1) : 0, k2 = Math.min(n - 1, k + 1);
      ax = wp[k * 2] + (wp[k2 * 2] - wp[k * 2]) * f; az = wp[k * 2 + 1] + (wp[k2 * 2 + 1] - wp[k * 2 + 1]) * f;
    };
    at(cs + clamp(7 + Math.abs(v.speed) * 0.55, 8, 22));
    const tx = ax, tz = az;
    at(cs + 2); const x0 = ax, z0 = az;
    at(cs + 8);
    const h0 = Math.atan2(ax - x0, az - z0);
    let want = vmax;
    for (let s = 14; s <= 54; s += 6) {
      at(cs + s - 6); const xa = ax, za = az;
      at(cs + s);
      const dh = Math.abs(wrap(Math.atan2(ax - xa, az - za) - h0));
      if (dh > 0.6) { want = Math.min(want, Math.sqrt(81 + 2 * 6 * Math.max(0, s - 12))); break; }
    }
    if (end - cs < 50) want = Math.min(want, Math.sqrt(36 + 2 * 5 * Math.max(0, end - cs - 6)));
    this.steer(t, tx, tz, want, dt);
  }

  private steer(t: Truck, tx: number, tz: number, want: number, dt: number): void {
    const v = t.v, ctl = v.ctl, sp = v.speed;
    const err = wrap(Math.atan2(tx - v.x, tz - v.z) - v.h);
    ctl.handbrake = false;
    // The horn now and then: it is an emergency.
    ctl.horn = t.state === 'drive' && (this.game.time + t.phase * 7) % 6 < 0.35;
    if (t.rev > 0) { t.rev -= dt; ctl.accel = -1; ctl.steer = clamp(err * 3, -1, 1); return; }
    let steer = clamp(-err * 2.4, -1, 1);
    want *= 1 - 0.55 * Math.min(1, Math.abs(err) * 1.1);
    const sh = Math.sin(v.h), ch = Math.cos(v.h), reach = 8 + Math.abs(sp) * 0.9;
    const vs = this.game.vehicles, list = vs.list, ghosts = vs.ghostList, nl = list.length;
    for (let i = 0, n = nl + ghosts.length; i < n; i++) {
      const o = i < nl ? list[i] : ghosts[i - nl];
      if (o === v || Math.abs(o.y - v.y) > 3) continue;
      const rx = o.x - v.x, rz = o.z - v.z;
      if (rx > reach || rx < -reach || rz > reach || rz < -reach) continue;
      const ahead = rx * sh + rz * ch;
      if (ahead < 1 || ahead > reach) continue;
      const lat = -rx * ch + rz * sh, room = v.hw + Math.max(o.hw, Math.abs(Math.sin(o.h - v.h)) * o.hl) + 0.5;
      if (Math.abs(lat) > room) continue;
      steer = clamp(steer + (lat >= 0 ? -1 : 1) * 0.75 * (1 - Math.abs(lat) / (room + 1)), -1, 1);
      if (ahead < 5 + Math.abs(sp) * 0.45) want = Math.min(want, Math.max(o.vx * sh + o.vz * ch + 5, 6) * (ahead < 3.5 && Math.abs(lat) < room * 0.6 ? 0.5 : 1));
    }
    ctl.steer = steer;
    const dv = want - sp;
    ctl.accel = dv > 0 ? Math.min(1, dv * 0.5 + 0.1) : dv < -1 ? Math.max(-1, dv * 0.4) : 0;
    if (want > 3 && Math.abs(sp) < 0.9) t.stuck += dt; else t.stuck = Math.max(0, t.stuck - dt * 2);
    if (t.stuck > 1.4) { t.stuck = 0; t.rev = 1.3; }
  }

  /** For the tests. */
  info(): { blazes: { kind: string; x: number; z: number; water: number; age: number }[]; trucks: { state: string; x: number; z: number; crew: number; spraying: number; d: number }[]; stats: FireDept['stats'] } {
    return {
      blazes: this.blazes.map((b) => ({ kind: b.kind, x: +b.x.toFixed(1), z: +b.z.toFixed(1), water: +b.water.toFixed(2), age: +b.age.toFixed(1) })),
      trucks: this.trucks.map((t) => ({
        state: t.state, x: +t.v.x.toFixed(1), z: +t.v.z.toFixed(1), crew: t.crew.length, spraying: t.crew.filter((c) => c.on).length,
        d: t.target ? +Math.hypot(t.target.x - t.v.x, t.target.z - t.v.z).toFixed(1) : -1,
      })),
      stats: { ...this.stats },
    };
  }
}

