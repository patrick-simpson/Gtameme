// Pre-made reflections of the town (round3-dec5 unit 4).
//
// The sky's reflection map (sky.ts, refreshEnv) is the dome alone: a car in the middle of downtown mirrored an empty
// sky down to the horizon, and on a phone (no live street cube) that is all a car ever showed. These are four
// pictures of the town round a downtown street, taken from the game itself (tools/refl/bake.mjs) at the grade's four
// moods: day, golden hour, night and storm. Each is a 6 x 128 strip (the cube's faces in three.js's order) of
// gamma-coded colour up to RANGE, with alpha 0 wherever the capture saw the sky.
//
// Whenever the sky re-bakes its own cube, this lays the town over that live sky (clouds, sun and all), blended between
// the moods by the sky's weights, and prefilters the result once. Paint and glass read it: on low and medium as their
// reflection, on high as the base the cars show until their live street cube has its first picture.
// Cost: four small textures (6 x 128 x 128 RGBA8 each, 1.5 MB together), one cube and one prefiltered map, and six
// one-box draws plus a blur each time the sky's own map is rebuilt (every few seconds at most, only when it changed).

import * as THREE from 'three';
import type { Game } from '../core/game';

/** The grade's moods (core/lookGrades.json), in its order. */
export const TOWN_MOODS = ['day', 'golden', 'night', 'storm'] as const;
/** Linear brightness that code 255 stands for (gamma 2.2 between). */
const RANGE = 8;
/** The pictures' sets: downtown's ('town') and Tepid Falls's ('falls': Main Street by the square, shine lane Dec 6). */
export type TownSet = 'town' | 'falls';
const URL = (set: TownSet, m: string): string => `textures/refl/${set}_${m}.webp`;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform samplerCube uSky, uA, uB, uC, uD, uE, uF, uG, uH;
uniform vec4 uW;
uniform float uUrban, uFalls;
varying vec3 vDir;
vec4 town(samplerCube t, vec3 d) {
  vec4 c = textureCube(t, d);
  // Street lamps and neon are far brighter than this; at full strength their blur stained whole panels.
  return vec4(min(pow(c.rgb, vec3(2.2)) * ${RANGE.toFixed(1)}, vec3(2.5)) * c.a, c.a);
}
void main() {
  vec3 d = normalize(vDir);
  vec4 t = uW.x * town(uA, d) + uW.y * town(uB, d) + uW.z * town(uC, d) + uW.w * town(uD, d);
  // On the mainland, Tepid Falls's own picture (brick, trees, two storeys) in place of downtown's towers.
  if (uFalls > 0.0) t = mix(t, uW.x * town(uE, d) + uW.y * town(uF, d) + uW.z * town(uG, d) + uW.w * town(uH, d), uFalls);
  t *= uUrban;
  gl_FragColor = vec4(textureCube(uSky, d).rgb * (1.0 - t.a) + t.rgb, 1.0);
}`;

export class TownReflections {
  /** The prefiltered map paint and glass read. The same object for the whole visit (so programs never change for it). */
  readonly texture: THREE.Texture;
  /** The same before the blur, as a plain cube: what a Lambert material (low's glass towers) can read. */
  readonly cubeTexture: THREE.Texture;
  /** True once every mood's picture is in. */
  ready = false;
  /** True once Tepid Falls's pictures are in (they are fetched the first time the eye is on the mainland). */
  fallsReady = false;
  private fallsAsked = false;
  /** Re-makes so far (tests read it). */
  count = 0;
  /** Called when the pictures arrive, so the sky re-bakes at once. */
  onReady: (() => void) | null = null;

  private readonly cube: THREE.WebGLCubeRenderTarget;
  private readonly cam: THREE.CubeCamera;
  private readonly scene = new THREE.Scene();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly out: THREE.WebGLRenderTarget;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly blank: THREE.CubeTexture;

  constructor(renderer: THREE.WebGLRenderer, readonly size = 128) {
    // Mipmapped (made once per re-make, a few hundred microseconds) so wet roads can read it sharp in a puddle and
    // softer on the film of water round it (materials.ts) without a second prefiltered map.
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cam = new THREE.CubeCamera(0.1, 10, this.cube);
    // A cube with nothing in it: alpha 0, so the sky alone shows until the pictures are in.
    const px = new Uint8Array(4);
    const face = (): THREE.DataTexture => new THREE.DataTexture(px, 1, 1);
    this.blank = new THREE.CubeTexture([face(), face(), face(), face(), face(), face()] as unknown as HTMLImageElement[]);
    this.blank.needsUpdate = true;
    this.uniforms = {
      uSky: { value: null }, uA: { value: this.blank }, uB: { value: this.blank }, uC: { value: this.blank }, uD: { value: this.blank },
      uE: { value: this.blank }, uF: { value: this.blank }, uG: { value: this.blank }, uH: { value: this.blank },
      uW: { value: new THREE.Vector4(1, 0, 0, 0) }, uUrban: { value: 1 }, uFalls: { value: 0 },
    };
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
    }));
    box.frustumCulled = false;
    this.scene.add(box);
    // Its own generator: one shared with the sky's 64 px cube would blur this one through a target of the wrong size.
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.out = this.pmrem.fromCubemap(this.cube.texture);
    this.texture = this.out.texture;
    this.cubeTexture = this.cube.texture;
    this.load('town', ['uA', 'uB', 'uC', 'uD'], () => { this.ready = true; this.onReady?.(); });
  }

  private load(set: TownSet, keys: string[], done: () => void): void {
    const ld = new THREE.ImageLoader();
    let left = TOWN_MOODS.length;
    TOWN_MOODS.forEach((m, i) => {
      ld.load(URL(set, m), (img) => {
        const n = img.height, faces: HTMLCanvasElement[] = [];
        for (let f = 0; f < 6; f++) {
          const c = document.createElement('canvas');
          c.width = c.height = n;
          c.getContext('2d')!.drawImage(img, f * n, 0, n, n, 0, 0, n, n);
          faces.push(c);
        }
        const t = new THREE.CubeTexture(faces as unknown as HTMLImageElement[]);
        // Raw codes, read texel for texel: the strip is the capture's own layout, so no flip and no filtering across the sky's edge.
        t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false;
        t.minFilter = t.magFilter = THREE.NearestFilter;
        t.needsUpdate = true;
        this.uniforms[keys[i]].value = t;
        if (--left === 0) done();
      }, undefined, () => console.warn('townRefl: no picture for', set, m));
    });
  }

  /**
   * Lay the town over the sky's fresh cube and prefilter. `mood`: weights for day, golden hour, night, storm (any scale).
   * `urban`: how much of the town to lay over it (1 among the city's blocks, less out in the open; see urbanAt).
   * Before the pictures are in this copies the sky alone, which is what everything read before.
   */
  refresh(renderer: THREE.WebGLRenderer, sky: THREE.Texture, mood: ArrayLike<number>, urban = 1, falls = 0): void {
    this.count++;
    // Tepid Falls's pictures are fetched the first time they are wanted (a downtown-only visit never downloads them);
    // until they are in, the downtown picture stands in for them as before.
    if (falls > 0 && !this.fallsAsked) {
      this.fallsAsked = true;
      this.load('falls', ['uE', 'uF', 'uG', 'uH'], () => { this.fallsReady = true; this.onReady?.(); });
    }
    this.uniforms.uUrban.value = urban;
    this.uniforms.uFalls.value = this.fallsReady ? falls : 0;
    const s = mood[0] + mood[1] + mood[2] + mood[3] || 1;
    (this.uniforms.uW.value as THREE.Vector4).set(mood[0] / s, mood[1] / s, mood[2] / s, mood[3] / s);
    this.uniforms.uSky.value = sky;
    this.cam.update(renderer, this.scene);
    this.pmrem.fromCubemap(this.cube.texture, this.out);
  }

  /** Milliseconds one re-make takes, waited out on the GPU (tests): the average of n, with the last sky it was given. */
  bench(renderer: THREE.WebGLRenderer, n = 20): number {
    const gl = renderer.getContext(), sky = this.uniforms.uSky.value as THREE.Texture | null;
    if (!sky) return -1;
    const w = this.uniforms.uW.value as THREE.Vector4, m = [w.x, w.y, w.z, w.w], u = this.uniforms.uUrban.value as number;
    const f = this.uniforms.uFalls.value as number;
    gl.finish();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) this.refresh(renderer, sky, m, u, f);
    gl.finish();
    this.count -= n;
    return (performance.now() - t0) / n;
  }
}

/** How much the downtown picture suits a district: all of it in the city's blocks, some by the parks and the
 * strand, a trace in the suburbs, and out on the mainland (no district) only the ground and a low skyline. */
const URBAN: Record<string, number> = { downtown: 1, midtown: 1, oldtown: 0.9, port: 0.85, industrial: 0.85, arena: 0.7, strand: 0.6, park: 0.55, suburb: 0.45,
  // Tepid Falls is brick and two storeys: its ground and street read, the towers above them should not.
  main: 0.5, square: 0.5, mill: 0.45, stacks: 0.45, college: 0.45, sister: 0.4, yard: 0.4, exits: 0.35, lake: 0.3 };
export function urbanAt(district: string | null): number { return district ? URBAN[district] ?? 0.45 : 0.35; }

/** How much Tepid Falls's own picture suits a mainland district (it was taken on Main Street, so all of it there). */
const FALLS: Record<string, number> = { main: 1, square: 1, mill: 0.9, stacks: 0.85, college: 0.85, yard: 0.8, sister: 0.7, exits: 0.6, lake: 0.5 };
/** The mainland starts south of this (mainland.ts MAIN_SPLIT_Z); the pictures cross over along the bridge's last 160 m. */
const SPLIT_Z = -830, FADE = 160;
/**
 * Which picture and how much of it, where the eye is: `falls` 0 (downtown's) .. 1 (Tepid Falls's), and `urban`
 * how much of the picture to lay over the sky. Before Tepid Falls's pictures are in, `ready` false keeps the old
 * dimmed downtown picture on the mainland.
 */
export function reflAt(district: string | null, z: number, fallsReady: boolean): { urban: number; falls: number } {
  const down = urbanAt(district);
  const f = Math.max(0, Math.min(1, (SPLIT_Z + FADE / 2 - z) / FADE));
  if (f <= 0) return { urban: down, falls: f };
  if (!fallsReady) return { urban: down, falls: f };
  const own = district ? FALLS[district] ?? 0.5 : 0.45;
  return { urban: down + (own - down) * f, falls: f };
}

/**
 * Photograph the town round (x, y, z) for tools/refl/bake.mjs: a size-texel cube of the scene as it is drawn now (cars,
 * the sky dome and falling weather left out), returned as a 6 x size strip in the encoding above, as a WebP data URL.
 */
export async function captureTown(game: Game, x: number, y: number, z: number, size = 128): Promise<{ url: string; max: number; townShare: number }> {
  const r = game.renderer, scene = game.scene;
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.3, 1200, rt);
  cam.position.set(x, y, z);
  cam.updateMatrixWorld(true);
  const hidden: THREE.Object3D[] = [];
  const hide = (o: THREE.Object3D | null | undefined): void => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
  hide(scene.getObjectByName('sky'));
  const v = game.vehicles as unknown as { batchList?: { sets: { body: THREE.Object3D[]; wheels: THREE.Object3D }[] }[] };
  for (const b of v.batchList ?? []) for (const st of b.sets) { for (const m of st.body) hide(m); hide(st.wheels); }
  scene.traverse((o) => { if (o instanceof THREE.Points || /rain|snow|flake/i.test(o.name)) hide(o); });
  const bg = scene.background, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
  scene.background = null;
  r.setClearColor(0x000000, 0);
  cam.update(r, scene);
  // The sky is wherever no solid surface was drawn. Haze cards, beams, glows and rain sheets drawn over it are left out
  // of that test (they would cover the live sky with a frozen copy), so a second pass draws the solids alone in white.
  const mask = new THREE.WebGLCubeRenderTarget(size, { generateMipmaps: false });
  const mcam = new THREE.CubeCamera(0.3, 1200, mask);
  mcam.position.copy(cam.position); mcam.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    const soft = (k: THREE.Material): boolean => k.transparent || !k.depthWrite || k.blending !== THREE.NormalBlending;
    if (o instanceof THREE.Points || o instanceof THREE.Sprite || o instanceof THREE.Line || (m && (Array.isArray(m) ? m.every(soft) : soft(m)))) hide(o);
  });
  const over = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  scene.overrideMaterial = over;
  mcam.update(r, scene);
  scene.overrideMaterial = null;
  over.dispose();
  r.setClearColor(cc, ca);
  scene.background = bg;
  for (const o of hidden) o.visible = true;
  const mk = new Uint8Array(size * size * 4);

  const px = new Uint16Array(size * size * 4);
  const canvas = document.createElement('canvas');
  canvas.width = size * 6; canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size * 6, size);
  const h = THREE.DataUtils.fromHalfFloat;
  let max = 0, town = 0;
  for (let f = 0; f < 6; f++) {
    r.readRenderTargetPixels(rt, 0, 0, size, size, px, f);
    r.readRenderTargetPixels(mask, 0, 0, size, size, mk, f);
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      const i = (row * size + col) * 4, o = (row * size * 6 + f * size + col) * 4;
      if (mk[i + 3] < 128 || mk[i] < 128) { img.data[o + 3] = 0; continue; }
      town++;
      for (let k = 0; k < 3; k++) {
        const l = Math.max(0, h(px[i + k]));
        if (l > max) max = l;
        img.data[o + k] = Math.round(255 * Math.pow(Math.min(1, l / RANGE), 1 / 2.2));
      }
      img.data[o + 3] = 255;
    }
  }
  rt.dispose(); mask.dispose();
  ctx.putImageData(img, 0, 0);
  const url = await new Promise<string>((res) => canvas.toBlob((b) => {
    const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.readAsDataURL(b!);
  }, 'image/webp', 0.92));
  return { url, max, townShare: town / (size * size * 6) };
}
