# Push lane: hunt (Dec 6)

Changed: src/ui/tutorialCard.css (Lou's folded tab no longer covers the area-name banner), src/ui/casinoGames.css and
src/ui/casinoFloor.css (blackjack chips and Deal fit on a sideways phone). No code or protocol changes.

Checks: scripted play in scratch/hunt/ (casino, swim/river, police and reload, SpeedScan floors, phone casino panels);
bridge traffic ALL PASS; casino sit/reload as listed in hunt-dec6.md. tsc, build and the boot/sit/passenger checks: see
the lane report to the lead (the machine was busy with other lanes; results are in the final message).

Left: everything in tools/briefs/hunt-dec6.md, top item is a three.js `isReady` page error after the SpeedScan floors
(src/core/warmup.ts compile).
