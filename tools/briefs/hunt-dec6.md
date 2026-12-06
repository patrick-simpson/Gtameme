# Hunt lane, Dec 6: new glitches in what changed Dec 4-6

Scripted play, solo (net=0), headless Chromium on the laptop. Scripts are in scratch/hunt/ (git-ignored, with the ~45
pictures): casino.mjs (every game: sit, press buttons, leave), world.mjs (swim to docks, drive into the river),
police.mjs (heat 1 to 5, reload at heat 4), hq.mjs (SpeedScan floors by lift; `--mobile`), phone.mjs (casino panels on
an 844x390 phone). The existing tools/casino/*, tools/crash/passenger.mjs and tools/traffic/bridge.mjs were also run.

## Fixed in this lane
1. Lou's folded "LOU" tab sat on top of the area-name banner at the top centre of every screen for a new player, so
   "CALAMITY SOUND / THE MUDDLE RIVER" was half hidden each time one appeared. The folded tab now sits lower
   (src/ui/tutorialCard.css, `#tut-card.fold { top: 8.4em }`).
2. Phone, held sideways: the blackjack chips and the Deal button were off the bottom of the screen (the panel's
   Deal button at y=453 on a 390 px screen; you had to scroll to bet). Shoe bar, room name and spare padding are
   dropped on short screens (src/ui/casinoGames.css, src/ui/casinoFloor.css); chips and Deal now all fit (checked
   with phone.mjs: 0 buttons off screen, picture scratch/hunt/phone-blackjack.png).

## Checked and fine
- Casino: every game (slots, video poker, blackjack, roulette, craps, baccarat, keno, Big Wheel, the board, the
  Telnet room) sits, takes ~12 clicks, leaves with health 100 and no error; stakes come back on leave
  (roulette/craps/baccarat/keno), a spinning wheel settles on leave. tools/casino/sit.mjs and reload.mjs pass.
- Traffic on the Perpetual Bridge: tools/traffic/bridge.mjs ALL PASS (7 crossings both ways in 360 s, no pops).
- Swimming to docks: Pelican Landing and both Tepid Falls dock faces: she climbs out within 4 s of leaning on the deck.
- A car driven into the Muddle River: she can press F, swim, and she is not hurt; the car sinks (by design F is needed).
- Wanted level over a reload: heat 4 saved at pagehide, still 4 after page.reload.
- SpeedScan offices, floors 12, 20, 28, 34 and the lobby lift: lit, furnished, staff standing, no flicker, no
  floor holes (pictures hq-*.png). Floor numbers in the lift match.

## Found, not fixed (ranked)
1. **A page error after visiting the SpeedScan floors**: `TypeError: Cannot read properties of undefined (reading
   'isReady')` in three's `checkMaterialsReady` (the callback of `renderer.compileAsync`, src/core/warmup.ts:211).
   Repro: `node scratch/hunt/hq.mjs` (boot q=high, walk to 27,70, lift to floors 12/20/28/34 in turn). It fires once, at
   the end, in a timer, so it cannot be caught by the `try` around compileAsync. Cause: a material in the batch was
   disposed (or lost its program) before its compile finished. Player impact: probably none visible, but it is an
   uncaught error in the console (the "errors": [] boot check would show it). Fix idea: in warmup.compile skip
   materials that are `disposed`/have no program, or hold materials until the promise settles. Core lane's file.
2. Phone sideways, other casino games: controls below the fold on a 390 px screen. Blackjack was the worst and is
   fixed; still below it: video poker (chips $1 to $100 at y=452), slots (bet -/+ at y=426), craps (PASS LINE button
   at y=395, 4 px), roulette has 110 buttons under 28 px high (the number grid, by design 40 px with coarse pointer
   only; check on a real phone), keno's number grid scrolls under a sticky footer (works). All scroll, nothing is
   unreachable; the bet buttons are just not on the first screen. A similar short-screen block in casinoGames.css
   would do.
3. Casino panel on desktop: the "CURRENT BUSINESS" objective strip (top centre) draws over the top edge of the side
   panel (craps picture: "It is the last thing you own." is cut by the panel). Cosmetic. z-index of the strip vs
   `.cf-back` (42).
4. Heat 5 in a sports car: the police wrecked the car within ~15 s and took her from 100 to 20 health at a car speed
   of only 5 m/s (police.mjs, picture police-5.png). Probably rams working as designed; worth a look by whoever
   owns police tuning (the earlier player-ejection rule, DRIVER_THROW, ejected her at the same time).
5. Not glitches (test artefacts, do not chase): warping straight onto a SpeedScan floor with `heist.warp` without
   using the lift drops her through the unbuilt floor; `q=low` on a desktop boots the lobby as the phone's solid
   box, so the lift cannot be used; calling `__game.drive('sports')` repeatedly stacks cars in one spot.

## Not covered (time)
Trains (only the depot area was seen in passing), police chases at each heat in traffic, invisible walls around changed
buildings (the walls lane's tools/world/ghostwalls.mjs covers them), crashes with passengers beyond
tools/crash/passenger.mjs, a real phone.
