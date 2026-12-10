// Photorealism unit 8: streets and buildings up close. Fixes U3 (Dec 10): cheaper on medium and high, and a light
// version on phones.
//
// One tileable data sheet made in Blender (tools/blender/streetdetail.py -> public/textures/detail.webp, 512^2):
//   R, G  the normal of real aggregate (stones in a binder, pits, grit)     B  the stones' albedo
//   A     a soft blotch field, read at a much coarser scale for tone, stains, damp and grime.
// Read in WORLD space by the city's own materials (materials.ts calls urbanHook from their onBeforeCompile), so it
// never lines up with the painted sheets' repeats and breaks them up:
//   ground  road, asphalt, sidewalk, cobble: aggregate up close (albedo, and relief on high), a macro tone that wanders
//           over tens of metres, per-slab tone and old stains on the sidewalks; puddles follow the macro field too.
//   wall    the four facade sheets (and on high the plain paint and the shopfront kit): a macro tone and rain streaks
//           down the wall, none on tops of things;
//           and the windows (the sheets' glass, found by its metalness) become rooms. Interior mapping: each 8x8 cell of
//           the sheet is a room behind the glass with a floor, ceiling, back and side walls, seen in parallax, with
//           blinds and curtains at the glass; dim by day under a fresnel reflection, and at night the lit windows of the
//           glow sheet light their room rather than a flat card.
// Cost (U3): the aggregate fetch and the relief only where they show (inside 70 m / 30 m, read with explicit gradients
// so the branch is real), cell decisions from one sine-free hash per cell, a repair patch's edges worked out only in
// the one block in eleven that has one, a wall's along-the-wall coordinate from the vertex shader (it is linear on a
// face), rain streaks only inside 140 m.
//
// Phones (low, Lambert): urbanLowHook. One fetch of a 256^2 sheet baked here at load from the same file (phoneSheet):
//   R macro tone, G dark lines (tar-sealed cracks and the seams round repair patches), B the patches, A stains;
// over 20 m of ground. Windows (glass found by its painted colour: blue over red, and dark) get a cheap room: the
// back wall at a fixed depth in parallax, floor, ceiling and side walls where the ray leaves it, a blind or curtains.
// The sheet loads a moment after boot; until it arrives a neutral texel stands in (no change at all).

import * as THREE from 'three';
import { assets } from '../core/assets';

const NEUTRAL = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
NEUTRAL.needsUpdate = true;
const NEUTRAL_LOW = new THREE.DataTexture(new Uint8Array([128, 0, 0, 128]), 1, 1);
NEUTRAL_LOW.needsUpdate = true;

/** Shared by reference by every program that reads them. */
export const URB = {
  tex: { value: NEUTRAL as THREE.Texture },
  /** How bright an unlit room is behind the glass (day light falling in); setNight() moves it. */
  room: { value: 0.12 },
  /** 0 with `?urb=0` (the before picture): the SpeedScan tower's windows go back to blue mirrors too. */
  on: { value: new URLSearchParams(location.search).get('urb') === '0' ? 0 : 1 },
  /** Phones' cheap room (materials.ts sets it before the tower loads): the tower's program reads urbRoomLite. */
  lite: false,
  /** Test switches, read live (scratch probes; window.__urb): x ground, y the SpeedScan tower's rooms, z wall weather, w rooms. */
  dbg: { value: new THREE.Vector4(1, 1, 1, 1) },
};
(globalThis as unknown as { __urb: typeof URB }).__urb = URB;

/** The phones' sheet: R tone, G dark lines, B patches, A stains (see the header). Metres per repeat. */
export const LOW_TILE_M = 20;

let asked = false;
/** Fetch the sheet once. `low`: bake the phones' small sheet from it instead. */
export function loadUrbanDetail(low = false): void {
  if (asked) return;
  asked = true;
  if (low) URB.tex.value = NEUTRAL_LOW;
  // Through the one download queue (core/assets.ts), decoded without premultiplying or colour conversion: it is data.
  if (typeof createImageBitmap !== 'function' || URBX.includes('NOTEX')) return;
  void assets.blob('textures/detail.webp').then(async (b) => {
    if (!b || !b.type.startsWith('image/')) return;
    const img = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = low ? phoneSheet(img) : new THREE.Texture(img as unknown as HTMLImageElement);
    if (!t) return;
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = low ? 1 : 2; // 8 cost a little more at grazing angles on the Iris Xe and showed nothing more
    t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.needsUpdate = true;
    URB.tex.value = t;
  }).catch(() => { /* keep the neutral texel */ });
}

/** 256^2 over LOW_TILE_M metres, from the blotch field (A) of the big sheet. About 3 ms of CPU once. */
function phoneSheet(img: ImageBitmap): THREE.DataTexture | null {
  const S = 512, N = 256;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const c = cv.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  c.drawImage(img, 0, 0, S, S);
  const src = c.getImageData(0, 0, S, S).data;
  // The blotch field at any scale k (whole numbers keep it tiling), offset (ox, oy) in repeats, bilinear.
  const A = (u: number, v: number, k: number, ox: number, oy: number): number => {
    const x = ((u * k + ox) % 1 + 1) % 1 * S, y = ((v * k + oy) % 1 + 1) % 1 * S;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const p = (i: number, j: number): number => src[(((j % S) * S + (i % S)) << 2) + 3];
    return ((p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy) / 255;
  };
  // Repair patches: a few rectangles a repeat (world-aligned like the big sheet's), in metres, wrapping.
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const patches: number[][] = [];
  for (let i = 0; i < 4; i++) patches.push([rnd() * LOW_TILE_M, rnd() * LOW_TILE_M, 1.6 + rnd() * 2.2, 1.4 + rnd() * 3.4]);
  const out = new Uint8Array(N * N * 4), m = LOW_TILE_M / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, x = i * m, y = j * m;
    const tone = A(u, v, 1, 0.37, 0.71);
    // Cracks: contours of a finer field, only where a third says the road has cracked; a line ~1.5 texels wide.
    const ck = A(u, v, 2, 0.61, 0.27), gate = Math.min(1, Math.max(0, (A(u, v, 1, 0.13, 0.52) - 0.5) / 0.1));
    let line = Math.max(0, 1 - Math.abs(ck - 0.5) / 0.02) * gate;
    let patch = 0;
    for (const [px, py, w, h] of patches) {
      const dx = ((x - px) % LOW_TILE_M + LOW_TILE_M) % LOW_TILE_M, dy = ((y - py) % LOW_TILE_M + LOW_TILE_M) % LOW_TILE_M;
      if (dx < w && dy < h) {
        patch = 1; line = 0;
        const e = Math.min(dx, w - dx, dy, h - dy);
        if (e < 0.1) line = Math.max(line, 0.7 * (1 - e / 0.1));
      }
    }
    const o = (j * N + i) << 2;
    out[o] = Math.round(tone * 255);
    out[o + 1] = Math.round(Math.min(1, line) * 255);
    out[o + 2] = patch ? 160 + Math.round(95 * A(u, v, 4, 0.2, 0.9)) : 0;
    out[o + 3] = Math.round(A(u, v, 3, 0.81, 0.33) * 255);
  }
  const t = new THREE.DataTexture(out, N, N);
  return t;
}

export type UrbKind = 'road' | 'walk' | 'wall';
export interface UrbOpts {
  /** Ground: strength of the aggregate's albedo, the macro tone, and the relief. */
  fine?: number; macro?: number; relief?: number;
  /** Sidewalk slabs (metres) for a per-slab tone; roads: the share of blocks with a repair patch. 0 = none. */
  slab?: number;
  /** Wall: the room cell's size in metres [bay, floor] ([0, 0]: no rooms, for atlases and plain walls) and the glass's
   *  metalness (curtain walls mirror more; negative: leave the glass as painted). */
  cell?: [number, number]; glassMetal?: number;
  /** High: relief from the sheet's normal. */
  hi?: boolean;
}

const f = (v: number): string => v.toFixed(4);
// Scratch probe: `?urbx=room,streak,patch,crack,fine,walk,macro` compiles those parts out (cost by part).
const URBX = (new URLSearchParams(location.search).get('urbx') ?? '').split(',').filter(Boolean).map((k) => `#define URBX_${k.toUpperCase()}
`).join('');

/** Edits a MeshStandardMaterial program in place. Call last in the material's own onBeforeCompile. */
export function urbanHook(sh: THREE.WebGLProgramParametersWithUniforms, kind: UrbKind, o: UrbOpts = {}): void {
  sh.uniforms.uUrbTex = URB.tex;
  sh.uniforms.uUrbRoom = URB.room;
  sh.uniforms.uUrbDbg = URB.dbg;
  // Per-material numbers go in as uniforms, never as text: programs are shared by the hook's text (snowCover.ts's
  // cache key), so two materials with the same hook must compile to the same program.
  const cell = o.cell ?? [3.4, 3.4];
  sh.uniforms.uUrbK = { value: new THREE.Vector4(o.fine ?? 0.5, o.macro ?? 0.25, o.relief ?? 0.6, o.slab ?? 0) };
  sh.uniforms.uUrbCell = { value: new THREE.Vector3(cell[0], cell[1], o.glassMetal ?? 0.1) };
  if (URBX.includes('EMPTY')) return;
  const wall = kind === 'wall';
  // Walls: x = along the wall (T = up x N), y = height, z = how upright the face is (1 wall, 0 roof).
  // No varyings (U3): the world position comes back from vViewPosition and the world normal from vNormal. Extra
  // interpolants were the whole of unit 8's cost on the Iris Xe (the city is millions of small triangles).
  const defs = `#define URB_${kind.toUpperCase()}\n${o.hi ? '#define URB_HI\n' : ''}` + URBX;
  let fs = defs + 'uniform sampler2D uUrbTex;\nuniform vec4 uUrbDbg;\nuniform float uUrbRoom;\nuniform vec4 uUrbK;\nuniform vec3 uUrbCell;\n'
    + URB_FUNCS + sh.fragmentShader;

  if (!wall) {
    // Ground. urbMacro is read again by the puddles (materials.ts soaks) when the hook runs after theirs.
    fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 urbWp = ( - vViewPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );
      float urbDist = length( vViewPosition );
      #ifdef URBX_MACRO
      float urbMacro = 0.0;
      #else
      float urbMacro = texture2D( uUrbTex, urbWp.xz * ${f(1 / 31)} + vec2( 0.37, 0.71 ) ).a - 0.5;
      #endif
      // The aggregate only inside 70 m (it has faded out by then): an explicit-gradient read, so the branch is real.
      float urbNear = 1.0 - smoothstep( 25.0, 70.0, urbDist );
      vec4 urbF = vec4( 0.5 );
      #ifndef URBX_FINE
      if ( urbNear > 0.0 && uUrbDbg.x > 0.5 ) {
        vec2 urbUv = urbWp.xz * ${f(1 / 1.6)};
        urbF = textureGrad( uUrbTex, urbUv, dFdx( urbUv ), dFdy( urbUv ) );
      }
      #endif
      float urbFine = ( urbF.b - 0.5 ) * urbNear;
      diffuseColor.rgb *= ( 1.0 + uUrbK.x * urbFine ) * ( 1.0 + uUrbK.y * urbMacro );
      #ifdef URB_ROAD
      if ( uUrbK.w * uUrbDbg.x > 0.0 ) {
        // Repairs: one block of road in so many is a newer patch, darker and closer-grained, edged with a tar seam.
        // World-aligned (the island's grid is), offset per row so the patches do not line up. One hash per block, and
        // the edges are worked out only in a block that has a patch.
        vec2 urbPs = vec2( 4.1, 6.3 );
        vec2 urbPq = urbWp.xz / urbPs; urbPq.x += 0.5 * urbHash( vec2( floor( urbPq.y ), 3.0 ) );
        vec2 urbPc = floor( urbPq );
        vec4 urbPh = urbHash4( urbPc + 11.0 );
        float urbPatch = 0.0;
        #ifndef URBX_PATCH
        if ( urbPh.x > 1.0 - uUrbK.w ) {
          vec2 urbPf = urbPq - urbPc;
          vec2 urbPe = 0.12 + 0.2 * urbPh.yz, urbPe2 = 1.0 - urbPe * vec2( 0.6, 1.3 );
          vec2 urbPin = step( urbPe, urbPf ) * step( urbPf, urbPe2 );
          urbPatch = urbPin.x * urbPin.y;
          vec2 urbPd = min( abs( urbPf - urbPe ), abs( urbPf - urbPe2 ) ) * urbPs;
          vec2 urbPo = step( urbPe - 0.02, urbPf ) * step( urbPf, urbPe2 + 0.02 );
          float urbSeam = ( 1.0 - smoothstep( 0.02, 0.06, min( urbPd.x, urbPd.y ) ) ) * urbPo.x * urbPo.y;
          diffuseColor.rgb *= ( 1.0 - ( 0.2 + 0.14 * urbPh.w ) * urbPatch ) * ( 1.0 - 0.3 * urbSeam );
        }
        #endif
        // Tar-sealed cracks: contour lines of a mid-scale field, only where a second field says the road has cracked.
        float urbCm = smoothstep( 0.16, 0.3, urbMacro + 0.12 ) * ( 1.0 - urbPatch ) * ( 1.0 - smoothstep( 40.0, 90.0, urbDist ) );
        #ifndef URBX_CRACK
        if ( urbCm > 0.0 ) {
          vec2 urbCu = urbWp.xz * ${f(1 / 11)} + vec2( 0.61, 0.27 );
          float urbCk = textureGrad( uUrbTex, urbCu, dFdx( urbCu ), dFdy( urbCu ) ).a;
          float urbCrack = ( 1.0 - smoothstep( 0.0, 0.006 + fwidth( urbCk ), abs( urbCk - 0.5 ) ) ) * urbCm;
          diffuseColor.rgb *= 1.0 - 0.5 * urbCrack;
        }
        #endif
        urbFine *= 1.0 - 0.6 * urbPatch;
      }
      #else
      #ifndef URBX_WALK
      if ( uUrbK.w * uUrbDbg.x > 0.0 ) {
        vec2 urbQ = urbWp.xz / uUrbK.w, urbCell = floor( urbQ );
        vec4 urbH = urbHash4( urbCell );
        diffuseColor.rgb *= 0.93 + 0.12 * urbH.x;
        // An old stain on one slab in five: a soft dark blot where something was spilt or a bin stood.
        vec2 urbIn = urbQ - urbCell - 0.5 - 0.25 * ( urbH.zw - 0.5 );
        float urbSt = step( 0.8, urbH.y ) * ( 1.0 - smoothstep( 0.08, 0.3 + 0.1 * urbF.a, length( urbIn ) ) );
        diffuseColor.rgb *= 1.0 - 0.22 * urbSt;
        // The joints hold dirt, and here and there a weed or a tuft of moss.
        vec2 urbJ = abs( fract( urbQ + 0.5 ) - 0.5 ) * uUrbK.w;
        float urbJoint = 1.0 - smoothstep( 0.015, 0.07, min( urbJ.x, urbJ.y ) );
        diffuseColor.rgb *= 1.0 - 0.18 * urbJoint * ( 0.6 + 0.8 * urbF.a );
        float urbWeed = urbJoint * smoothstep( 0.6, 0.75, urbF.a ) * step( 0.55, fract( urbH.x * 7.13 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.12, 0.16, 0.06 ) * ( 0.7 + 0.6 * urbF.b ), urbWeed * 0.85 );
      }
      #endif
      #endif`);
    fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp( roughnessFactor * ( 1.0 + 0.5 * urbFine ) * ( 1.0 - 0.25 * urbMacro ), 0.03, 1.0 );`);
    if (o.hi) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if ( urbDist < 30.0 ) {
        vec2 urbD = ( urbF.rg - 0.5 ) * uUrbK.z * ( 1.0 - smoothstep( 8.0, 30.0, urbDist ) );
        normal = normalize( normal + ( viewMatrix * vec4( urbD.x, 0.0, urbD.y, 0.0 ) ).xyz );
      }`);
  } else {
    fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 urbWp = ( - vViewPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );
      vec3 urbWn = normalize( ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz );
      vec2 urbNh = normalize( urbWn.xz + 1e-5 );
      // x along the wall (T = up x N), y height, z how upright the face is (1 wall, 0 roof).
      vec3 urbWa = vec3( urbWp.x * urbNh.y - urbWp.z * urbNh.x, urbWp.y, 1.0 - smoothstep( 0.3, 0.7, abs( urbWn.y ) ) );
      float urbDist = length( vViewPosition );
      float urbU = urbWa.x;
      #ifdef URBX_MACRO
      float urbMacro = 0.0;
      #else
      float urbMacro = texture2D( uUrbTex, urbWa.xy * ${f(1 / 17)} + vec2( 0.21, 0.64 ) ).a - 0.5;
      #endif
      // Rain streaks: the blotch field stretched forty times down the wall, strongest under the sills of each floor.
      // Past 140 m they are a pixel or two wide: not read at all.
      float urbStreak = 0.0;
      #ifndef URBX_STREAK
      if ( urbDist < 140.0 && urbWa.z * uUrbDbg.z > 0.0 ) {
        vec2 urbSu = vec2( urbU * ${f(1 / 2.2)}, urbWp.y * ${f(1 / 70)} ) + vec2( 0.5, 0.1 );
        urbStreak = smoothstep( 0.52, 0.8, textureGrad( uUrbTex, urbSu, dFdx( urbSu ), dFdy( urbSu ) ).a ) * ( 1.0 - smoothstep( 110.0, 140.0, urbDist ) );
      }
      #endif
      #ifdef USE_MAP
        if ( uUrbCell.x > 0.0 ) urbStreak *= 0.45 + 0.55 * smoothstep( 0.55, 0.05, fract( vMapUv.y * 8.0 ) );
      #endif
      // Only walls weather like this: tops of cornices and sills, roofs, take none of it.
      urbMacro *= urbWa.z; urbStreak *= urbWa.z;
      float urbFine = 0.0;`);
    fs = fs.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      #ifdef URBX_GLASS
      float urbGlass = 0.0;
      #else
      float urbGlass = step( 0.5, metalnessFactor ) * step( 0.0, uUrbCell.z );
      #endif
      metalnessFactor = mix( metalnessFactor, uUrbCell.z, urbGlass );
      diffuseColor.rgb *= mix( ( 1.0 + 0.4 * urbMacro ) * ( 1.0 - 0.3 * urbStreak ), 0.12, urbGlass );
      roughnessFactor = mix( clamp( roughnessFactor * ( 1.0 - 0.2 * urbStreak ), 0.05, 1.0 ), roughnessFactor + 0.04 * urbStreak, urbGlass );`);
    fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if defined( USE_MAP ) && ! defined( URBX_ROOM )
      if ( urbGlass > 0.5 && uUrbCell.x * uUrbDbg.w > 0.0 ) {
        vec3 urbV = - vViewPosition / urbDist;
        urbV = ( vec4( urbV, 0.0 ) * viewMatrix ).xyz;
        vec3 urbN = vec3( urbNh.x, 0.0, urbNh.y );
        vec3 urbT = vec3( urbN.z, 0.0, - urbN.x );
        vec2 urbC = vMapUv * 8.0;
        float urbVn = - dot( urbV, urbN );
        // Past ~120 m a room is a few pixels: its average tone per cell, without the ray.
        vec3 urbRoom = urbDist > 120.0 ? vec3( 0.36, 0.34, 0.31 ) * ( 0.55 + 0.7 * urbHash( floor( urbC ) ) )
          : urbInterior( fract( urbC ), floor( urbC ), vec3( dot( urbV, urbT ) / uUrbCell.x, urbV.y / uUrbCell.y, max( 1e-3, urbVn ) / ( uUrbCell.x * 1.1 ) ) );
        float urbFr = 1.0 - saturate( urbVn ), urbFr2 = urbFr * urbFr;
        urbFr = 0.04 + 0.96 * urbFr2 * urbFr2 * urbFr;
        // A lit window (the glow sheet) lights its room: the shading, not a flat card. Unlit rooms take the day's light.
        totalEmissiveRadiance = totalEmissiveRadiance * urbRoom * 1.4 + urbRoom * uUrbRoom * ( 1.0 - urbFr );
      }
      #endif`);
  }
  sh.fragmentShader = fs;
}

/**
 * Phones (Lambert, low): one fetch of the small sheet on the ground; rooms behind the painted glass of the facades.
 * `road`/`walk` take the tone and slabs, `wall` only the rooms (its glass is found by colour: there is no metalness).
 */
export function urbanLowHook(sh: THREE.WebGLProgramParametersWithUniforms, kind: UrbKind, o: UrbOpts = {}): void {
  sh.uniforms.uUrbTex = URB.tex;
  sh.uniforms.uUrbRoom = URB.room;
  sh.uniforms.uUrbDbg = URB.dbg;
  const cell = o.cell ?? [0, 0];
  sh.uniforms.uUrbK = { value: new THREE.Vector4(o.fine ?? 0.5, o.macro ?? 0.25, o.relief ?? 0.6, o.slab ?? 0) };
  sh.uniforms.uUrbCell = { value: new THREE.Vector3(cell[0], cell[1], o.glassMetal ?? 0.1) };
  const wall = kind === 'wall';
  let fs = `#define URB_${kind.toUpperCase()}\nuniform sampler2D uUrbTex;\nuniform vec4 uUrbDbg;\nuniform float uUrbRoom;\nuniform vec4 uUrbK;\nuniform vec3 uUrbCell;\n`
    + (wall ? URB_FUNCS : URB_HASH) + sh.fragmentShader;
  if (!wall) {
    fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      if ( uUrbDbg.x > 0.5 ) {
        vec2 urbLw = ( ( - vViewPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix ) ).xz * ${f(1 / LOW_TILE_M)};
        vec4 urbS = texture2D( uUrbTex, urbLw );
        diffuseColor.rgb *= 1.0 + uUrbK.y * ( urbS.r - 0.5 );
        #ifdef URB_ROAD
        // Worn asphalt: repair patches (darker), tar seams round them and tar-sealed cracks.
        diffuseColor.rgb *= ( 1.0 - 0.3 * step( 0.01, urbS.b ) * ( 0.6 + 0.4 * urbS.b ) ) * ( 1.0 - 0.5 * urbS.g );
        #else
        if ( uUrbK.w > 0.0 ) {
          // Slabs: a tone each, and an old stain here and there from the sheet's stain field.
          vec2 urbQ = urbLw * ${f(LOW_TILE_M)} / uUrbK.w;
          diffuseColor.rgb *= ( 0.93 + 0.12 * urbHash( floor( urbQ ) ) ) * ( 1.0 - 0.22 * smoothstep( 0.62, 0.78, urbS.a ) );
        }
        #endif
      }`);
  } else {
    fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_MAP
      {
        // Glass is painted blue over red, and dark (textures.ts isGlass); the sheet is in linear light here.
        vec3 urbP = sqrt( max( sampledDiffuseColor.rgb, 0.0 ) );
        float urbGlass = step( urbP.g - 0.01, urbP.b ) * step( 0.07, urbP.b - urbP.r ) * step( urbP.r + urbP.g + urbP.b, 1.49 );
        if ( urbGlass * uUrbDbg.w > 0.5 ) {
          float urbDist = length( vViewPosition );
          vec3 urbV = ( vec4( - vViewPosition / urbDist, 0.0 ) * viewMatrix ).xyz;
          vec3 urbWn = ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz;
          vec3 urbN = normalize( vec3( urbWn.x, 0.0, urbWn.z ) + 1e-5 );
          vec3 urbT = vec3( urbN.z, 0.0, - urbN.x );
          vec2 urbC = vMapUv * 8.0;
          float urbVn = max( 0.05, - dot( urbV, urbN ) );
          vec3 urbRoom = urbDist > 90.0 ? vec3( 0.36, 0.34, 0.31 ) * ( 0.55 + 0.7 * urbHash( floor( urbC ) ) )
            : urbRoomLite( fract( urbC ), floor( urbC ), vec3( dot( urbV, urbT ) / uUrbCell.x, urbV.y / uUrbCell.y, urbVn / ( uUrbCell.x * 1.1 ) ) );
          float urbFr = 1.0 - urbVn, urbFr2 = urbFr * urbFr;
          urbFr = 0.1 + 0.9 * urbFr2 * urbFr2 * urbFr;
          // The painted glass stays as the reflection, stronger at a glance; the room shows through it.
          diffuseColor.rgb *= urbFr;
          totalEmissiveRadiance = totalEmissiveRadiance * urbRoom * 1.4 + urbRoom * uUrbRoom * 1.6 * ( 1.0 - urbFr );
        }
      }
      #endif`);
  }
  sh.fragmentShader = fs;
}

/** Sine-free hashes (Dave Hoskins), cheaper than fract(sin()) and stable at the town's coordinates. */
const URB_HASH = /* glsl */ `
float urbHash( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
vec4 urbHash4( vec2 p ) { vec4 p4 = fract( p.xyxy * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) ); p4 += dot( p4, p4.wzxy + 33.33 ); return fract( ( p4.xxyz + p4.yzzw ) * p4.zywx ); }
`;

/** Hash and the rooms. urbInterior(f, id, d): f = where on the glass (0..1), id = the cell, d = the view ray in room units. */
export const URB_FUNCS = URB_HASH + /* glsl */ `
// At the glass: a blind pulled part way down (two rooms in five) or curtains at the sides (one in four).
vec3 urbGlassDressing( vec3 c, vec2 f, vec4 h ) {
  float blind = step( 0.6, h.y ) * ( 0.15 + 0.7 * h.w );
  if ( f.y > 1.0 - blind ) c = mix( vec3( 0.78, 0.74, 0.66 ), vec3( 0.86 ), h.x ) * ( 0.82 + 0.18 * step( 0.5, fract( f.y * 22.0 ) ) );
  float cur = step( 0.75, h.z ) * 0.2;
  if ( f.x < cur || f.x > 1.0 - cur ) c = mix( vec3( 0.55, 0.22, 0.18 ), vec3( 0.7, 0.66, 0.55 ), h.w ) * ( 0.8 + 0.2 * sin( f.x * 90.0 ) );
  return c;
}
vec3 urbInterior( vec2 f, vec2 id, vec3 d ) {
  vec4 h = urbHash4( id );
  float h0 = h.x, h1 = h.y, h2 = h.z, h3 = h.w;
  // The room is [0,1] x [0,1] x [0,1] behind the glass; the ray enters at (f, 0) going along d (z into the room).
  vec3 p = vec3( f, 0.0 );
  d += vec3( 1e-4 );
  vec3 t = ( step( 0.0, d ) - p ) / d;
  t.z = 1.0 / d.z;
  float tm = min( min( t.x, t.y ), t.z );
  vec3 q = p + d * tm;
  // Paint: walls in a handful of office and flat colours, a darker floor, a pale ceiling.
  vec3 wall = mix( vec3( 0.62, 0.58, 0.5 ), vec3( 0.55, 0.6, 0.62 ), h0 ) * ( 0.75 + 0.35 * h1 );
  vec3 floorC = mix( vec3( 0.28, 0.2, 0.14 ), vec3( 0.3, 0.3, 0.31 ), step( 0.5, h2 ) );
  vec3 c;
  if ( tm == t.z ) {
    c = wall * 0.85;
    // Furniture along the back wall: a dark band (desks, a sofa, shelves) and a picture or a door.
    c *= 1.0 - 0.45 * step( q.y, 0.25 + 0.15 * h3 ) * step( 0.15 + 0.3 * h1, q.x ) * step( q.x, 0.55 + 0.4 * h2 );
    c = mix( c, vec3( 0.2, 0.16, 0.12 ), step( abs( q.x - 0.25 - 0.5 * h0 ), 0.09 ) * step( q.y, 0.72 ) * step( 0.7, h3 ) );
  } else if ( tm == t.y ) {
    c = d.y < 0.0 ? floorC * ( 0.55 + 0.45 * q.z ) : vec3( 0.82 ) * ( 0.7 + 0.3 * ( 1.0 - q.z ) );
  } else {
    c = wall * ( 0.62 + 0.25 * q.z );
  }
  // Depth: further in is darker (the light comes in at the window).
  c *= 1.05 - 0.45 * q.z * q.z;
  return urbGlassDressing( c, f, h );
}
// Phones: the back wall at a fixed depth in parallax; where the ray leaves it, the floor, ceiling or a side wall.
vec3 urbRoomLite( vec2 f, vec2 id, vec3 d ) {
  vec4 h = urbHash4( id );
  vec2 q = f + d.xy * ( 0.7 / d.z );
  vec3 wall = mix( vec3( 0.62, 0.58, 0.5 ), vec3( 0.55, 0.6, 0.62 ), h.x ) * ( 0.75 + 0.35 * h.y );
  vec3 c = wall * ( 1.0 - 0.45 * step( q.y, 0.25 + 0.15 * h.w ) * step( 0.15 + 0.3 * h.y, q.x ) * step( q.x, 0.55 + 0.4 * h.z ) ) * 0.7;
  c = q.y < 0.0 ? mix( vec3( 0.28, 0.2, 0.14 ), vec3( 0.3, 0.3, 0.31 ), step( 0.5, h.z ) ) * 0.75 : q.y > 1.0 ? vec3( 0.72 ) : c;
  if ( q.x < 0.0 || q.x > 1.0 ) c = wall * 0.66;
  return urbGlassDressing( c, f, h );
}
`;
