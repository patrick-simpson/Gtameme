# Lane 3, clutter (Dec 6 push): result

## What changed (src/world/ground.ts only)
- `Inst` can now bucket by a wide region (`WIDE_REGION` = 1080 m, three of the old 360 m tiles a side) with
  `banded`: the far shore (south of MAIN_SPLIT_Z - 120) never shares a bucket with the island, so the far-shore
  buckets still go in `mainOnly` and hide with the rest of the far shore. `add`, `meshAt` and the felled-prop
  indexes all go through one `key()`, so knocked-over lamps and the near models (PropField) work as before.
- Wide + banded: the street lamps (37 draws downtown before, 11 after), and the stand-in trees (trunks, crowns,
  palms; island and far shore). The stand-ins are retired when the tree models arrive above `low`, so they only
  count on phones and while the flora file loads.
- Not changed: furniture, signal masts, rocks and logs. They are hidden per tile by distance (`hideFar`), so a
  wider tile would draw them farther out and change the picture.

## Numbers (tools/phone/calls.mjs, info.calls)
| scene | high before | high after | low before | low after |
|---|---|---|---|---|
| downtown | 464 | 437 | 293 | 277 |
| heights | 489 | 467 | 232 | 229 |
| tepid | 464 | 450 | 393 | 312 |

Frame time (tools/lead/rafprobe.mjs --q high --scene downtown --cfg full): 18.6 fps before / 19.7 after
standing. Eight other lanes were running on the laptop at the same time, so these numbers are mostly noise.
Re-measure when the laptop is idle.

## Checks
flipcheck --q high: 106 checks, "bad":0. Before/after shots from calls.mjs --shots match (lamps and furniture are
in the same places). Only the people and traffic differ, and those are random. See the lane report for tsc,
build, the boots, sit.mjs and passenger.mjs.

## What's left
- Car pool: about 65 instanced meshes (each model × level × part) and 49 shadow draws downtown. Merging them
  needs BatchedMesh or a shared atlas. In three 0.167 BatchedMesh draws once per instance when WEBGL_multi_draw
  is missing (Firefox, some Safari), so it needs a fallback first.
- Furniture: 6 kinds × tile, 17 draws downtown. One material, but the geometry differs. The same BatchedMesh
  caveat applies. Merging the geometry into one mesh with a per-instance kind mask was estimated at about 6×
  the vertex work, so it was not done.
