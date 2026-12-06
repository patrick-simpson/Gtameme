# Push lane 6: poker (Dec 6)

Playable No-Limit Texas Hold'em at Loose Change Lodge's poker table.

## What changed
- `src/game/casino/pokerRules.ts`: pure maths and table engine. 7-card evaluator (`score7`, `best5`, `describe`), side pots
  (`buildPots`, `awardPots`, odd chip to the first winner after the button), the betting state machine (`PokerTable`: blinds,
  heads-up rules, min-raise, short all-in does not reopen, run-out when all are all in, fold-out, `voidHand`), and the AI
  (`aiAction`: sampled equity against random hands, pot odds, styles tight / loose / bluffer; `pickOpponents`).
- `src/game/casino/poker.ts` + `src/ui/casinoPoker.css`: the panel (buy-in screen, felt, cards, chips, size buttons and
  slider, fold / check-call / raise / all in, keys F C R A Space, up/down to size). Desktop (docks to the side), phone
  portrait and landscape (controls pinned at the bottom).
- Seats: five `poker` seats (`pk-1`..`pk-5`) at the existing poker table, in `src/world/casinoLayout.json` and in
  `tools/blender/casino_interior.py` (so a rebuild keeps them). The three decor patrons keep their chairs.
- New kind `poker` in `CasinoKind`, floor titles/verbs, `TABLE_SIDE`, and the board (`GAME_WORD`; `CASINO_GAMES` index 8,
  append only; `CASINO_MAX_WIN.poker = 2500`).

## House rules (shown on the buy-in screen)
- NO RAKE: the casino takes nothing from any pot.
- Blinds $1/$2, $2/$4 or $5/$10. Buy-in $1 to $500. 3 to 5 AI players (random 3-5) with names and styles.
- Chips over the $500 table limit go back to the player's pocket between hands, so no bet passes $500.
- Money: buy-in is taken at once (`ctx.pay`); the whole stack is paid back when she stands up. Standing up or a pagehide
  (GAME-SEC-02) mid-hand cancels that hand and returns every chip to whoever put it in, so a reload never loses a stake.
- Each hand is `ctx.report`ed (net = chips won minus chips put in that hand) for the public board.

## Checks
- `node tools/casino/poker.mjs [hands]`: evaluator (all hand classes, wheel, kickers, board plays, splits, 20000-hand
  agreement with the slow best-of-21, sampled 7-card frequencies vs the published ones), side pots and awarding, 600 AI hands
  (chips conserved to the dollar, no rake, all legal, no stuck hands, no raise over $500), heads-up, short stack, all-in
  run-out, voidHand.
- `node tools/casino/pokerplay.mjs [hands=20]`: the real game: sits, plays 20 hands by the panel's own buttons, cash
  after standing = start + reported nets, pagehide mid-hand returns the stake, no page errors; shoots and checks
  desktop, 360x640 and 844x390 (no sideways overflow, action buttons on screen). Shots in scratch/poker.

## Left / risky
- The host's board (`server`, Worker) has its own game list: a `poker` offer (index 8) is refused until the host is updated and
  redeployed; the local "your plays" list on the board works now. PROTOCOL_VERSION unchanged.
- The three patrons at the table are decor and do not play; the AI players exist in the panel only (no 3D avatars).
- An all-in run-out shows the finished board at once (no street-by-street reveal).
- AI is equity-based with simple style knobs; it is not a solver. Styles are shown on each player's tag.
