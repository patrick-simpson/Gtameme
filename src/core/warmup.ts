// Shader warm-up: compile every material's program in the background before it is first seen, instead of in the
// frame that first draws it.
//
// three compiles a program the first time a material is drawn, and on ANGLE/D3D11 (every Windows Chrome) each one
// costs 50-150 ms of the main thread. With the snow-cover term in every lit shader, the SpeedScan tower's LODs, Pardon's
// and Tepid Falls all streaming in, a drive downtown on Nov 23 met 13 new programs in one frame (1.1 s frozen) and 7 more
// a few seconds later (0.85 s), on the RTX as on the Iris Xe (scratch/perf/progs.mjs). Here, about once a second, the
// scene is scanned for materials not seen before (or changed since: needsUpdate bumps the version); the objects that
// carry them go to renderer.compileAsync, which with KHR_parallel_shader_compile compiles and links on the browser's
// own threads and only reports back when they are ready. Without that extension (some phones), it does nothing: a
// synchronous compile up front would just move the stall.
//
// The programs must match what the frame will ask for, so the compile runs with the scene's own lights, fog and
// environment, and with the render target the scene is drawn into (Post's linear target, or the screen without Post):
// tone mapping and colour space are part of a program's key.

import * as THREE from 'three';
import type { Game } from './game';

const EVERY_MS = 1000;
/** How many frames a drawOnce() stand-in stays in the scene. */
const ONCE_FRAMES = 3;

const pending: THREE.Object3D[] = [];
/**
 * Draw this object once, out of sight, a few frames from now, then take it away. A warm program is not enough on ANGLE
 * over D3D11 (every Windows Chrome): the first DRAW of a material with a given vertex layout still costs 100-300 ms of
 * the main thread, as the executable for that draw is made then. Things that first appear in the middle of play (a
 * police light bar, another player's gun, sparks) were paying that at the worst moment: in a fight, on every screen
 * that saw it (tools/net/hitlag.mjs). Give a stand-in of its own: its children are shown and never culled, and it is
 * removed afterwards. Callable before the game's ShaderWarmup exists.
 */
export function drawOnce(o: THREE.Object3D): void { pending.push(o); }

const upload: THREE.Texture[] = [];
const stand: THREE.Object3D[] = [];
let primed = false;
/**
 * Something was just built out of sight (an interior near its door, a store's stock): scan for its programs on the next
 * update instead of up to three seconds later, and send its textures to the GPU one per frame from now, so the frame
 * that first shows it does not upload them all at once (a library entry was 160-200 ms of that).
 */
export function prime(o: THREE.Object3D): void {
  primed = true;
  const keys = new Set<string>();
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material;
    if (!m) return;
    // One stand-in per material and vertex layout, drawn out of sight one a frame (see drawOnce): ANGLE makes the
    // executable for a draw at its first draw, 100-300 ms for a room's worth at once, a few ms each spread out.
    const mesh = c as THREE.Mesh;
    if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m)) {
      const k = m.uuid + ':' + variant(c);
      if (!keys.has(k)) {
        keys.add(k);
        const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
        const s = inst ? new THREE.InstancedMesh(mesh.geometry, m, 1) : new THREE.Mesh(mesh.geometry, m);
        if (inst?.instanceColor) (s as THREE.InstancedMesh).instanceColor = inst.instanceColor;
        s.castShadow = mesh.castShadow; s.renderOrder = mesh.renderOrder;
        stand.push(s);
      }
    }
    for (const x of Array.isArray(m) ? m : [m]) for (const v of Object.values(x)) if ((v as THREE.Texture)?.isTexture && !upload.includes(v as THREE.Texture)) upload.push(v as THREE.Texture);
  });
}

const staged = new Set<string>();
/**
 * Something that will be drawn for the first time in the middle of play (a car kind's draw sets, built when its file
 * arrives, are first drawn when a car of that kind first comes within a few tens of metres): give its first draw to a
 * stand-in now, one a frame, out of sight (see drawOnce). One stand-in per material, vertex layout and instancing, as
 * the first draw of each costs 100-300 ms on ANGLE, and the rest of that layout's meshes then draw at once. `soon`: ahead
 * of the others waiting (what is certain to be on screen within seconds of the game opening: the crowd).
 */
export function stage(mesh: THREE.Mesh, soon = false): void {
  const m = mesh.material;
  if (!m || Array.isArray(m)) return;
  const g = mesh.geometry;
  let lay = '';
  for (const k in g.attributes) lay += k + g.attributes[k].itemSize + ',';
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
  const key = m.uuid + '|' + lay + '|' + (inst ? 1 : 0) + (inst?.instanceColor ? 1 : 0) + (mesh.castShadow ? 1 : 0) + (mesh.receiveShadow ? 1 : 0);
  if (staged.has(key)) return;
  staged.add(key);
  // A geometry that says how many instances it draws itself (the crowd's) is drawn once, from a copy that shares its buffers.
  let sg = g;
  if ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) {
    const c = new THREE.InstancedBufferGeometry();
    c.index = g.index;
    for (const k in g.attributes) c.setAttribute(k, g.attributes[k]);
    c.instanceCount = 1;
    sg = c;
  }
  const s = inst ? new THREE.InstancedMesh(sg, m, 1) : new THREE.Mesh(sg, m);
  s.customDepthMaterial = mesh.customDepthMaterial;
  if (inst?.instanceColor) (s as THREE.InstancedMesh).instanceColor = inst.instanceColor;
  s.castShadow = mesh.castShadow; s.receiveShadow = mesh.receiveShadow; s.renderOrder = mesh.renderOrder;
  if (soon) stand.unshift(s); else stand.push(s);
}

/** What of an object goes into its program's key besides the material (three's WebGLPrograms.getParameters). */
function variant(o: THREE.Object3D): number {
  const x = o as THREE.InstancedMesh & THREE.SkinnedMesh & { isBatchedMesh?: boolean };
  const g = x.geometry as THREE.BufferGeometry | undefined, a = g?.attributes, mo = g?.morphAttributes;
  return (x.isInstancedMesh ? 1 : 0) | (x.instanceColor ? 2 : 0) | (x.isSkinnedMesh ? 4 : 0) | (x.isBatchedMesh ? 8 : 0)
    | (mo?.position ? 16 : 0) | (mo?.normal ? 32 : 0) | (mo?.color ? 64 : 0) | (a?.color ? (a.color.itemSize === 4 ? 128 : 256) : 0)
    | (a?.uv1 ? 512 : 0) | (a?.uv2 ? 1024 : 0) | (a?.uv3 ? 2048 : 0) | (a?.tangent ? 4096 : 0) | ((o as THREE.Points).isPoints ? 8192 : 0) | ((o as THREE.Sprite).isSprite ? 16384 : 0);
}

const twoPass = (m: THREE.Material): boolean => m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass;

/**
 * A see-through, double-sided, unlit material that does not write depth looks the same drawn in one pass as in three's
 * two (back faces, then front): its layers are one colour, and alpha blending of equal layers does not depend on
 * order. One pass halves its draws and stops three re-resolving its program twice per draw (the side flip bumps
 * needsUpdate). Glow beams, rings and cards are like this; lit glass keeps its two passes.
 */
function single(m: THREE.Material): void {
  if (twoPass(m) && !m.depthWrite && (m as THREE.MeshBasicMaterial).isMeshBasicMaterial) m.forceSinglePass = true;
}

export class ShaderWarmup {
  private readonly seen = new WeakMap<THREE.Material, { v: number; s: number[] }>();
  private readonly root = new THREE.Object3D();
  private readonly list: THREE.Object3D[] = [];
  private readonly ok: boolean;
  private busy = false;
  private next = 0;
  private scans = 0;
  /** For the tests: programs asked for so far, and batches sent. */
  asked = 0;
  batches = 0;
  /** Main-thread time spent here, ms. */
  ms = 0;

  constructor(private readonly game: Game) {
    let on = false;
    try { on = !!game.renderer.getContext().getExtension('KHR_parallel_shader_compile') && new URLSearchParams(location.search).get('warm') !== '0'; } catch { /* no context */ }
    this.ok = on;
  }

  /** True when no compile is in flight (a fast-travel arrival waits for it; always true where the extension is missing). */
  get idle(): boolean { return !this.busy; }

  /** Scan the scene on the next update instead of at the next second (fast travel has just moved the view). */
  flush(): void { this.next = 0; }

  private readonly once: { o: THREE.Object3D; n: number }[] = [];

  update(): void {
    // Stand-ins to draw once (drawOnce): in for ONCE_FRAMES frames, far under the town, then out.
    for (let i = this.once.length - 1; i >= 0; i--) { const e = this.once[i]; if (--e.n <= 0) { e.o.removeFromParent(); this.once.splice(i, 1); } }
    while (pending.length) {
      const o = pending.shift() as THREE.Object3D;
      o.position.set(0, -900, 0);
      o.traverse((c) => { c.visible = true; c.frustumCulled = false; });
      this.game.scene.add(o);
      this.once.push({ o, n: ONCE_FRAMES });
    }
    if (upload.length) { const tx = upload.shift() as THREE.Texture; if (tx.image && tx.version > 0 && !(tx as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) try { this.game.renderer.initTexture(tx); } catch { /* not uploadable yet */ } }
    if (stand.length) pending.push(stand.shift() as THREE.Object3D);
    if (primed) { primed = false; this.next = 0; }
    if (!this.ok || this.busy) return;
    const now = performance.now();
    if (now < this.next) return;
    // Once a second while the town streams in, then every three (a scan of the whole scene is a few ms).
    this.next = now + (this.scans++ < 60 ? EVERY_MS : 3 * EVERY_MS);
    const list = this.list;
    list.length = 0;
    const t0 = now;
    this.game.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m || !((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) return;
      // One material on a plain mesh and an instanced one, or on geometries with and without vertex alpha, needs a
      // program for each: the variants of each material are told apart by what of the object goes into the key.
      const s = variant(o);
      if (Array.isArray(m)) { for (const x of m) single(x); } else single(m);
      let n = false;
      if (Array.isArray(m)) { for (const x of m) if (this.fresh(x, s)) n = true; } else n = this.fresh(m, s);
      if (n) list.push(o);
    });
    if (list.length) this.compile(list);
    this.ms += performance.now() - t0;
  }

  /** True the first time this material is met in this variant (or again after its version changed). */
  private fresh(m: THREE.Material, s: number): boolean {
    let e = this.seen.get(m);
    // three draws a transparent double-sided material twice (back faces, then front) and flips `side` with
    // needsUpdate for each pass, so its version climbs every frame: that is not a change of program. Without this the
    // glass and glow materials were sent for compiling again at every scan (845 objects in 30 s at the plaza).
    if (e && e.v !== m.version && twoPass(m)) e.v = m.version;
    if (!e || e.v !== m.version) { e = { v: m.version, s: [] }; this.seen.set(m, e); }
    if (e.s.includes(s)) return false;
    e.s.push(s);
    return true;
  }

  private compile(objs: THREE.Object3D[]): void {
    const g = this.game, r = g.renderer;
    // A stand-in parent that lists the objects without adopting them (compile only walks children).
    const root = this.root;
    root.children = objs.map((o) => { const c = Object.create(o) as THREE.Object3D; c.children = []; return c; });
    const before = r.getRenderTarget();
    const post = g.post as unknown as { enabled?: boolean; sceneRT?: THREE.WebGLRenderTarget } | null;
    r.setRenderTarget(post?.enabled && post.sceneRT ? post.sceneRT : null);
    this.busy = true;
    this.batches++;
    this.asked += objs.length;
    // compile() then our own readiness poll, not compileAsync(): three's poll reads `currentProgram.isReady()` and throws
    // (an uncaught page error, and `busy` stuck for good) when a material is disposed before its program is ready, as the
    // SpeedScan floors do when the lift leaves a floor (hunt, Dec 6). A material whose program is gone counts as done.
    let mats: Set<THREE.Material>;
    try { mats = r.compile(root, g.camera, g.scene) as Set<THREE.Material>; } catch { mats = new Set(); }
    r.setRenderTarget(before);
    root.children = [];
    const done = (): void => { this.busy = false; };
    const poll = (): void => {
      try {
        for (const m of mats) {
          const prog = (r.properties.get(m) as { currentProgram?: { isReady?: () => boolean } }).currentProgram;
          if (!prog || !prog.isReady || prog.isReady()) mats.delete(m);
        }
      } catch { mats.clear(); }
      if (mats.size === 0) done(); else setTimeout(poll, 10);
    };
    poll();
  }
}
