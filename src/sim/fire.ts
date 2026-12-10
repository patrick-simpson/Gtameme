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
// THE ENGINE. A blaze left burning a few seconds is called in. Engine No. 9 (kind 'engine', Dec 10: a custom-cab pumper
// of its own, modelled in tools/blender/cars.py with its light bar, pump panel, hose bed and ladder; until then it was the
// Mule Wrecker in vermilion with a ladder added in code) is made on a street out of sight 120-260 m off, drives there along
// the streets with its bar going (and the Patrol's siren, audio/trouble.ts), parks short of the fire, and its crew of two
// climb down out of the crew cab, run lines off the pump panel and play water on it: a hose on the ground from the panel to
// each of them, a visible arc from each nozzle, steam and splashes where it lands. A blaze under the water goes out in a few seconds; a car alight under it is cooled back above
// BURN_AT and does not go up (weapons.ts lets go of a car that is no longer burning). When nothing near it burns, the crew
// climbs back in and the engine drives off and is taken away out of sight.
//
// MULTIPLAYER. The host (or a browser alone) runs all of it, as it runs the traffic and the police. What the others see is
// carried by what already travels: a car's health, fire and wreck ride the traffic frames (net/shared.ts burnt() hands a
// burning parked car to the traffic so it is sent), and the engine is an ordinary car in vehicles.list. The lingering wreck
// blazes, the grass, the crew and the water are drawn on the host only (no new frame: PROTOCOL_VERSION is unchanged). A
// guest runs none of this.
//
// CATCHING FIRE (Dec 9, part two). Four new ways a car goes up besides bullets and blasts, each by the weapons' rules (health
// put under BURN_AT, so the driver runs out and the fuse runs as ever), each a chance and never while the fire cap is full:
//  - a hard crash: a head-on hit (the front third struck) at a closing speed over CRASH_MIN, or a landing from a big fall
//    (FALL_MIN m/s down), lights the car even from full health; the odds climb with the speed;
//  - heat: every blaze and burning car now warms ANY car beside it, moving or not, the player's too; driving through the
//    flames themselves warms THROUGH times as fast;
//  - the fuel tank: a round into the low rear of a petrol car (ent/weapons.ts asks tankHit) lights it now and then;
//  - the engine: a car under HOT_AT health driven hard (throttle down, going fast) for a few seconds smokes black, warns,
//    then bursts into flame. Ease off and it cools.
// THE BOLT (kind 'bolt') burns as a lithium battery: a bigger, taller fire with white-blue jets from under the floor
// (fx/particles.ts FireHandle.battery), heats harder and farther, takes BOLT_DOUSE times the water, lingers longer as a
// wreck, and the first time the crew puts it out it only seems out: it hisses a few seconds and goes up again. The second
// time the crew knows, and stays on it longer.
// BURNING PROPS (Dec 9, unit 2). Litter bins, benches and newspaper boxes (world/ground.ts `furniture`) warm beside any fire
// (a blaze, burning grass, a burning car): a few seconds within PROP_REACH of one and they catch, and a blast beside one
// lights it at once; a prop so lit throws embers that light the next one down the kerb (EMBER_REACH), and no farther. Each burns a while (PROP_BURN), smokes, warms the cars and props beside it in turn,
// is called in and doused like any blaze, and is left CHARRED (its instance colour turned to soot, near and far models
// alike) until the council quietly replaces it CHAR_LAST seconds later, out of sight. Inside MAX_BLAZES, at most MAX_PROPS
// at once. igniteAt() is the door for the fire weapons (Molotov, flamethrower): props, grass and cars at a spot. Host-run
// like the rest; a guest sees no prop fires (no new frame).
// Who decides: the browser that counts the car. The host (or a browser alone) for the town's cars; a guest for its own car
// (crash, overheat, and the heat of the burning cars it is shown). A shown car (v.shared, or another player's) is never lit
// here, so nothing is lit twice; its health travels as before.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Look, Person, Vehicle } from '../core/api';
import { RNG, clamp } from '../core/util';
import type { FireHandle } from '../fx/particles';
import { groundAt, isWater, setGroundHint, streetSurface, type RoadEdge } from '../world/plan';
import { Beacons } from './policeAir';
import { ENGINE_WIRE_PAINT, KINDS, SPECS } from '../ent/vehicleSpecs';
import { furniture, type Fuel } from '../world/ground';
import type { Prop } from '../world/collide';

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
/** The engine's own kind (ent/vehicleSpecs.ts, appended last). */
const ENGINE_KIND = 'engine' as const;
/**
 * In the traffic frames an engine is the wrecker's kind index with this paint nibble (the four-bit kind field cannot hold
 * the engine's own index; vehicleSpecs.ts wireKind / fromWire do the swap): a page that knows the engine spawns a real one,
 * an older page shows a brick wrecker, and an older host's dressed wrecker shows here as the real engine. No new frame, no
 * new field: PROTOCOL_VERSION is unchanged.
 */
const ENGINE_PAINT = ENGINE_WIRE_PAINT;
/** Where the engine's light bar is, from its middle: along (forward) and up, metres (cars.py d_engine, the bar's lenses). */
const BAR_ALONG = 3.28, BAR_UP = 3.07;
/** The crew doors (along from the middle) the crew get down at; the pump panel's middle, where their lines start. */
const CREW_DOOR = 2.3, PANEL_ALONG = 1.42;

/** Crash: closing speed (m/s) from which a head-on hit can light a car; the odds reach CRASH_P at CRASH_MIN + CRASH_SPAN. */
const CRASH_MIN = 34, CRASH_SPAN = 26, CRASH_P = 0.6;
/** A fall: landing speed (m/s down, about a 16 m drop) from which a car can light; the same odds over FALL_SPAN. */
const FALL_MIN = 18, FALL_SPAN = 12;
/** A round into the fuel tank lights it this often. */
const TANK_P = 0.08;
/** Kinds with no petrol tank to shoot (the Bolt is electric) or none worth the name. */
const NO_TANK = new Set(['bolt', 'bike', 'scooter', 'speedboat', 'jetski', 'train']);
/** Overheating: under this health, driven hard; smoke after SMOKE_AFTER s of it, flames at FLAME_AFTER. */
const HOT_AT = 40, SMOKE_AFTER = 2.5, FLAME_AFTER = 8;
/** Inside the flames themselves (no gap at all) a car warms this many times as fast. */
const THROUGH = 4;
/** The Bolt's battery fire: flame size, heat reach (gap, m) and rate, water it takes (times a wreck's), how much longer it lingers. */
const BOLT_SCALE = 1.9, BOLT_HEAT_R = 7.5, BOLT_HEAT_RATE = 2.2, BOLT_DOUSE = 6, BOLT_LIFE = 1.6;
/** Seconds a doused Bolt hisses before it goes up again; the second time the crew stays this much longer. */
const RELIGHT_MIN = 6, RELIGHT_SPAN = 5, RELIGHT_MORE = 1.4;

/** Burning props: seconds each burns if nobody comes, its flame size, and how high the flames stand off the pavement. */
const PROP_BURN: Record<Fuel, number> = { bin: 40, bench: 55, news: 30 };
const PROP_SCALE: Record<Fuel, number> = { bin: 0.55, bench: 0.7, news: 0.45 };
const PROP_Y: Record<Fuel, number> = { bin: 0.55, bench: 0.35, news: 0.5 };
/** Seconds of water a burning prop takes; it warms cars at this share of a wreck's rate. */
const DOUSE_PROP = 2, PROP_HEAT = 0.5;
/** A prop within this gap (m) of a fire warms; PROP_CATCH seconds of heat at no gap and it catches (farther, slower). */
const PROP_REACH = 3, PROP_CATCH = 4;
/**
 * A burning prop throws embers on the wind: the next bin or bench down the kerb (they stand 7 m and more apart) warms
 * within this gap, at EMBER_K of the rate, and catches in some 12-20 s. Only a prop lit by a car, grass, a blast or a
 * weapon throws them (gen 1), so a kerb burns two props deep from any one fire, never the whole street.
 */
const EMBER_REACH = 8, EMBER_K = 0.6;
/** Props alight at once, within MAX_BLAZES. */
const MAX_PROPS = 3;
/** A charred prop is put right after this long (seconds), once nobody is looking. */
const CHAR_LAST = 900;

/** Set by the FireDept: is the fire cap reached? (ent/weapons.ts asks tankHit, which asks this.) */
let capFull = (): boolean => false;
/** Set by the FireDept: igniteAt's worker. */
let igniteHook: ((x: number, z: number, radius: number, o: IgniteOpts) => number) | null = null;

/** Fires that live elsewhere but count toward MAX_BLAZES: the Molotov's burning pools (ent/molotov.ts), the flamethrower's
 *  brief fires where its stream lands (ent/flamer.ts). One counter per key (a second call with a key replaces it). */
const extras = new Map<string, () => number>();
const extraFires = (): number => { let n = 0; for (const f of extras.values()) n += f(); return n; };
export function setExtraFires(fn: () => number, key = 'molotov'): void { extras.set(key, fn); }
/** Is the fire cap reached? (ent/molotov.ts asks before a pool is lit.) */
export function fireCapFull(): boolean { return capFull(); }

/** What igniteAt also does besides lighting the props: heat the cars (health taken off, at no gap), light the grass. */
export interface IgniteOpts { cars?: number; grass?: boolean }

/**
 * Fire at a spot, for the fire weapons (Molotov splash, flamethrower stream) and blasts: every bin, bench and news box
 * within `radius` m (of its edge) catches at once; with o.cars, each car within it loses that much health (so a few
 * calls light it by the weapons' rules); with o.grass, dry ground there (off the road, out of the water) catches. All
 * inside the fire caps, host or lone browser only (a guest gets 0). Returns how many props and grass fires it lit.
 */
export function igniteAt(x: number, z: number, radius: number, o: IgniteOpts = {}): number {
  return igniteHook ? igniteHook(x, z, radius, o) : 0;
}

/**
 * ent/weapons.ts: a round hit car v at (hx, hy, hz); r is a 0..1 roll. True if it went into the fuel tank and lit it (the
 * caller puts the car under BURN_AT). The tank is low in the back of a petrol car.
 */
export function tankHit(v: Vehicle, hx: number, hy: number, hz: number, r: number): boolean {
  if (NO_TANK.has(v.spec.kind) || v.wreck || v.sunk || r >= TANK_P || capFull()) return false;
  const dx = hx - v.x, dz = hz - v.z, along = dx * Math.sin(v.h) + dz * Math.cos(v.h);
  return along < -v.hl * 0.45 && hy < v.y + v.spec.height * 0.6;
}

type Why = 'crash' | 'fall' | 'tank' | 'overheat' | 'heat';

type BlazeKind = 'wreck' | 'grass' | 'prop';
interface Blaze {
  kind: BlazeKind; x: number; y: number; z: number; v: Vehicle | null; fire: FireHandle;
  life: number; age: number; water: number; gen: number; sparkT: number; truck: Truck | null;
  /** The Bolt's battery fire. */
  battery: boolean;
  /** Water it takes to go out (seconds of one hose), its flame size. */
  need: number; base: number;
  /** A battery that only seems out: seconds left before it goes up again (0: burning). */
  smoulder: number;
  /** Times it has gone up again. */
  relit: number;
  /** A burning bin, bench or news box (kind 'prop'): charred when it goes out. */
  prop: Prop | null;
}
interface Hose { p: Person; dx: number; dz: number; on: boolean }
interface Truck {
  v: Vehicle; state: 'drive' | 'work' | 'leave'; target: Blaze | null; t: number; phase: number;
  wp: number[]; wc: number[]; pathT: number; gx: number; gz: number; stuck: number; rev: number;
  crew: Hose[]; out: number;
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
  readonly stats = {
    lit: 0, spread: 0, grass: 0, dispatched: 0, arrived: 0, doused: 0, saved: 0, gone: 0,
    crash: 0, fall: 0, tank: 0, overheat: 0, heat: 0, smoke: 0, relit: 0, seemsOut: 0,
    props: 0, propSpread: 0, propBlast: 0, propDoused: 0, charred: 0, restored: 0,
  };
  /** Props warming beside a fire: seconds of heat so far, and when last warmed. */
  private readonly propHeat = new Map<Prop, { h: number; t: number }>();
  /** Props burnt out, and when. */
  private readonly charred = new Map<Prop, number>();
  private charT = 0;
  /** Overheating, per car: seconds driven hard (cools when eased off). */
  private readonly hot = new WeakMap<Vehicle, number>();
  /** Guest: when a shown wreck was first seen (it is taken to burn a while). */
  private readonly wreckSeen = new WeakMap<Vehicle, number>();
  private smokeT = 0;
  private toldHot = false;
  private readonly rng = new RNG(4471);
  private readonly seen = new WeakSet<Vehicle>();
  private readonly bars: Beacons;
  private readonly drops: THREE.InstancedMesh;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly dir = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private told = false;
  private hooked = false;
  /** Guest: the host's engines shown here (their light bars and sirens). */
  private readonly dressed = new Set<Vehicle>();
  /** The lines laid from the pump panel to each nozzle. */
  private readonly lines: THREE.InstancedMesh;
  private scanT = 0;

  constructor(private readonly game: Game) {
    this.bars = new Beacons(game);
    const mat = new THREE.MeshBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.75, depthWrite: false });
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4), mat, DROPS * 4);
    this.drops.count = 0; this.drops.frustumCulled = false;
    game.scene.add(this.drops);
    const hose = new THREE.MeshStandardMaterial({ color: 0xc9b27a, roughness: 0.85 });
    this.lines = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), hose, 8);
    this.lines.count = 0; this.lines.frustumCulled = false;
    game.scene.add(this.lines);
    capFull = () => this.full();
    igniteHook = (x, z, r, o) => this.igniteAt(x, z, r, o);
    game.on('impact', (e) => this.onImpact(e.vehicle, e.speed, e.other, e.x, e.z));
  }

  /** Is the cap reached? (A guest counts the cars it is shown alight, and its own.) */
  private full(): boolean { return this.burning() >= MAX_BLAZES; }

  /** Is this car this browser's to light? (The host's or a lone browser's town cars; anybody's own car.) */
  private mine(v: Vehicle): boolean {
    if (v.shared || v.wreck || v.sunk || v.removed || (v as { puppet?: boolean }).puppet) return false;
    if (this.guest()) return v === this.game.player.vehicle || !!v.held || !!v.lent;
    return true;
  }

  /**
   * Light a car by the weapons' rules: its health goes under BURN_AT, so its driver gets out and it goes up as any car
   * does. For the tests too. Returns false if it was not this browser's to light, already alight, or the cap is full.
   */
  ignite(v: Vehicle, why: Why): boolean {
    if (!this.mine(v) || v.health < BURN_AT || this.full()) return false;
    v.health = BURN_AT - 1 - this.rng.next() * 3;
    this.stats[why]++;
    const g = this.game;
    if (v === g.player.vehicle) {
      g.hud.toast(v.spec.kind === 'bolt' ? 'The battery is on fire. Lithium does not do small fires. GET OUT.' : this.rng.pick(({
        crash: ['That crash set the car on fire. Physics would like a word.', 'You hit that hard enough to start a fire. Impressive. Leave.'],
        fall: ['Cars are not built to land like that. This one has caught fire about it.'],
        tank: ['Somebody shot the fuel tank. It is your fuel tank. Get out.'],
        overheat: ['The engine has stopped overheating and started burning. Out. Now.'],
        heat: ['You parked in a fire. The car has caught it. Out you get.', 'Driving through fire: it turns out fire wins.'],
      } as Record<Why, string[]>)[why]), 4);
    }
    return true;
  }

  /** A hard crash or a big landing (vehicle.ts emits 'impact'): now and then the car goes up, the harder the likelier. */
  private onImpact(v: Vehicle, speed: number, other: Vehicle | null, x: number, z: number): void {
    const g = this.game;
    if (g.state !== 'play') return;
    // A landing is reported at the car's own middle, at 0.45 of the speed down.
    if (!other && x === v.x && z === v.z) {
      const land = speed / 0.45;
      if (land >= FALL_MIN && this.mine(v) && this.rng.next() < CRASH_P * clamp((land - FALL_MIN + 2) / FALL_SPAN, 0, 1)) this.ignite(v, 'fall');
      return;
    }
    if (speed < CRASH_MIN) return;
    const p = CRASH_P * clamp((speed - CRASH_MIN + 3) / CRASH_SPAN, 0, 1);
    for (const c of other ? [v, other] : [v]) {
      // Head on: the blow landed on the front third.
      const along = (x - c.x) * Math.sin(c.h) + (z - c.z) * Math.cos(c.h);
      if (along > c.hl * 0.33 && this.mine(c) && this.rng.next() < p) this.ignite(c, 'crash');
    }
  }

  private guest(): boolean { return this.game.net?.shared?.mode === 'guest'; }

  private dry(): boolean {
    const s = this.game.sky;
    return s.weather !== 'rain' && s.weather !== 'snow' && s.wet < 0.15 && s.snowCover < 0.05;
  }

  /** Fires alight right now: the blazes and the cars burning that are not wrecks yet. */
  private burning(): number {
    let n = this.blazes.length + extraFires();
    for (const v of this.game.vehicles.list) if (!v.wreck && !v.sunk && v.health < BURN_AT) n++;
    return n;
  }

  /**
   * A badly hurt car driven hard overheats: black smoke and a warning first, then flames. Every car this browser counts
   * that somebody is driving (a guest: its own).
   */
  private overheat(dt: number): void {
    const g = this.game, fx = g.fx.emitters;
    const puff = (this.smokeT -= dt) <= 0;
    if (puff) this.smokeT = 0.07;
    for (const v of g.vehicles.list) {
      if (!v.driver || v.health >= HOT_AT || v.health < BURN_AT || !this.mine(v) || this.isTruck(v)) { if (this.hot.has(v)) this.hot.delete(v); continue; }
      const sp = Math.abs(v.speed), hard = (v.ctl.accel > 0.7 && sp > 8) || sp > 24;
      let h = this.hot.get(v) ?? 0;
      h = hard ? h + dt * (1 + (HOT_AT - v.health) / 40) : Math.max(0, h - dt * 0.8);
      if (h >= SMOKE_AFTER) {
        // Heavier smoke: the engine's own smoke goes black under 25 health (fx/particles.ts), and puffs from under the bonnet.
        if (v.health > 23) v.health = Math.max(23, v.health - dt * 2);
        if (puff) fx.oilSmoke(v.x + Math.sin(v.h) * v.hl * 0.75, v.y + v.spec.height * 0.75, v.z + Math.cos(v.h) * v.hl * 0.75, v.vx * 0.5, v.vz * 0.5);
        if (!this.hot.has(v) || (this.hot.get(v) ?? 0) < SMOKE_AFTER) {
          this.stats.smoke++;
          if (v === g.player.vehicle && !this.toldHot) {
            this.toldHot = true;
            g.hud.toast('The temperature needle has left the dial. It is now somewhere in the glovebox. Ease off.', 4);
          }
        }
      }
      if (h >= FLAME_AFTER) {
        if (this.ignite(v, 'overheat')) { this.hot.delete(v); continue; }
        h = FLAME_AFTER;
      }
      this.hot.set(v, h);
    }
  }

  /** Guest: its own car is warmed by the burning cars it is shown (the host's lingering blazes are the host's). */
  private guestHeat(dt: number): void {
    const g = this.game, me = g.player.vehicle;
    if (!me || !this.mine(me) || me.health < BURN_AT) return;
    let n = 0;
    for (const o of g.vehicles.list) {
      if (o === me || o.sunk) continue;
      let hot = !o.wreck && o.health < BURN_AT;
      if (o.wreck) {
        const t0 = this.wreckSeen.get(o) ?? g.time;
        this.wreckSeen.set(o, t0);
        hot = g.time - t0 < 30;
      }
      if (!hot) continue;
      if (++n > MAX_BLAZES) return;
      const bolt = o.spec.kind === 'bolt';
      this.warm(me, o.x, o.z, 2, bolt ? BOLT_HEAT_R : HEAT_R, HEAT_RATE * (bolt ? BOLT_HEAT_RATE : 1), dt);
    }
  }

  /** Warm car o from a fire at (x, z) of radius r: within `reach` of a gap, faster the closer, THROUGH times inside it. */
  private warm(o: Vehicle, x: number, z: number, r: number, reach: number, rate: number, dt: number): void {
    const dx = o.x - x, dz = o.z - z;
    if (Math.abs(dx) > 18 || Math.abs(dz) > 18) return;
    const gap = Math.hypot(dx, dz) - r - o.hw * 1.4;
    if (gap >= reach) return;
    const was = o.health;
    const k = gap < -0.4 ? THROUGH : 1 - Math.max(0, gap) / reach;
    o.health = Math.max(0, o.health - rate * k * dt);
    if (o.health < BURN_AT && was >= BURN_AT) {
      // Over the line: lit by the same rules as the other ways (and counted), or held at it while the cap is full.
      o.health = was;
      if (this.ignite(o, 'heat')) this.stats.spread++;
      else o.health = BURN_AT;
    }
  }

  update(dt: number): void {
    const g = this.game;
    if (g.state !== 'play' && g.state !== 'paused') return;
    if (g.state === 'paused') { this.draw(); return; }
    this.hook();
    if (this.guest()) { this.clearAll(); this.dress(); this.guestHeat(dt); this.overheat(dt); this.draw(); return; }
    if (this.dressed.size) this.undress();
    this.scan(dt);
    this.spread(dt);
    this.warmProps(dt);
    this.restoreChars(dt);
    this.overheat(dt);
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
      if (this.blazes.length + extraFires() >= MAX_BLAZES) continue;
      this.light('wreck', v.x, v.z, v, 0);
    }
  }

  /** Light a blaze. A test can light one with a car (a wreck) or with null (grass). */
  light(kind: BlazeKind, x: number, z: number, v: Vehicle | null, gen: number): Blaze | null {
    if (this.blazes.length + extraFires() >= MAX_BLAZES) return null;
    const y = v ? v.y : groundAt(x, z), bat = !!v && v.spec.kind === 'bolt';
    const base = kind === 'grass' ? 0.8 : bat ? BOLT_SCALE : 1.15;
    const b: Blaze = {
      kind, x, y, z, v, fire: this.game.fx.emitters.fire(x, y + (v ? 0.9 : 0.15), z, base),
      life: kind === 'grass' ? GRASS_BURN : WRECK_BURN * (bat ? BOLT_LIFE : 1), age: 0, water: 0, gen, sparkT: 3 + this.rng.next() * 3, truck: null,
      battery: bat, need: kind === 'grass' ? DOUSE_GRASS : DOUSE_WRECK * (bat ? BOLT_DOUSE : 1), base, smoulder: 0, relit: 0, prop: null,
    };
    b.fire.battery = bat ? 1 : 0;
    // Soot on the ground under it (fx/particles.ts scorch decals; unit 2b): a car leaves a big black stain, grass a patch.
    this.game.fx.emitters.scorch(x, z, kind === 'grass' ? 2.2 : bat ? 4 : 3.2);
    this.blazes.push(b);
    if (kind === 'grass') this.stats.grass++; else this.stats.lit++;
    return b;
  }

  // ── Burning props ──────────────────────────────────────────────────────────

  private propsAlight(): number { let n = 0; for (const b of this.blazes) if (b.kind === 'prop') n++; return n; }
  private propBurning(p: Prop): boolean { for (const b of this.blazes) if (b.prop === p) return true; return false; }

  /** Can this prop catch now? (It burns, is standing, not burnt already, not alight, and there is room.) */
  private canCatch(p: Prop): Fuel | null {
    const f = furniture.fuelOf(p);
    if (!f || !p.alive || this.charred.has(p) || this.propBurning(p)) return null;
    if (this.propsAlight() >= MAX_PROPS || this.full()) return null;
    return f;
  }

  /** Light a bin, bench or news box (gen 2: lit by another prop's embers, throws none). For the tests too. */
  lightProp(p: Prop, gen = 1): Blaze | null {
    const f = this.canCatch(p);
    if (!f) return null;
    const y = groundAt(p.x, p.z);
    const b: Blaze = {
      kind: 'prop', x: p.x, y, z: p.z, v: null, fire: this.game.fx.emitters.fire(p.x, y + PROP_Y[f], p.z, PROP_SCALE[f]),
      life: PROP_BURN[f] * (0.85 + this.rng.next() * 0.3), age: 0, water: 0, gen, sparkT: 5 + this.rng.next() * 4, truck: null,
      battery: false, need: DOUSE_PROP, base: PROP_SCALE[f], smoulder: 0, relit: 0, prop: p,
    };
    b.fire.battery = 0;
    this.game.fx.emitters.scorch(p.x, p.z, 1.5);
    this.blazes.push(b);
    this.propHeat.delete(p);
    this.stats.props++;
    return b;
  }

  /** Every fire warms the props beside it; a few seconds of it and they catch. Props nobody warms cool off. */
  private warmProps(dt: number): void {
    const now = this.game.time, col = this.game.col;
    const src = (x: number, z: number, r: number, k: number, reach: number, gen: number): void => {
      col.forProps(x, z, r + reach + 0.6, (p) => {
        if (!furniture.fuelOf(p) || this.charred.has(p) || this.propBurning(p)) return;
        const gap = Math.hypot(p.x - x, p.z - z) - r - p.r;
        if (gap >= reach) return;
        let e = this.propHeat.get(p);
        if (!e) this.propHeat.set(p, (e = { h: 0, t: now }));
        e.t = now;
        e.h += dt * k * (gap < 0 ? 1.6 : 1 - (gap / reach) * 0.7);
        if (e.h >= PROP_CATCH && this.lightProp(p, gen)) this.stats.propSpread++;
        else if (e.h >= PROP_CATCH) e.h = PROP_CATCH;
      });
    };
    for (const b of this.blazes) {
      if (b.water > 0.01 || b.smoulder > 0) continue;
      if (b.kind === 'prop') { if (b.gen < 2) src(b.x, b.z, 0.5, EMBER_K, EMBER_REACH, 2); }
      else src(b.x, b.z, b.kind === 'grass' ? 1.2 : 2.2, b.battery ? 1.8 : 1, PROP_REACH, 1);
    }
    for (const v of this.game.vehicles.list) if (!v.wreck && !v.sunk && v.health < BURN_AT && !v.shared) src(v.x, v.z, 2, v.spec.kind === 'bolt' ? 1.8 : 1, PROP_REACH, 1);
    for (const [p, e] of this.propHeat) if (e.t !== now && (e.h -= dt * 0.5) <= 0) this.propHeat.delete(p);
  }

  /** Burnt out (or put out): the prop is left charred, and in a long while, out of sight, it is put right. */
  private char(p: Prop): void {
    if (this.charred.has(p)) return;
    this.charred.set(p, this.game.time);
    furniture.char(p, true);
    this.stats.charred++;
  }

  private restoreChars(dt: number): void {
    if ((this.charT -= dt) > 0 || !this.charred.size) return;
    this.charT = 2;
    const now = this.game.time;
    for (const [p, t] of this.charred) {
      if (now - t < CHAR_LAST || this.inView(p.x, p.z)) continue;
      this.charred.delete(p);
      furniture.char(p, false);
      this.stats.restored++;
    }
  }

  /** igniteAt()'s worker. */
  igniteAt(x: number, z: number, radius: number, o: IgniteOpts = {}): number {
    const g = this.game;
    if (this.guest() || (g.state !== 'play' && g.state !== 'paused')) return 0;
    let n = 0;
    g.col.forProps(x, z, radius + 1, (p) => {
      if (Math.hypot(p.x - x, p.z - z) - p.r < radius && this.lightProp(p)) { n++; this.stats.propBlast++; }
    });
    if (o.cars && o.cars > 0) {
      for (const v of g.vehicles.list) {
        if (v.wreck || v.sunk || v.shared || v.health < BURN_AT || this.isTruck(v) || !this.mine(v)) continue;
        if (Math.hypot(v.x - x, v.z - z) - v.hw > radius) continue;
        const was = v.health;
        v.health = Math.max(0, v.health - o.cars);
        if (v.health < BURN_AT) { v.health = was; if (!this.ignite(v, 'heat')) v.health = BURN_AT; }
      }
    }
    if (o.grass && this.dry() && !isWater(x, z) && (!g.plan.streets || g.plan.streets.clearOfRoads(x, z, 1.5))) {
      let grass = 0, close = false;
      for (const b of this.blazes) { if (b.kind === 'grass') grass++; if (b.kind !== 'prop' && Math.hypot(b.x - x, b.z - z) < 3) close = true; }
      if (!close && grass < MAX_GRASS && !this.full() && this.light('grass', x, z, null, 1)) n++;
    }
    return n;
  }

  /** Every fire warms the parked cars beside it. */
  private spread(dt: number): void {
    const list = this.game.vehicles.list;
    if (this.burning() >= MAX_BLAZES) return;
    // Any car, moving or parked, the player's too (not the engines: they came to put it out).
    const heat = (x: number, z: number, r: number, self: Vehicle | null, bolt: boolean, k = 1): void => {
      for (const o of list) {
        if (o === self || o.wreck || o.sunk || o.shared || o.health < BURN_AT || this.isTruck(o)) continue;
        this.warm(o, x, z, r, bolt ? BOLT_HEAT_R : HEAT_R, HEAT_RATE * k * (bolt ? BOLT_HEAT_RATE : 1), dt);
      }
    };
    for (const b of this.blazes) if (b.water <= 0.01 && b.smoulder <= 0) heat(b.x, b.z, b.kind === 'grass' ? 1.2 : b.kind === 'prop' ? 0.5 : 2.2, b.v, b.battery, b.kind === 'prop' ? PROP_HEAT : 1);
    for (const v of list) if (!v.wreck && !v.sunk && v.health < BURN_AT && !v.shared) heat(v.x, v.z, 2, v, v.spec.kind === 'bolt');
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
      // A battery that only seems out: it hisses, steams, and goes up again.
      if (b.smoulder > 0) {
        b.fire.scale = 0.12; b.fire.battery = 0.35;
        if (this.rng.next() < dt * 8) g.fx.emitters.steam(b.x + (this.rng.next() - 0.5) * 1.6, b.y + 0.3, b.z + (this.rng.next() - 0.5) * 1.6, 0, 0, 0.8);
        if ((b.smoulder -= dt) <= 0) {
          b.smoulder = 0; b.relit++; b.water = 0; b.need *= RELIGHT_MORE; b.fire.battery = 1; b.age = CALL_AFTER;
          this.stats.relit++;
          if (Math.hypot(g.player.x - b.x, g.player.z - b.z) < 90) g.hud.toast(this.rng.pick([
            'The Bolt has reconsidered. Battery fires do that.',
            'It was not out. It was thinking. It is on fire again.',
          ]), 4);
        }
        continue;
      }
      // Rain puts grass out by itself, and wrecks slowly (a battery barely notices).
      if (!dry) b.life -= dt * (b.kind === 'grass' ? 6 : b.battery ? 0.3 : 1);
      const need = b.need;
      b.fire.scale = b.base * clamp(1 - b.water / need, 0.25, 1);
      if (b.water >= need) {
        if (b.battery && b.relit === 0) {
          // Looks out. Is not. The crew packs up (no target), and it hisses a few seconds.
          b.smoulder = RELIGHT_MIN + this.rng.next() * RELIGHT_SPAN;
          this.stats.seemsOut++;
          g.fx.emitters.splash(b.x, b.z, true);
          if (b.truck && b.truck.target === b) b.truck.target = null;
          b.truck = null;
          if (Math.hypot(g.player.x - b.x, g.player.z - b.z) < 90) g.hud.toast('The Bolt is out. The Bolt is hissing. Nobody likes the hissing.', 4);
          continue;
        }
        this.out(i, true); continue;
      }
      if (b.life <= 0) { this.out(i, false); continue; }
      // Dry weather: the grass beside it catches now and then.
      if (dry && b.water <= 0 && (b.sparkT -= dt) <= 0) {
        b.sparkT = 4 + this.rng.next() * 4;
        if (b.gen < 3 && this.rng.next() < (b.kind === 'prop' ? 0.2 : 0.45)) this.catchGrass(b);
      }
    }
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
    if (b.prop) { this.char(b.prop); if (doused) this.stats.propDoused++; }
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
      if (b.truck || b.age < CALL_AFTER || b.smoulder > 0) continue;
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
      try { v = g.vehicles.spawn(ENGINE_KIND, x, z, Math.atan2(dx, dz), SPECS[ENGINE_KIND].colors[0]); } finally { if (S) setGroundHint(); }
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
      crew: [], out: 0, wid: 0,
    };
    this.trucks.push(t);
    this.units.push({ v, state: 'drive' });
    return t;
  }

  removeTruck(t: Truck): void {
    this.dropTruck(t, true);
    if (!t.v.removed) this.game.vehicles.remove(t.v);
    this.stats.gone++;
  }

  /** The department lets go of an engine: crew, books (and, freeWid, its number on the wire). The car itself stays. */
  private dropTruck(t: Truck, freeWid: boolean): void {
    for (const c of t.crew) this.game.people.remove(c.p);
    t.crew.length = 0;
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
      if (d < bd && b.smoulder <= 0 && (!b.truck || b.truck === t)) { bd = d; best = b; }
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
    if (t.state === 'drive') {
      if (!t.target || !this.blazes.includes(t.target)) { t.target = this.nextTarget(t); if (t.target) t.target.truck = t; }
      if (!t.target) { this.leave(t); return; }
      t.gx = t.target.x; t.gz = t.target.z;
      const d = Math.hypot(t.gx - v.x, t.gz - v.z);
      if (d < PARK_AT || (d < PARK_AT + 10 && Math.abs(v.speed) < 1 && t.stuck > 0.6)) { this.arrive(t); return; }
      // Hopelessly stuck out of sight: the dispatcher's map has a shortcut.
      if (t.t > 75 && !this.inView(v.x, v.z)) { this.hop(t); }
      // A loaded engine stops slowly: ease off well before the fire, or it ends up with its bumper in it.
      this.route(t, t.gx, t.gz, Math.max(5, Math.min(17, 3 + (d - PARK_AT) * 0.45)), dt);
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
    // Down out of the crew cab's back doors, one each side.
    for (const side of [-1, 1]) {
      const x = v.x - c * side * (v.hw + 0.6) + s * CREW_DOOR, z = v.z + s * side * (v.hw + 0.6) + c * CREW_DOOR;
      const p = g.people.spawn(x, z, v.h, { ...CREW_LOOK, skin: [0xc68e6a, 0x8d5a3b, 0xe2b594, 0x6b4630][this.rng.int(0, 3)] });
      t.crew.push({ p, dx: 0, dz: 1, on: false });
    }
    if (Math.hypot(g.player.x - v.x, g.player.z - v.z) < 90) g.hud.toast(this.rng.pick([
      'The Fire Department has arrived. Please stand back and look sorry.',
      'Engine No. 9, on scene. It used to be a tow truck. It got better.',
      'Firefighters on scene. They have seen worse. Not much worse.',
    ]), 4);
  }

  /** The crew walk up to the fire and play water on it until nothing near the engine burns. */
  private work(t: Truck, dt: number): void {
    const v = t.v;
    if (!t.target || !this.blazes.includes(t.target) || t.target.smoulder > 0) { t.target = this.nextTarget(t); if (t.target) t.target.truck = t; }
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
    // Water on fire: white steam boils off where it lands, lit from below by the flames (fx/particles.ts, unit 6).
    if ((car ? car.health < BURN_AT : t.target !== null) && Math.random() < dt * 9 * wet) {
      this.game.fx.emitters.steam(fx + (Math.random() - 0.5) * 2.4, groundAt(fx, fz) + 0.5 + Math.random() * 0.8, fz + (Math.random() - 0.5) * 2.4, 0, 0, 1, 0.3);
    }
    if (car) {
      const was = car.health;
      car.health = Math.min(100, car.health + 14 * wet * dt / (car.spec.kind === 'bolt' ? BOLT_DOUSE : 1));
      if (was < BURN_AT && car.health >= BURN_AT) this.stats.saved++;
    } else if (t.target) t.target.water += dt * wet * 0.6;
    // Cars alight within reach of the water are cooled with it.
    for (const o of this.game.vehicles.list) {
      if (o === car || o.wreck || o.sunk || o.shared || o.health >= BURN_AT + 8) continue;
      if (Math.hypot(o.x - fx, o.z - fz) < 6) {
        const w = 10 * wet * dt / (o.spec.kind === 'bolt' ? BOLT_DOUSE : 1);
        if (o.health < BURN_AT && o.health + w >= BURN_AT) this.stats.saved++;
        o.health = Math.min(100, o.health + w);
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

  /** The light bar's lenses on the roof of an engine. */
  private bar(v: Vehicle, phase: number): void {
    const s = Math.sin(v.h), c = Math.cos(v.h);
    this.bars.bar(v.x + s * BAR_ALONG, v.y + BAR_UP, v.z + c * BAR_ALONG, v.h, phase);
  }

  private draw(): void {
    const bars = this.bars;
    bars.begin();
    let n = 0, nl = 0;
    const m = this.m4, now = this.game.time;
    for (const t of this.trucks) {
      const v = t.v, sh = Math.sin(v.h), ch = Math.cos(v.h);
      if (t.state !== 'leave') this.bar(v, t.phase);
      t.crew.forEach((c, k) => {
        if (t.state !== 'work' || nl >= 8) return;
        // The line off the pump panel (on the nozzle's side of the engine) along the ground to the nozzle.
        const side = (c.p.x - v.x) * ch - (c.p.z - v.z) * sh >= 0 ? -1 : 1;
        const al = PANEL_ALONG - k * 0.35, off = v.hw + 0.05;
        const px = v.x + sh * al - ch * side * off, pz = v.z + ch * al + sh * side * off;
        const py = groundAt(px, pz) + 1.0;
        const ex = c.p.x - Math.sin(c.p.h) * 0.15, ez = c.p.z - Math.cos(c.p.h) * 0.15, ey = c.p.y + 0.06;
        const dx = ex - px, dy = ey - py, dz = ez - pz, len = Math.hypot(dx, dy, dz);
        if (len < 0.3) return;
        this.q.setFromUnitVectors(this.zAxis, this.dir.set(dx / len, dy / len, dz / len));
        m.compose(this.pos.set(px, py, pz), this.q, this.scl.set(1, 1, len));
        this.lines.setMatrixAt(nl++, m);
      });
      for (const c of t.crew) {
        if (!c.on) continue;
        // An arc from the nozzle to the fire, drops running along it.
        const p = c.p, ox = p.x + Math.sin(p.h) * 0.5, oz = p.z + Math.cos(p.h) * 0.5, oy = p.y + 1.25;
        const L = Math.hypot(c.dx, c.dz) || 1, ty = groundAt(p.x + c.dx, p.z + c.dz) + 0.9;
        // The jet's core: drops stretched along the arc so they run together into one rope of water (unit 6: they were
        // beads); real spray particles torn off it (fx/particles.ts water()), more and wider toward the far end, and mist.
        const ax = c.dx - Math.sin(p.h) * 0.5, az = c.dz - Math.cos(p.h) * 0.5, H = 1.2 + L * 0.12, fx = this.game.fx.emitters;
        for (let k = 0; k < DROPS && n < DROPS * 4; k++) {
          const f = ((k / DROPS) + now * 1.6) % 1;
          const x = ox + ax * f, z = oz + az * f;
          const y = oy + (ty - oy) * f + Math.sin(f * Math.PI) * H;
          const s = 0.45 + f * 0.8, ty2 = (ty - oy) + Math.cos(f * Math.PI) * Math.PI * H, tl = Math.hypot(ax, ty2, az) || 1;
          this.q.setFromUnitVectors(this.zAxis, this.dir.set(ax / tl, ty2 / tl, az / tl));
          m.compose(this.pos.set(x, y, z), this.q, this.scl.set(s * 0.55, s * 0.55, 3.2 + f * 2));
          this.drops.setMatrixAt(n++, m);
        }
        const sp = 1.6 * Math.hypot(ax, az, ty - oy) + 4;
        for (let k = 0; k < 3; k++) {
          const f = Math.random(), x = ox + ax * f, z = oz + az * f, y = oy + (ty - oy) * f + Math.sin(f * Math.PI) * H;
          const ty2 = (ty - oy) + Math.cos(f * Math.PI) * Math.PI * H, tl = Math.hypot(ax, ty2, az) || 1;
          fx.water(x, y, z, ax / tl * sp, ty2 / tl * sp, az / tl * sp, f);
        }
      }
    }
    for (const v of this.dressed) this.bar(v, (v.id * 0.37) % 1);
    bars.end();
    this.drops.count = n;
    this.drops.instanceMatrix.needsUpdate = true;
    this.lines.count = nl;
    this.lines.instanceMatrix.needsUpdate = true;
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
        // (The shown car is spawned as the engine from the wrecker's index and ENGINE_PAINT: its kind says it all.)
        if (v.spec.kind !== ENGINE_KIND) return false;
        void paint;
        this.undress();
        const t = this.makeTruck(v, v.x, v.z), tr = sh.sim;
        t.wid = host && tr && tr.holdWid(wid) ? wid : 0;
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

  /**
   * Guest: every engine of the host's being shown here (net/shared.ts spawns the kind 'engine' for the wrecker's index
   * with ENGINE_PAINT, vehicleSpecs.ts fromWire) gets its light bar and the siren.
   */
  private dress(): void {
    const sh = this.game.net?.shared, kind = KINDS.indexOf('tow');
    if (!sh) return;
    const live = new Set<Vehicle>();
    sh.eachShown((_wid, v, k, paint) => {
      if (v.spec.kind !== ENGINE_KIND || k !== kind || paint !== ENGINE_PAINT || v.removed || v.wreck) return;
      live.add(v);
      if (!this.dressed.has(v)) { this.dressed.add(v); this.units.push({ v, state: 'drive' }); }
    });
    for (const v of this.dressed) if (!live.has(v)) {
      this.dressed.delete(v);
      const u = this.units.findIndex((o) => o.v === v); if (u >= 0) this.units.splice(u, 1);
    }
  }

  private undress(): void {
    for (const v of this.dressed) {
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

  /** For the tests: the props that burn within r of (x, z), with what they burn as, and whether alight, charred or warming. */
  propsNear(x: number, z: number, r: number): { p: Prop; fuel: Fuel; x: number; z: number; burning: boolean; charred: boolean; heat: number }[] {
    const out: { p: Prop; fuel: Fuel; x: number; z: number; burning: boolean; charred: boolean; heat: number }[] = [];
    this.game.col.forProps(x, z, r, (p) => {
      const f = furniture.fuelOf(p);
      if (f && Math.hypot(p.x - x, p.z - z) < r) out.push({ p, fuel: f, x: p.x, z: p.z, burning: this.propBurning(p), charred: this.charred.has(p), heat: +(this.propHeat.get(p)?.h ?? 0).toFixed(2) });
    });
    return out;
  }

  /** For the tests: ent/weapons.ts's fuel-tank question. */
  readonly tankHit = tankHit;

  /** For the tests. */
  info(): { blazes: { kind: string; x: number; z: number; water: number; age: number; battery: boolean; need: number; smoulder: number; relit: number; scale: number; fuel: Fuel | null; life: number }[]; trucks: { state: string; kind: string; x: number; z: number; crew: number; spraying: number; d: number }[]; stats: FireDept['stats'] } {
    return {
      blazes: this.blazes.map((b) => ({
        kind: b.kind, x: +b.x.toFixed(1), z: +b.z.toFixed(1), water: +b.water.toFixed(2), age: +b.age.toFixed(1),
        battery: b.battery, need: +b.need.toFixed(1), smoulder: +b.smoulder.toFixed(1), relit: b.relit, scale: +b.fire.scale.toFixed(2),
        fuel: b.prop ? furniture.fuelOf(b.prop) : null, life: +b.life.toFixed(1),
      })),
      trucks: this.trucks.map((t) => ({
        state: t.state, kind: t.v.spec.kind, x: +t.v.x.toFixed(1), z: +t.v.z.toFixed(1), crew: t.crew.length, spraying: t.crew.filter((c) => c.on).length,
        d: t.target ? +Math.hypot(t.target.x - t.v.x, t.target.z - t.v.z).toFixed(1) : -1,
      })),
      stats: { ...this.stats },
    };
  }
}

