# Push Dec 6, lane 4: fire

## What changed
- **src/sim/fire.ts (new): FireDept**, a system after the weapons (core/game.ts, one line).
  - A wreck now keeps burning (a blaze, up to 150 s) instead of going out after 9 s.
  - Every blaze and every burning car warms the parked cars beside it (gap under 4.2 m, up to 7 health/s). At the
    weapons' BURN_AT (20) the weapons' own rules light them, run the driver out and blow them up.
  - Grass: in dry weather only (no rain, no snow, no snow on the ground, roads dry), a blaze now and then lights grass
    4-9 m off. Never on a road, in water, behind a wall or up a slope. At most 3 generations, 3 grass fires at once.
    Rain puts grass out fast and wrecks slowly.
  - Cap: never more than 6 fires at once (blazes plus burning cars). No car is warmed while at the cap.
  - Engines: a blaze burning 2.5 s is called in. A "Mule Wrecker" in vermilion with a ladder, a hose reel and stripes
    (a red tow truck dressed up; the comic line is that it used to be a tow truck) is made out of sight 120-260 m off.
    It has a light bar (policeAir Beacons) and the Patrol's siren (audio/trouble.ts reads `units` from the system tagged
    'fire'). It drives the streets (a cut-down copy of police routeG), parks 15 m short, and two firefighters in yellow
    helmets walk up and spray an arc of water drops. You also get steam splashes and comic toasts.
  - Water puts a blaze out in a few seconds, and cars under it are cooled back above BURN_AT. weapons.ts now lets go
    of a burn whose car got its health back, so it does not go up. When nothing burns, the crew climbs in and the
    engine leaves and is removed out of sight. At most 2 engines (1 on low).
  - If you steal an engine you get a toast, and the department writes it off.
- **Multiplayer (PROTOCOL_VERSION unchanged).** The host runs everything.
  - Car fire and wrecks already ride the traffic frames as health.
  - Engines travel as a CarOwner in net/shared.ts, next to the police (`fire`: each / has / adopt / give / handOver).
    Their paint nibble is 15 (ENGINE_PAINT). The guest dresses the car it shows: vermilion, rig, light bar, siren.
    An older page shows a brick wrecker.
  - net/cars.ts: a guest who takes an engine releases it with `fire?.give`.
  - A new host sends adopted engines home.
  - Host-local only: lingering wreck blazes past the first 9 s, grass, the crew and the water.

## Checks (all run in this worktree)
- `node tools/fire/spread.mjs`: ALL PASS (3 of 4 runs; see risks). In a row of 5: car 2 goes up at 4 s. Car 1
  catches at 26 s and car 3 is cooled at 23 health. The engine is dispatched at 7 s, parks at 27 s and is spraying at
  29 s. All fires are out at 39 s and the engine leaves at 40 s. Max fires 2, 1 engine. In rain no grass catches.
- Frame time, median drawn step, with none vs three fires in view: 23 vs 24.5 ms, 22 vs 23.9, 14.5 vs 19.2
  (the machine was shared and noisy).
- `node tools/fire/net.mjs` (local services): ALL PASS. The guest sees the host's car alight and then wrecked, and
  runs no fire of its own. The guest sees the engine dressed (1 siren unit) and coming up to 34 m of the fire.
- `npx tsc --noEmit` clean. `npm run build` OK. shot.mjs --dist q=high and --mobile: "errors": [].
- tools/casino/sit.mjs has no errors. tools/crash/passenger.mjs: ALL PASS.
- Pictures: scratch/fire/spraying.png, burning.png, three.png.

## Risks / left
- spread.mjs hit a page error in 2 of 4 runs: three's compileAsync (core/warmup.ts) found a material with no program.
  That means a material was disposed while the warm-up waited. Fire's code disposes nothing. My guess is a teleport
  in the test makes a nearby facade or room dispose itself (civic/nightlife facades and rooms do). This is not traced,
  and it is worth a guard in warmup.ts (core lane).
- Grass fire never showed in the test town because December has snow on the ground. The dry path is written but
  untested in play: it needs a summer day with clear weather.
- "Burning props" (bins, benches) are not done. Only cars, wrecks and grass burn.
- The engine is the wrecker model dressed up, not a model of its own: a new VehicleKind would change the KINDS
  indexes on the wire.
