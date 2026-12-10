// The filling stations (Fixes U8, Dec 10): where they stand, as data, so the builders that must keep their ground clear
// (world/buildings.ts on the island, mainlandBuildings.ts RESERVED on the mainland) can read it without importing the
// station builder itself. world/stations.ts draws them; game/fuel.ts sells the fuel; world/business.ts lists them.
//
// Local frame of a station (the Blender model's, tools/blender/station.py): x along the frontage, z out of the front toward
// the street, y up. A site's heading h turns local +z to the world direction (sin h, cos h) and local +x to (cos h, -sin h),
// as three.js rotation.y does.

export interface StationSite {
  name: string;
  /** The two streets it stands at, for the Places list. */
  at: string;
  /** Centre of the 34 x 30 m forecourt. */
  x: number; z: number;
  h: number;
  island: boolean;
}

/** Half the forecourt: along the frontage, and front to back. */
export const ST_HW = 17, ST_HD = 15;

export const STATIONS: readonly StationSite[] = [
  // Island. Corner lots on the avenues, inside the curb and the 3.5 m sidewalk.
  { name: 'Pump & Circumstance', at: 'Ledger St at Dogfish St', x: -276.5, z: 8.5, h: Math.PI, island: true },
  { name: 'Running on Fumes Fuel & Charge', at: 'Ledger St at Ironbound Ave', x: 340.5, z: -48.5, h: 0, island: true },
  { name: 'Last Chance Before the Next One', at: 'Strand Blvd at Calamity Ave', x: -60.5, z: 261.5, h: 0, island: true },
  // Mainland: on the arterials, next to where the real town's filling stations stand.
  { name: 'Premium Regrets Gas & Charge', at: 'Second Thought Ave, The Exits', x: -551.1, z: -1204.7, h: 2.549, island: false },
  { name: 'Topped Off & Ticked Off', at: 'Far Bank Rd, Lesser Tepid', x: 472.8, z: -1286.9, h: 1.907, island: false },
];

/** Local point (lx, lz) of a site in the world. */
export function siteToWorld(s: StationSite, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(s.h), sn = Math.sin(s.h);
  return { x: s.x + c * lx + sn * lz, z: s.z - sn * lx + c * lz };
}

/** The axis rectangle round a site's forecourt (plus a margin), for builders that keep ground clear in axis rectangles. */
export function siteRect(s: StationSite, m = 2): { x0: number; z0: number; x1: number; z1: number } {
  const c = Math.abs(Math.cos(s.h)), sn = Math.abs(Math.sin(s.h));
  const ex = c * ST_HW + sn * ST_HD + m, ez = sn * ST_HW + c * ST_HD + m;
  return { x0: s.x - ex, z0: s.z - ez, x1: s.x + ex, z1: s.z + ez };
}

/** What stands where in the local frame (the model is built to the same numbers). */
export const LAYOUT = {
  /** Pump islands run along x at these z; dispensers sit on them at these x. A car fills within PUMP_R of a dispenser. */
  islandZ: [0, 7.5] as const,
  pumpX: [-4.5, 4.5] as const,
  /** EV chargers: Level 2 and DC fast, posts at (x, z), their bays to +x. */
  l2: { x: 12, z: -2 },
  dc: { x: 12, z: 4 },
  /** The shop: a box, and its door (front, facing +z). */
  shop: { x0: -15, x1: -1, z0: -14, z1: -6, h: 4.2 },
  door: { x: -8, z: -5 },
  /** The canopy: footprint and the underside's height; its four columns. */
  canopy: { x0: -9.5, x1: 9.5, z0: -3.5, z1: 11, y: 5.2, depth: 0.9 },
  cols: [[-7, 0], [7, 0], [-7, 7.5], [7, 7.5]] as const,
  /** The price sign by the street corner. */
  pylon: { x: -14.5, z: 12.5, h: 6.5 },
};
export const PUMP_R = 3.6, CHARGER_R = 3.4;
