// The Loose Change Lodge's gaming floor, walk-in (tools/briefs/casino.md, unit 2): the interior kit from Blender, its
// baked light, the inner doors, a few patrons, the CRTs of the Telnet Game Room and the public board's screen.
//
// The model: tools/blender/casino_interior.py (run through casino.py -- --interior); its header is the contract.
//   models/casino_kit.glb    ck_room (shell and furniture, one UV: the lightmap), ck_lit (what glows), the instanced
//                            prototypes ck_p_* and the canvas slots ck_crt_0..5 and ck_board;
//   models/casino_kit_l.webp the baked light, sqrt-encoded (casinoLayout.json `lm`).
//   casinoLayout.json        where every prop, seat, solid and patron stands (casino frame; casinoSite.ts).
// Fetched through the download queue the first time the camera comes within 90 m, on every preset (phones too: the
// games are played in here). Drawn only when the camera is inside the hall or in front of its doorway; inside, the
// world is drawn only to 200 m and the sun's shadow map rests (as in Pardon's).
// Draw calls inside: room 1, small pieces 1, lights 1, slot cabinets 1, screens 1, slot lights 1, stools 1, chairs 1, doors 2, the
// board 1, and the six CRTs only from in or at the Telnet Game Room: 10 (16 in the back room), plus the people.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from '../core/game';
import type { Person } from '../core/api';
import { assets } from '../core/assets';
import { loadTexture } from './mainStreetAssets';
import { nightBloom } from '../core/post';
import { prime } from '../core/warmup';
import { CS } from './casinoSite';
import LAYOUT from './casinoLayout.json';

export type CasinoKind = 'slots' | 'blackjack' | 'videopoker' | 'roulette' | 'craps' | 'baccarat' | 'keno' | 'wheel' | 'poker' | 'telnet' | 'board';
/** A place to play, in the casino frame: where the player sits (x, z), facing h, and the camera [x, y, z, tx, ty, tz]. */
export interface CasinoSeatDef { id: string; kind: CasinoKind; x: number; z: number; h: number; cam: number[]; title?: string }
interface Folk { x: number; z: number; h: number; pose: 'sit' | 'stand'; y?: number; role: string; seat?: string }
interface Layout {
  props: { slot: number[][]; stool: number[][]; chair: number[][] };
  seats: CasinoSeatDef[];
  solids: number[][];
  folk: Folk[];
  crt: { i: number; x: number; z: number; h: number }[];
  board: { x0: number; x1: number; y0: number; y1: number; z: number };
  chand: number[][];
  lm: { scale?: number };
  /** The baked light 1 m over the floor (casino_kit_p.webp), read by world x, z for the instanced props and small pieces. */
  probe?: { x0: number; x1: number; z0: number; z1: number; y: number };
  interior: { x0: number; x1: number; z0: number; z1: number };
  telnet: { x0: number; x1: number; z0: number; z1: number; ceil: number };
  beam: number;
}
export const CASINO_LAYOUT = LAYOUT as unknown as Layout;

const U = {
  uTime: { value: 0 }, uLm: { value: null as THREE.Texture | null }, uCarpet: { value: null as THREE.Texture | null }, uExpo: { value: 1.9 },
  uProbe: { value: null as THREE.Texture | null },
  /** x0, z0, 1/width, 1/depth of the probe sheet, world frame. */
  uProbeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
};
const F = CS.FLOOR;
const SHOW_NEAR = 90, FAR_IN = 200, FAR_DEEP = 200;

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false, gltfUv = !repeat): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  // The kit's UVs are glTF's (v down the image): a canvas on them is not flipped.
  if (gltfUv) t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function rnd(seed: number): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** The loud carpet: a 3 m repeat of burgundy ground, gold rings, teal swirls, violet starbursts and confetti. */
function carpetTex(): THREE.CanvasTexture {
  return canvasTex(1024, 1024, (c) => {
    const n = 1024, r = rnd(45);
    c.fillStyle = '#420b1a'; c.fillRect(0, 0, n, n);
    const wrap = (f: (dx: number, dy: number) => void) => { for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) f(dx, dy); };
    // Dark diamond lattice.
    c.strokeStyle = 'rgba(30,4,12,0.55)'; c.lineWidth = 10;
    for (let k = -4; k <= 8; k++) { c.beginPath(); c.moveTo(k * 128, 0); c.lineTo(k * 128 + n, n); c.stroke(); c.beginPath(); c.moveTo(k * 128 + n, 0); c.lineTo(k * 128, n); c.stroke(); }
    // Teal swirls.
    for (let i = 0; i < 26; i++) {
      const x = r() * n, y = r() * n, rad = 30 + r() * 70, a0 = r() * 6.3;
      wrap((dx, dy) => {
        c.strokeStyle = i % 3 ? '#1aa39a' : '#2fd0c0'; c.lineWidth = 9 + r() * 4; c.lineCap = 'round';
        c.beginPath();
        for (let t = 0; t < 2.4; t += 0.05) { const rr = rad * (1 - t / 3.2); const px = x + dx + Math.cos(a0 + t * 2.6) * rr, py = y + dy + Math.sin(a0 + t * 2.6) * rr; if (t === 0) c.moveTo(px, py); else c.lineTo(px, py); }
        c.stroke();
      });
    }
    // Gold rings with a dot.
    for (let i = 0; i < 30; i++) {
      const x = r() * n, y = r() * n, rad = 18 + r() * 34;
      wrap((dx, dy) => {
        c.strokeStyle = '#e8b23a'; c.lineWidth = 7; c.beginPath(); c.arc(x + dx, y + dy, rad, 0, 7); c.stroke();
        c.fillStyle = '#f6d36a'; c.beginPath(); c.arc(x + dx, y + dy, rad * 0.3, 0, 7); c.fill();
      });
    }
    // Violet starbursts.
    for (let i = 0; i < 18; i++) {
      const x = r() * n, y = r() * n, rad = 26 + r() * 30;
      wrap((dx, dy) => {
        c.fillStyle = i % 2 ? '#8a3cc8' : '#c04ad0'; c.beginPath();
        for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, rr = k % 2 ? rad * 0.35 : rad; c.lineTo(x + dx + Math.cos(a) * rr, y + dy + Math.sin(a) * rr); }
        c.closePath(); c.fill();
      });
    }
    // Confetti.
    const conf = ['#f6d36a', '#2fd0c0', '#ff6a3a', '#ffffff', '#c04ad0'];
    for (let i = 0; i < 900; i++) { c.fillStyle = conf[i % 5]; c.globalAlpha = 0.75; c.fillRect(r() * n, r() * n, 4 + r() * 6, 4 + r() * 6); }
    c.globalAlpha = 1;
    // Pile: fine noise so it reads as fibre, not paint.
    const img = c.getImageData(0, 0, n, n), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const k = 0.82 + r() * 0.3; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
    c.putImageData(img, 0, 0);
  }, true);
}

/** The reel screens: seven slot games and video poker, 8 tiles in a row (instance attribute aTile picks one). */
function screensTex(): THREE.CanvasTexture {
  const W = 256, H = 256;
  const games: [string, string, string, string[]][] = [
    ['LUCKY PENNY', '#2a0c48', '#ffcf3a', ['¢', '7', 'BAR', '★']],
    ['CHERRY BOMB', '#3a0610', '#ff4a4a', ['♥', '7', '♣', 'BAR']],
    ['LOBSTER LOOT', '#06243a', '#ff7a3a', ['⚓', '★', '7', '$']],
    ['MOOSE MONEY', '#0c2a12', '#9aff6a', ['$', '♠', '7', '★']],
    ['FOGHORN FORTUNE', '#141c30', '#7ac8ff', ['⚓', 'BAR', '♦', '7']],
    ['TIN CAN 7s', '#2a1a06', '#ffb03a', ['7', '7', 'BAR', '¢']],
    ['WILD WALLET', '#2a062a', '#ff6ad0', ['$', '♥', '7', 'BAR']],
  ];
  return canvasTex(W * 8, H, (c) => {
    games.forEach(([name, bg, fg, sym], i) => {
      const x0 = i * W;
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, bg); g.addColorStop(1, '#000');
      c.fillStyle = g; c.fillRect(x0, 0, W, H);
      c.fillStyle = fg; c.font = 'bold 26px Arial Black, Arial'; c.textAlign = 'center'; c.fillText(name, x0 + W / 2, 34);
      for (let k = 0; k < 3; k++) {
        const rx = x0 + 16 + k * 76;
        c.fillStyle = '#f4f0e6'; c.fillRect(rx, 50, 68, 150);
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(rx, 50, 68, 18); c.fillRect(rx, 182, 68, 18);
        for (let j = 0; j < 3; j++) {
          const s = sym[(i + k * 2 + j) % sym.length];
          c.fillStyle = s === '7' ? '#d01818' : s === 'BAR' ? '#141414' : s === '$' ? '#1a8a2a' : fg;
          c.font = `bold ${s.length > 1 ? 24 : 42}px Arial Black, Arial`; c.fillText(s, rx + 34, 86 + j * 48);
        }
      }
      c.strokeStyle = fg; c.lineWidth = 3; c.beginPath(); c.moveTo(x0 + 10, 124); c.lineTo(x0 + W - 10, 124); c.stroke();
      c.fillStyle = '#ffe680'; c.font = 'bold 20px Arial'; c.fillText(`CREDITS ${(i * 137 + 40) % 900}`, x0 + W / 2, 232);
    });
    // Video poker: Jacks or Better, five cards.
    const x0 = 7 * W;
    c.fillStyle = '#0a1a6a'; c.fillRect(x0, 0, W, H);
    c.fillStyle = '#ffe14a'; c.font = 'bold 22px Arial Black, Arial'; c.textAlign = 'center'; c.fillText('JACKS OR BETTER', x0 + W / 2, 30);
    c.font = 'bold 13px Arial'; c.textAlign = 'left';
    ['ROYAL FLUSH 250', 'STRAIGHT FLUSH 50', 'FOUR OF A KIND 25', 'FULL HOUSE 9', 'FLUSH 6'].forEach((t, k) => c.fillText(t, x0 + 14, 54 + k * 16));
    ['A♠', 'K♥', '9♣', '9♦', '4♠'].forEach((t, k) => {
      const cx = x0 + 10 + k * 48;
      c.fillStyle = '#fff'; c.fillRect(cx, 140, 42, 64);
      c.fillStyle = /[♥♦]/.test(t) ? '#d01818' : '#111'; c.font = 'bold 20px Arial'; c.fillText(t, cx + 4, 166);
    });
    c.fillStyle = '#ffe680'; c.font = 'bold 18px Arial'; c.textAlign = 'center'; c.fillText('DEAL  ·  CREDITS 125', x0 + W / 2, 234);
  });
}

/** The TGR-BIOS style boot screen we compose ourselves: green on black, an 80-column feel (static until unit 5b). */
export function tgrBootTex(): THREE.CanvasTexture {
  // Big enough to read from the doorway (2-3 m): a few large lines, not a screenful of small ones.
  return canvasTex(512, 384, (c) => {
    c.fillStyle = '#020803'; c.fillRect(0, 0, 512, 384);
    const mono = '"IBM Plex Mono", Consolas, monospace';
    c.textBaseline = 'top';
    c.strokeStyle = '#2fbf44'; c.lineWidth = 3; c.strokeRect(10, 10, 492, 364); c.strokeRect(17, 17, 478, 350);
    c.fillStyle = '#3ccf4a'; c.font = `bold 20px ${mono}`; c.fillText('TGR-BIOS v2.4   486DX2-66   8192K OK', 30, 28);
    c.shadowColor = '#46ff6e'; c.shadowBlur = 14;
    c.fillStyle = '#8dff86'; c.font = `bold 74px ${mono}`; c.fillText('TELNET', 30, 62);
    c.fillStyle = '#ff6ad5'; c.font = `bold 50px ${mono}`; c.fillText('GAME ROOM', 30, 140);
    c.shadowBlur = 8;
    c.fillStyle = '#7dff7a'; c.font = `bold 32px ${mono}`; c.fillText('brosil.io:24816', 30, 206);
    c.fillStyle = '#3ccf4a'; c.font = `bold 28px ${mono}`; c.fillText('CONNECT 14400', 30, 250);
    c.fillStyle = '#ffcf4a'; c.font = `bold 32px ${mono}`; c.fillText('> SIT TO PLAY_', 30, 304);
    c.shadowBlur = 0;
    // Scan lines and the tube's darker corners.
    c.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = 0; y < 384; y += 3) c.fillRect(0, y, 512, 1);
    const g = c.createRadialGradient(256, 192, 60, 256, 192, 340); g.addColorStop(0, 'rgba(60,255,90,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0.6)');
    c.fillStyle = g; c.fillRect(0, 0, 512, 384);
  });
}

/** The board's screen until unit 5 draws the real one. */
function boardTex(): THREE.CanvasTexture {
  return canvasTex(1024, 144, (c) => {
    c.fillStyle = '#06080c'; c.fillRect(0, 0, 1024, 144);
    c.fillStyle = '#ffcf4a'; c.font = 'bold 46px Arial Black, Arial'; c.textAlign = 'center'; c.fillText('THE LOOSE CHANGE BOARD', 512, 62);
    c.fillStyle = '#9fb4c8'; c.font = 'bold 28px Arial'; c.fillText('Who played, what, and how they did  ·  opening soon', 512, 112);
  });
}

/** Shell and furniture: albedo and pattern from the alpha code, light from the bake (sqrt-encoded). */
function roomMaterial(): THREE.MeshBasicMaterial {
  // Pulled a little toward the camera: the town's ground (snow in winter) lies just under the carpet.
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLm = U.uLm; sh.uniforms.uCarpet = U.uCarpet; sh.uniforms.uExpo = U.uExpo;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 lmuv;\nvarying vec2 vLm;\nvarying vec3 vCkP;\nvarying vec3 vCkN;\nvarying vec3 vCkV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLm = lmuv;\nvCkP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCkN = normalize(mat3(modelMatrix) * normal);\nvCkV = cameraPosition - vCkP;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uLm; uniform sampler2D uCarpet; uniform float uExpo;
        varying vec2 vLm; varying vec3 vCkP; varying vec3 vCkN; varying vec3 vCkV;
        float ckH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ckN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(ckH(i), ckH(i + vec2(1, 0)), f.x), mix(ckH(i + vec2(0, 1)), ckH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float code = floor(vColor.a * 10.0 + 0.5);
        vec3 an = abs(vCkN);
        float along = an.x > an.z ? vCkP.z : vCkP.x;
        float spec = 0.0;
        if (code == 1.0) {
          diffuseColor.rgb = texture2D(uCarpet, vCkP.xz / 1.8).rgb * vColor.rgb * 0.8;
        } else if (code == 2.0) {
          float g = ckN(vec2(along * 1.5, vCkP.y * 1.5) * vec2(1.0, 14.0)) * 0.6 + ckN(vec2(along * 9.0, vCkP.y * 0.6)) * 0.4;
          diffuseColor.rgb *= 0.8 + 0.4 * g; spec = 0.06;
        } else if (code == 3.0) {
          // Flocked damask: a lozenge repeat and a fine stripe, deep red on red.
          vec2 q = vec2(along / 0.6, vCkP.y / 0.8);
          vec2 f = fract(q) - 0.5;
          float loz = smoothstep(0.32, 0.28, abs(f.x) + abs(f.y) * 0.8) - smoothstep(0.2, 0.16, abs(f.x) + abs(f.y) * 0.8);
          float st = smoothstep(0.46, 0.5, abs(fract(along / 0.6 + 0.5) - 0.5));
          diffuseColor.rgb *= 0.85 + 0.35 * loz + 0.2 * st;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.16), 0.35 * loz);
        } else if (code == 4.0) {
          spec = 0.55;
        } else if (code == 5.0) {
          diffuseColor.rgb *= 0.88 + 0.2 * ckN(vCkP.xz * 60.0);
        } else if (code == 6.0) {
          diffuseColor.rgb *= 0.9 + 0.15 * ckN(vCkP.xz * 30.0 + vCkP.y * 20.0); spec = 0.12;
        } else if (code == 7.0) {
          vec2 t = fract(vCkP.xz / vec2(0.6, 1.2));
          float grid = step(0.97, max(t.x, t.y));
          diffuseColor.rgb *= (0.92 + 0.1 * ckH(floor(vCkP.xz * 40.0))) * (1.0 - 0.25 * grid);
        } else if (code == 8.0) {
          // Office carpet tiles laid quarter-turned: the pile's ribs run one way, then the other; flecks of colour.
          vec2 cell = floor(vCkP.xz / 0.5), t = fract(vCkP.xz / 0.5);
          float k = ckH(cell);
          float turn = mod(cell.x + cell.y, 2.0);
          float rib = 0.5 + 0.5 * sin((turn > 0.5 ? vCkP.x : vCkP.z) * 260.0);
          float fl = ckH(floor(vCkP.xz * 95.0));
          vec3 fleck = fl > 0.94 ? vec3(0.35, 0.75, 0.8) : fl > 0.9 ? vec3(0.9, 0.45, 0.35) : vec3(1.0);
          diffuseColor.rgb *= (0.86 + 0.1 * k + 0.08 * rib + 0.08 * ckN(vCkP.xz * 40.0) - 0.22 * step(0.975, max(t.x, t.y))) * mix(vec3(1.0), fleck, 0.6);
        } else if (code == 9.0) {
          diffuseColor.rgb *= 0.85 + 0.3 * ckN(vCkP.xz * 6.0); spec = 0.35;
        }
        diffuseColor.a = 1.0;`)
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', `vec3 lmT = texture2D(uLm, vLm).rgb;
        vec3 ckLight = lmT * lmT * uExpo + 0.03;
        vec3 outgoingLight = diffuseColor.rgb * ckLight;
        if (spec > 0.0) {
          vec3 v = normalize(vCkV);
          float fr = pow(1.0 - max(dot(v, normalize(vCkN)), 0.0), 3.0);
          float glint = pow(max(0.0, ckN(vCkP.xz * 3.0 + vCkP.y * 2.0)), 6.0);
          outgoingLight += (diffuseColor.rgb + 0.15) * ckLight * spec * (0.6 * fr + 1.6 * glint);
        }`);
  };
  m.customProgramCacheKey = () => 'casino-room';
  return m;
}

/** Instanced props (cabinets, stools, chairs): no lightmap of their own, so light from above, the floor's bounce and a rim. */
function propMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uExpo = U.uExpo; sh.uniforms.uProbe = U.uProbe; sh.uniforms.uProbeBox = U.uProbeBox;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCkN;\nvarying vec3 vCkV;\nvarying float vCkY;\nvarying vec2 vCkXZ;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 ckM = modelMatrix;
        #ifdef USE_INSTANCING
        ckM = modelMatrix * instanceMatrix;
        #endif
        vec4 ckW = ckM * vec4(transformed, 1.0);
        vCkN = normalize(mat3(ckM) * normal); vCkV = cameraPosition - ckW.xyz; vCkY = ckW.y - ${F.toFixed(3)}; vCkXZ = ckW.xz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uExpo;\nuniform sampler2D uProbe;\nuniform vec4 uProbeBox;\nvarying vec3 vCkN;\nvarying vec3 vCkV;\nvarying float vCkY;\nvarying vec2 vCkXZ;')
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', `float code = 0.0;
        #ifdef USE_COLOR_ALPHA
        code = floor(vColor.a * 10.0 + 0.5);
        #endif
        vec3 n = normalize(vCkN);
        // The bake's light where this piece stands (the probe sheet 1 m up, props left out), shaped by which way the
        // face looks: full from above, about half on the sides, the carpet's red bounce from below; darker near the floor.
        vec3 pr = texture2D(uProbe, (vCkXZ - uProbeBox.xy) * uProbeBox.zw).rgb;
        vec3 here = pr * pr * uExpo;
        float occ = mix(0.5, 1.0, smoothstep(0.0, 0.9, vCkY));
        vec3 light = here * (0.3 + 0.62 * max(n.y, 0.0) + 0.42 * (1.0 - abs(n.y))) + here * vec3(0.55, 0.28, 0.24) * 0.35 * max(-n.y, 0.0) + 0.02;
        light *= occ;
        vec3 outgoingLight = diffuseColor.rgb * light;
        if (code == 4.0 || code == 6.0) {
          float fr = pow(1.0 - max(dot(normalize(vCkV), n), 0.0), 2.5);
          outgoingLight += (code == 4.0 ? 0.55 : 0.12) * (diffuseColor.rgb + 0.1) * (0.25 + fr);
        }
        diffuseColor.a = 1.0;`);
  };
  m.customProgramCacheKey = () => 'casino-prop';
  return m;
}

/** Everything that glows: steady, marquee chase (0.25 / 0.5 / 0.75) and blinking LEDs (0.1). */
function litMaterial(instanced = false): THREE.MeshBasicMaterial {
  // Signs and lenses sit a centimetre off the room's faces: they must win over its depth offset.
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCkP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ckP4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        ckP4 = instanceMatrix * ckP4;
        #endif
        vCkP = (modelMatrix * ckP4).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vCkP;\nfloat ckH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float a = vColor.a, k = 1.3;
        if (a < 0.17) {
          float r = ckH(floor(vCkP * 40.0));
          k = step(0.45, fract(uTime * (0.7 + 3.0 * r) + r * 7.0)) * 1.6 + 0.08;
        } else if (a < 0.9) {
          float ph = floor(a * 4.0 + 0.5) - 1.0;
          k = mod(floor(uTime * 6.0), 3.0) == ph ? 1.7 : 0.45;
        }
        ${instanced ? 'k *= 1.0 + 0.25 * sin(uTime * 2.0 + vCkP.x * 3.0 + vCkP.z);' : ''}
        diffuseColor.rgb *= k;
        diffuseColor.a = 1.0;`);
  };
  m.customProgramCacheKey = () => 'casino-lit' + (instanced ? 'i' : '');
  return m;
}

/** The crystal chandeliers (ck_p_chand, instanced): code from the vertex alpha. 0.93 cut crystal: dim glass that flashes
 * where its facet mirrors one of three lamps toward the eye (so the sparkle moves as you walk), a slow twinkle, a touch of
 * rainbow; 0.4 brass; 1.0 a lamp (the candles and the core). Not tone mapped, so the glints catch the bloom. */
function crystalMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCkP;\nvarying vec3 vCkN;\nvarying vec3 vCkL;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 ckM = modelMatrix;
        #ifdef USE_INSTANCING
        ckM = modelMatrix * instanceMatrix;
        #endif
        vCkP = (ckM * vec4(transformed, 1.0)).xyz; vCkN = normalize(mat3(ckM) * normal); vCkL = transformed;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; varying vec3 vCkP; varying vec3 vCkN; varying vec3 vCkL;
        float ckH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float a = vColor.a;
        vec3 V = normalize(cameraPosition - vCkP);
        vec3 N = normalize(vCkN); if (dot(N, V) < 0.0) N = -N;
        vec3 R = reflect(-V, N);
        if (a > 0.88 && a < 0.97) {
          float h = ckH(floor(vCkL * 37.0));
          float g = pow(max(dot(R, normalize(vec3(0.35, 0.9, 0.25))), 0.0), 48.0)
                  + pow(max(dot(R, normalize(vec3(-0.7, 0.35, -0.4))), 0.0), 64.0)
                  + pow(max(dot(R, normalize(vec3(0.2, -0.2, 0.95))), 0.0), 64.0);
          float tw = step(0.975, fract(uTime * 0.45 + h * 23.0)) * (0.6 + h);
          float fr = pow(1.0 - abs(dot(V, N)), 2.0);
          vec3 rb = 0.55 + 0.45 * cos(6.2831 * (h + dot(R, vec3(0.7)) + vec3(0.0, 0.33, 0.67)));
          vec3 core = vec3(1.0, 0.8, 0.52) * (0.22 + 0.5 * smoothstep(0.6, 0.05, length(vCkL.xz)));
          diffuseColor.rgb = diffuseColor.rgb * (0.16 + 0.42 * fr) + core + (g * 3.2 + tw * 2.4) * mix(vec3(1.0), rb, 0.55);
        } else if (a > 0.3 && a < 0.5) {
          float s = pow(max(dot(R, vec3(0.0, -1.0, 0.0)), 0.0), 3.0) * 0.6 + pow(max(dot(R, normalize(vec3(0.3, 0.8, 0.3))), 0.0), 16.0) * 1.4;
          diffuseColor.rgb *= 0.35 + s + 0.25 * (1.0 - abs(N.y));
        } else {
          diffuseColor.rgb *= 1.55 + 0.08 * sin(uTime * 7.0 + ckH(floor(vCkP * 3.0)) * 40.0);
        }
        diffuseColor.a = 1.0;`);
  };
  m.customProgramCacheKey = () => 'casino-crystal';
  return m;
}

/** The one interior (made with the casino block), for unit 5's board; null until the block is built. */
export let casinoInteriorRef: CasinoInterior | null = null;

export class CasinoInterior {
  readonly group = new THREE.Group();
  /** The six CRT faces of the Telnet Game Room (index = layout crt i): give one a canvas texture with setCrtTexture. */
  readonly crts: THREE.Mesh[] = [];
  /** The public board's screen (unit 5 puts its canvas on it with setBoardTexture). */
  board: THREE.Mesh | null = null;
  /** True while the camera is inside the gaming floor. */
  inside = false;
  /** True once the kit has loaded (the exterior hides its painted inner-door glow then). */
  live = false;
  private state: 'idle' | 'loading' | 'done' = 'idle';
  private crtGroup = new THREE.Group();
  private leaves: { mesh: THREE.Object3D; x0: number; dir: number }[] = [];
  private open = 0;
  private folk: Person[] = [];
  private cam = new THREE.Vector3();
  private culled = 0;
  private farWas = 0;
  private bootTex: THREE.CanvasTexture | null = null;
  private bloomOff = false;

  constructor(private game: Game, parent: THREE.Object3D) {
    this.group.name = 'casino-interior';
    casinoInteriorRef = this;
    this.group.visible = false;
    this.crtGroup.name = 'casino-crts';
    parent.add(this.group);
  }

  /** Unit 5b: a CRT's canvas (flipY = false, as for the board); null puts the boot screen back. */
  setCrtTexture(i: number, tex: THREE.Texture | null): void {
    const m = this.crts[i]?.material as THREE.MeshBasicMaterial | undefined;
    if (!m) return;
    m.map = tex ?? this.bootTex; m.needsUpdate = true;
  }

  /** Unit 5: the board's canvas. Note the kit's UVs are glTF's: give a CanvasTexture flipY = false. */
  setBoardTexture(tex: THREE.Texture): void {
    const m = this.board?.material as THREE.MeshBasicMaterial | undefined;
    if (!m) return;
    m.map = tex; m.needsUpdate = true;
  }

  update(dt: number): void {
    U.uTime.value = (U.uTime.value + dt) % 3600;
    const cam = this.game.camera.getWorldPosition(this.cam);
    const x = cam.x - CS.CX, z = cam.z - CS.CZ, I = CASINO_LAYOUT.interior;
    const near = Math.hypot(x, z - 20) < SHOW_NEAR;
    if (near && this.state === 'idle') { this.state = 'loading'; void this.load(); }
    this.inside = x > I.x0 - 0.3 && x < I.x1 + 0.3 && z > I.z0 - 0.2 && z < I.z1 + 0.3 && cam.y < 6;
    // The night's low bloom bar is for streets: in here the lamps and the crystal would flood the picture white.
    const deep = this.inside && z > I.z0 + 1.5 && this.state === 'done';
    if (deep !== this.bloomOff) { nightBloom.scale = deep ? 0 : 1; this.bloomOff = deep; }
    // In the vestibule or out on the drive in line with the doorway, the floor shows through the glass.
    const front = z <= I.z0 && z > -40 && Math.abs(x) < 4 + (I.z0 - z) * 0.9 && cam.y < 12;
    const show = this.state === 'done' && (this.inside || front);
    if (show !== this.group.visible) this.group.visible = show;
    this.crtGroup.visible = show && this.inside && x < -8 && z > 26;
    this.cullOutside(this.inside && z > I.z0 + 2 ? (z > I.z0 + 6 ? FAR_DEEP : FAR_IN) : 0);
    // The inner doors slide for the player (or the camera) within 3.5 m of them.
    const p = this.game.player;
    const px = (p ? p.x : cam.x) - CS.CX, pz = (p ? p.z : cam.z) - CS.CZ;
    const want = Math.abs(px) < 3.5 && Math.abs(pz - I.z0) < 3.5 ? 1 : 0;
    this.open += Math.sign(want - this.open) * Math.min(Math.abs(want - this.open), dt * 1.8);
    const e = this.open * this.open * (3 - 2 * this.open);
    for (const lf of this.leaves) lf.mesh.position.x = lf.x0 + lf.dir * 1.32 * e;
    this.people(near && this.state === 'done' && Math.hypot(px, pz - 20) < 60);
  }

  /**
   * Inside, the walls hide everything but the doorway: draw the world only to FAR_IN, or FAR_DEEP once past the
   * vestibule (the room's far corner is 60 m off; through the doorway the drive and the plaza), and rest the sun's
   * shadow map. Put back the moment the camera is in the vestibule or outside.
   */
  private cullOutside(far: number): void {
    if (far === this.culled) return;
    const cam = this.game.camera as THREE.PerspectiveCamera, r = this.game.renderer;
    if (far && !this.culled) { this.farWas = cam.far; r.shadowMap.autoUpdate = false; }
    if (far) cam.far = Math.min(this.farWas, far);
    else { cam.far = this.farWas || cam.far; r.shadowMap.autoUpdate = true; r.shadowMap.needsUpdate = true; }
    this.culled = far;
    cam.updateProjectionMatrix();
  }

  /** The patrons, dealers, cashiers and the bartender: in the room only while the player is near it. */
  private people(on: boolean): void {
    const g = this.game;
    if (on && !this.folk.length) {
      CASINO_LAYOUT.folk.forEach((f, i) => {
        const pp = g.people.spawn(CS.CX + f.x, CS.CZ + f.z, f.h, g.people.randomLook());
        pp.pose = f.pose; pp.bench = f.pose === 'sit'; pp.speed = 0; pp.health = 100; pp.visible = true;
        pp.y = F + (f.pose === 'sit' ? (f.y ?? 0.5) - 0.03 : 0);
        g.people.settle(pp); // already seated when first seen, not sitting down from standing
        this.folk.push(pp);
        void i;
      });
    } else if (!on && this.folk.length) {
      for (const pp of this.folk) g.people.remove(pp);
      this.folk = [];
    } else if (on && this.folk[0] && !g.people.list.includes(this.folk[0])) {
      this.folk = [];   // the crowd was cleared (a new game): put them back next frame
    }
  }

  private async load(): Promise<void> {
    const [buf, lm, probe] = await Promise.all([assets.bytes('models/casino_kit.glb'), loadTexture('models/casino_kit_l.webp', false, false),
      CASINO_LAYOUT.probe ? loadTexture('models/casino_kit_p.webp', true, false) : Promise.resolve(null)]);
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) { this.state = 'idle'; return; }
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingSphere(); geo.set(o.name, m.geometry); } });
    if (lm) { lm.wrapS = lm.wrapT = THREE.ClampToEdgeWrapping; lm.colorSpace = THREE.NoColorSpace; lm.needsUpdate = true; }
    U.uLm.value = lm ?? canvasTex(4, 4, (c) => { c.fillStyle = '#9a9a9a'; c.fillRect(0, 0, 4, 4); });
    U.uCarpet.value = carpetTex();
    const P = CASINO_LAYOUT.probe;
    if (probe && P) {
      probe.wrapS = probe.wrapT = THREE.ClampToEdgeWrapping; probe.colorSpace = THREE.NoColorSpace; probe.needsUpdate = true;
      U.uProbe.value = probe;
      U.uProbeBox.value.set(CS.CX + P.x0, CS.CZ + P.z0, 1 / (P.x1 - P.x0), 1 / (P.z1 - P.z0));
    } else U.uProbe.value = canvasTex(4, 4, (c) => { c.fillStyle = '#b4aa9c'; c.fillRect(0, 0, 4, 4); });
    const at = (o: THREE.Object3D) => { o.position.set(CS.CX, 0, CS.CZ); o.updateMatrix(); o.matrixAutoUpdate = false; this.group.add(o); return o; };
    const room = geo.get('ck_room');
    if (room) {
      const uv = room.getAttribute('uv');
      if (uv) { room.setAttribute('lmuv', uv); room.deleteAttribute('uv'); }
      const mesh = new THREE.Mesh(room, roomMaterial()); mesh.name = 'casino-room'; at(mesh);
      // Other places put the scale back to 1 in their own updates; this runs after all of them, as the frame draws.
      mesh.onBeforeRender = () => { if (this.bloomOff) nightBloom.scale = 0; };
    }
    const deco = geo.get('ck_deco');
    const prop = propMaterial();
    if (deco) {
      const dm = propMaterial(); dm.polygonOffset = true; dm.polygonOffsetFactor = -2; dm.polygonOffsetUnits = -8;
      const mesh = new THREE.Mesh(deco, dm); mesh.name = 'casino-deco'; at(mesh);
    }
    const litG = geo.get('ck_lit');
    if (litG) { const mesh = new THREE.Mesh(litG, litMaterial()); mesh.name = 'casino-glow'; at(mesh); }
    // Instanced props.
    const L = CASINO_LAYOUT.props, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
    const inst = (name: string, mat: THREE.Material, list: number[][], each?: (im: THREE.InstancedMesh, i: number, it: number[]) => void) => {
      const g = geo.get(name);
      if (!g || !list.length) return null;
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((it, i) => { q.setFromAxisAngle(up, it[2]); m4.compose(pos.set(CS.CX + it[0], F, CS.CZ + it[1]), q, one); im.setMatrixAt(i, m4); each?.(im, i, it); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.name = 'casino-' + name;
      this.group.add(im);
      return im;
    };
    inst('ck_p_slot', prop, L.slot);
    inst('ck_p_stool', prop, L.stool);
    inst('ck_p_chair', prop, L.chair);
    // The crystal chandeliers: one instanced draw, hung from the beams, each at its own size.
    const chG = geo.get('ck_p_chand');
    if (chG && CASINO_LAYOUT.chand.length) {
      const ch = CASINO_LAYOUT.chand;
      const im = new THREE.InstancedMesh(chG, crystalMaterial(), ch.length);
      const sc = new THREE.Vector3();
      ch.forEach((c, i) => { q.setFromAxisAngle(up, i * 0.7); m4.compose(pos.set(CS.CX + c[0], CASINO_LAYOUT.beam - 0.15, CS.CZ + c[1]), q, sc.setScalar(c[2])); im.setMatrixAt(i, m4); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.name = 'casino-chandeliers';
      this.group.add(im);
    }
    const tint = new THREE.Color();
    const sl = inst('ck_p_slotlit', litMaterial(true), L.slot, (im, i, it) => im.setColorAt(i, tint.setHex(it[4] ?? 0xffffff).convertSRGBToLinear()));
    if (sl?.instanceColor) sl.instanceColor.needsUpdate = true;
    const scrG = geo.get('ck_p_scr');
    if (scrG) {
      scrG.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(L.slot.map((s) => s[3] ?? 0)), 1));
      const sm = new THREE.MeshBasicMaterial({ map: screensTex(), toneMapped: false, color: new THREE.Color(1.25, 1.25, 1.25) });
      sm.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTile;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + aTile) / 8.0;');
      };
      sm.customProgramCacheKey = () => 'casino-scr';
      inst('ck_p_scr', sm, L.slot);
    }
    // The CRTs (one material each: the canvas slots) and the board.
    this.bootTex = tgrBootTex();
    for (let k = 0; k < 6; k++) {
      const g = geo.get(`ck_crt_${k}`);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.bootTex, toneMapped: false, color: new THREE.Color(1.15, 1.15, 1.15) }));
      mesh.name = `casino-crt-${k}`; mesh.position.set(CS.CX, 0, CS.CZ); mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
      this.crtGroup.add(mesh); this.crts.push(mesh);
    }
    this.group.add(this.crtGroup);
    const bg = geo.get('ck_board');
    if (bg) { this.board = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ map: boardTex(), toneMapped: false })); this.board.name = 'casino-board'; at(this.board); }
    this.doors();
    this.state = 'done'; this.live = true;
    // Built 90 m out and hidden until the doorway: draw each program once out of sight and send the textures up a frame at
    // a time now, as Pardon's does, not all on the frame the room first shows (audit WLD2-PERF-03).
    prime(this.group);
  }

  /** The inner doors at z = 4: two sliding glass leaves in bronze frames, fixed glass either side and a transom light. */
  private doors(): void {
    const z = CASINO_LAYOUT.interior.z0, H = 2.6 - F + 0.18, W = 1.45;
    const frame = new THREE.MeshBasicMaterial({ color: 0x2a2420 });
    const glass = new THREE.MeshBasicMaterial({ color: 0x9fb8b4, transparent: true, opacity: 0.14, depthWrite: false });
    const fr = mergeGeometries([
      new THREE.BoxGeometry(W, 0.1, 0.05).translate(0, 0.05, 0), new THREE.BoxGeometry(W, 0.1, 0.05).translate(0, H - 0.05, 0),
      new THREE.BoxGeometry(0.07, H, 0.05).translate(-W / 2 + 0.035, H / 2, 0), new THREE.BoxGeometry(0.07, H, 0.05).translate(W / 2 - 0.035, H / 2, 0),
      new THREE.BoxGeometry(0.04, 0.5, 0.07).translate(W / 2 - 0.15, 1.05, 0),
    ]);
    const pane = new THREE.PlaneGeometry(W - 0.14, H - 0.2).translate(0, H / 2, 0);
    for (const [x0, dir] of [[-W / 2, -1], [W / 2, 1]] as [number, number][]) {
      const leaf = new THREE.Group();
      leaf.position.set(CS.CX + x0, F, CS.CZ + z + 0.06);
      leaf.add(new THREE.Mesh(fr, frame));
      const pm = new THREE.Mesh(pane, glass); pm.renderOrder = 3; leaf.add(pm);
      this.group.add(leaf);
      this.leaves.push({ mesh: leaf, x0: CS.CX + x0, dir });
    }
    const fixed: THREE.BufferGeometry[] = [];
    for (const [a, b] of [[-4, -3], [-3, -1.5], [1.5, 3], [3, 4]]) fixed.push(new THREE.PlaneGeometry(b - a - 0.1, 2.4 - F).translate(CS.CX + (a + b) / 2, F + (2.4 - F) / 2 + 0.1, CS.CZ + z - 0.03));
    fixed.push(new THREE.PlaneGeometry(7.9, 0.66).translate(CS.CX, 3.05, CS.CZ + z - 0.03));
    const fg = new THREE.Mesh(mergeGeometries(fixed), glass); fg.renderOrder = 3; fg.name = 'casino-glass';
    this.group.add(fg);
    void frame;
  }
}
