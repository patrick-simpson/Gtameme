// How cars drive and how they are drawn.
//
// The physics is arcade and hand-rolled (PLAN.md, "Vehicle physics design"):
// velocity is split into a part along the nose and a part across it, the nose
// is steered like a bicycle, and the sideways part is bled off by the tires.
// Everything interesting (drifts, handbrake turns, catching a slide) falls out
// of how fast that sideways part is allowed to die.
//
// Height is tracked per axle rather than per car. Each axle falls under
// gravity and lands on groundAt(), taking the speed the ground is rising at,
// so a ramp throws the front wheels first and the rear a moment later and the
// car leaves nose-up with no special case. Curbs are told apart from ramps by
// looking a short way ahead: a ramp keeps rising, a curb does not.
//
// Parked cars sleep. A sleeping car costs three comparisons a frame and keeps
// its instance matrices cached until something touches it.
//
// Signs: pitch > 0 is nose up, roll > 0 leans to the right. Steering > 0 is to
// the right, which DEcreases the heading (see core/util.ts).

import * as THREE from 'three';
import { stage } from '../core/warmup';
import { flip, sendRange } from '../core/flip';
import { assets } from '../core/assets';
import type { Game } from '../core/game';
import { carSsr, ssrWanted } from '../core/post';
import { kid } from '../core/kid';
import type { Vehicle, VehicleControls, VehiclesApi } from '../core/api';
import { RNG, clamp, clamp01, damp, smooth } from '../core/util';
import { SPECS, isCycleKind, type VehicleKind, type VehicleSpec } from './vehicleSpecs';
import { vehicleModel, wheelGeometry, type VehicleModel } from './vehicleModels';
import { loadVehicleAssets, SHEET_TEXELS, type CarMaps, type SendCell, type VehicleAsset } from './vehicleAssets';
import { BRIDGE, groundAt, setGroundHint, terrainAt, WATER_Y } from '../world/plan';
import { waterLevelAt } from '../world/mainland';
import { AQUA_S, roads } from '../world/roadCond';
import { heaveAt } from '../world/seasonData';
import type { Box, Prop } from '../world/collide';
import { CarDamage, LooseParts, damageShader, dent, partCaps, scrape, shaderValues, HEAD_L, HEAD_R, TAIL_L, TAIL_R, DROP_DOOR_L, DROP_DOOR_R, DROP_HOOD, DROP_WHEEL } from './carDamage';

const STEP = 1 / 120;
/** Heavier than real gravity: jumps land sooner and cars feel planted. */
const GRAV = 13;
/** A rise taller than this in one stride is a wall, not a bump. */
const WALL = 0.7;

// The spec's `accel` is the shove off the line. These scale it so the stopwatch
// reads what the brief asks for (sedan 0-60 in about 8 s, sports about 4 s).
const ACCEL_K = 0.63;
// The bus tops out at 60 mph, so its 0-60 time is nearly its whole run; without
// help it takes most of a minute.
// The sedan and the hatch are what a stranger drives first, so they get a little more than their sheet says.
const ACCEL_TUNE: Partial<Record<VehicleKind, number>> = { bike: 1.5, scooter: 1.25, bus: 1.7, tow: 1.15, engine: 1.3, van: 1.1, sedan: 1.13, hatch: 1.14 };
/** Feet off the pedals, the heavy ones lose speed faster. */
const COAST: Partial<Record<VehicleKind, number>> = { bus: 1.5, tow: 1.5, van: 1.2, engine: 1.5 };
/** The engine's pull would run out this far past top speed; a governor cuts it at top speed instead, so cars reach their figure rather than creep up on it. */
const OVERRUN = 1.08;

/** Sideways speed (m/s) at which the tires let go, and the lower one at which they bite again. */
const SLIDE_IN = 2.6, SLIDE_OUT = 1.2;
/** Cornering force the steering may ask for, as a multiple of grip. Kept under SLIDE_IN so steering alone never spins a car. */
const CORNER = 1.45;
/** How hard a sliding car's nose is pulled back toward the way it is travelling, 1/s. */
const ALIGN = 2.2;
/** Car against car: enough bounce that a shunt sends the other one rolling. */
const RESTITUTION = 0.22;
/** Car against masonry: almost none, or a crash plays like a bumper car and throws the player back into the road. */
const WALL_REST = 0.07;
/** Water over the wheels deeper than this floats the car off; anything shallower is waded through. */
const DEEP = 0.9;
/** Seconds a ditched car ploughs into the sea before it is written off and the driver climbs out. */
const DITCH = 0.55;
const MARKS = 768, MARK_LIFE = 16, PUFFS = 96;
/** Closing speed (m/s) above which a hit is reported and costs health. */
const HARD_HIT = 3;
/** Multiplayer: how long a knock a guest reported and the same knock seen here count as one, seconds. */
const NET_HIT_S = 0.3;
/** Another player's car: how much further off than touching it is still watched (m); how long the side this car was on is remembered (s); and how deep an overlap on a different axis may be and still count as a new contact (m). */
const PUPPET_REACH = 6, SEP_KEEP_S = 0.5, SEP_SHALLOW = 0.3;
const DAMAGE = 1.5;

const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion(), _qg = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qs = new THREE.Quaternion();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _o = new THREE.Vector3();

/**
 * Two switchable hooks for the stunt park (world/stuntRide.ts), both null unless something sets them, and both
 * consulted for the player's own car only. step: called before a physics step; returning true means the hook moved
 * the car itself this step (the loop and the wall ride hold a car to track the height map cannot describe).
 * pose: may turn the body and wheels (q, qw) about their origins (p, pw) before the matrices are written: a car
 * upside down in the loop, or a flip in the air.
 */
export const carHooks: {
  step: ((c: Vehicle, dt: number) => boolean) | null;
  pose: ((c: Vehicle, q: THREE.Quaternion, p: THREE.Vector3, qw: THREE.Quaternion, pw: THREE.Vector3) => void) | null;
} = { step: null, pose: null };
const _col = new THREE.Color();
/** Scratch for Vehicles.farPut: a matrix, a scale, and the last paint converted (most far cars share a few paints). */
const _fm = new Float32Array(16), _fs = new THREE.Vector3(), _fc = new Float32Array(3);
let _fcHex = -1;
/**
 * Draws one far car (Vehicles.farPut): kind, pose (road point under its middle, heading, pitch, roll), size 0..1, paint,
 * lamps (1 lit, 2 braking, 4 driven). True when it was in range and view.
 */
export type FarPut = (kind: VehicleKind, x: number, y: number, z: number, h: number, pitch: number, roll: number, k: number, color: number, lamp: number) => boolean;
const _cullCam = new THREE.PerspectiveCamera(), _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
/** The sun's shadow box is 130 m across and follows the camera's focus; cars within this of the focus are drawn into it. */
const SHADOW_R2 = 95 * 95, WHEEL_R2 = 320 * 320, FAR_WHEEL_R2 = 240 * 240;

/** Blender models swap to their simpler level past LOD_OUT and back inside LOD_IN; the gap stops a car at the line flickering. */
const LOD_IN2 = 58 * 58, LOD_OUT2 = 64 * 64;
/** The showroom level (interior, lamp internals, brake discs) is for the few cars within arm's reach: the player's and its neighbours. */
const NEAR_IN2 = 13 * 13, NEAR_OUT2 = 16 * 16, NEAR_MAX = 4;

/**
 * Local reflections (high preset): a small cube of the street round the player, redrawn one face a frame every few
 * seconds or when the player has moved on, and handed to every car material in place of the bare sky. Measured on the
 * development machine (frame 6.4 ms): a face costs about 4 ms, the blur rebuild about 5, so a refresh is seven
 * heavier frames; hence every four seconds at rest, and no oftener than every 1.5 s however fast the player drives.
 */
const ENV_SIZE = (typeof location !== 'undefined' && +(new URLSearchParams(location.search).get('envsize') ?? 0)) || 256, ENV_EVERY = 4, ENV_MOVE2 = 45 * 45, ENV_MIN = 1.5;

const _nearD = new Float32Array(NEAR_MAX), _nearC: (Car | null)[] = [null, null, null, null];

type Part = [geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean];

/** What one draw set is made of. Kept so the set can be rebuilt larger. */
interface SetParts {
  paint: Part;
  others: Part[];
  wheel: Part;
  /** The geometry whose lamp lenses take a per-instance glow, if any. */
  lampGeo: THREE.BufferGeometry | null;
}

// Instance buffers are only sent to the GPU when what is written into them differs from what is already there.
// Parked cars do not move, so most of the hundred-odd buffers the cars own are the same from one frame to the
// next, and on this GPU's driver every upload costs far more than its bytes (M6: 5 to 10 ms a frame for all of them).
/** Copy `len` values in; true if any was different. */
function put(a: Float32Array, at: number, src: Float32Array, len: number): boolean {
  let ch = false;
  for (let j = 0; j < len; j++) { const v = src[j]; if (a[at + j] !== v) { a[at + j] = v; ch = true; } }
  return ch;
}
function put1(a: Float32Array, k: number, x: number): boolean { const o = a[k]; a[k] = x; return a[k] !== o; }
function put3(a: Float32Array, k: number, x: number, y: number, z: number): boolean {
  const o0 = a[k], o1 = a[k + 1], o2 = a[k + 2];
  a[k] = x; a[k + 1] = y; a[k + 2] = z;
  return a[k] !== o0 || a[k + 1] !== o1 || a[k + 2] !== o2;
}
function put4(a: Float32Array, k: number, x: number, y: number, z: number, w: number): boolean {
  const o0 = a[k], o1 = a[k + 1], o2 = a[k + 2], o3 = a[k + 3];
  a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = w;
  return a[k] !== o0 || a[k + 1] !== o1 || a[k + 2] !== o2 || a[k + 3] !== o3;
}
const D_MAT = 1, D_COL = 2, D_DIRT = 4, D_LAMP = 8, D_LAMP2 = 16, D_WHEEL = 32, D_RIM = 64, D_DMG = 128;
const DMG_TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).get('dmgtest') === '1';
/** One car's damage numbers for the shader (carDamage.ts shaderValues): aDmg then aDmh. */
const _dmgV = new Float32Array(8);
/** Rim tints for a player's Garage (game/looks.ts RIM_COLORS index): multiplied into the wheel, so the dark tyre stays dark. */
const RIM_TINT = [0xffffff, 0x1c1c20, 0xffc860, 0xc08050, 0xff5040, 0x5a8cff];

/** One kind at one level of detail: the body meshes, which share a matrix buffer, and its wheels. */
interface DrawSet {
  parts: SetParts;
  /** Paint first. */
  body: THREE.InstancedMesh[];
  wheels: THREE.InstancedMesh;
  mats: Float32Array;
  cols: Float32Array;
  /** Per instance: dust, 0 to 1 (the paint shader's aDirt). */
  dirt: Float32Array;
  dirtAttr: THREE.InstancedBufferAttribute | null;
  wmats: Float32Array;
  /** Per wheel: rim tint (RIM_TINT). */
  wcols: Float32Array;
  /** Per instance: head, tail, brake, reverse; then left indicator, right indicator, daytime strip. */
  lamps: Float32Array | null;
  lamps2: Float32Array | null;
  lampAttr: THREE.InstancedBufferAttribute | null;
  lampAttr2: THREE.InstancedBufferAttribute | null;
  cap: number; wcap: number;
  n: number; nw: number;
  /** How many of the n instances (and nw wheels), counted from the front, are close enough to cast a shadow into view. */
  near: number; nwNear: number;
  /** Which buffers this frame's writes changed (D_MAT and the rest). */
  dirty: number;
  /** The buffers registered with core/flip.ts, to take back out when the set is rebuilt. */
  flips: THREE.BufferAttribute[];
  /** Per instance: the damage (carDamage.ts), zones and the rest. Zero for clean cars and at the far level. */
  dmg: Float32Array | null; dmh: Float32Array | null;
  dmgAttr: THREE.InstancedBufferAttribute | null; dmhAttr: THREE.InstancedBufferAttribute | null;
}

interface KindBatch {
  kind: VehicleKind;
  /** The procedural model: the fallback, and the source of whatever a file does not say. */
  proc: VehicleModel;
  /** What the rest of the game reads. Replaced when the kind's file arrives. */
  model: VehicleModel;
  /** One set, or nearest first for a Blender model above the low preset. */
  sets: DrawSet[];
  /** Which set draws a car at each of the three distances (showroom, street, far). */
  pick: [number, number, number];
  /** The file lights brake lamps as their own section. */
  sections: boolean;
  cap: number;
}

class Car implements Vehicle {
  x = 0; y = 0; z = 0;
  h = 0; pitch = 0; roll = 0;
  vx = 0; vy = 0; vz = 0;
  yawRate = 0;
  ctl: VehicleControls = { accel: 0, steer: 0, handbrake: false, horn: false };
  driver: 'player' | 'ai' | null = null;
  color = 0xffffff;
  finish = 0; rims = 0; hornKind: VehicleKind | null = null;
  /** The rim tint as drawn, linear. */
  rimShown = -1; rr = 1; rg = 1; rb = 1;
  health = 100;
  /** Dents, glass, lamps, bumpers, tyres (carDamage.ts). Null until the first hit. */
  dmg: CarDamage | null = null;
  onGround = true;
  airTime = 0;
  slip = 0;
  lights = false;
  /** Seconds of flashing the headlights left (game/emotes.ts): the lamps blink against whatever they would be. */
  flash = 0;
  sunk = false;
  /** Burnt out (ent/weapons.ts). Nobody drives a wreck, so it is inert already; this only says so. */
  wreck = false;
  /** Fuel or charge, 0 (empty) to 1 (full); -1 until somebody first drives it (game/fuel.ts). */
  fuel = -1;
  readonly hl: number;
  readonly hw: number;

  /** Placed by the network, not by physics (src/net/shared.ts): solid and immovable. See Vehicles.setShared. */
  shared = false;
  /** A mission or job of this player's holds it (core/api.ts): only the network reads this (src/net/held.ts). */
  held = false;
  removed = false;
  /** Another player's car (src/net/remote.ts): placed by the network, solid, and never moved from here. See Vehicles.ghost. */
  puppet = false;
  /** Multiplayer host: when a guest's reported knock last landed on this car, and what its own shown car has knocked out of it lately. */
  netT = -9; pupT = -9; pupV = 0;
  /**
   * The last other player's car this one was near, and the side of it this one was on while the two were still apart:
   * which of the four box axes parted them (0, 1: this car's nose and side; 2, 3: the other's), the sign along it, and
   * when. See Vehicles.collide.
   */
  sepB: Car | null = null; sepAx = 0; sepK = 1; sepT = -9;

  // Everything below is private to this file.
  asleep = true;
  /** Where it fell asleep, so a teleport by other code is noticed. */
  sx = 0; sz = 0; sh = 0;
  rest = 0;
  /** Radius of the circle around the whole body, for cheap rejects. */
  readonly rad: number;
  readonly invM: number;
  readonly invI: number;
  /** Smoothed steering, -1..1, and the front wheels' drawn angle. */
  steerPos = 0; steerAng = 0;
  sliding = false;
  /** Seconds left of loose handling after a knock, so the spin from a hit shows before the tires take charge again. */
  loose = 0;
  // Per-axle height state (front, rear).
  yF = 0; yR = 0; vyF = 0; vyR = 0; gF = 0; gR = 0;
  onF = true; onR = true;
  groundRoll = 0;
  /** Correction for the wheels straddling a curb, where the center line is on one level and a side on the other. */
  lift = 0;
  // Visual only.
  susp = 0; suspV = 0; rollV = 0; pitchV = 0;
  spinF = 0; spinR = 0;
  /** Acceleration along the nose in the last step, for the body's squat and dive. */
  along = 0;
  braking = false; reversing = false;
  sinkT = 0;
  hitT = 0;
  /** The hardest hit inside the hitT window (closing m/s), and the damage it has done so far. */
  hitPeak = 0; hitDmg = 0;
  /** Seconds to the next spark off a dragging hub (item 44). */
  sparkT = 0;
  /** In the sea but not yet written off: the half second of plough and spray before `sunk`. */
  ditch = false;
  dive = 0;
  /** Depth of water over the road under the wheels, m. */
  wade = 0;
  /** Height of the water's surface where the car is (sea level, or the mainland's pond and upper river). */
  wl = WATER_Y;
  /** On sand or shore turf rather than paving. */
  soft = false;
  /** Item 34: over a frost heave this step (so the bump is felt once, as the wheels cross it). */
  heaveIn = false;
  /** Item 45: the puddle under the wheels last step (-1 none), and seconds of aquaplaning left (the steering goes light). */
  puddleIn = -1;
  aquaT = 0;
  /** Seconds since the handbrake was let go, counted down from a short grace. */
  hbT = 0;
  // Skid marks: where each rear wheel last laid one.
  mkOn = false; mlx = 0; mlz = 0; mrx = 0; mrz = 0;
  puffT = 0;
  dead = false;
  // Render cache.
  stale = true;
  shown = -1; cr = 1; cg = 1; cb = 1;
  readonly mat = new Float32Array(16);
  readonly wmat: Float32Array;
  /** Which level of detail it was last drawn at: 0 showroom, 1 street, 2 far. */
  lod = 1;
  /** Frame stamp of the last frame it was among the few nearest the camera. */
  nearest = -1;
  /** The camera is in this car's cab (fx/cabView.ts draws the dash itself): the showroom level's own interior would show through it. */
  cab = false;
  /** Indicator: +1 left, -1 right, and when (game seconds) it cancels. */
  turn = 0; turnEnd = 0;
  /** How dusty it is, 0 showroom to 1 back from the quarry: fixed for the car's life, from its id. */
  dirt = 0;

  constructor(readonly id: number, readonly spec: VehicleSpec, readonly batch: KindBatch) {
    // Most cars are clean enough; a few have not seen a hose this year.
    const h = Math.abs(Math.sin(id * 127.1 + 311.7) * 43758.5453) % 1;
    // Nobody's is spotless: every car carries a little road film along its sills.
    this.dirt = spec.kind === 'bolt' ? 0.05 + h * h * 0.3 : 0.1 + h * h * 0.85;
    this.hl = spec.length / 2;
    this.hw = spec.width / 2;
    this.rad = Math.hypot(this.hl, this.hw);
    this.invM = 1 / spec.mass;
    // A box's moment of inertia, padded: real numbers make every tap a pirouette.
    this.invI = 1 / (spec.mass * (spec.length * spec.length + spec.width * spec.width) / 12 * 1.5);
    this.wmat = new Float32Array(16 * batch.model.wheels.length);
  }

  get speed(): number { return this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h); }

  get seatX(): number { return this.batch.model.seat.x; }

  doorPos(side: -1 | 1, out: { x: number; z: number }): void {
    const s = Math.sin(this.h), c = Math.cos(this.h);
    const off = -side * (this.hw + 0.6), along = this.batch.model.seat.z;
    // Left of a car facing (s, c) is (c, -s).
    out.x = this.x + c * off + s * along;
    out.z = this.z - s * off + c * along;
  }
}

/**
 * How much of their mirror the cars lose after dark. The cube they reflect holds every lit window and lamp in the
 * street at full strength, and on a roof or a windscreen that came out as soft cream, orange and teal patches
 * brighter than anything the car was lit by.
 */
const ENV_NIGHT = 0.62;

/** Radial falloff with a hot core, for lamp glows. */
function glowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.1, '#e0e0e0');
  gr.addColorStop(0.25, '#707070');
  gr.addColorStop(0.5, '#303030');
  gr.addColorStop(1, '#000000');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/** A one-channel canvas from a function of u (-1..1 across) and v (0 at the bottom to 1). */
function ramp(w: number, h: number, f: (u: number, v: number) => number): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(w, h), d = img.data;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      d[i] = d[i + 1] = d[i + 2] = Math.round(clamp01(f((x + 0.5) / w * 2 - 1, 1 - (y + 0.5) / h)) * 255);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(cv);
}

/**
 * Two beams on the road that widen as they go, brightest a few meters ahead of
 * the bumper. v = 0 is the near end, and every edge reaches black: a quad that
 * ends while still lit is what made the old pool read as a disc of fog.
 */
function poolTexture(): THREE.CanvasTexture {
  return ramp(64, 128, (u, v) => {
    const w = 0.15 + 0.5 * v;
    const dl = (u + 0.2) / w, dr = (u - 0.2) / w;
    const across = Math.exp(-dl * dl * 2.2) + Math.exp(-dr * dr * 2.2);
    const along = smooth(v / 0.13) * Math.pow(1 - smooth((v - 0.2) / 0.8), 1.7);
    const edge = 1 - smooth((Math.abs(u) - 0.65) / 0.35);
    // The shader squares it.
    return Math.sqrt(Math.min(1, across * 0.62 * along * edge));
  });
}

/** The dark under a car: a soft-edged slab. */
function shadowTexture(): THREE.CanvasTexture {
  return ramp(32, 64, (u, v) => {
    const qx = Math.max(Math.abs(u) - 0.7, 0), qy = Math.max(Math.abs(v * 2 - 1) - 0.76, 0);
    return 1 - smooth(Math.hypot(qx / 0.3, qy / 0.24));
  });
}

/** Rubber on the road: soft across, uncut along, so one stretch butts onto the next. */
function markTexture(): THREE.CanvasTexture {
  return ramp(16, 4, (u) => 1 - smooth((Math.abs(u) - 0.45) / 0.55));
}

/** Smoke, dust and spray. */
function puffTexture(): THREE.CanvasTexture {
  return ramp(32, 32, (u, v) => { const r = Math.hypot(u, v * 2 - 1); return (1 - smooth(r)) * (1 - 0.35 * r); });
}

const GLOW_VS = /* glsl */`
attribute vec3 aPos;
attribute vec4 aCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv;
  vCol = aCol.rgb;
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  mv.xy += position.xy * aCol.w;
  // Pulled toward the eye so the sprite is not cut in half by the lens it sits on.
  mv.z += 0.3;
  gl_Position = projectionMatrix * mv;
}`;
const POOL_VS = /* glsl */`
attribute vec3 aPos;
attribute vec4 aCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv;
  // aCol.w picks the lamp: 0 the headlights' warm reach, 1 the short red wash under brake lamps.
  vCol = mix(vec3(1.0, 0.66, 0.27), vec3(1.0, 0.05, 0.02), aCol.w) * aCol.z;
  // The direction's length stretches the pool along its beam and leaves its width alone.
  vec2 f = aCol.xy;
  vec2 r = normalize(vec2(-f.y, f.x));
  vec2 p = r * position.x * mix(6.6, 3.6, aCol.w) + f * (position.y + 0.5) * mix(16.5, 3.4, aCol.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(aPos.x + p.x, aPos.y, aPos.z + p.y, 1.0);
}`;
const GLOW_FS = /* glsl */`
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  // Squared: the canvas ramp is linear, and a linear halo ends in a visible rim once it is converted for the screen.
  float a = texture2D(map, vUv).r;
  gl_FragColor = vec4(vCol * a * a, 1.0);
  #include <colorspace_fragment>
}`;

// Dark or pale things laid on the road (shadows, rubber) or hung in the air (smoke): plain alpha, one tint for the lot.
const GROUND_VS = /* glsl */`
attribute vec3 aPos;
attribute vec4 aCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv;
  vCol = vec3(aCol.w);
  // aCol.xy is the quad's long side as a vector on the ground, aCol.z its width.
  vec2 f = aCol.xy;
  vec2 r = normalize(vec2(-f.y, f.x)) * aCol.z;
  vec2 p = r * position.x + f * position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(aPos.x + p.x, aPos.y, aPos.z + p.y, 1.0);
}`;
const PUFF_VS = /* glsl */`
attribute vec3 aPos;
attribute vec4 aCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv;
  vCol = vec3(aCol.x);
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  mv.xy += position.xy * aCol.w;
  gl_Position = projectionMatrix * mv;
}`;
const FLAT_FS = /* glsl */`
uniform sampler2D map;
uniform vec3 tint;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  gl_FragColor = vec4(tint, texture2D(map, vUv).r * vCol.x);
  #include <colorspace_fragment>
}`;

/** three.js's own text for one of its shader chunks, with one line of it changed; the chunk untouched if that line is not where it was. */
function chunk(name: keyof typeof THREE.ShaderChunk, after: string, line: string, to: string): string {
  const src = THREE.ShaderChunk[name], at = src.indexOf(after), i = at < 0 ? -1 : src.indexOf(line, at);
  return i < 0 ? src : src.slice(0, i) + to + src.slice(i + line.length);
}

/**
 * The sun in the lacquer. The coat's own lobe is a core about three degrees across, which on a bonnet is a spark a
 * few pixels long; a real coat carries a faint bloom round that core (fine scratches, the flake under it), and the
 * bloom is what lets the eye find the highlight and read the panel's curve from it. So: the core as it was, and a
 * second lobe five times as wide at a seventh of the weight.
 */
const LACQUER_SUN = chunk('lights_physical_pars_fragment', 'vec3 BRDF_GGX_Clearcoat', 'float D = D_GGX( alpha, dotNH );',
  'float D = D_GGX( alpha, dotNH ) + 0.15 * D_GGX( max( alpha, 0.04 ), dotNH );');

/**
 * What the lacquer shows of the street. The cube is 128 texels a face and is taken from above the camera's focus, not
 * from the car; read nearly sharp (as a coat this smooth asks), a texel is a degree wide and a flat panel spans only a
 * few degrees of it, so a whole roof took the colour of one sunlit wall and a flank the colour of the paving, with a
 * hard edge wherever the texel or the panel ended. On black there is nothing under the coat to hide that. Read
 * through a soft lens instead (about three degrees) the same cube is what a polished car shows from across the road:
 * sky grading down to the roofs, the street's colours run together and nearly all greyed (the sky by half), and under the horizon the road,
 * darker than the cube has it because down there a car mostly sees its own shade, and just above the horizon a
 * brighter band, because that line across a flank is what says "polished". On pale paint the coat's share is a
 * little under what it was; on dark paint, where the coat is all there is to see and the base's veil is taken away
 * (sPale, below), it is a little over.
 */
const LACQUER_STREET = chunk('lights_fragment_maps', 'USE_CLEARCOAT', 'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );', `{
      vec3 ccR = envBox( inverseTransformDirection( reflect( - geometryViewDir, geometryClearcoatNormal ), viewMatrix ), 0.0 );
      vec3 ccE = getIBLRadiance( geometryViewDir, geometryClearcoatNormal, max( material.clearcoatRoughness, 0.04 ) );
      float ccGnd = 1.0 - smoothstep( -0.07, 0.03, ccR.y );
      float ccSat = 0.95 - 0.1 * ccGnd;
      ccE = mix( vec3( dot( ccE, vec3( 0.2126, 0.7152, 0.0722 ) ) ), ccE, ccSat );
      ccE *= ( 1.0 - 0.3 * ccGnd ) * ( 1.0 + 0.4 * ( 1.0 - ccGnd ) * ( 1.0 - smoothstep( 0.0, 0.35, ccR.y ) ) );
      clearcoatRadiance += ccE * mix( 2.4, 1.15, sPale );
    }`);

/**
 * Parallax for the street cube (high preset). The cube is one picture taken at one point; read as if it hung at
 * infinity, every car in the street showed the same blurred street whatever its place, and nothing slid over the
 * bodywork as a car moved. So the cube is treated as the inside of a box: walls where rays from the capture point met
 * the buildings, the floor at the road, the lid far up in the sky. A reflected ray from the car's own surface is
 * followed to the box and the cube is read in the direction of that point from where the cube was taken. The road
 * then lies under each car's own flank, the storefronts across the street land where they should on a door and slide
 * across it as the car rolls past them. Rough lobes keep the plain direction (their blur hides the error, and box
 * edges show as seams there).
 */
const ENV_BOX = {
  uEnvPos: { value: new THREE.Vector3() },
  uEnvMin: { value: new THREE.Vector3(-1e4, -1e4, -1e4) },
  uEnvMax: { value: new THREE.Vector3(1e4, 1e4, 1e4) },
  uEnvBox: { value: 0 },
};
const ENV_DBG = typeof location !== 'undefined' && new URLSearchParams(location.search).get('envdbg') === '1';
const ENV_BOX_FN = /* glsl */`
uniform vec3 uEnvPos;
uniform vec3 uEnvMin;
uniform vec3 uEnvMax;
uniform float uEnvBox;
varying vec3 vEnvW;
vec3 envBox( vec3 d, float rough ) {
  if ( uEnvBox < 0.5 ) return d;
  vec3 p = clamp( vEnvW, uEnvMin + 0.05, uEnvMax - 0.05 );
  vec3 far = mix( uEnvMin, uEnvMax, step( 0.0, d ) );
  vec3 t = abs( far - p ) / max( abs( d ), vec3( 1e-4 ) );
  // Out through the lid (over the roofs): the sky, which is as far off from the car as from the capture point.
  if ( d.y > 0.0 && t.y < min( t.x, t.z ) ) return d;
  vec3 hit = p + d * min( t.x, min( t.y, t.z ) );
  return normalize( mix( hit - uEnvPos, d, smoothstep( 0.2, 0.6, rough ) ) );
}
`;
const ENV_BOX_PARS = chunk('envmap_physical_pars_fragment', 'vec3 getIBLRadiance', 'reflectVec = inverseTransformDirection( reflectVec, viewMatrix );',
  'reflectVec = envBox( inverseTransformDirection( reflectVec, viewMatrix ), roughness );');
if (!ENV_BOX_PARS.includes('envBox(')) console.warn('vehicle.ts: three.js changed its environment chunk; car reflections lose their parallax');

/**
 * The lacquer's curve. A real car's flank is a convex mirror: the sill looks down at the road, the shoulder up at
 * the sky, and the panel bows along its length, so one door shows the whole street squeezed into it with the horizon
 * a sharp line across it. The models' panels are nearly flat, and a flat door 15 m from a wall shows only a few
 * meters of plain wall. So the coat (only) reads its reflection through a crowned normal: on the flanks tilted up
 * with height above the waist and forward/back along the length; on the bonnet, roof and boot bowed side to side.
 * Object space: +x across, +y up from the ground, +z forward.
 */
const CROWN_VS = /* glsl */`
{
  vec3 cn = normalize( objectNormal );
  float cSide = smoothstep( 0.35, 0.75, abs( cn.x ) ), cTop = smoothstep( 0.55, 0.85, cn.y );
  vec3 cv = vec3( 0.0, 1.1 * ( position.y - 0.72 ), 0.09 * position.z ) * cSide + vec3( 0.22 * position.x, 0.0, 0.04 * position.z ) * cTop;
  #ifdef USE_INSTANCING
    cv = mat3( instanceMatrix ) * cv;
  #endif
  vCrown = normalMatrix * cv;
}
`;

/** Add the cube's parallax (ENV_BOX) to a car material's shader, after whatever else it does to it. */
/**
 * Chain one more step onto a car material's shader hook, and tag its program key. world/snowCover.ts hangs its own
 * hook on every material's getter: the material's own hook is the one to chain, or the snow would go in twice.
 */
function chain(m: THREE.Material, tag: string, fn: (sh: THREE.WebGLProgramParametersWithUniforms) => void): void {
  type Hook = THREE.Material['onBeforeCompile'];
  const own = (m as unknown as { _obc?: Hook })._obc, snowy = !!Object.getOwnPropertyDescriptor(THREE.Material.prototype, 'onBeforeCompile')?.get;
  const prev: Hook = own ?? (snowy ? () => undefined : m.onBeforeCompile), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); fn(sh); };
  m.customProgramCacheKey = () => key() + tag;
}

function boxed(m: THREE.Material): void {
  chain(m, '|box', (sh) => {
    Object.assign(sh.uniforms, ENV_BOX);
    sh.vertexShader = 'varying vec3 vEnvW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      #ifdef USE_ENVMAP
        vEnvW = worldPosition.xyz;
      #else
        vEnvW = vec3( 0.0 );
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', ENV_BOX_FN + ENV_BOX_PARS);
    if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
      sh.vertexShader = 'varying vec3 vCrown;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + CROWN_VS);
      sh.fragmentShader = 'varying vec3 vCrown;\n' + sh.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>',
        '#include <clearcoat_normal_fragment_maps>\nclearcoatNormal = normalize( clearcoatNormal + vCrown * float( gl_FrontFacing ) );');
    }
    // ?envdbg=1: the cars show only what they reflect of the cube (the coat's picture where there is one), dimmed.
    if (ENV_DBG) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = reflectedLight.indirectSpecular * 0.12;
      #ifdef USE_CLEARCOAT
        outgoingLight = clearcoatRadiance * 0.12;
      #endif
      #include <opaque_fragment>`);
  });
}

/**
 * Screen-space reflections (U5, high preset; core/post.ts keeps the half-size copy of the last frame they read). The
 * cube is one soft picture from one point; a polished car beside a photo shows the street itself, sharp: the shop
 * fronts, the next car, a lamp post, the roofline against the sky. So the lacquer and the glass follow their reflected
 * ray out from the pixel through last frame's picture: the ray is a straight line in clip space (C0 + CR * t), taken
 * in six strides growing from 0.35 m to 24 m (SSR_GROW), and the first stride after the first that passes just behind
 * what the picture shows is cut in half four times to find the crossing (a hit at the very start is a silhouette's
 * own neighbour, or the car's own last-frame image when it is moving). A crossing far behind the surface (a thin post,
 * the car's own cabin) is not a hit, and the ray goes on. The hit's colour stands in for the cube's, scaled as the
 * cube is, and fades back to the cube near the screen's edges and at the far end of a stride; a ray that leaves the
 * screen, turns toward the camera or rises into the sky keeps the cube, which has the sky. The Fresnel weighting is
 * three.js's own: strong at a glancing angle, a trace face-on. One call per pixel (texelFetch for the depth,
 * textureLod for the colour: no derivatives inside the loop). Cost, scratch/cars20/gpu.mjs (1080p, twelve parked
 * cars): +0.31 ms GPU at high (nine strides were +0.5, twelve +0.6); `?ssr=0` is the before.
 */
const SSR_FN = /* glsl */`
uniform sampler2D tSsr;
uniform sampler2D tSsrZ;
uniform mat4 uSsrVP;
uniform float uSsrOn;
uniform float uSsrNight;
float ssrDz( vec4 c, vec2 size ) {
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  return c.w - texelFetch( tSsrZ, ivec2( clamp( uv, 0.0, 0.9999 ) * size ), 0 ).y;
}
// The same, filtered: for finding the crossing once there is one, so it moves smoothly from texel to texel and the
// mirrored sign is not cut into the half-size depth's stairs.
float ssrDzF( vec4 c ) {
  return c.w - textureLod( tSsrZ, c.xy / c.w * 0.5 + 0.5, 0.0 ).y;
}
vec4 carSsr( vec3 P, vec3 R, float facing, float fwN, float cap ) {
  vec4 C0 = uSsrVP * vec4( P, 1.0 ), CR = uSsrVP * vec4( R, 0.0 );
  vec2 size = vec2( textureSize( tSsrZ, 0 ) );
  // Face-on (where the coat gives back a few percent), and on a car more than 45 m off (a few pixels of it), the ray is
  // not walked at all: a loop of no strides. Nor is one aimed steeply down: it meets the road a few meters off, in the
  // car's own shade, which the cube has well enough, and skimming the road it only made stairs. Edges where the normal
  // turns within a pixel (a crease, a sill) take less of it, as a hit there is a speck.
  float fw = uSsrOn * smoothstep( 0.7, 0.5, facing ) * smoothstep( -0.3, -0.1, R.y ) * ( 1.0 - smoothstep( 30.0, 45.0, C0.w ) ) * ( 1.0 - smoothstep( 0.08, 0.3, fwN ) );
  // Nor where the last frame's distances do not have this surface under this pixel but something well beyond it: a
  // silhouette (the roof's front edge against the shops), where the half-size distances belong to the background and
  // every ray "hit" at once, as a strip of coloured sparks. (A surface nearer than the pixel is a car that has moved
  // on since, which is fine.)
  fw *= 1.0 - smoothstep( 0.25, 0.6, ( -ssrDz( C0, size ) ) / ( 0.3 + 0.03 * C0.w ) );
  int n = fw > 0.0 ? SSR_STEPS : 0;
  float lo = 0.0, t = 0.35, hit = 0.0, dh = 0.0, zLo = -1.0, zHi = 1.0;
  for ( int i = 0; i < n; i++ ) {
    vec4 c = C0 + CR * t;
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if ( c.w < 0.3 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
    float dz = ssrDzF( c );
    // Not on the first stride: a pixel on a silhouette starts out behind its own neighbours' depth.
    if ( i > 0 && dz > 0.0 && dz < 0.3 + 0.6 * t ) { hit = 1.0; dh = dz / ( 0.3 + 0.6 * t ); break; }
    lo = t; t *= SSR_GROW;
  }
  float hi = t;
  int m = hit > 0.0 ? 4 : 0;
  for ( int j = 0; j < m; j++ ) {
    float h = 0.5 * ( lo + hi ), dz = ssrDzF( C0 + CR * h );
    if ( dz > 0.0 ) { hi = h; zHi = dz; } else { lo = h; zLo = dz; }
  }
  // The last bracket is closed by a straight line between its two ends' distances (a secant), not by its far end.
  float th = hit > 0.0 ? mix( lo, hi, clamp( -zLo / max( zHi - zLo, 1e-4 ), 0.0, 1.0 ) ) : hi;
  vec4 c = C0 + CR * th;
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  vec2 e = smoothstep( 0.0, 0.07, uv ) * smoothstep( 0.0, 0.07, 1.0 - uv );
  // A crossing at the far end of what counts as one fades, so hit and miss meet softly. The picture is held under
  // cap (scaled, so its colour stays): a lamp's own glow seen in its cover glass, scaled up as the pane's reflection
  // is, overflowed the half-float bloom chain and came out as a black hole, and tail lamps tinted rear windows red.
  // Where a curved panel squeezes a whole shop front into a few pixels, one tap of the (unfiltered, full-size) picture
  // sparkles: two taps spread along this pixel's longer footprint in the picture (the hit's change from pixel to
  // pixel, held to six texels so a hit-to-miss seam does not smear) average it down, a cheap stand-in for a mip chain.
  vec2 du = dFdx( uv ), dv = dFdy( uv ), lim = 6.0 / vec2( textureSize( tSsr, 0 ) );
  vec2 fp = clamp( dot( du, du ) > dot( dv, dv ) ? du : dv, -lim, lim ) * 0.35;
  vec3 col = 0.5 * ( textureLod( tSsr, uv + fp, 0.0 ).rgb + textureLod( tSsr, uv - fp, 0.0 ).rgb );
  col *= min( 1.0, cap / max( max( col.r, col.g ), max( col.b, 1e-4 ) ) );
  return vec4( col, hit * fw * e.x * e.y * ( 1.0 - smoothstep( 0.5, 1.0, dh ) ) );
}
` + /* glsl */`
uniform sampler2D tRev;
uniform sampler2D tRevZ;
uniform mat4 uRevVP;
uniform vec2 uRevNF;
uniform float uRevOn;
// How far behind the town in the picture behind the camera a point on the ray is (positive: hidden behind it).
float revDz( vec4 c ) {
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  float d = texelFetch( tRevZ, ivec2( clamp( uv, 0.0, 0.9999 ) * vec2( textureSize( tRevZ, 0 ) ) ), 0 ).x;
  return c.w - uRevNF.x * uRevNF.y / ( uRevNF.y - d * ( uRevNF.y - uRevNF.x ) );
}
// V4: the same walk through the picture of the street behind the camera (see Vehicles.behind), for rays that come back
// past the camera, which the screen never shows: a door seen face-on, the flank of a car beside the pavement.
vec4 carRev( vec3 P, vec3 R, float cap ) {
  vec4 C0 = uRevVP * vec4( P, 1.0 ), CR = uRevVP * vec4( R, 0.0 );
  float fw = uRevOn * smoothstep( 0.05, 0.3, CR.w ) * ( 1.0 - smoothstep( 20.0, 28.0, distance( P, cameraPosition ) ) );
  int n = fw > 0.0 ? REV_STEPS : 0;
  // A car beyond the mirror eye starts behind it: the walk begins where the ray comes in front of it.
  float t0 = max( 0.0, ( uRevNF.x + 0.2 - C0.w ) / max( CR.w, 1e-3 ) );
  float lo = t0, t = t0 + 0.3, hit = 0.0, dh = 0.0, zLo = -1.0, zHi = 1.0, free = 0.0;
  for ( int i = 0; i < n; i++ ) {
    vec4 c = C0 + CR * t;
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
    float dz = revDz( c ), th = 0.3 + 0.6 * ( t - t0 );
    // A hit needs a stride in the open before it: a start already hidden (a post between the mirror eye and the car) is not one.
    if ( free > 0.0 && dz > 0.0 && dz < th ) { hit = 1.0; dh = dz / th; break; }
    free = max( free, step( dz, 0.0 ) );
    lo = t; t = t0 + ( t - t0 ) * REV_GROW;
  }
  float hi = t;
  int m = hit > 0.0 ? 4 : 0;
  for ( int j = 0; j < m; j++ ) {
    float h = 0.5 * ( lo + hi ), dz = revDz( C0 + CR * h );
    if ( dz > 0.0 ) { hi = h; zHi = dz; } else { lo = h; zLo = dz; }
  }
  float th = hit > 0.0 ? mix( lo, hi, clamp( -zLo / max( zHi - zLo, 1e-4 ), 0.0, 1.0 ) ) : hi;
  vec4 c = C0 + CR * th;
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  // A ray that walked the whole 40 m in the picture and met nothing, aimed where the picture shows sky (nothing was drawn
  // there: the dome sits at the far plane and leaves the depth clear), sees that sky: at infinity the right pixel is
  // simply where its direction points. (The crowned shoulders mostly look up over the roofs; the cube's boxed sky there
  // was a smear.)
  vec2 ui = CR.xy / max( CR.w, 1e-3 ) * 0.5 + 0.5;
  // Only rays that rise: the picture stops at REV_FAR, so a level ray past it may be meeting a far building, not sky.
  float sky = ( 1.0 - hit ) * step( 30.0, t - t0 ) * step( 0.12, R.y ) * step( 0.99999, texelFetch( tRevZ, ivec2( clamp( ui, 0.0, 0.9999 ) * vec2( textureSize( tRevZ, 0 ) ) ), 0 ).x );
  uv = mix( uv, ui, sky );
  vec2 e = smoothstep( 0.0, 0.05, uv ) * smoothstep( 0.0, 0.05, 1.0 - uv );
  vec2 du = dFdx( uv ), dv = dFdy( uv ), lim = 4.0 / vec2( textureSize( tRev, 0 ) );
  vec2 fp = clamp( dot( du, du ) > dot( dv, dv ) ? du : dv, -lim, lim ) * 0.35;
  vec3 col = 0.5 * ( textureLod( tRev, uv + fp, 0.0 ).rgb + textureLod( tRev, uv - fp, 0.0 ).rgb );
  col *= min( 1.0, cap / max( max( col.r, col.g ), max( col.b, 1e-4 ) ) );
  return vec4( col, max( hit * ( 1.0 - smoothstep( 0.5, 1.0, dh ) ), sky ) * fw * e.x * e.y );
}
`;

/** How much of the screen's colour the lacquer and the glass take, against the cube's 1 (`?ssrgain=coat,glass` to tune). */
const SSR_GAIN = ((typeof location !== 'undefined' && new URLSearchParams(location.search).get('ssrgain')) || '0.5,1').split(',').map(Number);
/**
 * The screen's picture is sharp and true, so it keeps its full strength after dark: the lit windows and lamps in the
 * lacquer are what a street at night looks like on a polished car (the cube's share still drops, see ENV_NIGHT).
 */
const SSR_NIGHT = { value: 1 };
/** Strides along the ray (`?ssrsteps=` for timing). */
const SSR_STEPS = Math.round(+((typeof location !== 'undefined' && new URLSearchParams(location.search).get('ssrsteps')) || 6));
const REV_Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
/** The street behind the camera (V4): strides along the ray, strength against the cube's 1 (coat, glass), picture size, and how often it is redrawn. `?rev=0` is the before. */
const REV_STEPS = Math.round(+(REV_Q.get('revsteps') || 7));
const REV_GAIN = (REV_Q.get('revgain') || '0.5,1').split(',').map(Number);
const REV_W = Math.round(+(REV_Q.get('revw') || 640)), REV_EVERY = Math.max(1, Math.round(+(REV_Q.get('revevery') || 4)));
/**
 * How far the picture reaches (m), and the cars it is drawn for: in view, within this distance of the camera. Its cost is
 * the town's draw calls (about 130, ~0.012 ms each on the Iris Xe whatever their size; a nearer far plane or a smaller
 * picture saved little), so it is redrawn every fourth simulated frame (REV_EVERY; +0.44 ms mean on scratch/cars25/gpu.mjs, every frame was +1.79): it keeps the camera it was drawn with, so an older
 * picture is still true to the world, and only people walking in it are a few frames late.
 */
const REV_FAR = +(REV_Q.get('revfar') || 45), REV_REACH = 22;
/** Give a car material SSR_FN, read once a pixel: by the lacquer where it has one (SSR_COAT), else by the glass's own reflection. */
function screenMirror(m: THREE.Material): void {
  chain(m, '|ssr', (sh) => {
    Object.assign(sh.uniforms, carSsr, { uSsrNight: SSR_NIGHT });
    let fs = sh.fragmentShader.replace('vec3 envBox(', SSR_FN + 'vec3 envBox(');
    const coat = 'vec3 ccE = getIBLRadiance( geometryViewDir, geometryClearcoatNormal, max( material.clearcoatRoughness, 0.04 ) );';
    // The street behind the camera (V4) first, then the screen's own picture over it where the ray found one.
    if (fs.includes(coat)) fs = fs.replace(coat, coat + `
      {
        vec3 ssR = inverseTransformDirection( reflect( - geometryViewDir, geometryClearcoatNormal ), viewMatrix );
        vec4 rv = carRev( vEnvW, ssR, 2.0 );
        ccE = mix( ccE, rv.rgb * ( envMapIntensity * uSsrNight * REV_COAT ), rv.a );
        vec4 ss = carSsr( vEnvW, ssR, abs( dot( geometryViewDir, geometryClearcoatNormal ) ), length( fwidth( geometryClearcoatNormal ) ), 2.0 );
        ccE = mix( ccE, ss.rgb * ( envMapIntensity * uSsrNight * SSR_COAT ), ss.a );${REV_Q.get('revdbg') ? ' ccE = vec3( rv.a, ss.a, 0.0 ) * 6.0;' : ''}
      }`);
    else fs = fs.replace('#include <lights_fragment_maps>', chunk('lights_fragment_maps', 'RE_IndirectSpecular', 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `{
      vec3 gE = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
      vec3 ssR = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
      vec4 rv = carRev( vEnvW, ssR, 0.8 );
      gE = mix( gE, rv.rgb * ( envMapIntensity * uSsrNight * REV_GLASS ), rv.a );
      vec4 ss = carSsr( vEnvW, ssR, abs( dot( geometryViewDir, geometryNormal ) ), length( fwidth( geometryNormal ) ), 0.8 );
      radiance += mix( gE, ss.rgb * ( envMapIntensity * uSsrNight * SSR_GLASS ), ss.a );
    }`));
    if (!fs.includes('carSsr( vEnvW')) console.warn('vehicle.ts: a car material lost its screen reflection (three.js chunk changed?)');
    sh.fragmentShader = `#define SSR_STEPS ${SSR_STEPS}
#define SSR_GROW ${Math.pow(24 / 0.35, 1 / Math.max(SSR_STEPS - 1, 1)).toFixed(4)}
#define SSR_COAT ${SSR_GAIN[0].toFixed(3)}\n#define SSR_GLASS ${SSR_GAIN[1].toFixed(3)}
#define REV_STEPS ${REV_STEPS}
#define REV_GROW ${Math.pow(40 / 0.3, 1 / Math.max(REV_STEPS - 1, 1)).toFixed(4)}
#define REV_COAT ${REV_GAIN[0].toFixed(3)}\n#define REV_GLASS ${REV_GAIN[1].toFixed(3)}\n` + fs;
  });
}

/**
 * A burnt-out car's glass and fittings at every preset (phones too, where the damage shader is off): the paint's
 * per-car number (aDirt, finish 3; see sheen's dirt) is handed to the glass and the detail mesh as well. Glass goes
 * to the black of a gutted cabin seen through empty frames, with a little grey ash; chrome, rubber and plastic to
 * matte soot; lamps out. Snow does not settle on a wreck that was burning (SNOW_SCALE, world/snowCover.ts).
 */
function burnable(m: THREE.Material, part: 'glass' | 'detail'): void {
  chain(m, '|burn', (sh) => {
    sh.vertexShader = 'attribute float aDirt;\nvarying float vBurnt;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vBurnt = step( 2.5, floor( aDirt * 0.5 ) );${part === 'detail' ? '\n      vPbr = mix( vPbr, vec3( 0.92, 0.0, 0.0 ), vBurnt );' : ''}`);
    sh.fragmentShader = '#define SNOW_SCALE ( 1.0 - vBurnt )\nvarying float vBurnt;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix( diffuseColor.rgb, ${part === 'glass' ? 'vec3( 0.012, 0.011, 0.01 )' : 'vec3( 0.028, 0.025, 0.022 ) * ( 0.7 + 0.6 * fract( sin( dot( floor( vViewPosition.xy * 9.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) )'}, vBurnt );`)
      .replace('#include <opaque_fragment>', `${part === 'glass' ? 'outgoingLight = mix( outgoingLight, vec3( 0.006, 0.0055, 0.005 ) + diffuseColor.rgb * 0.15, vBurnt );' : ''}
      #include <opaque_fragment>`);
  });
}

/** The dust and road grime (sheen's `dirt`): sDirt, 0 to 1, and the colour it leaves. */
const GRIME = `
float sDirt = min( 1.0, vDirt * ( 0.75 + 2.2 * ( 1.0 - sAo ) ) );
float gLow = 1.0 - smoothstep( 0.18, 0.62, vChP.y );
float gStreak = chN( vec3( vChP.x * 3.0, vChP.y * 1.3, vChP.z * 9.0 ) ) * 0.5 + 0.5;
sDirt = min( 1.0, sDirt * ( 0.65 + 0.7 * gStreak ) * ( 1.0 + 0.6 * gLow ) );
diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.3, 0.26, 0.2 ), vec3( 0.13, 0.12, 0.105 ), gLow ), sDirt * 0.6 * ( 0.5 + 0.5 * gLow ) );`;
/** Value noise for the grime and the burnt-out paint (object space, meters). */
const CHAR_NOISE = `
float chH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float chN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(chH(i), chH(i + vec3(1, 0, 0)), f.x), mix(chH(i + vec3(0, 1, 0)), chH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(chH(i + vec3(0, 0, 1)), chH(i + vec3(1, 0, 1)), f.x), mix(chH(i + vec3(0, 1, 1)), chH(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
`;
/**
 * A burnt-out car (aDirt's finish 3, weapons.ts charCar): lacquer and paint are gone. Soot black low down and in the
 * folds; higher up, where the fire stood longest (roof, bonnet, the tops of the wings), steel baked rust-orange and
 * dusted with grey ash. Matte all over: the coat and the painted-on sheen are switched off (sChar).
 */
const CHAR_PAINT = `
float sChar = step( 2.5, vFin );
if ( sChar > 0.5 ) {
  float cn1 = chN( vChP * 1.6 ), cn2 = chN( vChP * 5.5 + 7.1 );
  float heat = smoothstep( 0.1, 0.8, cn1 + 0.55 * ( vChP.y - 1.05 ) );
  vec3 cc = mix( vec3( 0.013, 0.012, 0.011 ), vec3( 0.19, 0.07, 0.024 ), heat * 0.8 );
  cc = mix( cc, vec3( 0.12, 0.115, 0.11 ), smoothstep( 0.7, 1.0, cn2 * 0.5 + 0.5 ) * 0.35 );
  diffuseColor.rgb = cc * ( 0.9 + 0.12 * chN( vChP * 9.0 ) ) * ( 0.45 + 0.55 * sAo );
}`;

/**
 * A sheen that does not wait for the reflection map: sky colour added at
 * grazing angles and on faces that look up, and (glass only) rising toward the
 * top of the pane. Without it the glass is a black hole whenever the
 * environment is dim, and paint is matte plastic.
 */
function sheen(mat: THREE.MeshStandardMaterial, sky: { value: THREE.Color }, key: string, base: number, fres: number, up: number, grad: number, gloss = 0, pane = false, dirt = false, lacquer = false, flake = false, soft = false): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSky = sky;
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    if (grad > 0) vs = 'attribute float aSky;\nvarying float vSky;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSky = aSky;');
    // Dust: a per-car amount (aDirt), thin over the whole body and thick along the sills where the road throws it.
    // It dulls the colour toward road dust, roughens the base and takes the lacquer's shine away with it.
    // (aDirt also carries a player's paint finish, two per step: 0 as the colour says, 1 solid, 2 metallic (game/looks.ts), 3 burnt out (CHAR_PAINT).)
    if (dirt) vs = 'attribute float aDirt;\nvarying float vDirt;\nvarying float vFin;\nvarying vec3 vChP;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = floor(aDirt * 0.5);\nvDirt = (aDirt - 2.0 * vFin) * (0.2 + 0.8 * (1.0 - smoothstep(0.25, 1.0, position.y)));\nvChP = position;');
    if (flake) vs = 'varying vec3 vObj;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    // Baked occlusion (the textured levels): it darkens the colour the way the vertex bake did, softened on paint,
    // and three.js takes it out of the ambient light and the reflections besides.
    let colour = `#include <color_fragment>
      #ifdef USE_AOMAP
        float sAo = texture2D( aoMap, vAoMapUv ).r;
        diffuseColor.rgb *= 0.45 + 0.55 * sAo;
      #else
        float sAo = 1.0;
      #endif`;
    // With that map the dust also knows where it settles: in the shut-lines and under the handles.
    // Low down it is road grime, darker and streaked where the wheels throw it up; higher up, pale dust.
    if (dirt) colour += GRIME + CHAR_PAINT;
    if (lacquer) {
      // Which paints are metallic is read off the colour: whites and creams are solid, and so is taxi yellow;
      // everything else has aluminium flake in it. A solid colour is a dielectric under its lacquer, a metallic
      // one a rough metal whose normal is jittered flake by flake, so the sun breaks into sparks on it.
      colour += `
      float sLo = min( vColor.r, min( vColor.g, vColor.b ) );
      float sMet = 1.0 - max( smoothstep( 0.6, 0.78, sLo ), step( 0.4, vColor.r ) * step( vColor.b, 0.07 ) * step( 0.1, vColor.g ) );${dirt ? `
      if ( vFin > 0.5 ) sMet = vFin > 1.5 && vFin < 2.5 ? 1.0 : 0.0;` : ''}`;
      fs = fs
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix( 1.5, 1.0, sMet );')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * mix( 0.1, 1.0, sMet );')
        .replace('#include <lights_physical_pars_fragment>', LACQUER_SUN);
      // With the street cube to reflect, the coat reads it softened (see LACQUER_STREET).
      if (soft) fs = fs.replace('#include <lights_fragment_maps>', LACQUER_STREET).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // How pale the paint is. three.js lets the base under the coat shine as bare plastic would, rough and broad:
        // on black that is a dull sheen over the whole sunlit panel and a veil of the street's colours, as strong as
        // the coat's own picture. A dark base under lacquer gives back about a third of that.
        float sPale = smoothstep( 0.03, 0.3, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) );
        material.specularColor *= mix( 0.3, 1.0, sPale );
        material.specularF90 = mix( 0.3, 1.0, sPale );
        // Under a mirror-true coat (the cube now lies where the street is) a dark paint reads deeper than bare.
        material.diffuseColor *= mix( 0.8, 1.0, sPale );`);
      // After the maps and before the clearcoat takes its own copy of the smooth normal: the lacquer stays a mirror.
      if (flake) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Flakes about a pixel across whatever the distance (a real one is far smaller, and averages out to nothing).
          float fPix = max( length( fwidth( vObj ) ), 1e-5 );
          float fCell = exp2( ceil( log2( fPix * 0.55 ) ) );
          vec3 fc = floor( vObj / fCell );
          vec3 fh = fract( sin( vec3( dot( fc, vec3( 127.1, 311.7, 74.7 ) ), dot( fc, vec3( 269.5, 183.3, 246.1 ) ), dot( fc, vec3( 113.5, 271.9, 124.6 ) ) ) ) * 43758.5453 ) - 0.5;
          normal = normalize( normal + fh * 0.075 * sMet * ( 1.0 - smoothstep( 0.004, 0.02, fPix ) )${dirt ? ' * ( 1.0 - sDirt )' : ''} );
        }`);
    }
    fs = fs.replace('#include <color_fragment>', colour);
    if (dirt) {
      fs = fs.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.roughness = mix(material.roughness, 0.95, sDirt * 0.8);
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - sDirt * 0.85;
        #endif
        if ( sChar > 0.5 ) {
          material.roughness = 0.92;
          material.specularColor *= 0.5;
          #ifdef USE_CLEARCOAT
            material.clearcoat = 0.0;
          #endif
        }`);
    }
    sh.vertexShader = vs;
    sh.fragmentShader = 'uniform vec3 uSky;\n' + (grad > 0 ? 'varying float vSky;\n' : '') + (dirt ? '#define SNOW_SCALE ( 1.0 - sChar )\nvarying float vDirt;\nvarying float vFin;\nvarying vec3 vChP;\n' + CHAR_NOISE : '') + (flake ? 'varying vec3 vObj;\n' : '') + fs.replace('#include <opaque_fragment>', `{
      float sF = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      float sUp = max(inverseTransformDirection(normal, viewMatrix).y, 0.0);
      outgoingLight += uSky * (0.3 + 0.7 * sAo) * (${base.toFixed(3)} + ${fres.toFixed(3)} * sF * sF * sF + ${up.toFixed(3)} * sUp${grad > 0 ? ` + ${grad.toFixed(3)} * vSky * vSky` : ''})${dirt ? ' * (1.0 - sChar)' : ''};
      ${gloss > 0 ? `
      // What makes lacquer read as lacquer is a hard edge in its reflection. The environment map is a soft sky, so
      // the horizon is drawn in here: bright just above the line, cut off sharply below it.
      vec3 sR = inverseTransformDirection(reflect(-normalize(vViewPosition), normalize(normal)), viewMatrix);
      float sH = smoothstep(${soft ? '-0.12, 0.03' : '-0.035, 0.0'}, sR.y) * (1.0 - smoothstep(0.0, 0.42, sR.y));
      outgoingLight += uSky * sH * sAo * ${gloss.toFixed(3)} * (0.22 + 1.6 * sF * sF)${dirt ? ' * (1.0 - sDirt * 0.85) * (1.0 - sChar)' : ''};` : ''}
      ${pane ? `
      // Glass by Fresnel: four percent of what is in front of it comes back when you look through it squarely,
      // nearly all of it at a glancing angle, and what is reflected is not let through. The reflection itself must
      // not be dimmed by the pane's transparency, so it is scaled up by what the blend will take away.
      float sFr = 0.04 + 0.96 * pow(sF, 5.0);
      diffuseColor.a = min(1.0, 1.0 - (1.0 - diffuseColor.a) * (1.0 - sFr) + 0.5 * vSky * vSky * diffuseColor.a);
      outgoingLight += (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * (1.0 / max(diffuseColor.a, 0.1) - 1.0);` : ''}
    }
    #include <opaque_fragment>`);
  };
  // Both materials share this function's source, which is what three keys programs on by default.
  mat.customProgramCacheKey = () => key;
}

/**
 * Everything on a Blender car that is neither paint nor glass, in one draw call:
 * roughness and metalness ride on each vertex (aPbr.xy) instead of on the
 * material, and the lamp lenses (aPbr.z = 1 head, 2 tail) glow by their own
 * baked colour times a per-instance level (aLamp). Wheels use it too; they have
 * no aLamp, which reads as zero.
 */
function detailMaterial(maps: CarMaps | null = null, relief = true): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.6 });
  if (maps) {
    // Lens ribs and grille mesh are not there to be seen from across the street: the street level takes the occlusion only.
    if (relief) mat.normalMap = maps.normal;
    mat.aoMap = maps.ao; mat.aoMapIntensity = 0.7;
    // The pictures are read top row first (no flip), which turns the bitangent the shader derives upside down.
    mat.normalScale.set(1, -1);
  }
  mat.onBeforeCompile = (sh) => {
    if (maps) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <normal_fragment_maps>', NORMAL_RG)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.22 + 0.78 * texture2D( aoMap, vAoMapUv ).r;');
    }
    sh.vertexShader = 'attribute vec3 aPbr;\nattribute vec4 aLamp;\nattribute vec3 aLamp2;\nvarying vec3 vPbr;\nvarying vec4 vLp;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      float lk = aPbr.z;
      vLp = vec4(position, lk);
      vPbr = vec3(aPbr.xy, lk < 0.5 ? 0.0 : lk < 1.5 ? aLamp.x : lk < 2.5 ? aLamp.y : lk < 3.5 ? aLamp.z : lk < 4.5 ? aLamp.w : lk < 5.5 ? aLamp2.x : lk < 6.5 ? aLamp2.y : aLamp2.z);`);
    sh.fragmentShader = 'varying vec3 vPbr;\nvarying vec4 vLp;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + LAMP_LENS);
  };
  mat.customProgramCacheKey = () => (maps ? 'cardetail-maps' : 'cardetail');
  return mat;
}

/**
 * A lit lens is not an even sheet of colour. Behind a head lamp's glass sit chrome bowls, each with a white-hot
 * source at its heart; behind a tail lamp, rows of segments. Drawn here in the lens's own plane (object x across,
 * y up; the lenses face forward or back) as cells about 11 cm across, a hot core in each and a dimmer bowl round
 * it, the dark rim between them reading as the reflector's edge; tail and brake lenses as bars 3.5 cm apart. The
 * glow sprites and the bloom then bleed from the cores, as a camera sees a lamp. Unlit lenses keep the model's look.
 */
const LAMP_LENS = `{
  float lLv = vPbr.z, lK = vLp.w, lPat = 1.0;
  if ( lLv > 0.01 ) {
    if ( lK > 0.5 && lK < 1.5 || lK > 6.5 ) {
      vec2 lc = fract( vec2( vLp.x, vLp.y - 0.02 ) / 0.11 ) - 0.5;
      float lr = length( lc );
      lPat = 0.35 + 0.55 * ( 1.0 - smoothstep( 0.18, 0.46, lr ) ) + 0.9 * exp( - lr * lr * 70.0 );
    } else if ( lK > 1.5 && lK < 4.5 ) {
      float ls = fract( vLp.y / 0.035 );
      lPat = 0.5 + 0.85 * smoothstep( 0.12, 0.35, ls ) * ( 1.0 - smoothstep( 0.62, 0.88, ls ) );
      float lx = fract( vLp.x / 0.09 ) - 0.5;
      lPat *= 0.8 + 0.45 * exp( - lx * lx * 18.0 );
    }
  }
  // Capped: the half-float bloom chain overflowed to a black lens on the brightest cores.
  totalEmissiveRadiance += min( diffuseColor.rgb * lLv * lPat, vec3( 4.0 ) );
}`;

/** three.js's normal-map chunk, reading a two-channel map: x and y from the picture, z from their length. */
const NORMAL_RG = THREE.ShaderChunk.normal_fragment_maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
  'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).rg * 2.0 - 1.0, 0.0 );\n\tmapN.z = sqrt( max( 0.0, 1.0 - dot( mapN.xy, mapN.xy ) ) );');
if (!NORMAL_RG.includes('mapN.z = sqrt')) console.warn('vehicle.ts: three.js changed its normal-map chunk; car normal maps will read flat');

/** Instanced quads with our own attributes: one draw call for every lamp in town. */
class Sprites {
  readonly mesh: THREE.Mesh;
  readonly pos: Float32Array;
  readonly col: Float32Array;
  n = 0;
  private dP = false; private dC = false;
  private geo = new THREE.InstancedBufferGeometry();
  private aPos: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;

  /** With a tint the quads are alpha-blended in that one colour; without, additive light. */
  constructor(readonly cap: number, vs: string, map: THREE.Texture, order: number, readonly tint?: THREE.Color) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aPos', this.aPos);
    this.geo.setAttribute('aCol', this.aCol);
    flip.geo(this.geo, 'aPos'); flip.geo(this.geo, 'aCol');
    this.geo.instanceCount = 0;
    const mat = tint ? new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, tint: { value: tint } }, vertexShader: vs, fragmentShader: FLAT_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // Laid a finger above the road; the offset keeps them from flickering into it at a distance.
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }) : new THREE.ShaderMaterial({
      uniforms: { map: { value: map } }, vertexShader: vs, fragmentShader: GLOW_FS,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  add(x: number, y: number, z: number, a: number, b: number, c: number, d: number): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    if (put3(this.pos, i * 3, x, y, z)) this.dP = true;
    if (put4(this.col, i * 4, a, b, c, d)) this.dC = true;
  }

  flush(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) { if (this.dP) sendRange(this.aPos, this.n * 3); if (this.dC) sendRange(this.aCol, this.n * 4); }
    this.dP = this.dC = false;
  }
}

/**
 * The first milestone drew its own skid marks, tyre smoke and dust in this file. src/fx/ does that
 * properly now, so these are off; the code stays one release in case the new system has to be pulled.
 */
const OLD_MARKS: boolean = false;

export class Vehicles implements VehiclesApi {
  private cars: Car[] = [];
  /** The other players' cars (see ghost()): drawn and solid, not simulated. */
  private ghosts: Car[] = [];
  /** Multiplayer guest: this browser's own car has struck a shared car. (cvx, cvz) closing speed into it; (rx, rz) contact from its middle. */
  onSharedHit: ((b: Vehicle, cvx: number, cvz: number, rx: number, rz: number) => void) | null = null;
  /** The same array as `ghosts`, for whoever draws what a car gives off (fx/particles.ts): a ghost steams and smokes like any other. */
  readonly ghostList: readonly Vehicle[] = this.ghosts;
  /**
   * Open items V2: cars drawn and nothing else (sim/farTraffic.ts: traffic and kerb cars beyond the simulated ones). Called
   * once per sync() with farPut, after the real cars, so they go in at the far level of their kind, in the same draw calls,
   * after every set's shadow-casting head (they cast no shadow; far cars are past the shadow range anyway).
   */
  farSource: ((put: FarPut) => void) | null = null;
  /** How many far cars the last sync() drew (within range and view). */
  farDrawn = 0;
  private fCam = new THREE.Vector3();
  private fFar2 = 0;
  private fBrake = 0;
  /** `cars` then `ghosts`, rebuilt for sync() while there are ghosts. */
  private drawn: Car[] = [];
  /** The same array as `cars`, seen through the public interface. */
  readonly list: readonly Vehicle[] = this.cars;

  private nextId = 1;
  private rng = new RNG(7719);
  private batches = new Map<VehicleKind, KindBatch>();
  private batchList: KindBatch[] = [];
  private paintMat: THREE.MeshStandardMaterial;
  private trimMat: THREE.MeshStandardMaterial;
  private glassMat: THREE.MeshStandardMaterial;
  private glassTintMat: THREE.MeshStandardMaterial;
  /** The Blender models' materials, shared by every kind. */
  private bodyMat: THREE.Material;
  /** The same with flake in it, for the showroom level. */
  private bodyNear: THREE.Material;
  private detailMat: THREE.MeshStandardMaterial;
  private paneMat: THREE.MeshStandardMaterial;
  /**
   * The materials that carry the baked maps (one sheet for every kind, so one set of materials): paint and detail for
   * the showroom level, then for the street level. Made when the first textured kind arrives.
   */
  private texMats: THREE.Material[] | null = null;
  /** Dents and broken glass drawn on the near and street levels (not on phones; `?dmg=0` turns them off, for timing). */
  private dmgOn = false;
  /** Bumpers lying in the road. */
  private loose!: LooseParts;
  /** The fx generator as a field, so the parts' step does not make a closure each frame. */
  private readonly rnd = (): number => this.rand();
  /** The wheels' material with the shared tire maps, made when they arrive. */
  private wheelTexMat: THREE.MeshStandardMaterial | null = null;
  private assets = new Map<VehicleKind, VehicleAsset>();
  private wheelGeo: THREE.BufferGeometry;
  private wheelMat: THREE.MeshStandardMaterial;
  private glow: Sprites;
  private pool: Sprites;
  private shadow: Sprites;
  private marks: Sprites;
  private smoke: Sprites;
  private markBorn = new Float32Array(MARKS);
  private markA = new Float32Array(MARKS);
  private markAt = 0;
  /** Seconds until the last mark laid has faded; the fade loop is skipped at zero. */
  private marksLive = 0;
  /** Per puff: x y z, vx vy vz, age, life, size, alpha. */
  private puffs = new Float32Array(PUFFS * 10);
  private puffAt = 0;
  private puffsLive = 0;
  private time = 0;
  private fxSeed = 9176;
  private camX = 0; private camZ = 0;
  private sky = { value: new THREE.Color() };
  private smokeTint = new THREE.Color();
  private awake: Car[] = [];
  /** What the street-cube face being drawn has hidden (the cars themselves, their glow and smoke), to show again after. */
  private readonly envHidden: THREE.Object3D[] = [];
  private readonly envHide = (o: THREE.Object3D): void => { if (o.visible) { o.visible = false; this.envHidden.push(o); } };
  private pairA: Car[] = [];
  private pairB: Car[] = [];
  private pairs = 0;
  /** The car being tested by the collider callbacks below, and its heading. */
  private cur!: Car;
  private curS = 0; private curC = 1;
  private wet = 0;
  /** 0..1 snow on the roads (Sky.slick), as the tires feel it. */
  private snow = 0;
  /** Snow makes the roads slippery: less grip, longer stops, wheelspin. A switch for A/B tests and tools. */
  snowGrip = true;
  /**
   * Item 34, mud season (world/seasonFx.ts sets it, 0..1): the roads are a little greasy, anything off the pavement is slower
   * and slidier, and the player's car feels the frost heaves in the road (world/seasonData.ts heaveAt).
   */
  mud = 0;
  /** Frost heaves felt so far (tests read it). */
  heaves = 0;
  private frame = 0;
  private envRT: THREE.WebGLCubeRenderTarget | null = null;
  private envCam: THREE.CubeCamera | null = null;
  /** The street behind the camera (V4, see behind()): its picture, the camera it is drawn with, frames since the last, the draws it took. */
  private revRT: THREE.WebGLRenderTarget | null = null;
  private readonly revCam = new THREE.PerspectiveCamera(100, 1 / 0.6, 0.3, REV_FAR);
  private revAge = 99;
  private revFrame = -1;
  private revAt = NaN;
  private revDrawn = NaN;
  private revDome: THREE.Mesh | null | undefined;
  revCalls = 0;
  /** -1 before the first capture, 0..5 the face due next, 6 at rest. */
  private envFace = -1;
  private envWait = 0;
  private envAt = new THREE.Vector3();
  private envMats: THREE.MeshStandardMaterial[] = [];
  /** Each enrolled material's own reflection strength, and the night it was last scaled for (see ENV_NIGHT). */
  private envBase: number[] = [];
  private envNight = 0;
  /** How much of the painted-on sky sheen is kept: less where a real reflection carries the look. */
  private sheenK = 1;
  /** The lamps' reach toward the eye on a wet road (see lamps()). A switch for tools/bench.mjs's A/B; takes effect at the next update. */
  wetReach = true;
  /** CPU milliseconds the capture has cost: the frame just drawn, and the worst frame so far (for the bench). */
  envMs = 0; envMax = 0;

  constructor(private game: Game) {
    // With the street itself to reflect, the painted-on sky sheen steps back to a trace (k); with the town's pre-made
    // reflection (world/townRefl.ts: low and medium) it steps back part of the way.
    const local = game.quality.name === 'high' && new URLSearchParams(location.search).get('carenv') !== '0';
    const town = !!(game.sky as Game['sky'] | undefined)?.town;
    const k = this.sheenK = local ? 0.3 : town ? (game.quality.name === 'low' ? 0.75 : 0.6) : 1;
    this.paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.3, envMapIntensity: 1.3 });
    sheen(this.paintMat, this.sky, 'paint', 0, 0.3 * k, 0.1 * k, 0, 0, false, true);
    this.trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.7 });
    // Ink navy lifted toward the sea. Near-black metal showed only what the environment gave it, which by day was nothing.
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x1d3a52, metalness: 0.3, roughness: 0.15, envMapIntensity: 1.6 });
    this.glassTintMat = this.glassMat.clone();
    this.glassTintMat.vertexColors = true;
    if (local) {
      this.envRT = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { type: THREE.HalfFloatType, generateMipmaps: false });
      this.envCam = new THREE.CubeCamera(0.5, 600, this.envRT);
      // The materials hold the cube from the start (black until the first capture, a few frames in), so their program
      // is the one the background warm-up compiles with the town's. Switching it in at the first capture made three
      // build a new program for the cars in that frame: a 600-800 ms freeze early in every visit at high quality.
      this.envRT.texture.needsPMREMUpdate = true;
      if (ssrWanted(game.quality.name) && REV_Q.get('rev') !== '0') {
        const h = Math.round(REV_W * 0.6), z = new THREE.DepthTexture(REV_W, h, THREE.UnsignedIntType);
        z.minFilter = z.magFilter = THREE.NearestFilter;
        this.revRT = new THREE.WebGLRenderTarget(REV_W, h, { type: THREE.HalfFloatType, depthTexture: z, generateMipmaps: false });
        carSsr.tRev.value = this.revRT.texture; carSsr.tRevZ.value = z;
      }
    }
    sheen(this.glassMat, this.sky, 'glass', 0.04 * k, 0.75 * k, 0.2 * k, 0.44 * k);
    sheen(this.glassTintMat, this.sky, 'glass', 0.04 * k, 0.75 * k, 0.2 * k, 0.44 * k);
    this.mirror(this.glassTintMat, 1.3, true);
    this.wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.75 });
    this.wheelGeo = wheelGeometry();
    // Phones keep the cheap paint: a clearcoat is a second specular lobe on every pixel of every car.
    const low = game.quality.name === 'low';
    // Without the live cube the plain paint and the far glass read the town's pre-made reflection too.
    if (!local) { this.mirror(this.paintMat, 1.3); this.mirror(this.glassMat, 1.6); }
    this.bodyMat = low ? this.paintMat : this.coat(null, false);
    this.bodyNear = low ? this.paintMat : this.coat(null, true);
    this.detailMat = this.mirror(detailMaterial(), 1.25);
    // Near glass lets a little of the cabin through (a cabin is dark: lit only through its windows, so 13% of it, not
    // 18%, reads as a real one does from outside). Far glass and phones use the opaque tinted one.
    this.paneMat = this.glassTintMat.clone();
    this.paneMat.transparent = true; this.paneMat.opacity = 0.87;
    // A dielectric, so three.js gives it glass's own four percent; the old part-metal pane was a tinted mirror.
    if (local) { this.paneMat.metalness = 0; this.paneMat.roughness = 0.04; this.paneMat.color.setHex(0x0c1a24); }
    sheen(this.paneMat, this.sky, 'pane', 0.04 * k, 0.75 * k, 0.2 * k, 0.44 * k, 0, true);
    this.mirror(this.paneMat, 1.4, true);
    for (const m of [this.glassMat, this.glassTintMat, this.paneMat]) burnable(m, 'glass');
    burnable(this.detailMat, 'detail');
    this.dmgOn = !low && new URLSearchParams(location.search).get('dmg') !== '0';
    if (this.dmgOn) {
      damageShader(this.bodyMat, 'paint'); damageShader(this.bodyNear, 'paint'); damageShader(this.detailMat, 'detail');
      damageShader(this.paneMat, 'glass'); damageShader(this.glassTintMat, 'glass');
    }
    this.loose = new LooseParts(game.scene, game.quality.shadows);
    // ?glb=0 keeps every kind procedural, for comparing.
    // ?cartex=0 leaves the baked maps unfetched (the near levels then have no occlusion at all: for timing only).
    // So does a phone at medium (quality.lean): two 4096-texel sheets are too much of its memory for what a small screen shows.
    // So does a video card too small for the shared sheet: a texture it refuses reads as black, which is a black car.
    const sheetFits = game.renderer.capabilities.maxTextureSize >= SHEET_TEXELS;
    // A kind's baked maps go to the video card one cell of the shared sheets at a time (place() in vehicleAssets.ts).
    const send: SendCell = (sheet, texels, size, x, y, blank) => this.sendCell(sheet, texels, size, x, y, blank);
    // Phones fetch the one small file of far levels and nothing else. The rest show those far levels until a kind's
    // own file is in (`?carfar=0`: the old way, block cars until then), and the title card waits for them and for
    // the three cars parked where the game opens (core/assets.ts).
    if (new URLSearchParams(location.search).get('glb') !== '0') {
      const far = low ? 'only' : new URLSearchParams(location.search).get('carfar') === '0' ? 'none' : 'first';
      assets.hold(loadVehicleAssets((a) => this.adopt(a), { textures: !low && !game.quality.lean && sheetFits && new URLSearchParams(location.search).get('cartex') !== '0', send, far }).opening, 'cars');
    }
    this.glow = new Sprites(1024, GLOW_VS, glowTexture(), 6);
    this.pool = new Sprites(160, POOL_VS, poolTexture(), 5);
    this.shadow = new Sprites(480, GROUND_VS, shadowTexture(), 2, new THREE.Color(0x0b1322));
    this.marks = new Sprites(MARKS, GROUND_VS, markTexture(), 3, new THREE.Color(0x0a0c11));
    this.smoke = new Sprites(PUFFS, PUFF_VS, puffTexture(), 7, this.smokeTint);
    // The marks are a ring that is always drawn whole; a slot not yet used is a quad of no width.
    this.marks.n = MARKS;
    for (let i = 0; i < MARKS; i++) this.marks.col[i * 4] = 1;
    game.scene.add(this.glow.mesh, this.pool.mesh, this.shadow.mesh, this.marks.mesh, this.smoke.mesh);
    this.marks.mesh.visible = this.shadow.mesh.visible = this.smoke.mesh.visible = false;
  }

  // ── Roster ─────────────────────────────────────────────────────────────────

  spawn(kind: VehicleKind, x: number, z: number, h: number, color?: number): Vehicle {
    const spec = SPECS[kind];
    const c = new Car(this.nextId++, spec, this.batch(kind));
    // The owner's C-Max is always its own grey, also where a caller hands every kind one colour (the towed car).
    c.color = kind === 'cmax' ? spec.colors[0] : color ?? spec.colors[Math.floor(this.rng.next() * spec.colors.length)];
    c.x = x; c.z = z; c.h = h;
    this.seat(c);
    this.cars.push(c);
    // `?dmgtest=1`: every car starts battered somewhere, for timing the damage (tools/lead/rafprobe.mjs --query dmgtest=1).
    if (DMG_TEST) { const a = this.rand() * 6.283; c.dmg = new CarDamage(); dent(c.dmg, Math.sin(a) * c.hw, Math.cos(a) * c.hl, c.hl, c.hw, 12 + this.rand() * 14, () => this.rand()); }
    return c;
  }

  remove(v: Vehicle): void {
    const i = this.cars.indexOf(v as Car);
    if (i >= 0) this.cars.splice(i, 1);
    (v as Car).removed = true;
  }

  // ── Ghosts (src/net/): another player's car, drawn from what their browser sends ──────────────────────────────
  // A ghost is not in `list`: it has no physics of its own, nobody can get in, and no other system ever sees it. It
  // goes through sync() with the simulated cars, so it gets the same model, paint and lamps.
  // It IS solid (stage 2, step 2): this browser's moving cars and its people on foot run into it. The ghost itself
  // never moves from here (its own browser is in charge of it), but the knock is worked out with its real weight, so
  // each browser gives its own car its own half of the same crash.

  ghost(kind: VehicleKind, color: number): Vehicle {
    const c = new Car(this.nextId++, SPECS[kind], this.batch(kind));
    c.color = color;
    c.asleep = false;
    // Somebody is at the wheel: this is what lights the daytime strip and the indicators.
    c.driver = 'ai';
    c.puppet = true;
    this.ghosts.push(c);
    return c;
  }

  unghost(v: Vehicle): void {
    const i = this.ghosts.indexOf(v as Car);
    if (i >= 0) this.ghosts.splice(i, 1);
  }

  // ── Shared cars (src/net/shared.ts): the town's traffic as the host's browser simulates it ─────────────────────
  // Unlike a ghost, a shared car IS in `list`: it is drawn, heard and walked into like any other, and this browser's
  // own cars collide with it as with something that cannot be moved. It has no physics of its own: ghostPose() puts
  // it where the host says it is. Switching `shared` off hands it to this browser's physics from where it stands,
  // with the speed it was last given.
  setShared(v: Vehicle, on: boolean): void {
    const c = v as Car;
    if (c.shared === on) return;
    c.shared = on;
    c.asleep = false;
    c.stale = true;
    if (on) { c.yawRate = 0; c.vy = 0; c.slip = 0; c.sliding = false; c.loose = 0; c.mkOn = false; return; }
    // On the ground where it stands, as seat() does, but still rolling.
    const s = Math.sin(c.h), co = Math.cos(c.h), half = c.spec.wheelbase / 2, t = c.spec.track / 2;
    c.gF = c.yF = groundAt(c.x + s * half, c.z + co * half);
    c.gR = c.yR = groundAt(c.x - s * half, c.z - co * half);
    c.vyF = c.vyR = 0;
    c.onF = c.onR = c.onGround = true;
    c.y = (c.yF + c.yR) / 2;
    c.pitch = Math.atan2(c.yF - c.yR, c.spec.wheelbase);
    const gl = Math.max(groundAt(c.x + co * t, c.z - s * t), c.y - 0.4);
    const gr = Math.max(groundAt(c.x - co * t, c.z + s * t), c.y - 0.4);
    c.groundRoll = c.roll = Math.atan2(gl - gr, c.spec.track);
    c.lift = clamp((gl + gr) / 2 - c.y, -0.2, 0.2);
    c.vy = c.yawRate = 0;
    c.airTime = 0; c.rest = 0;
    c.susp = c.suspV = c.rollV = c.pitchV = 0;
    c.braking = c.reversing = false;
  }

  /**
   * A standing car that has just been put on the street where something else may already be (the host standing a car
   * another player left): awake for a moment, so that anything it overlaps is pushed clear now, where it can be seen,
   * and not whenever one of the two next happens to be woken.
   */
  wake(v: Vehicle): void { const c = v as Car; c.asleep = false; c.rest = 0; c.stale = true; }

  /** A standing car goes back to sleep exactly where it is (a parked car handed back to this browser's physics). */
  park(v: Vehicle): void { this.seat(v as Car); }

  /** Place a ghost or a shared car for this frame. steer: -1..1 as in VehicleControls; speed: signed, along the nose. */
  ghostPose(v: Vehicle, x: number, y: number, z: number, h: number, pitch: number, roll: number, steer: number, speed: number, braking: boolean, reversing: boolean, dt: number): void {
    const c = v as Car;
    c.x = x; c.y = y; c.z = z; c.h = h;
    c.pitch = pitch; c.roll = c.groundRoll = roll;
    c.vx = Math.sin(h) * speed; c.vz = Math.cos(h) * speed;
    c.ctl.steer = steer;
    c.steerAng = Math.atan(c.steerPos = steer) * 0.45 / (1 + Math.abs(speed) * 0.05);
    const turn = speed / c.spec.wheelR * dt;
    c.spinF = (c.spinF + turn) % (Math.PI * 2); c.spinR = (c.spinR + turn) % (Math.PI * 2);
    c.braking = braking; c.reversing = reversing;
    const sky = this.game.sky as Game['sky'] | undefined;
    c.lights = !!sky && sky.night > 0.5 && !c.wreck;
    if (c.flash > 0) { c.flash = Math.max(0, c.flash - dt); if ((c.flash * 7 | 0) % 2 === 0) c.lights = !c.lights; }
    c.stale = true;
    // Another player's car has just been put somewhere new. Whatever of this browser's it now lies in is pushed out
    // and stopped HERE, not at the next step: nothing ever reads, draws or sends a state with the two overlapped.
    if (c.puppet && dt > 0) {
      const awake = this.awake;
      for (let i = 0; i < awake.length; i++) {
        const a = awake[i];
        if (a.removed || a.sunk || a.shared) continue;
        const reach = a.rad + c.rad + PUPPET_REACH, dx = c.x - a.x, dz = c.z - a.z;
        if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
        this.collide(a, c);
      }
    }
  }

  nearest(x: number, z: number, maxDist: number, pred?: (v: Vehicle) => boolean): Vehicle | null {
    let best: Car | null = null, bd = maxDist * maxDist;
    for (const c of this.cars) {
      const dx = c.x - x, dz = c.z - z, d = dx * dx + dz * dz;
      if (d < bd && (!pred || pred(c))) { bd = d; best = c; }
    }
    return best;
  }

  resolveCircle(p: { x: number; z: number }, r: number, y: number): Vehicle | null {
    // Kid-friendly mode (core/kid.ts): cars and people pass straight through each other.
    if (kid.on) return null;
    let hit: Car | null = null;
    // (The other players' cars are solid to walk into as well.)
    for (let k = this.ghosts.length ? 1 : 0; k >= 0; k--) for (const c of k ? this.ghosts : this.cars) {
      const reach = c.rad + r;
      let dx = p.x - c.x;
      if (dx > reach || dx < -reach) continue;
      let dz = p.z - c.z;
      if (dz > reach || dz < -reach) continue;
      // Standing on the roof, or under a car that is up on a bridge.
      if (y > c.y + c.spec.height - 0.1 || y + 1.7 < c.y) continue;
      const s = Math.sin(c.h), co = Math.cos(c.h);
      let lf = dx * s + dz * co, lr = -dx * co + dz * s;
      const ef = lf - clamp(lf, -c.hl, c.hl), er = lr - clamp(lr, -c.hw, c.hw);
      const d2 = ef * ef + er * er;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = (r - d) / d;
        lf += ef * push; lr += er * push;
      } else if (c.hw - Math.abs(lr) < c.hl - Math.abs(lf)) lr = (lr < 0 ? -1 : 1) * (c.hw + r);
      else lf = (lf < 0 ? -1 : 1) * (c.hl + r);
      p.x = c.x + lf * s - lr * co;
      p.z = c.z + lf * co + lr * s;
      dx = 0; dz = 0;
      hit = c;
    }
    return hit;
  }

  /** Put a car on the ground where it stands, at rest and asleep. */
  private seat(c: Car): void {
    const s = Math.sin(c.h), co = Math.cos(c.h), half = c.spec.wheelbase / 2, t = c.spec.track / 2;
    c.gF = c.yF = groundAt(c.x + s * half, c.z + co * half);
    c.gR = c.yR = groundAt(c.x - s * half, c.z - co * half);
    c.vyF = c.vyR = 0;
    c.onF = c.onR = c.onGround = true;
    c.y = (c.yF + c.yR) / 2;
    c.pitch = Math.atan2(c.yF - c.yR, c.spec.wheelbase);
    const gl = Math.max(groundAt(c.x + co * t, c.z - s * t), c.y - 0.4);
    const gr = Math.max(groundAt(c.x - co * t, c.z + s * t), c.y - 0.4);
    c.groundRoll = c.roll = Math.atan2(gl - gr, c.spec.track);
    c.lift = clamp((gl + gr) / 2 - c.y, -0.2, 0.2);
    c.vx = c.vy = c.vz = c.yawRate = 0;
    c.airTime = 0; c.slip = 0; c.sliding = false;
    c.wade = 0; c.soft = false; c.mkOn = false;
    this.sleep(c);
  }

  private sleep(c: Car): void {
    c.asleep = true;
    c.vx = c.vy = c.vz = c.yawRate = 0;
    c.vyF = c.vyR = 0;
    c.susp = c.suspV = c.rollV = c.pitchV = 0;
    c.slip = 0; c.sliding = false; c.loose = 0; c.rest = 0;
    c.lights = false; c.braking = false; c.reversing = false;
    c.sx = c.x; c.sz = c.z; c.sh = c.h;
    c.stale = true;
  }

  // ── Frame ──────────────────────────────────────────────────────────────────

  update(dt: number): void {
    const list = this.cars, awake = this.awake, game = this.game;
    // The sky is built before the vehicles, but tests stub the game with less.
    const sky = game.sky as Game['sky'] | undefined;
    this.wet = sky ? Math.max(sky.wet, roads.wet) : 0;
    this.snow = sky && this.snowGrip ? sky.slick ?? 0 : 0;
    this.reflect(dt);
    const night = sky ? sky.night : 0;
    // A zero-length step would divide by it; there is nothing to simulate anyway.
    if (Math.abs(night - this.envNight) > 0.01 || (night === 0) !== (this.envNight === 0)) {
      this.envNight = night;
      for (let i = 0; i < this.envMats.length; i++) this.envMats[i].envMapIntensity = this.envBase[i] * (1 - ENV_NIGHT * night);
      SSR_NIGHT.value = 1 / (1 - ENV_NIGHT * night);
    }
    if (dt <= 0) { this.sync(night); return; }
    this.time += dt;
    this.loose.update(dt, groundAt, this.rnd);
    const eye = game.view ? game.view.pos : game.camera.position;
    this.camX = eye.x; this.camZ = eye.z;
    const day = 1 - night;
    this.sky.value.setRGB(0.5, 0.67, 0.8).multiplyScalar(0.04 + 0.96 * day);
    // Bone by day; under the sodium lamps smoke is only a shade paler than the road.
    this.smokeTint.setRGB(0.88, 0.8, 0.62).multiplyScalar(0.22 + 0.78 * day);

    awake.length = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      // Placed by the network: nothing to simulate, but the awake cars still find it in their way (findPairs).
      if (c.shared) continue;
      if (c.asleep) {
        if (c.x !== c.sx || c.z !== c.sz || c.h !== c.sh) { this.seat(c); c.asleep = false; }
        else if (c.driver !== null || c.vx !== 0 || c.vz !== 0 || c.vy !== 0 || c.yawRate !== 0) c.asleep = false;
        else continue;
      }
      awake.push(c);
    }

    if (awake.length > 0) {
      const n = Math.max(1, Math.ceil(dt / STEP - 1e-6)), h = dt / n;
      this.findPairs(dt);
      for (let s = 0; s < n; s++) {
        for (let i = 0; i < awake.length; i++) {
          const c = awake[i];
          if (c.sunk || c.ditch) { this.sink(c, h); continue; }
          this.step(c, h);
          this.cur = c; this.curS = Math.sin(c.h); this.curC = Math.cos(c.h);
          game.col.forBoxes(c.x, c.z, c.rad + 0.3, this.onBox);
          game.col.forProps(c.x, c.z, c.rad + 0.6, this.onProp);
        }
        for (let i = 0; i < this.pairs; i++) this.collide(this.pairA[i], this.pairB[i]);
      }
      let dead = false;
      for (let i = 0; i < awake.length; i++) {
        const c = awake[i];
        this.settle(c, dt);
        this.trail(c, dt);
        c.lights = c.driver !== null && night > 0.5 && !c.sunk;
        if (c.flash > 0) { c.flash = Math.max(0, c.flash - dt); if ((c.flash * 7 | 0) % 2 === 0) c.lights = !c.lights; }
        if (c.dead) dead = true;
      }
      if (dead) for (let i = list.length - 1; i >= 0; i--) if (list[i].dead) { list[i].removed = true; list.splice(i, 1); }
      // Doors, wheels and bumpers lying in the road are kicked aside by a car that drives through them.
      if (this.loose.alive > 0) for (let i = 0; i < awake.length; i++) { const c = awake[i]; this.loose.kick(c.x, c.z, c.h, c.hl, c.hw, c.vx, c.vz, this.rnd); }
    }
    this.pairs = 0;
    this.fx(dt);
    this.sync(night);
  }

  /** Once a frame: which cars could touch during it. Awake pairs are listed once; sleepers only against the awake. */
  private findPairs(dt: number): void {
    const list = this.cars, awake = this.awake, ghosts = this.ghosts;
    let n = 0;
    for (let i = 0; i < awake.length; i++) {
      const a = awake[i];
      const reachA = a.rad + (Math.abs(a.vx) + Math.abs(a.vz)) * dt + 0.5;
      for (let j = 0; j < list.length; j++) {
        const b = list[j];
        if (b === a || (!b.asleep && !b.shared && b.id < a.id)) continue;
        const reach = reachA + b.rad + (b.asleep ? 0 : (Math.abs(b.vx) + Math.abs(b.vz)) * dt);
        const dx = b.x - a.x;
        if (dx > reach || dx < -reach) continue;
        const dz = b.z - a.z;
        if (dz > reach || dz < -reach) continue;
        this.pairA[n] = a; this.pairB[n] = b; n++;
      }
      // The other players' cars: in the way of everything that moves here.
      for (let j = 0; j < ghosts.length; j++) {
        const b = ghosts[j];
        // (Wider than for a simulated car: it is put down afresh every frame from what the network says, in steps
        // that have nothing to do with dt, and collide() must have seen which side of it this car was on beforehand.)
        const reach = reachA + b.rad + (Math.abs(b.vx) + Math.abs(b.vz)) * dt + PUPPET_REACH;
        const dx = b.x - a.x;
        if (dx > reach || dx < -reach) continue;
        const dz = b.z - a.z;
        if (dz > reach || dz < -reach) continue;
        this.pairA[n] = a; this.pairB[n] = b; n++;
      }
    }
    this.pairs = n;
  }

  // ── Driving ────────────────────────────────────────────────────────────────

  private step(c: Car, dt: number): void {
    // An overpass and the road under it share x, z: the ground this car finds is the one just below it.
    setGroundHint(c.y);
    if (carHooks.step !== null && c.driver === 'player' && carHooks.step(c, dt)) return;
    const sp = c.spec, ctl = c.ctl;
    let sh = Math.sin(c.h), ch = Math.cos(c.h);
    let vf = c.vx * sh + c.vz * ch;
    let vr = -c.vx * ch + c.vz * sh;
    const driven = c.driver !== null;
    let throttle = driven ? clamp(ctl.accel, -1, 1) : 0;
    // Out of fuel or charge (game/fuel.ts, Fixes U8): the engine is dead, so the pedal that would drive does nothing and the
    // car coasts (engine-off drag); the one that would brake still brakes, and the wheel still steers.
    if (c.fuel === 0 && c.driver === 'player' && ((throttle > 0 && vf >= -0.6) || (throttle < 0 && vf <= 0.6))) throttle = 0;
    const wish = driven ? clamp(ctl.steer, -1, 1) : 0;
    const hb = driven && ctl.handbrake;
    const absV = Math.abs(vf);
    if (c.loose > 0) c.loose -= dt;
    if (c.hitT > 0) c.hitT -= dt;

    // Keys are all-or-nothing, so the wheel is turned for the player: briskly
    // toward the wish, faster back to center, more gently the faster the car goes.
    const turningIn = wish * c.steerPos >= 0 && Math.abs(wish) > Math.abs(c.steerPos);
    const rate = (turningIn ? 7 - 3 * clamp01(absV / sp.topSpeed) : 8.5) * dt;
    const ds = wish - c.steerPos;
    c.steerPos += ds > rate ? rate : ds < -rate ? -rate : ds;

    // Sand gives under the tires: less bite, and (below) it drags.
    // Packed snow: about half the bite (the slide comes early and lasts; see snowGrip).
    const mud = this.mud;
    // Item 45 (world/roadCond.ts): puddles, black ice, and plowed or salted lanes. surf is the road's grip here, snow the snow's share of it.
    let surf = 1, snow = this.snow;
    if (roads.active && c.onGround) {
      roads.sample(c.x, c.z);
      surf = roads.grip; snow = this.snow * roads.snowK;
      const pi = roads.puddle;
      if (c.driver === 'player') {
        if (pi >= 0 && c.puddleIn < 0 && absV > 9) {
          // A puddle at speed: a tug at the wheel, and above about 36 mph the car aquaplanes for most of a second.
          roads.tugs++;
          c.yawRate += (pi & 1 ? 1 : -1) * 0.16 * clamp01(absV / 16);
          if (absV > 16) c.aquaT = AQUA_S; else c.aquaT = Math.max(c.aquaT, 0.25);
        }
      } else if (roads.onIce && c.loose <= 0 && absV > 7 && this.rand() < dt * 0.1 * clamp01(roads.ice * 2)) {
        // A rare AI slide on ice.
        roads.skids++;
        c.loose = 1.4; c.yawRate += (this.rand() < 0.5 ? -1 : 1) * (0.5 + this.rand() * 0.5);
      }
      c.puddleIn = pi;
    } else c.puddleIn = -1;
    if (c.aquaT > 0) c.aquaT -= dt;
    const gripBase = sp.grip * surf * (c.aquaT > 0 ? 0.6 : 1) * (1 - 0.22 * this.wet) * (1 - 0.5 * snow) * (c.soft ? 0.7 * (1 - 0.22 * mud) : 1) * (1 - 0.07 * mud);
    // Frost heave: a ridge across the road here and there; the springs take it as the wheels cross, and the body hops a little.
    if (mud > 0 && c.driver === 'player' && c.onGround && !c.soft) {
      const hv = heaveAt(c.x, c.z);
      if (hv && !c.heaveIn && absV > 3) {
        const k = clamp01(absV / 14);
        c.suspV += 3.4 * k; c.vy += 0.9 * k; this.heaves++;
      }
      c.heaveIn = hv;
    }
    if (hb) c.hbT = 0.6; else if (c.hbT > 0) c.hbT -= dt;
    const speed2 = vf * vf + vr * vr;

    if (c.onF || c.onR) {
      // The steering limit narrows with speed so the cornering force asked for
      // never exceeds what the tires give. A sliding car is allowed more lock:
      // that is what lets a drift be held and a handbrake turn come round.
      const free = c.sliding || hb;
      const tanMax = Math.tan(sp.steer);
      const tanLim = Math.min(tanMax, gripBase * (free ? 3.6 : CORNER) * sp.wheelbase / (vf * vf + 0.01));
      // Aquaplaning: the front tires float and the wheel goes light (it takes a third of the steering).
      const tanS = c.steerPos * tanLim * (c.aquaT > 0 ? 0.35 : 1);
      c.steerAng = Math.atan(c.steerPos * Math.max(tanLim, 0.16));

      // Engine, brakes, drag.
      const a0 = sp.accel * ACCEL_K * (ACCEL_TUNE[sp.kind] ?? 1);
      let along = 0, brake = 0;
      c.reversing = false;
      if (throttle > 0) {
        if (vf < -0.6) brake = throttle;
        else { const u = vf / (sp.topSpeed * OVERRUN); along = throttle * a0 * (1 - u * u) * clamp01((sp.topSpeed - vf) / (0.01 * sp.topSpeed)); }
      } else if (throttle < 0) {
        if (vf > 0.6) brake = -throttle;
        // Capped at about 25 mph: enough for a reverse flick, not a getaway gear.
        else { const u = vf / Math.min(sp.topSpeed * 0.3, 11); along = throttle * a0 * 0.6 * Math.max(0, 1 - u * u); c.reversing = true; }
      }
      // Wading: the engine labors and the water pushes back harder the faster the car goes. Nothing
      // here holds a stopped car, so it can always back out.
      if (c.wade > 0) along *= 1 - 0.35 * clamp01(c.wade / 0.6);
      // The wheels spin on snow: a gentler pull away.
      along *= (1 - 0.4 * snow) * (0.45 + 0.55 * surf);
      // A crumpled front is a hurt engine and a bent frame: a little less pull (carDamage.ts).
      if (c.dmg) along *= c.dmg.power();
      // Feet off: engine braking and drag bring it to rest in a block or so. A car nobody is in sits in gear.
      // Light at speed, so lifting through a bend is not half a brake; firmer near walking pace so it does stop.
      let drag = throttle === 0 ? (0.55 + 0.02 * absV) * (COAST[sp.kind] ?? 1) + (absV < 5 ? 1 - absV / 5 : 0) : 0.15;
      drag += brake * sp.brake * (1 - 0.15 * this.wet - 0.5 * snow) * (0.12 + 0.88 * surf);
      // Locked rears scrub little speed: the slide has to carry the car round.
      if (hb) drag += sp.brake * 0.4;
      if (c.wade > 0) drag += c.wade * (0.3 + 2.4 * absV + 0.15 * absV * absV);
      if (c.soft) drag += (1.2 + 1.3 * mud) * clamp01(absV / 2);
      // A car with a wheel gone drags that corner on the road: it slows, and the hub throws sparks.
      if (c.dmg !== null && c.dmg.wheelOff !== 0 && absV > 1) {
        drag += 1.1 * clamp01(absV / 4);
        c.sparkT -= dt;
        if (c.sparkT <= 0 && c.onGround && absV > 3) {
          c.sparkT = 0.05 + this.rand() * 0.06;
          const wo = c.dmg.wheelOff;
          this.sparkAt(c, (wo & 5) ? sp.track / 2 : -sp.track / 2, (wo & 3) ? sp.wheelbase / 2 : -sp.wheelbase / 2, 2 + (this.rand() * 3 | 0));
        }
      }
      if (!driven) drag += 5;
      c.braking = brake > 0.05 || hb;
      // Hills: the part of gravity along the slope.
      const slope = (c.yF - c.yR) / sp.wheelbase;
      along -= GRAV * slope / Math.sqrt(1 + slope * slope);
      vf += along * dt;
      const dv = drag * dt;
      c.along = along - (absV > 0.5 ? (vf > 0 ? drag : -drag) : 0);
      if (vf > dv) vf -= dv; else if (vf < -dv) vf += dv; else vf = 0;

      // Tires. Sideways speed dies exponentially, but no faster than the tires
      // can physically push: without the cap a car turned broadside stops as if
      // it had hit glue.
      // Only the cars with power to spare break the rear loose: nobody wants a bus that drifts by accident.
      const power = sp.drive === 'rwd' && throttle > 0.8 && Math.abs(c.steerPos) > 0.45 && vf > 1.5 && vf < 15 ? clamp01((sp.accel - 6) / 3) : 0;
      let grip = gripBase * (c.dmg ? c.dmg.grip() : 1);
      if (hb) grip *= sp.drive === 'rwd' ? 0.2 : 0.25; else if (c.sliding || c.loose > 0) grip *= 0.5; else grip *= 1 - 0.5 * power;
      const cap = gripBase * 1.75 * (hb ? 0.5 : c.sliding ? 0.75 : 1) * dt;
      const avr = Math.abs(vr);
      let dvr = avr * (1 - Math.exp(-grip * dt));
      if (dvr > cap) dvr = cap;
      vr += vr > 0 ? -dvr : dvr;

      if (!c.sliding) { if (avr > SLIDE_IN && speed2 > 16) c.sliding = true; }
      else if ((avr < SLIDE_OUT && !hb) || speed2 < 4) c.sliding = false;

      // Heading.
      if (c.onF) {
        let yawWish = -vf * tanS / sp.wheelbase;
        // A flat drags the car toward its side.
        if (c.dmg && c.dmg.tyres) yawWish += c.dmg.pull() * 0.03 * vf / sp.wheelbase;
        yawWish *= 1 + 0.5 * power;
        // A sliding car weathervanes: left alone, the nose swings back to the way it is going.
        // Not for a moment after the handbrake, and less the further round the car already is: a turn
        // that has gone past sixty degrees should finish, not unwind.
        if (c.sliding && !hb && c.hbT <= 0) yawWish -= ALIGN * (vr / Math.sqrt(speed2 + 4)) * clamp(vf / 8, -1, 1);
        const lazy = c.sliding || hb || c.loose > 0;
        // Steering against the spin is answered at once: that is the catch. A spin
        // that is already turning carries on by itself for a while, which is what
        // takes a handbrake turn past ninety degrees after the nose has stopped leading.
        const fading = Math.abs(yawWish) < Math.abs(c.yawRate);
        const k = !lazy ? 14 : yawWish * c.yawRate < 0 ? 9 : fading ? (hb ? 0.7 : c.hbT > 0 ? 1.6 : 3) : 6;
        c.yawRate = damp(c.yawRate, yawWish, k, dt);
      }

      const launch = sp.drive === 'rwd' && throttle > 0.9 && vf < 6 && a0 > 5.5 ? (1 - Math.max(vf, 0) / 6) * 0.6 : 0;
      c.slip = clamp01(Math.max((avr - 1.5) / 5, hb && speed2 > 9 ? 0.6 : 0, launch, c.soft ? 0.25 * clamp01(absV / 8) : 0));
    } else {
      // In the air nothing steers and nothing pushes.
      c.yawRate *= Math.exp(-0.5 * dt);
      c.slip = 0; c.along = 0;
      c.steerAng = Math.atan(c.steerPos * 0.3);
    }

    c.vx = sh * vf - ch * vr;
    c.vz = ch * vf + sh * vr;
    c.h += c.yawRate * dt;
    sh = Math.sin(c.h); ch = Math.cos(c.h);

    let nx = c.x + c.vx * dt, nz = c.z + c.vz * dt;
    const bd = this.game.plan.bounds;
    if (nx < bd.x0) { nx = bd.x0; if (c.vx < 0) c.vx = 0; } else if (nx > bd.x1) { nx = bd.x1; if (c.vx > 0) c.vx = 0; }
    if (nz < bd.z0) { nz = bd.z0; if (c.vz < 0) c.vz = 0; } else if (nz > bd.z1) { nz = bd.z1; if (c.vz > 0) c.vz = 0; }

    // Ground that rises more than a wheel can climb is a wall: the back of a
    // ramp, the side of the pier. Probe the leading bumper and both flanks.
    const half = sp.wheelbase / 2, t = sp.track / 2;
    const lead = vf >= 0 ? 1 : -1;
    const gLead = groundAt(nx + sh * lead * c.hl, nz + ch * lead * c.hl);
    let gl = groundAt(nx + ch * t, nz - sh * t);
    let gr = groundAt(nx - ch * t, nz + sh * t);
    let blocked = false;
    // The bumper is ahead of the axle, so on a ramp the ground under it is honestly higher: allow for that, or the bus cannot climb one.
    if (gLead > (lead > 0 ? c.yF : c.yR) + WALL + (c.hl - half) * 0.45) blocked = this.wall(c, nx + sh * lead * c.hl, nz + ch * lead * c.hl, -sh * lead, -ch * lead) || blocked;
    if (gl > c.y + WALL) blocked = this.wall(c, nx + ch * t, nz - sh * t, -ch, sh) || blocked;
    if (gr > c.y + WALL) blocked = this.wall(c, nx - ch * t, nz + sh * t, ch, -sh) || blocked;
    if (blocked) {
      nx = c.x; nz = c.z;
      gl = groundAt(nx + ch * t, nz - sh * t);
      gr = groundAt(nx - ch * t, nz + sh * t);
    }
    const moved = Math.hypot(nx - c.x, nz - c.z);
    const ux = moved > 1e-6 ? (nx - c.x) / moved : sh, uz = moved > 1e-6 ? (nz - c.z) / moved : ch;
    c.x = nx; c.z = nz;

    // Axles.
    const wasAir = c.airTime;
    const onF0 = c.onF, onR0 = c.onR;
    const fx = nx + sh * half, fz = nz + ch * half, rx = nx - sh * half, rz = nz - ch * half;
    let land = 0;
    {
      const g = groundAt(fx, fz);
      // An axle in the air while the other is planted is held up by the chassis, mostly.
      let vy = c.vyF - GRAV * (onR0 && !onF0 ? 0.3 : 1) * dt;
      let y = c.yF + vy * dt;
      if (y <= g + (onF0 ? 0.02 : 0)) {
        const f = this.follow(g, c.gF, c.vyF, moved, dt, fx, fz, ux, uz);
        if (!onF0) land = Math.max(land, f - vy);
        y = g; vy = f; c.onF = true;
      } else c.onF = false;
      c.yF = y; c.vyF = vy; c.gF = g;
    }
    {
      const g = groundAt(rx, rz);
      let vy = c.vyR - GRAV * (onF0 && !onR0 ? 0.3 : 1) * dt;
      let y = c.yR + vy * dt;
      if (y <= g + (onR0 ? 0.02 : 0)) {
        const f = this.follow(g, c.gR, c.vyR, moved, dt, rx, rz, ux, uz);
        if (!onR0) land = Math.max(land, f - vy);
        y = g; vy = f; c.onR = true;
      } else c.onR = false;
      c.yR = y; c.vyR = vy; c.gR = g;
    }
    c.onGround = c.onF || c.onR;
    if (c.onGround) {
      c.airTime = 0;
      if (land > 1.2 && wasAir > 0.08) {
        c.suspV += Math.min(land, 14) * 0.2;
        if (land > 6.5) this.impact(c, land * 0.45, null, c.x, c.z, land > 11 ? (land - 11) * 2 : 0);
      }
    } else {
      if (c.airTime === 0) {
        // The front left the lip first and has been falling longer. Left alone that
        // difference keeps turning the car over all the way down; keep only a little of it.
        const mid = (c.vyF + c.vyR) / 2;
        c.vyF = mid + (c.vyF - mid) * 0.3; c.vyR = mid + (c.vyR - mid) * 0.3;
      }
      c.airTime += dt;
      // The slow nose-down every thrown car does.
      const drop = 0.13 * half * dt;
      c.yF -= drop; c.yR += drop;
    }
    // The axles are independent, so nothing but this keeps the car from standing on its tail.
    // Too steep between the axles: split the difference, or, with one axle on the ground and the other not, move only
    // the one in the air (pushing a planted axle into the road to meet it sank the wheels).
    const maxD = sp.wheelbase * 0.62, d = c.yF - c.yR;
    const ex = d > maxD ? d - maxD : d < -maxD ? d + maxD : 0;
    if (ex !== 0) {
      const kF = c.onF === c.onR ? 0.5 : c.onF ? 0 : 1;
      c.yF -= ex * kF; c.yR += ex * (1 - kF);
    }

    c.y = (c.yF + c.yR) / 2;
    c.vy = (c.vyF + c.vyR) / 2;
    c.pitch = Math.atan2(c.yF - c.yR, sp.wheelbase);
    if (c.onF && c.onR) {
      // A flank hanging over a drop (the pier's edge) must not tip the car into it.
      gl = Math.max(gl, c.y - 0.35); gr = Math.max(gr, c.y - 0.35);
      c.groundRoll = damp(c.groundRoll, clamp(Math.atan2(gl - gr, sp.track), -0.5, 0.5), 12, dt);
      c.lift = damp(c.lift, clamp((gl + gr) / 2 - c.y, -0.2, 0.2), 14, dt);
    } else {
      c.groundRoll = damp(c.groundRoll, 0, 1.2, dt);
      c.lift = damp(c.lift, 0, 6, dt);
    }
    c.roll = c.groundRoll;

    const wl = c.wl = waterLevelAt(c.x, c.z);
    c.wade = c.onGround && c.y < wl ? wl - c.y : 0;
    // Everything off the paved grid that is not a deck or the bridge is sand or shore turf. The box
    // is the city core's, as in groundAt().
    c.soft = c.onGround && c.wade === 0 && (c.x < -610 || c.x > 610 || c.z < -440 || c.z > 410)
      && !(c.z < -430 && Math.abs(c.x - BRIDGE.x) <= BRIDGE.hw + 2) && Math.abs(c.y - terrainAt(c.x, c.z)) < 0.03;

    // The sea takes a car that lands in it or wades in past its sills. Surf to the hubs is only slow going.
    if (c.y < wl - 0.1 && groundAt(c.x, c.z) < wl - DEEP) {
      c.ditch = true;
      c.sinkT = 0;
      c.dive = clamp(-c.vy * 0.07, 0, 0.7);
      c.onGround = c.onF = c.onR = false;
      c.sliding = false; c.slip = 0; c.braking = false; c.reversing = false; c.wade = 0; c.soft = false;
      this.game.emit('splash', { x: c.x, z: c.z, big: true });
      // A wall of spray thrown the way the car was going, and a ring around it.
      const sp1 = Math.hypot(c.vx, c.vz), n = 22;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, r = 0.6 + this.rand() * c.hw, out = 1.5 + this.rand() * 2.5 + sp1 * 0.12;
        this.puff(c.x + Math.sin(a) * r + sh * c.hl * 0.6, wl + 0.2, c.z + Math.cos(a) * r + ch * c.hl * 0.6,
          Math.sin(a) * out + c.vx * 0.35, 3 + this.rand() * 4 + sp1 * 0.1, Math.cos(a) * out + c.vz * 0.35, 0.9 + this.rand() * 0.6, 1.3 + this.rand() * 1.2, 0.85);
      }
    }
  }

  /**
   * The vertical speed an axle takes from the ground it has just met.
   * On a slope that is the rate the ground is rising, which is what launches a
   * car off a ramp. A curb rises just as fast for one step, so a steep rise is
   * checked a stride ahead: a ramp keeps climbing, a curb is already over, and
   * the curb gets a small kick instead of a launch.
   */
  private follow(g: number, gPrev: number, vyPrev: number, moved: number, dt: number, x: number, z: number, ux: number, uz: number): number {
    const rise = g - gPrev;
    if (rise > 0.12 * moved + 0.004) {
      if (groundAt(x + ux * 0.4, z + uz * 0.4) - g > 0.035) return Math.min(rise / dt, 0.6 * moved / dt + 0.5);
      return Math.max(vyPrev > 0 ? vyPrev : 0, Math.min(rise * 5, 0.9));
    }
    return Math.max(rise / dt, -40);
  }

  /** Stop against ground too steep to climb. n points away from it. Returns true if the car was moving into it. */
  private wall(c: Car, px: number, pz: number, nx: number, nz: number): boolean {
    const vn = c.vx * nx + c.vz * nz;
    if (vn >= 0) return false;
    c.vx -= (1 + WALL_REST) * vn * nx;
    c.vz -= (1 + WALL_REST) * vn * nz;
    c.yawRate *= 0.6;
    if (-vn > HARD_HIT) this.impact(c, -vn, null, px, pz, (-vn - HARD_HIT) * DAMAGE);
    return true;
  }

  private impact(c: Car, speed: number, other: Car | null, x: number, z: number, damage: number): void {
    // The window keeps one crash from counting once per substep. A clearly harder hit inside it is a new crash (the
    // scrape on the curb and then the wall): that one counts, for whatever damage it does beyond what the first did.
    if (c.hitT > 0) {
      if (speed < c.hitPeak + HARD_HIT) return;
      damage = Math.max(0, damage - c.hitDmg);
    } else c.hitDmg = 0;
    c.hitT = 0.2; c.hitPeak = speed; c.hitDmg += damage;
    c.health = Math.max(0, c.health - damage);
    this.dentAt(c, x, z, speed);
    this.game.emit('impact', { vehicle: c, speed, other, x, z });
  }

  /**
   * Where a hit lands on the car (world x, z): the zone there takes the dent, and whatever broke is thrown about.
   * A puppet (another player's car, drawn here) is dented by its own browser and arrives in its state frames.
   */
  private dentAt(c: Car, x: number, z: number, speed: number): void {
    if (c.wreck || c.puppet || c.shared) return;
    const dx = x - c.x, dz = z - c.z, s = Math.sin(c.h), co = Math.cos(c.h);
    const d = c.dmg ?? (c.dmg = new CarDamage());
    const r = dent(d, dx * co - dz * s, dx * s + dz * co, c.hl, c.hw, speed, this.rnd, partCaps(c.spec.kind));
    this.debris(c, r.glass, r.lamps, r.dropped);
  }

  /** Glass bits for each broken pane and lamp (local points, pairs), and a bumper into the road for each that came off. */
  private debris(c: Car, glass: number[], lamps: number[], dropped: number): void {
    const fx = this.game.fx?.emitters, s = Math.sin(c.h), co = Math.cos(c.h);
    if (fx) {
      for (let k = 0; k < glass.length + lamps.length; k += 2) {
        const g = k < glass.length, a = g ? glass : lamps, j = g ? k : k - glass.length;
        const lx = a[j] * c.hw, lz = a[j + 1] * c.hl;
        fx.debris(c.x + lx * co + lz * s, c.y + (g ? c.spec.height * 0.75 : 0.65), c.z - lx * s + lz * co, c.vx * 0.5, c.vz * 0.5,
          g ? 26 : 8, g ? 0xcfe3ea : 0xf2f0ea, g ? 3.5 : 2.5);
      }
    }
    if (dropped & 1) this.loose.drop(c.x, c.y, c.z, c.h, true, c.hl, c.spec.width, c.vx, c.vz, c.color, () => this.rand());
    if (dropped & 2) this.loose.drop(c.x, c.y, c.z, c.h, false, c.hl, c.spec.width, c.vx, c.vz, c.color, () => this.rand());
    // Item 44: doors and the bonnet swing on their hinges and fall; a wheel bounds off.
    if (dropped & DROP_DOOR_L) this.loose.door(c, true, c.hl, c.hw, c.spec.height, c.color, this.rnd);
    if (dropped & DROP_DOOR_R) this.loose.door(c, false, c.hl, c.hw, c.spec.height, c.color, this.rnd);
    if (dropped & DROP_HOOD) this.loose.hood(c, c.hl, c.hw, c.spec.height, c.color, this.rnd);
    if (dropped >= DROP_WHEEL) {
      const ws = c.batch.model.wheels;
      for (let i = 0; i < ws.length; i++) {
        const bit = (i < 2 ? 0 : 2) + (ws[i].x > 0 ? 0 : 1);
        if (dropped & (DROP_WHEEL << bit)) {
          this.loose.wheel(c, ws[i].x, ws[i].z, c.spec.wheelR, c.spec.wheelW, this.rnd);
          this.sparkAt(c, ws[i].x, ws[i].z, 14);
        }
      }
    }
  }

  /** Sparks off a car's corner at local (lx, lz): a wheel torn off, or a hub dragging. */
  private sparkAt(c: Car, lx: number, lz: number, n: number): void {
    const fx = this.game.fx?.emitters;
    if (!fx) return;
    const s = Math.sin(c.h), co = Math.cos(c.h);
    fx.sparks(c.x + lx * co + lz * s, c.y + 0.12, c.z - lx * s + lz * co, c.vx * 0.04, 0.3, c.vz * 0.04, n, 3 + Math.hypot(c.vx, c.vz) * 0.12);
  }

  /** What another browser says this car's damage is (src/net): any bumper that has newly come off falls here too. */
  showDamage(v: Vehicle, dropped: number): void {
    const c = v as Car;
    if (dropped) this.debris(c, [], [], dropped);
  }

  /** Metal dragged on something at (x, z), `vt` m/s along it: bare metal on that flank, and sparks. Called each step in contact. */
  private rub(c: Car, x: number, z: number, vt: number): void {
    if (c.wreck || c.puppet || c.shared) return;
    const dx = x - c.x, dz = z - c.z, lx = dx * Math.cos(c.h) - dz * Math.sin(c.h);
    const d = c.dmg ?? (c.dmg = new CarDamage());
    scrape(d, lx > 0, 0.0025 * Math.min(vt, 25) / 10);
    const fx = this.game.fx?.emitters;
    if (fx && this.rand() < 0.35) fx.sparks(x, c.y + 0.35 + this.rand() * 0.3, z, -c.vx * 0.06, 0.35, -c.vz * 0.06, 3, 3 + vt * 0.2);
  }

  /** The repair shop: straight panels, new glass, lamps and tyres. */
  repair(v: Vehicle): void {
    (v as Car).dmg = null;
  }

  /**
   * Deep water: the engine is dead, the car bobs, fills and goes down. The
   * first half second is the plough: it digs its nose in and sheds most of its
   * speed in spray, and only then is it `sunk`, which is the player code's cue
   * to put the driver in the water. Flipping at the waterline threw the driver
   * out of a car still doing sixty.
   */
  private sink(c: Car, dt: number): void {
    c.sinkT += dt;
    if (c.ditch) {
      if (c.sinkT > DITCH) { c.ditch = false; c.sunk = true; }
      c.puffT -= dt;
      if (c.puffT <= 0) {
        c.puffT = 0.03;
        const s = Math.sin(c.h), co = Math.cos(c.h), side = (this.rand() - 0.5) * 2 * c.hw;
        this.puff(c.x + s * c.hl + co * side, c.wl + 0.15, c.z + co * c.hl - s * side, c.vx * 0.5 + co * side * 2, 2.5 + this.rand() * 3, c.vz * 0.5 - s * side * 2, 0.7, 1.1 + this.rand(), 0.8);
      }
    }
    const k = Math.exp(-(c.sunk ? 1.8 : 3.4) * dt);
    c.vx *= k; c.vz *= k; c.yawRate *= k;
    c.x += c.vx * dt; c.z += c.vz * dt; c.h += c.yawRate * dt;
    const f = smooth(c.sinkT / 5), sp = c.spec;
    const floor = groundAt(c.x, c.z);
    const bob = Math.sin(c.sinkT * 3.2) * 0.04 * (1 - f);
    const early = Math.exp(-2.5 * c.sinkT);
    const level = Math.max(floor, c.wl - 0.3 - f * (sp.height + 0.15) + bob - c.dive * early);
    // Engine first: the nose goes down ahead of the tail, and digs in hardest as it lands.
    const tip = (Math.sin(f * Math.PI) * 0.28 + early * 0.3) * sp.wheelbase / 2;
    c.yF = damp(c.yF, Math.max(floor, level - tip), 4, dt);
    c.yR = damp(c.yR, level + tip * 0.4, 4, dt);
    c.vyF = c.vyR = 0;
    c.y = (c.yF + c.yR) / 2; c.vy = 0;
    c.pitch = Math.atan2(c.yF - c.yR, sp.wheelbase);
    c.groundRoll = damp(c.groundRoll, Math.sin(c.sinkT * 2.1) * 0.05 * (1 - f), 3, dt);
    c.roll = c.groundRoll;
    c.lift = 0; c.airTime = 0; c.slip = 0; c.along = 0;
    // The player's car stays until the player code has dealt with whoever is inside.
    if (c.sinkT > 5 && c.driver !== 'player') c.dead = true;
  }

  /** Once a frame: the body's sway on its springs, wheel spin, and whether the car may go back to sleep. */
  private settle(c: Car, dt: number): void {
    const sp = c.spec;
    const vf = c.speed;
    // In the air the wheels hang: the body rides a little high on them.
    const acc = ((c.onGround || c.sunk || c.ditch ? 0 : -0.06) - c.susp) * 150 - c.suspV * 15;
    c.suspV += acc * dt;
    // Sand is not flat, whatever the height map says: work the springs a few centimeters.
    if (c.soft) c.suspV += Math.sin(c.x * 0.63 + c.z * 0.71) * 5 * clamp01(Math.abs(vf) / 6) * dt;
    c.susp += c.suspV * dt;
    if (c.susp > 0.15) { c.susp = 0.15; c.suspV = 0; } else if (c.susp < -0.08) { c.susp = -0.08; c.suspV = 0; }
    const lat = c.onGround ? c.yawRate * vf : 0;
    // A cycle leans INTO the bend (a car's body rolls out of it), and what it sends the network is the lean: c.roll carries it.
    if (isCycleKind(sp.kind)) {
      c.rollV = damp(c.rollV, c.onGround ? clamp(-lat * 0.045, -0.5, 0.5) : 0, 8, dt);
      c.roll = c.groundRoll + c.rollV;
    } else c.rollV = damp(c.rollV, clamp(lat * 0.0075, -0.08, 0.08), 7, dt);
    c.pitchV = damp(c.pitchV, clamp(c.along * 0.0055, -0.07, 0.05), 7, dt);
    const turn = vf * dt / sp.wheelR;
    c.spinF = (c.spinF + turn) % (Math.PI * 2);
    // The handbrake locks the rear wheels.
    if (!(c.driver !== null && c.ctl.handbrake && c.onGround)) c.spinR = (c.spinR + turn) % (Math.PI * 2);
    c.stale = true;

    const still = c.driver === null && !c.sunk && !c.ditch && c.onF && c.onR && c.vx * c.vx + c.vz * c.vz < 0.01
      && Math.abs(c.yawRate) < 0.02 && Math.abs(c.susp) < 0.004 && Math.abs(c.suspV) < 0.03;
    c.rest = still ? c.rest + dt : 0;
    if (c.rest > 0.5) this.sleep(c);
  }

  // ── Rubber, smoke and spray ────────────────────────────────────────────────

  /** Layout uses `rng`; effects must not disturb it, or the city's paint would depend on how you drove. */
  private rand(): number {
    this.fxSeed = (Math.imul(this.fxSeed, 1664525) + 1013904223) >>> 0;
    return this.fxSeed / 4294967296;
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, alpha: number): void {
    const p = this.puffs, i = this.puffAt * 10;
    this.puffAt = (this.puffAt + 1) % PUFFS;
    p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = vx; p[i + 4] = vy; p[i + 5] = vz;
    p[i + 6] = 0; p[i + 7] = life; p[i + 8] = size; p[i + 9] = alpha;
    this.puffsLive = Math.max(this.puffsLive, life);
  }

  private mark(x0: number, z0: number, x1: number, z1: number, y: number, w: number, a: number): void {
    const m = this.marks, i = this.markAt;
    this.markAt = (i + 1) % MARKS;
    m.pos[i * 3] = (x0 + x1) / 2; m.pos[i * 3 + 1] = y; m.pos[i * 3 + 2] = (z0 + z1) / 2;
    m.col[i * 4] = x1 - x0; m.col[i * 4 + 1] = z1 - z0; m.col[i * 4 + 2] = w; m.col[i * 4 + 3] = a;
    this.markBorn[i] = this.time; this.markA[i] = a;
    this.marksLive = MARK_LIFE;
  }

  /** Once a frame per awake car: what it throws up from water. (Marks, smoke and dust: see OLD_MARKS.) */
  private trail(c: Car, dt: number): void {
    const dx = c.x - this.camX, dz = c.z - this.camZ;
    if (c.sunk || c.ditch || dx * dx + dz * dz > 22500) { c.mkOn = false; return; }
    const ws = c.batch.model.wheels;
    const s = Math.sin(c.h), co = Math.cos(c.h);
    const v2 = c.vx * c.vx + c.vz * c.vz;
    const skid = c.onGround && !c.soft && c.wade === 0 && c.slip > 0.4 && v2 > 9 && ws.length >= 4;
    // Rear wheels: the handbrake locks them and the power spins them. +X on the model is the car's left, which is (cos h, -sin h).
    const wl = ws[Math.min(2, ws.length - 1)], wr = ws[Math.min(3, ws.length - 1)];
    const lx = c.x + s * wl.z + co * wl.x, lz = c.z + co * wl.z - s * wl.x;
    const rx = c.x + s * wr.z + co * wr.x, rz = c.z + co * wr.z - s * wr.x;
    const y = c.y + c.lift;
    if (skid) {
      const ex = lx - c.mlx, ez = lz - c.mlz, d2 = ex * ex + ez * ez;
      if (!c.mkOn || d2 > 0.3) {
        // Skid marks, tyre smoke and dust are drawn by src/fx/ now (skids.ts, particles.ts).
        // Only the water stays here: wading spray and a sinking car's bubbles.
        if (OLD_MARKS && c.mkOn && d2 < 9) {
          const a = 0.62 * clamp01((c.slip - 0.3) * 2.5), w = c.spec.wheelW * 1.25;
          this.mark(c.mlx, c.mlz, lx, lz, y + 0.025, w, a);
          this.mark(c.mrx, c.mrz, rx, rz, y + 0.025, w, a);
        }
        c.mlx = lx; c.mlz = lz; c.mrx = rx; c.mrz = rz; c.mkOn = true;
      }
    } else c.mkOn = false;

    c.puffT -= dt;
    if (c.puffT > 0) return;
    const left = this.rand() < 0.5, wx = left ? lx : rx, wz = left ? lz : rz;
    if (OLD_MARKS && skid) {
      c.puffT = 0.045;
      this.puff(wx, y + 0.25, wz, c.vx * 0.25 + (this.rand() - 0.5), 0.7 + this.rand() * 0.6, c.vz * 0.25 + (this.rand() - 0.5), 0.9 + this.rand() * 0.5, 0.9 + this.rand() * 0.6, 0.62 * c.slip);
    } else if (c.wade > 0.04 && v2 > 4) {
      // Thrown up from the leading end, harder the faster it wades.
      c.puffT = 0.035;
      const sp1 = Math.sqrt(v2), lead = c.speed >= 0 ? 1 : -1, side = (this.rand() - 0.5) * 2 * c.hw;
      this.puff(c.x + s * c.hl * lead + co * side, c.wl + 0.1, c.z + co * c.hl * lead - s * side, c.vx * 0.6 + co * side * 1.5, 1.2 + sp1 * 0.22, c.vz * 0.6 - s * side * 1.5,
        0.55, 0.6 + Math.min(sp1, 14) * 0.06, 0.75 * clamp01(sp1 / 6));
    } else if (OLD_MARKS && c.soft && v2 > 20) {
      c.puffT = 0.08;
      this.puff(wx, y + 0.2, wz, c.vx * 0.2 + (this.rand() - 0.5), 0.5 + this.rand() * 0.5, c.vz * 0.2 + (this.rand() - 0.5), 1.1, 0.9 + this.rand() * 0.6, 0.3 * clamp01(v2 / 150 + 0.3));
    } else c.puffT = 0;
  }

  /** Age the marks and the puffs. Both loops stop when there is nothing left to fade. */
  private fx(dt: number): void {
    if (this.marksLive > 0) {
      this.marksLive -= dt;
      const m = this.marks, t = this.time;
      for (let i = 0; i < MARKS; i++) {
        const a = this.markA[i];
        if (a === 0) continue;
        // Full strength for most of their life, then gone over the last few seconds.
        const k = clamp01((MARK_LIFE - (t - this.markBorn[i])) / 5);
        m.col[i * 4 + 3] = a * k;
        if (k === 0) this.markA[i] = 0;
      }
      m.flush();
      if (this.marksLive <= 0) m.mesh.visible = false;
    }
    const sm = this.smoke;
    if (this.puffsLive > 0) {
      this.puffsLive -= dt;
      const p = this.puffs, k = Math.exp(-2.2 * dt);
      sm.n = 0;
      for (let i = 0; i < PUFFS * 10; i += 10) {
        const life = p[i + 7];
        if (life === 0) continue;
        const age = (p[i + 6] += dt);
        if (age >= life) { p[i + 7] = 0; continue; }
        p[i + 3] *= k; p[i + 5] *= k;
        // Spray falls back; smoke, being lighter, has stopped rising by then anyway.
        p[i + 4] -= (p[i + 4] > 1.2 ? 9 : 0.4) * dt;
        p[i] += p[i + 3] * dt; p[i + 1] += p[i + 4] * dt; p[i + 2] += p[i + 5] * dt;
        const u = age / life;
        sm.add(p[i], p[i + 1], p[i + 2], p[i + 9] * (1 - u) * Math.min(1, u * 10), 0, 0, p[i + 8] * (1 + 1.6 * u));
      }
      sm.flush();
    } else if (sm.mesh.visible) { sm.n = 0; sm.flush(); }
  }

  // ── Collisions ─────────────────────────────────────────────────────────────

  /**
   * Bounce the current car off something that does not move. (px, pz) is the
   * point of contact and n points from the obstacle toward the car. An
   * off-center hit turns the car, which is what makes a glancing blow slide
   * along a wall instead of stopping dead.
   */
  private bounce(c: Car, px: number, pz: number, nx: number, nz: number): void {
    const rx = px - c.x, rz = pz - c.z;
    const vn = (c.vx + c.yawRate * rz) * nx + (c.vz - c.yawRate * rx) * nz;
    if (vn >= 0) return;
    const rn = rz * nx - rx * nz;
    const j = -(1 + WALL_REST) * vn / (c.invM + rn * rn * c.invI);
    c.vx += j * nx * c.invM; c.vz += j * nz * c.invM;
    c.yawRate += rn * j * c.invI;
    // Scraping costs a little speed along the wall, never more than the hit was hard.
    const tx = -nz, tz = nx, vt = c.vx * tx + c.vz * tz;
    const rub = Math.min(Math.abs(vt), 0.22 * j * c.invM);
    c.vx -= (vt > 0 ? rub : -rub) * tx; c.vz -= (vt > 0 ? rub : -rub) * tz;
    if (-vn > 2) c.loose = Math.max(c.loose, 0.35);
    // Dragged along it: the paint wears through on that flank and the metal sparks.
    if (Math.abs(vt) > 4 && !c.puppet && !c.shared && !c.wreck) this.rub(c, px, pz, Math.abs(vt));
    if (-vn > HARD_HIT) this.impact(c, -vn, null, px, pz, (-vn - HARD_HIT) * DAMAGE);
  }

  private onBox = (b: Box): void => {
    const c = this.cur, sh = this.curS, ch = this.curC;
    if (c.y > b.y1 - 0.3 || c.y + c.spec.height < b.y0) return;
    const ex = (b.x1 - b.x0) / 2, ez = (b.z1 - b.z0) / 2;
    const dx = c.x - (b.x0 + ex), dz = c.z - (b.z0 + ez);
    const ash = Math.abs(sh), ach = Math.abs(ch);
    // Separating axes: the wall's two and the car's two. The shallowest overlap is the way out.
    const oX = ex + c.hl * ash + c.hw * ach - Math.abs(dx);
    if (oX <= 0) return;
    const oZ = ez + c.hl * ach + c.hw * ash - Math.abs(dz);
    if (oZ <= 0) return;
    const df = dx * sh + dz * ch, dr = -dx * ch + dz * sh;
    const oF = c.hl + ex * ash + ez * ach - Math.abs(df);
    if (oF <= 0) return;
    const oR = c.hw + ex * ach + ez * ash - Math.abs(dr);
    if (oR <= 0) return;
    let nx: number, nz: number, o: number, px: number, pz: number;
    if (Math.min(oX, oZ) <= Math.min(oF, oR) + 0.01) {
      // A face of the wall: the contact is the car's corner (or edge) buried deepest in it.
      if (oX < oZ) { nx = dx < 0 ? -1 : 1; nz = 0; o = oX; } else { nx = 0; nz = dz < 0 ? -1 : 1; o = oZ; }
      const fn = sh * nx + ch * nz, rn = -ch * nx + sh * nz;
      const sf = Math.abs(fn) < 0.04 ? 0 : fn > 0 ? -1 : 1, sr = Math.abs(rn) < 0.04 ? 0 : rn > 0 ? -1 : 1;
      px = c.x + sh * c.hl * sf - ch * c.hw * sr;
      pz = c.z + ch * c.hl * sf + sh * c.hw * sr;
    } else {
      // A corner of the wall has come in through the car's side or end.
      if (oF < oR) { const s = df < 0 ? -1 : 1; nx = sh * s; nz = ch * s; o = oF; } else { const s = dr < 0 ? -1 : 1; nx = -ch * s; nz = sh * s; o = oR; }
      px = b.x0 + ex + (Math.abs(nx) < 0.04 ? 0 : nx > 0 ? ex : -ex);
      pz = b.z0 + ez + (Math.abs(nz) < 0.04 ? 0 : nz > 0 ? ez : -ez);
    }
    c.x += nx * o; c.z += nz * o;
    this.bounce(c, px + nx * o, pz + nz * o, nx, nz);
  };

  private onProp = (p: Prop): void => {
    const c = this.cur, sh = this.curS, ch = this.curC;
    if (c.y > p.h) return;
    const dx = p.x - c.x, dz = p.z - c.z;
    const lf = dx * sh + dz * ch, lr = -dx * ch + dz * sh;
    const ef = lf - clamp(lf, -c.hl, c.hl), er = lr - clamp(lr, -c.hw, c.hw);
    const d2 = ef * ef + er * er;
    if (d2 >= p.r * p.r) return;
    const v2 = c.vx * c.vx + c.vz * c.vz;
    if (p.breakable && v2 > 4) {
      this.game.col.breakProp(p, c.vx, c.vz);
      // Enough to feel the bump, not enough to punish it.
      c.vx *= 0.94; c.vz *= 0.94;
      return;
    }
    if (p.hard) {
      // A lamp post stops a hatchback at parking speed and loses to a bus at a crawl:
      // the bar is momentum, so it drops as the mass rises.
      const v = Math.sqrt(v2);
      if (v > clamp(13500 * c.invM, 3.5, 9.5)) {
        this.game.col.breakProp(p, c.vx, c.vz);
        c.vx *= 0.7; c.vz *= 0.7;
        this.impact(c, v, null, p.x, p.z, (v - HARD_HIT) * DAMAGE * 0.5);
        return;
      }
    }
    // Solid: a wall one post wide. The normal runs from the post to the nearest point of the body.
    let nf: number, nr: number, pen: number;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); nf = -ef / d; nr = -er / d; pen = p.r - d; }
    else if (c.hl - Math.abs(lf) < c.hw - Math.abs(lr)) { nf = lf < 0 ? 1 : -1; nr = 0; pen = c.hl - Math.abs(lf) + p.r; }
    else { nf = 0; nr = lr < 0 ? 1 : -1; pen = c.hw - Math.abs(lr) + p.r; }
    const nx = nf * sh - nr * ch, nz = nf * ch + nr * sh;
    c.x += nx * pen; c.z += nz * pen;
    // Square on the nose there is no torque to turn the car, and it sat pinned on a pole
    // with the throttle down. A thin post lets the bumper slip off to one side instead.
    if (p.r < 0.6 && Math.abs(nf) > 0.85) {
      const slip = lr > 0 ? -0.05 : 0.05;
      c.vx -= ch * slip; c.vz += sh * slip;
    }
    this.bounce(c, p.x, p.z, nx, nz);
  };

  /** Car against car: find the shallowest way apart, part them by weight, and trade momentum at the point of contact. */
  private collide(a: Car, b: Car): void {
    const dx = b.x - a.x, dz = b.z - a.z, reach = a.rad + b.rad, pup = b.puppet;
    if (!pup && dx * dx + dz * dz > reach * reach) return;
    if (a.y > b.y + b.spec.height || b.y > a.y + a.spec.height) return;
    const sa = Math.sin(a.h), ca = Math.cos(a.h), sb = Math.sin(b.h), cb = Math.cos(b.h);
    const c = Math.abs(sa * sb + ca * cb), s = Math.abs(ca * sb - sa * cb);
    const dfa = dx * sa + dz * ca, dra = -dx * ca + dz * sa, dfb = dx * sb + dz * cb, drb = -dx * cb + dz * sb;
    const o0 = a.hl + b.hl * c + b.hw * s - Math.abs(dfa);
    if (o0 <= 0 && !pup) return;
    const o1 = a.hw + b.hl * s + b.hw * c - Math.abs(dra);
    if (o1 <= 0 && !pup) return;
    const o2 = b.hl + a.hl * c + a.hw * s - Math.abs(dfb);
    if (o2 <= 0 && !pup) return;
    const o3 = b.hw + a.hl * s + a.hw * c - Math.abs(drb);
    if (o3 <= 0 && !pup) return;
    // The shallowest of the four is the way out. n points from a to b.
    let ax = 0, o = o0;
    if (o1 < o) { o = o1; ax = 1; }
    if (o2 < o) { o = o2; ax = 2; }
    if (o3 < o) { o = o3; ax = 3; }
    let k = (ax === 0 ? dfa : ax === 1 ? dra : ax === 2 ? dfb : drb) < 0 ? -1 : 1;
    if (pup) {
      // Another player's car is not carried along its path a step at a time: it is put down afresh each frame where
      // the network says it is, which may be metres from where it was and deep inside this one (frames are uneven,
      // and in a head on each browser sees the other a moment in the past, so both have driven too far by the time
      // either knows). The shallowest way out of a deep overlap is as likely sideways or out of the far end as back
      // the way this car came: two players meeting head on slid past or went through each other.
      // So while the two are apart, the axis that parts them and the side this car is on are remembered, and an
      // overlap is undone along THAT axis, back to THAT side, however deep. A shallow overlap on another axis is an
      // honest new contact (a scrape, a turn against the other's flank) and takes over.
      const known = a.sepB === b && this.time - a.sepT < SEP_KEEP_S;
      if (o <= 0) { a.sepB = b; a.sepAx = ax; a.sepK = k; a.sepT = this.time; return; }
      if (known && ax !== a.sepAx && o > SEP_SHALLOW) {
        ax = a.sepAx; k = a.sepK;
        // (Signed this time: past the other's middle the way back is longer, not shorter.)
        o = ax === 0 ? o0 + Math.abs(dfa) - k * dfa : ax === 1 ? o1 + Math.abs(dra) - k * dra : ax === 2 ? o2 + Math.abs(dfb) - k * dfb : o3 + Math.abs(drb) - k * drb;
      } else if (known && ax === a.sepAx && k !== a.sepK) {
        k = a.sepK;
        o += 2 * Math.abs(ax === 0 ? dfa : ax === 1 ? dra : ax === 2 ? dfb : drb);
      }
      a.sepB = b; a.sepAx = ax; a.sepK = k; a.sepT = this.time;
    }
    let nx: number, nz: number;
    if (ax === 0) { nx = sa * k; nz = ca * k; }
    else if (ax === 1) { nx = -ca * k; nz = sa * k; }
    else if (ax === 2) { nx = sb * k; nz = cb * k; }
    else { nx = -cb * k; nz = sb * k; }

    // Contact: the average of whichever corners are inside the other car.
    let px = 0, pz = 0, cnt = 0;
    for (let i = 0; i < 4; i++) {
      const f = i < 2 ? 1 : -1, r = i % 2 ? 1 : -1;
      let qx = a.x + sa * a.hl * f - ca * a.hw * r, qz = a.z + ca * a.hl * f + sa * a.hw * r;
      let ex = qx - b.x, ez = qz - b.z;
      if (Math.abs(ex * sb + ez * cb) <= b.hl + 0.02 && Math.abs(-ex * cb + ez * sb) <= b.hw + 0.02) { px += qx; pz += qz; cnt++; }
      qx = b.x + sb * b.hl * f - cb * b.hw * r; qz = b.z + cb * b.hl * f + sb * b.hw * r;
      ex = qx - a.x; ez = qz - a.z;
      if (Math.abs(ex * sa + ez * ca) <= a.hl + 0.02 && Math.abs(-ex * ca + ez * sa) <= a.hw + 0.02) { px += qx; pz += qz; cnt++; }
    }
    if (cnt > 0) { px /= cnt; pz /= cnt; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }

    // A shared car (only ever `b`: it is never among the awake) is where the host says it is: it weighs the earth.
    // Another player's car is not moved from here either, but it keeps its weight in the sums: this browser gives
    // its own car the share of the knock a real crash would, and the other browser does the same for theirs.
    const fixed = pup || b.shared;
    const bInvM = b.shared ? 0 : b.invM, bInvI = b.shared ? 0 : b.invI;
    const im = a.invM + bInvM;
    const pa = fixed ? o : o * a.invM / im, pb = fixed ? 0 : o * bInvM / im;
    a.x -= nx * pa; a.z -= nz * pa;
    b.x += nx * pb; b.z += nz * pb;
    // Woken by the knock: it moves from the next substep, not the next frame (frozen till then, the striker hit it
    // again and again where it had been).
    if (b.asleep) { b.asleep = false; b.stale = true; if (!fixed && this.awake.indexOf(b) < 0) this.awake.push(b); }

    const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z;
    const vn = ((b.vx + b.yawRate * rbz) - (a.vx + a.yawRate * raz)) * nx + ((b.vz - b.yawRate * rbx) - (a.vz - a.yawRate * rax)) * nz;
    if (vn >= 0) return;
    // (Host: the guest in that car has just reported this very knock, and it has been dealt. Not twice.)
    if (pup && this.time - a.netT < NET_HIT_S) return;
    const rna = raz * nx - rax * nz, rnb = rbz * nx - rbx * nz;
    const j = -(1 + RESTITUTION) * vn / (im + rna * rna * a.invI + rnb * rnb * bInvI);
    a.vx -= j * nx * a.invM; a.vz -= j * nz * a.invM; a.yawRate -= rna * j * a.invI;
    if (!pup) { b.vx += j * nx * bInvM; b.vz += j * nz * bInvM; b.yawRate += rnb * j * bInvI; }
    // Paint rubbing on paint.
    const tx = -nz, tz = nx;
    const vt = (b.vx - a.vx) * tx + (b.vz - a.vz) * tz;
    const jt = clamp(-vt / im, -0.25 * j, 0.25 * j);
    a.vx -= jt * tx * a.invM; a.vz -= jt * tz * a.invM;
    // A side swipe: both flanks wear and spark.
    if (Math.abs(vt) > 4 && !pup) { this.rub(a, px, pz, Math.abs(vt)); if (!fixed) this.rub(b, px, pz, Math.abs(vt)); }
    if (!pup) { b.vx += jt * tx * bInvM; b.vz += jt * tz * bInvM; }
    const closing = -vn;
    if (pup) { a.pupV = (this.time - a.pupT < NET_HIT_S ? a.pupV : 0) + closing; a.pupT = this.time; }
    // A guest's own car against one of the host's: the host is told, and does the shoving and the denting there.
    else if (b.shared && a.driver === 'player' && this.onSharedHit) this.onSharedHit(b, nx * closing, nz * closing, px - b.x, pz - b.z);
    if (closing > 2) { a.loose = Math.max(a.loose, 0.4); if (!fixed) b.loose = Math.max(b.loose, 0.4); }
    if (closing > HARD_HIT) {
      // The lighter car takes the larger share of the damage.
      const dmg = (closing - HARD_HIT) * DAMAGE;
      // (What a knock does to a shared car or to another player's is their browser's business.)
      if (!fixed) { b.health = Math.max(0, b.health - dmg * b.invM / im); this.dentAt(b, px, pz, closing); }
      this.impact(a, closing, b, px, pz, dmg * a.invM / (a.invM + b.invM));
    }
  }

  /**
   * Multiplayer host: a guest's car has struck `v` (one of the town's traffic cars) on the guest's own screen, where
   * the car could not give way. Do here what the crash would have done had it happened here: shove it, dent it, and
   * let its driver react. (cvx, cvz): the closing speed, pointing from the striker into the car. (rx, rz): the point
   * of contact from the car's middle. by: the striker as drawn here (its weight), or null.
   */
  knock(v: Vehicle, by: Vehicle | null, cvx: number, cvz: number, rx: number, rz: number): void {
    const c = v as Car, o = by as Car | null;
    let closing = Math.hypot(cvx, cvz);
    if (!(closing > 0.01) || c.shared || c.puppet || c.sunk) return;
    const nx = cvx / closing, nz = cvz / closing;
    // What the striker's shown car has already knocked out of it here in the last moments is not given again.
    if (this.time - c.pupT < NET_HIT_S) closing -= c.pupV;
    c.netT = this.time;
    if (closing <= 0) return;
    const oInvM = o ? o.invM : c.invM;
    const rn = rz * nx - rx * nz;
    const j = (1 + RESTITUTION) * closing / (c.invM + oInvM + rn * rn * c.invI);
    c.vx += j * nx * c.invM; c.vz += j * nz * c.invM; c.yawRate += rn * j * c.invI;
    c.asleep = false; c.stale = true;
    if (closing > 2) c.loose = Math.max(c.loose, 0.4);
    if (closing > HARD_HIT) this.impact(c, closing, o, c.x + rx, c.z + rz, (closing - HARD_HIT) * DAMAGE * c.invM / (c.invM + oInvM));
  }

  // ── Drawing ────────────────────────────────────────────────────────────────

  private batch(kind: VehicleKind): KindBatch {
    let b = this.batches.get(kind);
    if (b) return b;
    const proc = vehicleModel(kind);
    // How far up its pane each glass vertex is, for the sheen's gradient: the top of a windshield shows sky, the bottom the dash.
    const gp = proc.glass.getAttribute('position');
    if (gp && !proc.glass.hasAttribute('aSky')) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < gp.count; i++) { const y = gp.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
      const sky = new Float32Array(gp.count);
      for (let i = 0; i < gp.count; i++) sky[i] = hi > lo ? (gp.getY(i) - lo) / (hi - lo) : 0.5;
      proc.glass.setAttribute('aSky', new THREE.BufferAttribute(sky, 1));
    }
    b = { kind, proc, model: proc, sets: [], pick: [0, 0, 0], sections: false, cap: Math.max(8, Math.ceil(SPECS[kind].common * 8)) };
    this.dress(b);
    this.batches.set(kind, b);
    this.batchList.push(b);
    return b;
  }

  /**
   * Metallic base under a hard lacquer. The base is left fairly rough (flake scatters) and the coat is what shines:
   * a touch of roughness on it spreads the sun into a highlight the size of a hand instead of a single pixel.
   */
  private coat(maps: CarMaps | null, flake: boolean): THREE.MeshPhysicalMaterial {
    const local = !!this.envRT;
    const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: local ? 0.35 : 0.55, roughness: local ? 0.5 : 0.4, clearcoat: 1, clearcoatRoughness: local ? 0.04 : 0.025, envMapIntensity: 1.7 });
    if (maps) { m.aoMap = maps.ao; m.aoMapIntensity = 0.6; }
    // Flake is worked out per pixel and shows only within a few meters, so only the showroom level pays for it.
    if (local) sheen(m, this.sky, flake ? 'coatf' : 'coat', 0, 0.06, 0.02, 0, 0.03, false, true, true, flake, true);
    else sheen(m, this.sky, flake ? 'coatf' : 'coat', 0, 0.3 * this.sheenK, 0.1 * this.sheenK, 0, 0.55, false, true, true, flake);
    return this.mirror(m, 1.6, true);
  }

  /**
   * One kind's cell of a shared sheet to the video card. The texels go up as a small texture of their own, which the
   * card gives its chain of smaller copies cheaply, and each level is then copied into its place in the sheet, on
   * the card: the sheet is never read and written at once, and its whole chain is never rebuilt. Fresh storage is
   * filled with `blank` first, so a cell that has not arrived reads as smooth and unshaded, not as zeros.
   *
   * Measured on the development machine as the send plus the frame after it, a plain frame being 0.7 ms: both sheets
   * re-sent whole, 12 to 18 ms; this, 10 to 12; an upload straight into the sheet with three.js's rebuild of the
   * whole chain, about the same; an upload into the sheet with each level halved in place, 8 to 10. Whichever way
   * the cell is written, most of what is left follows the sheet's size and not the cell's, so the cure for the rest
   * is a layer for each kind (a texture array), not a cleverer copy.
   */
  private sendCell(sheet: THREE.DataTexture, texels: Uint8Array<ArrayBuffer>, size: number, x: number, y: number, blank: number): void {
    const r = this.game.renderer, gl = r.getContext() as WebGL2RenderingContext;
    const made = (): WebGLTexture | undefined => (r.properties.get(sheet) as { __webglTexture?: WebGLTexture }).__webglTexture;
    const fresh = !made();
    // The storage, with the whole chain, is made while the sheet still says it wants a chain.
    r.initTexture(sheet);
    const tex = made();
    if (!tex || typeof gl.blitFramebuffer !== 'function') { sheet.source.dataReady = true; sheet.needsUpdate = true; return; }
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST), mask = gl.getParameter(gl.COLOR_WRITEMASK) as boolean[];
    const from = gl.createFramebuffer(), to = gl.createFramebuffer();
    if (scissor) gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    if (fresh) {
      const v = blank / 255, top = Math.floor(Math.log2(Math.max(sheet.image.width, sheet.image.height)));
      for (let l = 0; l <= top; l++) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, l);
        gl.clearBufferfv(gl.COLOR, 0, [v, v, v, v]);
      }
    }
    const cell = new THREE.DataTexture(texels, size, size, sheet.format as THREE.PixelFormat, sheet.type);
    cell.generateMipmaps = true; cell.minFilter = THREE.LinearMipmapLinearFilter;
    cell.needsUpdate = true;
    r.initTexture(cell);
    const src = (r.properties.get(cell) as { __webglTexture?: WebGLTexture }).__webglTexture ?? null;
    let ok = !!src;
    for (let l = 0; (size >> l) >= 1 && ok; l++) {
      const s = size >> l, cx = x >> l, cy = y >> l;
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src, l);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, l);
      if (l === 0) ok = gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE && gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      // Texel for texel between two textures: the copy stays inside the cell at every level.
      if (ok) gl.blitFramebuffer(0, 0, s, s, cx, cy, cx + s, cy + s, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    cell.dispose();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.colorMask(mask[0], mask[1], mask[2], mask[3]);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    gl.deleteFramebuffer(from); gl.deleteFramebuffer(to);
    // A card that will not draw into those levels is sent the whole sheet, as before.
    if (!ok) { sheet.source.dataReady = true; sheet.needsUpdate = true; }
  }

  /** Enrol a material for the local reflection cube: it reads the cube (at this strength) from the start. */
  private mirror<T extends THREE.MeshStandardMaterial>(m: T, intensity: number, screen = false): T {
    // The town's pre-made reflection (world/townRefl.ts): low and medium's for good, high's until the live cube's first picture.
    const town = (this.game.sky as Game['sky'] | undefined)?.town?.texture ?? null;
    if (!this.envRT) { if (town) m.envMap = town; return m; }
    if (!this.envMats.includes(m)) { boxed(m); if (screen && ssrWanted(this.game.quality.name)) screenMirror(m); }
    this.envMats.push(m);
    this.envBase.push(intensity);
    m.envMapIntensity = intensity * (1 - ENV_NIGHT * this.envNight);
    m.envMap = town ?? this.envRT.texture;
    return m;
  }

  private boxMin = new THREE.Vector3();
  private boxMax = new THREE.Vector3();
  /**
   * The street round the cube's capture point as a box (ENV_BOX): along each way of the two world axes, three rays a
   * little fanned out at shop-sign height, the middle distance of the three (a gap between buildings or a lamp post
   * does not move a wall). Open ground reads as walls 150 m off, which is near enough to infinity for a car.
   */
  private envBoxAt(p: THREE.Vector3): void {
    const col = this.game.col, gy = groundAt(p.x, p.z), d = [0, 0, 0];
    const wall = (ax: number, az: number, y: number): number => {
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.35, c = Math.cos(a), s = Math.sin(a);
        d[i] = col.raycast(p.x, y, p.z, ax * c - az * s, 0, az * c + ax * s, 150) * c;
      }
      d.sort((x, z) => x - z);
      return Math.max(3, d[1]);
    };
    // Walls are what still stands 4 m up (a kiosk, a rail or a parked truck is not a wall); the lid is the roofline,
    // the highest of a few heights at which the walls that were found still stand. Over it the cube shows sky.
    const W = [[-1, 0], [1, 0], [0, -1], [0, 1]], at = W.map(([x, z]) => wall(x, z, gy + 4));
    let top = 0, n = 0;
    for (let k = 0; k < 4; k++) {
      if (at[k] > 120) continue;
      let h = 4;
      for (const y of [7, 10, 14, 20, 30]) { if (wall(W[k][0], W[k][1], gy + y) < at[k] * 1.3 + 3) h = y; else break; }
      top += h; n++;
    }
    this.boxMin.set(p.x - at[0], gy, p.z - at[2]);
    this.boxMax.set(p.x + at[1], gy + (n ? top / n : 12), p.z + at[3]);
  }

  /**
   * Keep the reflection cube current. The first capture is all six faces at once (nothing is on screen worth a
   * smooth frame yet); after that one face a frame, and the blurred copy the materials read is rebuilt when the
   * sixth lands. Cars are left out of their own reflections.
   */
  private reflect(dt: number): void {
    const rt = this.envRT, cc = this.envCam, game = this.game;
    this.envMs = 0;
    if (!rt || !cc || !game.renderer || this.frame < 4) return;
    const focus = game.cam ? game.cam.focus : game.camera.position;
    if (this.envFace === 6) {
      this.envWait -= dt;
      const dx = focus.x - this.envAt.x, dz = focus.z - this.envAt.z;
      if (this.envWait > 0 && !(dx * dx + dz * dz > ENV_MOVE2 && this.envWait < ENV_EVERY - ENV_MIN)) return;
      this.envFace = 0;
    }
    const first = this.envFace < 0, r = game.renderer, t0 = performance.now();
    if (first || this.envFace === 0) {
      this.envWait = ENV_EVERY; this.envAt.copy(focus);
      cc.position.set(focus.x, focus.y + 1.3, focus.z);
      cc.updateMatrixWorld(true);
      this.envBoxAt(cc.position);
    }
    const prev = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, hidden = this.envHidden;
    hidden.length = 0;
    for (const b of this.batchList) for (const st of b.sets) { for (const m of st.body) this.envHide(m); this.envHide(st.wheels); }
    this.envHide(this.glow.mesh); this.envHide(this.pool.mesh); this.envHide(this.shadow.mesh);
    this.envHide(this.marks.mesh); this.envHide(this.smoke.mesh);
    // The sun's shadow map from the frame before is as good as new for this.
    r.shadowMap.autoUpdate = false;
    if (first) { cc.update(r, game.scene); this.envFace = 6; }
    else { r.setRenderTarget(rt, this.envFace); r.render(game.scene, cc.children[this.envFace] as THREE.Camera); this.envFace++; }
    r.shadowMap.autoUpdate = auto;
    r.setRenderTarget(prev);
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
    if (this.envFace === 6) {
      rt.texture.needsPMREMUpdate = true;
      // The parallax box goes with the picture it was measured for.
      ENV_BOX.uEnvPos.value.copy(cc.position); ENV_BOX.uEnvMin.value.copy(this.boxMin); ENV_BOX.uEnvMax.value.copy(this.boxMax);
      ENV_BOX.uEnvBox.value = new URLSearchParams(location.search).get('envbox') === '0' ? 0 : 1;
      if (first) for (const m of this.envMats) if (m.envMap !== rt.texture) { m.envMap = rt.texture; m.needsUpdate = true; }
    }
    this.envMs = performance.now() - t0;
    if (!first && this.envMs > this.envMax) this.envMax = this.envMs;
  }

  /**
   * The street behind the camera (V4, high preset with the screen reflections). A door seen face-on mirrors what is
   * behind the camera, which the screen never shows, so it kept the cube: one soft picture from one point, boxed, which
   * in an alley mouth or 30 m down the street is grey. A real door from the pavement shows the shop fronts behind you,
   * sharp, sliding as you walk. So, each frame a car is near and in view, the town (no cars: the car itself would stand
   * in the way) is drawn small (REV_W x 0.6 REV_W, 100 degrees high, aimed 15 degrees up) looking back from where the camera's mirror image
   * stands in that car's near side: the camera moved on past it by twice its distance, turned to face back. Seen from
   * there the shop fronts lie as the door's reflected rays meet them, so the lacquer and the glass walk their ray
   * through this picture and its depth (carRev, next to carSsr) as they walk the screen's. It is a true picture of the
   * world with its own camera, so any car in it (nearer, farther, at a slant) finds its reflection where it should be
   * and it slides correctly; the target car only decides where the eye is best put. Not past a wall: the eye stops
   * short of one. People stay in (you see yourself in the door). Rays that leave it fade back to the cube.
   */
  behind(cam: THREE.PerspectiveCamera): void {
    const rt = this.revRT, r = this.game.renderer;
    carSsr.uRevOn.value = 0;
    if (!rt || !r || this.envFace < 0) return;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements, px = e[12], py = e[13], pz = e[14], fx = -e[8], fy = -e[9], fz = -e[10];
    const fl = Math.hypot(fx, fz);
    if (fl < 0.3) return;
    const hx = fx / fl, hz = fz / fl, tv = Math.tan(cam.fov * Math.PI / 360) + 0.15, th = tv * cam.aspect + 0.15;
    let best = REV_REACH;
    for (const list of [this.cars, this.ghosts]) for (const c of list) {
      const dx = c.x - px, dy = c.y + 0.8 - py, dz = c.z - pz, d = dx * fx + dy * fy + dz * fz;
      if (d < 0.8 || d > best) continue;
      if (Math.abs(dx * e[0] + dy * e[1] + dz * e[2]) > d * th + 2.5 || Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) > d * tv + 1.5) continue;
      best = d;
    }
    if (best >= REV_REACH) { this.revAge = 99; return; }
    carSsr.uRevOn.value = 1;
    // Redrawn every REV_EVERY-th simulated frame; at once for a camera that moved while the game is frozen (a test's view)
    // or without a frame at all; never twice for one moment: a second draw of the same frame (photo mode,
    // tools/lead/flipcheck.mjs) shows the same picture.
    const f = this.game.frame, at = px + 7 * py + 13 * pz + 101 * fx + 103 * fy + 107 * fz;
    const fresh = f !== this.revFrame, moved = at !== this.revAt;
    this.revFrame = f; this.revAt = at;
    if (fresh ? ++this.revAge < REV_EVERY && !(this.game.frozen && at !== this.revDrawn) : !moved && this.revAge < 99) return;
    this.revDrawn = at;
    // The mirror plane: the near side of that car, across the camera's level heading. The eye goes twice as far, unless a wall is nearer.
    const D = Math.max(0.8, best * fl - 0.9), wall = this.game.col.raycast(px, py, pz, hx, 0, hz, 2 * D + 1);
    const K = Math.max(D, Math.min(2 * D, wall - 0.4)), rc = this.revCam;
    rc.position.set(px + hx * K, py, pz + hz * K);
    // Turned back, and tilted up from the mirrored pitch: the doors' rays run from about 30 degrees down (the sills, to the
    // pavement) to 60 up (the crowned shoulders, over the roofs).
    rc.lookAt(rc.position.x - fx, py + 0.5 * fy + 0.3 * fl, rc.position.z - fz);
    const fov = Math.min(105, Math.max(100, cam.fov * 1.4));
    if (rc.fov !== fov) { rc.fov = fov; rc.updateProjectionMatrix(); }
    rc.updateMatrixWorld();
    const hidden = this.envHidden;
    hidden.length = 0;
    for (const b of this.batchList) for (const st of b.sets) { for (const m of st.body) this.envHide(m); this.envHide(st.wheels); }
    this.envHide(this.glow.mesh); this.envHide(this.pool.mesh); this.envHide(this.shadow.mesh);
    this.envHide(this.marks.mesh); this.envHide(this.smoke.mesh);
    const prev = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, clear = r.autoClear, calls = r.info.render.calls;
    r.shadowMap.autoUpdate = false; r.autoClear = true;
    r.setRenderTarget(rt);
    r.render(this.game.scene, rc);
    r.setRenderTarget(prev);
    r.shadowMap.autoUpdate = auto; r.autoClear = clear;
    this.revCalls = r.info.render.calls - calls;
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
    // The sky dome sets the haze colour from the camera drawing it, and the scene's first draws use the last one set: put
    // back the real camera's, or the town would take on the haze of the view behind it.
    const dome = this.revDome ??= this.game.scene.getObjectByName('sky') as THREE.Mesh | undefined ?? null;
    dome?.onBeforeRender(r, this.game.scene, cam, dome.geometry, dome.material as THREE.Material, null as unknown as THREE.Group);
    carSsr.uRevVP.value.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    carSsr.uRevNF.value.set(rc.near, rc.far);
    this.revAge = 0;
  }

  /**
   * A kind's file has arrived: from the next frame its cars are drawn from it. The first arrival for a kind (its far
   * level from cars_far.glb) goes straight in. Its own file taking the far level's place in the middle of play is a
   * visible change of shape if one of those cars is close and on screen, so that swap waits until none is, six
   * seconds at most. (A test that has frozen the clock is never made to wait.)
   */
  private adopt(a: VehicleAsset, waited = 0): void {
    if (waited < 15 && this.assets.has(a.kind) && this.game.state === 'play' && !this.game.frozen && this.watched(a.kind)) {
      setTimeout(() => this.adopt(a, waited + 1), 400);
      return;
    }
    const was = this.assets.get(a.kind);
    this.assets.set(a.kind, a);
    const b = this.batches.get(a.kind);
    if (b) {
      this.dress(b);
      for (const c of this.cars) if (c.batch === b) { c.stale = true; c.lod = 1; }
    }
    // The far file's levels this kind's own file has replaced: nothing draws them now (dress() rebuilt the sets), so
    // their buffers go, unless some other kind's levels share one.
    if (was && was !== a) {
      const keep = new Set<THREE.BufferGeometry>();
      for (const x of this.assets.values()) for (const l of x.lods) for (const g of [l.paint, l.detail, l.glass, l.wheel]) if (g) keep.add(g);
      for (const l of was.lods) for (const g of [l.paint, l.detail, l.glass, l.wheel]) if (g && !keep.has(g)) { g.dispose(); keep.add(g); }
    }
  }

  /** Whether a car of this kind is on screen within 40 m of the camera. */
  private watched(kind: VehicleKind): boolean {
    const cam = this.game.camera, v = new THREE.Vector3();
    for (const c of this.cars) {
      if (c.spec.kind !== kind) continue;
      v.set(c.x, c.y + 0.7, c.z);
      if (v.distanceToSquared(cam.position) > 1600) continue;
      v.project(cam);
      if (Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.25 && v.z < 1) return true;
    }
    return false;
  }

  /** (Re)build a kind's draw sets: from its file if that is here, else from the procedural model. */
  private dress(b: KindBatch): void {
    for (const s of b.sets) { b.cap = Math.max(b.cap, s.cap); this.dropSet(s); }
    const a = this.assets.get(b.kind), p = b.proc;
    const list: SetParts[] = [];
    if (a) {
      const low = this.game.quality.name === 'low', l0 = a.lods[0];
      // The file says where its lamps are; the wheel centers, seat and beacon it does not carry come from the spec.
      b.model = {
        paint: l0.paint, trim: l0.detail ?? p.trim, glass: l0.glass ?? p.glass, wheels: p.wheels,
        head: a.head.length ? a.head : p.head, tail: a.tail.length ? a.tail : p.tail,
        beacon: a.beacon ?? p.beacon, seat: a.seat ?? p.seat,
      };
      // Phones draw the far level only.
      const lods = low ? [a.lods[a.lods.length - 1]] : a.lods, n = lods.length;
      b.pick = n === 3 ? [0, 1, 2] : n === 2 ? [0, 0, 1] : [0, 0, 0];
      b.sections = a.sections;
      const maps = low ? null : a.maps;
      if (maps && !this.texMats) {
        this.texMats = [this.coat(maps, true), this.mirror(detailMaterial(maps), 1.25), this.coat(maps, false), this.mirror(detailMaterial(maps, false), 1.25)];
        burnable(this.texMats[1], 'detail'); burnable(this.texMats[3], 'detail');
        if (this.dmgOn) this.texMats.forEach((m, i) => damageShader(m, i & 1 ? 'detail' : 'paint'));
      }
      const tex = maps ? this.texMats : null;
      if (!low && a.wheelMaps && !this.wheelTexMat) this.wheelTexMat = this.mirror(detailMaterial(a.wheelMaps), 1.25);
      lods.forEach((l, i) => {
        const others: Part[] = [];
        // A level is drawn with the maps only if every part of it was unwrapped for them.
        const uv = !!tex && l.paint.hasAttribute('uv') && (!l.detail || l.detail.hasAttribute('uv'));
        const near = n === 3 && i === 0;
        const bodyMat = uv ? tex![near ? 0 : 2] : near ? this.bodyNear : this.bodyMat, detailMat = uv ? tex![near ? 1 : 3] : this.detailMat;
        const wheelMat = !low && this.wheelTexMat && l.wheel?.hasAttribute('uv') ? this.wheelTexMat : this.detailMat;
        // Bumpers and mirrors add nothing to the shadow the shell already throws, except close up, where the
        // mirror, the wing and the rack are what you are looking at.
        if (l.detail) others.push([l.detail, detailMat, n === 3 && i === 0]);
        // All but the far level have a cabin to show through the glass.
        if (l.glass) others.push([l.glass, n > 1 && i < n - 1 ? this.paneMat : this.glassTintMat, true]);
        list.push({
          paint: [l.paint, bodyMat, true], others,
          wheel: l.wheel ? [l.wheel, wheelMat, true] : [this.wheelGeo, this.wheelMat, true], lampGeo: l.detail,
        });
      });
    } else {
      b.model = p; b.pick = [0, 0, 0]; b.sections = false;
      list.push({
        paint: [p.paint, this.paintMat, true],
        others: [[p.trim, this.trimMat, true], [p.glass, p.glass.hasAttribute('color') ? this.glassTintMat : this.glassMat, true]],
        wheel: [this.wheelGeo, this.wheelMat, true], lampGeo: null,
      });
    }
    b.sets = list.map((parts) => {
      const s: DrawSet = {
        parts, body: [], wheels: null!, mats: null!, cols: null!, dirt: null!, dirtAttr: null, wmats: null!, wcols: null!, lamps: null, lamps2: null, lampAttr: null, lampAttr2: null,
        cap: b.cap, wcap: b.cap * p.wheels.length, n: 0, nw: 0, near: 0, nwNear: 0, dirty: 0, flips: [],
        dmg: null, dmh: null, dmgAttr: null, dmhAttr: null,
      };
      this.fillSet(s);
      return s;
    });
  }

  private fillSet(s: DrawSet): void {
    const scene = this.game.scene, shadows = this.game.quality.shadows, q = s.parts;
    const dyn = (a: Float32Array, n: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    s.mats = new Float32Array(s.cap * 16); s.cols = new Float32Array(s.cap * 3); s.wmats = new Float32Array(s.wcap * 16); s.wcols = new Float32Array(s.wcap * 3).fill(1);
    const bodyMats = dyn(s.mats, 16);
    const make = (part: Part, wheel: boolean): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(part[0], part[1], 0);
      m.instanceMatrix = wheel ? dyn(s.wmats, 16) : bodyMats;
      // Instances are spread over the whole island; culling is done by hand in sync().
      m.frustumCulled = false;
      m.castShadow = shadows && part[2]; m.receiveShadow = shadows;
      m.count = 0;
      m.onBeforeShadow = () => { m.count = wheel ? s.nwNear : s.near; };
      m.onAfterShadow = () => { m.count = wheel ? s.nw : s.n; };
      scene.add(m);
      return m;
    };
    s.body = [make(q.paint, false), ...q.others.map((o) => make(o, false))];
    const paint = s.body[0], cols = dyn(s.cols, 3);
    paint.instanceColor = cols;
    s.dirt = new Float32Array(s.cap); s.dirtAttr = dyn(s.dirt, 1);
    // The same per-car number goes to the glass and fittings: a burnt-out car's are drawn burnt (burnable()).
    const dirtGeos = [q.paint[0], ...q.others.map((o) => o[0])];
    for (const g of dirtGeos) g.setAttribute('aDirt', s.dirtAttr);
    s.wheels = make(q.wheel, true);
    const wcols = dyn(s.wcols, 3);
    s.wheels.instanceColor = wcols;
    // Every one of these is rewritten while cars move: each gets a second copy on the GPU (core/flip.ts).
    const body = s.body, wheels = s.wheels, wm = wheels.instanceMatrix;
    flip.add(bodyMats, (x) => { for (const m of body) m.instanceMatrix = x as THREE.InstancedBufferAttribute; });
    flip.add(cols, (x) => { paint.instanceColor = x as THREE.InstancedBufferAttribute; });
    flip.add(s.dirtAttr, (x) => { for (const g of dirtGeos) g.setAttribute('aDirt', x); });
    flip.add(wm, (x) => { wheels.instanceMatrix = x as THREE.InstancedBufferAttribute; });
    flip.add(wcols, (x) => { wheels.instanceColor = x as THREE.InstancedBufferAttribute; });
    s.flips = [bodyMats, cols, s.dirtAttr, wm, wcols];
    if (q.lampGeo) {
      s.lamps = new Float32Array(s.cap * 4); s.lamps2 = new Float32Array(s.cap * 3);
      s.lampAttr = dyn(s.lamps, 4); s.lampAttr2 = dyn(s.lamps2, 3);
      q.lampGeo.setAttribute('aLamp', s.lampAttr); q.lampGeo.setAttribute('aLamp2', s.lampAttr2);
      flip.geo(q.lampGeo, 'aLamp'); flip.geo(q.lampGeo, 'aLamp2');
      s.flips.push(s.lampAttr, s.lampAttr2);
    }
    // Damage (carDamage.ts): the Blender models above the phone preset only; the far level writes zeros.
    if (this.dmgOn && q.lampGeo) {
      s.dmg = new Float32Array(s.cap * 4); s.dmh = new Float32Array(s.cap * 4);
      const da = dyn(s.dmg, 4), dh = dyn(s.dmh, 4);
      s.dmgAttr = da; s.dmhAttr = dh;
      const geos = [q.paint[0], ...q.others.map((o) => o[0])];
      for (const g of geos) { g.setAttribute('aDmg', da); g.setAttribute('aDmh', dh); }
      flip.add(da, (x) => { for (const g of geos) g.setAttribute('aDmg', x); });
      flip.add(dh, (x) => { for (const g of geos) g.setAttribute('aDmh', x); });
      s.flips.push(da, dh);
    }
    // The first draw of each of these (a program with this vertex layout, instanced) is 100-300 ms where it happens: let
    // a stand-in make it now, out of sight, instead of the frame a car of this kind first comes close (Pardon's lot, Dec 5).
    for (const m of [...s.body, s.wheels]) stage(m);
  }

  private dropSet(s: DrawSet): void {
    for (const a of s.flips) flip.remove(a);
    s.flips = [];
    for (const m of [...s.body, s.wheels]) { this.game.scene.remove(m); m.dispose(); }
  }

  /** Growing replaces the meshes and their buffers, so carry over what this frame has already written. */
  private growSet(s: DrawSet): void {
    const { mats, cols, wmats, wcols, lamps, lamps2, dirt, dmg, dmh } = s;
    this.dropSet(s);
    s.cap *= 2; s.wcap *= 2;
    this.fillSet(s);
    if (dmg && s.dmg) s.dmg.set(dmg);
    if (dmh && s.dmh) s.dmh.set(dmh);
    s.mats.set(mats); s.cols.set(cols); s.wmats.set(wmats); s.wcols.set(wcols); s.dirt.set(dirt);
    if (lamps && s.lamps) s.lamps.set(lamps);
    if (lamps2 && s.lamps2) s.lamps2.set(lamps2);
  }

  /** Rebuild one car's cached matrices: the body on its springs, and each wheel on the ground under its corner. */
  private pose(c: Car): void {
    const sp = c.spec, ws = c.batch.model.wheels;
    // A wheel torn off: that corner of the body sits down on its brake disc.
    const wo = c.dmg !== null ? c.dmg.wheelOff : 0;
    _e.set(-(c.pitch + c.pitchV + (wo ? ((wo & 3) ? -0.05 : 0.05) : 0)), c.h, c.groundRoll + c.rollV + (wo ? ((wo & 5) ? -0.035 : 0.035) : 0));
    _q.setFromEuler(_e);
    _p.set(c.x, c.y + c.lift - c.susp, c.z);
    // The wheels follow the road, not the body, so the gap in the arches opens and closes.
    // (A cycle's wheels lean with it: they are the bottom of the frame.)
    _e.set(-c.pitch, c.h, c.groundRoll + (sp.track === 0 ? c.rollV : 0));
    _qg.setFromEuler(_e);
    _o.set(c.x, c.y + c.lift, c.z);
    if (carHooks.pose !== null && c.driver === 'player') carHooks.pose(c, _q, _p, _qg, _o);
    _m.compose(_p, _q, _one);
    _m.toArray(c.mat);
    _s.set(sp.wheelW, sp.wheelR, sp.wheelR);
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i], left = w.x > 0, front = i < 2;
      _p.copy(w).applyQuaternion(_qg);
      _p.add(_o);
      // Right-hand wheels are turned about so the same hub faces outward, which reverses their spin.
      _qw.setFromAxisAngle(Y_AXIS, (front && sp.track !== 0 ? -c.steerAng : 0) + (left ? 0 : Math.PI));
      _qs.setFromAxisAngle(X_AXIS, (front ? c.spinF : c.spinR) * (left ? 1 : -1));
      _q.copy(_qg).multiply(_qw).multiply(_qs);
      // A burst tyre sits on its rim: the wheel shrinks and drops toward the road.
      const flat = c.wreck || c.dmg !== null && (c.dmg.tyres & (1 << ((front ? 0 : 2) + (left ? 0 : 1)))) !== 0;
      const gone = wo !== 0 && wo === 1 << ((front ? 0 : 2) + (left ? 0 : 1));
      if (flat) { _s.y = _s.z = sp.wheelR * 0.86; _p.y -= sp.wheelR * 0.12; }
      if (gone) _s.set(0.0001, 0.0001, 0.0001);
      _m.compose(_p, _q, _s);
      if (flat || gone) _s.set(sp.wheelW, sp.wheelR, sp.wheelR);
      _m.toArray(c.wmat, i * 16);
    }
    c.stale = false;
  }

  /** Write the instance buffers for every car near enough to matter, and the lamps of the ones that are lit. */
  private sync(night: number): void {
    const game = this.game;
    let all = this.cars;
    if (this.ghosts.length) {
      all = this.drawn; all.length = 0;
      for (const c of this.cars) all.push(c);
      for (const c of this.ghosts) all.push(c);
    } else this.drawn.length = 0;
    const cam = game.view ? game.view.pos : game.camera.position;
    const far = game.quality.drawDist * 0.7, far2 = far * far;
    const glow = this.glow, pool = this.pool, shadow = this.shadow;
    // (Low has no bloom and no limit on brightness: it keeps the levels and the glow sizes it had.)
    const brakeLit = 3.6 - (this.game.post ? 1.8 * night : 0);
    for (const b of this.batchList) for (const s of b.sets) { s.n = 0; s.nw = 0; s.dirty = 0; }
    glow.n = 0; pool.n = 0; shadow.n = 0;

    // Two passes so the cars near enough to throw a shadow into view come first in every buffer: the shadow pass
    // then draws only that head of the list (see makeMeshes), and everything farther is culled against the view.
    // The frustum is a frame old (the camera moves after the cars do), so it is taken with a wider lens.
    const focus = game.cam ? game.cam.focus : cam;
    if (game.view) { game.camera.position.copy(game.view.pos); game.camera.lookAt(game.view.target); }
    game.camera.updateMatrixWorld();
    _cullCam.fov = Math.min(150, game.camera.fov + 30); _cullCam.aspect = game.camera.aspect;
    _cullCam.updateProjectionMatrix();
    _pv.multiplyMatrices(_cullCam.projectionMatrix, game.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    // The few cars nearest the camera get the showroom level: four slots, kept sorted.
    const stamp = ++this.frame, nd = _nearD, nc = _nearC; let nn = 0;
    for (let k = 0; k < all.length; k++) {
      const c = all[k], dx = cam.x - c.x, dy = cam.y - c.y, dz = cam.z - c.z, d = dx * dx + dy * dy + dz * dz;
      if (d > NEAR_OUT2) continue;
      let i = nn;
      if (nn < NEAR_MAX) nn++; else if (d >= nd[NEAR_MAX - 1]) continue; else i = NEAR_MAX - 1;
      while (i > 0 && nd[i - 1] > d) { nd[i] = nd[i - 1]; nc[i] = nc[i - 1]; i--; }
      nd[i] = d; nc[i] = c;
    }
    for (let j = 0; j < nn; j++) { nc[j]!.nearest = stamp; nc[j] = null; }
    const blink = (this.time * 1.4) % 1 < 0.5;
    for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < all.length; k++) {
      const c = all[k];
      const fx = focus.x - c.x, fz = focus.z - c.z, near = fx * fx + fz * fz < SHADOW_R2;
      if (near !== (pass === 0)) continue;
      const dx = cam.x - c.x, dz = cam.z - c.z, dy = cam.y - c.y, d2 = dx * dx + dz * dz, d3 = d2 + dy * dy;
      if (d3 > far2) continue;
      if (!near) {
        _sphere.center.set(c.x, c.y + 1, c.z); _sphere.radius = c.spec.length * 0.5 + 1.5;
        if (!_frustum.intersectsSphere(_sphere)) continue;
      }
      if (c.stale) this.pose(c);
      const b = c.batch;
      if (c.nearest === stamp && !c.cab && d3 < (c.lod === 0 ? NEAR_OUT2 : NEAR_IN2)) c.lod = 0;
      else c.lod = c.cab ? 2 : d3 > (c.lod === 2 ? LOD_IN2 : LOD_OUT2) ? 2 : 1;
      let s = b.sets[b.pick[c.lod]];
      if (s.n >= s.cap) this.growSet(s);
      const i = s.n++;
      let dirty = s.dirty;
      if (put(s.mats, i * 16, c.mat, 16)) dirty |= D_MAT;
      if (c.color !== c.shown) { _col.setHex(c.color); c.cr = _col.r; c.cg = _col.g; c.cb = _col.b; c.shown = c.color; }
      if (put3(s.cols, i * 3, c.cr, c.cg, c.cb)) dirty |= D_COL;
      // (The paint finish rides on the dust number, two per step: the paint shader takes it apart again.)
      // A battered car is a grubby one too: on the far level and phones that darkening is all the damage there is.
      if (put1(s.dirt, i, (c.wreck ? 0.7 : c.dmg ? Math.min(0.97, c.dirt + 0.6 * c.dmg.wear()) : c.dirt) + 2 * (c.wreck ? 3 : c.finish))) dirty |= D_DIRT;
      if (s.dmg && s.dmh) {
        shaderValues(c.lod < 2 ? c.dmg : null, c.hl, c.hw, _dmgV, 0, c.wreck && c.lod < 2);
        const a = put4(s.dmg, i * 4, _dmgV[0], _dmgV[1], _dmgV[2], _dmgV[3]);
        if (put4(s.dmh, i * 4, _dmgV[4], _dmgV[5], _dmgV[6], _dmgV[7]) || a) dirty |= D_DMG;
      }
      // The lenses themselves light up; the glow sprites in lamps() are the halo round them.
      if (s.lamps && s.lamps2) {
        // One lens does both jobs on most cars: the brake section glows dimly with the tail lamps and flares when braking.
        // Against the sun a brake lamp has to shout; after dark the same level floods the whole tail red.
        if (put4(s.lamps, i * 4, c.lights ? 2.8 : 0, b.sections ? (c.lights ? 1.1 : 0) : c.braking ? brakeLit : c.lights ? 0.9 : 0,
          c.braking ? brakeLit : c.lights ? 0.8 : 0, c.reversing ? 2.6 : 0)) dirty |= D_LAMP;
        // Indicators: on while a driver holds a real turn at town speed, and for a moment after, like a stalk that cancels late.
        if (c.driver !== null && Math.abs(c.ctl.steer) > 0.45 && c.vx * c.vx + c.vz * c.vz < 170) { c.turn = c.ctl.steer > 0 ? -1 : 1; c.turnEnd = this.time + 1.3; }
        else if (c.turn !== 0 && (this.time > c.turnEnd || c.driver === null)) c.turn = 0;
        if (put3(s.lamps2, i * 3, blink && c.turn > 0 ? 3 : 0, blink && c.turn < 0 ? 3 : 0,
          c.driver !== null && !c.sunk ? (c.lights ? 1.2 : 1.8) : 0)) dirty |= D_LAMP2;
      }

      // Past a few hundred meters a wheel is a pixel in the shade of its arch. (wcap is cap times the wheels per car, so these always fit.)
      if (d3 < WHEEL_R2) {
        if (put(s.wmats, s.nw * 16, c.wmat, c.wmat.length)) dirty |= D_WHEEL;
        if (c.rims !== c.rimShown) { _col.setHex(RIM_TINT[c.rims] ?? 0xffffff); c.rr = _col.r; c.rg = _col.g; c.rb = _col.b; c.rimShown = c.rims; }
        const nw = c.wmat.length / 16;
        // A burnt-out car stands on scorched rims, its tyres gone.
        const rk = c.wreck ? 0.22 : 1;
        for (let w = 0; w < nw; w++) if (put3(s.wcols, (s.nw + w) * 3, c.rr * rk, c.rg * rk, c.rb * rk)) dirty |= D_RIM;
        s.nw += nw;
      }
      s.dirty = dirty;

      // The dark under the car. The sun's shadow does this at noon; at dusk, at night and with shadows off nothing
      // else does, and the car floats. It stays behind when the car leaves the ground.
      if (d3 < 25600 && !c.sunk && !c.ditch && c.y > c.wl - 0.2) {
        const a = (c.onGround ? 1 : Math.max(0, 1 - c.airTime * 5)) * (1 - clamp01((Math.abs(c.pitch) - 0.06) * 7)) * (1 - smooth((d3 - 14400) / 11200));
        if (a > 0.02) {
          const s = Math.sin(c.h), co = Math.cos(c.h), len = c.spec.length + 0.7;
          shadow.add(c.x, c.y + c.lift + 0.03, c.z, s * len, co * len, c.spec.width + 0.6, 0.46 * a);
          // Within 40 m, where a car is big enough on screen to be seen sitting on the road: a tighter dark under the
          // body and a small hard patch where each tyre meets the ground (the sun's shadow never darkens that seam,
          // and without it a car reads as hovering a finger's breadth up). Same draw call.
          if (d3 < 1600) {
            const sp = c.spec, y = c.y + c.lift + 0.035, bl = sp.length * 0.84, h2 = sp.wheelbase / 2, t2 = sp.track / 2, pl = sp.wheelR * 1.45;
            shadow.add(c.x, y, c.z, s * bl, co * bl, sp.width * 0.86, 0.3 * a);
            for (let w = 0; w < 4; w++) {
              const fa = w < 2 ? h2 : -h2, sd = w & 1 ? t2 : -t2;
              shadow.add(c.x + s * fa + co * sd, y + 0.002, c.z + co * fa - s * sd, s * pl, co * pl, sp.wheelW * 1.7, 0.55 * a);
            }
          }
        }
      }

      if ((c.lights || c.braking || c.reversing) && d2 < 62500) this.lamps(c, dx, dz, Math.sqrt(d2), night);
    }
    if (pass === 0) for (const b of this.batchList) for (const s of b.sets) { s.near = s.n; s.nwNear = s.nw; }
    }
    this.farDrawn = 0;
    if (this.farSource) { this.fCam.copy(cam); this.fFar2 = far2; this.fBrake = brakeLit; this.farSource(this.farPut); }

    for (const b of this.batchList) for (const s of b.sets) {
      const on = s.n > 0;
      for (const m of s.body) { m.count = s.n; m.visible = on; }
      s.wheels.count = s.nw; s.wheels.visible = s.nw > 0;
      const d = s.dirty;
      if (!on || !d) continue;
      if (d & D_MAT) sendRange(s.body[0].instanceMatrix, s.n * 16);
      if (d & D_COL) sendRange(s.body[0].instanceColor!, s.n * 3);
      if (d & D_DIRT && s.dirtAttr) sendRange(s.dirtAttr, s.n);
      if (d & D_LAMP && s.lampAttr) sendRange(s.lampAttr, s.n * 4);
      if (d & D_LAMP2 && s.lampAttr2) sendRange(s.lampAttr2, s.n * 3);
      if (d & D_DMG && s.dmgAttr && s.dmhAttr) { sendRange(s.dmgAttr, s.n * 4); sendRange(s.dmhAttr, s.n * 4); }
      if (d & D_WHEEL && s.nw) sendRange(s.wheels.instanceMatrix, s.nw * 16);
      if (d & D_RIM && s.nw) sendRange(s.wheels.instanceColor!, s.nw * 3);
    }
    glow.flush(); pool.flush(); shadow.flush();
  }

  /**
   * One far car (sim/farTraffic.ts) into its kind's far set: pose (x, y, z the road under its middle, heading, pitch, roll),
   * a size k (1, less while it fades in or out), paint, and lamps: 1 lit, 2 braking, 4 somebody at the wheel. False when it
   * is out of range or out of view and nothing was drawn.
   */
  private readonly farPut: FarPut = (kind, x, y, z, h, pitch, roll, k, color, lamp) => {
    const cam = this.fCam, dx = cam.x - x, dy = cam.y - y, dz = cam.z - z, d3 = dx * dx + dy * dy + dz * dz;
    if (d3 > this.fFar2 || k < 0.02) return false;
    const sp = SPECS[kind];
    _sphere.center.set(x, y + 1, z); _sphere.radius = sp.length * 0.5 + 1.5;
    if (!_frustum.intersectsSphere(_sphere)) return false;
    const b = this.batch(kind), s = b.sets[b.pick[2]];
    if (s.n >= s.cap) this.growSet(s);
    const i = s.n++;
    let dirty = s.dirty;
    _e.set(-pitch, h, roll);
    _q.setFromEuler(_e);
    _p.set(x, y, z); _fs.set(k, k, k);
    _m.compose(_p, _q, _fs);
    _m.toArray(_fm);
    if (put(s.mats, i * 16, _fm, 16)) dirty |= D_MAT;
    if (color !== _fcHex) { _col.setHex(color); _fcHex = color; _fc[0] = _col.r; _fc[1] = _col.g; _fc[2] = _col.b; }
    if (put3(s.cols, i * 3, _fc[0], _fc[1], _fc[2])) dirty |= D_COL;
    if (put1(s.dirt, i, 0.22)) dirty |= D_DIRT;
    if (s.dmg && s.dmh) {
      const a = put4(s.dmg, i * 4, 0, 0, 0, 0);
      if (put4(s.dmh, i * 4, 0, 0, 0, 0) || a) dirty |= D_DMG;
    }
    if (s.lamps && s.lamps2) {
      const lit = (lamp & 1) !== 0, brk = (lamp & 2) !== 0, bl = this.fBrake;
      if (put4(s.lamps, i * 4, lit ? 2.8 : 0, b.sections ? (lit ? 1.1 : 0) : brk ? bl : lit ? 0.9 : 0, brk ? bl : lit ? 0.8 : 0, 0)) dirty |= D_LAMP;
      if (put3(s.lamps2, i * 3, 0, 0, lamp & 4 ? (lit ? 1.2 : 1.8) : 0)) dirty |= D_LAMP2;
    }
    // Wheels as on a real car where the two meet (the ring is 185 m); past FAR_WHEEL_R2 the arch's shade is all that shows.
    if (d3 < FAR_WHEEL_R2) {
      const ws = b.model.wheels, nw = ws.length;
      if (s.nw + nw > s.wcap) this.growSet(s);
      for (let w = 0; w < nw; w++) {
        const wp = ws[w], left = wp.x > 0;
        _p.copy(wp).multiplyScalar(k).applyQuaternion(_q);
        _p.x += x; _p.y += y; _p.z += z;
        _qw.setFromAxisAngle(Y_AXIS, left ? 0 : Math.PI);
        _qs.copy(_q).multiply(_qw);
        _fs.set(sp.wheelW * k, sp.wheelR * k, sp.wheelR * k);
        _m.compose(_p, _qs, _fs);
        _m.toArray(_fm);
        if (put(s.wmats, (s.nw + w) * 16, _fm, 16)) dirty |= D_WHEEL;
        if (put3(s.wcols, (s.nw + w) * 3, 1, 1, 1)) dirty |= D_RIM;
      }
      s.nw += nw;
    }
    s.dirty = dirty;
    // Lamps after dark as halos, as lamps() gives a real car, but held at half strength past where those fade out: down a
    // long street at night the head and tail lamps are what shows of the traffic.
    if (lamp & 1 && k > 0.5) {
      const dist = Math.sqrt(dx * dx + dz * dz), sh = Math.sin(h), ch = Math.cos(h);
      const facing = dist > 0.01 ? (dx * sh + dz * ch) / dist : 0, grow = 1 + dist / 110, fade = Math.max(0.5, 1 - smooth((dist - 170) / 80));
      const ahead = smooth((facing + 0.15) / 0.6) * fade, astern = smooth((-facing + 0.15) / 0.6) * fade, model = b.model, m = _fm, glow = this.glow;
      _m.compose(_p.set(x, y, z), _q, _fs.set(k, k, k));
      _m.toArray(m);
      if (lamp & 1 && ahead > 0.01) for (const l of model.head) {
        glow.add(m[0] * l.x + m[4] * l.y + m[8] * l.z + m[12], m[1] * l.x + m[5] * l.y + m[9] * l.z + m[13], m[2] * l.x + m[6] * l.y + m[10] * l.z + m[14], ahead, ahead * 0.86, ahead * 0.58, grow);
      }
      if (astern > 0.01) {
        const post = this.game.post !== null, brk = (lamp & 2) !== 0;
        const r = (brk ? 1.5 : 0.6) * astern, gg = (brk ? 0.1 : 0.04) * astern, bb = (brk ? 0.05 : 0.02) * astern, sz = (brk ? (post ? 0.6 : 0.85) : post ? 0.42 : 0.55) * grow;
        for (const l of model.tail) glow.add(m[0] * l.x + m[4] * l.y + m[8] * l.z + m[12], m[1] * l.x + m[5] * l.y + m[9] * l.z + m[13], m[2] * l.x + m[6] * l.y + m[10] * l.z + m[14], r, gg, bb, sz);
      }
    }
    this.farDrawn++;
    return true;
  };

  /** Glow sprites at the lamp positions. They only show from the side they shine toward. */
  private lamps(c: Car, dx: number, dz: number, dist: number, night: number): void {
    const model = c.batch.model, m = c.mat, glow = this.glow;
    // +1 when the camera is dead ahead of the car, -1 dead astern.
    const facing = dist > 0.01 ? (dx * Math.sin(c.h) + dz * Math.cos(c.h)) / dist : 0;
    const grow = 1 + dist / 110;
    const fade = 1 - smooth((dist - 170) / 80);
    const ahead = smooth((facing + 0.15) / 0.6) * fade, astern = smooth((-facing + 0.15) / 0.6) * fade;
    if (c.lights && ahead > 0.01) {
      const s = 1.0 * grow, k = ahead;
      for (const l of model.head) {
        if (c.dmg && c.dmg.lamps & (l.x > 0 ? HEAD_L : HEAD_R)) continue;
        glow.add(m[0] * l.x + m[4] * l.y + m[8] * l.z + m[12], m[1] * l.x + m[5] * l.y + m[9] * l.z + m[13], m[2] * l.x + m[6] * l.y + m[10] * l.z + m[14], k, k * 0.86, k * 0.58, s);
      }
    }
    if (astern > 0.01) {
      // Brake lamps show by day as well, only fainter against the sun.
      // With the post pass the halo round a lamp is the bloom's work and the sprite only its hot middle, so it sits
      // on the lens; without it (low) the sprite is all the glow there is, and keeps the size it had.
      const post = this.game.post !== null;
      let r = 0, g = 0, b = 0, s = 0;
      if (c.braking) { const k = 0.75 + 0.6 * night; r = 1.5 * k; g = 0.1 * k; b = 0.05 * k; s = post ? 0.6 : 0.85; }
      else if (c.reversing) { r = 0.8; g = 0.8; b = 0.72; s = 0.6; }
      else if (c.lights) { r = 0.6; g = 0.04; b = 0.02; s = post ? 0.42 : 0.55; }
      if (s > 0) {
        s *= grow; r *= astern; g *= astern; b *= astern;
        for (const l of model.tail) {
          if (c.dmg && c.dmg.lamps & (l.x > 0 ? TAIL_L : TAIL_R)) continue;
          glow.add(m[0] * l.x + m[4] * l.y + m[8] * l.z + m[12], m[1] * l.x + m[5] * l.y + m[9] * l.z + m[13], m[2] * l.x + m[6] * l.y + m[10] * l.z + m[14], r, g, b, s);
        }
      }
    }
    if (dist < 180 && c.onGround) {
      const s = Math.sin(c.h), co = Math.cos(c.h), far = 1 - smooth((dist - 110) / 70);
      // Lamps come on at half dark, when the road is still lit: the pool grows in with the night instead of arriving as a grey smudge.
      const dark = clamp01((night - 0.5) / 0.35);
      // Held a hand above the street so it still shows where the beam climbs a curb.
      // The pool's length follows the length of its direction. The player's own beam is the one seen from behind
      // and above, where sixteen meters of it at full strength, starting under the bumper, was a cream cloud round
      // the roof, bright enough for the bloom to take as a lamp. Longer, dimmer and begun a meter further on, it
      // is a lit road ahead of the car.
      const own = c.driver === 'player' && this.game.post !== null, reach = own ? 1.6 : 1, from = c.hl - (own ? -0.4 : 0.6);
      if (c.lights) this.pool.add(c.x + s * from, c.y + 0.2, c.z + co * from, s * reach, co * reach, (own ? 0.44 : 0.7) * dark * dark * far, 0);
      if (c.braking && night > 0.4) this.pool.add(c.x - s * (c.hl - 0.5), c.y + 0.2, c.z - co * (c.hl - 0.5), -s, -co, 0.24 * night * night * far, 1);
      // A wet road carries the lamps toward whoever is looking at them: the same beam shapes, laid from the car to the eye.
      const wet = this.wetReach && this.game.post ? this.wet * dark * far : 0;
      if (wet > 0.03 && dist > 5) {
        const ux = dx / dist, uz = dz / dist;
        if (c.lights && ahead > 0.05) this.pool.add(c.x + s * c.hl, c.y + 0.2, c.z + co * c.hl, ux, uz, 0.55 * wet * ahead, 0);
        if ((c.lights || c.braking) && astern > 0.05) this.pool.add(c.x - s * c.hl, c.y + 0.2, c.z - co * c.hl, ux, uz, (c.braking ? 0.34 : 0.16) * wet * astern, 1);
      }
    }
  }
}
