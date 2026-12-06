# Push lane 2: split (Dec 6)

## What changed
- `src/core/lazy.ts` (new): an idle-time prefetch queue. Split-off scripts are fetched one at a time with
  requestIdleCallback, starting 4 s after the title card says ready (`startPrefetch()` in src/boot.ts).
- Casino games pack (game/casino/*: slots, blackjack, video poker, roulette, craps, baccarat, keno, wheel, the Telnet
  terminal, their CSS) is its own chunk `casinoGames-*.js` (via src/game/casinoGames.ts). casinoFloor.ts prefetches it;
  sitting down before it has arrived shows "The dealer is shuffling..." and opens the game when it lands (checked: every
  kind opened a real game when sat at straight after boot). `loadGames()` is public. The poker lane only has to add its
  `floor.register(pokerGame)` in game/casino/index.ts as before.
- Spectate (fx/spectate.ts) is its own chunk; `game.spectate` is null until it loads (every user already used `?.`).
  Window capture key listeners were all registered before it already, so the order is unchanged.
- The preload plugin still keys on `boot`; the page preloads only boot (checked in dist/index.html).
- Tools: `tools/split/bundlereport.mjs` (per-chunk module sizes into tools/split/bundle.json, not committed);
  `tools/phone/baseline.mjs` gained `--desktop` (1280x720, no CPU/network throttle) and `--distdir <dir>`;
  `tools/split/opencheck.mjs` opens every casino game (early and late), race builder, wardrobe, photo, spectate, mainland.

## Numbers
| | boot chunk raw | boot gzip | first-load JS gzip (entry + boot) |
|---|---|---|---|
| before | 3,891,560 B | 1,354.6 KB | ~1,377 KB |
| after | 3,767,211 B | 1,315.6 KB | ~1,338 KB |

Split off: casinoGames 109.6 KB raw / 35.5 KB gz, spectate 16.3 KB / 6.1 KB (fetched in idle after start).
Load to playable (q=low, dist, cold): phone emulation (Fast 4G, CPU 4x) before 44.4 / 61.7 s, after 59.1 / 48.2 s;
desktop before 9.5 / 8.8 s, after 11.1 / 11.8 s. These runs are NOISE-DOMINATED: the laptop was running other lanes'
browsers at the same time, and the before build's model/texture set differed from the after build's (asset cache
state: glb 2384 vs 1673 KB, ktx2 1855 vs 2889 KB), so the times are not comparable; ~3% less boot JS is too small to see.

## Checks
tsc clean; npm run build; shot.mjs --dist q=high and --mobile errors []; casino/sit.mjs 100/foot/0 everywhere, [];
crash/passenger.mjs ALL PASS; split/opencheck.mjs errors [] (all 9 casino games + board real, race builder open,
wardrobe shown, photo open, spectate loaded, mainland walked at 3 spots).

## What's left (the big wins need real refactors)
The boot chunk is three.js (1,072 KB) plus ~250 modules of 20-140 KB each, almost all constructed eagerly at boot.
Next candidates, in size order: the mainland's meshes (mainlandBuildings 137 KB + mainlandPlaces 33 KB; needs the
lot data split from the builders, and world.init / dressTown / collision order kept); photo mode (21 KB, but
g.photo.shots and .stats are read by places/notice/semester, so Shots must stay in boot); heist/derby/semester
(50-58 KB each, systems with markers and save state: would need a stub system that loads on approach); menu (71 KB).
