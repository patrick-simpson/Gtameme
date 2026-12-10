# Fire, part two (Dec 9, 2026)

Follows `push-lane-fire.md` (Dec 6: src/sim/fire.ts, spreading fire and fire engines). Read that brief's
"Risks / left" and the header of `src/sim/fire.ts` first. Common rules: `tools/briefs/common.md`.

## What the owner asked (Dec 9)
"Cars should be able to catch fire under the right circumstances. Also fix the three items [left over:
no fire weapons, props don't burn, the engine is a dressed-up tow truck]. When the Bolt catches fire, it
should be much more difficult to put out and much larger as an electric car."

Owner answers (asked one at a time):
1. New ways a car catches fire: ALL FOUR of
   - hard crashes: a very fast head-on crash or a big fall can light a car even from full health;
   - moving cars near fire: driving through a blaze / burning grass, or sitting beside a burning car,
     heats ANY car (today only parked cars are warmed);
   - a shot fuel tank: bullets hitting the rear of a gas car near the tank have a small chance to light
     it (never the Bolt, which has no tank);
   - engine overheats: a badly damaged car driven hard smokes, then bursts into flame.
2. Fire weapons: BOTH a Molotov (thrown bottle, splash pool of fire) and a flamethrower.

Owner, Dec 9 (later): "Use blender and the other apps as it makes sense to make this high quality."
So: Blender 5.2 (window VISIBLE, never -b; one heavy render at a time; the MifBlender bl_* tools drive a live
Blender) for models (Molotov bottle, flamethrower, the engine, charred props) and for baked flame/smoke/
scorch sprite sheets or flipbooks where they beat what particles.ts draws procedurally; Krita (scripted, see
the job-runner plugin) for painted textures such as scorch decals and charred paint. Any new asset must stay
inside the model/texture budgets and load through core/assets.ts.

Owner, Dec 9 (later still): "Can we make the fire look photographic and try to make more things look
photorealistic." Fire: real Blender (Mantaflow) fire/smoke sims rendered in Cycles into flipbook sprite sheets,
drawn as soft billboards with flickering light (started in unit 2). Then, in this order, one at a time (owner's
pick): 6. all other effects (explosions, smoke, sparks, steam) from the same pipeline; 7. cars (paint, glass,
chrome, dirt and wear); 8. streets and buildings (wet asphalt, cracked pavement, brick, windows); 9. people
(faces, clothes, skin). Budgets still hold; phones keep a lighter path.

## Units (one worker at a time, each ends in a push)
1. **Ignition + the Bolt's battery fire.** The four ways above, plus: a burning Bolt (kind `bolt`) is a
   lithium battery fire. Much larger flames (bigger emitter, taller, white-blue flashes / jets of
   flame from under the floor), heats neighbours harder and farther, takes many times the water
   (e.g. ~6x douse time; the engine crew stays longer), and can REIGNITE a while after it seems out
   (a hiss of smoke, then flames again) unless the crew keeps cooling it. Toasts in the game's comic
   voice. Fire caps (MAX_BLAZES) still hold.
2. **Burning props.** Bins, benches and similar small props near fire (or hit by the new weapons) catch,
   burn a while, then are left charred. Within the existing caps.
3. **Molotov.** A throwable like the grenade: arc, breaks on impact, a pool of fire a few metres across
   that burns ~10 s, lights cars (heat), props and people (people run/flail, take damage). Crime for the
   police like other weapons. Multiplayer: travels like the grenade/rocket so guests see it.
4. **Flamethrower.** Held stream of flame, short range (~8 m), fuel ammo, lights what it touches. Keep
   draw calls and network traffic modest (send on/off and aim, not every particle).
5. **A fire engine of its own.** A real engine model (Blender, window visible, `tools/blender/cars.py`
   style) as a new VehicleKind APPENDED LAST to KINDS (kinds go on the wire by index), replacing the
   dressed-up Mule Wrecker in `src/sim/fire.ts`; keep the ENGINE_PAINT path working for older pages or
   retire it cleanly. Model passes `tools/models/check.mjs` with a new budget entry.
