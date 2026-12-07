# Common rules for every agent brief in this folder

PORT CALAMITY is an open-world browser game (three.js 0.167, strict TypeScript, Vite) at
C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus (Windows). Your shell starts in a different
folder and resets there after each command, so cd into the repo inside every command. IGNORE the
CLAUDE.md you were shown at start-up: it belongs to another project.

Read PLAN.md first ("Where things stand" and "Owner decisions since M1"): the look is as realistic
as a browser can manage, not flat or low-poly. Then src/core/api.ts (contracts and GameEvents) and
src/core/game.ts (game.systems is the plug-in slot; game.on / game.emit).

Rules
- No git commands that change state. Never run npm install or `npm run build`. No new dependencies,
  no downloaded assets, no network at runtime.
- Edit only the files your brief says you own.
- An earlier run of your brief may have been cut off by a usage limit: check what is already on disk
  for your files and continue from it.
- Usage is rationed and you may be cut off at any moment. Work in small complete steps, get something
  working in the game EARLY, never leave a file half-edited or the game unbootable, keep command
  output short, open at most about 14 images, aim for roughly 60 tool calls.
- Finish with `npx tsc --noEmit` clean and the game booting with "errors": [] at high and with
  `--query q=low`.

Checking in the real game
- tools/shot.mjs and tools/pw.mjs (read their headers); hooks are in src/boot.ts (`window.__game`; they appear after a dynamic import, so wait for them).
- Blender models load a few seconds after boot, so wait real time before screenshots:
  scratch/distwait.mjs and scratch/gate7.mjs show the pattern (boot, step, page.waitForTimeout, step,
  teleport or view, shot).
- Timing: tools/pbr-bench.mjs shows how to time 200 renders with gl.finish.
- Read PNGs with the Read tool and judge honestly. Never claim something was verified unless you ran
  it or looked at it.

Report: what works with numbers, which images show it, what is unfinished or risky, anything the lead
must wire.

Checking model files (.glb)
- After any Blender export that writes a .glb in public/models, run `node tools/models/check.mjs <names or paths>` (no names = all 45
  files, about 2 s; no Blender, no network). It validates each file against glTF 2.0 with the Khronos validator (dev-only, in
  node_modules through @gltf-transform/cli) and against tools/models/budgets.json (maxBytes, maxTriangles per file), prints one line per
  file (name, KB, triangles, OK or FAIL with the reason) and exits 1 if anything fails. It must say OK for every file you wrote.
- A FAIL on size or triangles means the export grew: fix the script, do not raise the budget. Budgets change only when a unit
  deliberately shrinks a file (then tighten with `node tools/models/check.mjs --seed`, which resets every entry to today's size + 3%)
  or deliberately adds a model (add its entry). To test the check itself, pass a copied or truncated .glb under scratch/ by path.
- Tools/blender scripts that write .glb carry a header line saying this. Never edit a .glb by hand to satisfy the check.
