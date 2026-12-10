// Photorealism unit 8: streets and buildings up close (medium and high; phones keep the plain shelf).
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
// The sheet loads a moment after boot; until it arrives a neutral texel stands in (no change at all).

import * as THREE from 'three';
import { assets } from '../core/assets';

const NEUTRAL = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
NEUTRAL.needsUpdate = true;

/** Shared by reference by every program that reads them. */
export const URB = {
  tex: { value: NEUTRAL as THREE.Texture },
  /** How bright an unlit room is behind the glass (day light falling in); setNight() moves it. */
  room: { value: 0.12 },
  /** 0 with `?urb=0` (the before picture): the SpeedScan tower's windows go back to blue mirrors too. */
  on: { value: new URLSearchParams(location.search).get('urb') === '0' ? 0 : 1 },
};

let asked = false;
/** Fetch the sheet once (high and medium). */
export function loadUrbanDetail(): void {
  if (asked) return;
  asked = true;
  // Through the one download queue (core/assets.ts), decoded without premultiplying or colour conversion: it is data.
  if (typeof createImageBitmap !== 'function') return;
  void assets.blob('textures/detail.webp').then(async (b) => {
    if (!b || !b.type.startsWith('image/')) return;
    const img = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new THREE.Texture(img as unknown as HTMLImageElement);
    t.colorSpace = THREE.NoColorSpace; t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 2; // 8 cost a little more at grazing angles on the Iris Xe and showed nothing more
    t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.needsUpdate = true;
    URB.tex.value = t;
  }).catch(() => { /* keep the neutral texel */ });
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

/** Edits a MeshStandardMaterial program in place. Call last in the material's own onBeforeCompile. */
export function urbanHook(sh: THREE.WebGLProgramParametersWithUniforms, kind: UrbKind, o: UrbOpts = {}): void {
  sh.uniforms.uUrbTex = URB.tex;
  sh.uniforms.uUrbRoom = URB.room;
  // Per-material numbers go in as uniforms, never as text: programs are shared by the hook's text (snowCover.ts's
  // cache key), so two materials with the same hook must compile to the same program.
  const cell = o.cell ?? [3.4, 3.4];
  sh.uniforms.uUrbK = { value: new THREE.Vector4(o.fine ?? 0.5, o.macro ?? 0.25, o.relief ?? 0.6, o.slab ?? 0) };
  sh.uniforms.uUrbCell = { value: new THREE.Vector3(cell[0], cell[1], o.glassMetal ?? 0.1) };
  sh.vertexShader = 'varying vec3 vUrbW;\nvarying vec3 vUrbN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    vUrbW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
    vUrbN = normalize( mat3( modelMatrix ) * objectNormal );`);
  const defs = `#define URB_${kind.toUpperCase()}\n${o.hi ? '#define URB_HI\n' : ''}`;
  let fs = defs + 'uniform sampler2D uUrbTex;\nuniform float uUrbRoom;\nuniform vec4 uUrbK;\nuniform vec3 uUrbCell;\nvarying vec3 vUrbW;\nvarying vec3 vUrbN;\n' + URB_FUNCS + sh.fragmentShader;

  if (kind !== 'wall') {
    // Ground. urbMacro is read again by the puddles (materials.ts soaks) when the hook runs after theirs.
    fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      float urbDist = length( vUrbW - cameraPosition );
      vec4 urbF = texture2D( uUrbTex, vUrbW.xz * ${f(1 / 1.6)} );
      float urbMacro = texture2D( uUrbTex, vUrbW.xz * ${f(1 / 31)} + vec2( 0.37, 0.71 ) ).a - 0.5;
      float urbFine = ( urbF.b - 0.5 ) * ( 1.0 - smoothstep( 25.0, 70.0, urbDist ) );
      diffuseColor.rgb *= ( 1.0 + uUrbK.x * urbFine ) * ( 1.0 + uUrbK.y * urbMacro );
      #ifdef URB_ROAD
      if ( uUrbK.w > 0.0 ) {
        // Repairs: one block of road in so many is a newer patch, darker and closer-grained, edged with a tar seam.
        // World-aligned (the island's grid is), offset per row so the patches do not line up.
        vec2 urbPs = vec2( 4.1, 6.3 );
        vec2 urbPq = vUrbW.xz / urbPs; urbPq.x += 0.5 * urbHash( vec2( floor( urbPq.y ), 3.0 ) );
        vec2 urbPc = floor( urbPq ), urbPf = fract( urbPq );
        float urbPh = urbHash( urbPc + 11.0 );
        vec2 urbPe = 0.12 + 0.2 * vec2( urbHash( urbPc + 2.0 ), urbHash( urbPc + 5.0 ) );
        vec2 urbPin = step( urbPe, urbPf ) * step( urbPf, 1.0 - urbPe * vec2( 0.6, 1.3 ) );
        float urbPatch = step( 1.0 - uUrbK.w, urbPh ) * urbPin.x * urbPin.y;
        vec2 urbPd = min( abs( urbPf - urbPe ), abs( urbPf - 1.0 + urbPe * vec2( 0.6, 1.3 ) ) ) * urbPs;
        float urbSeam = step( 1.0 - uUrbK.w, urbPh ) * ( 1.0 - smoothstep( 0.02, 0.06, min( urbPd.x, urbPd.y ) ) )
          * step( urbPe.x - 0.02, urbPf.x ) * step( urbPf.x, 1.02 - urbPe.x * 0.6 ) * step( urbPe.y - 0.02, urbPf.y ) * step( urbPf.y, 1.02 - urbPe.y * 1.3 );
        diffuseColor.rgb *= ( 1.0 - ( 0.2 + 0.14 * urbH0( urbPh ) ) * urbPatch ) * ( 1.0 - 0.3 * urbSeam );
        // Tar-sealed cracks: contour lines of a mid-scale field, only where a second field says the road has cracked.
        float urbCm = smoothstep( 0.16, 0.3, urbMacro + 0.12 ) * ( 1.0 - urbPatch ) * ( 1.0 - smoothstep( 40.0, 90.0, urbDist ) );
        if ( urbCm > 0.0 ) {
          float urbCk = texture2D( uUrbTex, vUrbW.xz * ${f(1 / 11)} + vec2( 0.61, 0.27 ) ).a;
          float urbCrack = ( 1.0 - smoothstep( 0.0, 0.006 + fwidth( urbCk ), abs( urbCk - 0.5 ) ) ) * urbCm;
          diffuseColor.rgb *= 1.0 - 0.5 * urbCrack;
        }
        urbFine *= 1.0 - 0.6 * urbPatch;
      }
      #else
      if ( uUrbK.w > 0.0 ) {
        vec2 urbCell = floor( vUrbW.xz / uUrbK.w );
        float urbH = urbHash( urbCell );
        diffuseColor.rgb *= 0.93 + 0.12 * urbH;
        // An old stain on one slab in five: a soft dark blot where something was spilt or a bin stood.
        vec2 urbIn = fract( vUrbW.xz / uUrbK.w ) - 0.5 - 0.25 * vec2( urbHash( urbCell + 7.1 ) - 0.5, urbHash( urbCell + 3.3 ) - 0.5 );
        float urbSt = step( 0.8, urbHash( urbCell + 1.7 ) ) * ( 1.0 - smoothstep( 0.08, 0.3 + 0.1 * urbF.a, length( urbIn ) ) );
        diffuseColor.rgb *= 1.0 - 0.22 * urbSt;
        // The joints hold dirt, and here and there a weed or a tuft of moss.
        vec2 urbJ = abs( fract( vUrbW.xz / uUrbK.w + 0.5 ) - 0.5 ) * uUrbK.w;
        float urbJd = min( urbJ.x, urbJ.y );
        float urbJoint = 1.0 - smoothstep( 0.015, 0.07, urbJd );
        diffuseColor.rgb *= 1.0 - 0.18 * urbJoint * ( 0.6 + 0.8 * urbF.a );
        float urbWeed = urbJoint * smoothstep( 0.6, 0.75, urbF.a ) * step( 0.55, urbHash( urbCell + 9.0 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.12, 0.16, 0.06 ) * ( 0.7 + 0.6 * urbF.b ), urbWeed * 0.85 );
      }
      #endif`);
    fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp( roughnessFactor * ( 1.0 + 0.5 * urbFine ) * ( 1.0 - 0.25 * urbMacro ), 0.03, 1.0 );`);
    if (o.hi) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec2 urbD = ( urbF.rg - 0.5 ) * uUrbK.z * ( 1.0 - smoothstep( 8.0, 30.0, urbDist ) );
        normal = normalize( normal + ( viewMatrix * vec4( urbD.x, 0.0, urbD.y, 0.0 ) ).xyz );
      }`);
  } else {
    fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      float urbDist = length( vUrbW - cameraPosition );
      vec3 urbN = normalize( vec3( vUrbN.x, 0.0, vUrbN.z ) + 1e-5 );
      vec3 urbT = normalize( cross( vec3( 0.0, 1.0, 0.0 ), urbN ) );
      float urbU = dot( vUrbW, urbT );
      vec2 urbP = vec2( urbU, vUrbW.y );
      float urbMacro = texture2D( uUrbTex, urbP * ${f(1 / 17)} + vec2( 0.21, 0.64 ) ).a - 0.5;
      // Rain streaks: the blotch field stretched forty times down the wall, strongest under the sills of each floor.
      float urbStreak = smoothstep( 0.52, 0.8, texture2D( uUrbTex, vec2( urbU * ${f(1 / 2.2)}, vUrbW.y * ${f(1 / 70)} ) + vec2( 0.5, 0.1 ) ).a );
      #ifdef USE_MAP
        if ( uUrbCell.x > 0.0 ) urbStreak *= 0.45 + 0.55 * smoothstep( 0.55, 0.05, fract( vMapUv.y * 8.0 ) );
      #endif
      // Only walls weather like this: tops of cornices and sills, roofs, take none of it.
      float urbVert = 1.0 - smoothstep( 0.3, 0.7, abs( vUrbN.y ) );
      urbMacro *= urbVert; urbStreak *= urbVert;
      float urbFine = 0.0;`);
    fs = fs.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      float urbGlass = step( 0.5, metalnessFactor ) * step( 0.0, uUrbCell.z );
      metalnessFactor = mix( metalnessFactor, uUrbCell.z, urbGlass );
      diffuseColor.rgb *= mix( ( 1.0 + 0.4 * urbMacro ) * ( 1.0 - 0.3 * urbStreak ) * ( 1.0 + 0.35 * urbFine ), 0.12, urbGlass );
      roughnessFactor = mix( clamp( roughnessFactor * ( 1.0 - 0.2 * urbStreak ), 0.05, 1.0 ), roughnessFactor + 0.04 * urbStreak, urbGlass );`);
    fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_MAP
      if ( urbGlass > 0.5 && uUrbCell.x > 0.0 ) {
        vec3 urbV = normalize( vUrbW - cameraPosition );
        vec2 urbC = vMapUv * 8.0;
        // Past ~120 m a room is a few pixels: its average tone per cell, without the ray.
        vec3 urbRoom = urbDist > 120.0 ? vec3( 0.36, 0.34, 0.31 ) * ( 0.55 + 0.7 * urbHash( floor( urbC ) ) )
          : urbInterior( fract( urbC ), floor( urbC ), vec3( dot( urbV, urbT ) / uUrbCell.x, urbV.y / uUrbCell.y, max( 1e-3, - dot( urbV, urbN ) ) / ( uUrbCell.x * 1.1 ) ) );
        float urbFr = 0.04 + 0.96 * pow( 1.0 - saturate( - dot( urbV, urbN ) ), 5.0 );
        // A lit window (the glow sheet) lights its room: the shading, not a flat card. Unlit rooms take the day's light.
        totalEmissiveRadiance = totalEmissiveRadiance * urbRoom * 1.4 + urbRoom * uUrbRoom * ( 1.0 - urbFr );
      }
      #endif`);
  }
  sh.fragmentShader = fs;
}

/** Hash and the room. urbInterior(f, id, d): f = where on the glass (0..1), id = the cell, d = the view ray in room units. */
export const URB_FUNCS = /* glsl */ `
float urbHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float urbH0( float h ) { return fract( h * 13.7 ); }
vec3 urbInterior( vec2 f, vec2 id, vec3 d ) {
  float h0 = urbHash( id ), h1 = urbHash( id + 17.3 ), h2 = urbHash( id + 41.9 ), h3 = urbHash( id + 5.17 );
  // The room is [0,1] x [0,1] x [0,1] behind the glass; the ray enters at (f, 0) going along d (z into the room).
  vec3 p = vec3( f, 0.0 );
  d += vec3( 1e-4 );
  vec3 t = ( step( 0.0, d ) - p ) / d;
  t.z = ( 1.0 - p.z ) / d.z;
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
  // At the glass: a blind pulled part way down (two rooms in five) or curtains at the sides (one in four).
  float blind = step( 0.6, h1 ) * ( 0.15 + 0.7 * h3 );
  if ( f.y > 1.0 - blind ) c = mix( vec3( 0.78, 0.74, 0.66 ), vec3( 0.86 ), h0 ) * ( 0.82 + 0.18 * step( 0.5, fract( f.y * 22.0 ) ) );
  float cur = step( 0.75, h2 ) * 0.2;
  if ( f.x < cur || f.x > 1.0 - cur ) c = mix( vec3( 0.55, 0.22, 0.18 ), vec3( 0.7, 0.66, 0.55 ), h3 ) * ( 0.8 + 0.2 * sin( f.x * 90.0 ) );
  return c;
}
`;
