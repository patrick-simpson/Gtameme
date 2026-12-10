// The flamethrower, "Patio Heater" (Dec 9, fire part two, unit 4).
//
// ent/weapons.ts owns it as weapon slot 6 ('flamer', appended last so slots 0..5 keep their numbers on the wire) and
// hands this module the trigger. Everything else lives here:
//  - THE MODEL. Made in Blender (tools/blender/flamer.py -> public/models/flamer.glb, two nodes): the wand (rear grip,
//    safety-yellow valve body, ribbed heat shroud with hazard bands, brass nozzle, the pilot igniter under it) and the
//    back pack (two red fuel cylinders, a blue-grey propellant bottle, manifold, gauge, straps). While it is the weapon in
//    her hand the pack rides on her back (character.ts's chest frame) and a hose, drawn here, runs from the pack to the
//    wand. The pilot burns at the nozzle all the while: a small flickering flame with a blue root.
//  - THE STREAM. Held fire: tongues of the photographic flame sheet (fx/particles.ts jet) leave the nozzle at STREAM_V,
//    fall by STREAM_G (a slight arc), spread and grow as they go, about RANGE metres. The arc is traced every frame with
//    the rounds' own trace (walls, ground, sea, cars, people): the stream stops at what it meets, splashes there, and
//    the tongues live only as long as it takes them to reach it. Out in the open its end rolls into smoke. A pooled
//    fire light (one of particles.ts's fire handles) burns at the end, and burning drips fall out of it; where the stream
//    lands on the ground it leaves small brief fires (PUDDLE_*), counted against the fire cap.
//  - WHAT IT LIGHTS. A car in the stream heats fast (CAR_DPS: a full-health car catches in about 2.5 s, by the fire
//    department's own rules); people in it catch at once (ent/molotov.ts's burners: they run and flail); bins, benches,
//    news boxes and dry grass where it lands catch (sim/fire.ts igniteAt). Fuel: FUEL_RATE of the 100 in a tank a second,
//    20 s a tank; "reloading" is swapping the tank.
//  - CRIME. 'arson' where it lands, every ARSON_T s while it burns something; setting somebody alight is 'shotPerson'.
//  - MULTIPLAYER. The stream is never sent as particles: a Flame event (net/protocol.ts) says on/off and where it is
//    aimed, at most AIM_HZ times a second while held. Every browser draws every stream itself, from the shooter's body as
//    it is shown there. Each browser takes what a stream does to its own player and its own car; the town's host (or a
//    lone browser) alone lights the town's cars, props and people.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/game';
import type { Person, Vehicle } from '../core/api';
import type { FireHandle } from '../fx/particles';
import type { Weapons } from './weapons';
import { fireCapFull, igniteAt, setExtraFires } from '../sim/fire';
import { groundAt } from '../world/plan';
import { waterLevelAt } from '../world/mainland';
import { setChestHook } from './character';
import { assets } from '../core/assets';
import { RNG, clamp01 } from '../core/util';
import { kid } from '../core/kid';

/** Nozzle speed (m/s), the arc's fall (m/s²), seconds a tongue flies at most: RANGE = about STREAM_V * STREAM_T. */
export const STREAM_V = 15.5, STREAM_G = 3.2, STREAM_T = 0.54;
export const RANGE = 8;
/** Fuel a second (a tank is 100). */
export const FUEL_RATE = 5;
/** Health a second a car in the stream loses (it is alight at 20: about 2.5 s from full). */
export const CAR_DPS = 32;
/** Hand to nozzle (m): the wand's length in the file. */
export const WAND_LEN = 0.676;
/** Small brief fires where the stream lands: most at once, seconds each, metres apart. */
const PUDDLE_MAX = 2, PUDDLE_LIFE = 2.6, PUDDLE_GAP = 1.2;
/** Tongues a second (high; a phone gets ~40 %), and the most of them alive per stream. */
const JET_RATE = 120, JET_CAP = 72;
/** Aim updates sent a second while held; a stream not heard of for STALE_MS is put out. */
export const AIM_HZ = 5;
const STALE_MS = 1500;
const ARSON_T = 1.5;
/** Where the hose meets each half (game frame of the file: tools/blender/flamer.py HOSE_WAND, HOSE_TANK) and the pilot. */
const HOSE_WAND = new THREE.Vector3(0, -0.085, -0.2), HOSE_TANK = new THREE.Vector3(-0.12, -0.43, -0.07);
const PILOT = new THREE.Vector3(0, -0.05, 0.69);
const HOSE_SEG = 14, HOSE_RAD = 6;
// What weapons.ts's trace met (its own numbering).
const NONE = 0, WATER = 3, CAR = 4, BODY = 5;

interface Stream {
  /** 0 = this player's own; else the other player's number in town. */
  from: number;
  on: boolean;
  /** Nozzle and unit direction (this frame). */
  ox: number; oy: number; oz: number; dx: number; dy: number; dz: number;
  /** Remote: the point aimed at, and when last heard (performance.now ms). */
  tx: number; ty: number; tz: number; heard: number;
  /** The end: seconds of flight to it, where it is, what it met. */
  endT: number; ex: number; ey: number; ez: number; kind: number; car: Vehicle | null; body: Person | null;
  acc: number; smokeAcc: number; dripAcc: number; tick: number; arsonT: number; puddleT: number; igT: number;
  light: FireHandle | null;
  body0: Person | null;
}
interface Puddle { x: number; y: number; z: number; life: number; fire: FireHandle | null }

// ── The model ────────────────────────────────────────────────────────────────

let model: { wand: THREE.Object3D; tank: THREE.Object3D } | null = null;
let loading: Promise<void> | null = null;
const waiting: ((m: NonNullable<typeof model>) => void)[] = [];

/** Load public/models/flamer.glb once; every holder gets clones when it arrives (a box stand-in if it is missing). */
function whenModel(fn: (m: NonNullable<typeof model>) => void): void {
  if (model) { fn(model); return; }
  waiting.push(fn);
  if (loading) return;
  loading = (async () => {
    let wand: THREE.Object3D | null = null, tank: THREE.Object3D | null = null;
    try {
      const buf = await assets.bytes('models/flamer.glb');
      if (buf && buf.byteLength > 20 && new DataView(buf).getUint32(0, true) === 0x46546c67) {
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        wand = gltf.scene.getObjectByName('flamer_wand') ?? null;
        tank = gltf.scene.getObjectByName('flamer_tank') ?? null;
      }
    } catch (e) { console.warn('models/flamer.glb did not load; the flamethrower is a stand-in', e); }
    if (!wand || !tank) {
      const m = new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.5 }), r = new THREE.MeshStandardMaterial({ color: 0xa83020, roughness: 0.45 });
      wand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, WAND_LEN).translate(0, 0, WAND_LEN / 2), m);
      tank = new THREE.Group();
      for (const x of [-0.1, 0.1]) tank.add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.6, 12).translate(x, -0.06, -0.135), r));
    }
    for (const o of [wand, tank]) {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    }
    model = { wand, tank };
    for (const f of waiting.splice(0)) f(model);
  })();
}

/** The wand as the other players are shown it in a hand: weapons.ts's convention, along +Z from the hand. */
export function makeFlamerGun(): THREE.Group {
  const g = new THREE.Group();
  whenModel((m) => g.add(m.wand.clone()));
  g.visible = false;
  return g;
}

let pilotMat: THREE.SpriteMaterial | null = null;
/** The pilot's flame: a small teardrop, blue at the root, yellow, orange tip; drawn additive. */
function pilotMaterial(): THREE.SpriteMaterial {
  if (pilotMat) return pilotMat;
  const cv = document.createElement('canvas');
  cv.width = 32; cv.height = 64;
  const c = cv.getContext('2d')!, img = c.createImageData(32, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 32; x++) {
    const v = 1 - y / 64, u = (x - 15.5) / 16;
    const w = 0.15 + 0.55 * Math.pow(Math.max(0, 1 - v), 0.7) * Math.min(1, v * 6);
    const d = Math.abs(u) / Math.max(0.05, w), a = Math.max(0, 1 - d * d) * Math.min(1, v * 10) * Math.pow(Math.max(0, 1 - v), 0.7);
    const blue = Math.max(0, 1 - v * 5), hot = Math.max(0, 1 - Math.abs(v - 0.3) * 3);
    const i = (y * 32 + x) * 4;
    img.data[i] = Math.round(255 * (1 - blue * 0.75)); img.data[i + 1] = Math.round((110 + 140 * hot) * (1 - blue * 0.3)); img.data[i + 2] = Math.round(30 + 225 * blue + 80 * hot * hot);
    img.data[i + 3] = Math.round(255 * a);
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return (pilotMat = new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
}

// ── The system ───────────────────────────────────────────────────────────────

export class Flamer {
  /** Counters for the tests. */
  readonly stats = {
    burnS: 0, tongues: 0, hitWall: 0, hitCar: 0, hitBody: 0, hitGround: 0, open: 0, carsLit: 0, peopleLit: 0, playerLit: 0,
    ignites: 0, puddles: 0, puddleDuds: 0, crimes: 0, sent: 0, heard: 0, remoteOn: 0, maxLive: 0,
    lastEnd: 0, lastKind: 0, lastX: 0, lastY: 0, lastZ: 0,
  };
  readonly streams: Stream[] = [];
  readonly puddles: Puddle[] = [];
  /** The wand in her hand, the pack on her back, the hose between them, the pilot's flame. */
  private readonly wand = new THREE.Group();
  private readonly tank = new THREE.Group();
  private readonly hose: THREE.Mesh;
  private readonly pilot: THREE.Sprite;
  private readonly hosePos: Float32Array;
  private readonly mine: Stream;
  private readonly rng = new RNG(6619);
  private readonly v3 = new THREE.Vector3();
  private readonly v4 = new THREE.Vector3();
  private readonly chest = new THREE.Matrix4();
  private chestAt = -1e9;
  private sentAt = 0; private sentOn = false; private sx = 0; private sy = 0; private sz = 0;
  private readonly low: boolean;
  /** Is the pack on her back this frame (the tests). */
  shown = false;

  constructor(private readonly game: Game, private readonly w: Weapons) {
    this.low = game.quality.name === 'low';
    this.wand.visible = false; this.tank.visible = false;
    this.pilot = new THREE.Sprite(pilotMaterial());
    this.pilot.center.set(0.5, 0.15);
    this.pilot.position.copy(PILOT);
    this.wand.add(this.pilot);
    game.scene.add(this.wand, this.tank);
    // The hose: a tube whose vertices are rewritten each frame it is shown (no new geometry).
    const n = (HOSE_SEG + 1) * HOSE_RAD;
    this.hosePos = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.hosePos, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < HOSE_SEG; i++) for (let k = 0; k < HOSE_RAD; k++) {
      const a = i * HOSE_RAD + k, b = i * HOSE_RAD + (k + 1) % HOSE_RAD, c = a + HOSE_RAD, d = b + HOSE_RAD;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    this.hose = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.7, metalness: 0 }));
    this.hose.frustumCulled = false; this.hose.visible = false; this.hose.castShadow = true;
    game.scene.add(this.hose);
    whenModel((m) => { this.wand.add(m.wand.clone()); this.tank.add(m.tank.clone()); });
    this.mine = this.newStream(0);
    this.streams.push(this.mine);
    setExtraFires(() => (this.puddles.length > 0 ? 1 : 0), 'flamer');
    // Her chest, as the skinned figure is posed (the pack rides on it).
    setChestHook((p, m) => { if (p === game.player.person) { this.chest.fromArray(m as unknown as number[]); this.chestAt = game.time; } });
  }

  private newStream(from: number): Stream {
    return {
      from, on: false, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1, tx: 0, ty: 0, tz: 0, heard: 0,
      endT: 0, ex: 0, ey: 0, ez: 0, kind: NONE, car: null, body: null, acc: 0, smokeAcc: 0, dripAcc: 0, tick: 0, arsonT: 0, puddleT: 0, igT: 0, light: null, body0: null,
    };
  }

  /** Is this browser the one that lights the town's cars, props and people? (Alone, or the town's host.) */
  private townMine(): boolean { const n = this.w.net; return !n || n.hostsTown(); }

  // ── In her hands ───────────────────────────────────────────────────────────

  /**
   * weapons.ts, every frame: the wand shown with its grip at (x, y, z) pointing (dx, dy, dz), heading h; the pack on her
   * back while `pack`. Not shown: everything put away.
   */
  hold(shown: boolean, pack: boolean, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const g = this.game, per = g.player.person;
    this.wand.visible = shown;
    this.shown = pack;
    this.tank.visible = pack;
    this.hose.visible = shown && pack;
    if (!shown && !pack) return;
    if (shown) {
      this.wand.position.set(x, y, z);
      this.v3.set(x + dx, y + dy, z + dz);
      this.wand.lookAt(this.v3);
      // The pilot: breathes and licks, a little taller while the trigger is held.
      const t = g.time, k = 0.8 + 0.14 * Math.sin(t * 19) + 0.1 * Math.sin(t * 31.7) + 0.08 * Math.sin(t * 7.3);
      this.pilot.scale.set(0.036 * (0.9 + 0.12 * Math.sin(t * 27)), 0.08 * k * (this.mine.on ? 0.6 : 1), 1);
      this.pilot.material.rotation = 0.15 * Math.sin(t * 6.1);
    }
    if (pack) {
      // On her back: the skinned figure's chest frame if it was posed this frame, else from her feet and heading.
      const H = per.look.height;
      if (g.time - this.chestAt < 0.2 && g.time >= this.chestAt) {
        this.tank.matrixAutoUpdate = false;
        this.tank.matrix.copy(this.chest).multiply(this.v4m.makeTranslation(0, 0.05, -0.16 * per.look.build)).multiply(this.v5m.makeScale(0.88, 0.88, 0.88));
        this.tank.matrixWorldNeedsUpdate = true;
      } else {
        this.tank.matrixAutoUpdate = true;
        const s = Math.sin(per.h), c = Math.cos(per.h), bk = 0.17 * per.look.build;
        this.tank.position.set(per.x - s * bk, per.y + 1.33 * H, per.z - c * bk);
        this.tank.rotation.set(0, per.h, 0);
        this.tank.scale.setScalar(H * 0.88);
      }
    }
    if (shown && pack) this.drawHose();
  }
  private readonly v4m = new THREE.Matrix4();
  private readonly v5m = new THREE.Matrix4();

  /** The hose from the bottom of the pack to the back of the wand: a sagging curve, rebuilt into the same buffer. */
  private drawHose(): void {
    this.tank.updateMatrixWorld(); this.wand.updateMatrixWorld();
    const a = this.v3.copy(HOSE_TANK).applyMatrix4(this.tank.matrixWorld), b = this.v4.copy(HOSE_WAND).applyMatrix4(this.wand.matrixWorld);
    const P = this.hosePos, L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const sag = 0.12 + 0.2 * Math.max(0, 0.9 - L);
    let px = 0, py = 0, pz = 0, sx = 1, sy = 0, sz = 0;
    for (let i = 0; i <= HOSE_SEG; i++) {
      const t = i / HOSE_SEG;
      // Down out of the pack, a loop under, up into the wand.
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t - sag * Math.sin(Math.PI * t);
      let tx: number, ty: number, tz: number;
      if (i === 0) { const t2 = 1 / HOSE_SEG; tx = (a.x + (b.x - a.x) * t2) - x; ty = (a.y + (b.y - a.y) * t2 - sag * Math.sin(Math.PI * t2)) - y; tz = (a.z + (b.z - a.z) * t2) - z; }
      else { tx = x - px; ty = y - py; tz = z - pz; }
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // A side vector carried along (no twist).
      const d = sx * tx + sy * ty + sz * tz;
      sx -= tx * d; sy -= ty * d; sz -= tz * d;
      let sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-3) { sx = -tz; sy = 0; sz = tx; sl = Math.hypot(sx, sz) || 1; }
      sx /= sl; sy /= sl; sz /= sl;
      const ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;
      for (let k = 0; k < HOSE_RAD; k++) {
        const an = (k / HOSE_RAD) * Math.PI * 2, c = Math.cos(an) * 0.015, s = Math.sin(an) * 0.015, o = (i * HOSE_RAD + k) * 3;
        P[o] = x + sx * c + ux * s; P[o + 1] = y + sy * c + uy * s; P[o + 2] = z + sz * c + uz * s;
      }
      px = x; py = y; pz = z;
    }
    const at = this.hose.geometry.getAttribute('position') as THREE.BufferAttribute;
    at.needsUpdate = true;
    this.hose.geometry.computeVertexNormals();
  }

  /** The nozzle in the world, where the stream leaves (this frame's wand). */
  private nozzle(out: THREE.Vector3): THREE.Vector3 {
    this.wand.updateMatrixWorld();
    return out.set(0, 0.005, WAND_LEN + 0.02).applyMatrix4(this.wand.matrixWorld);
  }

  // ── The trigger ────────────────────────────────────────────────────────────

  /**
   * weapons.ts, every frame while the flamethrower is the weapon: firing (trigger held, fuel in the tank, on foot) along
   * (dx, dy, dz) from the wand's nozzle (or from (mx, my, mz) before the wand has been drawn). Returns the fuel burnt.
   */
  trigger(firing: boolean, dt: number, mx: number, my: number, mz: number, dx: number, dy: number, dz: number): number {
    const s = this.mine;
    if (!firing) { if (s.on) this.stop(s); this.send(false, 0, 0, 0); return 0; }
    // From the wand's nozzle once it is up; while it is still coming up from her hip, from where it is going (the aim's own
    // muzzle), so the first moments do not hose her own feet.
    if (!this.wand.visible || this.nozzle(this.v3).distanceTo(this.v4.set(mx, my, mz)) > 0.3) this.v3.set(mx, my, mz);
    s.ox = this.v3.x; s.oy = this.v3.y; s.oz = this.v3.z; s.dx = dx; s.dy = dy; s.dz = dz;
    if (!s.on) { s.on = true; s.acc = 0; s.tick = 0; s.arsonT = 0; }
    this.stats.burnS += dt;
    // Tell the others where it points: the spot RANGE out along the aim.
    this.send(true, s.ox + dx * RANGE, s.oy + dy * RANGE, s.oz + dz * RANGE);
    return FUEL_RATE * dt;
  }

  /** Put it out (her trigger let go; or another player's, or not heard of for a while). */
  private stop(s: Stream): void {
    s.on = false;
    if (s.light) { s.light.stop(); s.light = null; }
  }

  private send(on: boolean, x: number, y: number, z: number): void {
    const net = this.w.net;
    if (!net?.flame) { this.sentOn = false; return; }
    const now = performance.now();
    if (!on) { if (this.sentOn) { net.flame(false, this.sx, this.sy, this.sz); this.sentOn = false; this.stats.sent++; } return; }
    const moved = Math.hypot(x - this.sx, y - this.sy, z - this.sz);
    if (this.sentOn && (now - this.sentAt < 1000 / AIM_HZ || moved < 0.4) && now - this.sentAt < 700) return;
    net.flame(true, x, y, z);
    this.sentOn = true; this.sentAt = now; this.sx = x; this.sy = y; this.sz = z;
    this.stats.sent++;
  }

  /** Multiplayer (net/fight.ts): another player's Flame event. body: their body as shown here (the stream leaves it). */
  remote(from: number, on: boolean, x: number, y: number, z: number, body: Person | null): void {
    this.stats.heard++;
    let s = this.streams.find((o) => o.from === from);
    if (!on) { if (s?.on) this.stop(s); return; }
    if (!s) { if (this.streams.length >= 8) return; this.streams.push(s = this.newStream(from)); }
    if (!s.on) { s.on = true; s.acc = 0; s.tick = 0; this.stats.remoteOn++; }
    s.tx = x; s.ty = y; s.tz = z; s.heard = performance.now(); s.body0 = body;
  }

  /** Somebody left town: their stream goes out. */
  dropped(from: number): void { const s = this.streams.find((o) => o.from === from); if (s?.on) this.stop(s); }

  // ── The frame ──────────────────────────────────────────────────────────────

  update(dt: number): void {
    const g = this.game;
    if (g.state !== 'play' && g.state !== 'paused') { for (const s of this.streams) if (s.on) this.stop(s); }
    if (g.state !== 'play') return;
    const now = performance.now();
    for (const s of this.streams) {
      if (!s.on) continue;
      if (s.from !== 0) {
        const b = s.body0;
        if (now - s.heard > STALE_MS || !b || !b.visible || b.pose === 'down' || b.pose === 'swim') { this.stop(s); continue; }
        // From their shoulder an arm's and a wand's length toward the point they aim at (as fight.ts holds their weapon).
        const H = b.look.height, c = Math.cos(b.h), sn = Math.sin(b.h);
        const sx = b.x - c * 0.17, sy = b.y + 1.4 * H, sz = b.z + sn * 0.17;
        let dx = s.tx - sx, dy = s.ty - sy, dz = s.tz - sz;
        const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
        const reach = 0.5 * H + WAND_LEN;
        s.ox = sx + dx * reach; s.oy = sy + dy * reach; s.oz = sz + dz * reach; s.dx = dx; s.dy = dy; s.dz = dz;
      }
      this.traceStream(s);
      this.draw(s, dt);
      this.burn(s, dt);
    }
    this.runPuddles(dt);
  }

  /** Follow the arc from the nozzle until it meets something or its flight is over: s.endT, the end point, what it met. */
  private traceStream(s: Stream): void {
    const w = this.w, h = w.lastHit, N = 6, skip = s.from === 0 ? this.game.player.seated : null;
    let x = s.ox, y = s.oy, z = s.oz;
    s.kind = NONE; s.car = null; s.body = null; s.endT = STREAM_T;
    for (let i = 0; i < N; i++) {
      const t1 = (STREAM_T * (i + 1)) / N;
      const nx = s.ox + s.dx * STREAM_V * t1, ny = s.oy + s.dy * STREAM_V * t1 - 0.5 * STREAM_G * t1 * t1, nz = s.oz + s.dz * STREAM_V * t1;
      let ddx = nx - x, ddy = ny - y, ddz = nz - z;
      const len = Math.hypot(ddx, ddy, ddz) || 1e-6;
      ddx /= len; ddy /= len; ddz /= len;
      // (Somebody else's stream does not stop at the one firing it: that body is skipped by starting past it.)
      const t = w.traceFrom(x, y, z, ddx, ddy, ddz, len, skip);
      if (h.kind !== NONE && !(h.body && h.body === s.body0)) {
        s.kind = h.kind; s.car = h.car; s.body = h.body;
        x += ddx * t; y += ddy * t; z += ddz * t;
        s.endT = (STREAM_T * i) / N + (t / len) * (STREAM_T / N);
        break;
      }
      x = nx; y = ny; z = nz;
    }
    s.ex = x; s.ey = y; s.ez = z;
    if (s.from === 0) { const st = this.stats; st.lastEnd = +s.endT.toFixed(3); st.lastKind = s.kind; st.lastX = x; st.lastY = y; st.lastZ = z; }
  }

  /** The tongues of flame along the arc, the splash or the smoke at its end, drips, and the light. */
  private draw(s: Stream, dt: number): void {
    const g = this.game, fx = g.fx.emitters, cam = g.camera.position, st = this.stats;
    const far = Math.hypot(s.ox - cam.x, s.oz - cam.z);
    const hitSome = s.kind !== NONE;
    // The light at the end (a fire handle: pooled firelight, ground glow, a few flames of its own where it lands).
    if (!s.light && fx.fireFree() > 2) s.light = fx.fire(s.ex, s.ey, s.ez, 0.3);
    if (s.light) {
      const L = s.light;
      // Nearer the middle of the stream when it flies free (the end itself is smoke).
      const k = hitSome ? 0.92 : 0.7;
      L.x = s.ox + (s.ex - s.ox) * k; L.z = s.oz + (s.ez - s.oz) * k; L.y = s.oy + (s.ey - s.oy) * k - (hitSome ? 0.3 : 0.5);
      L.scale = hitSome ? 0.6 : 0.5;
    }
    if (far > 220) return;
    const lod = this.low ? 0.4 : far < 60 ? 1 : 0.55;
    s.acc += dt * JET_RATE * lod;
    const life = s.endT + (hitSome ? 0.03 : 0), cap = Math.round(JET_CAP * lod);
    // The most alive at once: rate times life.
    const live = Math.min(cap, Math.round(JET_RATE * lod * life));
    if (live > st.maxLive) st.maxLive = live;
    if (s.acc > cap) s.acc = cap;
    const fl = Math.max(groundAt(s.ex, s.ez), waterLevelAt(s.ex, s.ez)) - 0.1;
    // Square to the stream, to spread it.
    let rx = s.dz, rz = -s.dx;
    const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    const ux = -rz * s.dy, uy = rz * s.dx - rx * s.dz, uz = rx * s.dy;
    const rng = this.rng;
    // The stream's way across the screen, so each tongue lies along it with its tip forward.
    const cm = g.camera, pa = this.v3.set(s.ox, s.oy, s.oz).project(cm), pb = this.v4.set(s.ox + s.dx * 3, s.oy + s.dy * 3, s.oz + s.dz * 3).project(cm);
    const asp = g.renderer.domElement.width / Math.max(1, g.renderer.domElement.height);
    const rot = pa.z < 1 && pb.z < 1 ? Math.atan2(-(pb.x - pa.x) * asp, pb.y - pa.y) : 0;
    while (s.acc >= 1) {
      s.acc -= 1;
      // Each tongue left the nozzle a moment ago (between frames), so the stream is continuous, not in steps.
      const a = (rng.next() * 2 - 1) * 1.1, b = (rng.next() * 2 - 1) * 1.1, sp = STREAM_V * (0.93 + rng.next() * 0.12);
      const vx = s.dx * sp + rx * a + ux * b, vy = s.dy * sp + uy * b, vz = s.dz * sp + rz * a + uz * b;
      const t0 = rng.next() * dt, lt = Math.max(0.04, life - t0 * 0.5);
      const hot = 1.15 + rng.next() * 0.45;
      fx.jet(s.ox + vx * t0, s.oy + vy * t0 - 0.5 * STREAM_G * t0 * t0, s.oz + vz * t0, vx, vy, vz, lt, 0.16 + rng.next() * 0.08, (0.55 + 1.05 * (life / STREAM_T)) * (0.8 + rng.next() * 0.4), hot, STREAM_G, fl, rot);
      st.tongues++;
    }
    // The root: a hot, short white-yellow core right at the nozzle.
    if (rng.next() < 0.8) fx.jet(s.ox, s.oy, s.oz, s.dx * STREAM_V, s.dy * STREAM_V, s.dz * STREAM_V, 0.1, 0.07, 0.32, 2.2, 0, fl, rot);
    // The end: splashing against what it met, or rolling into smoke in the open.
    s.smokeAcc += dt * (this.low ? 5 : 11) * (far < 120 ? 1 : 0.5);
    while (s.smokeAcc >= 1) {
      s.smokeAcc -= 1;
      const j = 0.4;
      if (hitSome) {
        // Fuel thrown back off the surface and burning: a few short tongues out sideways.
        const a = rng.next() * Math.PI * 2, sp = 2 + rng.next() * 3;
        fx.jet(s.ex - s.dx * 0.2, s.ey + 0.1, s.ez - s.dz * 0.2, Math.cos(a) * sp - s.dx * 1.5, 1 + rng.next() * 1.5, Math.sin(a) * sp - s.dz * 1.5, 0.3 + rng.next() * 0.2, 0.4, 1.1, 1, -2, fl);
      }
      fx.jetSmoke(s.ex + (rng.next() - 0.5) * j, s.ey + 0.2 + rng.next() * 0.3, s.ez + (rng.next() - 0.5) * j, s.dx * (hitSome ? 0.3 : 2), 0.8 + rng.next() * 0.6, s.dz * (hitSome ? 0.3 : 2), hitSome ? 0.7 : 0.9);
    }
    // Burning drips falling out of the stream.
    s.dripAcc += dt * (this.low ? 4 : 9);
    while (s.dripAcc >= 1) {
      s.dripAcc -= 1;
      const t = (0.25 + rng.next() * 0.7) * s.endT;
      const x = s.ox + s.dx * STREAM_V * t, y = s.oy + s.dy * STREAM_V * t - 0.5 * STREAM_G * t * t, z = s.oz + s.dz * STREAM_V * t;
      fx.drip(x, y, z, s.dx * STREAM_V * 0.25, s.dy * STREAM_V * 0.25 - STREAM_G * t, s.dz * STREAM_V * 0.25, Math.max(groundAt(x, z), waterLevelAt(x, z)) + 0.02);
    }
  }

  /** What it lights: cars heating, people catching, props and grass, the brief fires where it lands; the crime. */
  private burn(s: Stream, dt: number): void {
    const g = this.game, p = g.player, w = this.w, town = this.townMine(), mine = s.from === 0, st = this.stats;
    if ((s.tick -= dt) > 0) return;
    const T = 0.1;
    s.tick = T;
    if (kid.on) return;
    let lit = false;
    // The arc, sampled: the end and three points along it (a car or a body it passes beside, not only the one it met).
    const fd = g.systems.find((q) => (q as { tag?: string }).tag === 'fire') as { ignite?(v: Vehicle, why: string): boolean } | undefined;
    const heat = (v: Vehicle): void => {
      if (v.wreck || v.sunk || v.shared || v.health < 20 || (v as { puppet?: boolean }).puppet) return;
      if (!town && v !== p.vehicle) return;
      if (mine) w.blameMine(v);
      v.health = Math.max(19.5, v.health - CAR_DPS * T);
      if (v.health < 20.5) { v.health = 20; if (fd?.ignite?.(v, 'heat')) st.carsLit++; }
      lit = true;
    };
    if (s.kind === CAR && s.car) { heat(s.car); if (mine) st.hitCar++; }
    else if (s.kind === BODY && mine) st.hitBody++;
    else if (s.kind === NONE && mine) st.open++;
    else if (s.kind === 1 && mine) st.hitWall++;
    else if (mine) st.hitGround++;
    const seen = new Set<Vehicle>();
    if (s.car) seen.add(s.car);
    for (let k = 1; k <= 4; k++) {
      const t = (s.endT * k) / 4;
      const x = s.ox + s.dx * STREAM_V * t, y = s.oy + s.dy * STREAM_V * t - 0.5 * STREAM_G * t * t, z = s.oz + s.dz * STREAM_V * t;
      const spread = 0.35 + 0.5 * (t / STREAM_T);
      // Cars it brushes past.
      for (const v of g.vehicles.list) {
        if (seen.has(v)) continue;
        const dx = x - v.x, dz = z - v.z;
        if (Math.abs(dx) > 7 || Math.abs(dz) > 7 || y < v.y - 0.3 || y > v.y + v.spec.height + 0.3) continue;
        const sn = Math.sin(v.h), c = Math.cos(v.h);
        if (Math.abs(dx * sn + dz * c) > v.hl + spread || Math.abs(-dx * c + dz * sn) > v.hw + spread) continue;
        seen.add(v); heat(v);
      }
      // People: anybody standing in it (the town's, if this is the host's to light; this player herself, if it is not hers).
      for (const q of g.people.list) {
        if (!q.visible || q.occupant || q.pose === 'down' || q.pose === 'swim' || q === s.body0) continue;
        if (Math.abs(q.x - x) > spread + 0.3 || Math.abs(q.z - z) > spread + 0.3 || y < q.y - 0.3 || y > q.y + 1.9 * q.look.height) continue;
        if (q === p.person) {
          if (!mine && !p.seated && p.health > 0) { if (!w.molotov.playerBurning) st.playerLit++; w.molotov.alightPlayer(); }
          continue;
        }
        if (!town || w.net?.isPlayer(q)) continue;
        if (!w.molotov.burners.some((b) => b.p === q)) st.peopleLit++;
        w.molotov.alight(q, mine);
        lit = true;
      }
    }
    // Where it lands: bins, benches, news boxes and grass (four times a second), and the brief fires.
    const gy = groundAt(s.ex, s.ez), onGround = s.ey - gy < 1.3 && gy > waterLevelAt(s.ex, s.ez) - 0.05 && s.kind !== WATER;
    if (onGround && town && (s.igT -= T) <= 0) {
      s.igT = 0.25;
      if (igniteAt(s.ex, s.ez, 1.1, { grass: true }) > 0) { st.ignites++; lit = true; } }
    if (onGround && (s.puddleT -= T) <= 0) {
      s.puddleT = 0.45;
      const near = this.puddles.some((o) => Math.hypot(o.x - s.ex, o.z - s.ez) < PUDDLE_GAP);
      if (!near) {
        if (fireCapFull() && !this.puddles.length) st.puddleDuds++;
        else {
          if (this.puddles.length >= PUDDLE_MAX) { const o = this.puddles.shift()!; o.fire?.stop(); }
          const fe = g.fx.emitters, f = fe.fireFree() > 3 ? fe.fire(s.ex, gy + 0.05, s.ez, 0.32) : null;
          this.puddles.push({ x: s.ex, y: gy, z: s.ez, life: PUDDLE_LIFE * (0.85 + this.rng.next() * 0.3), fire: f });
          st.puddles++;
        }
      }
    }
    // The crime: arson where it burns something (or the street), every ARSON_T s; the sidewalk runs from it.
    if (mine) {
      s.arsonT += T;
      if (s.arsonT >= ARSON_T) {
        s.arsonT = 0;
        if (lit || onGround || s.kind === CAR) { w.crimeAt('arson', s.ex, s.ez, 1); st.crimes++; }
        w.peds?.alarm(s.ex, s.ez, 28);
      }
    }
  }

  private runPuddles(dt: number): void {
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const o = this.puddles[i];
      o.life -= dt;
      if (o.life <= 0) { o.fire?.stop(); this.puddles.splice(i, 1); continue; }
      if (o.fire) o.fire.scale = 0.32 * clamp01(o.life / 1.2);
    }
  }

  /** For the tests. */
  info(): { on: boolean; streams: { from: number; on: boolean; endT: number; kind: number; ex: number; ey: number; ez: number }[]; puddles: number; shown: boolean; wand: boolean; hose: boolean; pilot: boolean; stats: Flamer['stats'] } {
    const r = (v: number): number => +v.toFixed(2);
    return {
      on: this.mine.on,
      streams: this.streams.map((s) => ({ from: s.from, on: s.on, endT: r(s.endT), kind: s.kind, ex: r(s.ex), ey: r(s.ey), ez: r(s.ez) })),
      puddles: this.puddles.length, shown: this.shown, wand: this.wand.visible, hose: this.hose.visible, pilot: this.wand.visible && this.pilot.visible,
      stats: { ...this.stats },
    };
  }
}
