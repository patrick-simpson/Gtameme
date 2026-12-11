# Open items after the fixes job (Dec 11, 2026)

Owner (Dec 11): "Please continue with all those items you listed." Follows `fixes-dec10.md`; each unit's Owed
list is in PLAN.md ("Fixes, U1".."U10"). Common rules: `tools/briefs/common.md`. Owner rules still in force:
quality over speed (workers may take as long as needed if not stuck); keep the look over small frame-time savings;
Blender window visible, never -b, quit with `--python-expr "import os; os._exit(0)"`; never play sound on the laptop.

Items, one worker at a time, each ends in a push:
- V1 flaky fire/props.mjs ("every fire goes out", "left charred") + the ghost-wall bench at (-555,-2529), 8.9 m up.
- V2 the mainland's long streets look quieter than the island (cars exist only within 185 m; long open views):
  distant traffic/parked cars beyond the sim radius (cheap far impostors or a wider radius on long views).
- V3 Main St's new windows cost ~0.35-0.4 ms at high: cut cost with no visible loss (ANGLE rule: only less code
  saves time; derivatives outside ifs).
- V4 car doors/flanks seen face-on keep the soft cube: per-car or planar reflection for the near cars.
- V5-V6 people at walking distance (3-15 m): cloth drape/weight (skirts, sleeves, jackets), hair as clumps/cards
  with real side shape, skin light transmission (subsurface-like), the long-hair hairline notch; then whatever
  still reads as game people in the crowd view.
