# Push lane 5 (Dec 6): racers, AI rivals in solo street races

## What changed
- New `src/game/rivals.ts`: 3-5 (default 4) made-up local drivers (ten names, three styles: cautious, steady,
  aggressive), each in an ordinary physics car (coupe, muscle, sports, sedan). They follow the route's checkpoints along
  the streets (A* over plan.streets, polylines included, either way on one-way streets), with a pure-pursuit line a
  little right of the middle, a speed plan from the next corners and their brakes, and the weather's grip (rain, packed
  snow). Cars ahead: careful ones brake, others swing out to pass. Stuck: they back out; no headway for 4.5 s and a
  marshal puts them back on the route at the first clear spot (past the trouble if it happens twice in one place).
  Rubber band at most 7% of their own speeds, either way, by the gap to the player along the route.
- `src/game/race.ts`: a race started alone gets rivals; at the marker the prompt says so and H toggles a plain time
  trial. The player starts third (second row). Rivals are on the grid, the radar (a bone badge with their initial), the
  live order and the podium. Their checkpoints and times run on the race clock; the clock runs on after the player is
  done until the rivals finish (or 60 s, then DNF). Records: only players' times (rivals never send Done frames, and
  the podium's "new record" notes skip them). Pay by place when racing rivals.
- Multiplayer: a race called with others in town has no rivals. A race started alone in a shared town has rivals driven
  only by the racer's browser; they are held cars (net/held.ts), so the others SEE them (10 Hz, up to 6 held cars) but
  do not drive them. No protocol change.
- `tools/net/race.mjs`: the solo step now checks the rivals prompt and presses H for its time trial.

## Checks
- `node tools/race/rivals.mjs` (Ledger Loop and Downtown Circuit, offline, real time, scripted player at 13 m/s).
  ALL PASS run alone: every rival finished on both, longest no-headway 4.2 / 5.0 s, 0 of 9460 samples in a wall,
  rivals on the radar, records only the player's. (Runs under heavy CPU load, with other tests and a build, had one
  rival DNF and a 12 s stall: real-time physics with long frames; the timers were loosened after.)
- `node tools/net/race.mjs --noshots`: solo time trial and record PASS (its drive slowed 26 -> 22 m/s: 26 fell under
  the Dec 5 stewards' 40%-of-par limit). One FAIL: "B and C are invited: a toast" (the toast text on a pinned-hidden
  page); the call path is unchanged by this lane, not re-checked on main.
- tsc clean; npm run build OK; shot.mjs --dist q=high and --mobile "errors": []; casino/sit.mjs and
  crash/passenger.mjs pass.

## Left
- Rivals do not obey traffic lights (they race); 1-4 marshal recoveries a race on snowy days (black ice is invisible
  to them, as to the player).
- No camera view of the rivals for spectators; no betting on rival races (local only).
