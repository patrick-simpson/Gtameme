// The contracts between subsystems. Every subsystem class `implements` its
// interface here and talks to the others only through `game.<subsystem>`, so
// each file can be written, replaced or tested without reading the rest.
//
// Read src/core/util.ts first for the world conventions (meters, Y up,
// East = +X, South = +Z, heading h: forward = (sin h, 0, cos h),
// right = (-cos h, 0, sin h), turning right DEcreases h, models face +Z).

import type * as THREE from 'three';
import type { Prop } from '../world/collide';
import type { RNG } from './util';
import type { VehicleKind, VehicleSpec } from '../ent/vehicleSpecs';

/** The town's weathers (net/protocol.ts TOWN_WEATHERS sends these). */
export type Weather = 'clear' | 'overcast' | 'fog' | 'rain';
/** What the sky can show: the town's, and snow (winter rain, or asked for). */
export type SkyWeather = Weather | 'snow';
export type GameState = 'loading' | 'title' | 'play' | 'paused';

export interface Quality {
  name: 'low' | 'medium' | 'high';
  /** Upper limit for renderer.setPixelRatio. */
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  /** Shadow map edge in texels. */
  shadowSize: number;
  /** Where the fog swallows the world, in meters. The camera far plane sits beyond it. */
  drawDist: number;
  /** 0..1 multiplier for optional dressing: trees, street furniture, parked cars. */
  density: number;
  /** A phone at medium: no car map sheets and no baked town occlusion, the rest as medium (core/governor.ts `preset`). */
  lean?: boolean;
}

// ── World ────────────────────────────────────────────────────────────────────

/** One builder's share of the world: whatever it needs done per frame or at nightfall. */
export interface WorldPart {
  update?(dt: number): void;
  /** n: 0 = full day, 1 = full night. Called only when the value moves, not every frame. */
  setNight?(n: number): void;
}

export type Signal = 'green' | 'yellow' | 'red';

export interface WorldApi {
  setNight(n: number): void;
  update(dt: number): void;
  /** Colour shown to traffic arriving at intersection `nodeId` along an east-west (`horiz`) or north-south street. */
  signal(nodeId: number, horiz: boolean): Signal;
}

// ── Sky ──────────────────────────────────────────────────────────────────────

export interface SkyApi {
  /** Game clock in hours, 0..24. Writable: tests and cheats set it directly. */
  hour: number;
  /** Game hours per real second. Default 1/60, a full day every 24 minutes. */
  rate: number;
  /** 0 in full daylight, 1 in full night, smooth through dusk and dawn. */
  readonly night: number;
  /** Unit vector from the ground toward the key light: the sun by day, the moon at night. */
  readonly lightDir: THREE.Vector3;
  readonly weather: SkyWeather;
  /** 0 dry .. 1 soaked. Rises in rain and dries slowly afterwards. */
  readonly wet: number;
  setWeather(w: SkyWeather, instant?: boolean): void;
  /** A cheat or a test asks for an hour, a weather or both: set here, and in a shared town told to everybody by its host. */
  ask(hour: number | null, weather?: SkyWeather | null, instant?: boolean): void;
  /** Advance the clock; move lights, fog, dome and shadow box (centered on game.cam.focus). */
  update(dt: number): void;
}

// ── Vehicles ─────────────────────────────────────────────────────────────────

export interface VehicleControls {
  /** +1 full throttle forward .. -1 brake, then reverse once stopped. */
  accel: number;
  /** -1 full left .. +1 full right. */
  steer: number;
  handbrake: boolean;
  horn: boolean;
}

export interface Vehicle {
  readonly id: number;
  readonly spec: VehicleSpec;
  /** A player's Garage (game/looks.ts): paint finish (0 as the colour says, 1 solid gloss, 2 metallic), rim colour (index into RIM_COLORS, 0 stock), horn (null: the kind's own). */
  finish?: number; rims?: number; hornKind?: VehicleKind | null;
  /** Position of the middle of the car at road level (y = height under the wheels when grounded). */
  x: number; y: number; z: number;
  h: number; pitch: number; roll: number;
  /** World-space velocity, m/s. */
  vx: number; vy: number; vz: number;
  yawRate: number;
  /** Signed speed along the car's nose, m/s. Negative in reverse. */
  readonly speed: number;
  /** Written every frame by whoever is driving. Left alone, the car coasts to a stop. */
  ctl: VehicleControls;
  driver: 'player' | 'ai' | null;
  /** Paint colour (hex). */
  color: number;
  /** 100 = showroom. Milestone 3 sets fire to anything under 20. */
  health: number;
  onGround: boolean;
  /** Seconds since the wheels left the ground (0 while grounded). */
  airTime: number;
  /** 0..1, how hard the tires are sliding. Sound, smoke and skid marks read this later. */
  slip: number;
  /** Head and tail lights. The vehicle code switches them on at night when someone is driving. */
  lights: boolean;
  /** True once it has gone into deep water; it sinks and is removed shortly after. */
  sunk: boolean;
  /** Multiplayer: one of the town's traffic cars as the host's browser simulates it, drawn and solid here but not this browser's to drive, damage or remove. */
  readonly shared?: boolean;
  /** Taken off the streets for good (Vehicles.remove): anything still holding it should let go. */
  readonly removed?: boolean;
  /** Burnt out by fire and explosion (ent/weapons.ts): driverless, inert, cannot be entered, removed once the player is far away. */
  wreck?: boolean;
  /**
   * Fuel or charge (game/fuel.ts, Fixes U8): 0 empty .. 1 full, -1 not yet known (set the first time this browser's player
   * drives it). Only this browser's player's car uses it up; it is never sent over the network. At 0 the engine is dead.
   */
  fuel?: number;
  /**
   * A mission or a job of this browser's player is using this car (game/script.ts, game/activities.ts) and has not let
   * go of it. Alone it means nothing. In a shared town the car stays this player's while it is set: it is not handed
   * to the town when they get out, and the others are shown it as this player's (net/held.ts).
   */
  held?: boolean;
  /**
   * Multiplayer (net/crew.ts): another player's mission car this player's browser has been lent, as a helper on that
   * mission. It is driven and simulated here, and goes back to its starter (not to the town) when they get out.
   */
  lent?: boolean;
  /** Half length and half width of the collision box, meters. */
  readonly hl: number; readonly hw: number;
  /** How far left of the middle line the driver sits, meters (the model's seat). */
  readonly seatX?: number;
  /** Where a person stands to use a door. side: -1 = left (driver), +1 = right. */
  doorPos(side: -1 | 1, out: { x: number; z: number }): void;
}

/** A kerb place on the island and the car that belongs in it (Game.parkSpots). */
export interface ParkedSpot {
  x: number; z: number; h: number;
  kind: VehicleKind;
  color: number;
  /** 0..1, fixed for the place: a car is parked here when this is under the share of places in use. 2 = never (it would block the opening scene). */
  roll: number;
  /** The car, while it is this browser's to know about and still the place's own. */
  v: Vehicle | null;
}

export interface VehiclesApi {
  readonly list: readonly Vehicle[];
  spawn(kind: VehicleKind, x: number, z: number, h: number, color?: number): Vehicle;
  remove(v: Vehicle): void;
  nearest(x: number, z: number, maxDist: number, pred?: (v: Vehicle) => boolean): Vehicle | null;
  /** Push a standing circle (a person at foot height y) out of every car body. Returns the car touched, if any. */
  resolveCircle(p: { x: number; z: number }, r: number, y: number): Vehicle | null;
  /** Physics for every awake vehicle (sub-stepped at 1/120 s), then sync the instanced meshes. */
  update(dt: number): void;
}

// ── People ───────────────────────────────────────────────────────────────────

export type Pose = 'stand' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'down' | 'sit';

export interface Look {
  skin: number; hair: number; top: number; bottom: number; shoes: number;
  /** Hat colour, or null for bare-headed. */
  hat: number | null;
  /** Overall scale, about 0.92 .. 1.08. */
  height: number;
  /** Shoulder/hip width multiplier, about 0.9 .. 1.15. */
  build: number;
}

export interface Person {
  readonly id: number;
  /** Feet position. */
  x: number; y: number; z: number;
  h: number;
  /** Set by whoever controls the person; the renderer notices changes and blends between poses itself. */
  pose: Pose;
  /** With pose 'sit': on a bench (thighs level, hands in the lap) rather than at a wheel. */
  bench?: boolean;
  /** Horizontal speed in m/s. Drives the stride rate. */
  speed: number;
  look: Look;
  visible: boolean;
  health: number;
  /** Drawn sitting in a car for the look of it (ent/occupants.ts): weapons and fists pass it by. */
  occupant?: boolean;
}

export interface PeopleApi {
  readonly list: readonly Person[];
  spawn(x: number, z: number, h: number, look?: Look): Person;
  remove(p: Person): void;
  randomLook(rng?: RNG): Look;
  /** Advance the animation of everyone visible and write the instance matrices. Moves nobody. */
  update(dt: number): void;
}

// ── Player ───────────────────────────────────────────────────────────────────

export interface PlayerApi {
  readonly person: Person;
  /** The vehicle being driven, or null on foot. */
  readonly vehicle: Vehicle | null;
  /** Where the player is, whether on foot or at the wheel. */
  readonly x: number; readonly y: number; readonly z: number; readonly h: number;
  /** Ground speed in m/s (never negative). */
  readonly speed: number;
  health: number; armor: number; money: number;
  /** Police attention, 0..5. Milestone 3 drives it; the HUD already shows it. */
  heat: number;
  readonly swimming: boolean;
  /** Drowning: air left in her lungs and strength left for swimming, both 0..1 (1 = full). */
  readonly breath: number; readonly stamina: number;
  /** How black the screen is while she is being washed ashore: 0 clear, 1 black. */
  readonly veil: number;
  /** A vehicle close enough to get into right now (for the HUD hint), else null. */
  readonly nearVehicle: Vehicle | null;
  teleport(x: number, z: number, h?: number): void;
  enter(v: Vehicle, instant?: boolean): void;
  exit(): void;
  /** Read the input and move the person, or write the driven vehicle's controls. Runs before vehicles.update. */
  update(dt: number): void;
}

// ── Camera ───────────────────────────────────────────────────────────────────

export interface CameraApi {
  /** Heading the camera looks along (same convention as entity headings). On-foot movement is relative to it. */
  yaw: number;
  /** Radians above (+) or below (-) level. */
  pitch: number;
  /** Smoothed point of interest in world space. The sun's shadow box centers on it. */
  readonly focus: THREE.Vector3;
  shake(amount: number): void;
  /** Jump straight to the ideal spot: after a teleport, on spawn, when the game starts. */
  snap(): void;
  update(dt: number): void;
}

// ── HUD ──────────────────────────────────────────────────────────────────────

export interface HudApi {
  /** Small notice, paperwork style. */
  toast(text: string, seconds?: number): void;
  /** Large stamped lettering: district names, "CLOCKED OUT". */
  stamp(title: string, sub?: string): void;
  /** Contextual key hint from another system, or null to clear. */
  prompt(text: string | null): void;
  /** Objective strip (missions use it from milestone 4), or null to hide. */
  objective(text: string | null): void;
  update(dt: number): void;
}

// ── Events ───────────────────────────────────────────────────────────────────

/** Things that happen once and that several systems care about. `game.on(name, fn)` / `game.emit(name, data)`. */
export interface GameEvents {
  /** A vehicle hit something hard. speed = closing speed in m/s. */
  impact: { vehicle: Vehicle; speed: number; other: Vehicle | null; x: number; z: number };
  enter: { vehicle: Vehicle };
  exit: { vehicle: Vehicle };
  propBreak: { prop: Prop; vx: number; vz: number };
  splash: { x: number; z: number; big: boolean };
  /** Drowning (ent/player.ts): air leaving a swimmer under the surface, a gasp on coming up, the lifeguard's whistle. `amount` 0..1 is how short of breath. */
  water: { kind: 'bubbles' | 'gasp' | 'whistle'; x: number; z: number; amount: number };
  /** The giant rubber duck in the harbor has been bumped. It honks. */
  duck: { x: number; z: number };
  start: Record<string, never>;
  pause: { on: boolean };
  /** A pedestrian was knocked down by a vehicle. speed = the vehicle's, m/s; byPlayer = the player was driving it. */
  pedHit: { x: number; z: number; speed: number; byPlayer: boolean };
  /** Something notable the player just did (a key of audio/fmReactLines.json): Claude FM's host may remark on it. own: the game already toasts it, so no text fallback. */
  moment: { kind: string; own?: boolean; /** A number the moment carries (the Town Notice, game/notice.ts: a catch's ounces, a jump's metres, a townsfolk index). */ n?: number; /** What it was about (a photo subject, a dish). */ id?: string };
  // ── Harbor Patrol (src/sim/police.ts) ──
  /** Something illegal the player did at (x, z). weight: heat points, 1 = a whole level; it only counts if a bystander or officer could see it. Weapons emit this for gunfire and hits. */
  crime: { kind: string; x: number; z: number; weight: number };
  /** Heat state, four times a second. seen: an officer has eyes on the player. searching: the clock toward losing a level is running (timeLeft s); (x, z, radius) is the search circle round where she was last seen. */
  heat: { level: number; seen: boolean; searching: boolean; timeLeft: number; x: number; z: number; radius: number };
  /** The number of cruisers with the light bar going changed. Sound (milestone 5) hooks here. */
  siren: { on: boolean; units: number };
  /** Arrested: fined and put outside the station. confiscate: whoever owns the weapons should take them away. */
  booked: { fine: number; confiscate: boolean };
  /** Fresh Coat repainted the player's car and cleared the heat. */
  respray: { vehicle: Vehicle; color: number; fee: number };
  /** Two cruisers are on their way to block the road at (x, z). */
  roadblock: { x: number; z: number };
  /** A shot fired by somebody other than the player ('patrol' = an officer), for sound and for scaring bystanders. */
  /** by 'player': another player in town; `id` is then the weapon (a WeaponId), for the right report. */
  gunshot: { x: number; z: number; by: string; id?: string };
  // ── Weapons (src/ent/weapons.ts). These three objects are reused from shot to shot: copy what you keep. ──
  /** The player fired, or something blew up, at (x, z). */
  shot: { x: number; z: number; loud: boolean };
  /** Somebody other than the player was hit by a punch, a bullet or a blast. Walkers are dealt with by the weapons code; anyone else's person (an officer) is their owner's to react for. health is already lowered. */
  /** by (multiplayer host): the other player whose blast it was, their number in town; 0 or absent = this browser's own player. */
  personHit: { person: Person; damage: number; x: number; z: number; byPlayer: boolean; by?: number };
}
