# Models audit, Dec 7 2026 (unit 1 of models-dec7.md: measure only, no model or game code changed)

Re-run everything here with `node tools/models/measure.mjs` (header lists the flags). Scratch scripts used once:
`scratch/models/variants.mjs` (wire-size experiments), `scratch/models/hidden.py` + `hidden_pic.py` (hidden faces, run in the
MifBlender Blender), `scratch/models/shots.mjs` (game pictures). Pictures are in `shots/models-dec7/`.

## The headline correction: players do not download 76 MB of models

`public/models` holds the SOURCES, 76.3 MB of .glb. `vite build` ships copies made by `tools/assets/optimize.mjs` (meshopt,
normals 10 bit, colours 12 bit, UVs 16 bit, duplicate accessors merged; positions stay float32), and GitHub Pages gzips them.
Running that same optimizer into scratch (`optimizeAssets({out:'scratch/models/opt', cache:'scratch/models/optcache'})`):

| | source | source gz | shipped | shipped gz (what crosses the wire) |
|---|---|---|---|---|
| all 45 .glb | 76.3 MB | 19.9 MB | 27.3 MB | **13.0 MB** |
| riverfront / civic / mainst / houses | 7.72 / 7.11 / 6.90 / 5.93 | 1.42 / 1.31 / 1.27 / 0.86 | 2.24 / 2.02 / 2.08 / 1.77 | **0.82 / 0.85 / 0.71 / 0.47** (2.85 MB) |

Checked against the live site: `models/riverfront.glb` on gta.doofus.live is served `Content-Encoding: gzip`, 851,943 bytes on
the wire (this audit's estimate 837 kB; the live build is a little older). So the four big files cost about **2.9 MB on the
wire**, not 27.7 MB, and every saving below is given in both source MB and wire kB. Only wire kB changes loading time; source
MB changes the repository and the dev server. The other 49 files (webp/json) are 12.8 MB and barely gzip; most get a .ktx2 in
the build (9.7 -> 9.2 MB), and the cars' two 4096 sheets (4.1 MB of webp) are the biggest single pictures.

## Table: every .glb in public/models

"tris per level" is levels 0/1/2 from mesh names ending _0/_1/_2 (+ meshes with no level). "valid E/W/I" is the Khronos glTF
validator (errors/warnings/infos; codes listed for errors and warnings). No .glb embeds an image except officekit.glb.

| file | MB | gz MB | shipped MB | shipped gz MB | meshes | tris | verts | tris per level 0/1/2 | mats | images | valid E/W/I |
|---|---|---|---|---|---|---|---|---|---|---|---|
| riverfront.glb | 7.72 | 1.42 | 2.24 | 0.82 | 23 | 99971 | 202297 | 62521/29973/7319 +158 | 1 | - | 0/0/7 |
| civic.glb | 7.11 | 1.31 | 2.02 | 0.85 | 19 | 91327 | 188815 | 51883/30007/8471 +966 | 1 | - | 0/0/5 |
| mainst.glb | 6.90 | 1.27 | 2.08 | 0.71 | 60 | 89378 | 179174 | 57311/26079/5652 +336 | 1 | - | 0/0/12 |
| houses.glb | 5.93 | 0.86 | 1.77 | 0.47 | 97 | 89170 | 178604 | 68054/15958/5110 +48 | 0 | - | 0/0/0 |
| civic_hero.glb | 4.30 | 0.67 | 1.32 | 0.38 | 18 | 64919 | 128113 | 47965/14566/2388 | 0 | - | 0/0/0 |
| casino_kit.glb | 3.66 | 0.56 | 0.95 | 0.29 | 16 | 53382 | 106452 | 2/2/2 +53370 | 12 | - | 0/0/9 |
| casino.glb | 2.63 | 0.45 | 0.69 | 0.25 | 6 | 33888 | 72362 | 24111/6128/3363 +286 | 1 | - | 0/0/1 |
| speedscan_int.glb | 2.16 | 0.57 | 0.67 | 0.27 | 7 | 55990 | 104566 | - | 0 | - | 0/0/0 |
| flora2.glb | 2.15 | 1.25 | 1.08 | 0.72 | 170 | 82780 | 71601 | - | 0 | - | 74/0/126 ACCESSOR_NON_CLAMPEDx74 |
| campus_hero.glb | 1.68 | 0.26 | 0.54 | 0.17 | 6 | 25313 | 50059 | 17353/6322/1638 | 0 | - | 0/0/0 |
| bus.glb | 1.68 | 0.67 | 0.69 | 0.41 | 6 | 38126 | 37727 | - | 13 | - | 0/0/36 |
| person_f.glb | 1.58 | 0.51 | 0.77 | 0.33 | 3 | 41198 | 22703 | - | 37 | - | 0/3/0 NODE_SKINNED_MESH_NON_ROOTx3 |
| person_m.glb | 1.58 | 0.51 | 0.77 | 0.33 | 3 | 41054 | 22631 | - | 37 | - | 0/3/0 NODE_SKINNED_MESH_NON_ROOTx3 |
| bolt.glb | 1.47 | 0.66 | 0.69 | 0.47 | 6 | 32988 | 33021 | - | 16 | - | 0/0/39 |
| pardons.glb | 1.42 | 0.23 | 0.38 | 0.19 | 11 | 18050 | 42956 | - | 0 | - | 0/0/0 |
| cruiser.glb | 1.37 | 0.58 | 0.63 | 0.42 | 6 | 30222 | 30701 | - | 15 | - | 0/0/36 |
| taxi.glb | 1.35 | 0.57 | 0.63 | 0.41 | 6 | 29819 | 30388 | - | 15 | - | 0/0/36 |
| tow.glb | 1.35 | 0.55 | 0.60 | 0.37 | 6 | 31266 | 30146 | - | 14 | - | 0/0/38 |
| cmax.glb | 1.33 | 0.61 | 0.62 | 0.43 | 6 | 31204 | 29699 | - | 15 | - | 0/0/36 |
| sedan.glb | 1.30 | 0.56 | 0.61 | 0.40 | 6 | 29317 | 29133 | - | 15 | - | 0/0/36 |
| coupe.glb | 1.29 | 0.55 | 0.59 | 0.39 | 6 | 29221 | 28751 | - | 15 | - | 0/0/36 |
| muscle.glb | 1.27 | 0.54 | 0.58 | 0.38 | 6 | 28791 | 28295 | - | 14 | - | 0/0/34 |
| van.glb | 1.25 | 0.52 | 0.56 | 0.36 | 6 | 28721 | 27866 | - | 14 | - | 0/0/34 |
| hatch.glb | 1.24 | 0.54 | 0.57 | 0.38 | 6 | 28442 | 27618 | - | 14 | - | 0/0/34 |
| sports.glb | 1.21 | 0.52 | 0.56 | 0.36 | 6 | 28061 | 26898 | - | 14 | - | 0/0/34 |
| pickup.glb | 1.20 | 0.51 | 0.55 | 0.35 | 6 | 27768 | 26639 | - | 14 | - | 0/0/34 |
| moose.glb | 1.15 | 0.52 | 0.55 | 0.36 | 8 | 32616 | 16548 | - | 1 | - | 0/8/0 NODE_SKINNED_MESH_NON_ROOTx8 |
| civic_hero_far.glb | 1.12 | 0.19 | 0.37 | 0.13 | 12 | 16954 | 33116 | -/14566/2388 | 0 | - | 0/0/0 |
| train.glb | 1.05 | 0.20 | 0.42 | 0.20 | 24 | 20864 | 29796 | - | 2 | - | 0/0/0 |
| speedscan.glb | 1.03 | 0.17 | 0.26 | 0.08 | 6 | 14586 | 30828 | 9842/3152/1590 +2 | 0 | - | 0/0/0 |
| cars_far.glb | 0.86 | 0.32 | 0.51 | 0.23 | 26 | 23524 | 19878 | - | 13 | - | 0/0/52 |
| civic_far.glb | 0.69 | 0.10 | 0.20 | 0.09 | 9 | 9437 | 20559 | -/-/8471 +966 | 0 | - | 0/0/0 |
| riverfront_far.glb | 0.53 | 0.08 | 0.15 | 0.05 | 9 | 7477 | 15739 | -/-/7319 +158 | 0 | - | 0/0/0 |
| campus_hero_far.glb | 0.53 | 0.09 | 0.18 | 0.06 | 4 | 7960 | 15684 | -/6322/1638 | 0 | - | 0/0/0 |
| props.glb | 0.51 | 0.22 | 0.23 | 0.13 | 7 | 21269 | 16831 | - | 0 | - | 0/0/7 |
| officekit.glb | 0.49 | 0.35 | 0.51 | 0.46 | 19 | 3360 | 6662 | - | 1 | jpg 2048x2048 | 0/0/0 |
| pardons_kit.glb | 0.47 | 0.07 | 0.18 | 0.04 | 17 | 6900 | 13800 | - | 0 | - | 0/0/0 |
| mainst_far.glb | 0.39 | 0.05 | 0.13 | 0.04 | 12 | 5652 | 11448 | -/-/5652 | 0 | - | 0/0/0 |
| houses_far.glb | 0.36 | 0.04 | 0.13 | 0.04 | 33 | 5158 | 10420 | -/-/5110 +48 | 0 | - | 0/0/0 |
| boats.glb | 0.29 | 0.09 | 0.15 | 0.10 | 8 | 6673 | 8034 | - | 1 | - | 0/0/0 |
| casino_far.glb | 0.28 | 0.05 | 0.07 | 0.03 | 3 | 3649 | 8533 | -/-/3363 +286 | 0 | - | 0/0/0 |
| christmas.glb | 0.19 | 0.10 | 0.09 | 0.06 | 6 | 10412 | 5416 | - | 1 | - | 0/0/0 |
| speedscan_far.glb | 0.12 | 0.02 | 0.03 | 0.01 | 2 | 1590 | 3522 | -/-/1590 | 0 | - | 0/0/0 |
| pardons_far.glb | 0.05 | 0.01 | 0.01 | 0.01 | 1 | 572 | 1404 | - | 0 | - | 0/0/0 |
| boats_far.glb | 0.04 | 0.01 | 0.02 | 0.01 | 3 | 781 | 1047 | - | 1 | - | 0/0/0 |

shipped .glb (production build): 27.33 MB, gz 13.04 MB on the wire

45 .glb: 76.28 MB (gz 19.91); 49 other files: 12.77 MB (gz 12.73); all 89.05 MB (gz 32.64)

| other file | kB | gz kB | image |
|---|---|---|---|
| cars_sheet_o.webp | 2676 | 2670 | webp 4096x4096 |
| cars_sheet_n.webp | 1406 | 1400 | webp 4096x4096 |
| casino_kit_l.webp | 853 | 853 | webp 2048x2048 |
| mainst_o.webp | 809 | 809 | webp 2048x2048 |
| civic_o.webp | 806 | 806 | webp 2048x2048 |
| riverfront_o.webp | 781 | 781 | webp 2048x2048 |
| flora_far_mask.webp | 725 | 725 | webp 2048x2048 |
| casino_o.webp | 511 | 511 | webp 2048x2048 |
| flora_far.webp | 312 | 311 | webp 2048x2048 |
| flora_atlas.webp | 219 | 218 | webp 2048x1536 |
| flora_mask.webp | 207 | 204 | webp 2048x1536 |
| tow_o.webp | 191 | 191 | webp 1024x1024 |
| bolt_o.webp | 190 | 190 | webp 1024x1024 |
| sports_o.webp | 184 | 184 | webp 1024x1024 |
| taxi_o.webp | 184 | 184 | webp 1024x1024 |
| sedan_o.webp | 177 | 177 | webp 1024x1024 |
| cruiser_o.webp | 170 | 170 | webp 1024x1024 |
| muscle_o.webp | 169 | 169 | webp 1024x1024 |
| coupe_o.webp | 167 | 167 | webp 1024x1024 |
| cmax_o.webp | 166 | 166 | webp 1024x1024 |
| hatch_o.webp | 166 | 166 | webp 1024x1024 |
| van_o.webp | 166 | 166 | webp 1024x1024 |
| pickup_o.webp | 159 | 159 | webp 1024x1024 |
| bus_o.webp | 150 | 150 | webp 1024x1024 |
| bolt_n.webp | 107 | 107 | webp 1024x1024 |
| pardons_lm.webp | 100 | 100 | webp 1640x1272 |
| cruiser_n.webp | 100 | 100 | webp 1024x1024 |
| taxi_n.webp | 95 | 95 | webp 1024x1024 |
| flora_nrm.webp | 95 | 95 | webp 1024x768 |
| cmax_n.webp | 94 | 94 | webp 1024x1024 |
| coupe_n.webp | 90 | 90 | webp 1024x1024 |
| sedan_n.webp | 90 | 90 | webp 1024x1024 |
| muscle_n.webp | 88 | 88 | webp 1024x1024 |
| car_damage.webp | 80 | 80 | webp 512x512 |
| sports_n.webp | 76 | 76 | webp 1024x1024 |
| van_n.webp | 75 | 75 | webp 1024x1024 |
| hatch_n.webp | 74 | 74 | webp 1024x1024 |
| pickup_n.webp | 74 | 74 | webp 1024x1024 |
| tow_n.webp | 70 | 70 | webp 1024x1024 |
| bus_n.webp | 61 | 61 | webp 1024x1024 |
| cars_wheel_o.webp | 45 | 45 | webp 512x512 |
| mainst_bc.webp | 32 | 32 | webp 512x324 |
| cars_wheel_n.webp | 31 | 28 | webp 512x512 |
| pardons_stock.json | 18 | 3 | - |
| mainst_bn.webp | 15 | 15 | webp 512x324 |
| casino_kit_p.webp | 12 | 12 | webp 256x184 |
| speedscan_int.json | 9 | 2 | - |
| clap_bc.webp | 5 | 5 | webp 256x256 |
| clap_bn.webp | 1 | 1 | webp 256x256 |

Validity: **flora2.glb has 74 errors** (`ACCESSOR_NON_CLAMPED`: normalized integer accessors written by flora.py's own glTF
writer hold values outside the range the spec allows, e.g. -32768 in a normalized short). three loads it today; a strict loader
or a future three may not. Person and moose files warn `NODE_SKINNED_MESH_NON_ROOT` (harmless in three). Everything else is
clean. Unit 2 should fail on errors and print warnings.

## The four big files

### Where the bytes go (source; kB)

| file | positions | normals | colours | UVs | indices | level 0 | level 1 | level 2 |
|---|---|---|---|---|---|---|---|---|
| riverfront | 2371 | 2371 | 1580 | 983 | 586 | 5281 | 2073 | 525 |
| civic | 2213 | 2213 | 1475 | 832 | 535 | 4463 | 2106 | 632 |
| mainst | 2100 | 2100 | 1400 | 896 | 522 | 4817 | 1788 | 391 |
| houses | 2093 | 2093 | 1395 | 0 | 412 | 4589 | 1060 | 342 |

On the wire (shipped gz, measured by dropping one level at a time from the build copy):

| file | whole | level 0 | level 1 | rest |
|---|---|---|---|---|
| riverfront | 837 kB | 569 | 221 | 47 |
| civic | 871 kB | 514 | 267 | 90 |
| mainst | 723 kB | 498 | 177 | 48 |
| houses | 485 kB | 363 | 94 | 28 |

Level 0 (the close-up level, with the only UVs, for the baked occlusion) is 60-75% of every file on the wire.

Every vertex carries its own normal and colour because all faces are flat with their own corners (`Mesh.face()` in both
scripts appends 3-4 new vertices per face): 2.0 vertices per triangle everywhere. Flat-shaded triangles: riverfront 98.4%,
civic 97.7%, mainst 99.8%, houses 100%.

### Duplicated and unused data

- **houses.glb: the mirror-image hand is half the file.** Every two-handed design is exported twice (`<name>m_<lod>`), made
  by `Mesh.mirrored(w)` in tools/blender/houses.py (main loop, `mm = m.mirrored(mt['w']) if hand else m`): x -> w - x, winding
  reversed, same colours. 2.94 MB of the 5.93 MB source, **237 kB of the 485 kB on the wire** (measured by dropping them).
  The loader needs them only because an InstancedMesh cannot take a negative scale; it can build the mirror itself at load
  (x -> w - x, normal.x negated, each triangle's index order reversed), a few ms once.
- houses.glb: 29 meshes have positions and indices identical to another (cape_c = cape_a in all levels and hands; they differ
  in colour only). 856 kB of duplicated accessors in the source; the build's dedup already merges them, so ~0 on the wire.
- mainst.glb: the glass `_1g` mesh equals `_0g` for 8 designs (14 kB; merged by the build already).
- No unused accessors, meshes or materials in any of the four. No duplicate materials (each file has one `bld`; the loaders
  make their own materials anyway).

### Parts too small to see

None. Every connected piece (vertices welded at 0.1 mm) was projected at the nearest distance its level is ever drawn
(1080-px screen, the game's 60 degree FOV; switch distances from the loaders: riverfront mill 42/170, footbridge 110/380,
stack 80/260; civic ph 60/210, dlo 45/150, chw 50/190, chb 60/230, chs 45/160; mainst 48/150; houses 55/170). Zero pieces
under 1 px at levels 1 and 2 in all four files; under 2 px only 4 pieces (48 triangles) in riverfront's level 2. The level
builders already drop small things well. **No savings here.**

### Faces that can never be seen

Test (in the open Blender, `scratch/models/hidden.py`): a face is hidden when all 16 rays over its hemisphere hit the same
design (enclosed: inside walls, under roofs, butted against another part), or it faces down at the base. Window panes inside
the main mesh count as opaque (they are, in the game); mainst's transparent shopfront glass is a separate mesh and was left
out, so faces behind it count as visible.

| file | level 0 hidden triangles | (area) | level 1 hidden | (area) |
|---|---|---|---|---|
| riverfront | 11,916 of 62,521 = **19%** | 26% | 2,955 of 29,973 = 10% | 20% |
| civic | 14,096 of 51,883 = **27%** | 57% | 7,278 of 30,007 = 24% | 57% |
| mainst | 21,243 of 57,311 = **37%** | 23% | 5,777 of 26,079 = 22% | 18% |
| houses | 20,952 of 68,054 = **31%** | 44% | 3,169 of 15,958 = 20% | 44% |

Picture `shots/models-dec7/hidden_faces.png` shows ONLY the hidden faces of ph_0 (civic, blue), secondguess_0 (mainst, green),
lw_sec_0 (riverfront, red) and td_a_0 (houses, gold). By size, most hidden triangles are small (ph_0: 5,749 of 7,061 under
0.1 m2; secondguess_0: 3,610 of 4,073), i.e. the ends and backs of trim boxes; most hidden AREA is a few big faces (ph_0: 404
faces over 1 m2 making 10,020 m2, the inside of the walls and floors).

Which code makes them:
- `Mesh.box()` (buildings.py line 87, houses.py line 70) emits all six faces unless `skip` is given. In buildings.py only 20 of
  84 `.box(` calls in the Main St section and 23 of 94 in the riverfront/civic section pass `skip`; window frames, sills,
  cornices, pilasters, string courses and quoins are boxes glued to a wall, so their back face sits on the wall and their ends
  butt into neighbours. houses.py's `window()` already passes `skip='k'`, but its corner boards (`m.box(x, x + 0.1, ...,
  skip='')` in triple() and the other designs), porch boxes and the stacked porch decks do not.
- The building bodies are closed boxes: houses.py `m.box(0, w, BASE, H, -D, 0, wall, 1.0, skip='b')` keeps its top under the
  roof; buildings.py's wall boxes keep their inner faces (the big blue/red silhouettes in the picture are the insides of the
  front walls, with the window holes).
- mainst: `Build.body()` puts sash windows and two boxes per window on both party walls ("hidden against a neighbour" says its
  own comment). These face outwards so the test above does not count them; in a row they are hidden by the next building. ±x
  facing triangles are about 29% of secondguess_0. Which sides really touch a neighbour needs the placement (mainStreetAssets.ts
  `row()`), not checked here.

### How much each lower level really saves

Triangles per design, levels 0/1/2 (level 1 as % of level 0, level 2 as % of level 1):
- riverfront: lw_sec 19712/9012/2164 (46%, 24%), lw_ell 14673/6679/1697 (46%, 25%), fb 8756/4996/544 (57%, 11%),
  lw_end 7887/3617/887 (46%, 25%), lw_tower 7013/3649/1291 (52%, 35%), lw_boiler 4172/1824/638 (44%, 35%), lw_stack 308/196/98.
- civic: ph 23276/12976/3546 (56%, 27%), chb 11870/7782/2118 (**66%**, 27%), chw 6343/3171/941 (50%, 30%), chs 5643/3329/985
  (59%, 30%), dlo 4751/2749/881 (58%, 32%).
- mainst: 12 designs, level 1 is 35-56% of level 0, level 2 is 18-30% of level 1.
- houses: level 1 is 19-30% of level 0, level 2 is 29-40% of level 1, except car0/1/2 (142/142/22) and shed_a (44/44/24),
  whose level 1 IS level 0 (pure waste but tiny).

Level 2 earns its keep everywhere (18-35% of level 1). Level 1 of riverfront, civic and mainst keeps about half of level 0,
where houses manage a quarter: that is where a "far version that saves too little" is (unit 7), worth most on civic (chb, ph).

## Ranked savings for units 3-7

Wire kB is shipped-gz, measured one change at a time on the build copy (they overlap, so do not add them exactly). Source MB is
public/models. "Cost" is under the owner's decision 2.

| # | change | where | files | wire kB saved | source MB saved | cost to the look |
|---|---|---|---|---|---|---|
| 1 | **Quantize positions** to 16 bit (KHR_mesh_quantization through meshopt's FILTER method) | tools/assets/optimize.mjs pattern, plus each loader applying the node's dequantize transform to the geometry (the game ignores node transforms today, which is why positions were left float) | all four (and every other .glb) | riverfront 236, civic 228, mainst 151, houses 80 = **~695** | 0 (build only) | none seen in numbers: 16 bit over a 70 m design is ~1 mm; risk is z-fighting where parts sit 1-4 mm apart. 14 bit measured the same wire size, so use 16 |
| 2 | **Build the mirror hand in the loader**, export one hand | houses.py main loop (drop `m.mirrored`), houseAssets.ts (mirror at load), houses_far.glb likewise | houses | **237** | 2.94 | none (same triangles) |
| 3 | **Drop hidden faces at export**: pass `skip` for faces against walls/ends, or one BVH pass per design before export (the scripts already build a BVH in `vertex_ao`) dropping faces whose 16 rays all hit | `Mesh.box()` callers / an export filter in buildings.py and houses.py | all four | about riverfront 130, civic 200, mainst 220, houses 130 (65 after #2) = **~550-680** (estimate: hidden share x level wire) | about 1.2 / 1.7 / 2.2 / 1.6 | none if the test is right; risk: a face seen from a spot the test cannot know (through glass, from inside an enterable room) disappears. Check before/after pictures near, street, far, night |
| 4 | 8-bit normals and colours (now 10 and 12 bit) | optimize.mjs quantize options | all | riverfront 90, civic 116, mainst 86, houses 142 = **~430** | 0 | possible banding in vertex occlusion gradients in dark colours; must be looked at. Lower priority than 1-3 |
| 5 | Leaner level 1 for riverfront / civic / mainst (aim near houses' 25-35% of level 0) | the `lod == 1` branches in buildings.py (window frames as quads not boxes, as houses.py already does) | riverfront, civic, mainst | about 75 / 110 / 60 = **~245** | about 0.7 / 0.7 / 0.6 | level 1 starts at 42-60 m; frames as flat quads read the same there; outlines unchanged. Unit 7 |
| 6 | Mainst party-wall side windows only on ends that face a lane or corner | buildings.py `Build.body()`; needs the placement in mainStreetAssets.ts | mainst | maybe 50-75 (not measured) | ~0.6 | none where a neighbour covers it |
| 7 | Flat shading in the shader, drop NORMAL | loaders' materials (flatShading) + export | all four | 75 / 73 / 52 / 29 = **~230** (on top of current quantization) | 2.0-2.4 each | the 0-2.3% curved faces (stacks, domes, columns) turn faceted; shader change; lowest priority |
| 8 | Level 1 = level 0 for car0-2 and shed_a in houses | houses.py car()/shed() | houses | < 5 | < 0.05 | none |

Suggested order for units 3-6 (one file each): **houses first** (#2 alone halves it on the wire, #3 next), then **mainst**
(#3 has its largest share there, 37%), **civic** (#3, then #5 on chb/ph in unit 7), **riverfront** (#3). #1 is a pipeline +
loader change for all files at once and gives the most wire bytes of any single change; it does not fit "one file per unit",
so the lead should decide whether it becomes its own unit (it touches tools/assets/optimize.mjs and four loaders, not the
Blender scripts). Rough total for the four files with #1 + #2 + #3: 2.9 MB -> about 1.5 MB on the wire.

## SpeedScan floors and plaza trees (q=high, today, in the game)

- **Floor 12** (`shots/models-dec7/floor_12.png`): no longer the near-empty room of glitch-audit item 14: rows of desks with
  screens, chairs, a kitchenette, a whiteboard, ceiling tiles and lights, the city through the windows, people at work. Two things
  still look a little off: blotchy dark shading on the big white wall at left, and the items on the long counter at right look
  scattered or lying flat at this angle (not checked closer). Not broken.
- **Floor 34** (`shots/models-dec7/floor_34.png`): the renovation floor now reads as one: bare grey concrete (the pastel specks
  are gone), missing ceiling tiles, a step-ladder, a dust sheet, columns, an office area beyond. Same blotchy wall shading.
  Does not look wrong.
- **Plaza trees** (item 18): `teleport(17,30,0)` now lands INSIDE the SpeedScan lobby (`plaza_trees.png`, `plaza_trees_b.png`):
  the lobby planters are the office kit's leafy plant in white pots (speedscanInterior.ts LOBBY_TREES, k_plantbig), no
  green boulders in black cubes. From outside (`plaza_out.png`, camera pinned south of the lobby) the plaza shows snow, benches
  and the lit SpeedScan canopy and no blob trees. Item 18 looks fixed for the SpeedScan side; the casino approach was not
  checked. Still visible there: item 19 (plain white plaza) and an unexplained flat lime-green rectangle at the canopy's left
  end (probably a sign or screen face; not identified).

Units 8-9: nothing from these pictures needs Blender work; the wall shading on floors 12/34 is the only candidate, and small.

## Checks at the end of this unit

`npx tsc --noEmit` clean; `node tools/shot.mjs` boots with `"errors": []` at high and at `--query q=low`. No file in src/,
public/ or tools/blender/ was changed. The MifBlender Blender was left with an empty scene (`read_homefile(use_empty=True)`);
nothing was saved from it and no other Blender was started.

## Unit 7 and the oddities (Dec 7)

### A. Far versions earn their keep

Measured with `node tools/models/measure.mjs --no-validate --detail <file>` on today's public/models (after units 3-6), switch
distances read from the loaders. "1/0" is level 1's triangles as a share of level 0's, "2/1" level 2's of level 1's; a level
that keeps more than ~75% of the one above (saves under ~25%) is flagged.

| file | switch 0->1 / 1->2 (m) | 1/0 per design | 2/1 per design | flagged |
|---|---|---|---|---|
| riverfront | mill 42/170, fb 110/380, stack 80/260 (riverfrontAssets.ts NEAR) | 45-64% | 10-50% | none (lw_stack 2/1 50%, 98 tris: tiny) |
| civic | ph 60/210, dlo 45/150, chw 50/190, chb 60/230, chs 45/160 (civicAssets.ts NEAR) | 46-59% (chb highest) | 31-40% | none |
| mainst | 48/150 (mainStreetAssets.ts NEAR1/NEAR2) | 39-59% | 20-33% | none; the shopfront glass child of 6 designs is the same at levels 0 and 1 (duplicate meshes, ~14 kB, harmless) |
| houses | 55/170 per instance (houseAssets.ts NEAR0/NEAR1, regroup every 10 m) | 23-50% | 28-38% | none (garage 50%, 100 tris) |
| casino | 95/300 (casino.ts) | cs 42% | 28% | none |
| speedscan | 140/480 (speedscanHQ.ts) | hq 54% | 39% | none |
| civic_hero | 70/220 (civicHero.ts) | 15-32%, **church_gothic 80%** | 11-20% | **church_gothic level 1 saves only 20%** (1782 -> 1430 tris) |
| campus_hero | 120/280 (dithersHero.ts) | 33-46% | 22-33% | none |

The _far files are not levels in the game: each is the WHOLE file the low preset and phones fetch instead of the big one
(levels 2, or 1 and 2, alone). Against the file they replace (gz, from measure.mjs): riverfront 0.08 vs 1.18 MB, civic 0.10 vs
1.09, mainst 0.04 vs 1.00, houses 0.02 vs 0.39, casino 0.05 vs 0.45, speedscan 0.02 vs 0.17, civic_hero 0.19 vs 0.67,
campus_hero 0.09 vs 0.26, pardons 0.01 vs 0.23. All save 64-98%: every one earns its keep.

The one flag, civic_hero's church_gothic level 1, is a few hundred triangles on one building: waste, but not worth a Blender
unit on its own (fix it in civic_hero.py's level-1 branch the next time that script is opened). No switch distance was changed.

Walk-in in the PRODUCTION build (`npm run build`, then `node scratch/unit7/sweep.mjs`, pw.mjs boot({dist:true}), q=high,
13:00, clear): stills every 10 m across each switch, camera at eye height (1.7 m over the ground under it) on the way in, plus
the same camera AT the switch distance with the level forced near/far (`lod.levels[i].object.visible`), mean absolute pixel
difference of each pair (0-255 per channel):
- Main St, walking up the middle of the street toward the building (x 70): 160 -> 20 m, levels change at 150 and 48 m. Forced
  pairs at the switch: L0/L1 0.16, L1/L2 0.10. Neighbouring stills differ by 30-44 whether or not a level changes (the camera
  moved 10 m); nothing pops by eye (scratch/unit7/shots/sheet_mainst.png).
- Postponement Hall, on its front axis: forced L0/L1 at 61 m 1.29 (same picture by eye: the trim gets a little simpler,
  sheet_ph_pop.png); L1/L2 at 211 m 0.10, but there the axis runs into a brick building, so the 211 m pair proves little.
- Houses (the td_a pair of scratch/houses-dec7), 190 -> 35 m: the 170 m switch could not be seen (commercial buildings stand
  between); from 75 m down the triple-deckers change level at 55 m without a visible step (sheet_houses.png).
Verdict: no pop worth a fix at any switch distance looked at; nothing changed for A.

### B. The lime-green rectangle at the SpeedScan canopy's left end

It was the FLAG: speedscan.py's plaza furniture put on each of the two flagpoles (model x -18 and +18, z 30, 11.6-13.6 m up)
a stiff 3.1 x 2 x 0.04 m box of pure LIME (0x84cc16), no pattern, so from the plaza it read as a placeholder card or a sign
that had lost its picture (found by raycasting the lime pixels: speedscan-tower mesh, vertex colour 0.23/0.60/0.01, at model
(-16, 12.5, 30)). Fixed in tools/blender/speedscan.py (new `flag()`): a 3 x 1.9 m flag in eight folds, sagging a little at
the fly end, white field over the brand's cyan and navy stripes, navy sleeve at the hoist, both sides drawn, and a gilt ball on
each pole. Level 0 only (as before). Re-exported with the window showing (--factory-startup, scratch/blender.lock).
speedscan.glb 1,078,980 -> 1,091,300 bytes, 14,586 -> 14,762 triangles (still under its budget 1,111,350 / 15,024, so the
budget was left as it is); speedscan_far.glb byte-identical. Pictures: scratch/unit7/shots/ab_flag.png (old file routed in |
new), flags_close.png.

### C. Blotchy dark shading on the white walls of floors 12 and 34

Not the walls: floors 12-70 are built in code (speedscanFloors.ts), flat vertex colours drawn unlit, no bake and no texture.
The blotches are the screen-space ambient occlusion of core/post.ts: on a long flat wall seen close at a grazing angle (the lift
core's back wall along the print rows on 12, the same core on 34), its half-size samples land behind the wall's own depth and
the depth-aware blur spreads them into grey smudges, darkest along the ceiling join (proved by shooting the same view with
`post.ao = 0` and with `post.debug = 1`, the occlusion alone: scratch/unit7/shots/sheet_floor12_back.png). Fixed in
speedscanFloors.ts, not post.ts: while the camera is on a built floor the occlusion strength is 0.35 (FLOOR_AO), back to 1
when it leaves, written only on a change. The light on these floors is in the colours, so they keep their look; a faint contact
shade stays under desks and in corners. Before/after of the same views: scratch/unit7/shots/ab_floors.png. The proper general
fix (fade the occlusion where the view grazes a surface, or a normal-aware sample) belongs to post.ts and would help every
large flat wall in the game; left for the owner of that file.

Checks: `node tools/models/check.mjs` 45 OK, 0 FAIL; `npx tsc --noEmit` clean; tools/shot.mjs boots with "errors": [] at high
and at q=low. The MifBlender window was not used; no other Blender window was left open.
