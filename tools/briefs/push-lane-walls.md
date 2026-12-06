# Push lane 1: walls (Dec 6 afternoon)

Branch `worktree-agent-a9822607a12bdc16a`, from main at 8b4da15.

## What changed

- **Dithers campus, the real culprit.** The 7 campus overhangs and 2 campus ghosts in the overhang lane's list were not the
  library (it is at -473,-2425; nothing was listed there): they were Rebuttal Union (-462,-2535, six slices 4.5 m deep at
  22 m) and Runaround Union (-404,-2263, two ghost slices). Both are code-built gable halls whose solid went up to the
  ridge, a bare wall above the slopes seen from a lower wing's roof. Campus gables now stop at the roof's height 0.9 m in
  from the eaves (at most 60% of the rise), as buildings.ts roofBox() does. Campus-only check after: 0 overhangs, 0 campus
  ghosts.
- **Library collision from the model's plan** anyway (as asked, like chapelSolids()): librarySolids() from campus.py
  library(): plinth, main block, both front pavilions, clock-tower shaft and stage, chimneys, the four portico columns and
  the entablature overhead (porch walkable), steps drawn only. chapelSolids() and librarySolids() share heroSolids().
- **Launchers** (launchers.ts): cannon and trebuchet boxes were axis squares round turned machines; now turned footprints
  (obbSlices): roof turntable + plinth, the carriage between its wheels, trebuchet sills low and A-frames to 2.2 m.
- **Quorum Square** (mainlandPlaces.ts): the war memorial (platform, stele, two wings swung 18 deg, from buildings.py
  sq_memorial()), the soldier's monument stacked as drawn, the bandstand open (drum to its floor, eight posts, steps)
  instead of one block to its roof.

## Counts (tools/world/ghostwalls.mjs)

| Run | Boxes | Ghosts | Thin | Overhangs (total depth) | Ground walls |
|---|---|---|---|---|---|
| q=high before / after | 22031 / 22102 | 3 / 1 | 264 / 263 | 41 (134.3 m) / 30 (89.6 m) | 79 / 79 |
| q=low before / after | 21628 / 21699 | 2 / 0 | 249 / 248 | 36 (117 m) / 25 (71.7 m) | 75 / 75 |
| mobile before / after | 21628 / 22078 | 2 / 1 | 249 / 268 | 36 (117 m) / 30 (89.6 m) | 75 / 74 |

High "before" was re-run here on main (identical to the overhang lane's "after"); low and mobile "before" are that lane's
runs of the same code. The mobile run's Auto quality chose high this time (low before), so its after row matches high's
(thin 268 is the preset, not a regression). The ghost left is the bench at -555,-2529. A mid run (campus fix only) gave
q=high 34 overhangs (105.6 m), 1 ghost.

## Checks

- npx tsc --noEmit clean; npm run build built (4 min 23 s, machine shared with the other lanes).
- node tools/shot.mjs --dist --query q=high and --mobile: "errors": [] both.
- node tools/casino/sit.mjs: all tables 100/foot, no errors. node tools/crash/passenger.mjs: ALL PASS.
- No overhangshots pictures taken this run (time).

## What is left

Pardon's roof slab (1, 10.9 m at 12 m), the opera house's Civic.place box (1, 8.8 m at 23.6 m), the mainland block at
122,-2213 (2, roof height), triple-decker upper porches (4 x 2.5 m), Ferris wheel base (4), arena ring and boat slices
(~11, 1.5-2 m each), truck-stop board, lump, ground finish, two Builder.modelled solids (1.6 m), the bench ghost at
-555,-2529 (a furniture prop whose instance is not drawn there; not traced). Not checked by hand: walking onto the
bandstand (drum 1.1 m, steps 0.66/0.33 m) and the library porch.
