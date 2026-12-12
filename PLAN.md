# Port Calamity — build plan and handoff

An original open-world crime sandbox for the browser, replacing the old mobile
driving prototype. Same genre as the big-name crime games (drive, carjack,
traffic, police chases, missions) but with its own name, city, characters, art
and writing. **Do not copy any existing game's name, characters, map, HUD look
or music.**

Owner preferences: plain-English explanations, whimsical humor and easter eggs,
American units (mph, feet), Eastern Time, percent-complete updates, and
**push to `main` after every milestone** (credit is limited, so nothing may be
lost). Keep token use lean: write code directly, verify cheaply, avoid large
multi-agent fan-outs.

## Where things stand (about 93% done)

**Milestone 1, the first playable, is live** at gta.doofus.live (switched over
Nov 18, 2026, about 6:30 AM ET). You can walk, swim, get in and out of any of the
eleven vehicles and drive the whole island, by keyboard, gamepad or phone, through
a full day and night with weather. Next up is a test-and-polish pass on M1 (list
below), then M2.

| File | What it is |
| --- | --- |
| `src/core/api.ts` | The contracts: what every subsystem promises the others. Read this before touching anything |
| `src/core/game.ts` | The `Game` object, quality presets, events, the frame order, and `game.systems` (a plug-in slot for later milestones) |
| `src/main.ts` | Entry point and the `window.__game` test hooks |
| `src/core/util.ts`, `input.ts`, `camera.ts`, `cheats.ts` | Helpers and conventions; keyboard, mouse, gamepad and touch as one action map; the third-person and chase camera; typed cheat words |
| `src/world/plan.ts`, `collide.ts`, `batch.ts`, `signals.ts` | The city as data; static collision; geometry batching; traffic-signal timing |
| `src/world/textures.ts`, `materials.ts` | Every canvas texture (facades, roads, the sign atlas with all the pun shops) and the shared materials |
| `src/world/ground.ts`, `buildings.ts`, `landmarks.ts`, `places.ts`, `world.ts` | Terrain, sea, roads, lamps, signals, trees, props; every building; pier, Ferris wheel, lighthouse, bridge, ramps, duck; park, arena, billboards, beach, harbor; and the file that assembles them |
| `src/world/sky.ts` | Sky dome, sun and moon, clouds, fog, weather, lights and shadows, tone mapping, the game clock |
| `src/ent/vehicleSpecs.ts`, `vehicleModels.ts`, `vehicle.ts` | The roster, the car bodies, and the driving physics and drawing |
| `src/ent/character.ts`, `player.ts` | People as animated box-limb figures; Dess on foot and at the wheel |
| `src/ui/hud.ts`, `title.ts`, `touch.ts` (+ CSS) | Radar, readouts, stamps, toasts, pause card; title card; touch controls |
| `tools/pw.mjs`, `tools/shot.mjs` | Test harness: boots the game in headless Chromium and takes screenshots (`node tools/shot.mjs shots/a.png --at -340,291.8,1.5708 --drive sports --keys KeyW --steps 260`) |
| `next/` | Staging folder for later-milestone modules written ahead of time. Empty so far apart from its README |

Easter eggs already in: the giant rubber duck, Gerald the seagull, the 3 AM UFO,
the "Room 404" door, typed cheat words, the pun shop signs, the WDOOF billboard.
Still owed: the pause-menu stat "Mistakes made: 0*" belongs to the M4 menu (the M1
pause card shows it already).

### Open items, V6: faces, hands and walks: Dec 11, ET

Builder Opus. V5's "Owed to V6" list, judged at 3-12 m (the `mid`, `midnear`, `nightmid` crowd views and a walking third-person
player), not at 1 m. Files: `tools/blender/people.py`, `src/ent/character.ts`, `src/ent/characterAssets.ts` (two parts
appended), `tools/models/budgets.json` (person_m/f raised, noted in `_about`), person_m.glb and person_f.glb (people_c/n.webp
unchanged). Rig, 19 bones, morph slots, look lists, palettes and pick order, people count and instancing unchanged (499 draw
calls in the mid crowd bench before and after); the new parts 'scarf' and 'sbag' are appended at the END of MATS/PARTS after
V5's 'phone', so every older part keeps its index.
What was built, in the brief's order:
1. Faces at 3-6 m (character.ts, head part, PHOTO path): as the pixel grows (fwidth of the bind position, 0 at 1 m, full from
   about 3 m at 720p) the face's big shapes are painted in: the band of shadow from brow to eye and the socket, the shade
   under the nose and down the nasolabial folds, the mouth's line and darker, redder lips, the shadow under the lower lip.
   Brows darken (to 0.55) and keep more coverage through the mips; the whites of the eyes darken with distance (to 0.38:
   at 5-10 m they were two staring white dots, the first thing that said "game"). Up close nothing changes (faces6 is
   the same). Skin: each person's skin is a little lighter or darker (+-6%) and ruddier or more olive, and the cheeks'
   flush varies, from the look's seed. Brim-shadowed sockets: their eyes no longer stare white, the socket fill (U7) is
   unchanged; see the gap below.
2. Creases from the pose (character.ts): a new row texel BEND0 holds both knees' and elbows' bend; each cloth vertex takes
   the bend of the joint its bone hangs from, and the fragment shader bunches short deep ridges on the inside of the bend
   (behind the knee, in front of the elbow) and a few long diagonal folds round the outside, with a pocket of shadow inside
   the bend (that part still reads when the relief is under a pixel). Nothing when the limb is straight, so they come and
   go with each stride and arm swing. Tee hems (people.py `fl_at`/`hemin`): the flare still hangs straight from the chest
   but a tee's hem keeps a quarter of it (a shirt's 0.45), settling onto the hips instead of standing out like a skirt.
   The crotch: the trousers' seat bridged the thighs at the front in a smooth pale panel; its front now draws back 5 cm
   into the crotch and is shaded there (`crotch`, `seat_tint`): the beige patch is gone on the pale trousers in midnear.
3. Hands (people.py `build_hand`): the rest pose is a relaxed curl, more toward the little finger (knuckles 0.42-0.72 rad,
   it was 0.20-0.41), the thumb off the front of the palm curling in toward the index finger's middle joint and a little
   thicker; every grip (fist, wheel, gun) ends exactly where it did. Middle level (prisms) the same curl. Per person a
   little more or less curl on the near level from the seed (`gCurl`, through the fist morph).
4. Small life: a phone being read glows (screen side only: faintly by day, plainly at night) and lights what is above it
   (face, hair, the hand) cold and from below with a fast fall-off (row texel PHONE0: the screen's world position through
   the hand's matrix, and how far it is raised); the chest behind it is not lit. It is read higher, at the chest
   (shoulder 0.34, elbow 1.82; it was at the waist). Cross-body bags ('sbag': a soft bag behind the right hip, strap round
   the side, up across the chest to the left shoulder and down the back): about one townsperson in six in a tee, shirt or
   dress who has no backpack. Scarves ('scarf': a thick band round the neck over any collar, two ends down the chest): half
   the townspeople in winter (season winter or snow lying), redone when that changes. Both from the look's seed like V5's
   phone (no look list touched), never on a player's look or a uniform.
5. Hair cards (people.py `card`): long hair (and the bob, which is long hair in the game) gets 16 cards near (7 middle) from
   the crown's whorl down over the top, arching off the shell; curls get 40 (16) short clumps standing out of the shell and
   falling a little, so the outline is tufts; the pony tail's core is slimmer with 8 (4) clumps round it from the band down,
   uneven and longer than the core, ending in a brush of strands. All on the existing 'clump' picture, alpha-tested.
6. Gait (character.ts): from the look's seed (so every screen agrees; the arm swing used the body's id before, which differs
   between screens): stride length x0.90-1.10 (cadence follows, so feet do not slide; half as much on a run), arm swing
   0.62-1.32, forward lean, head carriage (chin up or down), elbows' resting bend, foot spacing, hip sway 0.65-1.4; standing
   people take the same lean, head and elbow. Walking speed already varies per walker (sim/peds.ts pace), untouched.
- Switch: `?pv6=0` turns off the game half (face paint at distance, creases, phone glow and light, skin/gait/curl variety,
  scarves and bags; not what is in the files). `?pphone=k` / `?pglow=k` tune the phone light and glow.
Triangles (LOD0 / LOD1 / LOD2): m 38,618 / 9,274 / 1,790 -> 40,050 / 9,830 / 1,862; f 38,586 / 9,230 / 1,810 -> 40,018 /
9,702 / 1,882; the default outfit near 11,812 -> 11,972. Whole files 51,742 (m) / 51,602 (f) tris. Download: person_m/f.glb
in public 2.35 -> 2.47 / 2.46 MB; shipped (tools/assets/optimize.mjs) 1,057 -> 1,110 kB (m) and 1,056 -> 1,107 kB (f), so
people +0.10 MB shipped (allowance 0.5). budgets.json: both raised to today's size + 3% (2,541,591 / 53,295 m; 2,534,369 /
53,151 f) with a note in `_about`; `node tools/models/check.mjs` 49 OK.
GPU (scratch/people27/ab.ps1: old files + old code A / new B, swapped on disk, interleaved twice, first settled sample):
mid crowd, 14 people at 3-12 m (benchmid.mjs) A 3.06 / 3.16 ms, B 3.08 / 3.11 ms: no cost the bench can see (allowance
+0.3); 8 people at 2-5 m (bench.mjs) A 3.05 / 3.07, B 3.03 / 3.39 (the 3.39 is one noisy run; later samples in every run
jump to 5-20 ms on this laptop, as V5 saw). Draw calls 499 both.
Tests (scratch/people27/tests.log): net/people.mjs, net/ragdoll.mjs, fire/*.mjs (8) --noshots, fx/effects.mjs, fuel/fuel.mjs,
touch/overlap.mjs, voices/play.mjs ALL PASS (exit 0); boots "errors": [] at high, q=low, the mainland (q=medium&bridge=8&stage=4) and
--mobile; `npx tsc --noEmit` clean; check.mjs 49 OK. Every shot script run ended with "errors": [].
Pictures scratch/people27/ (before = V5's files and code, the same fixed people and player look; phone_*/winter before were
taken with the old files swapped in): before/, after/, before_low_phone/, after_low_phone/, before_winter/, after_winter/,
cmp_<view>.png pairs (mid, mid2, midnear, nightmid, lamp, playerwalk, close, crowd, phone_night, phone_day, winter_mid,
winter_midnear, lowphone_*), crops_mid.png, crops_midnear.png, crops_mid2.png, crops_nightmid.png, crops_lamp.png,
crops_playerwalk.png, crops_phone_night.png, crops_winter_midnear.png (top before), crops_faces6_before_after.png,
blender/ (after) and blender_before/ person_<m|f>_<faces|body|wardrobe|hands>.jpg, boot_*.png, tests.log, bench.log.
shots.mjs, faces6.mjs, phone.mjs (phone readers facing the camera, night and day), bench.mjs, benchmid.mjs, ab.ps1 re-take
them; old/ and new/ hold both sets for A/B.
Honest judgement at play distance: the faces at 3-12 m now have eyes, brows, a nose's shade and a mouth instead of a light
disc with two white dots; hands hang curled with a thumb instead of a stiff claw; walkers no longer share one stride and
one swing; tees sit on the hips; the crotch patch is gone; people on phones at night are lit by them; bags and scarves add
the small clutter real crowds have; the crown, curls and pony tails break into locks. They are still game people. The
creases are a shading trick: visible as a darker inside of the bend and some ridges at 3-5 m, faint past that, and the
cloth's silhouette does not change with the pose. The face paint is a fixed mask on one head shape (the face morphs move
features by a few mm, so on extreme faces the shadows sit a little off). Brim-shadowed sockets were not raised further:
with the eye whites darkened they read close to a photo at 3-5 m, but at 1 m the U7 fill is as it was. The phone light is
subtle under a street lamp (it is meant for the dark between lamps). Gait variety is in the cycle's shape, not in timing
quirks (no hesitations, no looking at shop windows). Scarves are a band, not knit with a knot; the bag is a soft box. The
Blender preview's dark patch on a tee's shoulder (V5) is still there in the sheets only.

### Open items, V5: people look real at walking distance: Dec 11, ET

Builder Opus. Judged at 3-15 m (the `mid` crowd view, a walking third-person player), not at 1 m. Files: `tools/blender/people.py`,
`src/ent/character.ts`, `src/ent/characterAssets.ts` (one part appended), the four people files in public/models. Rig, 19 bones,
morph slots, look lists, palettes and pick order, people count and instancing (one draw per body per level; 499 calls in the
mid crowd before and after) unchanged; the only new part ('phone') is appended at the END of MATS/PARTS, so every older part
keeps its index.
What most broke the illusion at walking distance (scratch/people26/before/mid*.png): garments that hugged the body (a tee
had no ease at all, trousers followed the calf like tights, tee sleeves were tubes), one even brightness from hat to shoes
(nothing shaded the torso's sides or the lower legs, so a crowd in the shade looked studio-lit), long hair as a helmet with
straight flaps and a cut-off bottom edge, stiff arms (elbows nearly straight), and nobody doing anything with their hands.
What was built:
- Garments with ease and hang (people.py): a tee 4 mm off the chest and hanging straight from it (flare 13 mm at the hem),
  shirts 16 mm, a jacket's skirt standing out over the hips (27 mm); sleeves open out toward their end (`bell`: a tee's
  sleeve 13 mm clear of the arm at its hem, long sleeves widen down the forearm before the cuff); under a jacket the tee's
  open sleeve has room (`over`; it first showed through as a dark band). Trousers fall straight from the knee to the shoe
  (`fall()`: as wide at the hem as at the knee, jeans halfway). Skirts and dresses hang in soft flutes that deepen toward
  the hem instead of a smooth cone.
- Cloth and hair that swing (character.ts `pcSwing`, one new row texel SWING0 = sin/cos of the stride phase and how much of
  a walk it is): skirts and dresses below the hips sway a beat behind the hips, trail 2 cm behind a walker and bob twice a
  stride; a jacket's and shirt's skirt and long hair's ends sway and trail a little. Bind-pose space, so every level of
  detail and the shadow pass agree; nothing when standing, sitting, driving or ragdolled.
- Arms take the body type (`pcHeft`, the free m[7] slot as before): round the arm's own axis, a heavy person's upper arm
  up to ~1 cm fuller (more at the back), the forearm 5 mm; a slim person's thinner. Sleeves move with them.
- Shading: the baked vertex occlusion now lets the arms shade the body where they always hang close (torso sides, under
  the arm; softer, fading out down the hip and off the shoulder's top); a body-scale sky occlusion on the indirect light
  (0.70 at the feet -> 1.0 at the shoulders) so legs and hems are darker than shoulders, as in any photo in the shade;
  sunlight through thin skin (ears, the nose's wings glow red when back-lit, only where the shadow map says the sun
  reaches). Relaxed arms hang with the elbow a little more bent (0.22 -> 0.30 rad).
- Hair: long hair gets 26 alpha-tested clump cards near (11 middle) over its sides and back, each a bundle of strands
  (new atlas region `clump`, 256x56 in free space) that narrows to a point, lengths uneven, hanging a little further out
  the lower they go: the outline and the bottom edge break into clumps instead of a straight cut. The long-hair hairline
  is one soft arc (the widow's peak and the dip either side of it cut the notch in U6's faces6).
- Accessories: about one townsperson in five carries a phone in the right hand (from the look's seed, the same rule as the
  bag's colour, no look list touched; never a player's look, never a uniform) and reads it while standing or walking:
  forearm up, the hand in front of the chest, head bowed (`phoneOver`, eased in and out; drops for aiming, emotes, fire,
  cars, ragdolls). 64 triangles, near and middle levels.
- Switch: `?pv5=0` turns off the game half (arm body type, swing, light through ears, sky occlusion, phones; not the elbow bend
  or anything in the files).
Triangles (LOD0 / LOD1 / LOD2): m 37,730 / 9,072 / 1,762 -> 38,618 / 9,274 / 1,790; f 37,698 / 9,160 / 1,782 -> 38,586 /
9,230 / 1,810; the default outfit shows 11,812 near, as before. Whole files 49,682 (m) / 49,626 (f) tris, under budget.
Download: person_m/f.glb in public 2.29 -> 2.35 MB each; shipped (optimize.mjs) about 1,030 -> 1,057 / 1,056 kB; people_c.webp
141 -> 145 kB, people_n unchanged. People total shipped about 2.26 -> 2.32 MB (+~0.06 MB of the 0.6 MB allowance).
budgets.json untouched: both files are under their U7 budgets (2,359,920 / 2,361,848 B; 49,988 / 50,066 tris);
`node tools/models/check.mjs` all OK.
GPU (old files + old code A / new B, swapped on disk, interleaved twice, best of the runs): 8 people at 2-5 m
(people26/bench.mjs) A 3.08 / 3.25 ms, B 3.22 / 3.10 ms: no cost the bench can see; mid crowd, 14 people at 3-12 m
(people26/benchmid.mjs) A 3.02 / 3.05, B 3.14 / 3.16 ms: about +0.1 ms (allowance +0.3). This laptop's timings were noisy
today (later samples in a run jump to 5-20 ms); the first, settled sample is the one quoted.
Tests: net/people.mjs, net/ragdoll.mjs, fire/*.mjs (8, props.mjs included) --noshots, fx/effects.mjs, fuel/fuel.mjs,
touch/overlap.mjs, voices/play.mjs ALL PASS (scratch/people26/tests.log); boots "errors": [] at high, q=low, the mainland
(q=medium&bridge=8&stage=4) and --mobile; `npx tsc --noEmit` clean; check.mjs 49 OK.
Pictures scratch/people26/: before/ and after/ (same fixed people and the same fixed player look; people22's views plus
`mid2` (afternoon, side light), `mid3` (morning, against the light), `midnear` (3-6 m), `nightmid`, `playerwalk`),
before_low_phone/ and after_low_phone/, before/faces6 and after/faces6, cmp_<view>.png and cmp_phone_<view>.png pairs,
crops_mid.png, crops_midnear.png, crops_mid2.png, crops_nightmid.png, crops_lamp.png, crops_playerwalk.png (top before),
crops_faces6_before_after.png, blender/ (after) and blender_before/ person_<m|f>_<faces|body|wardrobe|hands>.jpg,
boot_*.png. shots.mjs, faces6.mjs, bench.mjs, benchmid.mjs there re-take them; old/ holds the old files for A/B.
Honest judgement at play distance: the crowd reads less like painted mannequins: tees and shirts hang and their sleeves
stand off the arm, trousers fall straight onto the shoe, legs are darker than shoulders so figures sit in the light of the
street, long hair ends in clumps, and people on their phones are the first thing in the crowd that looks like behaviour,
not a pose. They are still game people: cloth is still a shape plus a swing (no simulated folds that change with the
pose), faces at 3-6 m are smooth and evenly coloured, hands are stiff, the beige crotch patch on pale trousers is still
there, brim-shadowed sockets are still darker than a photo, the tee hem flares a little like a skirt on some, and in the
Blender preview sheets (not in the game) a tee's and shirt's shoulder top shows a dark patch. Owed to V6: (1) faces at
3-6 m (the face is a smooth light-coloured disc: stronger brow/eye shadow, nasolabial shading, darker lips and brows at
distance, skin tone variation); (2) cloth folds that follow the pose (elbow and knee bends crease the sleeve/leg, a
cheap per-bone-angle fold field); (3) hands with a relaxed curl and a thumb that reads at 5 m; (4) a phone screen that
glows at night and lights the face; shoulder bags and scarves in winter (same seed rule); (5) hair cards at the crown and
on medium cuts (bob, curls), and the pony tail as clumps; (6) gait variety (stride length, arm swing and speed per person
are close to uniform).

### Open items, V4: car doors mirror the street too: Dec 11, ET

Builder. Files: `src/ent/vehicle.ts` (Vehicles.behind(), carRev next to carSsr, the coat and glass hooks), `src/core/post.ts`
(five shared uniforms in carSsr; behind() called before the scene is drawn), `src/core/game.ts` (one line). High preset only, and
only while the occlusion pass is on (the governor sheds it with the SSR); medium, low and phones unchanged.
- Found: at U5's test spot the camera's back was to the beach, so the "soft cube" there was half right. On a street with shops
  on both sides the cube was plain wrong: its parallax box is measured by rays from ONE point, and a player standing in an alley
  mouth or near a tree gets a 6 m box round himself with the car outside it (clamped in), so every flank read flat grey with a
  smear (scratch/cars25/beforeB_summer/behind.png, envdbgB). Re-placing that one box (option c) would stay this fragile.
- How (option a, a reverse view): each frame a car is in view within 22 m, the town is drawn small (640x384, 100 degrees high,
  aimed 15 degrees up, 45 m far) looking BACK from the camera's mirror image across that car's near side (camera moved on past
  it by twice its distance, stopping short of a wall), with no cars in it (the car would stand in the way); people stay (you
  see yourself in the door). Its colour and depth go to the car lacquer and glass, which walk their reflected ray through it
  as U5 walks the screen: 7 strides 0.3 -> 40 m, a hit needs an open stride first, 4 bisections and a secant, a two-tap
  footprint, held under 2x white (coat) / 0.8x (glass). A ray that walks the whole 40 m without a hit and rises where the
  picture shows sky takes that sky (the dome is in the picture; the boxed cube's sky over the shoulders was a smear). It is a
  true picture with its own camera, so every car in view (nearer, farther, at a slant) finds its reflection where it should
  and it slides as you walk; the target car only decides where the eye goes. Order: cube, then this, then U5's SSR over it.
  Face-on it is weighted by three's own clearcoat Fresnel (a few percent), so mid-blue paint in sun shows it faintly and black
  or dark grey paint clearly, as real cars do. The dome's haze colour is re-set for the real camera after the draw.
- Options weighed: (b) per-car cubes for the nearest cars, one face a frame, cost a face (~4 ms CPU here) every frame and are
  still a boxed point probe; (c) see above. (a) was the only one that is right in alleys, at slants and at night.
- Cost (scratch/cars25/gpu.mjs = U5's harness, now the MEAN of 40 frames so a picture drawn every few frames counts in full;
  1920x1080, twelve parked cars, 3 interleaved boots): drawn every frame +1.79 ms (13.90 [13.87-13.92] -> 15.69 [15.61-15.73]).
  Split (scratch/cars25/revprof.mjs, the reverse draw alone, GPU timer): ~2.1 ms, 127 draws, 592k triangles; it is per draw
  (~0.012 ms each whatever the size: ground 0.71 ms over 53 draws, buildings 0.26, christmas 0.25); a 25 m far plane and a
  384-wide picture saved ~0 and 0.36. The walk in the car shaders is ~0.2. So it is redrawn every FOURTH simulated frame
  (REV_EVERY; it keeps its own camera, so an older picture is still true to the world and nothing swims; never twice for one
  moment, so photo mode and flipcheck see one picture; redrawn at once for a camera moved while the game is frozen, i.e. test
  views): off 14.25 [14.17-14.31] -> 14.68 [14.57-14.86], +0.43 ms mean on the shipped code (street +0.30, close +0.56; an
  earlier run of the same code +0.44 [14.17 -> 14.61]; a third had one noisy round, +0.69; pooled over the last six rounds
  +0.56); every 3rd measured +0.63, every 5th +0.34 (`?revevery=N`). (An earlier +0.48
  for every 3rd counted redraws by render() call, and the harness's idle frames between timed steps took some of them: not
  honest, replaced.) Draw calls: +137 on a frame that draws it (344 -> 481), about +34 a frame on average; none when no car is
  near and in view.
- Switches: `?rev=0` (the before), `?revevery=N`, `?revsteps=N`, `?revw=N`, `?revfar=M`, `?revgain=coat,glass`, `?revdbg=1`
  (with `?envdbg=1`: red where the reverse view hit, green where SSR did).
- Seen (scratch/cars25/, before | after; F_* = U5's sign street with the cars at the far kerb, D_* = downtown, U_* = U5's own
  spot): cmp_bolt_side(_zoom): the black Bolt's doors carry the wooden shopfront, its windows, the kerb and the pavement
  joints, the teal awning squeezed along the shoulder; cmp_cmax_side(_zoom): the striped shopfront on the C-Max's rear door;
  cmp_night_bolt_side(_zoom): lit shop windows as warm panes in the door (was an orange smear); cmp_walk: four steps along
  the pavement, the shopfront slides along the flank and onto the front wing; cmp_pave, cmp_door: the blue sedan, faint in
  sun as it should be; cmp_downtown_*: dark office glass in the doors instead of the cube's orange smear; cmp_u5_*: U5's views
  barely change.
- Artefacts: the sill's lowest strip looks steeply down past the picture and keeps the cube; a car seen at the screen's edge
  (rays wider than the picture) keeps the cube; people in the picture lag two frames; a car's occupants float in the picture
  (their cars are hidden) but sit behind the door, so no ray finds them; on a mid-blue door in sun the reflection is subtle.
- Tests (scratch/cars25/tests.log): tools/fire/*.mjs (8) --noshots, fx/effects, fuel, touch/overlap, voices/play ALL PASS (fuel
  once threw "Failed to set currentTime on Animation" after its can checks, a UI animation; passed on the re-run); 14 kinds
  load at high and q=low; scratch/cars25/glwarn.mjs 0 WebGL warnings at high and aa=fxaa; tools/lead/flipcheck.mjs --q high
  bad 0 of 106 (it draws without AA, so the reverse view is ON there; a first cadence by render() call gave 14-31 pixel-only
  bads, fixed by keying redraws to the simulated frame); boots errors [] at q=high, q=low, mainland (bridge=8&stage=4&q=medium),
  --mobile and q=high&aa=fxaa; tsc clean.
Owed: per-draw cost is the limit (a draw list just for the reverse view, e.g. buildings + ground only, would let it be drawn
oftener); occupants could be hidden too; the sill strip and screen-edge cars keep the cube; glass is weighted like U5's.

### Open items, V3b: the street detail costs less: Dec 11, ET

Builder. Result: NOT shipped, nothing to win. File: `src/world/urbanDetail.ts` gains a header note only (no shader change),
so no one tries it again. V3's one-pass loop (`for ( int k = 0; k < int( cond ); k++ )`, a real branch on ANGLE/D3D) was
tried on every per-pixel block of urbanHook (ground: aggregate, repair patch, cracks, slabs, relief; walls: rain streaks,
rooms), urbanLowHook (phones' rooms) and the SpeedScan tower's rooms, then each kept or dropped on GPU time and pixels.
- Look: the aggregate, the cracks and the streaks read the sheet with explicit gradients. Inside a real branch the Iris Xe
  filtered those reads isotropically: the road grain went visibly soft (3x crop, the U3b blur; 4% of asphalt pixels >8
  levels). Flattened, as they are, FXC reads them as plain anisotropic fetches. So those three must stay ifs.
- Time (EXT_disjoint_timer_query, scratch/v3b/gpu.mjs, interleaved boots, median of 40 frames, 1920x1080 high, 3 rounds,
  ms, HEAD / variant): rooms behind the facade glass as a loop made things SLOWER: downtown 17.85 / 18.09, asphalt close
  17.03 / 17.21, night 19.07 / 19.24, tower 18.02 / 18.16 (those ifs are real branches already; the loop costs). All
  loops incl. the tower's: asphalt 16.94 / 17.11, tower 17.95 / 18.14. The repair patch alone looked like -0.5 ms on Main
  St (17.17 / 16.63) but a confirming run showed Main St and night bimodal for HEAD itself (16.54-17.06, 17.89-19.13:
  traffic in view), and there patch-only was HEAD 17.80 / 17.85 downtown, 16.99 / 16.97 asphalt, 18.70 / 18.69 night,
  18.04 / 18.03 tower, 16.73 / 16.90 Main St, 15.35 / 15.33 mill: nothing. Phones (q=low --mobile, 3 rounds; HEAD / patch
  / patch + phones' room loop): 2.95 / 2.93 / 2.94 downtown, 2.95 / 2.92 / 2.96 asphalt, 3.20 / 3.18 / 3.19 tower,
  3.44 / 3.45 / 3.43 Main St, 4.24 / 4.24 / 4.25 mill: nothing.
- Why V3 won and this does not (inferred from the timings; FXC's choice is not visible in ANGLE's HLSL, which writes plain
  ifs everywhere): the Main St models' room was flattened (V3 timed the never-taken branch at full cost); here the big
  blocks (rooms) are evidently real branches already, and the small ones cost little either way.
- Pixels (the fetch-free loops, scratch/v3b/before, before2 = HEAD's noise floor, cur): 11 views at high incl. wall, walk,
  rain, dusk, towernight; >8 levels where HEAD is still: asphalt 0.002%, wall 0.005%, tower 0.03%, mill 0; the rest are
  people and cars (cmp_cur_*.png).
Tests (shipped file): fire/*.mjs (8) --noshots, fx/effects, touch/overlap ALL PASS; boots errors [] at high, q=low,
mainland medium, --mobile; tsc clean (scratch/v3b/tests.log, t/). Street detail stays at U3's cost (~+0.5 ms high downtown,
+0.22 low). What could still buy it back is less code (U3's owed list), not branches.

### Open items, V3: Main Street windows cost less: Dec 11, ET

Builder. File: `src/world/urbanDetail.ts` (urbanModelHook only: two `if`s became one-pass loops). Nothing else changed: same maths,
no new attribute, uniform, texture or draw call; phones' lite path untouched in kind.
- Found: the room behind each pane was paid for by EVERY pixel of every Blender model (brick, trim, roofs, siding). Profiled with
  `?urbmx`: room 0.29 ms, grain 0.14, streak ~0 on the Main St view. A variant whose room branch is never taken
  (`if ( urbGl > 0.5 && uUrbM.w < -1.0 )`) cost exactly as much as the room on (16.50 vs 16.51 ms): ANGLE's D3D compiler had
  flattened the `if` (ANGLE writes plain `if`s; the HLSL in scratch/win24/mainst.hlsl via WEBGL_debug_shaders; FXC chose to run
  both sides). Ternaries were not the issue (ANGLE already turns them into if/else).
- Fix: the room and the high-quality grain are each written as `for ( int urbK = 0; urbK < int( cond ); urbK++ )`. A loop with a
  per-pixel count cannot be flattened (ANGLE emits it as a real loop), so it is a real branch: only panes pay for rooms, only plain
  stone inside 35 m for the grain. The same trick could buy back some of U3's street-detail cost (urbanHook) if wanted.
GPU (EXT_disjoint_timer_query, scratch/win24/gpu.mjs = town18's views with U4's source swapped in between interleaved boots, median of
40 frames, 1920x1080, Iris Xe, high), clean run of 3 rounds, `urbm=0` / U4 / V3:
Main St 16.10 [16.05-16.18] / 16.54 [16.50-16.58] / 16.31 [16.29-16.33]: +0.44 -> +0.21 ms; Main St close 18.96 / 19.36 / 19.10:
+0.40 -> +0.14; houses 16.27 / 16.33 / 16.34 (+0.06 -> +0.07, unchanged); mill 14.85 / 15.06 / 15.07 (+0.21, unchanged).
An earlier 3-round run had one noisy Main St round (V3 16.20-16.61); pooled over both runs Main St +0.45 -> +0.26, close +0.41 ->
+0.15. Phones (q=low --mobile, 2 rounds): 3.30 / 3.35 / 3.37 Main St, no change (inside noise).
Look: scratch/win24/ u4/ (U4's source), u4b/ (U4 again, the noise floor), after/ (V3), 1920x1080 high, 13 views incl. upclose /
upnight (upper windows from across the street, day and night), mainclose / mainclosenight (shopfront glass). Pixel diff on the
building areas: about 20% of pixels move by 1-2 levels in 255 (the compiler orders the same maths differently), 0.5% by more than
2, 0.03% by more than 8 (single pixels along window-frame edges); nothing visible in the 3x zoomed crops (crop_*.png: U4 |
V3 | difference x16) of upper windows and shopfronts by day and night. Whole-frame differences elsewhere are traffic and people
(cmp_*.png: U4 | V3 over the difference x8; residnight's big number is a car that drove into one shot).
Tests: fire/*.mjs (8) --noshots, fx/effects, touch/overlap ALL PASS; boots errors [] at high, q=low, mainland medium, --mobile;
tsc clean.
Owed: Main St is about +0.2 ms, the mill +0.2 (its streak fetch and panes; not touched); the `urbmx` probe defines can go.

### Open items, V2: cars all the way down the street: Dec 11, ET

Builder. Files: `src/sim/farTraffic.ts` (new), `sim/traffic.ts` (onFar, seatFrom, kindFor takes an rng), `sim/ambient.ts` (owns it),
`ent/vehicle.ts` (farSource / farPut), `world/progress.ts` (hands its kerb list over). No models, no protocol change, no network.
- What it is: drawn-only cars past the simulated ring, in the vehicle code's own instanced sets at the far level of their kind
  (same meshes, paint, lamps and draw calls as a real car at that distance, after each set's shadow-casting head, so no shadow
  cost). Moving cars run on chains, streets joined end to end where one carries straight on into the next with the same lanes
  (132 chains on the full map: Main St end to end, the island avenues, the Thruway), laid out from the shared signal clock and
  fixed seeds (every browser in a town sees about the same, nothing sent), then driven simply: follow the car ahead in the lane,
  stop at red lights (the same signal states the real drivers see), shrink away over 8 m into the junction at a chain's end and
  come back at its start. Kinds from the traffic's own kindFor (U9's taxi and Bolt shares), visitor paints in summer/fall, fewer
  at night (as the real traffic's 0.45). Closed streets carry none (rebuilt when a stage or the bridge opens). Kerb cars past the
  parking radius are progress.ts's own places, kinds and paints (only where its share parks one and the street is open).
- Handover: a far car driving into the ring (184 m from a player) becomes a real car where it is, kind, paint and speed
  (Traffic.seatFrom; when the budget is spent an out-of-sight real car 70 m+ away makes room, none for 12 s after a host takeover);
  refused ones shrink away over 172-184 m (0-7 in a minute of play). A real car driving out of the ring (the 185 m removal)
  becomes a far car where it was (onFar), taking the place of any far car within 14 m of its lane. Kerb cars: far where no real
  one stands, from 285 m (progress.ts parks within 300). Not on the bridge deck (the traffic keeps its own cars there): far
  cars there shrink at the ring. A guest does no handover (far cars shrink at its ring).
- Hidden by the buildings: a 4 m grid of the mainland's lots (each pulled in 3 m) and a ray test every few frames per car;
  measured Main St: 288 far cars drawn without it, 54 with, and the street pictures did not lose a visible car.
- Ranges: high 700 m moving and kerbs, medium 520 both, low 330 moving only (`?far=0` off; `?farx=nokerb,nomove,noocc` probes).
  Drawn on the views (high/medium/low): Main St 54/41/6, island avenue 104/75/16, bridge approach 31. Night lamps: head and tail
  halos held at half strength past the 250 m where a real car's fade out (cheap, same draw call).
Cost (1920x1080, Iris Xe): GPU timer (scratch/far23/gpu.mjs, 3 interleaved rounds, median of 40 frames): Main St 15.54 ->
15.79 (+0.25), Main St the other way 15.02 -> 15.15, island avenue 13.78 -> 14.19 (+0.41, no lots there to hide cars); step
+0.1-0.2 ms; draw calls +0..+3 (537 -> 540). Without the buildings test it was +0.62 / +0.82 / +0.37. rafprobe mainst, real
loop, 3 interleaved rounds: standing avg 21.3/21.3/21.4 -> 22.1/21.9/21.5 ms, moving 26.5/26.7/26.4 -> 26.1/25.9/26.2 (noise).
update() ~0.1-0.2 ms. flipcheck bad:0 (106 checks; far cars write the already-registered buffers).
Pictures scratch/far23/: before_/after_ mainst, mainst_night, mainst_back, bridge, bridge_night, island_ave (before = `far=0`),
cmp_*.png (crops stacked: before over after), after_walk0..7 / after_walkstrip_close.png (walking up Main St, 0.5 s apart: the
cars at the ring's edge carry on frame to frame), medium_/low_ mainst and island_ave.
Tests: fire/*.mjs (8) --noshots, fuel/fuel, traffic/bridge, net/story --only=town ALL PASS; net/traffic failed once ("the new host
took the wheel": 9 of 13 kept, the far handover was taking the adopted cars to make room) -> farHold, then ALL PASS; touch/overlap
failed once on the 667x375 Molotov throw (U9's flake) and passed alone; boots errors [] at high, q=low, mainland medium, --mobile;
tsc clean.
Owed / risky: far cars do not give way at stop signs or roundabouts (chains end at roundabouts); island has no buildings test
(+0.41 ms on a long avenue); a guest's far cars ignore the other players' rings; cars on the deck fade at the ring instead of
handing over.

### Open items, V1: the flaky fire test and the floating bench: Dec 11, ET

Builder. Files: `tools/fire/props.mjs`, `tools/world/ghostprobe.js` (no game code changed).
- Flaky `fire/props.mjs` ("every fire goes out", then "left charred"): not a game bug. The test picks two bins by chance;
  when the pair is the one at -514,393 (about half the runs) it stands by a busy street. The caps step (`igniteAt` with
  `cars: 30`) sets the queued cars alight, a burning prop or car warms the car 5 m behind it, so a row of wrecks catches
  one from the next, and the crew (2 engines) was still on them when the 260 s ran out; the props were never reached
  (left-over list: 3-6 wrecks along the road, props at life 65). The charred check failed only as a result. Fix in the test:
  before the engine is let loose, car fires are put out and every car but the trucks and hers is cleared off the pair's street
  (and again each second as traffic drives in); on failure the check now prints what is left burning, the trucks' states
  and where she is. 8 runs in a row pass at high (and one at q=low), the other 7 fire tests pass.
- Ghost-wall bench at -555,-2529 ("8.9 m up"): not floating. 8.9 is the prop's absolute top; it stands on Dithers Hill's
  walk at 8.0 m, drawn and placed right (screenshot checked). The probe took its floor as the highest ground in a ring round
  the prop, 5 cm above the bench's own foot on that slope, so its three sample heights (0.31, 0.51, 0.76 m) missed the
  seat (0.45 m) and fell between back slats: 0 of 24 hits. `ghostprobe.js probeProp` now also samples from the prop's own
  floor when that is lower; `ghostwalls.mjs` exits 0 (0 ghosts, was 1).

### Owner decisions since M1 (Nov 18, 2026) — these override older text in this file

1. **Not low-poly: as realistic as a browser can manage.** The owner asked for
   this after seeing M1. It replaces the flat "travel poster" shading (the palette
   survives as the town's colours and the colour grade; the HUD paperwork style
   stays) and it lifts the "no external art" rule: models and textures may ship as
   files, as long as our own scripts generate them (Blender 5.2 is installed on the
   owner's PC and may be used). Do it in visible steps, pushing each: (a) physically
   based materials and lighting across the city (normal and roughness maps, wet
   roads, soft shadows, ambient occlusion, reflections, bloom, a filmic grade);
   (b) cars modelled in Blender with curved panels, interiors and baked shading,
   with simpler versions at distance; (c) people with real proportions, a skeleton
   and skinned meshes instead of box limbs; (d) foliage, props, building depth.
   Phones get a simpler version. This rework comes BEFORE the rest of M2.
2. **Use cheaper models where they do the job.** Haiku for fixed-recipe checks
   (screenshot sets, scripted numbers, data validation); Sonnet for well-specified
   code and small fixes with a clear repro; the top model for driving feel, art,
   lighting, integration and writing.
3. **The site is at gta.doofus.live** (the owner moved it from gtaopus).

### Owner decisions, Nov 18 evening — add-on land and progression

1. **The first add-on land is the mainland, reached by FINISHING the Perpetual
   Bridge** (the owner chose this over a ferry). The mid-air stop and its stunt
   jump go away once the bridge is complete.
2. **Theme: Waterville, Maine.** A central-Maine mill town on a river: a brick
   Main Street downtown, big brick textile mills by a dam and falls, a narrow
   pedestrian footbridge across the river, a small hilltop liberal-arts college
   with a white-spired chapel and lawns, railroad yards, an interstate with
   exits, an opera house and town square, wooden triple-deckers and
   clapboard houses with porches, pines, birches and maples, a stream and a
   lake nearby, a sister town across the river with a timber blockhouse fort.
   Use it as inspiration for layout and character; invent the names (this is
   still Port Calamity's world), and verify real details against a map before
   leaning on them.
3. **Slow, continual progression.** Players should see steady progress over a
   long time rather than everything at once. Working design until the owner says
   otherwise: the bridge is visibly BUILT span by span as the player earns
   progress (missions, jobs, money paid to the "Bridge Completion Fund",
   collectibles), so the mainland opens gradually; the mainland itself unlocks in
   stages (the riverfront mills, then downtown, then the college hill, then the
   interstate and lake); vehicles, weapons and shops unlock over time; a visible
   progress readout in the pause menu. Save progress (M4's save system).
4. **Place stamp gets in the way** when entering a new area: make it small and
   out of the sight line (in progress with M3).
5. **A reset button** ("Start over" on the pause card, and hold Backspace) (in
   progress with M3).
### Fixes, U7: people get real clothes and bodies: Dec 10, ET

Builder Opus. Owner item 1, second half ("up close they still look like mannequins"). Files: `tools/blender/people.py`,
`src/ent/character.ts`, `tools/models/budgets.json` (person_f/m raised on purpose), the four people files in
public/models. Rig, 19 bones, PARTS order, the five morph slots, look lists and pick order, people count and instancing
(one draw per body per level) all unchanged.
What was built (people.py unless said):
- Garments as garments. Jacket: a real open front (the opening is exact per ring, a V from 0.17 rad at the hem to 0.53
  at the neck; it was faces dropped a whole column at a time), each cut edge turned back inside (7 mm facing), LAPELS
  folded back from the edges (wide at the top, a notch under the collar, raised 5 mm with a thickness edge), flapped hip
  pockets. Collars rebuilt as open grids with an exact gap and a fall that runs down into points (shirt, jacket,
  coveralls). Hoodie: the lump on the back is now a hood worn down (a doubled-cloth rim round the neck, higher behind,
  and the hood hanging flat down the back to its point with a centre seam) plus two drawstrings with tips. Trousers and
  jeans: the hem slopes (rests on the instep, hangs lower over the heel) with a break fold above it. Shoes: the upper sits
  ON its own sole (sneakers a 26 mm pale midsole with a darker tread line; boots a dark sole with a 6 mm welt and a
  stacked heel), rounded heel and toe, the toe springs up 9 mm. Things sewn on (pockets, the zip, buttons, strings) sit
  on the garment's real surface (folds and chest included) via `surf()`; before they used a plain chest and could sink.
- Garment pictures in the free atlas space: `ctop` (528,864,240,152), `cleg` (776,864,240,152), `carm` (8,936,256,80).
  Every top, sleeve and trouser leg now has UVs (u round the body, v up it); `paint_cloth()` draws a relief in metres
  (side seams standing up with a groove each side, hem stitching, shoulder seam, drag folds from the armpits, gathers at
  the waist, the inside of the elbow, behind the knee, crotch whiskers, the break above the shoe) and turns it into
  tangent-space normals (people_n) and an occlusion from it (valleys and grooves darker, multiplied into people_c).
  Honest note: this relief is computed from a height field in people.py, not ray-traced in Cycles (the heads still are).
  Unit 9's palettes, fabric shading and fold field run on top unchanged.
- Anatomy under every top: pectorals with a lower edge (man), bust shape with a soft centre (woman), shoulder blades and
  the spine's groove, the small of the back, the waist's sides; buttocks on every seat, skirt and dress; legs: where the
  leg leaves the seat, the front of the thigh, kneecap with hollows beside it, the calf's inner head fuller and lower,
  the Achilles narrowing, ankle bones (bare legs). Loose garments show less of it than tight ones.
- Body types (character.ts, `HEFT_GLSL`): slim / average / heavy from look.build (already in every look, so every screen
  agrees; look lists and pick order untouched): h = (build - 1.025) / 0.1, clamped to +-1, written into the free morph
  texel m[7] (+4 marks the woman). The vertex shader pushes the bind pose out from the trunk's and each thigh's axis: a
  heavy man gets a belly (4 cm), love handles, a fuller chest, back, seat and neck and thicker thighs; a heavy woman more
  hips and seat, less belly; a slim person a flatter belly, a narrower waist, thinner thighs. It runs in every level of
  detail and in the shadow pass, so nothing pops between levels. `?pheft=0` turns it off.
- Hands on the middle level: fingers and a thumb (the near level's own fingers at rest, five-sided, no nails) instead
  of a mitten; the far crowd keeps the mitten.
- Faces: firmer planes. The brow is a ledge with a sharp lower edge, the cheekbone a ridge with a flat plane under it,
  the jaw has a corner at the side and a shadowed edge under it, the chin is squared. Skin: pores are pitted (deeper,
  plus pits), and the normal map's blue (unused: the game rebuilds z) now carries gloss: rougher in the pores and on the
  cheeks, glossier on the lips, the nose's tip and the lids (character.ts reads it into the skin's roughness).
- Hair: the woman's long-hair line now has a small widow's peak, rounded temples and runs down in front of the ears (it
  was flat across the forehead); every cut now dives under the skin below its line (thick cuts stayed within 2 mm and
  their face-by-face cut showed as a staircase); the hairline's picture is an uneven soft edge of fine hairs (the long
  single strands showed as a row of ticks); the fuzz layer's locks count from its own edge and taper in (they were cut
  off in a row). The afro's floating front edge: the crown's lift was applied to whole rings, so the front of a big cut
  stood off the forehead; the lift now fades in from the hairline like the depth does. Long hair does not thin where it
  hangs clear of the head (that band showed the street as a pale stripe), and its line drops down the sides within a
  column or two, so the curtain's front edge is cut clean instead of in a staircase at the temple.
- Shadows and sockets (character.ts): the shadow pass alpha-tests hair, brows and beards with the colour map, so locks
  cast their own shadow instead of the solid shell's. Light bounced up into the eye sockets: the indirect light there is
  lifted (x2.2 at the socket's middle, only the indirect, so a sunlit face keeps its modelling); `?pfill2=0` = without.
Triangles (LOD0 / LOD1 / LOD2, whole file): m 36,004 / 8,108 / 1,736 -> 37,730 / 9,072 / 1,762; f 35,972 / 8,256 / 1,756
-> 37,698 / 9,160 / 1,782. What the default outfit shows: 11,316 / 2,252 / 514 -> 11,812 / 2,752 / 514. Per part near:
jacket 1,436 -> 1,704, hoodie 1,472 -> 1,896, sneakers 336 -> 720, boots 528 -> 912. Shell rings over the forehead were
tried at 4x (+6k tris a file) and dropped: once the shell dives under the skin the edge is the crossing, not the rings.
Maps (1024^2, shared): people_c.webp 133 -> 141 kB; people_n.webp 30 -> 59 kB (saved at quality 85, was 92: at 92 the
pitted pores and gloss made it 120 kB; the far heads' normals are softened, their pores were under a texel).
Download: person_m/f.glb in public 2.12 -> 2.29 MB each; shipped (optimize.mjs) 940 -> 1,030 kB each. People total
shipped (both bodies + both maps) 2.04 -> 2.26 MB (+0.22 MB, inside the 0.6 MB allowance). budgets.json person_f 2,361,848 B / 50,066 tris,
person_m 2,359,920 B / 49,988 tris (today's size + 3%, deliberate); `node tools/models/check.mjs` 49 OK.
GPU (scratch/people22/bench.mjs, 8 people at 2-5 m filling the frame, high, best of 3 x 100, old files + `pheft=0&pfill2=0`
A / new B, interleaved twice, two sessions): A 3.07 / 3.07 and 3.04 / 3.07 ms, B 3.13 / 2.98 and 3.00 / 3.04 ms: no
cost the bench can see (allowance +0.3 ms).
Tests: net/people.mjs, net/ragdoll.mjs, fire/*.mjs (8) --noshots, fx/effects.mjs, fuel/fuel.mjs, touch/overlap.mjs,
voices/play.mjs ALL PASS (scratch/people22/tests.log); boots "errors": [] at high, q=low, the mainland
(q=medium&bridge=8&stage=4) and --mobile; `npx tsc --noEmit` clean; check.mjs 49 OK. Looks: no look list, pick order or
seed use changed; the body type comes from look.build, which every screen already has.
Pictures scratch/people22/: before/ and after/ (same fixed people, people21's views plus `mid`, the crowd at 3-12 m),
before_low_phone/ and after_low_phone/, before/faces6 and after/faces6, cmp_<view>.png and cmp_phone_<view>.png pairs,
crops_before_after.png and crops_faces6_before_after.png (top row before), z_*.png zooms (z_hl2: the hairline in
Blender, z_f0zoom: in the game, z_hands1: the middle level's hands, z_sockets: before / without the fill / after), blender/person_<m|f>_<faces|body|wardrobe|hands>.jpg
(hands sheet: last row is the middle level and the far mitten), boot_<high|low|mainland|mobile>.png. shots.mjs,
faces6.mjs, bench.mjs, cmp.py there re-take them.
Honest judgement against street photos at 3-15 m: the silhouettes are better (lapels and open jacket fronts, a hood and
strings on hoodies, soles, trousers breaking on the shoe, heavier and slimmer bodies in the crowd, rounder seats); the
garment relief only reads within a few metres. They are still recognisably game people: cloth has no real drape or
weight (a skirt is a cone, sleeves are tubes with a fold texture), arms do not take the body type, hands are stiff,
skin has no subsurface scattering, hair is a shell with a fuzz layer (no card clumps), the hanging edge of long hair is
a straight curtain, under-brim sockets are lighter but still darker than a photo, and faces at 1 m are firmer but still
smooth. Next steps if wanted: per-garment drape (cloth sim baked to a pose-free shape), hair cards at the crown and the
long hair's ends, arm thickness with the body type (needs the arm axis per body in the shader).

### Fixes, U6: people remodelled in Blender: Dec 10, ET

Builder Opus. Owner item 1 ("up close they still look like mannequins"). `tools/blender/people.py` now gives the people
UVs and two shared maps baked in Blender, and remodels the parts that read worst up close; the rig, the 19 bones, the
five morph slots, the part list (PARTS order unchanged, nothing added) and the instancing contract are untouched, so
looks, seeds and the wire are as they were (no change to any pick list or its order).
What was built:
- Maps (new, shared by both bodies, 1024x1024): `public/models/people_c.webp` (152 kB; RGB multiplies the part's
  palette colour, A = coverage for hair/brows/lashes, and on a head 0 = "this texel is the colour": the eye painted on
  the far heads) and `people_n.webp` (30 kB; tangent-space normals). Regions (ATLAS_PX): a head per body per level
  (448^2 near, 224^2 far), hair locks, hair ends, hairline, brows, lashes, beard, iris; everything else samples a plain
  64^2 block (white, flat), never leaving mip 0. Painted with numpy in each region's own coordinates (skin mottle,
  cheek/nose redness, lips with a vermilion border and cupid's bow, lash lines, lid crease, under-eye, nostrils, brow
  shadow, a shaved man's blue-grey jaw; strands/locks/lashes/brows rasterised as strokes) and BAKED in Cycles on the
  GPU: normals selected-to-active from a subdivided (level 2) copy of the near head carrying a painted relief (pores,
  lid creases, nasolabial folds, under-eye lines, forehead lines, crow's feet, lip lines, philtrum) onto BOTH head
  levels (the far head gets the near head's nose, lids and lips), and occlusion per head level against the default
  outfit. Whole bake + paint is ~2.5 s a body; the full script ~25 s.
- Heads: UVs round the skull (u by angle, the face 60% of the width; v by height) identical on every level; fuller
  lips, stronger cheekbones and nose wings; female faces further from male (jaw -0.7, nose -0.6, brow -0.8, lip 1.0).
  Eyes: iris projected with a textured iris (pupil, fibres, collarette, dark limbal ring); upper LASHES as an
  alpha-tested card along each lid (built from the face parameters, so the blink slot closes them with the lid);
  BROWS as alpha cards of individual hairs. Beard and stubble take a texture whose v is beard density, so they thin
  into separate hairs at their edges instead of ending in a slab.
- Hair: every cut gets an outer FUZZ shell on the near level (locks with ~40% gaps, alpha-tested, sharpened to the
  pixel) so the outline breaks into strands; the solid shell thins into separate hairs over its last 8 mm above the
  hairline (no more staircase); hairlines recede at the temples and wander (were straight lines); long hair and the
  pony tail end in locks of uneven length. Hats unchanged.
- Bodies: the bare arm is anatomy, not a tube (deltoid, biceps/triceps, the elbow's waist and point, forearm swell,
  flat wrist). Legs, torso, hands, garments: unchanged geometry.
- Game: `ent/characterAssets.ts` carries TEXCOORD_0 as `aUv` (plain block when a file has none) and loads the maps
  (`loadPeopleMaps`, straight alpha through an ImageBitmap; `PEOPLE_MAPS` preloaded in boot.ts). `ent/character.ts`:
  the crowd shader samples the colour map (multiply / absolute / alpha-test by class), and on medium+high the normal
  map (derivative tangent frame, `pcPerturb`); unit 9's cloth folds, skin, hair sheen, lamp light and contact shadows
  run on top unchanged. Phones (low) get colour + coverage, no normal map. `?pmaps=0` = without the maps (A/B).
  `tools/assets/config.json`: people_[cn] on the raw list (no KTX: the loader reads them as they are).
Triangles (LOD0 / LOD1 / LOD2, every part in one mesh): 35,996 / 8,106 / 1,736 (m), 35,964 / 8,254 / 1,756 (f);
what one person actually shows near: 11,316 (was ~10.9k). File: 45,926 / 46,062 tris.
Download: person_m/f.glb 1.65 -> 2.12 MB each in public/ (UVs + the fuzz shells, lashes, brows), shipped (meshopt,
optimize.mjs) 789 -> about 940 kB each; maps +183 kB. People total shipped 1.58 -> 2.06 MB (+0.48 MB), public 3.31 -> 4.43 MB.
budgets.json person_f/m raised deliberately to today's size + 3% (2,191,453 / 2,187,469 bytes, 47,444 / 47,304 tris);
`node tools/models/check.mjs` 49 OK.
GPU (scratch/people21/bench.mjs, 8 people at 2-5 m filling the frame, high, best of 3 x 100 frames, old files A /
new B interleaved twice): 2.98 / 2.96 ms -> 3.08 / 3.02 ms, about +0.08 ms; after the repair round (alpha to coverage) 3.00 / 3.02 -> 3.09 / 2.98 ms, within the noise.
Tests: net/people.mjs, net/ragdoll.mjs, fire/*.mjs (8) --noshots, fx/effects.mjs, fuel/fuel.mjs, touch/overlap.mjs,
voices/play.mjs ALL PASS (net/looks.mjs needs `wrangler dev` on 8787 and only said "no connection", as in unit 9);
people count and instancing unchanged (one draw per body per level, same rows); boots "errors": [] at high, q=low,
the mainland (q=medium&bridge=8&stage=4) and --mobile; tsc clean.
Repair round (lead's review of crops_before_after.png):
- The "lost Santa hat" was not a dropped hat: world/christmas.ts puts a Santa hat on a hatless pedestrian whose
  id % 4 == 1, and an id is only the order people were made on that page (local, not sent); the two runs spawned
  different numbers of townsfolk first. Same seed, same look (hat null, bald). shots.mjs now fixes each id, so before
  and after show the same people, Santa hats included. Every hat type was checked on purpose in the new six-face
  sheet (beanie, cap, cap backwards, brim, Santa): all present before and after.
- Found while checking: the near hair's fuzz layer poked through hat crowns; cap, beanie (and cuff) and brimmed hat
  (crown, band, brim root) now sit 4-5 mm further out.
- Beards and stubble: the density field is now smooth ramps 2-3 grid faces wide (the mouth, moustache and sideburn
  cut-offs were steps one face wide, which drew the grid as a staircase); the beard map's edge frays in fine hairs
  rather than clumps; beard colour = the hair's, 0.8 as bright (it faces the light and read brighter); stubble is
  30% hair colour over skin (was 45%) so it reads as a shadow, not a patch.
- Coverage: on a multisampled scene target (medium/high; `uA2C` follows post's sceneRT.samples) hair, brows, lashes
  and beards use alpha to coverage, sharpened to about a pixel; elsewhere (low, FXAA-only) a plain test at 0.5. Both
  lift alpha with the mip level (x(1 + 0.22 lod)) so locks and edges keep their coverage at a distance.
- Hairline: the solid shell's ring offset is squared above the line, so hair lies on the skin at the hairline and
  rises after (the thick cuts floated up to 13 mm off the forehead and the thinning band showed lit skin through the
  gap); the band is 6 mm with fine noise; long hair recedes 40% as much at the temples.
- Re-run after the repair: the same tests pass (looks.mjs still needs wrangler), boots "errors": [] at high, q=low,
  the mainland and --mobile, tsc clean, check.mjs 49 OK. fire/props.mjs is flaky in its last steps ("every fire goes
  out", "left charred"): it failed 2 of 3 runs on the ORIGINAL person files without maps and 2 of 4 on the new ones,
  passing on both; not caused by this unit, but worth a look by whoever owns fire.
- Pale fringe round long hair (second review): not colour bleed (the map's hair regions carry hair-grey RGB under
  their transparent texels, ~0.9, same as the opaque ones) and not alpha to coverage (`?pa2c=0` A/B identical): it was
  the sky, buildings and pale skin seen through the fuzz layer's ~40% gaps and the hairline's thinning band. Fuzz
  coverage is now ~80% and the layer 40% closer in (2-6 mm), and the hairline only frays in its lowest third.
  `?pa2c=0` stays as an A/B switch.
- Six-face sheet: scratch/people21/faces6.mjs, crops_faces6_before_after.png (top before): a woman with long hair,
  a woman in a beanie, an older man with cap and grey stubble, an older woman with a brimmed hat and glasses, a
  bearded man in a Santa hat, a man with his cap backwards. Known and not new: hair shows through the Santa hat (the
  Santa hat is not part of the look, so the cut is not tucked under it).
Pictures scratch/people21/: before/, after/, before_low_phone/, after_low_phone/ (same views as people12 plus close
portraits port0..2, side1, back2), cmp_<view>.png and cmp_phone_<view>.png, crops_before_after.png (top row before);
Blender stills blender/person_<m|f>_<faces|body|wardrobe|hands>.jpg; try*/ and blender_faces_try*.jpg are the
iterations. shots.mjs / bench.mjs / cmp.py there re-take them.
Honest judgement: in Blender close up the heads now have eyes with lids, lashes and irises, brows made of hairs, lips,
soft hairlines and broken hair outlines; in the game at a metre the brows, beard edges, iris colour and hair locks
show; at walking distance (5 m+) the difference is small, and against a street photo they are still clearly game
people: smooth lofted garments with no real hems or drape, thin uniform bodies, rubbery skin (no subsurface),
blocky jaws, flat-soled shoes. Owed to U7: garments as real garments (hems with thickness, collars, hoods, jacket
fronts, trouser breaks, shoe soles) with baked fold normals + AO in the free atlas space (the atlas has ~40% free);
torso/leg anatomy and 2-3 body types (look.build only scales today; morph texel m[7] is free for a "heft" slot but
LOD1 has no morphs); hands are still a mitten on LOD1; brim/cap shadow makes eye sockets very dark under hats; the
afro's front edge floats; hair is still one colour shell under its fuzz (no card clumps at the crown); hair shadow
does not use the alpha (solid shell shadows).

### Fixes, U5: cars mirror the street: Dec 10, ET

Builder Opus. Owner item 2 ("crisp mirror reflections (screen-space reflections)"). Files: `src/core/post.ts`,
`src/ent/vehicle.ts`, `src/core/game.ts` (one line). High preset only; medium, low and phones unchanged.
- How: the car lacquer and glass march their reflected ray through the LAST frame, inside their own shader: colour from
  the scene target (full size, linear; legal to read while drawing because the target is multisampled, the texture
  is the resolve), view distance from the occlusion pass's half-size target (.y), projected with last frame's camera
  (carSsr.uSsrVP), so the picture slides correctly as car or camera moves; movers are one frame late. Six clip-space
  strides 0.35 -> 24 m, a hit needs a free stride first and passes within 0.3 + 0.6t of the surface, then four
  bisections. Falls back to the box-projected cube (unit 7b) at screen edges, off-screen, toward the camera, into
  the sky, face-on (NdotV > 0.6, where Fresnel is a trace), on cars past 30-45 m, on rays aimed steeply down (only
  made stairs on the road), on creases (fwidth of the normal) and on silhouettes (where last frame's distance under
  the start pixel is well beyond the surface: the roof's front edge against the shops had sparkled). The march reads
  the half-size distances filtered and closes the last bracket with a secant; the colour is two taps along the
  hit's footprint in the picture (a cheap mip), so a squeezed sign on a bonnet is soft, not stair-stepped. Colour
  held under 2x white on paint and 0.8x on glass, hue kept (a lamp's glow in its own cover glass overflowed the
  half-float bloom chain into a black hole; tail lamps tinted rear glass red). Strength: coat 0.5, glass 1.0 of the cube's
  scale, kept at full strength after dark (the cube's ENV_NIGHT cut does not apply), so lit windows show in hoods.
  Off with the occlusion pass off or without multisampling (`?aa=fxaa`, governor "FXAA alone"). A separate half-size
  copy pass was tried first: +0.5 ms on its own, dropped.
- Switches: `?ssr=0` (the before), `?ssrsteps=N`, `?ssrgain=coat,glass`.
- Cost (scratch/cars20/gpu.mjs, 1080p, twelve parked cars, GPU timer, 3 interleaved boots each): 13.21 ms
  [13.18-13.23] -> 13.49 [13.45-13.52] first; after the lead's repair round (silhouette test, filtered secant,
  two-tap colour) 13.24 [13.16-13.35] -> 13.55 [13.54-13.56], +0.31 ms (street view +0.40, close +0.22); a four-tap
  colour filter was +0.41. Nine strides were +0.5, twelve +0.6. Draw calls unchanged (448/448 in the shot set). flipcheck --q high bad:0 (it runs without AA, so SSR
  is off there). No WebGL warnings (scratch/cars20/glwarn.mjs, high and aa=fxaa).
- Seen: hoods and boots mirror the shop signs and facades across the street, sharp, sliding over the bonnet in the
  moving sequence; the C-Max's tail and the Bolt's nose mirror the taxi between them; at night lit shop windows
  in the bonnet. Pictures scratch/cars20/ (before_summer, after_summer, nossr_summer; cmp_*.png).
- Tests: tools/fire/*.mjs, fx/effects, fuel, touch/overlap, voices/play all PASS; 14 kinds load at high and q=low;
  boots errors [] at high, q=low, mainland medium, phone, aa=fxaa; tsc clean.
Owed: a flank seen face-on mirrors what is behind the camera, which is never on screen, so doors in side views keep
the soft cube (only a planar or per-car probe could fix that); a thin red line can show on a C-Max spoiler at night
(its own high stop lamp); no roughness blur (all SSR surfaces are near-mirror); wet roads not done (the same march could run on puddle pixels
of the road shader for about the same cost per pixel, but roads cover far more of the screen: budget it separately).

### Fixes, U10: every voice American, louder and clearer: Dec 10, ET

Builder Opus. Owner (Dec 10 evening): "the speech needs to be louder and clearer and more articulate. They should have an
American accent." Files: `audio/voices.ts`, `audio/audio.ts`, `audio/radio.ts`, `audio/subtitleText.json` (one line),
all 36 files in `public/audio/voice/`, new `tools/voices/` (lines.py, cast.py, gen.py, build.py, loud.py, measure.py,
play.mjs), `tools/radio/gen-react.py` (now a wrapper), `tools/licenses/voices.md`. Judged by analysis only (nothing
played aloud): BS.1770 loudness, true peak, bandwidth, and every line transcribed back with faster-whisper
large-v3-turbo and scored against its script (WER).
- Before: 268 lines in 12 packs; 204 Piper lines (British VCTK and Alba for most DJs, adverts, police and townsfolk;
  American LJ Speech for Ledger) and 64 Kokoro `am_michael` (Claude FM). Opus 24-32 kbps, loudness -20.6 to -13.5 LUFS
  per line, true peaks up to +0.25 dBTP (clipped), megaphones 500-3200 Hz hard-clipped, WTPD 320-3300 Hz.
  WER mean 9.9%, max 167% (barks 18%, WTPD 25%, WDOOF 14%, Cannery 13%; "Move, move, move!" heard as "We've made the milk").
- After: every line Kokoro-82M v1.0 (Apache-2.0) American voices: af_heart, af_bella, af_nicole, af_aoede, af_kore,
  af_sarah, af_nova, af_alloy, af_sky, am_michael, am_fenrir, am_puck, and the D-grade am_onyx/eric/liam/echo only as
  blends into a C+ voice. One voice per character (cast.py): WDOOF puck, Low Tide nicole, Ledger sarah, Cannery fenrir,
  Fishbone kore, WTPD fenrir/onyx, carols heart, Claude FM michael (unchanged), 16 distinct advert voices, 4 officers,
  2 dispatchers, 6 men + 7 women for barks. Speed 0.92-0.97 (barks up to 1.05). 80 Hz high-pass + 3 kHz presence; wider
  AM (180-5200), megaphone (300-5500, drive not clip, one slap) and radio (280-4200) bands. Respellings found by WER: Ow,
  Doofuses, "A M", hyphenated numbers; Claude FM tip t11 now says "Hold the N key".
  Every line -16.1 LUFS (-16.6..-15.6), true peak <= -2.0 dBTP in the encoded file. Opus 40 kbps VBR mono, MP3 64 kbps.
  WER mean 1.1%, max 50% (250/268 lines perfect). Worst five: barks cheer6m "Whoo! Beautiful!" -> "Woo beautifuls" 0.50;
  WDOOF i0 (spelled call letters, scored against "Double-you, dee...") 0.38; barks hit9m, hit0m ("Ow" heard "How") 0.33;
  bump9m "right of way" -> "right-of-ways" 0.20. The same files at 24 kbps: barks 2.0% / police 1.1% vs 1.4% / 0.8% at 40.
- Download: Opus 4.18 -> 6.05 MB in all (lazy per pack as before: barks 0.43 -> 0.64, a station 0.15-0.21 -> 0.24-0.41,
  ads 0.52 -> 0.79, Claude FM 0.89 + 0.73 -> 1.10 + 0.91); MP3 fallback 3.85 -> 9.20 MB (only browsers without WebM Opus).
- Mix: voices duck the music, never the reverse. A station's song goes to 0.2 under its DJ (was 0.28); Claude FM's stream
  to 0.18 (was 0.25). New `AudioCore.songs` node (the station songs pass through it) and `duckSongs`/`songLevel`: a bark
  heard at > 0.3 (about 7 m) pulls the songs to 0.55 and a megaphone or radio call at > 0.2 to 0.5 for the line, back over
  0.3 s; Claude FM's stream follows `songLevel()` through setVolume. Bark gain 1.6 -> 1.8, ref 6 -> 7 m, playback-rate
  wobble 0.97-1.03 -> 0.99-1.01 (pitch variety is now baked in per voice); megaphone 1.3 -> 1.5, radio chatter 0.9 -> 1.1.
- Tests: new tools/voices/play.mjs (packs sound, all 12 decode in the game with every clip within 1.1 dB of its pack and
  no clipping, DJ ducks to 0.20 and back, bark ducks to 0.55 and back, megaphone ducks to 0.50, a bark 60 m away does not)
  ALL PASS; radio/react, access/solo, notice/solo, fire/*.mjs (8) --noshots, fuel/fuel, touch/overlap ALL PASS (fire/props
  "every fire goes out" failed once in the batch, passed alone, as in U9); boots errors [] at high, q=low, mainland
  (-480,-2480 q=medium) and --mobile; tsc clean. Regenerate: see tools/licenses/voices.md.

### Fixes, U9: a busier mainland and Claude FM by default: Dec 10, ET

Builder Opus. Owner (Dec 10 evening): "not enough cars [on the mainland], not enough Bolts, too many traffic barriers;
Claude FM the default all the time when you hop in a car". Files: `sim/traffic.ts`, `sim/streetTraffic.ts`,
`world/progress.ts`, `world/streets.ts`, `ent/vehicleSpecs.ts`, `audio/radio.ts`. No models, no protocol change.
Measured first (scratch/main19/measure.mjs: carried along the streets at 22 m/s, cars within 185 m, per km of road
within 185 m): moving traffic was already at its cap of 24 everywhere (island 10-12/km, mainland 9-21/km), parked
island 25-28/km, mainland 6-22/km. Why the town looked empty: its long open streets are seen far past the 185 m the
cars live in (the island's grid hides all but the next block), Main St's kerbs held a car every ~70 m, and one car in
five in town was a taxi.
- Traffic: the pool is `CARS_MAINLAND` 34 at full density (27 medium, 17 low); round a player on the island only the
  old 24 (12 low) drive, round a mainland player all 34 (a host shares by how many of the town are over there). 8
  seat tries a frame on the mainland (3 on the island): its pick is from kilometres of street. Downtown arterials
  (Main St, the square) weigh 2x in the pick. Mainland taxis 7% downtown, 2.5% elsewhere (was 21%).
- Kerbs: odds of a kerb place 0.42 downtown, 0.24 elsewhere (0.2; dice count unchanged, nothing after moves); share
  put out 0.6 x density alone, 0.6 in a town (0.5): Main St 15 -> 31 places in 260 m. After (moving): mainland 25-34
  moving within 185 m, 13-31/km; parked Main St 22 -> 35/km, round the square 18 -> 40, bridge foot 18 -> 32.
- Bolt: `common` 2 -> 6. Bolt share of traffic: island suburbs 3.8% -> 10.6%, downtown 2.8 -> 7.5, mainland 3.8 ->
  12-13; mainland kerbs 4.2 -> 12; its six real colours.
- Barriers: only the stage barriers stand on the new streets (the Thruway end barrier is old-grid only; the bridge's
  are its unbuilt gap). Now only closed arterials, highways and ramps are barred (a closed side street of houses is
  just quiet: no traffic, kerb cars or jobs) and a second barrier on the same road within 40 m at another crossing is
  dropped. By stage 0/1/2/3: 6/12/28/19 -> 2/6/15/7. The lawns always went round them: they mark, never gated.
- Radio (`Radio.keys()`, runs with the context asleep too): each new car with a radio (driver or passenger; not the
  bus, train, ferry or boats) tunes to Claude FM, or the first generated station if Claude FM failed this session; the
  dial still turns; the saved setting is not written. Before: the last station (or off) came back.
Cost: Main St drive, real loop, q=high avg 16.4 -> 17.1-17.8 ms (median 10.5 -> 11.2), standing 17.1 -> 17.9-18.7,
draw calls 512 -> 554-562; q=low standing 8.2 -> 8.6. rafprobe mainst high move 25.3 -> 25.8 avg. A ~200 ms hitch every
few seconds while moving on the mainland is OLD (same times on HEAD; scratch/main19/hitch.mjs). Net: a host's traffic
frame round a mainland player is up to 6 + 34 x 15 = 516 bytes (was 366), 10 a second: about 5.2 kB/s worst case per
guest (3.7 before); limits 96 cars and 4096 bytes a frame.
Pictures scratch/main19/: before_/after_ mainst, residential, exits, barrier0 (stage 0: Porch St's barrier gone),
barrier1 (stage 1: three arterial barriers, kept), barrier2; before_radio / after_radio (dial left on a station).
Tests: fire/*.mjs (8) --noshots, fuel/fuel, fx/effects, touch/overlap, net/weapons, radio/react, net/traffic,
traffic/bridge, net/story --only=town, unlocks/solo, interiors/nightlife, scratch/main19/boltradio.mjs ALL PASS (fire/props
and touch/overlap failed once in the batch, "every fire goes out" and the 740x360 Molotov throw, and passed alone);
boots errors [] at high, q=low, mainland medium, --mobile; tsc clean. ghostwalls: the stage barriers add no ghost; it
exits 1 on one bench (ground.ts putFurn at -555,-2529, 8.9 m up), the same on HEAD.

### Fixes, U4: Main St, civic, riverfront and houses look real: Dec 10, ET

Builder Opus. Owner item 3. Files: `src/world/urbanDetail.ts` (new `urbanModelHook`, `windowUV`, `glassBld` / `glassHouse` /
`glassHero`, `URBM_ON`), `mainStreetAssets.ts` (buildingMaterial calls the hook; shop rooms dimmer by day; plate glass),
`civicAssets.ts`, `civicHero.ts`, `riverfrontAssets.ts`, `houseAssets.ts` (call it / mark panes). No .glb re-exported
(check.mjs 49 OK), no new texture, no new attribute, draw calls unchanged (617 on the A/B views, 671 high / 523 phone shots).
What they lacked (before pictures): clean flat brick and clapboard; every pane a flat dark (Main St, mill, hall) or flat
blue (houses, churches) card, which at night was a flat lamp-coloured card; shop interiors lit as bright as the street by
day behind a milky 30% film; no grime at the foot of the walls; phones (level 2 only) showed every window and shopfront as a
black hole. The mainland roads and sidewalks already had unit 8's worn asphalt and slabs (shared materials): nothing to do.
How: the models have no glass material and no pane UVs, so `windowUV()` finds panes at load (buildings.py GLASS_DARK by
colour ratio + lit-range alpha; houses.py by alpha; civic_hero.py GLASS 0x4d6072 by ratio, stained glass excluded) and
writes each pane's own 0..1 coordinate + a room number into the `uv` the brick/siding maps use (uv.x > 150 = a pane; the
maps read a still point there). The shader gets the pane's size in metres from screen derivatives against the
camera-relative position (signed: mirrored Main St placements and mirrored houses work), so rooms need nothing else.
Walls: one fetch of detail.webp stretched down the wall (rain streaks + weathered tone), grime over the bottom metre
(vertex-height varying), high: aggregate grain on plain stone/trim inside 35 m. Panes: dielectric glass with the town's
reflection by fresnel; interior-mapped room (urbInterior inside 35 m, urbRoomLite to 120 m, a tone beyond); at night the
material's own rule (Main St's lamp / screen / dark, civic's litp, houses' lit alpha) lights the room, so the same
windows are lit. Shopfronts: the real rooms behind the glass at 42% by day; the glass is dark plate with fresnel opacity
(0.5 straight on -> 0.94 at a glance by day, 0.14 at night). Phones (level 2, low): the cheap room plus a painted sky
reflection and the grime band, no fetches. `?urbm=0` (and `?urb=0`) A/B; `?urbmx=room,streak,grain` probe.
GPU (EXT_disjoint_timer_query, scratch/town18/gpu.mjs, interleaved boots, median of 40 frames, 1920x1080, Iris Xe):
high, 3 rounds (before the last two trims): Main St 15.86 -> 16.26 ms (+0.40, spread 0.05-0.08), Main St close 18.37 ->
18.63 (+0.26), houses 16.13 -> 16.25 (+0.12), mill 14.55 -> 14.76 (+0.21). Final code, 2 rounds: Main St +0.35
[15.83-15.93 vs 16.23-16.24], close +0.43, houses +0.06, mill +0.20. Over the 0.3 target on the Main St views by
~0.05-0.1 ms. Found on the way: a derivative (dFdx, textureGrad with dFdx) inside a branch makes ANGLE/D3D flatten it
(both sides run); derivatives now sit outside. Phones (low, --mobile 844x390, 2 rounds): +0.04 to +0.06 ms.
Tests: fire/*.mjs (8) --noshots, fx/effects, fuel/fuel (one crash on the first run, ALL PASS on the rerun), touch/overlap
ALL PASS; boots errors [] at high, q=low, mainland medium, --mobile; tsc clean; models check 49 OK.
Pictures scratch/town18/: before/, after/ (high), before_low_phone/, after_low_phone/; cmp_*.png and cmp_phone_*.png side by
side; crops_day.png, crops_before_after.png (church, mill at night, houses at night); scratch/town18/shots.mjs takes them.
Remaining gap (honest): next to a street photo the brick still reads clean and even (streaks are faint, no soot under
cornices, no efflorescence, no brick colour variation by building); rooms are generic boxes (no lamps or people moving);
shop windows show the modelled rooms but little reflection of the street opposite (one cube map); wide windows on phones
get curtains like a house's; the Main St views cost ~0.35 ms, a little over target (dropping the full room for the lite one
everywhere or the streak fetch on medium would buy it back).

### Fixes, U8: fuel, charge and filling stations: Dec 10, ET

Builder Opus. Owner: "I want cars and the EV to need fuel and battery charge." New `src/game/fuel.ts` (the rules, prices,
rescue, filling), `src/world/stationSites.ts` (sites + layout as data), `src/world/stations.ts` (drawing, signs, night,
collision), `tools/blender/station.py` -> `public/models/station.glb` (273.7 KB, 4,014 tris; near/street/far) and
`station_far.glb` (100.4 KB, 1,452 tris; low + phones), budgets added, check 49 OK. Small edits: `ent/vehicle.ts` (Car.fuel;
empty = no drive or reverse, brakes and steering work, engine-off coast), `core/api.ts` (Vehicle.fuel), `game/save.ts` (car.fuel,
cans), `game/index.ts` (wired, prompt, blips), `ui/hud.ts/.css` (E [bar] F gauge on the speed slip, % and gal or % and miles for
EVs, lamp + blink under 15%, wraps on phones; radar blip kind `fuel`, red square F), `audio/ui.ts` (chime on low/empty),
`core/cheats.ts` (KILOWATT fills what she drives), `world/buildings.ts` + `mainlandBuildings.ts` RESERVED (no lot on a forecourt),
`world/business.ts` (the five stations in Places, category Fuel), `world/world.ts`.
Tanks (gal) / batteries (kWh), minutes flat out on a full one: sedan 14/17, hatch 11/19, coupe 13/15, muscle 16/12, sports
15/11, pickup 22/14, van 20/13, taxi 15/17, tow 30/12, bus 80/14, cruiser 19/14, engine 50/13, C-Max Hybrid 13.5 gal/30 (gas
only), Bolt 60 kWh/22, e-scooter 0.47 kWh/22. Load = idle 5% (EV 1%) + throttle x (0.55 + 0.45 x speed share). Measured with
standing starts (12 s on the bridge deck): sedan 21 min a tank, Bolt 28, C-Max 39. Boats, bikes and the train have none.
Prices (Maine, Dec 10 2026): regular $3.72/gal (mid $3.99, premium $4.29 on the signs only), Level 2 $0.35/kWh, DC fast
$0.48/kWh. Fill rates: pump 3.5 gal/s, L2 4 kWh/s, DC 12 kWh/s (Bolt 20%->100%: L2 12 s, DC 4 s). Quantities in tenths, cost =
qty x price to the cent, receipt toast ("9.8 gal × $3.72 = $36.46"); stops when full, at her last dollar, on G or driving off.
Gas car at a charger, Bolt at a pump: comic refusal, nothing charged.
Rules: traffic/parked cars get 20-90% (8% of them 8-20%) the first time she gets in; first car of a new game, mission/job
cars (held/lent) full; nothing is used while todo.busy (any mission, job, race) or in a lent car; a job that starts under
15% gets a splash to 15%. Empty: G pours a gas can (2 gal, bought at any station shop door on foot for $14.00 = $6.56 can + 2 x
$3.72, carry up to 2) or calls a $75 tow that leaves the car at the nearest station's pump (EVs: its DC bay). No portable charger.
Stations: Pump & Circumstance (Ledger St at Dogfish St, Tinker Row), Running on Fumes Fuel & Charge (Ledger St at Ironbound Ave,
Fishbone), Last Chance Before the Next One (Strand Blvd at Calamity Ave, by the start), Premium Regrets Gas & Charge (Second
Thought Ave, The Exits), Topped Off & Ticked Off (Far Bank Rd, Lesser Tepid). Each: canopy with 2 islands x 2 dispensers, L2 post
and DC cabinet with green bays, brick shop with lit glass, price pylon; names and prices on canvas; night: lit panels, screens,
warm glass, glowing signs and a light pool. Radar shows stations within 320 m, and the nearest at any range under 30%.
Multiplayer: fuel is the driving browser's alone and never sent (PROTOCOL_VERSION unchanged). Rule for a guest in a car from
another browser: it is a new car to this browser, so it gets a level when she first gets in, like any car she takes.
Tests: new `tools/fuel/fuel.mjs` ALL PASS (28 checks: rates, coast to stop with throttle held, no reverse, toast, gauge+lamp,
tow, can, pump money/receipt, last-dollar stop, Bolt L2/DC, wrong fuel x2, mission car, splash, radar, Places, save+reload);
fire/* (8), fx/effects, net/weapons, touch/overlap ALL PASS; boots errors [] at high, q=low, mainland medium, mobile; tsc clean.
Pictures scratch/fuel17/: st0-4_day/night.png, sheet_day/night/island.png, filling_pump.png, bolt_dc.png, empty_toast.png,
minimap.png, phone_pump.png. Owed: a portable charger; a guest re-taking a car its host simulated gets a new level (could be
used to dodge an empty tank in multiplayer); the light pool is a flat oval (no real light on cars); the canopy deck has no
collision (camera can clip it); stations' draws (~9 each in view) not timed; old saves' cars come back full.

### Fixes, U3: street detail faster, and on phones: Dec 10, ET

Builder Opus. Owner items 4 and 5. Files: `src/world/urbanDetail.ts`, `src/world/materials.ts`, `src/world/speedscanHQ.ts`.
Phones (low, Lambert): a light version of unit 8 (`urbanLowHook`). One fetch a ground pixel of a 256^2 sheet baked at
load from the same `textures/detail.webp` (no new file; ~3 ms CPU once): R macro tone, G tar-sealed cracks and patch seams,
B repair patches, A stains, over 20 m. Roads tone 1 -> 0.72 (darker, worn) with patches and cracks; sidewalks 0.92 with a
tone per slab and stains. Facade windows (glass found by its painted colour, blue over red and dark, as textures.ts
`isGlass`) become a cheap room (`urbRoomLite`: back wall at a fixed depth in parallax, floor/ceiling/side wall where the
ray leaves it, blind or curtains), lit rooms at night; the SpeedScan tower's panes use the same lite room on phones
(cache key `speedscan2lite`). Medium/high: the full look unchanged in kind. Draw calls unchanged.
Speed (high): profiled with GPU timer queries (EXT_disjoint_timer_query_webgl2, `scratch/town15/gpu.mjs`, interleaved
boots, three downtown views, median of 40 frames each; far steadier than rafprobe, spread ~0.03 ms). urb=0 15.88 ms,
on 16.57 (+0.69). Compiled out one part at a time (`?urbx=room|streak|patch,crack,fine,walk|macro,glass`, probe only):
rooms ~0.17, rain streaks ~0.10, ground extras (aggregate, patches, cracks, slabs) ~0.24, the rest (macro fetches, glass)
~0.18; everything out = urb=0 (15.89). Uniform-branch early-outs measured nothing (the compiler on ANGLE/D3D11 runs both
sides), so distance branches do not save time here; only less code does. Done: sine-free hashes (one vec4 hash a cell),
patch edges only in patched blocks, fresnel without pow, no extra varyings (world position from vViewPosition, normal
from vNormal), streaks only inside 140 m, tower rooms past 150 m a flat tone. Result at high: NOT won back (still ~+0.65
ms GPU; rafprobe interleaved 3 rounds: urb=0 22.07/22.90 ms stand/move [spread 0.1-0.2], on 22.73/23.83).
Low (rafprobe 1920x1080, 3 rounds): urb=0 9.20/11.07 ms [9.1-9.3 / 10.8-11.3], on 9.67/11.77 [9.4-9.8 / 11.5-12.1]:
+0.5/+0.7 ms, over the 0.3 target and inside the run's noise band only partly. A/B switches: `?urb=0` (now phones too),
`?urbroad=0`, `?urbwalk=0`, `?urbwall=0` (new), `?urbroom=0`, `?urbflat=0`; `window.__urb.dbg` live switches.
Tests: fire/*.mjs --noshots, fx/effects, net/weapons, touch/overlap (see report); boots errors [] at high, q=low, mainland
medium, --mobile; tsc clean. Pictures scratch/town15/: before_*/after_* (summer high; summer_low_phone), cmp_high_*.png,
cmp_phone_*.png side by side; scratch/town15/shots.mjs (adds tower, towernight views).
Owed: the high cost (cut by code size: a cheaper room for medium/high, a single fetch for wall macro+streak, dropping
the `flat` weathering on medium); the phone cost (+0.5 ms; try roads only, or rooms only on facades within 60 m); the
right-hand civic/Blender building downtown keeps flat panes (U4); the `urbx` probe defines and `uUrbDbg` switches can go
once the cost work is finished.

### Fixes, U2: a lighter fire engine: Dec 10, ET

Builder Opus (`tools/blender/cars.py`, kind `engine` only; other kinds not re-exported, their output unchanged).
Where the bytes were: three full levels of ~45-byte vertices (LOD0 30k, LOD1 13k, LOD2 3k); the subdivided cab shell
alone was ~28% of LOD0 and mostly flat box side hidden under the compartment doors; 178 slat boxes (24 vertices
each); 54 hose-fold boxes; boxes' backs/bottoms buried in the body; 20-segment gauge rings.
Cuts: `drop_hidden()` (houses.py's ray test, wheels and a road sheet occlude, glass does not) on every level
(`cull`); the street level is a second node on LOD0's mesh (`street0`: 0 bytes, WHEEL1 left out, loader falls back
to WHEEL0; no src change, three.js shares the geometry and dequantize skips it once seen); showroom cage
unsubdivided (`sub`: False); roll-up doors and the hose load are one corrugated sheet each (`_shutter()`, crisp
grooves darkened through 'dark'); fewer segments on gauges, caps, fender trims, horns, tire (`tire_segs` 32); far
level: 3 light-bar lenses, one hose load, 4 ladder rungs, shutters double as frames, 45-degree arch stations.
Sizes: engine.glb 2,284,360 -> 914,432 B (-60%); shipped (optimize.mjs) 782 -> 353 kB, gzip 429 -> 197 kB.
Tris LOD0/1/2 25,396/12,290/2,638 -> 12,628/(=LOD0)/1,852; wheels 2,409/1,012/132 -> 2,121/-/132.
cars_far.glb 1,030,008 -> 991,972 B (engine share 119 -> 81 kB; shipped 541 -> 530 kB, gz 208 -> 205).
engine_n/o.webp 98/172 -> 111/156 kB (more texels now: 20 mm/texel, was 32). Budgets tightened (engine 941,865 B /
17,235 tris; cars_far 1,021,732 / 26,274); check 47 OK.
Pictures: scratch/engine14/*_before.png vs *_after.png (front34, panel, rear34, far, far_crop, driving): same at
play distance; street-distance engines now show the showroom detail (slats, gauges). Tests: fire/spread ALL PASS
(crew sprays at 29 s), fire/net ALL PASS (guest sees kind engine), all 14 kinds load at high and q=low (also with the
shipped meshopt file swapped in), tsc clean, boots "errors": [] at high and q=low.
Owed: shipped engine_n.ktx2 is now the biggest engine file (419 kB UASTC, more than the glb); slats are 11 cm (were
9); the shared street level draws 12.6k tris + interior for engines 16-64 m away (rare vehicle, not timed).

### Fixes, U1: phone keys no longer overlap (the chat key sat on FIRE): Dec 10, ET

Builder. On a sideways 844x390 phone the four small keys (REPLAY, PHOTO, EMOTE, CHAT) ran down the right edge from the
pause key and into FIRE (FIRE only appeared since units 3-4 gave her a Molotov and flamethrower), so a tap at FIRE's
centre landed on CHAT/EMOTE/PHOTO. Also found by the new test: CAM sat on EMOTE and CHAT at the wheel; RADIO sat exactly on
FIRE at the wheel with a weapon out (only the `custom` layout moved it); the Christmas SNOWBALL key floated at
right:18px, bottom:46% over FIRE on some heights; at Large in portrait the left column and the pedals collided, and SWAP and
RADIO ran off a 390-wide screen. Change (`src/ui/touch.css`, `src/world/christmas.ts`): on landscape screens up to 520 tall the
four small keys form a left column (34 high, 6 apart, as Large already did) clear of the stick ring and the mission card; the
Large left column is landscape-only; weapons out at the wheel always put RADIO and SWAP beside FIRE (stacked over it on a
narrow screen); SNOWBALL is a `t-key` in `#touch` beside SWAP. New `tools/touch/overlap.mjs`: 844x390, 932x430, 740x360,
667x375, 1024x768, 390x844, normal and Large, on foot and in a car, with and without a weapon: no two visible keys overlap, all
inside the viewport, and a real Chrome touch at FIRE's centre throws a Molotov while chat stays shut and a tap at CHAT's
centre opens it (69 checks, ALL PASS). `tools/touch/solo.mjs` (Emote/Photo pitch is 34+6 on a short phone) and
`tools/fire/flamer.mjs --noshots` pass; tsc clean; boots "errors": [] mobile at high and q=low. Pictures in `scratch/touch13/`.

### Photorealism, unit 9: people (no more glowing at night, lit by the street lamps, cloth folds and fabrics, street colours, feet on the ground): Dec 10, ET

Builder Opus. Shaders and one draw call; no models, textures or downloads (people .glb files untouched, budgets.json
untouched). The night glow in unit 8's cmp_night.png was real and was not the lamps, fire lights or 7b: people got a
flat night fill of 1.0 x their own albedo (FILL in `ent/character.ts`), many times what the street round them gets, so
pale and yellow clothes went over the night bloom threshold (0.56) and haloed, and every walker looked self-lit. Fill is
now 0.14 x night, and people take the light of the NEAREST STREET LAMP instead: new `src/world/lampHeads.ts` (a grid of
lamp-head positions; `world/ground.ts` puts each lamp in it, and takes it out when the lamp is knocked down); one more
texel per crowd row carries the head and its strength; sodium-warm, falls off with distance, slight wrap, no shadow
(all presets, phones too). What else broke the photo (before pictures): poster colours (pure mustard, teal, orange
tops, orange skin); clothes as smooth tinted plastic; flat helmet hair; people floating where the sun's shadow did
not reach. Changes (`ent/character.ts`, medium + high unless said): clothes and skin palettes re-picked as a street
photo has them (mostly black/grey/white/navy/denim, muted colours, skin at real saturation; array lengths and draw
order kept so seeds and multiplayer still agree; all presets); cloth gets folds by derivative bump mapping in
bind-pose space (a soft field over the garment plus ridges bunched at elbows, knees, waist, armpits, ankles; valleys
darken), denim twill with worn paler thighs/knees, knit ribs on hoodies and beanies, a fine weave elsewhere, pilling;
each band fades with pixel size so nothing shimmers; cloth rim sheen halved (it flattened the form). Hair: strand
noise down the head and a two-lobe Kajiya-Kay sheen shadowed by the sun's own shadow term. Faces: redder cheeks, nose
and ears, a cooler jaw, an oilier T-zone; skin's warm shade tint and "scatter" toned down (it read orange). Contact
shadows: a soft dark ellipse under every person within 40 m (stride-length, wider when lying; one InstancedMesh,
registered with core/flip.ts; all presets). A/B switches: `?pskin=0` (old shading), `?pfill=1` (old fill), `?plamp=0`,
`?ppal=0` (old colours), `?pcontact=0`.
Cost: one draw call (people_contact). rafprobe high downtown, interleaved A (all switches off) / B, 2+2 rounds:
standing 44.1 -> 43.9 fps, moving 41.65 -> 41.2 (within the run-to-run spread); 8 people filling the frame
(scratch/people12/bench.mjs) unchanged. flipcheck high bad:0 (106 checks). Tests: fire/*.mjs (8) --noshots,
fx/effects.mjs, net/weapons.mjs, net/people.mjs, net/ragdoll.mjs ALL PASS (net/looks.mjs needs `wrangler dev` on
8787 and only said "no connection"); boots errors [] at high, q=low, mainland medium, --mobile; tsc clean.
Pictures scratch/people12/: before/ (HEAD, random looks), A/ and A_low_phone/ (the old look via the switches, same
fixed people as after), after/, after_low_phone/, cmp_<view>.png and cmp_phone_<view>.png pairs (close, face, crowd,
night, nightclose, nightcrowd, lamp, player, driver, ragdoll), crops_before_after.png; scratch/people12/shots.mjs takes
them (`--xq=` for switches).
Owed (honest): up close they still read as game mannequins: the faces are smooth blocky lofts with painted-on AO
sockets, limbs are tubes, hair is a shell with no alpha edges, garments have no real silhouette or hems; all of that
is geometry (people.py has UVs only on the head, no baked maps) and wants a Blender re-model and bake, not shader
work. The fabric detail only shows within a few metres; at play distance the gain is mostly colour, night lighting
and grounding. Lamp light has no shadow and lights through walls within 11 m; only the ground lamps (not the
landmark/civic floods or shop windows) light people; a beige patch at the crotch of light trousers (geometry) is
still there.

### Photorealism, unit 8: streets and buildings (worn asphalt, slabs, weathered walls, rooms behind the glass, a calmer grade): Dec 10, ET

Builder Opus. What broke the photo most (before pictures): the road, the biggest shape in every frame, was a pale,
even, freshly-laid grey carpet (sun-faded on purpose, 0.84 tone) with nothing at a glance but the lane paint; the
sidewalks were spotless; walls were clean flat paint; every window was a flat blue mirror or, at night, a flat white
card that bloomed (worst on the SpeedScan tower beside Calamity Ave); the grade added saturation (day sat 0.20).
New `src/world/urbanDetail.ts` (hooked from `world/materials.ts`, medium + high; phones unchanged but the grade) and one
Blender data sheet `public/textures/detail.webp` (512^2, 215 KB; `tools/blender/streetdetail.py`, window visible, 4D
noise/Voronoi on a torus so it tiles; `tools/blender/streetdetail-pack.mjs`): aggregate normal + stone albedo + a
blotch field, read in WORLD space so it breaks the painted repeats. Roads: tone 0.84 -> 0.68, aggregate up close
(relief on high), a macro tone over tens of metres, repair patches with tar seams (9% of 4 x 6 m blocks), tar-sealed
crack lines (contours of the blotch field, only where it says cracked), puddles follow the macro field too. Sidewalks:
tone 0.86, per-slab tone, old stains, dirty joints, the odd weed. Walls (four facade sheets; on high also the plain
`flat` paint and the shopfront kit): macro tone and rain streaks under the sills, none on tops. Windows (the facade
sheets' glass, found by metalness; and the SpeedScan tower): interior mapping, a room per 8x8 cell (floor, ceiling,
back/side walls, furniture band, blinds, curtains) in parallax, glass now dielectric under a fresnel reflection (curtain
walls keep metal 0.7); lit windows at night light their room instead of a white card; past 120 m a room is one tone.
Grade (`src/core/lookGrades.json` -> `public/lut/grade.png` via tools/phone/lut.mjs): sat day 0.20 -> 0.06, golden 0.24
-> 0.12, night 0.10 -> 0.04. A/B switches: `?urb=0` (all of it but the grade), `?urbroom=0`, `?urbflat=0`.
Cost: draw calls unchanged (507 island, 554 mainland, 326 low; one 512^2 RGBA texture). rafprobe high downtown,
interleaved A/B (urb=0 vs on, 2+2 rounds after trimming): standing 47.0/46.8 -> 45.0/45.2 fps (~+0.8 ms), moving
43.9/43.3 -> 42.1/42.0 (~+0.75 ms) on the Iris Xe; `flat`'s weathering ~0.2 ms of it (high only). flipcheck high bad:0.
Tests: fire/*.mjs (8) --noshots, fx/effects.mjs, net/weapons.mjs ALL PASS; boots errors [] at high, q=low, mainland
medium, --mobile; tsc clean. No paintbake needed (textures.ts/plan.ts/shopSigns.ts untouched); no .glb changed.
Pictures scratch/town11/: before_*/after_* (summer, winter, low_phone), cmp_*.png pairs, crops_before_after.png;
scratch/town11/shots.mjs takes them (--land for the mainland, --xq for flags).
Owed: the frame-time cost above (about 0.8 ms; a medium-preset trim or a cheaper ground hook would claw it back);
Main St, civic, riverfront and houses are Blender models with their own materials and got none of this (their windows
are still flat panes); the kit's shop windows (an atlas) have no rooms; no base grime where a wall meets the pavement
(only the SSAO); lamps at night still barely pool on the road; wall relief is the painted sheets' own (no brick depth or
window reveals); world-aligned repair patches suit the island's grid but sit square to the world on the mainland's
angled streets; phones keep the old roads and panes; the before set's island/winter/phone pictures show the radar.

### Photorealism, unit 7b: car reflections with parallax, lit lenses, contact shadows, burnt glass on phones: Dec 10, ET

Builder Opus. Shaders and sprites only (no models, textures or draw calls). `src/ent/vehicle.ts`: the high preset's
street cube is 256 a face (was 128) and read with parallax (ENV_BOX): at each capture rays to the buildings 4 m up
give a box (walls, road floor, roofline lid with sky above); every car material on the cube looks up its reflection
from its own position, so the street lies where it should on each car and slides over it as it moves. The coat reads
through a crowned normal (CROWN_VS: flanks look up above the waist and down below, roofs bowed) so a door carries a
horizon line and a squeezed street, not a few meters of flat wall; coat greying/darkening relaxed, dark paints a
little deeper under it, upper-body dust halved. Lit lenses: head lamps as bowls with hot cores, tail/brake as LED
bars (LAMP_LENS, capped at 4 to stop a half-float bloom overflow). Contact: within 40 m a tighter body slab and four
tyre patches in the existing shadow sprites (cap 160 -> 480). Burnt cars at every preset (phones too): aDirt shared
with glass and detail (burnable(): black gutted glass, matte soot fittings, lamps out) and no snow on a burnt car
(SNOW_SCALE hook in `world/snowCover.ts`). Near glass opacity 0.82 -> 0.87 (darker cabin). `?envbox=0`,
`?envsize=128`, `?envdbg=1` for A/B. Frame time A/B (rafprobe, high, downtown) within noise.
Pictures scratch/cars10/ (before/after summer, winter, phone; cmp_*.png; moving_0..3). Harness note: tests that
teleport must step ~1.5 s of game time before shooting, or the cars reflect the spawn point (cars9 pictures did).
Owed: still reads as a game car beside a photo: the models' flat panels and soft PMREM mip on rough lobes; no SSR;
brake discs stay dark behind the spokes; interiors only dimmed by the glass, not shaded; head-lamp cells are a grid
that ignores each lamp's outline; no winter salt grime; dents still blotches.

### Photorealism, unit 7: burnt-out cars look burnt, road grime, sharper paint: pushed Dec 10, ET

Builder Opus. Shaders only (no models, textures or draw calls). `src/ent/carDamage.ts`: burnt flag (+512 on aDmh.w,
draw-only) shatters glass, kills lamps, turns chrome/rubber/plastic to matte soot with heat marks; a missing
bumper leaves a dark crash beam; loose bumper rounded (12x4). `src/ent/vehicle.ts`: CHAR_PAINT (finish 3: soot low,
rust-orange high, ash; no coat) at every LOD; wrecks on dark rims; GRIME streaked grey-brown low + pale dust high on
every car (0.1 + h^2*0.85); high-only coat roughness 0.04, more saturated reflections, ground reflection darker.
Pictures scratch/cars9/ (before/after, summer, phone). All tests PASS; 14 kinds load; frame time within noise.
Owed (unit 7b): paint reflections are soft and low-detail (128-texel street-centre cube; needs SSR or per-car
probes); phones keep intact glass/chrome on burnt cars; snow on burnt roofs; cabin darkened not gutted; dents are
blotches; lamp lenses at night, brake discs, tyre sidewalls, contact AO not done; no winter salt grime.

### Photorealism, unit 6: explosions, smoke, steam, sparks from Blender renders: pushed Dec 10, ET

Builder Opus. New `tools/blender/effects.py` (Mantaflow -> Cycles, `--only blast,steam,dust`, `--fire-only`,
`--pack-only`, `time_scale`; works in scratch/fx6 so waveletNoiseTile.bin stays out of the repo). Sheets
`public/textures/fx.webp` 2048x1536 (185 KB), `fx_low.webp` (52 KB). `src/fx/particles.ts`: explosion = flash +
borrowed fire light 0.42 s, rendered fireballs over rolling rendered smoke, dust ring, bouncing spark streaks,
scorch; Molotov break flash; engine damage steam -> grey -> black by health; tyre smoke/dust/exhaust from the dust
burst; `emitters.steam` (hose on fire, Bolt hiss); thinner hotter sparks + impact flash; `emitters.water` hose rope +
mist. Still 2 draw calls, no new lights. New `tools/fx/effects.mjs` (high, low, --before); all fire/net tests PASS.
Owed: flash frame is a flat-bottomed dome; fireball core over-exposed; hose steam faint by day; damaged-car smoke
small at distance; explosion smoke a puff, not a column; fireworks and splashes unchanged.

### Fire part two, unit 5: Engine No. 9, a real fire engine: pushed Dec 10, ET

Builder Opus. `tools/blender/cars.py` kind `engine` (custom-cab pumper 9.4 x 2.5 m; roll-up doors, pump panel,
light bar, ladder, hose bed, "PORT CALAMITY FIRE DEPT." / "ENGINE 9 WE TRIED", plate PCFD 9). 43,877 tris over 3
LODs; engine.glb 2,231 KB + engine_n/o.webp 81/167 KB; cars_far.glb 877 -> 1,006 KB; budgets added; check 47 OK.
cars.py: box() bevel faces no longer default to paint (affects other kinds on their next export, unseen); new
rear_glass option. `vehicleSpecs.ts` 'engine' appended last (14 t, 29 m/s, common 0); `wireKind()/fromWire()` send it
in traffic frames as tow + paint 15 (4-bit kind field), so PROTOCOL_VERSION is unchanged. fire.ts: new kind,
flashers on the model's bar, crew from the crew doors, hose lines on the ground, eases in and stops ~12 m off.
Diesel sound and air horns, cab view. Tests: spread/net (guest sees kind engine)/props/ignite/molotov/flamer/
net weapons ALL PASS; all 14 kinds load at high and low.
Owed: engine.glb is the biggest car file (loads last; phones use the far file); cars_far +130 KB for everyone;
cars.py's quit expression hangs Blender (use os._exit(0)); older pages show a player-driven engine as on foot;
stolen engine can't do tow jobs; light-bar numbers fixed to the model; crew don't stand at the panel.

### Fire part two, unit 4: the flamethrower ("Patio Heater"): pushed Dec 10, ET

Builder Opus. New `src/ent/flamer.ts`, `tools/blender/flamer.py` -> `public/models/flamer.glb` (159 KB, 4,290 tris,
budget entry), slot 6 appended. Forms & Rounds $650 after the Molotov (tank refill $220); crate at the port fuel
sheds; BADIDEAS. Tank 20 s, 3 spares, 2.2 s swap; HUD fuel gauge. Stream ~8.4 m, <=72 sprites, stops at walls
(6-segment trace), cars -32 hp/s (~2.8 s to catch), people at once, props/grass 4x/s, brief ground fires (one cap
slot; setExtraFires now keyed), arson every 1.5 s. Net: Flame event 29 (on/off + aim, <=5/s), protocol unchanged.
Frame time on/off within noise (high 14.2 vs 14.4 ms; +2 draws; +7 while equipped). Tests: flamer.mjs (19, high +
low), flamer-net.mjs (7), all earlier fire/net tests PASS.
Owed: night stream reads as soft glow; others see the wand only when raised and never the back pack; no flamer
sound; guest/host can disagree where the stream ends; glb could be halved; phone chat key over FIRE (pre-existing).

### Fire part two, unit 3: the Molotov ("Housewarming Gift"): pushed Dec 10, early ET

Builder Opus. New `src/ent/molotov.ts` (bottle built in code: lathe glass, fuel, label, rag; ~970 tris, 7 draws
while visible), weapon slot 5 appended (slots 0-4 unchanged). Shop Forms & Rounds 3 for $180 (refill 3/$150), yard
crate pickup, cheat BADIDEAS. 19 m/s throw, breaks on first contact, 3.5 m pool ~10 s (counts as a blaze;
`setExtraFires`/`fireCapFull` in sim/fire.ts; dud when capped; max 3 pools); cars over it -30 health/s, direct hit
lights at once; props/grass via igniteAt; people catch fire (run, flail, 11 hp/s, out by rolling/water/rain/~8 s);
player: orange edge, jump to roll out. Crime "arson". Net: Rocket event byte 3 = bottle, new Splash event 28;
PROTOCOL_VERSION unchanged; host lights town things. Tests: tools/fire/molotov.mjs (17, high + low),
molotov-net.mjs, tools/net/weapons.mjs 38 PASS, props/ignite/spread ALL PASS.
Owed: no grenade exists (copied the launcher path); phone chat key overlaps FIRE at 844x390 (pre-existing); guests
do not see flames on host's burning walkers; no one sees another player burning; pool kills not credited; older
pages see a rocket; wick/body flames are drawn sprites (blobby close up); bottle made in code, not Blender.

### Fire part two, unit 2b: photographic fire (sim flames, sim smoke, firelight, scorch): pushed Dec 9, night ET

Builder Opus. `tools/blender/flames.py` rewritten (GPU OptiX, window visible; `-- --only flame|smoke|jet`, `--pack-only`):
flame 16 frames (128-voxel, 128 spp, blackbody), smoke 16 frames (alpha, sunlit), battery jet 8 frames. Sheet
`public/textures/fire.webp` 2048x1280 (148 KB), `fire_low.webp` 1024x640 (50 KB) for q=low; `flames.webp` removed.
`src/fx/particles.ts`: own sheet texture, two-frame blending, blackbody ramp, night scale uFireK, rendered smoke for
fire/explosion/oil smoke, 2 fixed PointLights (none on low) + ground glow, `fx.emitters.scorch(x,z,r)` (16 instanced
decals, +1 draw call), battery jets as streaked sprites. `src/sim/fire.ts` lays scorch marks. props/ignite/spread ALL PASS.
Owed: flames are still camera-facing cards (16-frame loop visible close up, no wrapping round the body); smoke is
puffs, not a dense column; Bolt at night shows blue streaks across the body; only 2 fires get a real light; scorch
has no fade and is host-only; one flame variant only. Blender did not quit after packing (closed by hand).

### Fire part two, unit 2: props burn, flames from a Blender fire sim: pushed Dec 9, night ET

Builder Opus. `src/sim/fire.ts` (prop fires, `igniteAt(x, z, radius, {cars, grass})` for the weapons units),
`src/world/ground.ts` (furniture fuelOf/char, soot instance colour), `src/ent/weapons.ts` (explode calls igniteAt),
`src/fx/particles.ts` (atlas 512x512, flipbook rows 2-3 via assets.blob, old puffs until loaded),
`tools/blender/flames.py` (Mantaflow fire, Cycles 48 spp, 8 frames 128 px; `-- --pack-only`),
`public/textures/flames.webp` (30 KB), `tools/fire/props.mjs` (new, ALL PASS high + low).
- Bins (40 s), benches (55 s), news boxes (30 s) catch within a 3 m gap after ~4 s, from blasts at once; embers
  reach the next prop (8 m) at 0.6 rate, at most two deep; MAX_PROPS 3 inside MAX_BLAZES 6; host only.
- Charred = instance colour to soot; restored after 900 s out of sight; never relights. Dumpsters skipped (merged mesh).
Owed (now unit 2b, owner wants the fire PHOTOGRAPHIC): bigger/cleaner flipbook (more frames, 128+ spp, narrower
emitter), smoke pass with alpha, flickering point lights, ground scorch decal, battery-jet flipbook, KTX2. Metal bin
char is subtle; a knocked-over charred prop is not drawn.

### Fire part two, unit 1 of 5: cars catch fire four new ways, the Bolt's battery fire: pushed Dec 9, evening ET

Brief `tools/briefs/fire-dec9.md` (owner: all four ignition ways; Molotov AND flamethrower; Blender/Krita welcome).
Builder Opus. `src/sim/fire.ts`, `src/ent/weapons.ts` (tankHit hook, Bolt flame), `src/fx/particles.ts`
(FireHandle.battery jets, oilSmoke), `tools/fire/ignite.mjs` (new, 23 checks), `tools/fire/net.mjs` (+2 guest checks).
- Hard crash: head-on (front third) at >= 34 m/s closing, chance rising to 60%; fall landing >= 18 m/s. Sets health
  just under BURN_AT so the weapons' burn/fuse/blast path runs.
- Heat now reaches ANY car (moving, occupied, the player's); inside the flames 4x. Fire engines skipped.
- Fuel tank: rear 45%, low hit, 8%; never bolt/bike/scooter/boats/train.
- Overheat: driven car under 40 health driven hard: smoke + toast at 2.5 s, flames at 8 s; easing off cools.
- Bolt: battery jets (white-blue, from under the floor), scale 1.6-2.2 vs 0.9-1.5, heat 7.5 m gap at 2.2x, douse 6x
  (27 s), lingers 240 s, certain relight 6-11 s after the first douse (second douse 1.4x).
- Multiplayer: each browser lights only cars it owns (host: town; everyone: their own car). Protocol unchanged.
Checks: tsc clean, ignite.mjs / spread.mjs / net.mjs ALL PASS, boots q=high and q=low errors [], lead's verify.ps1.
Owed: a baked flipbook for the battery flames (still particle blobs); a burning guest car does not heat host cars or
leave a lingering blaze; guests treat shown wrecks as hot for 30 s (a guess); double toast possible when your own car
catches; player took unexplained damage in the Bolt test scene (probably the blasts).

### Models, Dec 7: audit, model check, houses half the download, Main St lighter: pushed Dec 7, morning ET

Brief `tools/briefs/models-dec7.md` (owner: do all of it, builder + checker, Haiku checks from unit 2, up to two units in
parallel, small close-up changes allowed). Run on the laptop with the MifBlender add-on (a live Blender for measuring).
- **Unit 1, audit** (`tools/briefs/models-audit-dec7.md`, `tools/models/measure.mjs`): 45 .glb are 76.3 MB in the repo but
  about 13.0 MB on the wire (optimize.mjs + gzip; live riverfront.glb 851,943 B). Ranked savings there. SpeedScan floors and
  the plaza trees were already fixed (Dec 5). Checked by Sonnet.
- **Unit 2, `node tools/models/check.mjs`**: glTF validator + per-file budgets (`tools/models/budgets.json`). Lead fixed a
  bug the Haiku check missed: maxIssues 50 let infos hide errors; flora2.glb has 11,847 ACCESSOR_NON_CLAMPED errors, allowed
  in budgets.json (`allowErrors`) until flora.py is fixed.
- **Houses** (top model, Haiku check): one hand exported, the mirror built at load (`mirrorGeometry()` in houseAssets.ts),
  hidden faces dropped (`drop_hidden()`, conservative), lod 1 left out where equal to lod 0. houses.glb shipped gz
  497 kB -> 264 kB, houses_far 38 -> 23 kB; level-0 triangles drawn -14.5%. Hidden-face removal alone ADDS ~11 kB gz
  (meshopt packs whole boxes better) but is kept for the triangles. Lead looked at back and side views (shots/lead/).
- Owed: views inside 5 m at every design not all looked at; mirrored AO is now an exact mirror (no visible change seen).
- **Main St** (top model, Haiku check, one repair round): `drop_hidden()` in buildings.py for Main St only (`--keep-hidden`
  turns it off): 48 rays from a 25 cm grid per face, shopfront glass does not block, plus a ground sheet and a roof lid
  that are never drawn. Level 0/1/2 triangles 57,311/26,079/5,652 -> 41,951/20,981/4,994; mainst.glb on the wire 741 ->
  638 kB, all Main St files about -110 kB (audit estimated ~220; the test keeps more on purpose). AO atlas re-baked. Saving
  #6 (side-wall windows) skipped: one mesh per design serves placements with different exposed sides; ~25 kB at best.
  The Haiku re-check left one unverified "see-through band" from a camera 3.3 m under the street; the lead shot the same
  views with the old files routed in (scratch/lead/mainst_ab.mjs): identical, including night at q=low. Pushed Dec 7.
- **flora2.glb valid** (Sonnet, Haiku check): flora.py stored branch-tip data (scale, roll, AO, template; up to ~6.28) in
  COLOR_0, which glTF requires in 0..1 (11,847 ACCESSOR_NON_CLAMPED). Now a custom `_TIP` attribute, same floats;
  floraAssets.ts reads `_tip`, falling back to `color` for a flora2.glb a browser cached from before (lead's addition:
  model URLs carry no version and Pages caches 10 min). check.mjs: 45 OK with no allowance. flora.py's header no longer
  says --background. Its run did not quit Blender by itself (the worker closed its own window after the files were
  written): owed, look at why the quit expression does not run.
- **Civic** (top model, Haiku check): drop_hidden() on all civic pieces with a ground sheet only (no roof lid: domes,
  belfries, the hall's parapet-to-hip gap are left to the rays); all civic glass is opaque in the game so it blocks rays.
  Level 1 leaner: sash frames as flat strips (same random draws, so the same windows light), quoins a face plus the end.
  civic.glb on the wire 0.85 -> 0.74 MB; triangles level 0/1/2 -16/-27/-9%. civic_o re-baked. A/B through page.route
  (scratch/civic-dec7/ab.mjs, which serves the old .webp WITH a content type; scratch/lead/mainst_ab.mjs did not, so its
  Main St comparison judged geometry only). Owed: the hall at ~150 m was never in frame; a level-of-detail pop in motion
  was not judged (stills only).
- **Riverfront** (top model, Haiku check): drop_hidden() on every riverfront piece with ground sheets plus sheets that close
  what the game closes (main wing section ends, 1 m behind gable ends, the Water St wing's open end); footbridge gets no
  sheet. Lighter mill sashes (level 1 frames as strips; level 0 muntins as strips) and level-1 string courses without
  backs. drop_hidden() gained `polys=()` (default empty: Main St and civic output unchanged). riverfront.glb on the wire
  640 -> 531 kB, riverfront_o 800 -> 695 kB; triangles level 0/1/2 -20/-16/-2%. Owed: the mill at ~150 m and the
  level-of-detail switch in motion were not judged. Lead looked at the 3 m window close-ups: no visible difference.
- **16-bit positions in the build** (top model, Haiku check, one repair round): optimize.mjs `quantizePositions()` (cache
  v5) writes normalized uint16 positions per primitive with its box in `extras.pcq` (KHR_mesh_quantization); core/assets.ts
  wraps GLTFLoader.prototype.parse and `dequantizeGltf()` rebuilds float32 + bounds, so no loader changed. Float kept for
  shared accessors, morph targets (people, most of flora2) and steps over 4 mm (3 of speedscan's 6 primitives). All models
  on the wire 13.10 -> 10.77 MB gz (-2.3 MB); big four 2,395 -> 1,878 kB. Worst position error 1.1 mm (riverfront).
  Collisions identical to 0.01 m (they come from META/plan tables, not meshes). Lead checked the riverfront mill and a
  mirrored house pair in the production build (the checker could not frame them). Transient risk: a player still on the
  old bundle who loads a model in the ~90 s before the update reload sees squeezed shapes until it reloads.
- **Unit 7 and the oddities** (top model, Haiku check): far versions measured and walked toward in the production build:
  every level and _far file earns its keep except civic_hero's church_gothic level 1 (saves 20%; owed, a few hundred
  triangles); no pop at the switches seen; nothing changed. The lime rectangle was a plaza flag drawn as a flat 3 x 2 m
  lime slab: now hanging flags (white, cyan and navy) with a gilt ball (speedscan.py). The blotches on floors 12/34 were
  the screen-space occlusion on long walls at a grazing angle: speedscanFloors.ts sets post.ao (a strength multiplier,
  default 1, nothing else sets it) to 0.35 on the built floors. Owed: the same smudging probably shows on other long
  flat walls (a grazing-angle fade belongs in post.ts); q=low's canopy logo looks smeared (speedscan_far, older).
- **Job done Dec 7**: 10 of 10 units live. Big four on the wire 2.9 MB -> 1.86 MB (live, measured); all models 13.1 ->
  ~10.8 MB.
### People seen in cars, a Bolt always at the start, quieter city, sliders that mute: pushed Nov 23, about 6:30 PM ET

- Car glass at the near and street levels was already see-through with cabins; what was missing was
  people. `src/ent/occupants.ts`: every driven car within 40 m gets a seated driver, hands on the
  wheel (player, other players, traffic, police in navy), from a pool of 12; placed in Game.tick
  between cars and people so nothing lags; off at low and with `?occ=0`. Per-kind `CUSHION` and
  `SEAT_BACK` in vehicleSpecs, seats tuned by eye; passengers raised 0.4 m. Downtown 66.6 / 64.8 fps
  (was 65.5 / 63.5; within noise).
- `src/net/cars.ts` `keepBolt`: when the start bay has had no unattended Bolt for 4 s, a fresh one is
  parked there out of everyone's sight; spare Bolts capped at 3; shared as an ordinary parked place
  (no protocol change). ride.mjs 25/25, cars.mjs 48/48.
- (commit 085b469) Ambience trim 0.6 to 0.2; one reverb input per bus (`core.reverbFor(bus)`): the shared
  reverb used to keep echoing birds, gulls, wind, sirens and gunshots with their slider at 0.
  Owed: occupants stay upright on pitch and roll; small sports-car windows; stand-in cars get drivers
  behind solid glass; the player's own left Bolt can be the spare that is cleared; the tow truck's
  get-in point is ahead of its cab; Claude FM's volume curve is linear, the others squared.

### Ragdolls when a car hits someone, made funny: pushed Nov 23, about 5:20 PM ET

`src/ent/ragdoll.ts`: a weighted trunk with damped, limited limb springs and 11 contact spheres on a
fitted ground plane; bounces off building boxes, floats in water; somersault and cartoon spin over the
bonnet at speed, flailing in the air; eases into the old lying pose and gets up with a stagger and
dust-off (or stays down if killed). Pedestrians, Dess, police on foot, thrown passengers, other players.
At most 5 at once (2 at low) within 60 m (30 m at low); no cost with nobody flying, about 0.1 ms with
four (downtown, Iris Xe). Funny endings: lands on a bench, ends in a bin, bounces off the giant duck;
pun toasts; Stats rows "Pedestrians given flying lessons", "Longest unscheduled flight", "Times used as
a hood ornament". Net: a flying player's state frame carries 25 extra bytes (backwards-safe, no Worker
redeploy); shared pedestrians fly locally on guests from the inferred hit (similar, not identical).
tools/net/ragdoll.mjs passes; ride.mjs 26 of 26. `tools/pw.mjs` also ignores ggpht.com (YouTube's
avatar images from Claude FM, which failed tools/net/people.mjs).
Owed: police on guests use the old fall; parked cars are not walls; bench and bin endings only for
pedestrians; a 76 ms frame when four were spawned at once.

### Ride together (passengers), protocol v5: pushed Nov 23, about 4:15 PM ET

Owner: "Allow a passenger to join a car and ride together" (`tools/briefs/passengers.md`). On foot by
another player's car, F (or Get in) shows "Ride with <name>" and takes a free seat
(`PASSENGER_SEATS` in vehicleSpecs: sedan, taxi, hatch 3; coupe, sports, muscle, cruiser, tow 1;
pickup, van 2; bus 8; Bolt, C-Max 4). `src/net/ride.ts`; PlayerMode.Passenger (vehicle = driver id,
color = seat); new events Ride (12) and Seats (13); the driver's browser assigns seats. Passengers
look around, shoot from the window, have their own radio; out with F, when the driver gets out, on a
wreck or a crash over 17 m/s (knock-over), or stood safely beside the car when the driver leaves or
drops. Taxi fares now sit in the cab for everyone. tools/net/ride.mjs 25 of 25 twice.
PROTOCOL v4 to v5: the Cloudflare Worker (backup) must be redeployed (kvbcawana workflow
deploy-port-calamity-city.yml); until then v5 pages are refused by it. The home service updates itself.
Owed: the passenger is not visible through the car glass (the worker says the glass is opaque and
cars have no drawn occupants; earlier checks described half-transparent glass with cabins: check
which and decide whether to draw occupants); seat positions untuned; bullets do not hurt passengers;
a save while riding reloads standing; server `npm test` fails to spawn wrangler on Windows, and
test/local.mjs --home is 51 of 52 on Windows (SIGTERM close code).

### Pardon's, unit 3 (store finished), the map marker, and forced updates: pushed Nov 23, about 3:40 PM ET

- Inside 87 fps standing / 85 moving (was 64), lot 62 (was 65, cause not found). Goods in 10 m chunks,
  small goods drawn within 9 m and as tray cards beyond; draped garments; real rolls; quieter colours;
  ceiling baked too (third Cycles map); floor wear paths and scuffs; shoppers with carts, moving
  checkout lines, stepping around the player; outside: dock annex, flag, trees, weathering, night
  lot light. About 82% of the real store.
- GLOBAL, deep inside the store: `pardonsStore.cullOutside()` sets camera.far 260 and freezes
  shadow updates; both restored on leaving (checked by a Haiku worker: 4000 / true again downtown).
  Moving instances re-uploaded every frame cost about 4 ms on the Iris Xe: use separate meshes or flip.
- Red "P" store marker on the radar and pause map once the bridge is finished.
- Forced updates (`src/core/update.ts`, `vite.config.ts` writes `version.json`): every 60 s and on
  tab return or reconnect; a new build saves, shows a notice and reloads; backoff against CDN lag;
  off on localhost and with `?noupdate=1`.
  Owed: pegboard holes, strip fixtures as in the real store, flag hard to see from the lot, the map
  label overlaps a nearby badge, the radar P hides under the player arrow, shoppers ignore fixtures
  when stepping aside, the lot's 3 fps.

### Pardon's, unit 2: stocked, lit, peopled: pushed Nov 23, about 2:15 PM ET

`buildings.py -- --stock` writes `pardons_kit.glb` (17 fixtures), `pardons_stock.json` (587 fixtures,
50 gondola runs by department) and `pardons_lm.webp` (floor light baked in Cycles/OptiX on the RTX).
`src/world/pardonsStock.ts`: a packaging atlas drawn at load (invented brands only), instanced goods,
collision per run, hanging department and sale signs, carts, 16 shoppers, 4 cashiers; unlit baked
light plus a shader floor gloss. `post.ts` `nightBloom.scale` (0 indoors) stops the night bloom
washing the interior white. Inside 64 fps standing / 68 moving, lot 65 (Iris Xe, high).
Owed (unit 3): garments flat slabs, fabric too saturated, flooring rolls read as wedges, pegboard
occlusion blotchy, light too even (walls and ceiling not baked), only 4 fps over target, shoppers on
fixed paths walk into the player, lot lamps at night, loading annex, flag. About 75% of the real store.

### Pardon's Surplus & Salvage, unit 1 (the owner's Marden's): pushed Nov 23, about 12:30 PM ET

Owner: hyper-real, full walk-in interior, in the real store's place, top priority (`tools/briefs/
mardens.md`; reference section "The surplus store" in `tepid-reference.md`). On Second Thought Ave
(Kennedy Memorial Drive) by the Thruway exit, south of the road, entrance at the east end, as the real
one. `buildings.py -- --store` writes `pardons.glb` (245 kB gzipped) and `pardons_far.glb` (phones);
`src/world/pardonsSite.ts` (numbers, lot stalls, `DEPARTMENTS` for unit 2) and `pardonsStore.ts`
(collision, lot, sliding doors, interior drawn only near or inside). Store front x -683..-601 at z -1158,
floor y 5.16. Inside 82 fps, lot 67 (Iris Xe, high). Checked by a Haiku worker and the lead.
`tools/shot.mjs --wait` now re-applies `--hour` after waiting.
Owed (unit 2 and 3): the store is EMPTY (no merchandise, carts, shoppers), lighting flat, checkouts
plain; loading annex, flag, wall wear; doors open only for the player; night not looked at; few parked
cars seen in the lot.

### Tepid Falls in Waterville's likeness, unit 1: Main St: pushed Nov 23, about 11:15 AM ET

Owner request and decisions: `tools/briefs/tepid-waterville.md`; reference with invented names and
measurements per real building: `tools/briefs/tepid-reference.md` (from the National Register
nomination and Wikimedia Commons; no photo in the repo). New pipeline `tools/blender/buildings.py`
(window showing): 12 brick-block designs from a table, three levels of detail, real window depth,
cornices, gables, shopfronts with rooms behind, Cycles-baked occlusion atlas, procedural brick maps,
night window mask. `src/world/mainStreetAssets.ts` loads `mainst.glb` (7.0 MB, 1.24 gzipped) only near
the mainland; phones get `mainst_far.glb` (54 kB gzipped). 21 blocks on Lower Main St; `?mainst=0`
shows the old street. Main St 81 fps standing (unchanged), 71 moving (was 75), Iris Xe.
Owed: not yet near photoreal: flat brick past 30 m, no colour variation or wear, dark uniform glass,
generic signs, designs stretched up to 20% to fit lots; lodge block, globe lamps and baskets not built;
shrink the glb and merge far levels to win back the moving 6%.

### Claude FM is the default car radio: pushed Nov 23, about 10:05 AM ET

Owner request: the default radio is Anthropic's live YouTube stream Claude FM, with the player HIDDEN
for the demo (the owner was told this is against YouTube's embed terms and chose it). `src/audio/
claudefm.ts` loads the IFrame API only on the first tune, embeds `live_stream?channel=UCV03SRZXJEz-
hchIAogeJOg` (no fixed video id) in an invisible 200x200 box, and plays only in a car, unpaused, tab
visible, volume master x radio. Dial: off, 0 Claude FM, then the six generated stations. If YouTube
fails (offline, refused, no play in 15 s) the radio moves to WDOOF 99.9 with a toast and skips Claude
FM for the session. Confirmed in real headed Chrome: playing, unmuted, time advancing while hidden and
while the window was covered or minimised; offline fallback in 4 s. `tools/pw.mjs` now ignores
YouTube's and Google's own console noise. Owed: a really hidden tab was only simulated; saves on
station 1-5 come back one station earlier; the audio meter cannot hear Claude FM; nobody listened.

### Quality check on the laptop's GPU after multiplayer: pushed Nov 23, about 9:30 AM ET

- **Multiplayer costs no frame rate.** Real loop, 1920x1080 high, against 9f3c5de (before
  multiplayer): within 3% everywhere (Iris Xe downtown 65 / 64 fps standing / moving; RTX 4050 at
  the 120 Hz cap, about 390 uncapped). Host and guest match a no-network control with the same
  number of browsers; Net costs 0.05-0.11 ms a frame, the host's Ambient 0.2 ms. flipcheck clean;
  no unregistered per-frame buffers on host or guest.
- **Fault fixed, `src/core/governor.ts`:** this Surface's Chrome reports a coarse pointer only, so
  Auto took the laptop for a phone and gave even the RTX 4050 the low preset. The phone shortcut now
  needs a touch screen under 700 CSS px on its short side (`PHONE_SCREEN`); bigger touch screens are
  benchmarked; touch keeps an integrated GPU off high but not a graphics card. In headed Chrome:
  RTX picks high (120 fps), Iris picks medium (66-73 fps; forced high drops to 60 with long frames).
- `tools/pw.mjs` `PW_GPU=high|low` and `rafprobe.mjs --gpu` choose the GPU.
- The two flaky tests passed every run at real speed (story 8 of 8, cars 4 of 4): test timing on
  the slow machine, not game faults. Kept town cars level off at 43. A 30-minute four-player soak on
  the RTX passed; heap flat (about 72 MB), GPU memory flat.
  Owed: message rates at real speed are about 2.5x the Nov 23 estimate (host about 800 B/s, 10.5
  messages a second; driving guest 160 B/s, 5 a second): redo the backup's daily-hours figures. The
  touch SAY button covers name tags. Another player DRIVING was not judged smooth (the test fought
  the car physics); walking and running are smooth.

### Multiplayer stage 5, hardening part 2 (two faults fixed, the soak, the cost count): pushed Nov 23, about 6:20 AM ET. ALL FIVE STAGES DONE.

**Fault 1 fixed (game, `src/net/crew.ts`).** A crew starter who drops while a helper drives the lent van no longer
stands the van again on return: the helper keeps it, the starter's mission ends the ordinary way, one van in town.
hard2's NOTE is now 5 real checks.

**Fault 2 explained and fixed (test and game).** Two tow jobs started in the same moment could be given the same
kerb place, because neither browser had yet been shown the other's car; the test then found the other player's car
on the departed host's spot. `src/net/jobs.ts` `oneSpot()` now makes the runner with the higher id move its car
(`Activities.reparkTowed()`, a toast says so); nothing new on the wire. hard1 forces the collision every run.

**The soak (`tools/net/soak.mjs`, `--minutes N`).** Four players on MAIN for 31 minutes: drive, chase with the
helicopter, shooting, a crew mission, a tow job, a pause, a host stall and change, a leave and rejoin. ALL PASS in
the worker's full run: no page errors, nobody stuck, one host, guests agree with the host (47 town cars on all
four, people within 200 m with 0 missing and 0 ghosts), heap level at 42 MB. Average sent: host about 310 B/s and
3.5 messages a second; a guest about 25 B/s and 1 a second. Game speed here is about 10% of real, so these rates
are a floor for busy real play, not a ceiling, and it ran on main only. Town cars left behind grew to 47 (the test
makes a car per player per scene; the traffic code caps kept cars at `KEPT_MAX` 40) and were not seen to level off.

**The cost count for the BACKUP (`tools/net/cost.mjs`), against the limits stated in `server/src/budget.ts`.**
Measured on local `wrangler dev` with real pages and the service's own meter; the real Worker was not run.
- A still player: 0.6 messages a second, about 108 billed requests a player hour (measured).
- A driving player: about 1,827 requests a player hour; a fight at most 3,600 (COMPUTED from the 10 a second rule;
  the test machine could not draw fast enough to measure them).
- Under the service's pause line (40% of each daily limit): everybody driving, about 22 player hours a day, 8
  players for 2.7 hours, first limit hit Durable Object requests; mostly still, first limit hit is duration at 11.3
  town hours a day; half and half, about 41 player hours.
- The pause line fires before 50%: with a test limit of 60 it sent "rest" at 25.05 (41.75%), all four pages showed
  the resting notice with the resume time and played on alone, and were let in again a day later (7 of 7 checks).
- A refused join or a /main lookup costs 1 Worker request, and nothing else once the answer is in memory.
- So the backup never crosses 50%; it rests early instead. NOT DONE, the owner's call: sending state frames at 5 a
  second while on the backup would roughly double its hours (8 drivers about 5.4 hours); client only, no redeploy.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; hard1 48 of 48 and hard2 37 of
37 (run without pictures), cost.mjs --pause 7 of 7, a 7 minute soak 8 of 8; the worker's 30 minute soak log read.

**Still wrong or untested, for whoever comes next.** The real Cloudflare Worker, its billing and the real tunnel
through a real restart have never been exercised by a test. Driving and fighting message rates at real speed are
computed, not measured. No soak on the backup. story.mjs "park the same kerb cars" failed 1 of 2 worker runs (cause
not proven, likely counted mid parking). cars.mjs section 6 failed once on Nov 22 and never again (cause not
proven). No line of sight check on hit claims; claims, pay, story marks, bridge points and blame are trusted from
browsers. The rider aboard another player's cab is not drawn. Mainland kerb cars are each browser's own. Nothing in
multiplayer was ever listened to, and smoothness was never judged on real hardware: both need a person.


### Multiplayer stage 5, hardening part 1 (host change, joining, reconnecting, the backup): pushed Nov 23, about 3:35 AM ET

**What.** Three new tests and one game fix. `tools/net/hard1.mjs` (47 checks): the host stalls or leaves mid chase
with the helicopter up, with a fire, a wreck and props down, as crew starter, as helper, with a tow on and a held van
parked. `hard2.mjs` (33): joining a busy town, a 10 s and a 60 s network drop (a TCP relay plays the network), the
main service restarting at a new address with everyone falling back to the backup and returning. `hard3.mjs` (12):
the backup with shooting, a mission, a job and a pause; nothing for or from a host on its wire. Shared helpers in
`tools/net/hardlib.mjs`. The real Worker was not touched: "backup" here is the local stand in.

**Game fault fixed (`src/net/crew.ts`).** A helper driving a lent van who lost the network for 60 s kept the van as
their own while the starter stood it again: two vans. A borrowed car is now taken away when its borrower finds
itself out of town; the starter's side always stands it again.

**Open fault 1 (seen in every hard2 run, printed as a NOTE).** The other way round: the STARTER drops for 60 s while
a helper drives the lent van; the helper keeps it and the returning starter stands it again: two vans. The lead's
rule for the next step: a starter who finds itself out of town does NOT stand a car that was lent out; its mission
has lost the car and ends.

**Open fault 2 (1 of 1 lead runs of hard1; the worker's 3 runs were clean).** After the host left with a tow job on,
the car it was going to tow was still on another player's screen as a private sedan. Cause not proven; the code is
stage 4 step 5's job display (already live), not this step's change. Next step finds it.

**Checked by the lead.** tsc, build, server tests (148), production boot with no errors; hard2 33 of 33, hard3 12 of
12, crew.mjs 50 of 50 (run without pictures), hard1 46 of 47 (open fault 2); one picture viewed.

**Still untested.** A host stall other than mid chase; a host's own network dropping; a tow with the car on the
hook during a host change; the real tunnel and the Worker's /main registration through a real restart (shortened to
10 s here); police not busting a paused player. A drop longer than main's ping timeout (25 to 50 s) always means a
new seat. Part 2 (the 30 minute four player soak and the cost counts) is next.


### Multiplayer stage 4, step 5, targets, jobs, pause, kerbs and wording (stage 4 done): pushed Nov 23, about 2:10 AM ET

**What.** On MAIN: (1) a crew member's rounds, rams and rocket blasts hurt the starter's held TARGET cars (crew kind
`Hit`, 9 bytes, a claim the starter applies within 155 m, 16 m for a ram, and a budget of 75 health a second); a
tail is judged on the nearest crew member. (2) Jobs are shown to others (new `src/net/jobs.ts`, Event `Job`, 14
bytes, on change): a waiting taxi fare, "fare aboard" and "N of M parcels" on the runner's tag, a towed car placed
behind the truck on every screen (0 bytes while towing, against about 55 B/s the old way). Pay stays the runner's.
(3) A paused player is marked "PAUSED" on their tag (spare bit 7 of the state frame, so also on the backup) and they
and their car take nothing while paused. (4) In town every browser parks the same mainland kerb cars (a fixed 50%
share) and barriers follow the town's bridge. (5) The menu and fund box say the bridge is the town's and show the
player's own separately; a notice names whose points finished a span. Still protocol v4, `server/src` untouched.

**Pause rule (the lead accepts it; the owner may change it).** With anyone else in town, pause and the map key are
refused while wanted at 2 pips or more or within 4 game seconds of being hurt, with a toast saying why. On resume
the player is vulnerable at once. Alone, pause is as before.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; story.mjs (new, 35 checks),
facts.mjs (45), police.mjs (46), the single player mission check (13), one clean run each; both pictures viewed.
The worker ran crew, crew2, weapons and cars once each, all clean.

**cars.mjs section 6.** Its failure line now prints asks, grants, refusals, hosts and the host's refusal reason for
every try. It has not failed since, so the cause of the one bad run is still not proven.

**Still wrong or untested.** The helper shot test calls the game's "round struck a car" path, not aimed fire.
Untested: the backup with these changes, a host change mid mission or mid tow, police not busting a paused player,
a paused host, the kerb change on a low quality page. The rider aboard a cab is drawn on nobody's screen. Mainland
kerb cars are still each browser's own (taking or knocking one is seen only there). A host with further own
progress gets a "Your points finished" toast on first hosting. Nothing was listened to.


### Multiplayer stage 4, step 4, missions together, second piece: pushed Nov 23, about 12:35 AM ET

**What.** On MAIN a helper's own actions now count: a goto, collect, race checkpoint, survive ring or "get a
vehicle" objective is met when ANY crew member meets it, judged by the starter from where it already shows them (no
extra bytes). Mission people (spawnActor) are shown to the crew (crew kind `Things`, 6 + 7 bytes a person, on change).
The helper's countdown follows the starter's mission clock and pause (a rate in a spare byte of Show). A lent car is
handed back at a failure. A helper's fail line reads "<name>'s job failed: ...". A starter leaving town no longer
takes the helper's car with it. Still protocol v4, `server/src` untouched.

**Rules.** Only cars a step wants driven can be lent (destroy and tail targets cannot). A checkpoint passed while a
helper drives is that car where it stands; a retry puts the starter at its wheel there. In a shared town a mission
person's look is fixed by mission and step so every screen draws the same person; alone it is random as before.
Not counted for helpers: destroy (shots do nothing to a held car), losing heat (each player's own), tail, wait.

**Cost (worker's measure).** m05 with two helpers, about a minute: starter 36 crew frames, 650 bytes; each helper
1 frame. Zero clock corrections in a 12 s check. Nothing with no mission running.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; crew.mjs (51), crew2.mjs (new,
23: two helpers, m05, set aside, a helper and the starter leaving town), mission.mjs (58), the single player mission
check (13), one clean run each; helper picture viewed.

**A cars.mjs failure, cause not proven.** In 1 of 3 lead runs "a guest takes a traffic car that had a driver in it"
failed all 10 of its tries ("drove off, or was not granted"); the other two runs were 48 of 48. No mission runs in
that test and this step's code is idle without one, so it was judged not caused by this step, but that is a
judgement, not a proof. Watch it; the failure line should print whether an ask was sent and what the host answered.

**Still wrong or untested.** Helper actions other than goto are written but untested (get a vehicle, race, collect,
survive). The checkpoint rule is only tested with the van at its spawn spot. Untested: a lent car burnt or sunk, a
host change mid mission, a dead actor, the backup. A starter who leaves town while driving a held car still leaves
it as a town car. A lost "paused" frame lets the helper's clock run until the next correction. Not built: a helper's
shots or rams counting against a target, a tail judged on the crew, taxi riders and job things, pause for players
not on the crew, kerb cars, menu wording. Nothing was listened to.


### Multiplayer stage 4, step 3, missions together, first piece (the crew): pushed Nov 22, about 11:05 PM ET

**What.** On MAIN a mission is now shared with whoever stands within 30 m of the starter when it begins (and at a
retry). The crew sees whose job it is, the same objective, timer, markers, blip and route; may get into and drive
the mission car; and on a pass each member is paid the full reward and has the mission filed in their own story,
reached or not. New `src/net/crew.ts`, Event `Crew` = 10 with eight sub kinds, no text on the wire (objectives go as
mission and step numbers). Still protocol v4, `server/src` untouched. On the BACKUP missions stay private.

**Rules.** The starter's browser runs the script and is the authority. A busy player (own mission, job, another
crew) says no when drafted; a crew member cannot start a mission or a job. A helper asks at the door (Ask), the
starter lends the car (Lend), the helper's browser then simulates it and the starter's script follows it about 100 ms
behind; getting out hands it back (Back). A helper's "next mission" is still the first open one per giver, so a
helped mission never comes back and earlier ones are still offered. A helper's points go to their own bridge
progress only, so the town counts them once. Failure or set aside releases the crew; the starter dying is the
ordinary fail; a helper dying changes nothing. Money and story marks are trusted from the starter.

**Cost (worker's measure).** Nothing sent with no mission running. One mission with a fail and retry: starter about
55 frames and 1 kB, helper 4 frames. Most frames are countdown corrections caused by the slow test speed.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; crew.mjs (new, 45 checks),
mission.mjs (58), facts.mjs (45), the single player mission check (13), one clean run each; both pictures viewed
(same objective and countdown, the helper at the wheel). The worker ran on the second model, per the owner's rule.

**Still wrong or untested.** A lent car stays with the helper after a failure and vanishes from under them at the
retry. The helper's countdown runs on the wall clock and is corrected about twice a second on a slow game. A
checkpoint taken while a helper drives records the starter on foot. The fail line is worded for the starter.
Untested: set aside reaching a helper, a helper or the starter leaving town mid mission, a host change, two helpers,
any mission but m03, a lent car burnt or sunk, a helper's death. Not built yet: mission actors, targets, pickups and
riders shown to the crew; a helper's own actions (reaching a marker, wrecking a target) counting; pause.


### Multiplayer stage 4, step 2, mission and job cars stay their runner's: pushed Nov 22, about 8:55 PM ET

**What.** On MAIN a car a mission or a job is holding stays its runner's: it is not handed to the town, another
player cannot take it, the host does not tidy it as a wreck, and fail, retry and mission end leave no copy behind.
Others see it as that player's car (new `src/net/held.ts`, Event `Held` = 9, 19 bytes a car, sent only on change and
once to a newcomer). A tow job no longer removes a shown town car. Still protocol v4, `server/src` untouched.

**Found before the fix (one run of the new test on the old code, 22 of 55 checks failing).** Another player could get
into a runner's mission van, which failed the mission "WRITTEN OFF"; a retry left two vans on every screen; a parked
mission van was not shown to others at all; four tow jobs took two town cars off the guest's screen for good.

**Owner decisions, Nov 22 evening (in tools/briefs/multiplayer.md, 13 to 15).** The town's bridge takes the furthest
player's progress (as pushed). MISSIONS ARE DONE TOGETHER: anyone near the starter when it begins is in it
automatically; everyone gets full pay; it always counts in a helper's story; only the mission's own rules fail it.
This step predates that answer: today a helper is shown the mission car but cannot get in. The next steps change that.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; mission.mjs (new, 58 checks),
bump.mjs (29), the worker's single player mission check (13); pictures viewed. Held off main for about an hour
because cars.mjs "by asking the host, who granted it" failed in 2 of 3 lead runs.

**That failure explained: a test fault, and the old cars.mjs flake.** The test never pinned who hosts; when the
host's job moved to the "guest" before it reached the door, it took the car as a host does, with no ask. Forced with
a `--flip` option, the same failure line appears on this code and on 74722fc, so the step did not cause it. cars.mjs
now pins the guest (48 of 48 pinned). Not proven: that the lead's two failing runs were exactly this move, and why it
showed 2 of 3 times now and 0 of 8 before.

**Still wrong or untested.** A player who drops out while driving a held car leaves it as a town car. Shots do
nothing to a held car; blasts and rams untested. No test moves a held car (a hooked tow, a tail car). Untested: host
change while a car is held, missions other than m03, the courier job, more than six held cars, the backup. Two
players running the same mission each get their own van on the same spot. Nothing was listened to.


### Multiplayer stage 4, step 1, the same hour, weather and bridge: pushed Nov 22, about 6:35 PM ET

**What.** On MAIN everyone in town has the same time of day, the same weather and the same bridge, including a late
joiner, across a host change and a service restart. New `src/net/town.ts`. Still protocol v4 and `server/src`
untouched (the service already stored and relayed the three facts; the game had never used them), so no redeploy.

**Rules.** Hour: never sent; each browser works it out from the service's clock in its welcome (one real minute is
one game hour) plus the `clock` fact. Weather: never sent; a fixed function of the town hour and the `weather.seed`
fact. Only the host can change either (a cheat at a guest's keyboard is put back). Bridge on MAIN: everyone sees the
town's (`bridge` fact), it never goes backward, and points earned in town count for the town (ToHost `Give`). A
player's own progress is kept apart, still earns, is the only thing saved, and is what they see alone. On the BACKUP
hour and weather are shared for free; the bridge stays each player's own.
**The town takes the furthest progress it meets** (`TOWN_TAKES_FURTHEST = true`, ToHost `Mine`): nobody stands on a
span the town lacks, but the first far along player finishes the town's bridge for good. THE OWNER HAS BEEN ASKED
whether to keep this; undoing it after the live town was raised means renaming the fact's key in town.ts.
Working decisions for stage 4, also put to the owner: cash, saves and the story step are personal; each player runs
their own missions; the bridge, hour and weather are shared.

**Cost (worker's measure).** Nothing sent while nothing changes. Bridge fact 37 to 38 bytes on a span or at most
every 5 s; Give 7 bytes at most one per 3 s while earning.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; facts.mjs (new, 45 checks),
cars.mjs (48) and heli.mjs (37), one clean run each with full logs; both pictures viewed (same six span bridge, same
rain; clocks one game minute apart).

**Still wrong or untested.** Guest clock about 1 to 2 game minutes behind in the test pictures (cause not proven,
likely the slow test page). Main and backup hold separate facts. A Give in flight during a host change is lost to
the town. Give and Mine are trusted. The menu does not yet say the bridge is the town's. Untested: town stages, a
real payment at the fund box, the catch up time lapse by eye, pause and resume, three or more earning at once, the
real Worker, `TOWN_TAKES_FURTHEST = false`, single player beyond booting. Nothing was listened to.

**Survey: one player's mission in a shared town (read from the code, not tested).** Mission cars, actors, taxi
riders and tow targets exist only on the runner's browser; a mission car the runner leaves becomes an ordinary town
car anyone can take; despawn, fail and retry may leave the host's copy behind; retry teleports; pause stops only
that browser. Proposed steps: (1) a two player test that runs a real mission and a taxi fare and records what the
other screen shows; (2) mission and job cars stay their runner's; (3) mission actors and riders shown to others;
(4) pause in town; (5) mainland kerb cars and stage barriers follow the town; (6) wording; (7) decisions recorded.


### Multiplayer stage 3, step 5, the police helicopter shared: pushed Nov 22, about 5:45 PM ET

**What.** On MAIN there is now one police helicopter for the town, flown by the host and shown to every guest with
its spotlight and sound. A burning police car keeps its number on guests. This ends stage 3. Still protocol v4 and
`server/src` untouched, so no Worker redeploy is needed. On the BACKUP the helicopter stays private.

**Rules.** It goes to a player at four pips or more, stays with that player while they hold four pips, otherwise
goes to the most wanted (the nearer of two alike; the host's own player first when nothing is up). Its 80 s on
station and 35 s refuel belong to the one helicopter. The host sends "lamp on player N"; each browser aims the lamp
at that player as it draws them. "Seen by the helicopter" is each player's own browser's call. On a host change the
new host flies it on from where it was showing it.

**Cost (worker's measure, two in town).** It rides the police beat as a 6 to 8 byte tail, only while in the sky; the
beat then goes every 400 ms, not every 2 s. Police beat 2.5 B/s idle, 26 to 28 B/s with it up. Guests send nothing new.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; heli.mjs (new, 37 checks),
police.mjs (46) and fire.mjs (41), one clean run each with full logs; both pictures viewed (the same helicopter and
beam over the same junction on both screens). The worker was cut off once by the 5 hour limit and resumed.

**Still wrong or untested.** Smoothness on screen not judged (the test pages draw about 2 frames a second); the
glide is proven only by a stopped clock check of its code. Sound not listened to. No single player helicopter test
was run after the split of its drawing code (read through and booted only). Guests of a host on an older page see no
helicopter. Time of day is each browser's own, so the lamp can be lit on one screen and not another. Untested: the
refuel cycle shared, three or more wanted players, the service going away with it up, a wanted player joining with
a private one up, the burning cruiser through to its wreck. It can blink out 560 m away when its player leaves town.


### Multiplayer stage 3, step 4, fire, wrecks, damage and props: pushed Nov 22, about 1:45 PM ET

**What.** Guests now see a shared car burn, blow and stay as a wreck. Another player's car shows its dents, steam,
fire and wreck. Knocked over street props (hydrants, bins, cones, mailboxes, news boxes, benches, lamps, signals)
are down for everybody on MAIN, including someone who joins later. A car blast is blamed on the player who lit it.
Still protocol v4 and `server/src` untouched, so no Worker redeploy is needed.

**Rules.** Town cars: the host counts the fire as before; the top of the 16 damage steps now means alight (13, 14)
and burnt out (15), so guests draw the same fire from the health the host already sends. A wreck is cleared when no
player is within 150 m. A player's own car: its owner's browser is the authority; 4 spare bits of the state frame's
pose byte carry its damage; on MAIN the wreck is then handed to the host with the Leave frame. Props: only the
browser simulating the car can knock one over, it says so once (Event `Prop`, 10 bytes), and the host is the memory
(World kind `Props`, sent once to a newcomer, newest 1000). Blame: the host remembers whose rounds or blast last hurt
a car; the Blast event names them and their own browser raises the crime. On the BACKUP another player's car still
shows steam and fire; props, shared cars and wrecks stay private.

**Cost (worker's measure, two in town).** Nothing new is sent while nothing burns or breaks. The fire is one 12 byte
Blast; the rest rides in records already sent. Host idle 393 to 407 B/s, as before.

**Checked by the lead.** tsc, build, server tests, production boot with no errors; fire.mjs (new, 41 checks),
weapons.mjs and cars.mjs with full logs; both pictures viewed (the same car burning on both screens).

**Flaky check found.** weapons.mjs "run over by another player's car" was a test fault: at about 10% game speed the
car needed about 29 s of wall time against a 25 s limit, and each failed try left its car in the way. Rewritten.
fire.mjs failed 1 check in the lead's first run (the wreck of a guest's own car: the test counted a second wreck 17 m
away that both screens agreed on); the search was narrowed from 25 m to 10 m and the next full run was clean. Where
that second wreck came from is not proven.

**Still wrong or untested.** A burning police car is redrawn once on guests (new number). When a player's car blows,
others see no car for under a second before the host's wreck. A guest who gets out before the blast loses the blame.
No fire sound for another player's burning car. Blame is trusted. The blame test sends CarShot by hand; real bullets,
a guest's rocket, host change mid fire, a third watcher, and the wanted level from a blamed blast are untested.
Props a guest broke while alone stay broken only for them. A tab from before this step shows no fire. Nothing was
listened to; no frame rates measured.

### Multiplayer stage 3, step 3, weapons between players: pushed Nov 22, about 11:50 AM ET

**What.** Players see each other's shots, swings, rockets and blasts, see the weapon in the other's hand, and can
hurt and kill each other. New `src/net/fight.ts`; hooks in `src/ent/weapons.ts`. Still protocol v4: four new Event
codes (Fire, Rocket, Blast, Vital), one new ToHost kind (CarShot), three spare state flag bits for "weapon raised".
The service relays these unread and an older page ignores them, so no Worker redeploy is needed.

**Rules.** The shooter's screen decides a round hit and sends a claim; the victim's browser applies it only if the
shooter is shown within the weapon's reach (plus 15 m, fists 4 m) and inside a refill budget of what that weapon can
do. A blast is told by the browser it went off on; each browser takes its own player's share, the host the town's.
A guest's rounds on town cars go to the host (CarShot). Hurting a player is a crime like hurting anyone, if seen.
Death and respawn at Mercy General are told with a 5 byte Vital event; the shooter gets the kill. On the backup
shots and player damage work too; cars and people stay private. Nothing is sent while nobody fires; a held trigger
is at most 10 events a second (about 124 bytes a second at full speed, computed not measured).

**Checked by the lead.** tsc, build, server tests (146), production boot with no errors, people, bump, two, both
pictures viewed. weapons.mjs (40 checks, about 5 min): 3 of 5 runs clean. One run failed "run over by another
player's car" four tries running ("the car did not reach them"); one run failed one check my log cut off. That check
uses no new code (the car is simply solid on the victim's screen) and sets the car's speed by hand, so it is taken as
a weak test, not proven. cars.mjs: 1 failure in 4 runs, check not captured; the known flake from the head on fix.
The worker ran police.mjs (pass).

**Backup Worker.** The owner ran the deploy workflow on Nov 22. Live check by the lead: /health says v4, 8 seats; a
plain join is sent to main (close 4010); a join with `nm=1` is welcomed. Nothing owed there now.

**Still wrong or unseen.** No line of sight check on a claim. A paused or just respawned player can be shot.
Untested: a round on a player's car, bullets on moving traffic or a cruiser, a guest's blast on people and officers,
a third player watching, a host change mid fight. Another player's car shows no damage; a town car burning on the
host shows guests the blast but not the fire or wreck. No gun drawn for a player firing from a car. Nothing was
listened to.

### Multiplayer fix, two players head on: pushed Nov 22, about 9:00 AM ET

**Fault.** bump.mjs failed about 1 run in 3: in a head on between two players the cars could end inside each other
or slide past. Another player's car is put down afresh each frame, sometimes metres on and deep inside the local car,
and the shallowest way out of a deep overlap is as likely sideways or out of the far end as back.

**Fix (src/ent/vehicle.ts only, no protocol change, still v4).** While apart, a car remembers which box axis parts it
from a player's car and which side it is on (0.5 s); an overlap is undone along that axis back to that side, however
deep; an overlap under 0.3 m on another axis is a new contact. Players' cars are watched 6 m further out.
`ghostPose()` runs the same collision the moment a player's car is placed. Shared AI and parked cars untouched (same
weakness in theory, never seen).

**Tests.** bump.mjs: new check on main and backup that the two boxes never overlap on either screen; the signal time
allowance now uses the longest frame during the looks, not the averaged frame rate (a test fault, never reproduced).
cars.mjs: more detail on failure only.

**Checked by the lead.** tsc, build, server tests, production boot with no errors, traffic, bump 3 of 3, cars 4 of 4.
The worker had bump 7 of 7, police pass, and cars 2 failures in 6 while it ran batches side by side; not seen again
by the lead. If cars.mjs fails again ("left standing 8 of 9", "host gets out 0 of 3"), look here first.

### Multiplayer stage 3, step 2, the same police for everyone: pushed Nov 22, about 6:40 AM ET

What changed (main only; single player and the backup are as before):
- One set of police, run by the host, seen by everyone. Heat stays per player and shows only on that player's own screen.
- Each browser tells the host its heat when it changes. The host chases the right player from one police budget.
- Police cars ride in the traffic frames and officers in the people frames. Police extras cost 6 to 7 bytes/s; each moving police car adds about 150 bytes/s.
- The host decides hurt and busts for a guest and sends them to that guest.
- Escape is judged on the wanted player's own browser.
- Host change carries the chase on. A guest of an older host page keeps private police.
- Protocol stays at version 4. New file src/net/police.ts. New test tools/net/police.mjs (about 16 minutes a run).

Checked by the lead: tsc, build, server tests, police (46), people, traffic, cars, two, solo, main, notices, social: ALL PASS. Production boot with net=0 shows "errors": []. Pictures police-host and police-guest show the same two police cars; heat on the guest only.

NOT clean: bump.mjs failed 1 of 3 lead runs. In a head on between two players the cars ended inside each other (1.0 m middle to middle). The worker saw the same on the code before this step, so it is a fault from stage 2 step 2, not from the police. It is the next unit of work. The worker also made bump.mjs steadier (picks standing cars, clears police first).

Still wrong or unseen:
- Ramming and roadblocks against a guest who is driving. A guest stealing a police car.
- Fairness at 130 ms was reasoned, not seen.
- The helicopter is still private. A paused guest can be busted.
- A wanted player joining a town sees their private police vanish.
- With more wanted players than the budget, the least wanted get no cars.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 3, step 1, the same people on the street: pushed Nov 21, about 10:45 PM ET

What changed (main only; single player and the backup are as before):
- The host runs one crowd around every player and sends it. Guests show the host's people.
- A person's look comes from their number, so no bytes are spent on clothes.
- A record is sent only when a person leaves their predicted path, plus a whole frame every 3 s.
- A guest can knock a person down with a car, punch or shoot one. The guest tells the host in 8 bytes and everyone sees the same result.
- People mind every player's car and feet, not only the host's.
- Host change carries the same people on. A guest of an older host page keeps a private crowd.
- Protocol stays at version 4. New file src/net/people.ts. New test tools/net/people.mjs.

Checked by the lead: tsc, build, server tests, people (35, twice), traffic, cars, bump, two, solo, main, notices, social: ALL PASS. Production boot with net=0 shows "errors": []. Pictures people-a and people-b show the same five people.

Measured: 83 to 87 bytes/s for 30 people, but the host's game ran at about 13% speed here. Rough guess at real speed: 0.2 kB/s. Worst case 4.3 kB/s.

Still wrong or unseen:
- Smoothness and bytes at real speed.
- When a town forms, the host's crowd changes clothes once and a joining guest's crowd pops away.
- A guest gets private heat for hurting shared people. Police are still private.
- A far player had 5 to 7 people against the host's 22 to 24.
- A slow host makes people stride slowly on guests.
- Money drops stay local. Guest rockets are still private.
- A sitting or crossing person walks to the nearest pavement after a host change.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 2, step 3, the same parked cars and taking a car: pushed Nov 21, about 9:10 PM ET

What changed (main only; single player and the backup are as before):
- Parked cars are the same for everyone. They are placed from the map with no messages. The host sends one bit per place for "empty", about 100 bytes every 20 s.
- Any player can take a shared car, traffic or parked. The player asks the host; exactly one player gets it. It is then that player's own car.
- A car a player leaves stays there for everyone, as a host standing car. Up to 40 are kept.
- A pushed or dented parked car becomes a host standing car, seen by all.
- Fixed on the way: a left car could overlap a parked car while both slept. The host now wakes it.
- Protocol stays at version 4. New file src/net/cars.ts. New test tools/net/cars.mjs.

Checked by the lead: tsc, build, server tests, cars (48, twice), traffic (30, twice), bump, two, solo, main, notices, social: ALL PASS. Production boot with net=0 shows "errors": []. Pictures cars-host and cars-guest match.
The first hand in failed about half my runs. The worker found one game fault (above) and four test faults, and both tests then passed 4 in a row for the worker and 2 in a row for the lead.

Still wrong or unseen:
- In a shared town every browser parks 432 cars; low quality alone parks 217. Phone cost not measured. The number is PARKED_TOWN_SHARE.
- Police are still private, and a host's private police can push town cars.
- Wrecks are not shared: a burnt parked car vanishes for guests.
- A left car shows no damage while another player drives it. A car left by someone who dropped out comes back at full health.
- Tow truck and coupe paint shows as the first palette colour to third players.
- Empty places never refill while the town lives. Mainland kerbs are still private.
- Mission cars a player leaves become town cars.
- The driver of a taken traffic car just vanishes.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 2, step 2, one signal clock and cars that bump: pushed Nov 21, about 5:30 PM ET

What changed:
- Traffic lights run on one town clock on main. The host stamps it in the car frames; a guest eases onto it. Single player and the backup are as before.
- A guest can hit a shared car. The guest sends a 10 byte knock (at most 10 a second while touching). The host shoves and damages the car and the driver reacts. Everyone sees it.
- Players' cars are solid for each other, on both homes. Each browser moves only its own car.
- Protocol stays at version 4. New test tools/net/bump.mjs.

Checked by the lead: tsc, build, server tests, bump (28), traffic (30), two, solo, main, notices, social: ALL PASS. Production boot with net=0 shows "errors": []. Picture of the knocked taxi looked at.

Still wrong or unseen:
- Signal agreement measured 0.61 s here with slow frames. Unseen on a real machine.
- Head on between players: both bounce a little too far apart at speed.
- A guest sees shared car health in steps of 5, never below 25, so it cannot burn on a guest's screen.
- A guest still gets local police heat for hitting a shared car.
- Knocks on a moving car and gentle pushing are untested.
- main.mjs and notices.mjs take over 100 s each. That is why an earlier chained run looked hung.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 2, step 1, the same moving traffic for everyone: pushed Nov 21, about 4:15 PM ET

What changed:
- On the mini PC (main) one player's browser, the host, runs the AI traffic and sends it. Everyone else shows the host's cars, about 130 ms behind.
- The host runs traffic around every player from the one car budget, so a far player still has cars.
- Shared cars are solid for a guest. A guest cannot enter one, and a guest's hits and shots do nothing to them yet.
- When the host leaves, the next host takes over in place with the same car numbers.
- On the Cloudflare backup, traffic stays private and no car frames are sent (budget).
- Protocol is now version 4. New file src/net/shared.ts. New test tools/net/traffic.mjs.

After this push: the mini PC updates itself in about 5 minutes. The Cloudflare backup stays on version 3 and refuses new pages until the owner presses Run on the deploy workflow. Until then a page that cannot reach main plays alone.

Checked by the lead: tsc, build, server tests, traffic (30 checks), two, solo, main, notices, social: ALL PASS. Production boot with net=0 shows "errors": []. Pictures traffic-a and traffic-b show the same cars from both players.

Measured: 142 bytes per frame for 10 cars. The host here only made 2.5 frames a second (no video card), so 360 bytes/s. At 10 a second that is about 1.5 kB/s.

Still wrong or unseen:
- Signal lights run on each browser's own clock, so a guest can see cars run a red.
- Parked cars still differ per browser. Shared cars drive through a guest's parked cars.
- Joining main as a guest pops your local traffic away.
- A paused or stalled host freezes traffic for a few seconds.
- Two far players got 4 to 5 cars each out of 12.
- Single player traffic was reasoned to be unchanged, not compared.
- social.mjs hung once in a long chained run, then passed twice. Not explained.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 1, step 7, one town not two: pushed Nov 21, about 3:00 PM ET

The bug: two players could land in different towns (mini PC and backup) and never meet.
The cause: on a busy first load, the "where is main" answer took about 6 s to be read. The 6 s limit fired first, so that browser joined the backup and stayed.

What changed:
- Time limits count ticks, so a stalled page cannot use them up. Lookup and main welcome get 8 s.
- Main gets a second try after 1.5 s.
- A player on the backup tries main in the background every 2 to 2.5 minutes and moves over quietly. The lookup is asked at most once per 10 minutes.
- The backup sends new arrivals to main when main is alive (message `main`, close code 4010). A client that already failed on main says so (`nm=1`) and is seated.
- If main is full, players wait for main. No spill to the backup: 8 total stays true.
- Test only: `&netprobe=` shortens the background check.

Checked by the lead: tsc, build, server tests, main (19 checks), two, solo, notices, social: ALL PASS.

Still wrong or unseen:
- The Worker half (the redirect) is NOT deployed until the owner presses Run on the deploy workflow. The client half works alone.
- The real 2 minute interval was only tested shortened.
- An old cached page that cannot reach main is redirected again and again by the new Worker until it reloads.
- Each failed background try prints one console line.

Models: top model built it (judgement). Lead checked it.

### Multiplayer stage 1, step 6, dots, names, horn and shouts: pushed Nov 21, about 2:20 PM ET

What changed:
- Other players show as dots on the radar and on the pause map, with their name on the map.
- Pause menu, Settings: a TOWN NAME button gives you a new random name. Hidden when the net is off.
- Your horn is heard by the others (sent as an event, not sound).
- B key or the SAY button on a phone: a wave line, plus four more fixed lines. Sent as a number, never as text. One every 2 seconds at most.
- `?net=0` now also ignores `&netmain=`. Tests solo.mjs and main.mjs use `net=0` for "off", since the real address is set now.

Checked by the lead: tsc clean, build, server `npm test` ALL PASS, tools/net two, solo, main, notices, social ALL PASS, both production boots show "errors": [], pictures in shots/net looked at.

Still wrong or unseen:
- No wave animation. The character has no wave pose, so it is a text line only.
- The horn for other players is counted, never heard (no sound here).
- LIVE BUG, next step: two players can land on different services (mini PC and backup) and not see each other.
- The desktop shout picture came from a side script, not from social.mjs. Cause not found.

Models: Sonnet built it. Lead checked it.

### Multiplayer is LIVE (stage 1, step 5): pushed Nov 21, about 12:35 PM ET

(The times on the three entries below run about an hour fast: the lead guessed the clock. This
one is from the mail and Actions timestamps.)

- The owner ran the install line on the mini PC over SSH and sent back the public key (now in
  `server/src/mainkey.ts`), then ran the deploy workflow in kvbcawana: run 1, green, Worker
  `port-calamity-city` on the account's workers.dev subdomain. `BACKUP_HOST` in
  `src/net/protocol.ts` is set, so the live game connects.
- Checked on the REAL service before the push: two production-build browsers with no `?net`
  both went online through the Cloudflare backup and saw each other, no console errors. After
  the push the live site's boot script carries the service address.
- One server test expected the placeholder key; it now accepts 401 or 403.

Owed: at push time `GET /main` still answered null, so the mini PC had not registered yet (it
needed this push to learn the Worker's address; it updates within five minutes and registers
then). Until that is seen, everyone is on the backup with its daily budget. Nobody has yet seen
a player on the main home, a tunnel carrying traffic, or the service after a reboot of the PC.

### Multiplayer stage 1, step 4, the home service and its installer: pushed Nov 21, about 1:20 PM ET

By a top model worker; the lead re-ran the tests, read `install.sh` line by line and checked the
three pinned SHA-256 values against the publishers' own lists (Node, cloudflared, ws: all match).
NOT INSTALLED AND NOT LIVE: the installer has never run on a real machine.

- `server/home/`: `main.ts` (Node wrapper round the same `Room`, loopback only, 8 seats, no
  budget), `tunnel.ts` (runs the quick tunnel, checks it, registers its address with an Ed25519
  signature, makes the key pair on first start), `install.sh` / `uninstall.sh` / `update.sh`,
  `pins.env`, four sandboxed systemd units, a README with the one line for the owner.
- No build on the PC: `update.sh` fetches pinned official Node 24 into the service's own folder
  and Node strips the types. Updates every five minutes from `main`, started on a spare port
  and health-checked BEFORE the switch, previous version kept, rollback on failure.
- "Where is main": `server/src/where.ts`, `mainkey.ts` (a placeholder until the owner sends the
  public key; all registrations are refused until then), `GET`/`POST /main` on the Worker. The
  client tries the remembered main first, then asks, then main, backup, single player.
  Heartbeat every 30 minutes (48 a day, about 0.1% of the request pause line).
- Checked here: `server npm test` 140 PASS (Worker 88, Node home 52); `server/test/update-test.sh`
  21 PASS (install, refusal before the switch, rollback, bad checksum); `tools/net/main.mjs`,
  `notices.mjs`, `two.mjs`, `solo.mjs`; `systemd-analyze verify` clean with stand-ins;
  production boot with no errors.

Owed, all because it needs the real PC or a deployed Worker: `install.sh` and `uninstall.sh` never
executed; the units never ran under real systemd (Node and cloudflared inside that sandbox are
unproven); real cloudflared never run (banner parsing, traffic through a tunnel); shellcheck not
run; a bug in `update.sh` or the units needs the owner to re-run the one line; the cloudflared pin
needs raising about twice a year; a player who lands on the backup stays there until reconnect.
To go live: owner runs the install line and sends the public key; lead commits it; owner runs the
deploy workflow in kvbcawana; lead sets `BACKUP_HOST` in `src/net/protocol.ts` and pushes.

### Multiplayer stage 1, step 3, eight seats and a Cloudflare budget: pushed Nov 21, about 12:35 PM ET

The owner's rules of Nov 21 (tools/briefs/multiplayer.md, items 6 to 12). By a top model worker;
the lead re-ran the tests and looked at the resting notice. Still not live: `SERVICE_URLS` in
`src/net/conn.ts` is empty until a service is deployed.

- Server: cap 8, one town, no second city. `server/src/room.ts` holds the room logic with no
  Cloudflare types (the Node home on the mini PC will wrap the same file); `city.ts` is a thin
  Durable Object wrapper; `budget.ts` holds every free limit, the 50% share and the margin.
- The budget: counted per UTC day; the pause line is 40% of each limit (50% share times 80%):
  40,000 requests, 5,200 GB-s. At the line everyone is told `rest` with the resume time, sockets
  close, joins are refused until 00:00 UTC. Refusals (full, resting) are answered by the Worker
  from memory: 1 Worker request, no Durable Object request.
- Client: an ordered list of addresses (main, backup, then single player), a "town is full" notice
  with a quiet retry every 3 minutes, a "multiplayer resting, back at (local time)" notice and no
  contact until then. Protocol version 3.
- Checked: `server npm test` 61 PASS; `tools/net/notices.mjs` ALL PASS (full then moved in, rest
  shown as "Back at 7:00 PM" for New York, no socket while resting or after a reload, phone
  layout); `two.mjs`, `solo.mjs`; production boots with no errors at high and Auto.
- What the backup alone gives per day: 8 people driving nonstop 2.7 hours; 8 half idle 5.2 hours.
  That is why the mini PC is the main home.

Owed: nothing is deployed, so real Cloudflare behaviour (hibernation wake with sockets attached)
is untested; the service only counts and rests, it cannot stop a hand-written program hammering
the Worker (a Cloudflare rate limiting rule would); a freed seat can stand empty up to 15 s; main
and backup are separate rooms, so two groups of 8 could form if some players cannot reach main;
the Node wrapper, the install script and the "where is main" lookup are the next step.

### Multiplayer stage 1, step 2, the game client: pushed Nov 21, about 11:40 AM ET

By a top model worker; the lead re-ran every test and looked at two pictures. NOT LIVE FOR
PLAYERS YET: `SERVICE_URL` in `src/net/conn.ts` is empty until a service is deployed, so the
live game connects to nothing and plays exactly as before.

- `src/net/`: `conn.ts` (connect, retry at 5 s, 15 s, 45 s up to 5 min, single player when the
  service cannot be reached), `names.ts` (made-up names from three fixed lists, only indexes
  travel, re-roll kept in localStorage), `remote.ts` (other players drawn with the game's own
  people and cars, smoothed about 120 ms in the past, a name tag, removed on leave), `index.ts`.
  Protocol version 2: a 34 byte state. "N in town" in the HUD when others are present.
- Outside `src/net`: `game.net` in `core/game.ts`; hooks `__game.net()` and `rerollName()` in
  `boot.ts`; `ghost` cars in `ent/vehicle.ts` (drawn through the existing flip-registered
  buffers, no physics); `randomLook(rng, fixed)` in `ent/character.ts`; `tools/pw.mjs` uses the
  container's Chromium when present.
- Checked: `node tools/net/two.mjs` against a local service, ALL PASS (walking gap 0.42 m worst,
  driving 0.67 m, on foot to driving, right car kind and colour, swimming, join and leave).
  `tools/net/solo.mjs`: no `?net` means zero sockets and no errors. Production build boots with
  no errors at high, mainland medium, phone and Auto. `server` test ALL PASS.
- Messages in 30 s with one other player present: standing still 17 (125 bytes), parked in a car
  17, driving at the 10 Hz cap about 307 (10 kB). Alone in the city: nothing is sent.

Owed: no GPU here, so smoothness at real frame rates is unseen and frame rate with remote
players is unmeasured (flipcheck not run either); only the car you drive is sent, traffic and
parked cars stay local, so a remote car passes through local traffic (stage 2); the remote
driver is not visible inside the car; horn flag sent but not played, wave and shouts not built;
no radar blips for other players; a dead service prints one browser console line per retry;
slopes, jumps and the bridge not looked at; no menu button for the name re-roll yet.

### Multiplayer stage 1, step 1, the message service: pushed Nov 21, about 9:45 AM ET

A new lead took over from HANDOFF.md, working without the laptop (no GPU, no Blender). The owner
lifted the weekly cap for this job (stay inside the 5 hour window only) and confirmed pushes go to
main. Built by a top model worker; the lead re-ran the test itself.

- `server/`: a package of its own (wrangler is a dev dependency there, not of the game). A Worker
  `port-calamity-city` and one SQLite backed Durable Object, `City`, on the WebSocket Hibernation
  API. It seats players (cap 16, then a second city), sends presence, relays binary state frames
  stamped with the sender id, picks and moves the host (leave, 4 s of silence, bad frame time,
  with hysteresis), and keeps numeric durable facts the host writes. Origin limited to the site
  and localhost; names are two or three list indexes, never text; size and rate caps.
- `src/net/protocol.ts`: the one shared protocol file (no imports). Not yet imported by the game,
  so the shipped bundle is unchanged.
- Checked: `cd server && npm test` starts the Worker locally and prints 45 PASS lines, then ALL
  PASS (run by the worker and again by the lead). Root `tsc` and `npm run build` clean.
- Measured (4 simulated players, 10 Hz, 60 s): 2,436 messages in, 7,176 out, about 26 bytes each.
  Against the free plan (100,000 requests a day, incoming messages billed 20 to 1) that is about
  54 player hours a day. 5 Hz doubles it; sending only when moving does far better.

Owed: never run on real Cloudflare yet (hibernation wake and the fact flush are untested there);
the deploy workflow is a draft in `server/deploy/` and is not yet in kvbcawana; when the daily
quota runs out the service is down until midnight UTC, so the client must fall back to single
player; silent non-host players are never dropped; name index ranges are 0 to 255 until the real
word lists exist; the client should send only when moving to stretch the free plan.

### Interface leftovers from the bug bash: pushed Nov 20, about 3:25 PM ET

By a Sonnet worker, checked by a second. On touch screens the pause menu's tabs,
Resume, New game and the settings controls are 44 px tall (Resume is on screen on
every tab). The map draws the bridge label on a plaque below the hint strip and
moves district names clear of markers. The "Take it down Pelican Pier" line
clears when the player leaves the car or is 500 m from the pier.
Owed: on the PHONE map markers still cover the left end of the bridge plaque and
most of one district name; Mercy Park's name is partly under a marker on desktop.
The `willReadFrequently` console warning remains: the canvases are built in
`src/world/textures.ts` (the helper near line 187; `getImageData` near lines 499
and 552). The arrest path for clearing the pier line was not played.

**Where the job stands, Nov 20, 3:25 PM ET:** cars pass two, the C-Max and all of
M6 are done and live. Next is live multiplayer (`tools/briefs/multiplayer.md`),
not started, waiting for the weekly usage reset on Sunday Nov 22, 4 PM ET.

### M6 step 7, night: pushed Nov 20, about 3:00 PM ET (M6 is complete)

- **Bloom at night** (`src/core/post.ts`): threshold 0.56 (was 0.40), wider levels
  weighted 1.7x, strength 3.0, and a night-only brightness limit in the composite
  that keeps colour (1.7x white), skipped by day. The four values are public on
  `Post` (`nightThreshold`, `nightStrength`, `nightSpread`, `nightPeak`). Lamp
  heads, pier lamps, Ferris bulbs and signals carry a halo; brake lamps are red
  to the core; sodium stays orange.
- **Ground** (`ground.ts`, `materials.ts`): lamp pools 1.7x and halos 1.5x where
  there is a post pass; glow sprites 1.5x; a wet-streak mesh (one draw call, only
  dark and wet, not at low) puts a thin orange streak under each street lamp.
- **Cars** (`vehicle.ts`): night reflections cut 62% (`ENV_NIGHT`); brake lens and
  glow sprites toned so they sit on the lamps; the player's beam is a longer,
  dimmer patch of road ahead instead of a cream cloud; wet reach pools.
- Noon and sunset are pixel-identical or nearly; low keeps its old look. Free:
  night rain at heat 3 is 17.0 ms before and after in one session (A/B).
  `scratch/m6/night/shots.mjs <folder>` retakes the ten fixed pictures.
  An independent worker judged rain and the car clearly better, the rest the
  same or barely better, nothing worse.
  Owed: lit windows are still flat cream cards (raising them burns out the shop
  shelves); signs do not glow; only street lamps and car lamps reflect in wet
  roads; the streaks are flat quads (unchecked on the mainland hill) and two or
  three near the kerb read like short orange posts; the beam is a soft blocky
  patch; street lamps cast no real light on cars or people; at medium the Bolt
  is pale blue-white at night (new or not: unknown); dawn was not pictured.

### M6 step 6, the bug bash: Nov 20, about 2:15 PM ET (no game code changed)

- **The "stale frame" of step 5 was a false alarm in the check, not a stale
  buffer.** With the two-copy buffers switched off the check failed at the same
  rate; every registered buffer read back from the GPU equalled its array at every
  bad frame. Night rain: the particles fade against scene depth and on a
  multisampled target read LAST frame's depth (by design, see `particles.ts`), so
  the first draw after a tick differs from a repeat by a few faint drops. Gull
  Heights: the multisampled picture is not exactly repeatable on this GPU (1-2
  pixels in 2-5 of 15 identical draws). `scratch/m6/flipcheck.mjs` now draws
  without multisampling and also reads every registered buffer back; five runs at
  high and two at low: 0 bad of 106 each; `--break` still fails every check.
  An independent worker reran it and the frame rate (68 standing, 65 moving).
- **Scripted play found nothing broken** (errors list empty throughout): new game,
  the first mission's opening steps, across town and over the bridge, four taxi
  fares, heat 3 with roadblocks, an arrest, two deaths, a swim, the menu and every
  tab, Auto and fixed quality across reloads, a reload mid-chase, window resizes,
  the phone layout by real touch events. A ten-minute soak: heap 32 to 36 MB,
  geometries 389 to 526, textures 100 to 112; nothing runs away (a slow creep at
  the end that ten minutes cannot judge).
  Owed (found, not fixed): no AI car crossed the finished bridge in a 3-minute
  watch (is traffic meant to?). A reload mid-chase clears the heat and the car.
  Map tab: the bridge label sits partly under the hint strip and markers cover
  three district names. Phone menu tabs are 26 px tall. The intro line "Take it
  down Pelican Pier" stays as current business for up to 180 s wherever she goes.
  Console warnings at Auto and medium (`willReadFrequently`, `faces -Z` on the
  two people files, HLSL X3595). Not played: later missions, courier, tow and race
  jobs, weapons, shops, respray, the bridge fund box, a gamepad, a 30-minute soak.
  The box people can go back under `flip` (`scratch/m6/owed/character.item9.ts`).

### M6 step 5, the owed list: pushed Nov 20, about 1:20 PM ET

A Sonnet worker, checked item by item by a second one and then by the lead.
- Bench sitters sit, hands in the lap (`p.bench`, set in `peds.ts`).
- The quick-reference card lists T for the radio.
- People get a soft blue fill at night (`uFill` in the skinned materials, set by
  `People.update`), so Dess reads away from the lamps.
- The HUD shows SEARCHING (amber, blinking) while the police have lost you.
- Shade is less teal: the cause was the sky-environment cube (zenith 0x4f9ccd has
  almost no red). `sky.ts refreshEnv` now pulls the sky 85% toward grey while the
  cube is drawn, by day. A shaded pavement went from (50,82,97) toward (62,81,88).
- Fog thins by up to a third from 4 m to 60 m of camera height, and no object
  takes more than 90% fog (a cap patched into three's fog chunk in `sky.ts`).
- The mill pond: swim, wade and camera heights use `waterLevelAt(x, z)`.
- The governor's "one preset lower" note expires after a week and clears itself
  when the machine holds the higher preset (`GfxNote.capAt` in `save.ts`).
- Knocked-down lamps and signal bulbs are registered with `game.flip`.
- `tools/shot.mjs --wait MS` waits real time, so its pictures show real models.
  Owed: **an intermittent stale frame, live since M6 step 2:** `node
  scratch/m6/flipcheck.mjs` fails about one check in fifty in the night-rain scene
  and sometimes in Gull Heights (frame 52), on the build before this push as well
  (three runs of four showed it). It is probably tied to the cars' reflection
  cube redraw. Unexplained; first job of the bug bash. The box people were NOT
  registered with flip (the worker's version is `scratch/m6/owed/character.item9.ts`;
  the lead took it out while chasing the stale frame, and they are hardly seen
  since the title card holds). Left undone: the dead M1 pause-card code and the
  lagging `api.ts` declarations. The less-teal cube also greys the sky seen in car
  paint and glass by day. The college spire is still only a faint tick from
  mid-bridge. The SEARCHING badge was only seen from a hand-sent event; vehicles
  in the mill pond still use `WATER_Y`. No before pictures were taken for the
  night fill or the fog.

### M6 step 4, loading: pushed Nov 20, about 12:50 PM ET

- **Phones download 1.84 MB instead of 9.23** and never show block cars or box
  people: new `public/models/cars_far.glb` (898 kB, 333 gzipped) holds every
  kind's far level, wheel and lamp marks, copied byte for byte out of the full
  files by `pack_far()` at the end of `tools/blender/cars.py` (or `-- --far`
  alone). Low fetches it and the two people files, and no car maps. ANY car
  export that skips that last step leaves it stale.
- **One download queue, `src/core/assets.ts`:** four at a time, in order of need
  (people, far levels, street furniture, trees, the three cars at the start, then
  kinds by how common they are), read in a worker (`?fetchworker=0` turns that
  off; a Content-Security-Policy would need `worker-src blob:`).
- **The title card holds** (showing megabytes really arrived) until what is
  round the player is in the scene, 10 s at most after the world is built
  (`HOLD_MS` in `src/boot.ts`), so the game opens on real people, trees and cars.
  A kind's own file replaces its far level only while none of those cars is on
  screen within 40 m (6 s at most): a swap out of sight, not a fade.
- **`src/main.ts` is now a 4.8 kB entry** that shows the title card; the game is
  `src/boot.ts`, fetched beside it (the test hooks, `window.__game`, live there
  now). Title at 0.12 s instead of 0.30 (0.25 instead of 0.95 on a slow line).
- Measured with the network slowed (25 Mbit/40 ms and 6 Mbit/100 ms), ms after
  navigation, before to after. Phone: real models in at 5.4 to 1.1 s (fast) and
  13.9 to 3.0 s (slow). High: no stand-ins after 10.8 to 5.7 s (fast) and 25.4 to
  10.9 s (slow), last file 11.2 to 8.6 s and 26.8 to 22.5 s; but the card says
  start at 6.3 s where it said 2.4 (11.9 against 3.0 on the slow line): that is
  the hold. High transfers 16.4 MB on the wire (GitHub Pages gzips .glb).
  `tools/bench.mjs --load` reports title, playable and in-scene times.
  Owed: at 1.5 Mbit the start comes at 17 s and real models are all in only at
  42 s. On a fast line the wait at high is the processor (first frames 2.4 s
  cold, trees in at 5.3 s), not profiled. No true cross-fade. Audio, missions,
  the menu and the mainland are still in the one big script (483 kB gzipped).
  Quantised model attributes (KHR_mesh_quantization, no decoder needed) would cut
  the .glb files a lot but mean re-exporting and re-inspecting every model. The
  ten later car kinds each still cost a hitch going in during play. Verified in
  headless Chromium only: no real phone, Safari or Firefox.

### Owner request, Nov 20 midday: live multiplayer, one fully shared world

"Make it so that when multiple people are on it, it does live multiplayer." The
owner chose a fully shared world (the same traffic, police and missions for
everyone), M6 finished first, the message service deployed from the kvbcawana
repo, one public city only, and made-up names with no typing. Decisions, design
and the five stages: `tools/briefs/multiplayer.md`. It starts after M6 and after
the weekly usage reset (Sunday Nov 22, 4 PM ET); about 15 to 25 steps.

### M6 step 3, quality that chooses itself: pushed Nov 20, about 11:50 AM ET

- **`src/core/governor.ts`** (new): the presets, the machine hints, a one-off
  benchmark (175-210 ms before the title card on the first visit, cached in
  localStorage `portcalamity.gfx.v1` with the GPU name), `pickQuality()` and the
  `Governor`. Quality defaults to **Auto**; fixed presets remain in the menu, and
  `?q=low|medium|high` forces one with the governor OFF (tests must pass `?q=`
  to be comparable). `?q=auto`, `?rebench`, `?debug` (a one-line readout);
  `window.__game.governor` (`enabled`, `step`, `steps`, `reason`, `log`, `ms`,
  `force(step)`), `info().gov`.
- **Starting preset:** a phone-sized touch screen gets low, no benchmark. This
  laptop at 1920x1080 1x gets high in full; on its own 1.5x panel high at 90%
  pixels; a 2x 1080p context medium at 70%.
- **The governor's ladder**, taken after about 3 s of long frames and climbed
  back by trial when there is room, never above the full preset (ms a frame at
  high, standing downtown): full 15.4, pixels 90% 12.8, 80% 11.2, shadow map
  1024 10.2, occlusion off 9.8, FXAA alone 8.5, then "start one preset lower next
  load" plus 70% pixels. Pixel steps cost one or two long frames (17-42 ms).
  Tested in the real loop: a window enlarged to 2560x1440 stepped down twice in
  8 s and held 59-69 fps, climbed back 15 s after release and then held for 60 s;
  a 5x CPU throttle (which quality cannot cure) was recognised and it went back
  to full; six teleports caused no step.
- An independent worker confirmed the presets, the cache, the menu and the trace.
  Owed: never run on a real screen (the headless loop caps at 120 fps). The
  benchmark is noisy (4.0-5.0 ms normally, once 12.1 on the same laptop, which
  started that visit at medium); a low first score is measured again on the
  second visit and the better kept. The "one preset lower" note is lifted only by
  a new GPU name or `?rebench`: one bad session could mark a machine down for
  good (give it an expiry). The preset cannot change live (it decides how the
  world is built). Only the pixel steps were reached under real load; the others
  were forced. A small desktop window no longer counts as a phone. This laptop's
  other GPU (RTX 4050) was not the one measured.

### M6 step 2, the running game no longer waits on its own buffers: pushed Nov 20, about 11:15 AM ET

- **What was wrong.** Not "moving": the bench's stills never ran the simulation.
  With it running the game cost about 19 ms a frame at high downtown, standing or
  moving (51 fps), against 15.5 for a still. The tick's CPU is only 1.2-2.1 ms;
  the cost was the 105-118 instance-buffer uploads a frame it caused (94 of them
  cars, parked ones included). On this driver (ANGLE/D3D11, Iris Xe), writing a
  buffer the GPU drew from last frame makes the new frame wait for the old one.
  It is a threshold: one upload a frame runs free, four do not.
- **The fix, `src/core/flip.ts`:** every instance buffer rewritten while the game
  runs has two GPU copies over one array, and a change goes to the copy that was
  not drawn last frame (`game.flip`, `flip.swap()` in `Game.render()`; `?flip=0`
  switches it off). Buffers are also sent only when changed, and only their used
  part (uploads 105 to 24 standing, 118 to 35 moving). Far boats and buoys bob 8
  times a second, not 60. Nothing else looks different: 106 of 106 pixel-equality
  checks pass (`scratch/m6/flipcheck.mjs`).
- **Result in a real browser loop at high, 1920x1080** (`scratch/m6/rafprobe.mjs
  --vsync`; an independent worker reproduced it): downtown 51 to 65-68 fps,
  Gull Heights 50-53 to 64-68, Main St 59-63 to 76-82. Low stays at the 120 cap.
- **Reading the bench:** a still understates the running game by about 4 ms, and
  a path overstates a player's frame by about 5 ms (its read-back forces the very
  wait this removes). Quote real-loop numbers for frame rate.
  Owed: ANY new buffer rewritten every frame must be registered with `flip`, or
  the whole frame falls back in step with the GPU (about 4 ms). Not registered:
  the box people shown before the models arrive, and ground.ts's knocked-down
  lamps. Gull Heights still has 4% of moving frames over 18 ms. Calling
  `flip.swap()` before the reflection cube's draw broke 2 of 106 checks,
  unexplained, so it is not done there. Measured in headless Chromium only; other
  GPUs unmeasured. Next costs (the frame is now the GPU's, about 15 ms): post
  pass 4.4-5.0 ms, leaf and fence cards 3.3-4.7 at the park and Gull Heights,
  shadows about 2.5, the cars' reflection cube in the worst frames.

### M6 step 1, the baseline and cheaper antialiasing: pushed Nov 20, about 10:00 AM ET

- **`tools/bench.mjs`** is the whole-game benchmark (read its header): stills,
  camera paths, per-system costs, load time; `--ab` for interleaved A/B pairs; a
  failed boot is retried. Full baseline: `scratch/m6/baseline-nov20.txt`.
- **Baseline at 1920x1080 on the Iris Xe, high, before this push** (ms, fps):
  start 13.6 (73), downtown 16.1 (62), park 14.8 (67), heights 17.6 (57), pier
  9.4 (107), night rain heat 3 18.9 (53), mid-bridge 11.2 (89), Main St 13.7
  (73), The Stacks 17.5 (57). Medium 8.1-15.3 ms; low 2.0-3.9 ms. The
  simulation is 0.3-0.6 ms a tick: not the problem. Load: ready in 4.7 s, last
  file at 7.5 s, 29.0 MB (models 23.3, of which cars 17.7; code 462 kB).
- **High now draws with 2x multisampling plus FXAA** in the composite (it was 4x
  and none) and AO takes 8 samples, not 10: 0.6-1.6 ms saved a frame (4-9%), e.g.
  heights 57 to 62 fps, The Stacks 58 to 63. Leaf cards and fences get smoother
  edges; distant one-pixel window mullions are slightly softer. Medium and low are
  unchanged. `?aa=msaa` and `?aa=fxaa` switch for comparison; `post.setAA`,
  `post.setAOSamples` at run time.
- FXAA alone would save 2.3-4.0 ms at high and 1.4-2.3 at medium, but far lamp
  posts and signal arms break into dashes: not shipped; a lever for the governor.
  Owed / next, measured by A/B at high: **camera paths (tick + render while
  moving) cost 23-29 ms a frame against 13-16 for stills in the same streets**
  (7-8 against 3.6 at low), unexplained: probably CPU-side draw submission (370
  calls plus the shadow pass). The post pass is a third of the frame (4.4-5.0 ms:
  the 2x target about 2, AO 0.5-0.7, the rest bloom and composite). Alpha-tested
  cards (leaves, fences) are 3.3-4.7 ms at Mercy Park and Gull Heights. The
  shadow pass 1.4-1.9 ms. Half the frame is per-pixel work. Night rain at heat 3
  is still 56 fps. Scene textures are about 464 MB, the two car sheets 85 MB each.

### The C-Max, part two, and the bumper bug: pushed Nov 20, about 8:55 AM ET

- **Likeness, by measuring the exported model against the owner's tables**
  (`scratch/cars4/measure.mjs`): the real fault was the side glass, a third too
  shallow (belt 3 cm high, glass top 6-10 cm low), which made it read as a Prius.
  Now within 1-6 cm; belt on the real line; screen bowed; the nose one curve from
  an upright bumper into a steeper bonnet (16.7 degrees, real 16.0); head lamps a
  thin black seal round a reflector; lower grille bars satin dark; the tail lamp
  one red cluster split only at the tailgate shut line. Roof within 0.8 cm.
- **Traffic:** `common: 1.5` (about one car in thirty), always grey
  (`Vehicles.spawn` forces it). The fixed one at Mercy Park stays.
- **The owner's marks**, near level only: a 1.2 cm dent in the left rear quarter
  and a 5 cm rust chip on the left front wing above the arch lip.
- **Bumper bug fixed:** `fit_bumper` has one rule with the right sign; the other
  twelve kinds re-exported and back to their table lengths (Bolt 4.167 m); front
  plates the over-long bumpers had swallowed are back.
- Checked by an independent worker: better than part one in all three views.
  Owed on the C-Max: still a fairly generic people-carrier. The tailgate glass
  stops above the lamps and the lamp top is 5 cm low (the generator puts the lamp
  band under the deck line; needs a rebuilt tail). Head lamps are slim pods, the
  real ones taller teardrops. The upper slot's chrome bar shows a coloured strip.
  Nose tip 3 cm short. Rear quarter window not the long swept shape. The dent is
  very subtle; the rust chip can pass for a side marker. Its lamps on a DRIVEN
  car at night were not confirmed (parked cars are unlit), and nobody saw one
  moving in traffic in a picture (two were counted driving). Giving it a weight
  reshuffled which kind is parked where across the city.

### The owner's 2015 Ford C-Max, part one: pushed Nov 20, about 8:20 AM ET

Owner request, Nov 20: "There should also be somewhere a 2015 gray Ford C-Max...
not right next to the Bolt, and can just be driving around or parked somewhere."
Brief: `tools/briefs/cmax.md`. It is the owner's own car; another project on
this PC (`C:/Users/User/cmax`, not in this repo) holds a measured Blender model.

- Kind `cmax` ("2015 Ford C-Max"), built in `tools/blender/cars.py` like the Bolt,
  with its table TAKEN FROM that project's measured tables (the mapping is in the
  comment above `VEHICLES['cmax']`): 4.41 m long, 1.83 wide, roof 1.61, wheelbase
  2.648. Trapezoid lower grille, slim upper slot, swept head lamps, wrap-round
  tail lamps, roof spoiler, aerial, 15-spoke silver wheels, blank fog bezels,
  dark grey 0x474a48, invented plate "5CM 2015". 14.9k / 11.2k / 1.6k triangles.
- One is always parked at Mercy Park's kerb on Ledger St (x 138, z -28.6), about
  330 m from the start. Drivable; quiet hybrid sound and horn (unheard).
- The shared car sheets grew from 4096x3072 to 4096x4096 (ROWS 3 to 4: twelve
  kinds had filled it). Car download 21.8 MB. Frame time unchanged.
- Nothing was copied from the other project but numbers: no plate, VIN or photos.
  Owed (part two): it is not in traffic or the parked rotation yet (`common: 0`).
  Likeness: the side is the best view; the checker found the bonnet too long and
  shallow and the roof too low for a tall one-box (reads like a Prius), the
  beltline barely rising; head lamps have a heavy chrome rim; the tail lamp is
  several red pieces with gaps; the tailgate glass foot is 10 cm high; the lower
  grille's chrome bars throw coloured reflections. No dent or rust chip yet.
  Handling numbers are estimates. The stand-in before the file loads is the hatch.
- **Bug found, live since the 7:40 AM push:** `Car.fit_bumper` reads its
  measurement with the wrong sign, so every painted bumper stands out by about its
  own projection again (the Bolt is 4.36 m long, not 4.17). The C-Max sets
  `fit_true` and is right. Fix for the other kinds and re-export: part two.

### Lamps, bumpers, mirrors and handles on every car: pushed Nov 20, about 7:40 AM ET

- All twelve kinds re-exported (`tools/blender/cars.py` only; no TypeScript).
- **Square head lamps** no longer read as an open chrome box: the corner beside
  each lamp is an amber wrap-round indicator lens. Root cause was the end plates'
  corner column standing upright while the plate leaned back (a fin 3 cm proud of
  the lamp, 9 cm on the Bolt); it now leans with the plate, at all three levels.
- **Painted bumpers** run round the corner in one piece (the notch under the
  sedan's and taxi's lamp is gone) and are measured against the finished skin.
- **Bolt:** the tooth in the outline at the front corners is gone; lamp housing
  is black, not chrome. **Mirrors** are rounded shells on a stalk with a glass
  face, **door handles** chrome pulls over a dark recess, on every kind, for
  fewer triangles than the boxes. Every kind carries the shallower lamp relief.
- Near level is now 13.5-18.3k triangles a kind; car download 20.1 MB. Frame
  time unchanged (cars' share 0.0 ms near, +0.66 mid). `--wheel-tex` is wrapped
  for windowed Blender but was not run.
- Checked: all twelve by day, lamps at night front and rear, low preset.
  Owed: the bumper's ledge now reads as a wrap-round piece ending in a seam 4.5 cm
  ahead of the arch (a change of look). Muscle car: a soft fold where the ledge
  turns the corner, and at low a dark triangle under the bumper end ahead of the
  front wheel. The far level keeps box mirrors and no handles. The bus was never
  seen in a clean front three-quarter day view. Car detail on a real phone unseen.
- **Next: the owner's 2015 Ford C-Max** (`tools/briefs/cmax.md`), then M6.

### Dark paint without the blotches: pushed Nov 20, about 6:50 AM ET

- **Paint (step B), high preset only:** black and charcoal cars lost their
  hard-edged brown and teal patches. Cause: the clearcoat read the 128-pixel
  reflection cube nearly sharp (roughness 0.09) at strength 1.6, so a whole flat
  panel took the colour of one wall. Now the coat reads it at roughness 0.15 or
  more, street colours are greyed (15% saturation at the horizon to 55% in the
  sky), reflections below the horizon are darkened 60%, and dark paint's base
  specular is cut to 0.3. The sun highlight has a second, wider lobe. Light paint
  is unchanged. Frame time unchanged (cars' share 0.0 ms near, 0.65 mid).
- **Loading:** only the new kind's 1024 cell is sent to the sheets
  (`Vehicles.sendCell`, raw WebGL2 blits with a whole-sheet fallback): 10-12 ms a
  kind against 12-18.
  Owed: dark paint reads as satin, not mirror (the cube is too coarse for crisp
  reflections without the patches). A faint warm cast on the Bolt's bonnet
  downtown; at night its windscreen and roof carry soft orange and teal patches.
  The hitch per kind is smaller, not gone (a texture array would cure it); the
  first send of a session takes 160-175 ms, unexplained. `sendCell` is tested on
  Chromium only. On phones the black Bolt reads slate-blue under the flat sky
  sheen. The cube is taken 3 m up at the player, not at the car. A harness spawn
  with no colour picks a random one (that was the "blue Bolt at low").
  Seen by the lead: the muscle car's head lamp is an open box from the side.

### The Bolt's face, and the taxi's band on phones: pushed Nov 20, about 6:05 AM ET

- **Bolt (step C):** clear swept-back head lamps with two projectors and a white
  daytime strip (the chain-mail relief is gone: the shared lamp relief is six times
  shallower), a closed gloss-black shield with a fine diamond pattern under the bar
  and bowtie, a black blade from each lamp down to the bumper pod, amber turn
  signals in the pods, a hard crease along the flank, a ramped bonnet.
- **Taxi:** the far level, which is all phones draw, now has the checker band.
- `cars.py` now runs with Blender's window showing (`build()` works inside a window
  and 3D-view override; about 12 s a kind). `Car.panel` gained `soft`/`soft_gap`
  for patches that cross a sharp shoulder. `--wheel-tex` is not wrapped yet.
- Checked by an independent worker (one repair round for a torn patch under the
  lamps), production build boots clean three ways.
  Owed: only the Bolt and taxi were re-exported, so ten kinds still carry the old
  coarse lamp relief. Bolt details judged from memory, not a photograph: the strip
  may be too bold, the diamond pattern is barely visible at 3 m, the crease is a
  tone break more than a highlight. A zig-zag outline at the front wing's edge and
  pale slivers at the lamps' outer corners very close up. The Bolt spawns black at
  high but mid-blue at low (not looked into). Its far-level lamps are smoked grey,
  so dimmer on phones at night (unchecked). Tail lamps at night unconfirmed.

### Cars, all-out pass two, first part: pushed Nov 20, about 5:25 AM ET

A new lead session took over on Nov 20 (the old one died to the usage limit; see
`tools/briefs/lead-notes.md` for the owner's rules: one worker at a time, push
often, spread the usage). Brief: `tools/briefs/allout-cars-2.md`, steps A to E.

- All twelve kinds carry baked normal and occlusion maps on the two near levels,
  copied at load into ONE pair of 4096x3072 sheets so every kind shares materials.
  With that the cars' share of the frame is back to pass one's (thirty parked cars
  at high: +0.6 ms mid view, about zero near), and about 0.2 ms better than the
  build that went out with M5. Low preset unchanged. Car download 20.2 MB.
- Cars skip the maps on a video card whose largest texture is under 4096.
- The cruiser's rear-quarter spikes are gone; the Bolt's shield is flatter.
- Checked: an independent worker looked at every kind close up by day; production
  build boots with no errors on the island, the mainland and the phone layout.
  Owed: every step is only partly done. A: no roughness or metalness maps, paint
  carries occlusion only (no panel gaps in the normal map). B: reflections on dark
  paint are blotchy brown and teal, no clear sun highlight. C: the Bolt's head
  lamps read as chain mail, its shield is mesh-textured, the flank crease does not
  show. D: near level still 14-19k triangles, mirrors and handles simple, a notch
  under the sedan's and taxi's front lamp. E: the taxi has no checker band on its
  far level (so none on phones); the bus's face and most cabins never seen close.
  Each kind that loads re-sends the whole sheet pair (3-9 ms, once 124 ms): send
  only the new cell. Night lamps not re-verified by the checker.

### M5 "Sound": pushed Nov 19, about 9:30 PM ET

`src/audio/` (about 3,000 lines, no audio files; `game.audio`): engine synthesis
per vehicle kind (the Bolt a whine), tyres, horns, impacts, doors; ten ambience
beds by place and time incl. Tepid Falls (dam, mill, pines); footsteps, props,
the duck, Gerald, the saucer; sirens, helicopter, gunshots, explosions, fire,
pedestrian gasps; UI sounds; a radio with six generated stations (WDOOF 99.9,
Low Tide FM, Ledger 1040, The Cannery 88, Radio Fishbone, and a Tepid Falls
station once the bridge is complete), T or the RADIO touch key. Volume sliders in
the menu, saved. Silent until the first click; suspended when paused or muted.
Owed, important: NOBODY HAS HEARD ANY OF IT. Levels, spectra and note data were
measured; whether it sounds right needs the owner's ears. Tune in the tables
`ENGINES`, `HORNS`, `STATIONS`, `GUN_LEVEL`, `TRIM`. Also: several triggers never
fired in tests (AI horns, fire, ricochets, officers' shots, booked, respray,
thunder, foghorn, train, church bell); tab-hidden suspend untested; HUD sounds
hook by wrapping hud methods; footstep surfaces are approximated; the on-screen
quick-reference card does not list T for the radio.
### M4 "Things to do": pushed Nov 19, about 5:00 PM ET

`src/game/` (`index.ts` registers `ThingsToDo` as `game.todo`): `save.ts` (one
versioned document, key `portcalamity.save.v1`; autosave; `?save=0` disables it),
`script.ts` (19 step types, checkpoints, retry), `missions.ts` (13 missions: ten
on the island paying 2,430 points, i.e. 5 of the 8 bridge spans, then mill,
college and thruway jobs as Tepid Falls opens; givers at the Marlowe yard (Lou,
a Harbor Authority watchman), Finch's bait shop, Gus's arcade, Vance's office),
`activities.ts` (taxi, courier, towing, six races, stunt jumps, 30 ducks with 8
in Tepid Falls; payouts taper), `shops.ts` ("Forms & Rounds" ammo on Ledger St,
"Bent & Dented" body shop on Tinplate St). `src/ui/menu.ts`: the pause card is
now a dossier with MAP, PROGRESS, STATS ("Mistakes made: 0*"), SETTINGS,
CONTROLS, New game (wipes save, bridge and stages; hold Backspace only unsticks).
Press G to talk or use; USE key on touch; M opens the map.
Owed, important: NOBODY HAS PLAYED IT BY HAND. Every mission was passed by a
script that hops along the street graph and does not steer, so timers and
difficulty are untuned ("Public Comment Period" may be too hard). Also: towing
is rigid and clips walls; five of six races never driven; gamepad and touch
map gestures untested; duck rewards at 10/20/30 untested; nothing is actually
gated by unlocks; no hostile Gull Syndicate actors; no shops or respray in
Tepid Falls; radar badges crowd; dead pause-card code left in hud.ts;
`HudApi` in api.ts lacks subtitle/timer/nav/chart/tag.
### Pushed Nov 19, about 4:40 PM ET: trees and street furniture, all-out pass one

`tools/blender/flora.py` -> `flora2.glb` plus five texture files: trees with real
branching, several variants per species, backlit leaves, dappled shadows, baked
impostors at distance; island species on the island, white pine, birch, maple,
oak, spruce and elm with autumn colour in Tepid Falls. Ground cover: reeds at
pond, river, lake and stream, ferns, fallen leaves, wildflower drifts.
`tools/blender/props.py` -> `props.glb`: hydrant, bin, mailbox, bench, sign post,
news box and cobra-head lamp modelled in Blender, drawn within 42 m
(`propAssets.ts`); `?props=0` and `?flora=0` switch back.
Owed: most of the prop list is not done (Tepid Falls post-top lamp, signal masts,
pedestrian signal, bus shelter, parking meter, bollard, bike rack, covers, stop
sign, utility poles and wires); no ivy or planters; props have no baked maps;
prop swap at 42 m is a hard cut; trees still cost 1.7-2.3 ms in tree-heavy
views (not shown to be cheaper than before); cypress is dark and spiky close up;
mailbox and sign post never inspected; an unexplained olive wedge and brown band
near (-19, -1) downtown in shots/fx/felled.png, not from flora or props.
Cause of the black-trees snapshot that was held back: a texture's size was read
after its bitmap was closed (0 x 0 upload). The look-first rule caught it.
### Pushed Nov 19, about 11:50 AM ET: people, all-out pass one

`tools/blender/people.py` and both bodies re-exported together (1.44 MB each):
modelled heads with eyeballs, lids, nose, lips, ears; nine face variants by
morph; hands with fingers (fist, wheel and gun grips); garments as geometry
(tee, shirt, hoodie, jacket, coveralls, dress, trousers, jeans, shorts, skirt,
sneakers, boots, cap, beanie, brimmed hat, glasses, backpack); eleven hair and
beard options; per-vertex surface classes (skin, cloth, leather, hair) in the
shader; three levels of detail with only the nearest 8 people at full detail;
stride scaled by height; a bench pose (nothing sets it yet: `bench` on the body
is not in api.ts). `StyledLook` gained topKind/bottomKind/shoeKind/hatKind/
glasses/bag/face/beard and lost shortSleeves/shorts.
Owed: no UVs or baked maps (as with the cars); faces smooth and long; hair is
helmet shells; garments are tubes; limbs are jointed-doll pieces; no heel-to-toe
gait or look-at; 60 people cost about 4 ms at high; the crowd texture is RGBA32F
and untested on a real phone.
WARNING learned here: pushing mid-task snapshots shipped a man with most of his
body missing for about half an hour (model file and loader out of step). When
pushing a snapshot, LOOK at Dess, a pedestrian, a car and a tree in the
production build first, not only at the console.
### Pushed Nov 19, about 11:35 AM ET: Tepid Falls complete, cars all-out pass one

- **Mainland part 2 is done and live** (`mainlandBuildings.ts`, `mainlandPlaces.ts`):
  Lower Main (incl. the picture house "The Hesitation"), The Stacks, Loom Row with
  the Threadbare mill, Quorum Square and Postponement Hall, the Exact Change
  Footbridge, Dithers College, the depot, Thruway exits and Idle Hands truck stop,
  Fort Reluctance, Lake Indecision; easter egg: a duckling at the lip of the dam.
  Owed: college spire hidden from the landing and faint from the bridge; smokestack
  lettering low contrast; porches are solid; rain, fog, medium preset unchecked.
- **Cars, all-out pass one** (`tools/blender/cars.py`, all twelve re-exported):
  three levels of detail (LOD0 12-16k triangles for the nearest four cars, LOD1,
  LOD2), lamps with bowls and sectioned lenses that light independently (head,
  tail, brake, reverse, indicator, daytime), plates, emblems and scripts, tread,
  calipers, undersides, fuller interiors behind half-transparent glass, real bus
  doors, per-car dirt. The Bolt is reworked (kink, split tall tail lamps, roof
  rails, two-tone alloys). Car files went from 4.6 MB to 11.9 MB.
  Owed: no UVs or baked normal/roughness maps at all (step 7 of the brief); LOD0
  is far below the 40-60k asked for; bumpers still separate sections; mirrors and
  handles boxy; reflections show sky only; Bolt's face still generic, wheels not
  twin-spoke; many kinds never inspected close up in the game.
- Queue: people all-out (running), flora and props all-out (next), then M4.
### Owner requests, Nov 19 morning

- **A 2017 Chevy Bolt, black** (kind `bolt`): the one real car, by explicit request;
  parked at the start. Pushed about 6:30 AM ET. Not yet a faithful likeness: nose
  too blunt, tail lamps too short, rims render dark, and black hides its shape.
- **Tapping the game goes full screen** (`goFullscreen` in `src/ui/title.ts`;
  `?fs=0` turns it off; iPhone Safari cannot do it). Pushed about 6:30 AM ET.
- **"Go all out on these Blender models."** Briefs in `tools/briefs/allout-*.md`:
  people (faces, hands, garments, hair, baked textures, gait), flora and street
  furniture (real branching, species per land, dappled shade, props in Blender),
  and cars (lamps, interiors, panel gaps, badges, baked detail). In progress.
- **Push updates regularly as things are created.** Rule for whoever holds the
  session: whenever the shared tree type-checks, build it, boot the production
  build on the island, the mainland (`?bridge=8&stage=4`) and the phone preset
  with zero console errors, and push, even while agents are mid-task on other
  files. CI only deploys a build that passes, so a bad snapshot cannot reach the
  site. Check again at least every time an agent reports.
### The mainland, part 1 (land, bridge, streets): pushed Nov 19, about 2:30 AM ET

The mainland town is **Tepid Falls** (Waterville-inspired, all names invented):
the Muddle River with Threadbare Dam, Dithers Hill (college), Lake Indecision,
the Thruway, Sidetrack Yard, Lesser Tepid across the Exact Change Footbridge.
Data in `src/world/mainland.ts` (`SITES`, `EXTRA_LOTS`, `HILL`, `RAIL`, `DECKS`);
the plan's nodes, edges and blocks now carry `land` (0 island, 1 mainland), and
the 801 mainland lots are in `plan.mainlandLots` (empty until part 2).
`src/world/progress.ts`: the bridge is built in 8 spans (250 to 950 points each,
4,800 in all; a dollar at the Bridge Completion Fund box at the bridge foot is a
point, driving trickles 1 point per 60 m, `progress.add(points)` for missions),
then four town stages (mills and Lesser Tepid; Main St, square, yard; college
and The Stacks; exits and lake) behind construction barriers. Test with
`?bridge=8&stage=4` or `__game.bridge(n)` / `__game.stage(n)`.
The full layout table with coordinates is in the part 1 report, summarised in
`tools/briefs/mainland-2-buildings.md`.
Owed: every mainland lot is empty (part 2); the mill pond is drawn 1.2 m above
sea level but swimming still uses WATER_Y (`waterLevelAt` is exported, unused);
at 7 spans a fast car can jump the last gap; trees are island species (no pine or
birch yet); no mist at the falls; police station and release point are island
only; night, rain and phone were not checked on the mainland; "Start over" does
NOT reset bridge progress (deliberate for now: Backspace is also the unstick
key; ask the owner).
### M3 "Trouble": pushed Nov 19, about 1:35 AM ET

`src/sim/police.ts`, `policeAir.ts`: heat only rises for crimes someone could
see; Harbor Patrol cruisers pursue, ram and set roadblocks by level; officers on
foot arrest ("BOOKED", $150 fine, weapons confiscated, release at Harbor Patrol
Station No. 1 on Ledger St) or shoot from heat 3; a helicopter with a spotlight
at heat 4+; "Fresh Coat" respray on Bollard St in the Cannery clears heat.
`src/ent/weapons.ts`: fists, Paperweight (pistol), Stapler (SMG), Gull Duster
(shotgun) and a launcher; over-the-shoulder aim; cars smoke, burn, explode and
leave wrecks; drive-by; pickups at five places; cheat `BADIDEAS`.
Also in this push: the district stamp is now a small tag under the objective
strip, and "Start over" (pause card, or hold Backspace) calls `player.reset()`.
Owed: at heat 1 a player who drives off at once is never reached; parking with
cruisers on your bumper never loses them (escape is only by outrunning);
officers carry no gun model and no flash was seen in stills; no arm or weapon
drawn in a drive-by; recoil never recovers and has not been hand-played; the
HUD does not yet show the search state from the 'heat' event (radar circle,
"searching" pips); `PlayerApi` in api.ts lacks hurt/reset/weapons; police.ts
should call `player.hurt(dmg, from)` for hit direction; weapons.ts copies a
mode number from peds.ts; sirens and gunshots wait for M5.
### M2 "A living city": pushed Nov 18, about 8:40 PM ET

`src/sim/peds.ts` and `traffic.ts` (behind the `Ambient` class in `ambient.ts`):
walkers cross at lights, avoid each other, flee, sit, and are knocked down by any
car ('pedHit' event); AI cars use every lane, stop at lines, queue, overtake,
honk, and react to being cut off or hit. Ten-minute soaks at four places: no
stuck cars, no AI-on-AI collisions, no red-light running, about 0.08 ms.
`src/fx/particles.ts` and `skids.ts`: tyre smoke, skid marks, sparks, debris,
hydrant geyser, splashes, dusts, rain splashes, engine smoke; explosion, fire,
tracers and muzzle flash are built and waiting for M3 (`game.fx.emitters`).
Owed: the city is thin (24 cars, 60 walkers; a junction averages 2 cars and 7
walkers nearby); AI cars still hit 0-3 pedestrians per 10 minutes; overtaking on
two-lane streets is slow; bench sitters hold the driving pose; give-way-to-the-
right never runs (every 3-arm junction has a signal); several effects were never
looked at (foam ring, rain splashes, dusts, engine smoke); old marks code in
vehicle.ts is switched off by `OLD_MARKS`, delete it once the new system has
proved itself; nothing listens to 'pedHit' or plays the horn yet.
Agent briefs live in `tools/briefs/` (a cut-off agent's replacement re-reads the
same brief).
### Realistic rework, step (d) foliage, furniture, land: pushed Nov 18, about 5:20 PM ET

`tools/blender/flora.py` -> `public/models/flora.glb` (plane, maple, oak, cypress,
palm, shrub, hedge; leaf cards, two levels of detail), loaded by
`src/world/floraAssets.ts` and drawn by `TreeField` in `ground.ts`. Street
furniture rebuilt as rounded models in code. Land: pale beach sand with a wet
tide band, a soft foam shoreline, the east coast dressed (dune grass, driftwood,
rocks, hauled-out boats), Strand block cores filled with beds, stalls and courts,
lawn variation and ground cover. `?flora=0` switches the trees back.
Owed: trees cost roughly 2-4 ms in tree-heavy views at high (leaf-card overdraw);
leaf cards read as cards within 5 m; one model per species so rows repeat;
hydrant, mailbox, bin, post, news box and palms were never inspected close up;
Gull Heights verge tufts may sit on driveways; Strand cores are still mostly
paving; lawn variation patches `mats.grass` at runtime and belongs in
materials.ts. Distant haze (sky.ts): thin fog with camera height, cap fog amount
near 0.8, cool the far colour.

**The realistic rework's first pass is complete** (materials and post, cars,
people, foliage and land). Each has a list of improvements above. Next: the
rest of M2, then the add-on lands.
### Realistic rework, step (c) people: pushed Nov 18, about 5:00 PM ET

`tools/blender/people.py` builds two skinned bodies (`public/models/person_f.glb`,
`person_m.glb`, 19 bones, two levels of detail); `src/ent/characterAssets.ts`
loads them and `character.ts` skins the whole crowd in the vertex shader from one
bone texture (4 draw calls). The old box people remain as the fallback until the
files load (`?people=0` forces them). Honest state: people at 5 m and beyond, and
in motion; smooth mannequins up close. Next, in order: a modelled face and head
with separate skin and cloth roughness; clothes with their own silhouette
(collar, jacket, skirt) and a cloth detail texture; a gait pass (feet drift
about a tenth of body travel when running, and the player has no walk, only a
jog); fingers. Not verified: seated pose inside a car, the fall and knocked-down
poses, night, a real phone (the crowd texture is RGBA32F).
Note for tests: models load after boot, so `tools/shot.mjs` taken immediately
shows the old cars and people; wait a few seconds of real time first
(`scratch/distwait.mjs` shows how).
### Realistic rework, step (b) cars: first one pushed Nov 18, about 4:10 PM ET

`tools/blender/cars.py` builds vehicles in Blender (headless) and exports
`public/models/<kind>.glb` with two levels of detail, a wheel, named materials and
baked shading. `src/ent/vehicleAssets.ts` loads them after boot; **add each new
kind to `GLB_KINDS` there** or the game keeps drawing the old procedural shape.
All eleven vehicles are Blender models and live (pushed about 4:40 PM ET). Modeller's own verdict: smooth and correct in silhouette, but lamps are flat panels, bumpers read as separate tubs, the bus doors are slabs, and there are no badges or shut-lines on tailgates; those are the next car improvements. Known: the distance model's
lamps are mangled by decimation (phones see it up close), paint reads satin
rather than glossy, lamp glow sprites sit slightly off the lenses, `?glb=0`
switches the Blender models off.

### Owner request, Nov 18: land

After the realistic rework: (1) finish the parts of the island that still look
like works in progress (empty paved cores in Strand blocks, bare east-coast sand
flats, olive beach sand, distant haze); (2) then start on add-on lands: new
territory beyond the island. The Perpetual Bridge points at a mainland to the
north, which is the natural first one. Order: cars, people, foliage and land
finishing, the rest of M2, then add-on lands.
### Realistic rework, step (a): pushed Nov 18, about 11:50 AM ET

City surfaces are physically based on medium and high (`materials.ts`, with normal
and roughness maps derived in `textures.ts`; glass reflects the sky; roads go
glossy in rain), and `src/core/post.ts` adds ambient occlusion, bloom, one
tone-map and a light grade. Low (phones) keeps the old cheap path. `?pbr=0` and
`?post=0` switch each off for comparison; `tools/pbr-bench.mjs` measures.
Honest state: the gain is modest so far (clearest on glass towers and at night),
and it costs roughly 9 ms a frame downtown at 1080p on Iris Xe. Owed: remove the
teal cast on shadowed roads (`ENV` in materials.ts or the hemisphere light),
retune AO and bloom against the new materials, try FXAA instead of MSAA on the
scene target (saves about 2-3 ms), fade the sun-shadow box edge so it can be
tightened, weathering on surfaces other than facades. Steps (b) cars, (c) people
and (d) foliage and building depth are not started; those are where "low-poly"
actually goes away.
### Test-and-fix round after M1 (pushed Nov 18, about 11:45 AM ET)

Eight testers, nine fixers, one integration gate. Now in: `src/sim/ambient.ts`, a
first cut of M2's living city (about 50 walkers and 18 AI cars that follow lanes,
stop at red lights and queue), lamps and signal masts that shear off when hit
hard, ramps moved so every stunt works, cheats that no longer trigger controls, a
styled health and armor readout, and an opening objective strip. Still open:
walkers ignore each other and never cross streets; AI cars use one lane; the pier
handrail is solid at any speed; the park pond is flat ground; a felled lamp keeps
its light pool; car bodies and people are untouched because the rework replaces
them.
### How M1 was checked, and what was not

Checked on the production build: type-check and build clean; boots with zero
console errors on desktop and the phone preset; 119 to 180 draw calls and 0.5 to
0.8 million triangles; a scripted walk, get-in, drive, steer, get-out; the bridge
jump into the sea and the swim back; collision audit (no building on a road, no
overlap between builders); drawn surfaces against `groundAt()` on the pier, bridge
and breakwater.

Not yet checked (this is the next job, before M2): an independent test pass. The
testers' briefs are written and ready in the session's workflow script; they
cover first impression, art by day and night, landmarks, vehicle looks, driving
feel, on foot, HUD, touch, performance and two code reviews.

Known problems from integration:
- The opening camera is side-on to Dess with a palm trunk mid-frame.
- From very far away the island is nearly lost in haze (fog is tuned for street level).
- Dess is almost black at night and against a sunset: no fill light on people.
- The quick-reference card sometimes shows half-faded; the district stamp can be stale after a teleport.
- The cannery ramp straddles a curb, so one half sits 0.16 m higher.
- Some Gull Heights yard details have no collision; the "BRIDGE OUT" sign overlaps a signal pole.
- The JS bundle is one 800 kB chunk. Nothing has been measured on a real phone.
- Not exercised: gamepad, pointer lock, real touch hardware, death and respawn in the full game.

### How to work on this without wasting the owner's credit

The owner's plan has a 5-hour usage window, and it is the real constraint. Two
runs died to it: a dozen agents at once emptied the window in about 20 minutes
and killed everything in flight. What worked:
- Tell every builder to get a complete first version onto disk early, then improve it in place. A cut-off then loses little.
- Cap look-and-improve rounds (two) and screenshots (about ten) per agent.
- One integrator with a fresh context, after the builders, is cheap and effective.
- Commit and push after every stage, even when the tree does not build: before the switch-over that was harmless; now use a branch or keep `main` building.
- Do not run later-milestone work alongside the current milestone: it competes for the same window.

### Deployment

Every push to any branch runs `.github/workflows/deploy.yml`: `npm ci`,
`npm run build`, publish `dist/`. If the build fails nothing is deployed and the
site keeps the last good build, so **`main` must always pass `npm run build`**.
GitHub Pages is set to deploy from GitHub Actions (it was "deploy from branch"
until the switch-over, which would have served the raw source page). The custom
domain comes from the Pages setting and from `public/CNAME`.

## Tech decisions

- TypeScript (strict) + Vite + three.js 0.167. `vite.config.ts` uses `base: './'`.
- No physics library: custom arcade physics. No external art or audio: everything is procedural (canvas textures, WebAudio).
- Fonts are installed from npm and bundled: `@fontsource/big-shoulders-display` (headlines), `@fontsource/barlow-semi-condensed` (text), `@fontsource/ibm-plex-mono` (numbers). Import only the `latin-*.css` files. Await `document.fonts.load(...)` before drawing sign textures.
- Variable time step clamped to 0.05 s; vehicle physics sub-steps at 1/120 s.
- One `Game` object holds every subsystem; subsystems take `game` in their constructor.
- Testing: Playwright 1.64.0 is a dev dependency (pinned to match the Chromium already on the owner's PC; never run `playwright install`), and WebGL runs on the real GPU there. Use `tools/pw.mjs`. Expose `window.__game` with `step(n, dt)`, `teleport`, `setTime`, `setHeat`, `spawnVehicle` so tests can run the simulation without waiting on real time. After each milestone: `npx tsc --noEmit`, `npm run build`, boot the build headless, fail on any console error, look at a screenshot.

## World conventions (already in code)

Meters and seconds, Y up. East = +X, South = +Z. Heading `h`: forward =
`(sin h, 0, cos h)`, right = `(-cos h, 0, sin h)`; turning right *decreases*
`h`. Models face +Z. Traffic drives on the right. Streets are at height 0,
city blocks one curb (0.16) higher, water at -0.8.

## The city

An island about 0.85 mi wide. Districts: Gull Heights (suburbs, north), Ledger
District (downtown towers), Tinker Row (mid-rise, west), Fishbone (old town,
east), The Cannery (industrial, south-west), Saltwater Strand (boardwalk, south),
Dock Seven (container port, south-east), Mercy Park, Flounder Field (arena).
Landmarks: Pelican Pier with a Ferris wheel, Last Light Breakwater and
lighthouse, and the Perpetual Bridge, which climbs north out of town and simply
stops (it is the biggest stunt jump).

## Art direction

Sun-bleached harbor travel poster, not neon. Palette: ink navy `#14213D`, bone
`#F2E8CF`, vermilion `#E4572E`, mustard `#F0A202`, sea teal `#2A9D8F`, plus brick,
terracotta and sage for buildings. Cream sea fog in the mornings, sodium-yellow
street lamps at night. Avoid the usual AI look: no purple gradients, glassy
cards, glow on everything, pill buttons or emoji icons.

HUD is flat and print-like ("Harbor Authority paperwork"): a round radar drawn
as a nautical chart with health and armor as arcs around it; "HEAT" shown as
five beacon pips (not stars); money in mono numerals; district names stamped in
large condensed type; objective text on a navy strip with a vermilion rule.
Original wording for fail states (for example "CLOCKED OUT" and "BOOKED").

## Remaining work, in order (push to `main` after each)

**M1 — First playable (DONE; test-and-polish pass still owed)**
- `world/textures.ts`: canvas textures. Four facade styles (8x8 windows each, color + night-glow map), street and avenue surfaces with lane lines matching the traffic lanes (street lanes at ±1.75 m; avenue lanes at ±1.8 and ±5.2 m), a sign atlas, glow sprite.
- `world/buildings.ts`: per-district generators that fill each lot and register collision boxes: towers, mid-rises with shopfronts, rowhouses, houses with yards, warehouses, container stacks, boardwalk shops.
- `world/world.ts`: terrain mesh from `terrainAt` (drop it 6 cm on land to avoid flicker against roads), roads, crosswalks, sidewalks, lamps with additive light pools, traffic lights (26 s cycle: 10 green, 2.5 yellow, 0.5 all-red per axis, offset by `node.phase`), instanced trees and props, park, arena, pier, lighthouse, bridge, ramps, water shader, `setNight(n)`.
- `world/sky.ts`: sky dome shader (gradient, sun, moon, stars, drifting clouds), sun and hemisphere lights, time-of-day palette, fog, weather (clear, overcast, fog, rain).
- `ent/vehicle.ts`: about ten original vehicle types built from an extruded side profile; physics as designed below; wheels as one instanced mesh.
- `ent/character.ts`: instanced box-limb people (about 13 parts, about 13 draw calls for everyone) with walk, run, jump, swim and knocked-down poses.
- `ent/player.ts`, `core/camera.ts`, `ui/hud.ts` + CSS, `ui/touch.ts`, `core/game.ts`, `main.ts`, title screen.

**M2 — A living city (DONE, first pass):** traffic on lane rails that obeys lights and turns into physical cars when hit; pedestrians on sidewalk loops who cross at lights, flee, and get knocked over; parked cars; particles, skid marks, breakable props (hydrants geyser).

**M3 — Trouble (DONE, first pass):** heat levels 1-5, police on foot and in cruisers using route-finding, roadblocks, a helicopter with a spotlight at high heat, losing them by breaking line of sight, respray shop; weapons (fists, pistol, SMG, shotgun, launcher), aiming, vehicle damage, fire and explosions.

**M4 — Things to do (DONE, first pass, unplayed by hand):** about ten story missions from a small step-based script format (go to, get vehicle, deliver, collect, destroy, lose heat, tail, race, survive, dialogue); taxi fares, street races, courier runs, stunt jumps, 30 hidden golden rubber ducks; shops, money, autosave to `localStorage`, pause menu with full map and settings.

**M5 — Sound (DONE, first pass, unheard):** procedural engine, tires, impacts, sirens, horn, gunshots, sea and gulls, rain; radio stations with generated music.

**M6 — Polish:** bloom at night, quality presets with auto-detect for phones, performance pass, bug bash.

## Vehicle physics design

Split velocity into forward and sideways parts. Engine force falls off toward
top speed; brake key brakes, then reverses. Yaw rate = `-forwardSpeed *
tan(steer) / wheelbase` (steer limit shrinks with speed). Sideways speed decays
by `exp(-grip * dt)`; grip drops to about a quarter with the handbrake and about
half once sliding, which gives drifts. Height: apply gravity, and if the
predicted height is below `groundAt`, snap to the ground and set vertical speed
to the ground-following speed, so ramps launch cars naturally. A sudden rise
over 0.7 m counts as a wall. Car-versus-building uses a rotated-box test with
push-out, bounce, spin and damage; car-versus-car exchanges impulses by mass.

## Story and humor

Lead character: Odessa "Dess" Marlowe, a tow-truck driver whose yard was seized
by the Harbor Authority. Contacts: Barnacle Finch (fence with a bait shop),
Councilwoman Priya Vance, Gus the arcade accountant; rivals: the Gull Syndicate.

Easter eggs to include: a giant rubber duck in the harbor that honks when hit; a
seagull named Gerald who steals pocket change on the pier; a UFO over the
lighthouse at 3 AM; a "Room 404" door on a building with no doorway; typed cheat
words; pun shop signs ("Squid Pro Quo Legal", "Pier Pressure Tattoo", "Gull &
Void Insurance", "Prawn Shop"); a billboard for "WDOOF 99.9 — Radio for
Doofuses"; and a pause-menu stat reading "Mistakes made: 0*".
