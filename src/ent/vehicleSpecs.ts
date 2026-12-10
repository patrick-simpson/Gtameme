// The vehicle roster. All names and shapes are our own: Port Calamity's cars
// come from makers nobody has heard of, because they do not exist.
// The one exception is the 2017 Chevrolet Bolt EV, a real car in its real
// dimensions and colours, added at the owner's explicit request.
//
// Dimensions are overall, in meters. The physics (ent/vehicle.ts) reads the
// handling numbers; the body shapes (ent/vehicleModels.ts) read the dimensions.

export type VehicleKind =
  | 'sedan' | 'hatch' | 'coupe' | 'muscle' | 'sports' | 'pickup'
  | 'van' | 'taxi' | 'tow' | 'bus' | 'cruiser' | 'bolt' | 'cmax'
  // Boats (ent/boat.ts): last, so every car keeps its index in KINDS (the network sends kinds by index).
  | 'speedboat' | 'jetski'
  // The Budget Line's locomotive (world/train.ts drives it; never in traffic, never spawned).
  | 'train'
  // Dithers Wheels and Riverside Rides (world/rentals.ts): a pedal bike and an electric kick scooter. Appended last: kinds go on the wire by index.
  | 'bike' | 'scooter'
  // Port Calamity Fire Department Engine No. 9 (sim/fire.ts; Dec 10). Appended last: kinds go on the wire by index. Never
  // in traffic. The traffic frames have four bits for a kind (0..15), so an engine travels there as the wrecker's index
  // with paint ENGINE_WIRE_PAINT (wireKind / fromWire below), as it always has; everywhere else its own index.
  | 'engine';

export interface VehicleSpec {
  kind: VehicleKind;
  /** Shown on the HUD when you get in. */
  name: string;
  length: number; width: number; height: number;
  /** Axle to axle, and the distance between left and right wheel centers. */
  wheelbase: number; track: number;
  wheelR: number; wheelW: number;
  /** kg. Heavier vehicles win collisions. */
  mass: number;
  /** m/s. */
  topSpeed: number;
  /** m/s^2 off the line; it tapers to nothing at top speed. */
  accel: number;
  /** m/s^2. */
  brake: number;
  /** How fast sideways speed dies, 1/s. Higher is stickier. */
  grip: number;
  /** Largest steering angle at walking pace, radians. It narrows with speed. */
  steer: number;
  /** Rear-drive cars step the tail out under power. */
  drive: 'rwd' | 'fwd';
  /** Factory paint options (hex). */
  colors: number[];
  /** Relative frequency among parked cars and traffic. 0 = never appears on its own. */
  common: number;
}

// The palette from PLAN.md, plus a few sun-faded neighbors.
const BONE = 0xf2e8cf, VERMILION = 0xe4572e, MUSTARD = 0xf0a202, TEAL = 0x2a9d8f, NAVY = 0x14213d;
const BRICK = 0x9c4a3c, SAGE = 0x8a9a6b, CHARCOAL = 0x2b2d33, FOG = 0xb9c4c2, SKY = 0x7fb0bd, TERRA = 0xc9774f, PLUM = 0x5b3a4a;

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  sedan: {
    kind: 'sedan', name: 'Marlin Brougham',
    length: 4.7, width: 1.85, height: 1.45, wheelbase: 2.8, track: 1.58, wheelR: 0.33, wheelW: 0.22,
    mass: 1450, topSpeed: 42, accel: 6.2, brake: 13, grip: 7, steer: 0.6, drive: 'fwd',
    colors: [BONE, FOG, CHARCOAL, SAGE, BRICK, SKY, NAVY], common: 10,
  },
  hatch: {
    kind: 'hatch', name: 'Pip 3-Door',
    length: 3.8, width: 1.7, height: 1.5, wheelbase: 2.45, track: 1.46, wheelR: 0.3, wheelW: 0.2,
    mass: 1050, topSpeed: 37, accel: 5.8, brake: 13, grip: 7.6, steer: 0.64, drive: 'fwd',
    colors: [SAGE, TEAL, BONE, SKY, TERRA, VERMILION], common: 8,
  },
  coupe: {
    kind: 'coupe', name: 'Sandpiper GT',
    length: 4.4, width: 1.8, height: 1.32, wheelbase: 2.65, track: 1.55, wheelR: 0.33, wheelW: 0.24,
    mass: 1300, topSpeed: 50, accel: 8, brake: 14, grip: 8, steer: 0.58, drive: 'rwd',
    colors: [NAVY, BONE, TEAL, CHARCOAL, VERMILION], common: 5,
  },
  muscle: {
    kind: 'muscle', name: 'Brawler Eight',
    length: 4.95, width: 1.92, height: 1.35, wheelbase: 2.9, track: 1.6, wheelR: 0.35, wheelW: 0.28,
    mass: 1650, topSpeed: 54, accel: 9.5, brake: 12.5, grip: 6, steer: 0.56, drive: 'rwd',
    colors: [PLUM, CHARCOAL, MUSTARD, BRICK, BONE], common: 3,
  },
  sports: {
    kind: 'sports', name: 'Cormorant RS',
    length: 4.35, width: 1.95, height: 1.18, wheelbase: 2.6, track: 1.66, wheelR: 0.34, wheelW: 0.3,
    mass: 1350, topSpeed: 64, accel: 11.5, brake: 16, grip: 9.5, steer: 0.54, drive: 'rwd',
    colors: [VERMILION, BONE, NAVY, TEAL, SKY], common: 1.5,
  },
  pickup: {
    kind: 'pickup', name: 'Dockhand',
    length: 5.3, width: 1.95, height: 1.85, wheelbase: 3.3, track: 1.66, wheelR: 0.4, wheelW: 0.27,
    mass: 2000, topSpeed: 38, accel: 5.5, brake: 11.5, grip: 6, steer: 0.58, drive: 'rwd',
    colors: [BRICK, SAGE, FOG, NAVY, TERRA, BONE], common: 6,
  },
  van: {
    kind: 'van', name: 'Breadbox',
    length: 5.2, width: 2.0, height: 2.3, wheelbase: 3.2, track: 1.7, wheelR: 0.36, wheelW: 0.24,
    mass: 2300, topSpeed: 33, accel: 4.2, brake: 10.5, grip: 5.5, steer: 0.58, drive: 'fwd',
    colors: [BONE, FOG, SAGE, SKY, TERRA, BRICK], common: 5,
  },
  taxi: {
    kind: 'taxi', name: 'Calamity Cab',
    length: 4.8, width: 1.85, height: 1.5, wheelbase: 2.85, track: 1.58, wheelR: 0.33, wheelW: 0.22,
    mass: 1500, topSpeed: 44, accel: 6.6, brake: 13, grip: 7, steer: 0.62, drive: 'rwd',
    colors: [MUSTARD], common: 4,
  },
  tow: {
    kind: 'tow', name: 'Mule Wrecker',
    length: 6.2, width: 2.2, height: 2.4, wheelbase: 3.8, track: 1.84, wheelR: 0.46, wheelW: 0.3,
    mass: 4200, topSpeed: 31, accel: 4.6, brake: 10, grip: 5.6, steer: 0.6, drive: 'rwd',
    colors: [BRICK, CHARCOAL, VERMILION], common: 0.6,
  },
  bus: {
    kind: 'bus', name: 'Harbor Line No. 7',
    length: 10.5, width: 2.5, height: 3.1, wheelbase: 5.6, track: 2.1, wheelR: 0.5, wheelW: 0.32,
    mass: 9500, topSpeed: 27, accel: 2.8, brake: 8.5, grip: 5, steer: 0.66, drive: 'rwd',
    colors: [TEAL, BONE], common: 0.8,
  },
  cruiser: {
    kind: 'cruiser', name: 'Harbor Patrol Interceptor',
    length: 4.9, width: 1.9, height: 1.48, wheelbase: 2.9, track: 1.6, wheelR: 0.34, wheelW: 0.25,
    mass: 1750, topSpeed: 58, accel: 9, brake: 15, grip: 8.5, steer: 0.6, drive: 'rwd',
    colors: [NAVY], common: 0,
  },
  // The real one. Figures are the 2017 car's: 4.17 x 1.77 x 1.60 m, 2.60 m wheelbase, 215/50R17, about 1620 kg,
  // front-drive, 0-60 mph in about 6.5 s, limited to 91 mph. Black first, so a Bolt spawned without a colour is
  // black; then Orange Burst, Silver Ice, Summit White, Kinetic Blue and Cajun Red.
  bolt: {
    kind: 'bolt', name: '2017 Chevy Bolt',
    length: 4.17, width: 1.77, height: 1.6, wheelbase: 2.6, track: 1.5, wheelR: 0.32, wheelW: 0.215,
    mass: 1620, topSpeed: 40.7, accel: 8.0, brake: 13.5, grip: 7.6, steer: 0.62, drive: 'fwd',
    // common 6 (was 2, Dec 10: the owner loves the Bolt): about one car in eight in traffic and at the kerbs, three times as many.
    colors: [0x0b0c0e, 0xd9581c, 0xb4b9bd, 0xf1f2f0, 0x1f5fa8, 0x8e1420], common: 6,
  },
  // The second real one, the owner's own: a 2015 Ford C-Max Hybrid SE in Magnetic grey. 4.41 x 1.83 x 1.61 m, 2.648 m
  // wheelbase, 225/50R17, about 1650 kg, front-drive, 188 hp: 0-60 mph in about 8 s, limited to 115 mph. Always grey.
  // One is always parked by Mercy Park (core/game.ts); the rest are in traffic and the parked rotation at a modest
  // weight (about one car in thirty), and Vehicles.spawn keeps every one of them grey whatever colour is asked for.
  cmax: {
    kind: 'cmax', name: '2015 Ford C-Max',
    length: 4.41, width: 1.83, height: 1.61, wheelbase: 2.648, track: 1.54, wheelR: 0.328, wheelW: 0.225,
    mass: 1650, topSpeed: 51, accel: 6.4, brake: 13, grip: 7.3, steer: 0.6, drive: 'fwd',
    colors: [0x474a48], common: 1.5,
  },
  // Boats. ent/boat.ts drives them, not ent/vehicle.ts: they live at the Pelican Pier dock and never appear in traffic
  // (common 0). length/width/height are the hull's overall size; the wheel figures are unused but kept plausible for
  // anything that reads every spec. topSpeed is flat out on the plane, accel at the start of a run.
  speedboat: {
    kind: 'speedboat', name: 'Riptide 21 runabout',
    length: 6.4, width: 2.3, height: 1.55, wheelbase: 4, track: 1.9, wheelR: 0.3, wheelW: 0.2,
    mass: 1350, topSpeed: 27, accel: 5.5, brake: 3.5, grip: 2.5, steer: 0.55, drive: 'rwd',
    colors: [BONE, VERMILION, NAVY, TEAL], common: 0,
  },
  jetski: {
    kind: 'jetski', name: 'Skeeter jet ski',
    length: 3.2, width: 1.2, height: 1.15, wheelbase: 2, track: 1, wheelR: 0.2, wheelW: 0.15,
    mass: 380, topSpeed: 24, accel: 8, brake: 4, grip: 3.2, steer: 0.75, drive: 'rwd',
    colors: [MUSTARD, VERMILION, TEAL, BONE], common: 0,
  },
  // The locomotive. world/train.ts owns its motion; the spec is here so the player, camera, HUD and network can treat the
  // cab like any vehicle. common 0: never in traffic.
  train: {
    kind: 'train', name: 'Budget Line No. 4 locomotive',
    length: 20.4, width: 3.1, height: 4.9, wheelbase: 13.6, track: 1.6, wheelR: 0.5, wheelW: 0.2,
    mass: 120000, topSpeed: 27, accel: 0.6, brake: 1.2, grip: 2, steer: 0.1, drive: 'rwd',
    colors: [0x5c1212], common: 0,
  },
  // Light, quick off the line, nothing to hold a bend (the rider leans it). The collision box is the bike's footprint.
  bike: {
    kind: 'bike', name: 'Dithers Wheels bicycle',
    length: 1.75, width: 0.6, height: 1.1, wheelbase: 1.08, track: 0, wheelR: 0.34, wheelW: 0.06,
    mass: 95, topSpeed: 9, accel: 5.5, brake: 7, grip: 9, steer: 0.62, drive: 'rwd',
    colors: [0x2a9d8f, 0xe4572e, 0xf0a202, 0x14213d, 0x8a9a6b], common: 0,
  },
  scooter: {
    kind: 'scooter', name: 'Dithers Wheels e-scooter',
    length: 1.15, width: 0.55, height: 1.15, wheelbase: 0.92, track: 0, wheelR: 0.13, wheelW: 0.05,
    mass: 75, topSpeed: 7, accel: 3.4, brake: 6, grip: 9, steer: 0.62, drive: 'rwd',
    colors: [0x7fb0bd, 0xe4572e, 0xf0a202, 0x5b3a4a], common: 0,
  },
  // A modern American custom-cab pumper (tools/blender/cars.py 'engine'): 9.4 m, about 14 t laden with water, slow
  // off the line, governed to about 65 mph, and it takes a while to stop. The siren and bar are sim/fire.ts's.
  engine: {
    kind: 'engine', name: 'Port Calamity Engine No. 9',
    length: 9.4, width: 2.5, height: 2.95, wheelbase: 5.2, track: 2.06, wheelR: 0.52, wheelW: 0.3,
    mass: 14000, topSpeed: 29, accel: 3.2, brake: 8, grip: 5.2, steer: 0.62, drive: 'rwd',
    colors: [0xc8231b], common: 0,
  },
};

/**
 * The traffic frames carry a kind in four bits (net/protocol.ts putCar), so only kinds 0..15 fit. The engine (index 18)
 * goes there as the Mule Wrecker with this paint, which no wrecker has: a page that knows the engine shows the engine,
 * an older page a brick wrecker. Used by net/shared.ts and net/cars.ts; sim/fire.ts reads it to know its own engines.
 */
export const ENGINE_WIRE_PAINT = 15;

/** The two rental cycles (world/rentals.ts). */
export const isCycleKind = (k: VehicleKind): boolean => k === 'bike' || k === 'scooter';

/** The kinds ent/boat.ts owns. */
export const BOAT_KINDS: readonly VehicleKind[] = ['speedboat', 'jetski'];
export const isBoatKind = (k: VehicleKind): boolean => k === 'speedboat' || k === 'jetski';

export const KINDS = Object.keys(SPECS) as VehicleKind[];

/** A kind and paint index as the traffic frames carry them. */
export function wireKind(kind: VehicleKind, paint: number): { kind: number; paint: number } {
  return kind === 'engine' ? { kind: KINDS.indexOf('tow'), paint: ENGINE_WIRE_PAINT } : { kind: KINDS.indexOf(kind), paint };
}
/** The kind a traffic record means (undefined for an index this page does not know). */
export function fromWire(kind: number, paint: number): VehicleKind | undefined {
  const k = KINDS[kind];
  return k === 'tow' && paint === ENGINE_WIRE_PAINT ? 'engine' : k;
}

/**
 * Passenger seats (riding together, net/ride.ts), in the order they are offered: [across, along, up], meters. `across`
 * is from the car's middle line, + toward the passenger side (the driver sits on the left); `along` is from the
 * driver's seat (+ forward); `up` raises the sitter above the kind's CUSHION.
 */
const FRONT = (up = 0): [number, number, number] => [0.4, 0, up];
const REAR2 = (back: number, up = 0, w = 0.4): [number, number, number][] => [[-w, -back, up], [w, -back, up]];
export const PASSENGER_SEATS: Record<VehicleKind, readonly (readonly [number, number, number])[]> = {
  sedan: [FRONT(), ...REAR2(0.92)],
  hatch: [FRONT(), ...REAR2(0.85)],
  coupe: [FRONT()],
  muscle: [FRONT()],
  sports: [FRONT()],
  pickup: [FRONT(), [0, 0, 0]],
  van: [FRONT(), [0.02, 0, 0]],
  taxi: [FRONT(), ...REAR2(0.92)],
  tow: [FRONT()],
  bus: [[0.65, -1.6, 0], [-0.65, -1.6, 0], [0.65, -2.7, 0], [-0.65, -2.7, 0], [0.65, -3.8, 0], [-0.65, -3.8, 0], [0.65, -4.9, 0], [-0.65, -4.9, 0]],
  cruiser: [FRONT()],
  bolt: [FRONT(), ...REAR2(0.88, 0, 0.48), [0, -0.88, 0]],
  cmax: [FRONT(), ...REAR2(0.88, 0, 0.5), [0, -0.88, 0]],
  // The runabout's passenger seat beside the helm and its stern bench; the jet ski's pillion behind the rider.
  speedboat: [[1.0, 0, 0], [0.5, -1.55, 0], [-0.2, -1.55, 0]],
  jetski: [[0.4, -0.6, 0.06]],
  train: [], bike: [], scooter: [],
  // The officer's seat across the cab and the two forward-facing crew seats behind.
  engine: [[0.85, 0, 0], [-0.55, -1.1, 0], [0.55, -1.1, 0]],
};

/**
 * How high a kind's seats are above the road, meters: the point on the cushion under a sitter's hips (ent/occupants.ts
 * draws drivers there, net/ride.ts passengers). Tuned by eye through the windows: heads under the roof lining.
 */
export const CUSHION: Record<VehicleKind, number> = {
  sedan: 0.42, hatch: 0.47, coupe: 0.33, muscle: 0.35, sports: 0.2, pickup: 0.8, van: 1.0, taxi: 0.45,
  tow: 0.9, bus: 1.25, cruiser: 0.44, bolt: 0.55, cmax: 0.56,
  // Above the waterline (a boat's y): the helm seat and the jet ski's saddle.
  speedboat: 0.46, jetski: 0.7, train: 2.6,
  // Saddle height; the scooter rider stands on the deck (its top, 0.19 m).
  bike: 0.9, scooter: 0.19,
  engine: 1.4,
};
/** Seats this far behind the driver's door (the model's seat), meters: the tow truck's door line is ahead of its cab's seats. */
export const SEAT_BACK: Partial<Record<VehicleKind, number>> = { tow: 0.75 };

/** Pick a kind weighted by how common it is. `r` is a random number in 0..1. */
export function commonKind(r: number): VehicleKind {
  let total = 0;
  for (const k of KINDS) total += SPECS[k].common;
  let t = r * total;
  for (const k of KINDS) { t -= SPECS[k].common; if (t <= 0) return k; }
  return 'sedan';
}
