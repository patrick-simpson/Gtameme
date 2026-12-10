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
Added Dec 10 (owner): "I want cars and the EV to need fuel and battery charge." Owner answers:
- Empty tank/battery: the car coasts to a stop and won't drive until refuelled/recharged (a gas can or the tow
  truck can rescue you); stolen/traffic cars start with a random amount.
- Fill up at NEW stations (real gas stations with pumps and EV chargers, Blender-modelled, on the map, town and
  mainland), "pricing in US pricing modeled to the current price in Maine". Researched Dec 10 2026: Maine regular
  $3.72/gal (AAA $3.74 on Nov 30; chooseenergy $3.72 Dec 1); Maine public EV charging ~$0.35/kWh Level 2,
  ~$0.46-0.50/kWh DC fast (third-party estimates: jouleio.com, evreadinesscheck.com). The Bolt (2017) has a 60 kWh
  battery; the C-Max is the owner's 2015 C-Max HYBRID (owner confirmed: gas only, very frugal, no plug). Unit U8, after U3b.

U3b result (Dec 10): saved only ~0.1 ms at high and blurred the road cracks/removed patches. Owner chose "keep
the look": U3b NOT shipped (diff kept in scratch/town16/u3b.patch; GPU A/B harness scratch/town16/gpuab.mjs).
Street detail stays at ~+0.5 ms GPU at high (low +0.22 ms, inside target). Item 5 closed by owner's choice.

Added Dec 10 evening (owner): "In the mainland there's not enough cars, there's not enough Bolts, and there's too
many traffic barriers. Also, Claude FM needs to be the default all the time when you hop in a car, and the
[text-to-]speech needs to be louder and clearer and more articulate. They should have an American accent."
- U9 mainland traffic + radio: more traffic and parked cars on the mainland, more Bolts, far fewer barriers; every
  car entry tunes to Claude FM.
- U10 voices: every spoken line American, louder (loudness-normalised), clearer (higher bitrate, better model:
  Kokoro American voices rather than Piper), more articulate (slower pacing, clean pronunciation). See
  tools/licenses/voices.md for the licence rules (only voices whose model card allows a public game).
Order after U4: U9, U10, then U5, U6-U7.

Blender: window visible, never -b, GPU, one heavy job at a time, quit with
`--python-expr "import os; os._exit(0)"` (stock quit hangs). Budgets in tools/models/budgets.json hold.
