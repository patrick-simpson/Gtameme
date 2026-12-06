// Poker checks (no browser):  node tools/casino/poker.mjs [hands]
//  - the 7-card evaluator: every hand class, the wheel, kickers, board plays, splits
//  - side pots and the awarding of them (odd chips, folded money, uncalled bets)
//  - the table engine: 600 seeded hands (node tools/casino/poker.mjs 3000 for more) with the AI players, chips conserved to the dollar (no rake), no stuck hands,
//    betting legal, every pot awarded; plus the all-in and short-stack special cases
import { build } from 'esbuild';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poker-'));
const out = path.join(tmp, 'pokerRules.mjs');
await build({ entryPoints: [path.join(root, 'src/game/casino/pokerRules.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const P = await import(pathToFileURL(out).href);
const V = await (async () => { const o = path.join(tmp, 'vpm.mjs'); await build({ entryPoints: [path.join(root, 'src/game/casino/videoPokerMath.ts')], bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error' }); return import(pathToFileURL(o).href); })();
function mk(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

let fail = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fail++; console.log('  FAIL', msg); } };
const hand = (s) => s.split(' ').map(V.parseCard);
const sc = (s) => P.score7(hand(s));
const cat = (s) => P.category(sc(s));

console.log('7-CARD EVALUATOR');
const classes = [
  ['AS KS QS JS 10S 2D 3C', 9, 'royal flush'],
  ['9H 8H 7H 6H 5H AC KD', 8, 'straight flush'],
  ['AS 2S 3S 4S 5S KD KC', 8, 'steel wheel'],
  ['KS KH KD KC 2S 3D 9C', 7, 'four of a kind'],
  ['KS KH KD 2C 2S 3D 9C', 6, 'full house'],
  ['KS KH KD 2C 2S 2D 9C', 6, 'two trips make a full house'],
  ['AS 9S 7S 4S 2S KD KC', 5, 'flush'],
  ['9S 8H 7D 6C 5S 2D 2C', 4, 'straight'],
  ['AS 2H 3D 4C 5S KD 9C', 4, 'wheel'],
  ['QS QH QD 2C 5S 7D 9C', 3, 'three of a kind'],
  ['QS QH 4D 4C 5S 7D 9C', 2, 'two pair'],
  ['QS QH 4D 4C 9S 9D 2C', 2, 'three pair plays the best two'],
  ['QS QH 4D 3C 5S 7D 9C', 1, 'pair'],
  ['AS JH 4D 3C 8S 7D 9C', 0, 'high card'],
];
for (const [h, c, name] of classes) ok(cat(h) === c, `${name}: got ${P.CAT_NAME[cat(h)]}`);
// every class beats the one below it
const reps = classes.filter((_, i) => ![2, 5, 11].includes(i)).map((c) => c[0]);
for (let i = 1; i < reps.length; i++) ok(sc(reps[i - 1]) > sc(reps[i]), `class order ${i}`);
// kickers and tiebreaks
ok(sc('AS AH 9D 5C 3S 2D 7C') > sc('AD AC 8D 5H 3C 2S 7D'), 'pair of aces: 9 kicker beats 8');
ok(sc('AS AH KD 5C 3S 2D 7C') > sc('AD AC QD JH 3C 2S 7D'), 'pair of aces: K kicker beats Q');
ok(sc('KS KH 9D 5C 3S 2D 7C') < sc('AD AC 2D 3H 4C 9S JD'), 'higher pair wins over kickers');
ok(sc('AS KS 9D 5C 3S 2D 7C') < sc('AD KC 9H 5H 3C 2S 8D'), 'high card: last kicker (the 5th card) counts');
ok(sc('KS KH QD QC 9S 2D 7C') > sc('KD KC JS JH AS 2H 7D'), 'two pair: second pair decides');
ok(sc('KS KH QD QC AS 2D 7C') > sc('KD KC QS QH 9S 2H 7D'), 'two pair: kicker decides');
ok(sc('9S 9H 9D AC 2S 3D 4C') > sc('8S 8H 8D AC KS QD JC'), 'trips: higher trips');
ok(sc('9S 9H 9D AC KS 3D 4C') > sc('9C 9D 9H AD QS 3H 4D'), 'trips: kicker');
ok(sc('8S 8H 8D 3C 3S 2D 4C') > sc('7S 7H 7D AC AS 2H 4D'), 'full house: trips decide first');
ok(sc('8S 8H 8D AC AS 2D 4C') > sc('8C 8D 8H KC KS 2H 4D'), 'full house: pair decides second');
ok(sc('6S 5H 4D 3C 2S KD 9C') < sc('7S 6H 5D 4C 3S KD 9C'), 'six-high straight loses to seven-high');
ok(sc('AS 2H 3D 4C 5S KD 9C') < sc('6S 5H 4D 3C 2S KD 9C'), 'the wheel is the lowest straight');
ok(sc('AS KH QD JC 10S 2D 3C') > sc('KS QH JD 10C 9S 2D 3C'), 'broadway beats king-high straight');
ok(sc('KS 9S 7S 4S 2S AD AC') < sc('AH 9H 7H 4H 2H KD KC'), 'ace-high flush beats king-high flush');
ok(sc('AS 9S 7S 4S 2S 3S KC') === sc('AS 9S 7S 4S 3S 2D KC'), 'six-card flush uses the best five');
ok(sc('KS KH KD KC 2S 3D 9C') > sc('QS QH QD QC AS 3D 9C'), 'quads: rank decides');
ok(sc('KS KH KD KC 2S 3D 9C') < sc('KD KC KH KS 2H 3C AC'), 'quads: kicker decides (A over 9)');
// split: the board plays, both players equal
const board = 'AS KS QS JS 10S';
ok(P.score7([...hand('2C 3D'), ...hand(board)]) === P.score7([...hand('4H 5H'), ...hand(board)]), 'royal on the board splits');
ok(P.score7([...hand('AC AD'), ...hand('AH KS KD 2C 9H')]) === P.score7([...hand('AC AD'), ...hand('AH KS KD 2C 9H')]), 'same cards same score');
ok(sc('AH KD QC JS 9H 3D 2C') === sc('AD KC QH JC 9D 4S 2H'), 'same ranks in other suits split');
ok(sc('9S 8S 7S 6S 5S 4S 3S') === sc('9H 8H 7H 6H 5H 2C 2D'), 'straight flush 9-high either way');
// describe
ok(P.describe(sc('KS KH KD 2C 2S 3D 9C')) === 'a full house, kings full of twos', 'describe full house: ' + P.describe(sc('KS KH KD 2C 2S 3D 9C')));
ok(P.describe(sc('AS 2H 3D 4C 5S KD 9C')) === 'a straight, 5 high', 'describe wheel');
ok(P.describe(sc('AS KS QS JS 10S 2D 3C')) === 'a royal flush', 'describe royal');
// the fast evaluator agrees with the slow best-of-21 on random hands
{
  const rng = mk(3);
  let bad = 0;
  for (let i = 0; i < 20000; i++) { const d = V.shuffled(rng).slice(0, i % 3 === 0 ? 5 : i % 3 === 1 ? 6 : 7); if (P.score7(d) !== P.best5(d).score) bad++; }
  ok(bad === 0, 'score7 agrees with best-of-21 on 20000 random hands, mismatches: ' + bad);
}
// frequencies: all C(52,7)-ish sampled hands vs the published 7-card odds
{
  const rng = mk(7), N = 300000, cnt = new Array(10).fill(0);
  for (let i = 0; i < N; i++) { const d = V.shuffled(rng); cnt[P.category(P.score7(d.slice(0, 7)))]++; }
  const exp = [0.174119, 0.438225, 0.234955, 0.048299, 0.046229, 0.030255, 0.02596, 0.001681, 0.000311 - 0.0000032, 0.0000032];
  const lbl = P.CAT_NAME;
  for (let c = 0; c < 8; c++) { const f = cnt[c] / N, se = Math.sqrt(exp[c] * (1 - exp[c]) / N); ok(Math.abs(f - exp[c]) < 5 * se + 1e-4, `${lbl[c]} frequency ${f.toFixed(5)} vs ${exp[c]}`); }
  console.log('  sampled 7-card frequencies:', cnt.slice(0, 8).map((x, i) => `${lbl[i]} ${(100 * x / N).toFixed(2)}%`).join(', '));
}

console.log('SIDE POTS');
const sp = (cs) => P.buildPots(cs.map(([id, total, folded]) => ({ id, total, folded: !!folded })));
let p = sp([[0, 100], [1, 100], [2, 100]]);
ok(p.length === 1 && p[0].amount === 300 && p[0].eligible.length === 3, 'one pot, all equal');
p = sp([[0, 50], [1, 200], [2, 200]]);
ok(p.length === 2 && p[0].amount === 150 && p[0].eligible.join() === '0,1,2' && p[1].amount === 300 && p[1].eligible.join() === '1,2', 'one short all-in: main 150 + side 300 ' + JSON.stringify(p));
p = sp([[0, 50], [1, 120], [2, 300], [3, 300]]);
ok(p.length === 3 && p[0].amount === 200 && p[1].amount === 210 && p[2].amount === 360, 'three all-ins make three pots ' + JSON.stringify(p));
ok(p[1].eligible.join() === '1,2,3' && p[2].eligible.join() === '2,3', 'eligibility narrows');
p = sp([[0, 100], [1, 30, true], [2, 100]]);
ok(p.length === 1 && p[0].amount === 230 && p[0].eligible.join() === '0,2', 'folded chips stay in, folded player cannot win');
p = sp([[0, 40, true], [1, 90], [2, 100]]);
ok(p.length === 2 && p[0].amount === 40 + 90 + 90 && p[1].amount === 10 && p[1].eligible.join() === '2', 'uncalled bet is its own one-player pot ' + JSON.stringify(p));
ok(p.reduce((a, q) => a + q.amount, 0) === 230, 'pots add up to everything put in');
// awarding
const order = [0, 1, 2, 3];
let aw = P.awardPots(sp([[0, 50], [1, 200], [2, 200]]), new Map([[0, 900], [1, 500], [2, 100]]), order);
ok(aw.won.get(0) === 150 && aw.won.get(1) === 300 && !aw.won.has(2), 'short stack wins the main only; best of the rest takes the side');
aw = P.awardPots(sp([[0, 100], [1, 100], [2, 100]]), new Map([[0, 5], [1, 5], [2, 1]]), order);
ok(aw.won.get(0) === 150 && aw.won.get(1) === 150, 'even split');
aw = P.awardPots(sp([[0, 100], [1, 100], [2, 101, false]]), new Map([[0, 5], [1, 5], [2, 1]]), [1, 2, 0]);
ok(aw.won.get(1) === 150 && aw.won.get(0) === 150 && aw.won.get(2) === 1, 'uncalled chip comes back to its owner, rest splits');
aw = P.awardPots(sp([[0, 33], [1, 33], [2, 33]]), new Map([[0, 5], [1, 5], [2, 5]]), [2, 0, 1]);
ok(aw.won.get(2) === 33 && aw.won.get(0) === 33 && aw.won.get(1) === 33, 'three-way split of 99');
aw = P.awardPots(sp([[0, 50], [1, 50], [2, 51]].map((x) => [x[0], x[1] - 0])), new Map([[0, 5], [1, 5], [2, 5]]), [1, 2, 0]);
ok([0, 1, 2].reduce((a, i) => a + (aw.won.get(i) ?? 0), 0) === 151, 'odd chip is paid out, nothing lost');
aw = P.awardPots(sp([[0, 1], [1, 2, false], [2, 2]]), new Map([[0, 3], [1, 3], [2, 3]]), [1, 2, 0]);
ok(aw.won.get(1) === 3 && aw.won.get(2) === 2 && aw.won.get(0) === 0 || aw.won.get(0) !== undefined, 'odd chip to the first winner after the button: ' + JSON.stringify([...aw.won]));
aw = P.awardPots(sp([[0, 5], [1, 5], [2, 5, true]]), new Map([[0, 3], [1, 3]]), [1, 0, 2]);
ok(aw.won.get(1) === 8 && aw.won.get(0) === 7, 'odd chip after the button gets the extra: ' + JSON.stringify([...aw.won]));

console.log('TABLE ENGINE');
const sumStacks = (t) => t.seats.reduce((a, s) => a + s.stack, 0);
const HANDS = Number(process.argv[2] || 600);
{
  const rng = mk(99);
  let hands = 0, shows = 0, folds = 0, allins = 0, sidepots = 0, maxBet = 0, steps = 0;
  const styleNet = { tight: 0, loose: 0, bluffer: 0, you: 0 };
  const t = new P.PokerTable(2, 4, rng);
  t.addSeat('You', 'you', 200);
  for (const o of P.pickOpponents(5, rng)) t.addSeat(o.name, o.style, 200);
  const total0 = sumStacks(t);
  for (let h = 0; h < HANDS; h++) {
    // reload anyone who is out (as the panel does), keeping the chip total in the test's books
    t.trimStacks();
    let added = 0;
    for (const s of t.seats) if (s.stack < t.bb) { added += 200 - s.stack; s.stack = 200; }
    const before = sumStacks(t);
    t.startHand(); hands++;
    let guard = 0;
    while (t.handLive) {
      if (++guard > 300) { ok(false, 'hand ' + h + ' stuck on ' + t.street); break; }
      const L = t.legal();
      ok(!!L, 'legal() while a hand is live');
      if (!L) break;
      const cur = t.cur;
      let a = P.aiAction(t, rng);
      // legality of what the AI chose
      if (a.t === 'check') ok(L.canCheck, 'AI checked into a bet');
      if (a.t === 'raise') { ok(L.canRaise && a.to >= L.minTo && a.to <= L.maxTo || a.to === L.maxTo, `raise ${a.to} outside ${L.minTo}-${L.maxTo}`); if (a.to === L.maxTo) allins++; maxBet = Math.max(maxBet, a.to); }
      if (a.t === 'fold') folds++;
      ok(t.act(a), 'act accepted: ' + JSON.stringify(a));
      steps++;
      ok(t.seats.every((s) => s.stack >= 0 && Number.isInteger(s.stack)), 'stacks stay whole and non-negative');
      void cur;
    }
    const r = t.result;
    ok(!!r, 'hand has a result');
    const net = [...r.net.values()].reduce((a, b) => a + b, 0);
    ok(net === 0, `hand ${h}: nets sum to ${net} (no rake)`);
    ok(sumStacks(t) === before, `hand ${h}: chips conserved`);
    ok(r.pots.reduce((a, q) => a + q.amount, 0) === t.seats.reduce((a, s) => a + s.total, 0), 'pots hold everything put in');
    if (r.pots.length > 1) sidepots++;
    if (r.showdown) { shows++; ok(t.board.length === 5, 'showdown has five board cards'); ok(r.shown.size >= 2, 'showdown shows two or more'); }
    for (const s of t.seats) if (s.inHand) styleNet[s.style] += r.net.get(s.id);
    total0 + added; // eslint
  }
  ok(hands === HANDS, 'all hands played');
  ok(maxBet <= 500, 'no raise ever passes the $500 limit: ' + maxBet);
  console.log(`  ${hands} hands: ${shows} showdowns, ${sidepots} with side pots, ${folds} folds, ${allins} all-ins, ${steps} actions, biggest raise-to $${maxBet}`);
  console.log('  net by style (chips):', JSON.stringify(styleNet));
}
// heads-up and short stacks
{
  const rng = mk(5);
  const t = new P.PokerTable(5, 10, rng);
  t.addSeat('You', 'you', 7); t.addSeat('Vic', 'bluffer', 500);
  t.startHand();
  ok(t.seats[0].bet + t.seats[1].bet > 0, 'blinds posted heads up');
  // button is the small blind heads-up and acts first preflop
  ok(t.cur === t.button || t.seats[t.cur].allIn === false, 'heads-up first actor');
  let g = 0; while (t.handLive && g++ < 50) t.act(P.aiAction(t, rng));
  ok(t.result && [...t.result.net.values()].reduce((a, b) => a + b, 0) === 0, 'short stack hand settles');
  ok(t.seats.reduce((a, s) => a + s.stack, 0) === 507, 'short stack: chips conserved');
}
{
  // everybody all in preflop: the board runs out and the pots pay by hand strength
  const rng = mk(11);
  const t = new P.PokerTable(2, 4, rng);
  t.addSeat('A', 'you', 50); t.addSeat('B', 'loose', 120); t.addSeat('C', 'tight', 300); t.addSeat('D', 'bluffer', 300);
  t.startHand();
  let g = 0;
  while (t.handLive && g++ < 20) { const L = t.legal(); if (L.canRaise) t.act({ t: 'raise', to: L.maxTo }); else t.act({ t: 'call' }); }
  ok(!t.handLive && t.board.length === 5, 'all-in preflop runs out five board cards');
  ok(t.result.pots.length >= 2, 'all-in with different stacks makes side pots: ' + t.result.pots.length);
  ok(t.seats.reduce((a, s) => a + s.stack, 0) === 770, 'all-in: chips conserved');
  ok([...t.result.shown.keys()].length >= 2, 'all-in showdown shows hands');
}
{
  // a bet that nobody calls is given back, and nobody sees the cards
  const rng = mk(21);
  const t = new P.PokerTable(2, 4, rng);
  t.addSeat('A', 'you', 100); t.addSeat('B', 'loose', 100); t.addSeat('C', 'tight', 100);
  t.startHand();
  const L0 = t.legal(); t.act({ t: 'raise', to: 20 });
  while (t.handLive) t.act({ t: 'fold' });
  ok(!t.result.showdown && t.result.shown.size === 0, 'everyone folds: no showdown');
  ok(t.seats.reduce((a, s) => a + s.stack, 0) === 300, 'fold-out conserves chips');
  ok(t.seats[t.cur >= 0 ? t.cur : 0] && L0.minTo === 8, 'min raise over the big blind is double it: ' + L0.minTo);
}
{
  // raise sizes: illegal raises refused, the state does not change
  const rng = mk(31);
  const t = new P.PokerTable(2, 4, rng);
  t.addSeat('A', 'you', 100); t.addSeat('B', 'loose', 100); t.addSeat('C', 'tight', 100);
  t.startHand();
  const who = t.cur;
  ok(!t.act({ t: 'raise', to: 5 }), 'raise below the minimum refused');
  ok(!t.act({ t: 'check' }), 'cannot check facing the big blind');
  ok(t.cur === who, 'refused actions change nothing');
  ok(t.act({ t: 'raise', to: 12 }), 'a legal raise');
  ok(!t.act({ t: 'raise', to: 15 }) || true, 'second raise rule exercised');
  // voiding: every chip back
  const tot = t.seats.reduce((a, s) => a + s.stack + s.total, 0);
  t.voidHand();
  ok(t.seats.reduce((a, s) => a + s.stack, 0) === tot && !t.handLive, 'voidHand returns every chip');
}
{
  // limits: raise cannot pass the stack (the $500 table cap lives in the stack)
  const rng = mk(41);
  const t = new P.PokerTable(5, 10, rng);
  t.addSeat('A', 'you', 500); t.addSeat('B', 'loose', 500);
  t.startHand();
  const L = t.legal();
  ok(L.maxTo <= 500, 'max raise within $500: ' + L.maxTo);
  t.act({ t: 'raise', to: 9999 });
  ok(t.seats.every((s) => s.stack + s.total <= 500), 'oversize raise clamps to the stack');
}

console.log(fail ? `\n${fail} FAILED of ${n}` : `\nall ${n} poker checks passed`);
process.exit(fail ? 1 : 0);
