# Brief: the Dec 6 afternoon push (owner)

Owner: "Let's get all of the GTA things going, with a goal to have them finished and finding new things to fix until
the usage is up at 4pm." (Weekly usage resets Sun Dec 6, 4:00 PM ET.) Aim to have a complete, checked first version
committed by about 3:45 PM ET; polish after that only if the lead asks.

## Lanes (each in its own git worktree; the lead merges and pushes)
1. walls — the last invisible walls: Dithers campus library collision from its model plan (as chapelSolids()),
   then the ~35 small overhangs (tools/world/ghostwalls.mjs; tools/briefs/audit-lane-overhang.md).
2. split — a smaller first download: split the 3.9 MB `boot` chunk (BLD-PERF-01) with dynamic imports for
   systems not needed at the first frame; measure load time before/after (tools/phone/baseline.mjs --dist).
3. clutter — the ~100 remaining ground-clutter draw-call groups (PropField, flip.ts rules) and the car-pool parts.
4. fire — fire that spreads (to nearby cars, props, grass in dry weather) and fire trucks that answer it.
5. racers — AI opponents in solo street races (race.ts), fair and fun, using the street-driving AI.
6. poker — playable Texas Hold'em at Loose Change Lodge's poker table against AI players (casino framework).
7. shine — wet roads reflect the town (the pre-made reflections, tools/refl), plus a Tepid Falls capture.
8. hunt — find new glitches: scripted play of everything changed Dec 4-6 (casino, crashes, bridge traffic, fixes
   from the audit), then fix what is small; list the rest in tools/briefs/hunt-dec6.md.
9. tail — the audit's LEFT items that are small and safe (tools/briefs/audit-lane-*.md), outside the other lanes'
   areas: net, server (no deploy), audio/ui, core.

## Rules for every lane
- FIRST: make sure your worktree is on current main: `git merge --ff-only main` (main is a local branch here).
  `npm ci` in your worktree (and server/ if you touch it). Never junction or symlink node_modules.
- Stay in your lane; shared files (src/core/game.ts, src/game/index.ts, src/ui/hud.ts) get minimal edits.
- PROTOCOL_VERSION unchanged. Tests never touch the live town (net=0 or the local service). No sound.
- Before finishing: npx tsc --noEmit, npm run build, boots (node tools/shot.mjs <png> --dist --query "q=high" and
  --mobile) with "errors": [], node tools/casino/sit.mjs, node tools/crash/passenger.mjs.
- Commit on your worktree branch; the last commit message is player news (the site's WHAT'S NEW card). No push,
  no merge. Write tools/briefs/push-lane-<lane>.md (what changed, checks, what's left).
