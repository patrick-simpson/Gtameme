# Fixes after the fire + photorealism job (Dec 10, 2026)

Follows `fire-dec9.md`; each unit's "Owed" list is in PLAN.md (entries "Fire part two" and "Photorealism").
Common rules: `tools/briefs/common.md`. Owner (Dec 10): "Fix these things":

1. People: up close they still look like mannequins. Remodel them in Blender (shader work alone won't do it).
2. Cars: still read as good game cars. Crisp mirror reflections (screen-space reflections).
3. Buildings: Main Street, the civic buildings, the riverfront and the houses get the street/window treatment.
4. Phones: they keep the old roads and windows; give them a light version.
5. Speed: the street detail costs about 4% (~0.8 ms) of frame time at high; win it back.
6. Download size: the fire engine is 2.2 MB; shrink it.
7. Phone controls: on sideways phones (844x390) the chat key covers the middle of FIRE.

Units, one worker at a time, each ends in a push, cheapest first:
- U1 phone controls (7). U2 engine size (6, Blender). U3 street detail faster + on phones (5, 4).
- U4 buildings: Main St, civic, riverfront, houses (3). U5 car reflections, SSR (2).
- U6-U7 people remodel in Blender, then wiring/bake/LODs (1).
Blender: window visible, never -b, GPU, one heavy job at a time, quit with
`--python-expr "import os; os._exit(0)"` (stock quit hangs). Budgets in tools/models/budgets.json hold.
