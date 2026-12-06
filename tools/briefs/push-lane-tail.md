# Push lane: tail (Dec 6)

Fixed (src/ui only): UI-BUG-04 (100vh -> --dvh with 100dvh where supported, casinoGames.css and touch.css; notch insets NOT added),
UI-BUG-09 (radio badge 13, stick re-centre clamped, Promo.watchMenu stops after the button is added), tablist roles (role=tab +
aria-selected on Places and Race Builder chips).
Checks: tsc clean. npm run build, shot boots, sit.mjs, passenger.mjs NOT run (build starved by parallel lanes; lead please run).
Left (needs a decision or a playtest): UI-BUG-05 map labels, AUD-BUG-08 (listening pass), CORE-BUG-04 (save-conflict semantics),
NET-BUG-07 rest (new frame kind), NET-BUG-13, SRV-BUG-03 rest / SRV-SEC-04 / SRV-SEC-07 (ops, harmless), UI-BUG-07 rest
(user-scalable, dialog focus traps, bt-row buttons, swatch labels). server/ untouched: no Worker redeploy.
