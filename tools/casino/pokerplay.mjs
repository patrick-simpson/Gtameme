// A scripted sit-and-play of Texas Hold'em in the real game:  node tools/casino/pokerplay.mjs [hands=20] [--dist] [--shots=dir]
//  sits at the poker table, plays N hands through the panel's own buttons (calls, folds, raises, an all-in), checks the money
//  adds up to the dollar after standing up, that every hand was reported (kind 'poker'), and that a reload (pagehide) in the
//  middle of a hand gives the stakes back. Then the phone and desktop layouts are shot and checked for overflow.
import { boot } from '../pw.mjs';
import path from 'node:path';

const HANDS = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 20);
const dist = process.argv.includes('--dist');
const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8) || 'scratch/poker';
let fail = 0;
// DOM clicks: a 3D scene renders behind the panel, so Playwright's wait-for-stable checks would be slow
const click = (page, sel) => page.evaluate((q) => { const el = document.querySelector(q); if (!el) throw new Error('no ' + q); el.click(); }, sel);
const ok = (c, m) => { if (!c) { fail++; console.log('  FAIL', m); } else console.log('  ok  ', m); };

async function session(opts, label, hands, tour) {
  const t = await boot({ query: 'net=0&stage=4', dist, ...opts });
  const { page } = t;
  await t.game((g) => { g.setTime(11); g.step(30); });
  // short AI think times, so 20 hands take seconds, not minutes
  await page.evaluate(() => { const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(f, (ms >= 250 && ms <= 1100 ? 15 : ms), ...a); });
  const start = await t.game((g) => {
    const G = window.__game.game, f = G.todo.casino, s = f.seats.find((q) => q.kind === 'poker');
    G.player.money = 1000;
    g.teleport(s.x, s.z + 1, 0); g.step(30);
    G.player.health = 100;
    window.__pk = { seat: s.id, seats: f.seats.filter((q) => q.kind === 'poker').length, plays: [] };
    f.onPlay((p) => window.__pk.plays.push({ kind: p.kind, net: p.net }));
    return { cash: G.player.money, seats: window.__pk.seats, seat: s.id };
  });
  ok(start.seats >= 4, `${label}: poker seats on the floor: ${start.seats}`);
  await t.game(() => { const G = window.__game.game; G.todo.casino.sitAt(window.__pk.seat); });
  await page.waitForSelector('.pk .pk-intro', { timeout: 5000 });
  if (tour) await t.shot(`${shots}/${label}-intro.png`);
  await click(page, '[data-a="blind"][data-v="1"]');
  await click(page, '[data-a="buyin"][data-v="200"]');
  await click(page, '[data-a="sit"]');
  await page.waitForSelector('.pk .pk-felt', { timeout: 5000 });
  const opp = await page.$$eval('.pk-opp', (e) => e.length);
  ok(opp >= 3 && opp <= 5, `${label}: ${opp} AI players`);
  const roll = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  let hand = 0, shotMid = false, shotEnd = false, raises = 0, allins = 0, folds = 0, showdowns = 0;
  const t0 = Date.now();
  while (hand < hands && Date.now() - t0 < 270000) {
    const st = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      if (q('[data-a="next"]')) return 'next';
      if (q('.pk-act [data-a="call"]')) return 'act';
      if (q('.pk-add')) return 'broke';
      return 'wait';
    });
    if (st === 'wait') { await page.waitForTimeout(30); continue; }
    if (st === 'broke') { await click(page, '[data-a="add"][data-v="0"]'); continue; }
    if (st === 'next') {
      hand++;
      const sd = await page.evaluate(() => /pair|straight|flush|house|kind|high|royal/.test(document.querySelector('.pk-tag.x, .pk-opp .pk-tag')?.textContent ?? '') );
      void sd;
      if (!shotEnd && hand >= 3 && tour) { shotEnd = true; await t.shot(`${shots}/${label}-result.png`); }
      if (hand >= hands) break;
      await click(page, '[data-a="next"]');
      continue;
    }
    // her turn
    if (!shotMid && tour && await page.evaluate(() => document.querySelectorAll('.pk-board .bj-card:not(.empty)').length >= 3)) { shotMid = true; await t.shot(`${shots}/${label}-turn.png`); }
    const r = roll();
    const canRaise = await page.$('.pk-act [data-a="raise"]');
    if (r < 0.12) { await click(page, '[data-a="fold"]'); folds++; }
    else if (r < 0.15 && canRaise) { await click(page, '[data-a="all"]'); allins++; }
    else if (r < 0.27 && canRaise) { await click(page, '[data-a="half"]'); await click(page, '[data-a="raise"]'); raises++; }
    else await click(page, '.pk-act [data-a="call"]');
    await page.waitForTimeout(10);
  }
  ok(hand >= hands, `${label}: ${hand} hands played (${raises} raises, ${allins} all-ins, ${folds} folds)`);
  const out = await t.game(() => {
    const G = window.__game.game, f = G.todo.casino;
    const msg = document.querySelector('.pk .cg-msg')?.textContent ?? '';
    f.leave();
    return { cash: Math.floor(G.player.money), plays: window.__pk.plays, msg, open: f.info().open };
  });
  const sum = out.plays.reduce((a, p) => a + p.net, 0);
  ok(out.plays.length >= hands - 1 && out.plays.every((p) => p.kind === 'poker'), `${label}: ${out.plays.length} hands reported to the board as poker`);
  ok(out.cash === start.cash + sum, `${label}: cash $${out.cash} = $${start.cash} + reported net $${sum}`);
  ok(!out.open, `${label}: panel closed after leaving`);
  if (tour) {
    // a reload mid-hand: stake comes back, the hand is cancelled
    await t.game((g) => { const G = window.__game.game; G.player.money = 1000; g.teleport(G.todo.casino.seats.find((q) => q.id === window.__pk.seat).x, G.todo.casino.seats.find((q) => q.id === window.__pk.seat).z + 1, 0); g.step(30); G.todo.casino.sitAt(window.__pk.seat); });
    await page.waitForSelector('.pk .pk-intro');
    await click(page, '[data-a="buyin"][data-v="100"]'); await click(page, '[data-a="sit"]');
    await page.waitForSelector('.pk-act [data-a="call"], [data-a="next"]', { timeout: 8000 });
    await page.evaluate(() => { document.querySelector('.pk-act [data-a="raise"]')?.click(); });
    const mid = await t.game(() => Math.floor(window.__game.game.player.money));
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const after = await t.game(() => ({ cash: Math.floor(window.__game.game.player.money), open: window.__game.game.todo.casino.info().open }));
    ok(after.cash === 1000 && !after.open, `${label}: pagehide mid-hand returned the stake (cash $${mid} -> $${after.cash})`);
  }
  const errs = t.errors.slice();
  ok(errs.length === 0, `${label}: no page errors ${errs.length ? JSON.stringify(errs).slice(0, 300) : ''}`);
  return t;
}

async function layout(opts, label) {
  const t = await boot({ query: 'net=0&stage=4', dist, ...opts });
  const { page } = t;
  await t.game((g) => { g.setTime(11); g.step(30); });
  await page.evaluate(() => { const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(f, (ms >= 250 && ms <= 1100 ? 15 : ms), ...a); });
  await t.game((g) => { const G = window.__game.game, f = G.todo.casino, s = f.seats.find((q) => q.kind === 'poker'); G.player.money = 1000; g.teleport(s.x, s.z + 1, 0); g.step(30); f.sitAt(s.id); });
  await page.waitForSelector('.pk .pk-intro');
  await t.shot(`${shots}/${label}-intro.png`);
  await click(page, '[data-a="buyin"][data-v="200"]'); await click(page, '[data-a="sit"]');
  // play to the flop, on her turn
  for (let i = 0; i < 80; i++) {
    const s = await page.evaluate(() => ({ board: document.querySelectorAll('.pk-board .bj-card:not(.empty)').length, act: !!document.querySelector('.pk-act [data-a="call"]'), next: !!document.querySelector('[data-a="next"]') }));
    if (s.board >= 3 && s.act) break;
    if (s.next) await click(page, '[data-a="next"]'); else if (s.act) await click(page, '.pk-act [data-a="call"]');
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(200);
  await t.shot(`${shots}/${label}-turn.png`);
  const o = await page.evaluate(() => {
    const body = document.querySelector('.cf-body'), card = document.querySelector('.cf-card');
    const btn = document.querySelector('.pk-act [data-a="call"]')?.getBoundingClientRect();
    return { sw: body.scrollWidth, cw: body.clientWidth, sh: body.scrollHeight, ch: body.clientHeight, vw: innerWidth, vh: innerHeight, btnBottom: btn ? Math.round(btn.bottom) : -1, cardW: Math.round(card.getBoundingClientRect().width) };
  });
  ok(o.sw <= o.cw + 1, `${label}: no sideways overflow (${o.sw} <= ${o.cw})`);
  console.log(`  ${label}: viewport ${o.vw}x${o.vh}, panel content ${o.sh}px in ${o.ch}px (scrolls: ${o.sh > o.ch + 1}), action button bottom ${o.btnBottom}`);
  ok(o.btnBottom > 0 && o.btnBottom <= o.vh, `${label}: the action buttons are on screen`);
  ok(t.errors.length === 0, `${label}: no page errors`);
  await t.close();
}

console.log('POKER: scripted sit-and-play');
const t1 = process.argv.includes('--layouts') ? null : await session({ width: 1280, height: 720 }, 'desktop', HANDS, true);
if (t1) await t1.close();
if (process.argv.includes('--nolayout')) process.exit(fail ? 1 : 0);
console.log('POKER: layouts');
await layout({ width: 1280, height: 720 }, 'desk');
await layout({ width: 360, height: 640, mobile: false }, 'phone-portrait');
await layout({ mobile: true }, 'phone-landscape');
console.log(fail ? `\n${fail} FAILED` : '\nall poker play checks passed');
process.exit(fail ? 1 : 0);
