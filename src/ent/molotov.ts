// The Molotov (Dec 9, fire part two, unit 3): a bottle of something amber with a rag in its neck, lit.
//
// ent/weapons.ts owns it as weapon slot 5 ('molotov', appended last so slots 0..4 keep their numbers on the wire) and hands
// this module the throw. Everything after the throw lives here:
//  - THE BOTTLE. Built in code (a lathe of a real bottle's profile, so nothing to download): green glass that takes the
//    sky's reflections, amber fuel two-thirds up with a meniscus, a printed paper label, a twisted cotton rag stuffed in the
//    neck with a tail hanging down the side, charred at the tip. In her hand while it is the weapon she holds, its wick lit:
//    a small flipbook flame (an fx fire emitter) whose firelight is one of the pooled fire lights when she is near the camera.
//  - THE THROW. Lobbed to land on what the reticle is on (the lower of the two arcs that reach it at BOTTLE_V), or straight
//    ahead from the hip. It tumbles end over end with the wick trailing flame and breaks on the first hard thing it meets
//    (the same trace the rounds use: wall, ground, sea, car, person).
//  - THE SPLASH. Glass, a ring of burning fuel rolling out, and a POOL of fire POOL_R across that burns POOL_LIFE seconds:
//    a fixed tongue in the middle and two roaming ones that jump about the pool, so its flames stand all across it, each
//    an fx fire (its own firelight and ground glow). A scorch mark is left. The pool counts as a blaze against the fire
//    cap (sim/fire.ts setExtraFires); with the cap full the fuel only flares and goes out (a dud). It lights the bins,
//    benches and grass in it (igniteAt), cooks every car standing in it (POOL_CAR_DPS: a full-health car catches in about
//    three seconds), and sets alight a car it hits square, and anybody standing in it.
//  - PEOPLE ON FIRE. A walker alight runs (sim/peds.ts panic), beats at the flames (character.ts flail), loses health
//    and, if it burns long enough, goes down for good. Water and rolling on the ground put it out, and so does time.
//    The player too: the screen goes orange at the edges, a toast says so, Jump drops her and rolls her.
//  - CRIME. A thrown bottle is 'arson' where it breaks; setting somebody alight is 'shotPerson' (or 'personDown').
//  - MULTIPLAYER. The throw travels as the launcher's Rocket event with byte 3 = 1 (a bottle; an older page flies it as a
//    rocket picture), the break as a new Splash event (PlayerEvent.Splash, ignored by older pages). Every browser draws
//    the flight, the break and the pool itself from those. Each browser takes what the pool does to its own player and
//    its own car; the town's host (or a lone browser) alone lights the town's cars, props and people, as with a Blast.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Person, Vehicle } from '../core/api';
import type { FireHandle } from '../fx/particles';
import type { Weapons } from './weapons';
import { fireCapFull, igniteAt, setExtraFires } from '../sim/fire';
import { groundAt } from '../world/plan';
import { waterLevelAt } from '../world/mainland';
import { setFlail } from './character';
import { RNG, clamp, clamp01 } from '../core/util';
import { kid } from '../core/kid';

/** Throw speed (m/s) and the gravity it falls by. */
export const BOTTLE_V = 19, BOTTLE_G = 9.8;
/** The burning pool: radius (m) and seconds it burns. */
export const POOL_R = 1.75, POOL_LIFE = 10;
/** Pools burning at once (each takes up to three of the sixteen fire emitters). */
const MAX_POOLS = 3;
/** Health a second a car standing in the pool loses (it is alight at 20). */
const POOL_CAR_DPS = 30;
/** People on fire: seconds it lasts, health a second it takes from a walker and from the player. */
const BURN_T = 8, PERSON_DPS = 11, PLAYER_DPS = 6;
const MAX_BURNERS = 4;
/** With the fire cap full: the fuel flares this long and goes out. */
const DUD_LIFE = 1.4;
/** Splash flags on the wire: it struck a car square; it was a dud (the cap was full where it broke). */
export const SPLASH_CAR = 1, SPLASH_DUD = 2;
// What weapons.ts's trace met (its own numbering).
const NONE = 0, WALL = 1, WATER = 3, CAR = 4, BODY = 5;

interface Flight { mesh: THREE.Group; live: boolean; mine: boolean; from: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; spin: number; ax: number; az: number; fire: FireHandle | null }
interface Pool { x: number; y: number; z: number; life: number; age: number; from: number; dud: boolean; fires: FireHandle[]; roamT: number; tick: number; mine: boolean }
interface Burner { p: Person; t: number; fire: FireHandle | null; player: boolean; tick: number; mine: boolean; panicT: number; fx: number; fz: number; cloak: THREE.Group }

// ── The bottle ───────────────────────────────────────────────────────────────

let parts: { glass: THREE.BufferGeometry; fuel: THREE.BufferGeometry; label: THREE.BufferGeometry; rag: THREE.BufferGeometry; tail: THREE.BufferGeometry; glow: THREE.BufferGeometry;
  mGlass: THREE.Material; mFuel: THREE.Material; mLabel: THREE.Material; mRag: THREE.Material; mGlow: THREE.Material; mFlame: THREE.SpriteMaterial } | null = null;

function canvasTex(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  paint(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function build(): NonNullable<typeof parts> {
  if (parts) return parts;
  // The profile of a 0.26 m spirits bottle, base to lip (radius, height), metres.
  const prof: [number, number][] = [[0, 0.002], [0.03, 0], [0.0355, 0.004], [0.037, 0.016], [0.037, 0.128], [0.0355, 0.146], [0.029, 0.164],
    [0.019, 0.183], [0.0138, 0.198], [0.0132, 0.236], [0.0152, 0.239], [0.0154, 0.248], [0.0125, 0.25]];
  const glass = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 22);
  // The fuel: the same shape a hair inside the glass, up to the meniscus, closed flat on top.
  const fuelProf: [number, number][] = [[0, 0.006], [0.031, 0.005], [0.0345, 0.016], [0.0345, 0.108], [0, 0.108]];
  const fuel = new THREE.LatheGeometry(fuelProf.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  const label = new THREE.CylinderGeometry(0.0378, 0.0378, 0.062, 22, 1, true, -1.25, 2.5).translate(0, 0.072, 0);
  // The rag: a twisted roll of cloth out of the neck, lumpy, leaning a little.
  const rag = new THREE.CylinderGeometry(0.0105, 0.0125, 0.085, 8, 6).translate(0, 0.262, 0);
  const pos = rag.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = Math.atan2(z, x), u = (y - 0.22) / 0.085;
    const bump = 1 + 0.22 * Math.sin(a * 3 + u * 9) + 0.12 * Math.sin(a * 5 - u * 13);
    pos.setXYZ(i, x * bump + u * u * 0.012, y, z * bump);
  }
  rag.computeVertexNormals();
  // ...and its tail, hanging down the shoulder of the bottle.
  const tail = new THREE.PlaneGeometry(0.026, 0.085, 2, 6);
  const tp = tail.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i), u = (0.0425 - y) / 0.085;
    tp.setXYZ(i, x + 0.004 * Math.sin(y * 90), 0.222 - u * 0.075, 0.016 + u * u * 0.022 + 0.003 * Math.sin(x * 200));
  }
  tail.computeVertexNormals();
  const glow = new THREE.SphereGeometry(0.016, 8, 6).translate(0.004, 0.305, 0);

  const mGlass = new THREE.MeshPhysicalMaterial({
    color: 0x7f9c78, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.2, side: THREE.DoubleSide,
  });
  const mFuel = new THREE.MeshStandardMaterial({ color: 0xb8621a, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.82, emissive: 0x3a1704, emissiveIntensity: 0.6 });
  const mLabel = new THREE.MeshStandardMaterial({
    roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
    map: canvasTex(256, 96, (c) => {
      c.fillStyle = '#e9dfc4'; c.fillRect(0, 0, 256, 96);
      // Foxed paper, a red band, and an invented name.
      for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(120,90,40,${Math.random() * 0.08})`; c.fillRect(Math.random() * 256, Math.random() * 96, 3 + Math.random() * 9, 2 + Math.random() * 6); }
      c.fillStyle = '#9c2b23'; c.fillRect(0, 10, 256, 14); c.fillRect(0, 74, 256, 8);
      c.fillStyle = '#2b2015'; c.font = 'bold 30px Georgia, serif'; c.textAlign = 'center'; c.fillText('CALAMITY', 128, 56);
      c.font = 'italic 13px Georgia, serif'; c.fillText('Harbour Gold  ·  Est. Regrettably', 128, 70);
      // A torn corner and a damp stain where the fuel ran down.
      c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.moveTo(256, 60); c.lineTo(230, 96); c.lineTo(256, 96); c.fill();
      c.globalCompositeOperation = 'source-over'; c.fillStyle = 'rgba(120,70,20,0.25)'; c.beginPath(); c.ellipse(70, 40, 26, 40, 0.3, 0, 6.3); c.fill();
    }),
  });
  (mLabel.map as THREE.Texture).wrapS = THREE.ClampToEdgeWrapping;
  const mRag = new THREE.MeshStandardMaterial({
    roughness: 1, metalness: 0, side: THREE.DoubleSide,
    map: canvasTex(64, 128, (c) => {
      // Cotton weave, grubby, soaked darker at the neck and burnt black at the tip.
      c.fillStyle = '#c9c1ae'; c.fillRect(0, 0, 64, 128);
      for (let y = 0; y < 128; y += 2) { c.fillStyle = `rgba(80,70,55,${0.08 + Math.random() * 0.1})`; c.fillRect(0, y, 64, 1); }
      for (let x = 0; x < 64; x += 2) { c.fillStyle = `rgba(80,70,55,${0.05 + Math.random() * 0.08})`; c.fillRect(x, 0, 1, 128); }
      const g = c.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, 'rgba(15,10,6,0.95)'); g.addColorStop(0.22, 'rgba(40,25,12,0.6)'); g.addColorStop(0.45, 'rgba(0,0,0,0)');
      g.addColorStop(0.8, 'rgba(110,60,20,0.35)'); g.addColorStop(1, 'rgba(110,60,20,0.5)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 128);
    }),
  });
  const mGlow = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  // The wick's own flame: a soft teardrop, white-yellow at the root, orange, then gone, drawn additive and flickered.
  // (The fire sheet's particles rise half a metre whatever their size: right for a pool, wrong for a wick in her hand.)
  const mFlame = new THREE.SpriteMaterial({
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    map: canvasTex(64, 128, (c) => {
      const img = c.createImageData(64, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
        const v = 1 - y / 128, u = (x - 31.5) / 32;
        // Wider low down, a point at the top; brightest a fifth of the way up.
        const w = 0.18 + 0.62 * Math.pow(Math.max(0, 1 - v), 0.6) * Math.min(1, v * 5);
        const d = Math.abs(u) / Math.max(0.05, w), a = Math.max(0, 1 - d * d) * Math.min(1, v * 9) * Math.pow(Math.max(0, 1 - v), 0.8);
        const hot = Math.max(0, 1 - Math.abs(v - 0.2) * 3) * (1 - d);
        const i = (y * 64 + x) * 4;
        img.data[i] = 255; img.data[i + 1] = Math.round(120 + 135 * hot); img.data[i + 2] = Math.round(30 + 200 * hot * hot); img.data[i + 3] = Math.round(255 * a);
      }
      c.putImageData(img, 0, 0);
    }),
  });
  return (parts = { glass, fuel, label, rag, tail, glow, mGlass, mFuel, mLabel, mRag, mGlow, mFlame });
}

/** A bottle, base at the origin and neck up +Y (about 0.31 m with its rag). userData.glow is the lit wick's ember. */
export function makeBottle(lit: boolean): THREE.Group {
  const P = build(), g = new THREE.Group();
  const fuel = new THREE.Mesh(P.fuel, P.mFuel); fuel.renderOrder = 1;
  const glass = new THREE.Mesh(P.glass, P.mGlass); glass.renderOrder = 2;
  g.add(fuel, new THREE.Mesh(P.label, P.mLabel), glass, new THREE.Mesh(P.rag, P.mRag), new THREE.Mesh(P.tail, P.mRag));
  const glow = new THREE.Mesh(P.glow, P.mGlow);
  glow.visible = lit;
  g.add(glow);
  g.userData.glow = glow;
  const flame = new THREE.Sprite(P.mFlame);
  flame.center.set(0.5, 0.1);
  flame.position.set(0.004, 0.295, 0);
  flame.scale.set(0.05, 0.11, 1);
  flame.visible = lit;
  g.add(flame);
  g.userData.flame = flame;
  for (const m of g.children) { m.castShadow = m !== glow && m !== flame; }
  return g;
}

/** The bottle as the other players are shown it in a hand: weapons.ts's convention, along +Z from the hand. */
export function makeBottleGun(): THREE.Group {
  const g = new THREE.Group(), b = makeBottle(true);
  b.rotation.x = 0.9; b.position.set(0, -0.09, 0.02);
  g.add(b);
  return g;
}

let bodyFlame: THREE.SpriteMaterial | null = null;

// ── The system ───────────────────────────────────────────────────────────────

export class Molotovs {
  readonly flights: Flight[] = [];
  readonly pools: Pool[] = [];
  readonly burners: Burner[] = [];
  /** Counters for the tests. */
  readonly stats = { thrown: 0, broke: 0, pools: 0, duds: 0, carsHit: 0, peopleLit: 0, playerLit: 0, putOut: 0, remoteThrows: 0, remoteSplashes: 0, lastKind: 0, lastX: 0, lastY: 0, lastZ: 0 };
  /** The bottle in her hand. */
  private readonly held: THREE.Group;
  private lit = false;
  /** Flames clinging to a burning body: sprites that move with it (the particles are left behind by a runner). */
  private readonly cloaks: THREE.Group[] = [];
  private readonly rng = new RNG(5113);
  private readonly v3 = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly tint: HTMLDivElement | null;
  private jumpWas = false;

  constructor(private readonly game: Game, private readonly w: Weapons) {
    this.held = makeBottle(true);
    this.held.visible = false;
    game.scene.add(this.held);
    for (let i = 0; i < 4; i++) this.flights.push(this.newFlight());
    setExtraFires(() => { let n = 0; for (const p of this.pools) if (!p.dud) n++; return n; });
    // The edge of the screen going orange while she burns.
    if (typeof document !== 'undefined') {
      const d = this.tint = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;opacity:0;transition:opacity .25s;'
        + 'background:radial-gradient(ellipse at 50% 55%, rgba(255,120,20,0) 45%, rgba(255,110,20,.35) 75%, rgba(190,40,0,.75) 100%);mix-blend-mode:screen;';
      document.body.appendChild(d);
    } else this.tint = null;
    game.on('booked', () => this.extinguishPlayer(false));
  }

  private cloak(): THREE.Group {
    const free = this.cloaks.find((c) => !c.visible);
    if (free) { free.visible = true; return free; }
    const g = new THREE.Group(), m = bodyFlame ??= Object.assign(build().mFlame.clone(), { blending: THREE.NormalBlending, toneMapped: false });
    // (Drawn over, not added: an additive flame vanishes against a white shirt in daylight.)
    // Chest, both shoulders and arms, back, head: [x across, y up, z front, size].
    const at: [number, number, number, number][] = [[0, 1.05, 0.08, 0.75], [-0.2, 1.3, 0, 0.55], [0.2, 1.3, 0, 0.55], [0, 1.25, -0.12, 0.7], [0.05, 1.6, 0, 0.45], [-0.12, 0.7, 0.05, 0.5], [0.13, 0.75, 0, 0.45]];
    for (const [x, y, z, k] of at) {
      const sp = new THREE.Sprite(m);
      sp.center.set(0.5, 0.12);
      sp.position.set(x, y - 0.2, z);
      sp.userData.k = k;
      g.add(sp);
    }
    this.game.scene.add(g);
    this.cloaks.push(g);
    return g;
  }

  private newFlight(): Flight {
    const mesh = makeBottle(true);
    mesh.visible = false;
    this.game.scene.add(mesh);
    return { mesh, live: false, mine: false, from: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, spin: 0, ax: 1, az: 0, fire: null };
  }

  /** Is this browser the one that lights the town's cars, props and people? (Alone, or the town's host.) */
  private townMine(): boolean { const n = this.w.net; return !n || n.hostsTown(); }

  /** A fire emitter if there is one to spare (keep two for the blazes). */
  private takeFire(x: number, y: number, z: number, scale: number, keep = 2): FireHandle | null {
    const e = this.game.fx.emitters;
    return e.fireFree() > keep ? e.fire(x, y, z, scale) : null;
  }

  // ── In her hand ────────────────────────────────────────────────────────────

  /**
   * weapons.ts, every frame: the bottle in her hand (shown), at (x, y, z), heading h, tipped forward by `tip` radians.
   * The wick is lit whenever it is shown.
   */
  hold(shown: boolean, x: number, y: number, z: number, h: number, tip: number): void {
    const b = this.held;
    b.visible = shown;
    if (!shown) { this.lit = false; return; }
    b.position.set(x, y, z);
    b.rotation.set(tip, h, 0, 'YXZ');
    if (!this.lit) {
      // Lit as it comes up: a flick of sparks off the rag.
      this.lit = true;
      b.updateMatrixWorld();
      const tipW = this.v3.set(0.004, 0.31, 0).applyMatrix4(b.matrixWorld);
      this.game.fx.emitters.sparks(tipW.x, tipW.y, tipW.z, 0, 1, 0, 4, 1.5);
    }
    this.flicker(b, this.game.time);
  }

  /** The wick's flame and ember breathe and lick: three sines out of step, a lean the way the bottle is moving. */
  private flicker(b: THREE.Group, t: number): void {
    const fl = b.userData.flame as THREE.Sprite, glow = b.userData.glow as THREE.Mesh, ph = b.id * 1.7;
    const k = 0.8 + 0.14 * Math.sin(t * 17 + ph) + 0.1 * Math.sin(t * 29.3 + ph * 2) + 0.08 * Math.sin(t * 7.1 + ph);
    fl.scale.set(0.05 * (0.9 + 0.15 * Math.sin(t * 23 + ph)), 0.12 * k, 1);
    fl.material.rotation = 0.12 * Math.sin(t * 6.3 + ph);
    glow.scale.setScalar(0.8 + 0.3 * k);
  }

  // ── The throw ──────────────────────────────────────────────────────────────

  /**
   * Thrown from (mx, my, mz). (tx, ty, tz) is where the reticle is on (ok = it is on something), else (dx, dy, dz) is
   * the way she faces and it goes about eighteen metres out.
   */
  throw(mx: number, my: number, mz: number, dx: number, dy: number, dz: number, ok: boolean, tx: number, ty: number, tz: number): void {
    if (!ok) { tx = mx + dx * 18; tz = mz + dz * 18; ty = groundAt(tx, tz); }
    let hx = tx - mx, hz = tz - mz;
    const D = Math.hypot(hx, hz), H = ty - my, V = BOTTLE_V, G = BOTTLE_G;
    if (D > 0.01) { hx /= D; hz /= D; } else { hx = dx; hz = dz; }
    const disc = V ** 4 - G * (G * D * D + 2 * H * V * V);
    // The lower arc to the mark; out of reach, the longest throw there is (45 degrees above the aim's own pitch, capped).
    const ang = disc >= 0 && D > 0.5 ? Math.atan((V * V - Math.sqrt(disc)) / (G * D)) : clamp(Math.asin(clamp(dy, -1, 1)) + 0.6, 0.15, Math.PI / 4);
    const vx = hx * V * Math.cos(ang), vy = V * Math.sin(ang), vz = hz * V * Math.cos(ang);
    this.launch(true, 0, mx, my, mz, vx, vy, vz);
    this.w.net?.bottle?.(mx, my, mz, vx, vy, vz);
    this.stats.thrown++;
  }

  private launch(mine: boolean, from: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    let f = this.flights.find((o) => !o.live);
    if (!f) { if (this.flights.length >= 10) return; this.flights.push(f = this.newFlight()); }
    f.live = true; f.mine = mine; f.from = from; f.t = 0; f.spin = 0;
    f.x = x; f.y = y; f.z = z; f.vx = vx; f.vy = vy; f.vz = vz;
    // End over end about the axis across the throw.
    const l = Math.hypot(vx, vz) || 1;
    f.ax = vz / l; f.az = -vx / l;
    f.mesh.visible = true;
    f.fire = this.takeFire(x, y, z, 0.2, 2);
  }

  /** Multiplayer: another player threw one from here (fight.ts, a Rocket event marked as a bottle). */
  remoteThrow(from: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    this.stats.remoteThrows++;
    this.launch(false, from, x, y, z, vx, vy, vz);
  }

  /** Multiplayer: another player's bottle broke here. Their picture of the flight ends; the break and the pool are drawn here. */
  remoteSplash(from: number, x: number, y: number, z: number, flags: number): void {
    this.stats.remoteSplashes++;
    let first: Flight | null = null;
    for (const f of this.flights) if (f.live && !f.mine && f.from === from && (!first || f.t > first.t)) first = f;
    if (first) this.endFlight(first);
    this.burst(x, y, z, 0, 0, false);
    // A car struck square: the town's host lights the car nearest the break (the thrower's browser could not).
    let car: Vehicle | null = null;
    if (flags & SPLASH_CAR && this.townMine()) {
      let bd = 3.5;
      for (const v of this.game.vehicles.list) {
        const d = Math.hypot(v.x - x, v.z - z) - v.hw;
        if (d < bd && !v.shared && !v.wreck && !v.sunk) { bd = d; car = v; }
      }
    }
    this.pool(x, z, from, false, car, null);
  }

  private endFlight(f: Flight): void {
    f.live = false; f.mesh.visible = false;
    if (f.fire) { f.fire.stop(); f.fire = null; }
  }

  // ── The frame ──────────────────────────────────────────────────────────────

  update(dt: number): void {
    const g = this.game;
    if (g.state !== 'play') { if (g.state !== 'paused') this.hold(false, 0, 0, 0, 0, 0); return; }
    this.fly(dt);
    this.burnPools(dt);
    this.burnPeople(dt);
  }

  private fly(dt: number): void {
    const g = this.game, w = this.w, hit = w.lastHit;
    for (const f of this.flights) {
      if (!f.live) continue;
      f.t += dt;
      f.vy -= BOTTLE_G * dt;
      const sp = Math.hypot(f.vx, f.vy, f.vz), len = sp * dt;
      const dx = f.vx / sp, dy = f.vy / sp, dz = f.vz / sp;
      const t = w.traceFrom(f.x, f.y, f.z, dx, dy, dz, len, f.mine ? g.player.seated : null);
      f.x += dx * t; f.y += dy * t; f.z += dz * t;
      if (hit.kind !== NONE || f.t > 6) {
        if (!f.mine) { this.endFlight(f); continue; }
        this.endFlight(f);
        this.breakAt(f.x - dx * 0.05, f.y - dy * 0.05, f.z - dz * 0.05, hit.kind, hit.car, hit.body, f.vx, f.vz);
        continue;
      }
      f.spin += dt * 13;
      this.flicker(f.mesh, g.time);
      f.mesh.position.set(f.x, f.y, f.z);
      this.axis.set(f.ax, 0, f.az);
      f.mesh.quaternion.setFromAxisAngle(this.axis, f.spin);
      // The middle of the bottle at the flight's point: the base sits 0.13 m below it along the bottle.
      this.v3.set(0, -0.13, 0).applyQuaternion(f.mesh.quaternion);
      f.mesh.position.add(this.v3);
      if (f.fire) {
        this.v3.set(0, 0.31, 0).applyQuaternion(f.mesh.quaternion).add(f.mesh.position);
        f.fire.x = this.v3.x; f.fire.y = this.v3.y; f.fire.z = this.v3.z;
      }
    }
  }

  /** Glass and burning fuel at the break, and its sound. */
  private burst(x: number, y: number, z: number, vx: number, vz: number, water: boolean): void {
    const fx = this.game.fx.emitters;
    fx.glass(x, y, z, vx, vz, 26);
    if (water) fx.splash(x, z, false);
    else fx.splashFire(x, Math.max(groundAt(x, z), y - 0.5), z, POOL_R);
    // audio/trouble.ts: a quiet 'shot' is glass breaking and fuel catching, not a bang.
    this.game.emit('shot', { x, z, loud: false });
  }

  /** Her bottle broke at (x, y, z) on `kind`. */
  private breakAt(x: number, y: number, z: number, kind: number, car: Vehicle | null, body: Person | null, vx: number, vz: number): void {
    const st = this.stats, w = this.w;
    st.broke++; st.lastKind = kind; st.lastX = x; st.lastY = y; st.lastZ = z;
    const water = kind === WATER || groundAt(x, z) < waterLevelAt(x, z) - 0.05;
    this.burst(x, y, z, vx, vz, water);
    w.crimeAt('arson', x, z, 1.5);
    // The sidewalk runs from it.
    w.peds?.alarm(x, z, 30);
    if (water) { w.net?.splash?.(x, y, z, SPLASH_DUD); return; }
    const dud = this.pool(x, z, 0, true, kind === CAR ? car : null, kind === BODY ? body : null);
    w.net?.splash?.(x, y, z, (kind === CAR ? SPLASH_CAR : 0) | (dud ? SPLASH_DUD : 0));
  }

  /** The pool of burning fuel where a bottle broke. Returns true if it was only a flare (the fire cap is full). */
  private pool(x: number, z: number, from: number, mine: boolean, car: Vehicle | null, body: Person | null): boolean {
    const g = this.game, fx = g.fx.emitters, y = groundAt(x, z);
    if (y < waterLevelAt(x, z) - 0.05) return true;
    const dud = fireCapFull() || this.pools.filter((p) => !p.dud).length >= MAX_POOLS;
    const p: Pool = { x, y, z, life: dud ? DUD_LIFE : POOL_LIFE * (0.92 + this.rng.next() * 0.16), age: 0, from, dud, fires: [], roamT: 0, tick: 0, mine };
    const c = this.takeFire(x, y + 0.08, z, 0.8, 1);
    if (c) p.fires.push(c);
    if (!dud) for (let k = 0; k < 2; k++) { const r = this.takeFire(x, y + 0.05, z, 0.55, 3); if (r) p.fires.push(r); }
    this.pools.push(p);
    if (dud) { this.stats.duds++; return true; }
    this.stats.pools++;
    fx.scorch(x, z, POOL_R * 2.1);
    if (this.townMine()) {
      igniteAt(x, z, POOL_R, { grass: true });
      // A car struck square: alight at once (by the fire department's own rules: its driver runs, it goes up).
      if (car && !car.shared && !car.wreck && !car.sunk && car.health >= 20) {
        this.stats.carsHit++;
        if (mine) this.w.blameMine(car);
        const fd = g.systems.find((s) => (s as { tag?: string }).tag === 'fire') as { ignite?(v: Vehicle, why: string): boolean } | undefined;
        if (!fd?.ignite?.(car, 'heat')) car.health = Math.max(0, car.health - 45);
      }
      if (body && !this.w.net?.isPlayer(body)) this.alight(body, mine);
    }
    return false;
  }

  private burnPools(dt: number): void {
    const g = this.game, p = g.player, town = this.townMine();
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const o = this.pools[i];
      o.age += dt; o.life -= dt;
      if (o.life <= 0) { for (const f of o.fires) f.stop(); this.pools.splice(i, 1); continue; }
      // It whooshes up, burns steady, and dies down over its last two and a half seconds.
      const flare = o.age < 0.6 ? 1.6 - o.age : 1, fade = clamp01(o.life / (o.dud ? 0.8 : 2.5));
      const k = flare * Math.max(0.12, fade) * (0.92 + 0.08 * Math.sin(o.age * 9 + o.x));
      if (o.fires[0]) o.fires[0].scale = (o.dud ? 0.6 : 0.8) * k;
      if ((o.roamT -= dt) <= 0) {
        o.roamT = 0.09 + this.rng.next() * 0.08;
        for (let j = 1; j < o.fires.length; j++) {
          const a = this.rng.next() * Math.PI * 2, r = Math.sqrt(this.rng.next()) * (POOL_R - 0.3);
          o.fires[j].x = o.x + Math.cos(a) * r; o.fires[j].z = o.z + Math.sin(a) * r;
        }
      }
      for (let j = 1; j < o.fires.length; j++) o.fires[j].scale = 0.55 * k;
      if (o.dud || (o.tick -= dt) > 0) continue;
      o.tick = 0.25;
      const live = fade > 0.3;
      if (!live) continue;
      // The town's cars, props and grass, and its people: the host's (or a lone browser's) to light.
      if (town) {
        if (o.age < 1.2) igniteAt(o.x, o.z, POOL_R, { grass: o.age < 0.6 });
        // Every car with any part of it over the pool cooks (by its own box, so a pool at a bumper counts).
        for (const v of g.vehicles.list) {
          if (v.wreck || v.sunk || v.shared || v.health < 20 || (v as { puppet?: boolean }).puppet) continue;
          const dx = o.x - v.x, dz = o.z - v.z;
          if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
          const s = Math.sin(v.h), c = Math.cos(v.h);
          const along = Math.max(0, Math.abs(dx * s + dz * c) - v.hl), side = Math.max(0, Math.abs(-dx * c + dz * s) - v.hw);
          if (Math.hypot(along, side) >= POOL_R - 0.15) continue;
          if (o.mine) this.w.blameMine(v);
          v.health = Math.max(19.5, v.health - POOL_CAR_DPS * 0.25);
          if (v.health < 20.5) {
            v.health = 20;
            const fd = g.systems.find((q) => (q as { tag?: string }).tag === 'fire') as { ignite?(v: Vehicle, why: string): boolean } | undefined;
            fd?.ignite?.(v, 'heat');
          }
        }
        if (!kid.on) for (const q of g.people.list) {
          if (q === p.person || !q.visible || q.occupant || q.pose === 'down' || this.w.net?.isPlayer(q)) continue;
          if (Math.hypot(q.x - o.x, q.z - o.z) < POOL_R + 0.2 && Math.abs(q.y - o.y) < 1.5) this.alight(q, o.mine);
        }
      } else if (p.vehicle && !p.vehicle.wreck && p.vehicle.health >= 20 && Math.hypot(p.vehicle.x - o.x, p.vehicle.z - o.z) - p.vehicle.hw < POOL_R) {
        // A guest's own car parked in somebody's pool: it is this browser's to cook.
        p.vehicle.health = Math.max(20, p.vehicle.health - POOL_CAR_DPS * 0.25);
        if (p.vehicle.health <= 20) {
          const fd = g.systems.find((s) => (s as { tag?: string }).tag === 'fire') as { ignite?(v: Vehicle, why: string): boolean } | undefined;
          fd?.ignite?.(p.vehicle, 'heat');
        }
      }
      // Her own self, on foot, wherever the pool came from.
      if (!p.seated && p.health > 0 && !kid.on && Math.hypot(p.x - o.x, p.z - o.z) < POOL_R + 0.1 && Math.abs(p.person.y - o.y) < 1.2) this.alightPlayer();
    }
  }

  // ── People on fire ─────────────────────────────────────────────────────────

  /** Set somebody (not the player) alight. mine: it was her doing (the crime is hers). */
  alight(q: Person, mine: boolean): void {
    if (kid.on || q.pose === 'swim') return;
    const b = this.burners.find((o) => o.p === q);
    if (b) { b.t = Math.max(b.t, BURN_T * 0.75); return; }
    if (this.burners.length >= MAX_BURNERS) return;
    this.burners.push({ p: q, t: BURN_T * (0.85 + this.rng.next() * 0.3), fire: this.takeFire(q.x, q.y + 1, q.z, 0.42, 2), player: false, tick: 0, mine, panicT: 0.9, fx: q.x, fz: q.z, cloak: this.cloak() });
    this.stats.peopleLit++;
    setFlail(q, 1);
    this.w.peds?.panic(q, q.x - Math.sin(q.h) * 0.5, q.z - Math.cos(q.h) * 0.5, 4);
    if (mine) this.w.crimeAt('shotPerson', q.x, q.z, 1);
  }

  /** Set the player alight (or keep her burning). */
  alightPlayer(): void {
    const g = this.game, p = g.player;
    if (kid.on || p.swimming || p.health <= 0) return;
    const b = this.burners.find((o) => o.player);
    if (b) { b.t = Math.max(b.t, BURN_T * 0.7); return; }
    this.burners.push({ p: p.person, t: BURN_T * 0.8, fire: this.takeFire(p.x, p.person.y + 1, p.z, 0.42, 1), player: true, tick: 0, mine: false, panicT: 0, fx: 0, fz: 0, cloak: this.cloak() });
    this.stats.playerLit++;
    setFlail(p.person, 1);
    g.hud.toast(this.rng.pick([
      'You are on fire. Stop, drop and roll (Jump), or find some water. Mostly, stop being on fire.',
      'You are currently on fire. This is a phase. Jump to roll, or get in the sea.',
    ]), 5);
  }

  /** Is she alight? (The tests and the HUD.) */
  get playerBurning(): boolean { return this.burners.some((o) => o.player); }

  private extinguishPlayer(say: boolean): void {
    const i = this.burners.findIndex((o) => o.player);
    if (i < 0) return;
    const b = this.burners[i];
    b.fire?.stop(); b.cloak.visible = false; setFlail(b.p, 0); this.burners.splice(i, 1);
    this.stats.putOut++;
    if (say) this.game.hud.toast(this.rng.pick(['You are no longer on fire. Put that on your résumé.', 'Fire: out. Eyebrows: under review.']), 4);
  }

  private burnPeople(dt: number): void {
    const g = this.game, p = g.player, fx = g.fx.emitters, rain = g.sky.weather === 'rain' || g.sky.weather === 'snow';
    let tint = 0;
    for (let i = this.burners.length - 1; i >= 0; i--) {
      const b = this.burners[i], q = b.p;
      b.t -= dt * (rain ? 1.6 : 1);
      if (b.player) {
        tint = 1;
        const mode = (p as unknown as { mode: string }).mode;
        const rolling = p.ragdolled || mode === 'tumble';
        if (rolling) b.t -= dt * 3.5;
        // Jump: drop and roll.
        const jump = g.input.down('jump');
        if (jump && !this.jumpWas && p.canFight && !p.seated) {
          const s = Math.sin(q.h), c = Math.cos(q.h);
          p.knockDown(s * 3.4, c * 3.4, 1.4);
        }
        this.jumpWas = jump;
        if (p.swimming || waterLevelAt(p.x, p.z) > q.y + 0.4) { fx.splash(p.x, p.z, false); this.extinguishPlayer(true); continue; }
        if (p.health <= 0 || p.seated && b.t < BURN_T * 0.5) { this.extinguishPlayer(false); continue; }
        if ((b.tick -= dt) <= 0) { b.tick = 0.5; p.hurt(PLAYER_DPS * 0.5, null); }
        if (b.t <= 0) { this.extinguishPlayer(true); continue; }
        setFlail(q, rolling ? 0 : 1);
      } else {
        const gone = !q.visible || q.occupant;
        const inWater = q.pose === 'swim' || waterLevelAt(q.x, q.z) > q.y + 0.3;
        // On the ground: rolling, which puts it out fast.
        if (q.pose === 'down') b.t = Math.min(b.t, 1.5) - dt * 1.5;
        if (gone || inWater || b.t <= 0 || q.health <= 0) {
          if (inWater && !gone) fx.splash(q.x, q.z, false);
          b.fire?.stop(); b.cloak.visible = false; setFlail(q, 0); this.burners.splice(i, 1); this.stats.putOut++;
          continue;
        }
        if (q.pose !== 'down') {
          // Burning: health away, and running, arms going.
          const walker = this.w.isWalker(q);
          if (walker) {
            q.health -= PERSON_DPS * dt;
            if (q.health <= 0) {
              q.health = 1;
              const down = this.w.hurtPerson(q, 5, Math.sin(q.h), Math.cos(q.h), false, 0.6);
              if (b.mine) this.w.crimeAt(down ? 'personDown' : 'shotPerson', q.x, q.z, down ? 1.5 : 1);
            }
            // Away from where it caught them, and on: they keep running while it burns.
            if ((b.panicT -= dt) <= 0) { b.panicT = 1.2; this.w.peds?.panic(q, b.fx, b.fz, 2); }
          } else if ((b.tick -= dt) <= 0) {
            // An officer (somebody else's cast): their owner hears of the hurt and decides.
            b.tick = 0.6;
            this.w.hurtPerson(q, PERSON_DPS * 0.6, Math.sin(q.h), Math.cos(q.h), false, 0.3);
          }
        }
        setFlail(q, q.pose === 'down' ? 0 : 1);
      }
      const f = b.fire, H = q.look?.height ?? 1, down = q.pose === 'down' || (b.player && p.ragdolled), heat = clamp01(0.35 + b.t / 3);
      if (f) {
        f.x = q.x; f.z = q.z; f.y = q.y + (down ? 0.2 : 0.75 * H);
        f.scale = (down ? 0.3 : 0.34) * heat;
      }
      // The flames on the body itself: with it wherever it runs, lying flat along it when it is down.
      const cl = b.cloak, t = g.time;
      // A hand's width toward the camera, so the body does not hide the flames that are on it.
      const cam = g.camera.position, cx = cam.x - q.x, cz = cam.z - q.z, cd = Math.hypot(cx, cz) || 1;
      cl.position.set(q.x + (cx / cd) * 0.24, q.y, q.z + (cz / cd) * 0.24);
      cl.rotation.set(down ? -Math.PI / 2 : 0, q.h, 0, 'YXZ');
      cl.scale.setScalar(H);
      for (let j = 0; j < cl.children.length; j++) {
        const sp = cl.children[j] as THREE.Sprite, k = sp.userData.k as number, ph = j * 2.3 + b.fx;
        const fl = 0.75 + 0.18 * Math.sin(t * 15 + ph) + 0.12 * Math.sin(t * 27 + ph * 1.7);
        sp.scale.set(0.42 * k * heat, 0.85 * k * fl * heat, 1);
      }
    }
    if (this.tint) {
      const o = tint ? 0.55 + 0.25 * Math.sin(g.time * 14) * Math.sin(g.time * 3.1) : 0;
      if (Math.abs(+this.tint.style.opacity - o) > 0.03) this.tint.style.opacity = o.toFixed(2);
    }
  }

  /** For the tests. */
  info(): { flights: { x: number; y: number; z: number; mine: boolean }[]; pools: { x: number; z: number; life: number; dud: boolean; fires: number; from: number }[]; burners: { player: boolean; t: number; health: number; pose: string }[]; held: boolean; heldLit: boolean; stats: Molotovs['stats'] } {
    const r = (v: number): number => +v.toFixed(2);
    return {
      flights: this.flights.filter((f) => f.live).map((f) => ({ x: r(f.x), y: r(f.y), z: r(f.z), mine: f.mine })),
      pools: this.pools.map((o) => ({ x: r(o.x), z: r(o.z), life: r(o.life), dud: o.dud, fires: o.fires.length, from: o.from })),
      burners: this.burners.map((b) => ({ player: b.player, t: r(b.t), health: r(b.p.health), pose: b.p.pose })),
      held: this.held.visible, heldLit: this.held.visible && (this.held.userData.flame as THREE.Sprite).visible, stats: { ...this.stats },
    };
  }
}
