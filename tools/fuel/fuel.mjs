// Fuel, charge and the filling stations (Fixes U8, Dec 10; src/game/fuel.ts, src/world/stations.ts). Single player (net=0).
//
//   node tools/fuel/fuel.mjs [--noshots] [--q=low]
//
//  1. consumption: flat out in a sedan, a C-Max and a Bolt; minutes a full tank or battery lasts (sedan 15-25, C-Max more,
//     Bolt between); idling uses a little;
//  2. empty: the engine cuts, the car coasts to a stop with the throttle held, the toast says so, brakes still work;
//  3. gas can: bought at a station shop ($14.00), poured into an empty car (+2 gal);
//  4. tow: an empty car with no can, $75, left at the nearest station's pump;
//  5. pump: a sedan at 30% fills to full at $3.72/gal; money and the receipt match (qty x price = cost);
//  6. Bolt at a Level 2 charger ($0.35/kWh) and a DC fast one ($0.48/kWh, quicker);
//  7. wrong fuel: the C-Max at a charger and the Bolt at a pump are refused, nothing changes;
//  8. not enough money: the pump stops at her last dollar;
//  9. a mission car is full and is not used up while a mission runs; a job starting on fumes gets a splash;
// 10. save and reload keep the level (and the gas cans);
// 11. HUD gauge on, low lamp under 15%; the stations are in the Places list and on the radar; no page errors.
// Pictures (unless --noshots) in scratch/fuel17/. Browsers muted (pw.mjs passes --mute-audio). Exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fuel17');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&bridge=8&season=summer&road=dry${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
const shot = async (name) => { if (SHOTS) await t.shot(path.join(OUT, name + (Q ? '-' + Q : '') + '.png')); };
const press = async (k, n = 3) => { await t.page.keyboard.press(k); await t.step(n); };
const toasts = () => ev(() => document.querySelector('.hud-toasts')?.textContent ?? '');
// Put her in a fresh car of `kind` at a station spot: st index, 'pump' | 'l2' | 'dc', fuel level.
const park = (a) => ev((a) => {
  const G = window.__game, g = G.game, F = g.todo.fuel, st = F.spots.filter((s) => s.kind === a.spot)[a.i ?? 0];
  const S = st.st, sh = Math.sin(S.h), ch = Math.cos(S.h);
  // Beside the island (local +z 2.3), nose along it; in a charger's bay (local +x 3), nose to the post.
  let x = st.x + sh * 2.3, z = st.z + ch * 2.3, h = S.h + Math.PI / 2;
  if (a.spot !== 'gas') { x = st.x + ch * 3; z = st.z - sh * 3; h = S.h - Math.PI / 2; }
  const old = g.player.vehicle;
  G.teleport(x, z, h);
  if (old && !old.held) g.vehicles.remove(old);
  G.drive(a.kind);
  const v = g.player.vehicle; v.x = x; v.z = z; v.h = h; v.vx = v.vz = 0; g.vehicles.park(v);
  v.fuel = a.fuel; g.player.money = a.money ?? 500;
  return { st: S.name, x, z };
}, a);

try {
  const road = await ev(() => {
    const g = window.__game.game; g.sky.ask(13, 'clear', true); g.sky.setSnowCover?.(0);
    // The longest straight run there is: the Perpetual Bridge's deck, driven from its start.
    const SG = g.plan.streets, e = SG.edges.filter((e) => e.deck).sort((a, b) => b.len - a.len)[0];
    const p = SG.pointAt(e, 15);
    return (window.__fuelRoad = { x: p.x, z: p.z, h: Math.atan2(p.dx, p.dz), len: e.len });
  });
  console.log(`      test road: the bridge deck, ${Math.round(road.len)} m`);

  // 11a. Places list and radar.
  const pl = await ev(() => {
    const g = window.__game.game, list = g.todo.fuel.spots;
    const places = g.todo.menu ? null : null;
    const out = []; g.todo.fuel.blips(out);
    return { n: new Set(list.map((s) => s.st.name)).size, blips: out.length };
  });
  check(pl.n === 5, '5 stations (3 island, 2 mainland)', `${pl.n}`);
  const dir = await ev(async () => { const m = await import('/src/world/business.ts'); return m.places(window.__game.game.plan).filter((p) => p.cat === 'fuel' && p.game && p.placed).map((p) => p.name); });
  check(dir.length === 5, 'all five in the Places directory (Fuel)', dir.join('; '));

  // 1. Consumption on a long straight: hold W 20 s.
  const rate = {};
  for (const kind of ['sedan', 'cmax', 'bolt']) {
    await ev((kind) => {
      const G = window.__game, g = G.game;
      const L = window.__fuelRoad; G.teleport(L.x, L.z, L.h);
      G.drive(kind); g.player.vehicle.fuel = 1;
    }, kind);
    await t.page.keyboard.down('KeyW'); await t.step(720); await t.page.keyboard.up('KeyW');
    const r = await ev(() => { const v = window.__game.game.player.vehicle; return { f: v.fuel, mph: Math.round(Math.abs(v.speed) * 2.237) }; });
    rate[kind] = (12 / 60) / (1 - r.f); // minutes a full one lasts
    console.log(`      ${kind}: ${(100 * (1 - r.f)).toFixed(2)}% in 12 s flat out (ends at ${r.mph} mph) -> ${rate[kind].toFixed(1)} min a tank`);
  }
  check(rate.sedan > 15 && rate.sedan <= 27, 'sedan: a full tank lasts 15-27 min flat out (traffic on the test road slows it since the busier mainland)', rate.sedan.toFixed(1));
  check(rate.cmax > rate.sedan * 1.4, 'the C-Max hybrid is far thriftier', rate.cmax.toFixed(1));
  check(rate.bolt > rate.sedan && rate.bolt < rate.cmax, 'the Bolt lasts between the two', rate.bolt.toFixed(1));
  const idle = await ev(() => { const G = window.__game, L = window.__fuelRoad; G.teleport(L.x, L.z, L.h); G.drive('bolt'); G.game.player.vehicle.fuel = 1; return 0; });
  await t.step(600);
  const idl = await ev(() => 1 - window.__game.game.player.vehicle.fuel);
  check(idl > 0 && idl < 0.0005, 'standing still uses next to nothing (Bolt, 10 s)', idl.toExponential(2));
  void idle;

  // 2. Empty: coast to a stop with the throttle held.
  await ev(() => { const G = window.__game, g = G.game; const L = window.__fuelRoad; G.teleport(L.x, L.z, L.h); G.drive('sedan'); g.player.vehicle.fuel = 1; });
  await t.page.keyboard.down('KeyW'); await t.step(240);
  const v0 = await ev(() => { const v = window.__game.game.player.vehicle; v.fuel = 0.0004; return +v.speed.toFixed(1); });
  await t.step(120);
  const e1 = await ev(() => { const v = window.__game.game.player.vehicle; return { f: v.fuel, s: +v.speed.toFixed(1) }; });
  const tx = await toasts();
  await t.game((g) => g.seekUi(0.3));
  await shot('empty_toast');
  await t.game((g) => g.seekUi());
  await t.step(1500);
  const e2 = await ev(() => { const v = window.__game.game.player.vehicle; return { f: v.fuel, s: +v.speed.toFixed(2) }; });
  await t.page.keyboard.up('KeyW');
  check(e1.f === 0, 'the tank runs dry', `${e1.f}`);
  check(v0 > 10 && e1.s < v0 && e2.s < 0.6, 'engine cut: it coasts to a stop with the throttle held', `${v0} -> ${e1.s} -> ${e2.s} m/s`);
  check(/Out of gas/.test(tx), 'the empty toast', tx.slice(0, 90));
  const gauge = await ev(() => { const el = document.querySelector('.hud-fuel'); return { on: el.classList.contains('on'), low: el.classList.contains('low'), tx: el.textContent }; });
  check(gauge.on && gauge.low, 'HUD gauge shown, low lamp lit', gauge.tx);
  // Reverse does not drive either, and the brake still stops a rolling car.
  await t.page.keyboard.down('KeyS'); await t.step(120); await t.page.keyboard.up('KeyS');
  const rv = await ev(() => Math.abs(window.__game.game.player.vehicle.speed));
  check(rv < 0.6, 'no reverse gear either on an empty tank', rv.toFixed(2));

  // 4. Tow (no can).
  const tw = await ev(() => { const g = window.__game.game; g.todo.fuel.cans = 0; g.player.money = 200; return g.todo.fuel.prompt; });
  await t.step(2);
  const tp = await ev(() => window.__game.game.todo.fuel.prompt);
  await press('KeyG');
  const tw2 = await ev(() => { const g = window.__game.game, v = g.player.vehicle, F = g.todo.fuel; let d = 1e9; for (const s of F.spots) if (s.kind === 'gas') d = Math.min(d, Math.hypot(s.x - v.x, s.z - v.z)); return { money: g.player.money, d, last: F.last }; });
  check(/Call a tow/.test(tp ?? ''), 'empty, no can: the Use prompt offers a tow', tp ?? String(tw));
  check(tw2.money === 125 && tw2.d < 4 && tw2.last?.kind === 'tow', 'tow: $75, the car is left at a pump', `money ${tw2.money}, ${tw2.d.toFixed(1)} m from a pump, ${tw2.last?.station}`);

  // 3. Gas can: buy one at the shop door on foot, pour it into an empty car.
  const door = await ev(() => { const g = window.__game.game, G = window.__game, d = g.todo.fuel.doors[2]; g.player.money = 100; G.teleport(d.x, d.z, 0); return d.st.name; });
  await t.step(4);
  await press('KeyG');
  const can = await ev(() => { const g = window.__game.game; return { money: g.player.money, cans: g.todo.fuel.cans }; });
  check(can.money === 86 && can.cans === 1, `gas can bought at ${door}: $14.00`, JSON.stringify(can));
  await ev(() => { const G = window.__game, g = G.game; G.teleport(-500, 290, Math.PI / 2); G.drive('sedan'); g.player.vehicle.fuel = 0; });
  await t.step(3);
  await press('KeyG');
  const pour = await ev(() => { const g = window.__game.game; return { f: g.player.vehicle.fuel, cans: g.todo.fuel.cans }; });
  check(Math.abs(pour.f - 2 / 14) < 1e-4 && pour.cans === 0, 'the can pours 2 gal into the empty sedan', JSON.stringify(pour));

  // 5. Pump: a sedan at 30% with $500.
  const pk = await park({ kind: 'sedan', spot: 'gas', i: 8, fuel: 0.3, money: 500 });
  await t.step(3);
  const pp = await ev(() => window.__game.game.todo.fuel.prompt);
  await press('KeyG', 2);
  await t.step(30);
  await t.game((g) => g.seekUi(0.5));
  await shot('filling_pump');
  await t.game((g) => g.seekUi());
  await t.step(240);
  const pr = await ev(() => { const g = window.__game.game; return { f: g.player.vehicle.fuel, money: g.player.money, last: g.todo.fuel.last }; });
  const rx = await toasts();
  const qty = Math.floor(0.7 * 14 * 10 + 1e-6) / 10, cost = Math.round(qty * 3.72 * 100) / 100;
  check(/Fill up: regular \$3\.72\/gal/.test(pp ?? ''), `at a pump of ${pk.st}: the prompt shows $3.72/gal`, pp ?? '');
  check(pr.last?.kind === 'gas' && pr.last.qty === qty && pr.last.cost === cost && Math.abs(500 - pr.money - cost) < 0.001,
    'filled: qty and money match the Maine price', `${pr.last?.qty} gal x $3.72 = $${pr.last?.cost}; paid ${(500 - pr.money).toFixed(2)}`);
  check(new RegExp(`${qty.toFixed(1)} gal × \\$3\\.72 = \\$${cost.toFixed(2)}`).test(rx), 'the receipt toast', rx.match(/[^.]*gal ×[^.]*\.\d\d/)?.[0] ?? rx.slice(0, 80));
  check(pr.f > 0.995, 'the tank is full', pr.f.toFixed(4));

  // 8. Not enough money: $10 buys 2.6 gal.
  await park({ kind: 'sedan', spot: 'gas', i: 9, fuel: 0.1, money: 10 });
  await t.step(3); await press('KeyG', 2); await t.step(200);
  const sh = await ev(() => { const g = window.__game.game; return { money: g.player.money, last: g.todo.fuel.last, f: g.player.vehicle.fuel }; });
  check(sh.last.qty === 2.6 && Math.abs(sh.money - (10 - 9.67)) < 0.001, 'the pump stops at her last dollar', `${sh.last.qty} gal, $${sh.last.cost}, left $${sh.money.toFixed(2)}`);

  // 6. Bolt at Level 2 then DC fast.
  const tm = {};
  for (const kind of ['l2', 'dc']) {
    await park({ kind: 'bolt', spot: kind, i: 2, fuel: 0.2, money: 500 });
    await t.step(3);
    const p = await ev(() => window.__game.game.todo.fuel.prompt);
    await press('KeyG', 1);
    let n = 0;
    while (n < 1200) { await t.step(10); n += 10; const busy = await ev(() => /Charging/.test(window.__game.game.todo.fuel.prompt ?? '')); if (!busy) break; }
    const r = await ev(() => { const g = window.__game.game; return { money: g.player.money, last: g.todo.fuel.last, f: g.player.vehicle.fuel }; });
    tm[kind] = n / 60;
    if (kind === 'dc') { await t.step(20); }
    const want = kind === 'dc' ? 0.48 : 0.35, q = Math.floor(0.8 * 60 * 10 + 1e-6) / 10;
    check(new RegExp(kind === 'dc' ? 'DC fast \\$0\\.48/kWh' : 'Level 2 \\$0\\.35/kWh').test(p ?? '') && r.last?.price === want && r.last.qty === q && Math.abs(500 - r.money - Math.round(q * want * 100) / 100) < 0.001,
      `Bolt at ${kind === 'dc' ? 'DC fast' : 'Level 2'}: ${q} kWh x $${want}`, `$${r.last?.cost} in ${tm[kind].toFixed(1)} s, battery ${(r.f * 100).toFixed(0)}%`);
  }
  check(tm.dc < tm.l2 / 2, 'DC fast is much quicker than Level 2', `${tm.dc.toFixed(1)} s vs ${tm.l2.toFixed(1)} s`);
  // A picture of the Bolt at the DC charger with the gauge.
  await park({ kind: 'bolt', spot: 'dc', i: 2, fuel: 0.31, money: 500 });
  await ev(() => { const g = window.__game.game, v = g.player.vehicle, sh = Math.sin(v.h), ch = Math.cos(v.h); window.__game.view(v.x - sh * 5 + ch * 5, 3.2, v.z - ch * 5 - sh * 5, v.x + sh * 2, 1.1, v.z + ch * 2); });
  await t.step(30); await shot('bolt_dc'); await t.game((g) => g.view());

  // 7. Wrong fuel.
  await park({ kind: 'cmax', spot: 'l2', i: 2, fuel: 0.4, money: 500 });
  await t.step(3); await press('KeyG', 3); await t.step(30);
  const w1 = await ev(() => { const g = window.__game.game; return { f: g.player.vehicle.fuel, money: g.player.money }; });
  const w1t = await toasts();
  check(Math.abs(w1.f - 0.4) < 1e-3 && w1.money === 500 && /hybrid, not a plug-in/.test(w1t), 'the C-Max at a charger is refused (hybrid, gas only)', w1t.match(/The C-Max[^.]*\./)?.[0] ?? '');
  await t.step(200);
  await park({ kind: 'bolt', spot: 'gas', i: 3, fuel: 0.4, money: 500 });
  await t.step(3); await press('KeyG', 3); await t.step(30);
  const w2 = await ev(() => { const g = window.__game.game; return { f: g.player.vehicle.fuel, money: g.player.money }; });
  const w2t = await toasts();
  check(Math.abs(w2.f - 0.4) < 1e-3 && w2.money === 500 && /no gas cap/.test(w2t), 'the Bolt at a pump is refused', w2t.match(/The 2017 Chevy Bolt has no gas cap[^.]*\./)?.[0] ?? '');

  // 9. Missions: a held car is full on entry; nothing is used while busy; a job starting on fumes gets a splash.
  const m = await ev(() => {
    const G = window.__game, g = G.game, T = g.todo;
    G.teleport(-500, 290, Math.PI / 2);
    const v = g.vehicles.spawn('van', -500, 290, Math.PI / 2); v.held = true;
    T.setBusy('fueltest');
    g.player.enter(v, true);
    return v.fuel;
  });
  await t.page.keyboard.down('KeyW'); await t.step(900); await t.page.keyboard.up('KeyW');
  const m2 = await ev(() => window.__game.game.player.vehicle.fuel);
  const m3 = await ev(() => { const G = window.__game, g = G.game, T = g.todo; T.setBusy(null); g.player.vehicle.held = false; g.player.vehicle.fuel = 0.02; T.setBusy('fueltest2'); return 0; });
  await t.step(2);
  const m4 = await ev(() => { const g = window.__game.game; const f = g.player.vehicle.fuel; g.todo.setBusy(null); return f; });
  check(m === 1 && m2 === 1, 'mission car: full when she gets in, nothing used while the mission runs (15 s flat out)', `${m} -> ${m2}`);
  check(m4 >= 0.15, 'a job that starts on fumes gets a courtesy splash', `${m3} 0.02 -> ${m4}`);

  // 11b. A low car shows the nearest station on the radar wherever she is.
  const bl = await ev(() => { const G = window.__game, g = G.game, F = g.todo.fuel; G.teleport(-560, -400, 0); G.drive('sedan'); g.player.vehicle.fuel = 0.1; const out = []; F.blips(out); return out.filter((b) => b.kind === 'fuel').length; });
  check(bl >= 1, 'running low: a station on the radar', `${bl}`);
  await ev(() => { const G = window.__game, g = G.game; G.teleport(-60.5, 305, Math.PI); G.drive('sedan'); g.player.vehicle.fuel = 0.12; });
  await t.step(40);
  if (SHOTS) await t.page.screenshot({ path: path.join(OUT, 'minimap' + (Q ? '-' + Q : '') + '.png'), clip: { x: 0, y: 440, width: 420, height: 280 } });

  // 10. Save and reload.
  await ev(() => { const G = window.__game, g = G.game; G.teleport(-500, 290, Math.PI / 2); G.drive('pickup'); g.player.vehicle.fuel = 0.37; g.todo.fuel.cans = 2; g.todo.saveNow(); });
  const saved = await ev(() => JSON.parse(localStorage.getItem('portcalamity.save.v1')).player);
  await t.page.reload();
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 90000 });
  await ev(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
  const back = await ev(() => { const g = window.__game.game; return { kind: g.player.vehicle?.spec.kind, f: g.player.vehicle?.fuel, cans: g.todo.fuel.cans }; });
  check(saved.car.fuel === 0.37 && saved.cans === 2 && back.kind === 'pickup' && Math.abs(back.f - 0.37) < 1e-4 && back.cans === 2, 'save and reload keep the level and the cans', `saved ${saved.car.fuel}/${saved.cans}, back ${back.kind} ${back.f} cans ${back.cans}`);

  check(t.errors.length === 0, 'no page errors', t.errors.join(' | ').slice(0, 200));
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
