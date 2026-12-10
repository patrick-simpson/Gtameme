// Fuel and charge (Fixes U8, owner Dec 10: "I want cars and the EV to need fuel and battery charge").
//
// Every road vehicle has a tank (gallons) or a battery (kWh). Only this browser's player's car uses any up, and only
// while she drives it: the faster and harder, the quicker (a sedan's tank lasts about 20 minutes of hard driving, standing starts included).
// Cars she takes start with what they had (traffic and parked cars: mostly 20-90%, chosen when she first gets in);
// her first car in a new game, mission and job cars, and every car while a mission or job is running are full or
// left alone, so nothing she must finish can run dry. At empty the engine cuts (ent/vehicle.ts): the car coasts to a
// stop, steering and brakes still work, and she can pour in a gas can (bought at a station shop) or pay for a tow to
// the nearest station. The 2017 Bolt and the rental e-scooter are electric: chargers, never pumps.
//
// Five filling stations (world/stationSites.ts; modelled in tools/blender/station.py): drive up to a pump or charger,
// press Use (G), and it fills over a few seconds at Maine prices (researched Dec 10 2026): regular $3.72/gal (mid
// $3.99 and premium $4.29 are on the signs only), Level 2 $0.35/kWh, DC fast $0.48/kWh. The receipt is a toast.
//
// Multiplayer: the level is this browser's alone (never sent; PROTOCOL_VERSION unchanged). Whoever is driving a car
// uses its fuel in their own browser; a car that comes to this browser from another (a town car the host kept, a
// guest's car handed back) is new to it and gets a level when this player first gets in, like any car she takes.

import type { Game } from '../core/game';
import type { Vehicle } from '../core/api';
import type { Blip } from '../ui/hud';
import type { VehicleKind } from '../ent/vehicleSpecs';
import { clamp01 } from '../core/util';
import { save } from './save';
import { STATIONS, LAYOUT, PUMP_R, CHARGER_R, siteToWorld, type StationSite } from '../world/stationSites';

/** Maine, Dec 10 2026 (tools/briefs/fixes-dec10.md): dollars per gallon, and per kWh. */
export const PRICE = { regular: 3.72, mid: 3.99, premium: 4.29, l2: 0.35, dc: 0.48 } as const;
/** A gas can: two gallons in a $6.56 can, $14.00 the lot. */
export const CAN_GAL = 2, CAN_PRICE = 14, MAX_CANS = 2;
export const TOW_PRICE = 75;
/** The low lamp and chime come on below this. */
export const LOW = 0.15;
/** How fast a pump or charger fills: gallons a second, kWh a second (game time: a few seconds for a tank). */
export const RATE = { gas: 3.5, l2: 4, dc: 12 } as const;
/** A running engine's share of full-throttle use (an electric car standing still uses almost none). */
const IDLE = 0.05, EV_IDLE = 0.01;

/** cap: gallons or kWh. min: minutes of flat-out driving on a full one. */
export interface Tank { cap: number; ev: boolean; min: number }
export const TANKS: Partial<Record<VehicleKind, Tank>> = {
  sedan: { cap: 14, ev: false, min: 17 },
  hatch: { cap: 11, ev: false, min: 19 },
  coupe: { cap: 13, ev: false, min: 15 },
  muscle: { cap: 16, ev: false, min: 12 },
  sports: { cap: 15, ev: false, min: 11 },
  pickup: { cap: 22, ev: false, min: 14 },
  van: { cap: 20, ev: false, min: 13 },
  taxi: { cap: 15, ev: false, min: 17 },
  tow: { cap: 30, ev: false, min: 12 },
  bus: { cap: 80, ev: false, min: 14 },
  cruiser: { cap: 19, ev: false, min: 14 },
  // The real ones: the 2017 Bolt's 60 kWh pack; the owner's 2015 C-Max Hybrid (13.5 gal, gas only, frugal).
  bolt: { cap: 60, ev: true, min: 22 },
  cmax: { cap: 13.5, ev: false, min: 30 },
  scooter: { cap: 0.47, ev: true, min: 22 },
  engine: { cap: 50, ev: false, min: 13 },
};
export const tankOf = (v: Vehicle | null): Tank | undefined => (v ? TANKS[v.spec.kind] : undefined);

/** Estimated miles left (mixed driving: about 70% load at about 55% of top speed), for the gauge. */
export function rangeMi(v: Vehicle, t: Tank): number {
  return Math.max(0, (v.fuel ?? 0)) * (t.min * 60 / 0.7) * 0.55 * v.spec.topSpeed / 1609.34;
}

type Spot = { x: number; z: number; st: StationSite; kind: 'gas' | 'l2' | 'dc' };
interface Filling { kind: 'gas' | 'l2' | 'dc'; v: Vehicle; f0: number; got: number; target: number; price: number; short: boolean; st: StationSite }
export interface Receipt { kind: 'gas' | 'l2' | 'dc' | 'can' | 'tow'; qty: number; price: number; cost: number; station: string }

const r2 = (n: number): number => Math.round(n * 100) / 100;
const usd = (n: number): string => '$' + n.toFixed(2);

export class Fuel {
  prompt: string | null = null;
  /** Gas cans carried. */
  cans: number;
  /** The last thing paid for, for the tests (tools/fuel/fuel.mjs). */
  last: Receipt | null = null;
  readonly spots: Spot[] = [];
  readonly doors: { x: number; z: number; st: StationSite }[] = [];
  private filling: Filling | null = null;
  private told = 0;
  private first: boolean;
  /** The mission or job running last frame (its id), to see a new one start. */
  private wasBusy: string | null = null;
  private lowCar: Vehicle | null = null;
  private emptyCar: Vehicle | null = null;

  constructor(private readonly game: Game, private readonly busy: () => string | null) {
    this.cans = save.data.player?.cans ?? 0;
    // A new game: her first car is full.
    this.first = !save.data.player;
    for (const st of STATIONS) {
      for (const z of LAYOUT.islandZ) for (const x of LAYOUT.pumpX) this.spots.push({ ...siteToWorld(st, x, z), st, kind: 'gas' });
      this.spots.push({ ...siteToWorld(st, LAYOUT.l2.x, LAYOUT.l2.z), st, kind: 'l2' });
      this.spots.push({ ...siteToWorld(st, LAYOUT.dc.x, LAYOUT.dc.z), st, kind: 'dc' });
      this.doors.push({ ...siteToWorld(st, LAYOUT.door.x, LAYOUT.door.z), st });
    }
    game.on('enter', (e) => this.entered(e.vehicle));
  }

  /** The first time this player gets into a car it is given a level: full for her first car and for mission cars, else 20-90% (now and then less). */
  private entered(v: Vehicle): void {
    if (!tankOf(v) || (v.fuel !== undefined && v.fuel >= 0)) return;
    const r = Math.random();
    v.fuel = this.first || this.busy() !== null || v.held || v.lent ? 1 : r < 0.08 ? 0.08 + Math.random() * 0.12 : 0.2 + Math.random() * 0.7;
    this.first = false;
  }

  /** Fill whatever she is driving (the KILOWATT cheat; tests). */
  refill(v: Vehicle | null = this.game.player.vehicle): boolean {
    if (!v || !tankOf(v)) return false;
    v.fuel = 1;
    return true;
  }

  private nearestStation(x: number, z: number): StationSite {
    let best = STATIONS[0], bd = Infinity;
    for (const st of STATIONS) { const d = Math.hypot(st.x - x, st.z - z); if (d < bd) { bd = d; best = st; } }
    return best;
  }

  blips(out: Blip[]): void {
    const p = this.game.player, v = p.vehicle, t = tankOf(v);
    const want = !!(v && t && (v.fuel ?? 1) < 0.3);
    let near: StationSite | null = null, nd = Infinity;
    for (const st of STATIONS) {
      const d = Math.hypot(st.x - p.x, st.z - p.z);
      if (d < 320) out.push({ x: st.x, z: st.z, kind: 'fuel', label: 'F' });
      else if (d < nd) { nd = d; near = st; }
    }
    // Running low: the nearest station shows at the radar's edge however far it is.
    if (want && near && nd < 2600) out.push({ x: near.x, z: near.z, kind: 'fuel', label: 'F' });
  }

  update(dt: number): void {
    const g = this.game, p = g.player, hud = g.hud;
    this.prompt = null;
    this.told -= dt;
    const tell = (text: string, s = 5): void => { if (this.told <= 0) { this.told = 2.5; hud.toast(text, s); } };
    const v = p.riding ? null : p.vehicle, t = tankOf(v);
    const bid = this.busy(), busy = bid !== null;
    if (busy && bid !== this.wasBusy && v && t && (v.fuel ?? 1) < LOW) {
      // A job that starts on fumes comes with a courtesy splash: no mission may be lost to an empty tank.
      v.fuel = LOW;
      hud.toast('The job comes with a courtesy splash of fuel. Do not get used to it.', 5);
    }
    this.wasBusy = bid;

    if (!v || !t || !(p.health > 0)) {
      if (this.filling) this.finish('You walked off mid-fill.');
      hud.fuel(null);
      if (!v && !p.riding && p.health > 0) this.shop(tell);
      return;
    }
    if (v.fuel === undefined || v.fuel < 0) this.entered(v);
    const f = v.fuel ?? 1;

    // Using it up: her driving only, never during a mission or job, nor in a car lent to her for one.
    if (!busy && !v.lent && v.driver === 'player' && !this.filling && f > 0 && g.state === 'play') {
      const sp = v.spec, thr = Math.max(0, v.ctl.accel), u = clamp01(Math.abs(v.speed) / sp.topSpeed);
      const load = (t.ev ? EV_IDLE : IDLE) + thr * (0.55 + 0.45 * u) + (v.ctl.accel < 0 && v.speed < -0.5 ? 0.3 : 0);
      v.fuel = Math.max(0, f - load * dt / (t.min * 60));
    }
    const now = v.fuel ?? 1;
    if (now < LOW && f >= LOW && now > 0 && this.lowCar !== v) {
      this.lowCar = v;
      g.emit('moment', { kind: 'lowfuel' });
      hud.toast(t.ev ? `Battery at ${Math.round(now * 100)}%. The ${v.spec.name} would like a charger, and would like you to know it.` : `Fuel light. The ${v.spec.name} is running on optimism. Filling stations are the red F on the radar.`, 6);
    }
    if (now === 0 && f > 0 && this.emptyCar !== v) {
      this.emptyCar = v;
      g.emit('moment', { kind: 'nofuel' });
      hud.toast(t.ev
        ? `The ${v.spec.name} is at 0% and glides to a stop in perfect, smug silence. Call a tow (Use) to the nearest charger.`
        : `The ${v.spec.name} coughs, wheezes and gives up. Out of gas. Pour in a gas can or call a tow (Use).`, 7);
    }
    if (now >= LOW) { if (this.lowCar === v) this.lowCar = null; if (this.emptyCar === v) this.emptyCar = null; }

    const pct = Math.round(now * 100);
    hud.fuel(now, t.ev ? `${pct}% · ${Math.round(rangeMi(v, t))} mi` : `${pct}% · ${(now * t.cap).toFixed(1)} gal`, now < LOW, t.ev);

    if (this.filling) { this.fill(dt); return; }
    const slow = Math.abs(v.speed) < 1.2;
    if (!slow) return;

    // At a pump or a charger.
    let spot: Spot | null = null, sd = Infinity;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - v.x, s.z - v.z);
      if (d < (s.kind === 'gas' ? PUMP_R : CHARGER_R) && d < sd) { sd = d; spot = s; }
    }
    if (spot) {
      const name = v.spec.name, st = spot.st;
      if (spot.kind === 'gas') {
        if (t.ev) {
          this.prompt = `[G] Fill up the ${name}`;
          if (g.input.eat('interact')) tell(`The ${name} has no gas cap. You walk round it twice to be sure. The chargers are at the end of the canopy.`, 6);
          return;
        }
        if (now > 0.995) { this.prompt = `${st.name}: the tank is full. The pump admires it anyway.`; return; }
        this.prompt = `[G] Fill up: regular ${usd(PRICE.regular)}/gal`;
      } else {
        const lbl = spot.kind === 'dc' ? `DC fast ${usd(PRICE.dc)}/kWh` : `Level 2 ${usd(PRICE.l2)}/kWh`;
        if (!t.ev) {
          this.prompt = `[G] Plug in the ${name}`;
          if (g.input.eat('interact')) tell(v.spec.kind === 'cmax'
            ? 'The C-Max is a hybrid, not a plug-in: it makes its own electricity out of gas and quiet confidence. The pumps are under the canopy.'
            : `The ${name} has no plug. You looked. The charger looked. Everyone is embarrassed. The pumps are under the canopy.`, 6);
          return;
        }
        if (now > 0.995) { this.prompt = `${st.name}: the battery is full. The charger hums at it politely.`; return; }
        this.prompt = `[G] Plug in: ${lbl}`;
      }
      if (g.input.eat('interact')) this.start(spot, v, t);
      return;
    }

    // Empty: a can or a tow.
    if (now === 0) {
      if (!t.ev && this.cans > 0) {
        this.prompt = `[G] Pour in your gas can (${CAN_GAL} gal)${this.cans > 1 ? ', one of two' : ''}`;
        if (g.input.eat('interact')) {
          this.cans--;
          v.fuel = Math.min(1, CAN_GAL / t.cap);
          this.last = { kind: 'can', qty: CAN_GAL, price: 0, cost: 0, station: '' };
          hud.toast('You pour two gallons in and most of it reaches the tank. The engine forgives you, for now.', 5);
        }
        return;
      }
      const st = this.nearestStation(v.x, v.z);
      this.prompt = `[G] Call a tow to ${st.name}: ${usd(TOW_PRICE)}`;
      if (g.input.eat('interact')) this.tow(v, t, st, tell);
    }
  }

  /** On foot by a station shop's door: gas cans. */
  private shop(tell: (s: string, n?: number) => void): void {
    const g = this.game, p = g.player;
    for (const d of this.doors) {
      if (Math.hypot(d.x - p.x, d.z - p.z) > 3) continue;
      if (this.cans >= MAX_CANS) { this.prompt = `${d.st.name}: you are carrying two gas cans. That is plenty of gas cans.`; return; }
      this.prompt = `[G] Buy a gas can (${CAN_GAL} gal): ${usd(CAN_PRICE)}`;
      if (g.input.eat('interact')) {
        if (p.money < CAN_PRICE) { tell(`A gas can is ${usd(CAN_PRICE)}. The clerk has seen your wallet and is sorry for both of you.`); return; }
        p.money = r2(p.money - CAN_PRICE);
        this.cans++;
        this.last = { kind: 'can', qty: CAN_GAL, price: CAN_PRICE, cost: CAN_PRICE, station: d.st.name };
        g.hud.toast(`One gas can, full: $6.56 for the can + ${CAN_GAL} gal × ${usd(PRICE.regular)} = ${usd(CAN_PRICE)}. It rides in the trunk and smells like a decision.`, 6);
      }
      return;
    }
  }

  private start(s: Spot, v: Vehicle, t: Tank): void {
    const p = this.game.player, price = s.kind === 'gas' ? PRICE.regular : s.kind === 'dc' ? PRICE.dc : PRICE.l2;
    const f0 = v.fuel ?? 0, room = (1 - f0) * t.cap;
    const afford = Math.floor(Math.max(0, p.money) / price * 10) / 10;
    // (A scooter's battery is under half a kWh: hundredths for that.)
    const step = t.cap < 2 ? 100 : 10;
    const target = Math.min(Math.floor(room * step) / step, afford);
    if (target < 1 / step) { this.game.hud.toast(`The ${s.kind === 'gas' ? 'pump' : 'charger'} wants ${usd(price)} a ${s.kind === 'gas' ? 'gallon' : 'kWh'} and you have ${usd(Math.max(0, p.money))}. It declines to dispense hope.`, 5); return; }
    this.filling = { kind: s.kind, v, f0, got: 0, target, price, short: afford < room - 0.05, st: s.st };
  }

  private fill(dt: number): void {
    const F = this.filling!, g = this.game, p = g.player, t = tankOf(F.v)!;
    if (p.vehicle !== F.v || Math.abs(F.v.speed) > 1.5) { this.finish('You drove off with the nozzle still in. The hose did not.'); return; }
    F.got = Math.min(F.target, F.got + RATE[F.kind] * dt * (t.cap < 2 ? 0.05 : 1));
    F.v.fuel = Math.min(1, F.f0 + F.got / t.cap);
    const unit = F.kind === 'gas' ? 'gal' : 'kWh';
    this.prompt = `${F.kind === 'gas' ? 'Filling' : 'Charging'}: ${F.got.toFixed(1)} ${unit} · ${usd(r2(F.got * F.price))}   [G] stop`;
    if (g.input.eat('interact')) { this.finish(''); return; }
    if (F.got >= F.target - 1e-9) this.finish(F.short ? 'It stopped at your last dollar.' : '');
  }

  /** Pay for what went in and say so. */
  private finish(why: string): void {
    const F = this.filling;
    if (!F) return;
    this.filling = null;
    const t = tankOf(F.v)!, step = t.cap < 2 ? 100 : 10;
    const qty = Math.floor(F.got * step + 1e-6) / step;
    F.v.fuel = Math.min(1, F.f0 + qty / t.cap);
    if (qty <= 0) return;
    const cost = r2(qty * F.price), p = this.game.player;
    p.money = r2(p.money - cost);
    this.last = { kind: F.kind, qty, price: F.price, cost, station: F.st.name };
    const unit = F.kind === 'gas' ? 'gal' : 'kWh', what = F.kind === 'gas' ? 'regular' : F.kind === 'dc' ? 'DC fast' : 'Level 2';
    const q = qty.toFixed(step === 100 ? 2 : 1);
    this.game.hud.toast(`${F.st.name}, ${what}: ${q} ${unit} × ${usd(F.price)} = ${usd(cost)}.${why ? ' ' + why : ' Thank you for choosing to need us.'}`, 7);
  }

  private tow(v: Vehicle, t: Tank, st: StationSite, tell: (s: string, n?: number) => void): void {
    const g = this.game, p = g.player;
    if (p.money < TOW_PRICE) { tell(`The tow is ${usd(TOW_PRICE)}. You have ${usd(Math.max(0, p.money))}. Dispatch suggests walking, or a career change.`, 6); return; }
    p.money = r2(p.money - TOW_PRICE);
    // Left at a pump (nose along the island) or in a charger's bay (nose to the post).
    const at = t.ev ? siteToWorld(st, LAYOUT.dc.x + 3, LAYOUT.dc.z) : siteToWorld(st, LAYOUT.pumpX[0], LAYOUT.islandZ[0] + 2.3);
    v.x = at.x; v.z = at.z; v.h = t.ev ? st.h - Math.PI / 2 : st.h + Math.PI / 2;
    v.vx = 0; v.vz = 0; v.vy = 0; v.yawRate = 0;
    (g.vehicles as unknown as { park(c: Vehicle): void }).park(v);
    g.cam.snap();
    this.last = { kind: 'tow', qty: 1, price: TOW_PRICE, cost: TOW_PRICE, station: st.name };
    g.hud.toast(`Calamity Towing hauls the ${v.spec.name} to ${st.name}: ${usd(TOW_PRICE)}. The driver says this happens to everyone. It does not.`, 7);
  }
}
