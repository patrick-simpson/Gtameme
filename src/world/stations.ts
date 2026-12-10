// The filling stations, drawn (Fixes U8, Dec 10). Sites and layout: world/stationSites.ts. The model is a Blender file
// (tools/blender/station.py; its header is the contract): station.glb (near, street and far levels) on high and medium,
// station_far.glb (street and far) on the low preset and phones. Until it arrives a plain stand-in (slab, columns, deck,
// shop, pylon) is drawn from the same numbers. Lettering is ours, on canvas: the name round the canopy's fascia, the price
// pylon (regular $3.72, mid $3.99, premium $4.29, EV Level 2 $0.35/kWh, DC fast $0.48/kWh) and the shop's sign band.
// Night: the canopy's panels, the screens and the shop glass light up (vertex alpha bands), the signs glow and a pool of
// light lies on the forecourt under the canopy. Collision: the shop, columns, dispensers, chargers, pylon and bollards.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/game';
import type { WorldPart } from '../core/api';
import { assets } from '../core/assets';
import { groundAt } from './plan';
import { STATIONS, LAYOUT, siteToWorld, type StationSite } from './stationSites';

const NIGHT = { value: 0 };

function stationMaterial(env: THREE.Texture | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, envMap: env, envMapIntensity: 0.55 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      #ifdef USE_COLOR_ALPHA
      if ( vColor.a > 0.15 && vColor.a < 0.7 ) roughnessFactor = 0.12;
      #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR_ALPHA
      {
        float a = vColor.a;
        // 0.55-0.59 screens (always a little on), 0.60 the canopy's panels, 0.62 the shop's glass (warm).
        float scr = step( 0.545, a ) * step( a, 0.595 );
        float pan = step( 0.595, a ) * step( a, 0.61 );
        float win = step( 0.61, a ) * step( a, 0.66 );
        totalEmissiveRadiance += scr * ( 0.25 + 0.75 * uNight ) * vec3( 0.45, 0.75, 1.0 );
        totalEmissiveRadiance += pan * ( 0.15 + 2.6 * uNight ) * vec3( 1.0, 0.98, 0.92 );
        totalEmissiveRadiance += win * uNight * vec3( 1.0, 0.82, 0.55 ) * 1.4;
      }
      #endif`);
  };
  m.customProgramCacheKey = () => 'station1';
  return m;
}

/** Text on a canvas: a background, then lines [text, size as a share of the height, colour, y as a share]. */
function card(w: number, h: number, bg: string, lines: [string, number, string, number][], font = '"Big Shoulders Display", "Arial Narrow", sans-serif'): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [t, s, col, y] of lines) {
    g.fillStyle = col;
    let px = Math.round(h * s);
    g.font = `900 ${px}px ${font}`;
    while (g.measureText(t).width > w * 0.94 && px > 8) { px -= 2; g.font = `900 ${px}px ${font}`; }
    g.fillText(t, w / 2, h * y);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

/** The price pylon's face. */
function pylonCard(name: string): THREE.CanvasTexture {
  const w = 256, h = 384, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, F = '"Big Shoulders Display", "Arial Narrow", sans-serif', M = '"JetBrains Mono", "Consolas", monospace';
  g.fillStyle = '#14213d'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f2e8cf'; g.fillRect(8, 8, w - 16, 62);
  g.fillStyle = '#b8322a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let px = 34; g.font = `900 ${px}px ${F}`;
  while (g.measureText(name.toUpperCase()).width > w - 28 && px > 12) { px -= 2; g.font = `900 ${px}px ${F}`; }
  g.fillText(name.toUpperCase(), w / 2, 40);
  const rows: [string, string, string][] = [['REGULAR', '3.72', '#ffd27a'], ['MID', '3.99', '#ffd27a'], ['PREMIUM', '4.29', '#ffd27a']];
  rows.forEach(([k, v, col], i) => {
    const y = 104 + i * 62;
    g.fillStyle = '#0a0f1c'; g.fillRect(10, y - 26, w - 20, 54);
    g.textAlign = 'left'; g.fillStyle = '#f2e8cf'; g.font = `800 22px ${F}`; g.fillText(k, 18, y);
    g.textAlign = 'right'; g.fillStyle = col; g.font = `700 44px ${M}`; g.fillText(v, w - 34, y + 2);
    g.font = `700 20px ${M}`; g.fillText('9', w - 16, y - 10);
  });
  g.fillStyle = '#2f8f5b'; g.fillRect(10, 286, w - 20, 88);
  g.fillStyle = '#f2e8cf'; g.textAlign = 'center';
  g.font = `900 24px ${F}`; g.fillText('EV CHARGING', w / 2, 304);
  g.font = `700 21px ${M}`; g.fillText('LEVEL 2  $0.35/kWh', w / 2, 334);
  g.fillText('DC FAST  $0.48/kWh', w / 2, 360);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

function signMat(map: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.55, metalness: 0 });
}

/** A soft round pool of light for the forecourt at night. */
function poolTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,248,232,1)'); gr.addColorStop(0.55, 'rgba(255,244,225,0.55)'); gr.addColorStop(1, 'rgba(255,240,220,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export class FuelStations implements WorldPart {
  readonly roots: THREE.Group[] = [];
  private readonly signs: THREE.MeshStandardMaterial[] = [];
  private readonly pool: THREE.MeshBasicMaterial;
  private readonly stand: THREE.Mesh[] = [];
  private mat: THREE.MeshStandardMaterial | null = null;
  /** For the tests: the model is in. */
  loaded = false;

  constructor(private readonly game: Game, parent: THREE.Object3D) {
    this.pool = new THREE.MeshBasicMaterial({ map: poolTex(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const standMat = new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 0.85 });
    const standGeo = this.standIn();
    for (const st of STATIONS) {
      const root = new THREE.Group();
      root.name = 'station-' + st.name;
      root.position.set(st.x, groundAt(st.x, st.z), st.z);
      root.rotation.y = st.h;
      const s = new THREE.Mesh(standGeo, standMat);
      s.receiveShadow = true;
      root.add(s); this.stand.push(s);
      this.letter(root, st);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(LAYOUT.canopy.x1 - LAYOUT.canopy.x0 + 6, LAYOUT.canopy.z1 - LAYOUT.canopy.z0 + 5), this.pool);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.09, (LAYOUT.canopy.z0 + LAYOUT.canopy.z1) / 2);
      pool.renderOrder = 2;
      root.add(pool);
      root.updateMatrixWorld(true);
      root.traverse((o) => { o.matrixAutoUpdate = false; });
      parent.add(root);
      this.roots.push(root);
      this.collide(st, root.position.y);
    }
    void this.load();
  }

  /** Every station's signs, on canvas. */
  private letter(root: THREE.Group, st: StationSite): void {
    const C = LAYOUT.canopy, yb = C.y + 0.05, yt = C.y + C.depth + 0.05, ym = (yb + yt) / 2, hh = yt - yb - 0.08;
    const front = signMat(card(1024, 48, '#b8322a', [[st.name.toUpperCase(), 0.78, '#f2e8cf', 0.54]]));
    const side = signMat(card(768, 48, '#b8322a', [['GAS · DIESEL · EV CHARGING', 0.72, '#f2e8cf', 0.54]]));
    const py = signMat(pylonCard(st.name));
    const shop = signMat(card(1024, 64, '#f2e8cf', [[`${st.name.toUpperCase()} · FOOD MART · GAS CANS · COFFEE OF RECORD`, 0.62, '#14213d', 0.55]]));
    this.signs.push(front, side, py, shop);
    const W = C.x1 - C.x0 + 0.16, D = C.z1 - C.z0 + 0.16;
    const put = (mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, ry: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z); m.rotation.y = ry;
      root.add(m);
    };
    put(front, W, hh, 0, ym, C.z1 + 0.1, 0);
    put(front, W, hh, 0, ym, C.z0 - 0.1, Math.PI);
    put(side, D, hh, C.x1 + 0.1, ym, (C.z0 + C.z1) / 2, Math.PI / 2);
    put(side, D, hh, C.x0 - 0.1, ym, (C.z0 + C.z1) / 2, -Math.PI / 2);
    const P = LAYOUT.pylon, ph = P.h - 0.5 - 2.4;
    put(py, 2.62, ph - 0.08, P.x, 2.4 + ph / 2, P.z + 0.235, 0);
    put(py, 2.62, ph - 0.08, P.x, 2.4 + ph / 2, P.z - 0.235, Math.PI);
    const S = LAYOUT.shop;
    put(shop, S.x1 - S.x0 - 0.7, 0.74, (S.x0 + S.x1) / 2, 3.5, S.z1 + 0.075, 0);
  }

  /** The stand-in: slab, columns, deck, shop, pylon cabinet (one geometry, local frame). */
  private standIn(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      parts.push(g.toNonIndexed());
    };
    const C = LAYOUT.canopy, S = LAYOUT.shop, P = LAYOUT.pylon;
    box(-17, 17, -0.6, 0.05, -15, 15);
    for (const [x, z] of LAYOUT.cols) box(x - 0.22, x + 0.22, 0, C.y, z - 0.22, z + 0.22);
    box(C.x0, C.x1, C.y, C.y + C.depth, C.z0, C.z1);
    box(S.x0, S.x1, 0, S.h, S.z0, S.z1);
    box(P.x - 1.35, P.x + 1.35, 0, P.h, P.z - 0.22, P.z + 0.22);
    for (const z of LAYOUT.islandZ) for (const x of LAYOUT.pumpX) box(x - 0.55, x + 0.55, 0, 2.25, z - 0.3, z + 0.3);
    let n = 0;
    for (const p of parts) n += p.getAttribute('position').count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const p of parts) { pos.set(p.getAttribute('position').array as Float32Array, o * 3); nor.set(p.getAttribute('normal').array as Float32Array, o * 3); o += p.getAttribute('position').count; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return g;
  }

  /** Solid parts as axis boxes (tiles of a turned rectangle where a site is turned). */
  private collide(st: StationSite, gy: number): void {
    const col = this.game.col, c = Math.abs(Math.cos(st.h)), sn = Math.abs(Math.sin(st.h));
    const rect = (x0: number, x1: number, z0: number, z1: number, h: number): void => {
      const nx = Math.max(1, Math.round((x1 - x0) / 2)), nz = Math.max(1, Math.round((z1 - z0) / 2));
      const sx = (x1 - x0) / nx, sz = (z1 - z0) / nz;
      const ex = (c * sx + sn * sz) / 2, ez = (sn * sx + c * sz) / 2;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const w = siteToWorld(st, x0 + (i + 0.5) * sx, z0 + (j + 0.5) * sz);
        col.addBox(w.x - ex, w.z - ez, w.x + ex, w.z + ez, gy + h, gy - 0.5);
      }
    };
    const S = LAYOUT.shop, P = LAYOUT.pylon;
    rect(S.x0, S.x1, S.z0, S.z1, S.h + 0.45);
    for (const [x, z] of LAYOUT.cols) rect(x - 0.32, x + 0.32, z - 0.32, z + 0.32, LAYOUT.canopy.y);
    for (const z of LAYOUT.islandZ) {
      for (const x of LAYOUT.pumpX) rect(x - 0.62, x + 0.62, z - 0.38, z + 0.38, 2.3);
      for (const s of [-1, 1]) rect(s * 8.5 - 0.12, s * 8.5 + 0.12, z - 0.12, z + 0.12, 1.05);
    }
    rect(LAYOUT.l2.x - 0.25, LAYOUT.l2.x + 0.25, LAYOUT.l2.z - 0.2, LAYOUT.l2.z + 0.2, 1.6);
    rect(LAYOUT.dc.x - 0.4, LAYOUT.dc.x + 0.4, LAYOUT.dc.z - 0.6, LAYOUT.dc.z + 0.6, 2.2);
    rect(P.x - 1.6, P.x + 1.6, P.z - 0.6, P.z + 0.6, P.h);
  }

  private async load(): Promise<void> {
    const g = this.game, lean = !!g.quality.lean || g.quality.name === 'low';
    try {
      const buf = await assets.bytes(lean ? 'models/station_far.glb' : 'models/station.glb');
      if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) return;
      const gltf = await new GLTFLoader().parseAsync(buf, '');
      const geo = new Map<string, THREE.BufferGeometry>();
      gltf.scene.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) geo.set(o.name, me.geometry); });
      const env = (g.scene.environment as THREE.Texture | null) ?? null;
      const mat = (this.mat = stationMaterial(env));
      const dist = lean ? [0, 200] : [0, 70, 220];
      const lv = lean ? [1, 2] : [0, 1, 2];
      for (const root of this.roots) {
        const lod = new THREE.LOD();
        lv.forEach((l, i) => {
          const gg = geo.get(`station_${l}`); if (!gg) return;
          const m = new THREE.Mesh(gg, mat);
          m.castShadow = l < 2 && !lean; m.receiveShadow = true;
          lod.addLevel(m, dist[i]);
        });
        if (!lod.levels.length) return;
        root.add(lod);
        lod.updateMatrixWorld(true);
      }
      for (const s of this.stand) s.removeFromParent();
      this.loaded = true;
    } catch (e) {
      console.warn('models/station.glb did not load; keeping the stand-in stations', e);
    }
  }

  setNight(n: number): void {
    NIGHT.value = n;
    this.pool.opacity = 0.5 * n;
    for (const s of this.signs) s.emissiveIntensity = 0.05 + 0.85 * n;
  }

  update(): void {
    const e = (this.game.scene.environment as THREE.Texture | null) ?? null;
    if (this.mat && this.mat.envMap !== e) { if (!this.mat.envMap !== !e) this.mat.needsUpdate = true; this.mat.envMap = e; }
  }
}
