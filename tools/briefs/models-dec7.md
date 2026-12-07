# Models, Dec 7 2026: lighter building files, checked exports

The owner's request (Dec 7): measure every model file, check each against the glTF rules, add that check to the
model scripts, shrink the four biggest building files, make sure the far-away versions earn their keep, and finish
any SpeedScan / plaza-tree art still left. Run on the owner's laptop, one unit at a time, builder + checker
(tools/lead/game-unit.workflow.js), lead pushes between units.

## Why

The game downloads 45 .glb files, 76 MB in all. The four biggest are building kits loaded on high and medium:
riverfront.glb 7.7 MB, civic.glb 7.1, mainst.glb 6.9, houses.glb 5.9 (civic_hero.glb 4.3, casino_kit.glb 3.7 next).
Since the baked paint sheets (Dec 4), high quality takes about 6 s longer to load on a slow phone connection.
Smaller files mean faster loading for everyone on gta.doofus.live.

## Owner decisions for this job

1. Builder + checker for every unit (this file's routine), Dec 7.
2. **Small visible changes close up are allowed** for bigger savings: slightly simpler window frames, trims and
   ledges on the near level (_0). The street level (_1) and far level (_2) must still read the same from the
   street, the night windows must still light, and outlines must not change. No change a player would call
   broken: holes, missing walls, z-fighting, flicker, wrong colours, things floating.

## Rules that matter for models

- **Every .glb in public/models is written by a script in tools/blender/** (buildings.py, houses.py, civic_hero.py,
  casino.py, ...). Never edit a .glb by hand or save one from an interactive Blender session: change the SCRIPT,
  re-run it, and commit the script and its new output together. Otherwise the next export silently undoes the work.
- Run a script exactly as its header says, with Blender's window showing, never `--background`/`-b`, and with
  `--factory-startup` (so add-ons stay out of the build). Blender 5.2 is
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe". Check no window you started is left open at the end.
- Battery before each Blender run: `(Get-CimInstance Win32_Battery).EstimatedChargeRemaining`; at 20 or below,
  start nothing heavy and wait (sleeps of at most 5 minutes) until 80.
- Keep each script's contract with its loader (the header of each script names the src/world/*Assets.ts file:
  mesh names, vertex-colour alpha meanings, level-of-detail names, META printed at the end). If META changes, update
  the loader's DESIGNS in the same unit.
- `paintbake.mjs` must be re-run after editing textures.ts / plan.ts / shopSigns.ts (not expected in this job).
- Derived files: a script that writes X.glb usually also writes X_far.glb, an occlusion atlas or a sheet. Keep them
  all in step; never commit one without the other.

## MifBlender: a live Blender for measuring

A Blender 5.2 window stays open on the laptop with the MifBlender add-on listening on 127.0.0.1:8792, an EMPTY scene
loaded. Use it only to INSPECT exported files, not to build them. The MCP tools are `mcp__mifblender__find_tools`,
`mcp__mifblender__mif_call` and `mcp__mifblender__run_python`; call `mif_call('bl_status', {})` first. Useful:
`bl_import_mesh` (glTF in; pass `clear_scene: true` only into that empty scene), `bl_gltf_validate`, the mesh-quality
and triangle-count tools (`find_tools('triangle count')`, `find_tools('mesh check')`), `bl_render_still` with
`return_image: true` to look. Rules: one worker uses it at a time (units run one at a time anyway); never save a .blend
from it; when done, leave it as you found it with `bpy.ops.wm.read_homefile(use_empty=True)` through run_python.
Failure is the presence of `error` in a reply, never the absence of `ok`. Do not close this window; do not start a
second Blender with the add-on.

## Running in parallel (owner, Dec 7: "Can you run some of this stuff in parallel?")

At most two units run at once, in the same tree, each with its OWN files only (its prompt lists them). Another
worker may be editing other files at the same time: never revert, reformat or "fix" a file outside your list, and
if the game fails to boot because of a file outside your list, wait 5 minutes and retry once, then report it.
- **Blender takes turns.** Before starting ANY Blender build run (tools/blender/*.py), take the lock: create
  `scratch/blender.lock` exclusively (PowerShell: `New-Item scratch/blender.lock -ItemType File -ErrorAction Stop`,
  writing your unit label into it). If it exists, another unit is building: wait in sleeps of at most 5 minutes and
  try again. Delete it as soon as your Blender window has closed, also when the run fails. Heavy GPU runs are
  fastest one at a time on this laptop.
- **The MifBlender window is shared**: before using it, call bl_status; if its scene is not empty, another unit is
  inspecting: wait and retry rather than clearing it.
- riverfront, civic and mainst all come from tools/blender/buildings.py, so units 3-5 never overlap each other;
  houses (houses.py) may run beside one of them.

## Units (one push each)

1. **Measure** (no model changes). For every .glb in public/models: bytes and gzipped bytes, meshes, triangles and
   vertices per level of detail where the file has levels, materials, textures (count, sizes, formats), and glTF
   validity (errors and warnings). Then, for the four big files: where the bytes go (positions, normals, colours,
   UVs, indices, images), duplicated or unused data, parts too small to ever see at their level's distance, hidden
   faces (inside walls, under roofs, back sides against neighbours), and how many triangles each level REALLY has
   versus the one above (a _1 or _2 that saves little is waste). Write the table and findings to
   `tools/briefs/models-audit-dec7.md` with a ranked list of savings (MB, and what it would cost visually), and
   leave the measuring script in `tools/models/` so it can be re-run. Check also whether the SpeedScan office floors
   and the outdoor plaza trees (glitch-audit-dec4.md item 18) still look wrong in the game, with a picture each.
2. **The check in the pipeline.** A script any agent can run (`node tools/models/check.mjs`, or equivalent) that
   validates every .glb against the glTF rules and against size/triangle budgets recorded per file, exits non-zero on
   a failure, and prints one line per file. Each tools/blender script that exports calls it (or its header says to)
   after writing. No new dependency shipped to players; a dev-only tool is fine if it runs with `npx` or a vendored
   script. Note in common.md how to run it.
3-6. **Shrink riverfront, civic, mainst, houses**, one per unit, in the order the audit ranks them. In the script:
   drop parts that cannot be seen at a level's distance, merge or drop duplicate data, simplify near-level trims
   within decision 2, quantise if the loader supports it (check the loader before using KHR_mesh_quantization or
   meshopt/draco: three's GLTFLoader needs the decoder wired in src/core/assets.ts). Report before/after bytes,
   gzipped bytes and triangles per level, and before/after pictures of the same views (near, street, far, night).
7. **Far versions earn their keep**: from the audit, fix any _1/_2/_far that saves too little, or that pops or
   breaks at its switch distance in the game.
8-9. **SpeedScan floors and plaza trees**: only what the audit's pictures show is still wrong.

## Report

Each unit's worker reports before/after numbers and pictures; the lead adds a PLAN.md entry and pushes with a
player-facing commit message (it becomes the in-game WHAT'S NEW card).
