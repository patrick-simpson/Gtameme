// The paint shelf: every material the world builders share. One instance of each,
// because every extra material is one more draw call per map chunk.
//
// HOW TO USE (world builders)
//   * Everything here has vertexColors on. Batch.quad/box/walls take a hex colour and
//     a shade, and that is what tints the (deliberately pale) textures. Pass 0xffffff
//     to show a texture as painted.
//   * Geometry with no texture goes in `flat` (or `flatDouble` for thin things seen
//     from both sides: awnings, flags, leaves).
//   * Anything lying on the road or ground uses `marks` (road paint atlas) or `decal`
//     (plain colour). Both are polygon-offset, so lay them at the SAME height as the
//     surface below; do not lift them.
//   * UV conventions for each texture are in the header of textures.ts.
//   * Do not change these materials per building. setNight() owns the emissive
//     levels and the glow opacity, setWet() the roughness and tone of the ground,
//     setEnv() the reflection map.
//
// WHAT THEY ARE
//   On medium and high every surface is a MeshStandardMaterial with the roughness /
//   metalness sheet textures.ts derived from its paint (tex.pbr); high adds the normal map. Reflections
//   are the sky's own PMREM. On low (phones), and with `?pbr=0` in the address for an
//   A/B, they are the MeshLambertMaterials the game shipped M1 with: no extra maps, no
//   reflections. Builders never need to know which: both take vertex colours, a map and
//   an emissive map the same way.

import * as THREE from 'three';
import { look } from '../core/look';
import type { Quality } from '../core/api';
import type { Textures } from './textures';
import { smooth } from '../core/util';
import { loadKtx } from '../core/ktx';
import { FACADE } from './textures';
import { URB, loadUrbanDetail, urbanHook, urbanLowHook, type UrbOpts } from './urbanDetail';

/** Either kind of city material. Standard on medium and high, Lambert on low. */
export type Surface = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;

/** What both kinds accept, so one description builds either. */
type Common = Pick<THREE.MeshStandardMaterialParameters,
  'side' | 'alphaTest' | 'transparent' | 'polygonOffset' | 'polygonOffsetFactor' | 'polygonOffsetUnits' | 'depthWrite' |
  'emissive' | 'emissiveMap' | 'emissiveIntensity'>;

interface Look extends Common {
  /** Roughness where there is no roughness sheet (untextured and atlas materials). */
  rough?: number;
  metal?: number;
  /** Reflection strength, as a multiple of the shelf's base level. */
  env?: number;
  /** Scale on the normal map; 0 leaves it off. */
  bump?: number;
}

// The sky's hemisphere light was tuned for materials that ignore the reflection map. A standard
// material also takes diffuse light from that map, so at full strength every wall gets its sky
// light twice and the town bleaches. This keeps the reflections and gives most of the fill back.
const ENV = 0.32;

export class CityMaterials {
  /** Wall materials for Batch.walls(..., tiles = 8): 0 glass tower, 1 brick, 2 stucco, 3 corrugated metal. Windows light up at night. */
  readonly facade: Surface[];
  /** Vertex colour only. The workhorse for untextured Batch geometry. */
  readonly flat: Surface;
  /** `flat`, visible from both sides. */
  readonly flatDouble: Surface;
  /** Ground-floor atlas (tex.kit): shopfronts, doors, garage, rowhouse, dock, awnings. Shop windows light up at night. */
  readonly kit: Surface;
  /** Sign atlas (tex.signs). Alpha-tested for the round hanging signs; gently self-lit at night so it stays readable. */
  readonly sign: Surface;
  /** Painted billboards (public/textures/art/boards.webp, 2x4 of 1024x512) and posters (posters.webp, 4x2 of 512x1024). Lit gently at night like `sign`. */
  readonly boards: Surface;
  readonly posters: Surface;

  /** 12 m street: u across the full width, v along it at 12 m per repeat. */
  readonly street: Surface;
  /** 20 m avenue: u across the full width, v along it at 12 m per repeat. */
  readonly avenue: Surface;
  /** Bare asphalt for intersections and lots. World-space uv / TILE_M.asphalt. */
  readonly asphalt: Surface;
  readonly sidewalk: Surface;
  readonly grass: Surface;
  readonly sand: Surface;
  /** Planks run along v. Pier, boardwalk, clapboard. */
  readonly wood: Surface;
  readonly cobble: Surface;
  readonly roofGravel: Surface;
  /** Terracotta barrel tile; v climbs the slope. Double-sided so open gables do not show through. */
  readonly roofTile: Surface;
  /** Asphalt shingle, pale so it tints; v climbs the slope. Double-sided. */
  readonly shingle: Surface;
  /** Corrugated sheet, ribs along v. Double-sided: sawtooth roofs, sheds, canopies. */
  readonly corrugated: Surface;
  /** Shipping container strip (CONTAINER_UV in textures.ts). Tint with the vertex colour. */
  readonly container: Surface;
  /** Stunt-ramp chevrons pointing toward +v. */
  readonly ramp: Surface;
  /** Chain link, picket and railing (FENCE_UV). Alpha-tested and double-sided. */
  readonly fence: Surface;

  /** Road paint atlas (tex.marks) as a ground decal: crosswalks, stop lines, stall lines, arrows, manholes. */
  readonly marks: Surface;
  /** Plain vertex-colour ground decal: painted boxes, court lines, puddle-dark patches. */
  readonly decal: Surface;

  /**
   * Additive glow sprite for lamp halos and light pools. The vertex colour is the lamp
   * colour; it is invisible by day and setNight() fades it in. Not fogged, not depth-written.
   */
  readonly glow: THREE.MeshBasicMaterial;

  /** Last value given to setNight: 0 day .. 1 night. */
  night = 0;
  /** Item 34: the season's tint on the lawns, and the open ground's own material (ground.ts hands it over). */
  readonly grassTint = new THREE.Color(1, 1, 1);
  terrain: THREE.MeshStandardMaterial | null = null;
  private terrainBase: THREE.Color | null = null;
  /** Mud season greys the lawns and browns the ground; high summer deepens them. Sets the tints and re-applies the night's. */
  setSeasonTint(grass: THREE.Color, ground: THREE.Color): void {
    this.grassTint.copy(grass);
    if (this.terrain) {
      if (!this.terrainBase) this.terrainBase = this.terrain.color.clone();
      this.terrain.color.copy(this.terrainBase).multiply(ground);
    }
    this.setNight(this.night);
  }
  /** Last value given to setWet: 0 dry .. 1 soaked. */
  wet = 0;
  /** True when the shelf is physically based (medium and high). */
  readonly pbr: boolean;

  /** Ground that rain soaks: [material, dry roughness, soaked roughness, how much it darkens, dry reflection level, dry tone]. */
  private soak: [THREE.MeshStandardMaterial, number, number, number, number, number][] = [];
  /** The same for the low preset's matte ground (quality-dec4 unit 9): [material, how much it darkens, dry tone]. */
  private soakLow: [THREE.MeshLambertMaterial, number, number][] = [];
  /** 0..1 for the puddle shader on the roads; one object shared by every program that reads it. */
  private wetU = { value: 0 };
  /** The town's pre-made reflection as a plain mipmapped cube (townRefl.ts cubeTexture) for wet roads, and 1 once it is set. */
  private townU: { value: THREE.Texture | null } = { value: null };
  private townK = { value: 0 };
  private std: THREE.MeshStandardMaterial[] = [];

  constructor(readonly tex: Textures, readonly quality: Quality) {
    this.pbr = quality.name !== 'low' && new URLSearchParams(location.search).get('pbr') !== '0';

    // Glass wants the whole sky in it; brick and plaster only a breath of it.
    const wallEnv = [2.9, 1.2, 1.2, 1.7];
    this.facade = tex.facade.map((f, i) => this.mat(f.map, { emissive: 0xffffff, emissiveMap: f.glow, emissiveIntensity: 0, env: wallEnv[i] }));
    this.flat = this.mat(null, { rough: 0.78 });
    this.flatDouble = this.mat(null, { rough: 0.78, side: THREE.DoubleSide });
    this.kit = this.mat(tex.kit.tex, { emissive: 0xffffff, emissiveMap: tex.kit.glow, emissiveIntensity: 0, env: 2.1 });
    // The sign lights itself with its own picture, so a lit sign keeps its colours.
    this.sign = this.mat(tex.signs.tex, { emissive: 0xffffff, emissiveMap: tex.signs.tex, emissiveIntensity: 0, alphaTest: 0.5, rough: 0.55 });
    // Stable Diffusion pictures with the lettering set on top (tools/art). They arrive a moment after boot; until then the quads are plain white.
    // The build's .ktx2 copy (UASTC, kept compressed on the card) when there is one, else the .webp as before.
    const art = (name: string, m: () => Surface): THREE.Texture => {
      const url = `textures/art/${name}.webp`, t = new THREE.Texture();
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const use = (k: THREE.Texture): void => { const mm = m(); mm.map = mm.emissiveMap = k; mm.needsUpdate = true; t.dispose(); };
      void loadKtx(url, { srgb: true, flip: true, anisotropy: 8, lo: quality.name === 'low' }).then((k) => {
        if (k) { k.wrapS = k.wrapT = THREE.ClampToEdgeWrapping; use(k); return; }
        new THREE.TextureLoader().load(url, (w) => { w.colorSpace = THREE.SRGBColorSpace; w.anisotropy = 8; use(w); });
      });
      return t;
    };
    const bt = art('boards', () => this.boards), pt = art('posters', () => this.posters);
    this.boards = this.mat(bt, { emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: 0, rough: 0.6 });
    this.posters = this.mat(pt, { emissive: 0xffffff, emissiveMap: pt, emissiveIntensity: 0, rough: 0.75 });

    this.street = this.mat(tex.street);
    this.avenue = this.mat(tex.avenue);
    this.asphalt = this.mat(tex.asphalt);
    // Snow on the roads is slush the traffic keeps thin (world/snowCover.ts).
    for (const r of [this.street, this.avenue, this.asphalt]) r.userData.snowRoad = true;
    this.sidewalk = this.mat(tex.sidewalk);
    this.grass = this.mat(tex.grass, { env: 0.8 });
    this.sand = this.mat(tex.sand);
    this.wood = this.mat(tex.wood);
    this.cobble = this.mat(tex.cobble);
    this.roofGravel = this.mat(tex.roofGravel);
    this.roofTile = this.mat(tex.roofTile, { side: THREE.DoubleSide });
    this.shingle = this.mat(tex.shingle, { side: THREE.DoubleSide });
    this.corrugated = this.mat(tex.corrugated, { side: THREE.DoubleSide, env: 1.8 });
    this.container = this.mat(tex.container, { env: 1.6 });
    this.ramp = this.mat(tex.ramp);
    // A low threshold keeps the wire from vanishing as soon as the mipmaps thin it out.
    this.fence = this.mat(tex.fence, { alphaTest: 0.28, side: THREE.DoubleSide, rough: 0.6 });

    // Decals sit exactly on the surface under them and win the depth test by offset,
    // which holds at any distance; lifting them a few centimeters flickers far away.
    const onGround: Common = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, depthWrite: false };
    this.marks = this.mat(tex.marks.tex, { transparent: true, rough: 0.5, ...onGround });
    this.decal = this.mat(null, { rough: 0.8, ...onGround });

    this.glow = new THREE.MeshBasicMaterial({
      map: tex.glow, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, fog: false, opacity: 0,
    });
    // Through the post pass a bulb may be brighter than white, which is what lets the bloom find the Ferris wheel's
    // bulbs and the pier's lamps; low has no such range.
    if (quality.name !== 'low') this.glow.color.setScalar(1.5);
    this.glow.visible = false;

    // Rain: asphalt goes dark and glossy, concrete and stone less so, planks and paint in between.
    // The roads also sit a shade darker than their paint: that was mixed pale for a material that
    // took no light from the sky, and under this one it bleached to concrete.
    // Unit 8: the roads a shade nearer real asphalt (they were mixed sun-faded and pale), with the Blender aggregate
    // sheet over them in world space (urbanDetail.ts); sidewalks, cobbles and the four facade sheets take it too.
    this.urb = this.pbr && new URLSearchParams(location.search).get('urb') !== '0';
    const hi = quality.name === 'high', qs = new URLSearchParams(location.search), sw = (k: string): boolean => qs.get(k) !== '0';
    // Fixes U3: phones (and ?pbr=0) get a light version (urbanLowHook): worn roads and stained slabs from one fetch of a
    // small sheet, and a cheap room behind each painted pane, the SpeedScan tower's too. `?urb=0` for the before picture.
    const low = !this.pbr && sw('urb');
    URB.lite = low;
    if (!this.urb && !low) URB.on.value = 0;
    const roadUrb: UrbOpts | undefined = (this.urb || low) && sw('urbroad') ? { fine: 0.6, macro: low ? 0.6 : 0.55, relief: 0.7, slab: 0.09, hi } : undefined;
    for (const road of [this.street, this.avenue, this.asphalt]) this.soaks(road, 0.5, 0.3, this.urb ? 0.68 : low ? 0.72 : this.pbr ? 0.84 : 1, true, roadUrb);
    this.soaks(this.sidewalk, 0.42, 0.27, this.urb ? 0.86 : low ? 0.92 : 1); this.soaks(this.cobble, 0.36, 0.3); this.soaks(this.wood, 0.5, 0.25);
    this.soaks(this.marks, 0.36, 0.12); this.soaks(this.decal, 0.45, 0.2); this.soaks(this.ramp, 0.5, 0.15);
    if (low) {
      loadUrbanDetail(true);
      if (sw('urbwalk')) this.sidewalk.onBeforeCompile = (sh) => urbanLowHook(sh, 'walk', { macro: 0.3, slab: 1.5 });
      if (sw('urbroom')) this.facade.forEach((m, i) => {
        const o: UrbOpts = { cell: [FACADE[i].bay, FACADE[i].floorH] };
        m.onBeforeCompile = (sh) => urbanLowHook(sh, 'wall', o);
      });
    }
    if (this.urb) {
      loadUrbanDetail();
      // One closure text per kind: programs are shared by the hook's text, and every number is a uniform.
      const walk = (m: Surface, o: UrbOpts): void => { m.onBeforeCompile = (sh) => urbanHook(sh, 'walk', o); };
      if (sw('urbwalk')) {
        walk(this.sidewalk, { fine: 0.4, macro: 0.36, relief: 0.4, slab: 1.5, hi });
        walk(this.cobble, { fine: 0.3, macro: 0.3, relief: 0.3, hi });
      }
      // Curtain walls stay half mirror (coated glass); brick, plaster and the sheds' glass are plain dielectric panes.
      const metal = [0.7, 0.06, 0.06, 0.2], rooms = new URLSearchParams(location.search).get('urbroom') !== '0';
      // Plain walls (the flat paint: cornices, piers, the plain sides) and the ground-floor kit weather the same way,
      // without rooms (an atlas has no cells) and with their glass left as painted.
      const plain = (m: Surface, o: UrbOpts): void => { m.onBeforeCompile = (sh) => urbanHook(sh, 'wall', o); };
      // High only (about 0.2 ms of the ~0.8 the unit costs on the Iris Xe); `?urbflat=0` for an A/B.
      if (hi && new URLSearchParams(location.search).get('urbflat') !== '0') {
        plain(this.flat, { cell: [0, 0], glassMetal: -1, hi });
        plain(this.kit, { cell: [0, 0], glassMetal: -1, hi });
      }
      if (sw('urbwall')) this.facade.forEach((m, i) => {
        const o: UrbOpts = { cell: rooms ? [FACADE[i].bay, FACADE[i].floorH] : [0, 0], glassMetal: metal[i], hi };
        m.onBeforeCompile = (sh) => urbanHook(sh, 'wall', o);
      });
    }
  }
  /** Unit 8's close-up detail is on (medium and high; `?urb=0` for the before picture). */
  readonly urb: boolean;

  private mat(map: THREE.Texture | null, look: Look = {}): Surface {
    const { rough = 0.85, metal = 0, env = 1, bump = 1, ...common } = look;
    if (!this.pbr) return new THREE.MeshLambertMaterial({ map, vertexColors: true, fog: true, ...common });
    const twins = map ? this.tex.pbr.get(map) : undefined;
    const m = new THREE.MeshStandardMaterial({
      map, vertexColors: true, fog: true, ...common,
      // With a sheet, the sheet is the roughness and these scale it; setWet() turns the ground's down.
      roughness: twins ? 1 : rough, metalness: twins ? 1 : metal,
      envMapIntensity: ENV * env,
    });
    if (twins) {
      m.roughnessMap = twins.orm; m.metalnessMap = twins.orm;
      // Medium keeps the roughness sheet (glass against wall, wet against dry: one cheap sample) and
      // drops the relief, which is the dearer half of what these materials cost a weak GPU.
      if (bump > 0 && this.quality.name === 'high') { m.normalMap = twins.normal; m.normalScale.setScalar(bump); }
    }
    this.std.push(m);
    return m;
  }

  private soaks(s: Surface, wetRough: number, darken: number, tone = 1, puddles = false, urb?: UrbOpts): void {
    // The low preset's ground has no roughness to turn down: it only goes darker, which is most of what reads as wet.
    const wet = this.wetU, town = this.townU, townK = this.townK;
    if (s instanceof THREE.MeshLambertMaterial && look.atmo) {
      s.color.setScalar(tone);
      this.soakLow.push([s, darken * 1.15, s.color.r]);
      if (!puddles) return;
      // Low's roads (shine lane, Dec 6): matte Lambert with no roughness sheet, so the water is drawn here. A film over
      // the whole road mirrors the town's picture by Schlick's fresnel (little straight down, most of it at a glance
      // down the street), and puddles from a two-octave value noise on the ground's own position stand sharper and
      // stronger in it. One cube look-up and a few hashes a road pixel, and nothing at all while the road is dry.
      s.onBeforeCompile = (sh) => {
        sh.uniforms.uWet = wet; sh.uniforms.uTownCube = town; sh.uniforms.uTownK = townK;
        sh.fragmentShader = 'uniform float uWet, uTownK;\nuniform samplerCube uTownCube;\n' + WET_NOISE + sh.fragmentShader
          .replace('#include <opaque_fragment>', `if ( uWet > 0.0 ) {
            vec3 vv = normalize( vViewPosition );
            vec3 wp = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
            float puddle = uWet * smoothstep( 0.66 - 0.06 * uWet, 0.72 - 0.06 * uWet, wetNoise( wp.xz ) );
            vec3 rn = normalize( normal );
            vec3 rv = inverseTransformDirection( reflect( - vv, rn ), viewMatrix );
            float fr = 0.04 + 0.96 * pow( 1.0 - saturate( dot( rn, vv ) ), 5.0 );
            vec3 tr = textureLod( uTownCube, rv, mix( 2.5, 1.0, puddle ) ).rgb;
            float a = uTownK * ( uWet * fr * 0.75 + puddle * ( 0.08 + 0.55 * fr ) );
            outgoingLight = outgoingLight * ( 1.0 - 0.35 * puddle ) * ( 1.0 - a ) + tr * a;
          }
          #include <opaque_fragment>`);
        if (urb) urbanLowHook(sh, 'road', urb);
      };
      return;
    }
    if (!(s instanceof THREE.MeshStandardMaterial)) return;
    this.soak.push([s, s.roughness, s.roughness * wetRough, darken, s.envMapIntensity, tone]);
    s.color.setScalar(tone);
    if (!puddles) return;
    // Water does not lie evenly. Wherever the road's roughness sheet says the surface is closed and
    // smooth (tire ruts, tar, paint, the broad polished patches) it stands as a film: flat, dark
    // and mirror-smooth. The wetter the road, the further up the sheet the water reaches. All
    // three roads share one program because the hook's text is the same.
    // The water mirrors the town, not the bare sky (shine lane, Dec 6): the reflection three.js took from the sky's
    // map is swapped, as the road wets, for the town's pre-made picture (townRefl.ts) read from its mipmaps, sharp in
    // a puddle and softer through the rougher film. three.js's own split-sum term then gives it the fresnel: faint
    // straight down, strong down the street. Diffuse light is left on the sky's map, so a dry road looks as it did.
    s.onBeforeCompile = (sh) => {
      sh.uniforms.uWet = wet; sh.uniforms.uTownCube = town; sh.uniforms.uTownK = townK;
      sh.fragmentShader = 'uniform float uWet, uTownK;\nuniform samplerCube uTownCube;\n' + sh.fragmentShader
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
            if ( uWet * uTownK > 0.0 ) {
              vec3 rv = reflect( - geometryViewDir, geometryNormal );
              rv = inverseTransformDirection( normalize( mix( rv, geometryNormal, material.roughness * material.roughness ) ), viewMatrix );
              vec3 tr = textureLod( uTownCube, rv, material.roughness * 8.0 ).rgb * envMapIntensity;
              radiance = mix( radiance, tr, uWet * uTownK );
            }
          #endif`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float puddle = 0.0;
          #ifdef USE_ROUGHNESSMAP
            float pLo = mix( 0.3, 0.82, uWet );
            #ifdef URB_ROAD
              // Unit 8: water gathers where the macro field dips too, so puddles do not repeat with the painted sheet.
              float pTex = texelRoughness.g + 0.5 * urbMacro;
            #else
              float pTex = texelRoughness.g;
            #endif
            puddle = uWet * ( 1.0 - smoothstep( pLo, pLo + 0.1, pTex ) );
            roughnessFactor = mix( roughnessFactor, 0.035, puddle );
            diffuseColor.rgb *= 1.0 - 0.3 * puddle;
          #endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = normalize( mix( normal, nonPerturbedNormal, puddle ) );`);
      if (urb) urbanHook(sh, 'road', urb);
    };
  }

  /** n: 0 = full day, 1 = full night. Raises window glow, sign self-illumination and lamp halos. */
  setNight(n: number): void {
    this.night = n;
    // Windows come on a little ahead of full dark, the way a town does at dusk.
    const w = smooth(n * 1.35);
    // Levels are for the sky's night exposure (1.22): at the paint shop's 1.05 / 0.95 a shop window
    // beside the camera burned out to a blank cream card and lost the shelves drawn in it.
    for (const f of this.facade) f.emissiveIntensity = w * 0.92;
    this.kit.emissiveIntensity = w * 0.66;
    this.sign.emissiveIntensity = n * 0.32;
    this.boards.emissiveIntensity = n * 0.3;
    this.posters.emissiveIntensity = n * 0.12;
    // Lawns are the most saturated thing in town and stayed postcard green under the moon.
    this.grass.color.setRGB(this.grassTint.r * (1 - 0.42 * n), this.grassTint.g * (1 - 0.34 * n), this.grassTint.b * (1 - 0.24 * n));
    this.glow.opacity = smooth(n * 1.2);
    // The rooms behind the glass by day: the light that falls in through the window.
    URB.room.value = 0.004 + 0.085 * (1 - smooth(n * 1.2));
    // An invisible material costs no draw calls, so lamps are free by day.
    this.glow.visible = n > 0.01;
  }

  /**
   * w: 0 = dry, 1 = soaked (sky.wet). Wet ground is darker, because water fills the pores that
   * scatter light, and smoother, so it picks up the sky and the lamps. On low it only darkens (unless ?grade=0).
   */
  setWet(w: number): void {
    w = Math.max(0, Math.min(1, w));
    if (Math.abs(w - this.wet) < 0.004 && (w > 0) === (this.wet > 0)) return;
    this.wet = w;
    // Roads look wet almost as soon as rain starts and take their time to dry.
    const k = smooth(Math.min(1, w * 1.6));
    this.wetU.value = k;
    for (const [m, dry, soaked, darken, env, tone] of this.soak) {
      m.roughness = dry + (soaked - dry) * k;
      m.color.setScalar(tone * (1 - darken * k));
      m.envMapIntensity = env * (1 + 1.5 * k);
    }
    for (const [m, darken, tone] of this.soakLow) m.color.setScalar(tone * (1 - darken * k));
  }

  /**
   * Hand every material the sky's reflection map (scene.environment). A material only obeys its
   * own envMapIntensity for a map of its own; left to the scene's, three.js lights them all at
   * the scene's single level. Cheap to call every frame: it does nothing until the map changes.
   */
  setEnv(env: THREE.Texture | null): void {
    if (this.env === env) return;
    this.env = env;
    for (const m of this.std) m.envMap = m === this.facade[0] && this.glassEnv ? this.glassEnv : env;
  }
  private env: THREE.Texture | null = null;

  /**
   * The glass towers mirror the town's pre-made reflection (townRefl.ts) instead of the bare sky, on medium and low
   * (high leaves its towers as they were tuned). Low's towers are matte Lambert and had no reflection at all: they get
   * 15% of the picture added, one cube look-up a pixel and one more program. `cube` is the same picture unblurred:
   * three.js reads only a plain cube in a Lambert material (a prefiltered map gives it nothing).
   */
  /** Wet roads mirror the town's pre-made picture (townRefl.ts cubeTexture, mipmapped) on every preset; null: the sky alone. */
  setTownCube(cube: THREE.Texture | null): void {
    if (this.townU.value === cube) return;
    this.townU.value = cube;
    this.townK.value = cube ? 1 : 0;
  }

  setGlassEnv(env: THREE.Texture | null, cube: THREE.Texture | null): void {
    if (this.glassEnv === env || this.quality.name === 'high') return;
    this.glassEnv = env;
    const g = this.facade[0];
    if (g instanceof THREE.MeshStandardMaterial) g.envMap = env ?? this.env;
    else { g.envMap = cube; g.combine = THREE.AddOperation; g.reflectivity = 0.15; g.needsUpdate = true; }
  }
  private glassEnv: THREE.Texture | null = null;

  /** Every material, for a pass that needs to touch them all (the bug bash's wireframe toggle, disposal). */
  get all(): THREE.Material[] {
    return [
      ...this.facade, this.flat, this.flatDouble, this.kit, this.sign, this.boards, this.posters, this.street, this.avenue, this.asphalt,
      this.sidewalk, this.grass, this.sand, this.wood, this.cobble, this.roofGravel, this.roofTile, this.shingle,
      this.corrugated, this.container, this.ramp, this.fence, this.marks, this.decal, this.glow,
    ];
  }
}

/** Low's puddles: a two-octave value noise over the ground (metres), 0..1, puddles a few metres across. */
const WET_NOISE = /* glsl */ `
float wetHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wetValue( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wetHash( i ), wetHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wetHash( i + vec2( 0.0, 1.0 ) ), wetHash( i + 1.0 ), f.x ), f.y );
}
float wetNoise( vec2 p ) { return 0.65 * wetValue( p * 0.23 ) + 0.35 * wetValue( p * 0.71 + 17.0 ); }
`;

export function makeMaterials(tex: Textures, q: Quality): CityMaterials {
  return new CityMaterials(tex, q);
}
