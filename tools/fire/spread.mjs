// Fire that spreads, and the engine that answers it (push Dec 6, lane 4; src/sim/fire.ts). Single player (net=0).
//
//   node tools/fire/spread.mjs [--noshots] [--q=low]
//
// Parks a row of five sedans nose to tail on a street, sets the second one alight (health under the weapons' BURN_AT)
// and steps game time, watching:
//  - the first car goes up and is left a burning wreck (a blaze);
//  - the fire spreads: at least one more car of the row catches without being touched;
//  - never more fires than the cap at once;
//  - an engine is dispatched, drives the streets there, parks near the fire and its crew sprays (water on);
//  - every fire goes out, and the engine leaves;
//  - grass: in rain a blaze never lights grass; dry, it can (counted, not required);
//  - frame time with three fires burning in view against none (median ms of a drawn step, gl.finish);
//  - no page errors.
// Pictures in scratch/fire/. PASS/FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fire');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, width: 960, height: 540 });
try {
  // Set the scene: clear weather, a quiet straight street, a row of five parked sedans, her across the road watching.
  const row = await t.page.evaluate(() => {
    const G = window.__game, g = G.game;
    g.sky.ask(13, 'clear', true);
    const SG = g.plan.streets;
    const p = g.player;
    let best = null;
    for (const e of SG.edges) {
      if (e.deck || e.closed || e.oneWay || e.divided || e.len < 70) continue;
      const c = SG.pointAt(e, e.len / 2);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 200) continue;
      if (!best || d < best.d) best = { e, d };
    }
    const e = best.e, s0 = e.len / 2 - 14;
    const cars = [];
    const off = e.hw - 1.25;
    for (let k = 0; k < 5; k++) {
      const c = SG.pointAt(e, s0 + k * 6.2);
      const x = c.x - c.dz * off, z = c.z + c.dx * off;
      for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - x, o.z - z) < 5) g.vehicles.remove(o);
      const v = g.vehicles.spawn('sedan', x, z, Math.atan2(c.dx, c.dz));
      v.driver = null;
      cars.push(v);
    }
    window.__row = cars;
    const m = SG.pointAt(e, e.len / 2);
    const px = m.x + m.dz * (e.hw + 9), pz = m.z - m.dx * (e.hw + 9);
    G.teleport(px, pz, Math.atan2(m.x - px, m.z - pz));
    return { street: e.name, x: +m.x.toFixed(1), z: +m.z.toFixed(1) };
  });
  console.log('row on', row.street, 'at', row.x, row.z);
  await t.step(120);
  const fire = () => t.page.evaluate(() => {
    const g = window.__game.game, f = g.systems.find((s) => s.tag === 'fire');
    const row = window.__row.map((v) => (v.removed ? 'gone' : v.wreck ? 'wreck' : v.health < 20 ? 'fire' : Math.round(v.health)));
    let alight = 0;
    for (const v of g.vehicles.list) if (!v.wreck && !v.sunk && v.health < 20) alight++;
    return { ...f.info(), row, alight };
  });
  // Light the second car.
  await t.page.evaluate(() => { window.__row[1].health = 12; });
  let s, maxFires = 0, firstWreck = -1, spreadAt = -1, dispatchAt = -1, arriveAt = -1, sprayAt = -1, outAt = -1, leaveAt = -1, maxTrucks = 0;
  const kinds = new Set();
  let shotFire = false, shotSpray = false;
  for (let sec = 1; sec <= 300; sec++) {
    await t.step(60);
    s = await fire();
    maxFires = Math.max(maxFires, s.blazes.length + s.alight);
    maxTrucks = Math.max(maxTrucks, s.trucks.length);
    for (const k of s.trucks) kinds.add(k.kind);
    if (firstWreck < 0 && s.row[1] === 'wreck') firstWreck = sec;
    const others = s.row.filter((r, i) => i !== 1 && (r === 'wreck' || r === 'fire')).length;
    if (spreadAt < 0 && others > 0) spreadAt = sec;
    if (dispatchAt < 0 && s.stats.dispatched > 0) dispatchAt = sec;
    if (arriveAt < 0 && s.stats.arrived > 0) arriveAt = sec;
    if (sprayAt < 0 && s.trucks.some((k) => k.spraying > 0)) sprayAt = sec;
    if (outAt < 0 && arriveAt > 0 && s.blazes.length === 0 && s.alight === 0) outAt = sec;
    if (leaveAt < 0 && outAt > 0 && s.trucks.every((k) => k.state === 'leave')) leaveAt = sec;
    if (sec % 10 === 0) console.log(`t=${sec}s row ${s.row.join(',')} blazes ${s.blazes.length} trucks ${s.trucks.map((k) => `${k.state}@${k.d}m/${k.spraying}`).join(' ')}${t.errors.length ? ' ERRORS ' + t.errors.length : ''}`);
    if (SHOTS && !shotFire && firstWreck > 0 && sec >= firstWreck + 3) { shotFire = true; await t.shot(path.join(OUT, 'burning.png')); }
    if (SHOTS && !shotSpray && sprayAt > 0 && sec >= sprayAt + 1) {
      shotSpray = true;
      // Put her where she can see the crew at work.
      await t.page.evaluate(() => {
        const G = window.__game, g = G.game, f = g.systems.find((x) => x.tag === 'fire'), k = f.trucks[0];
        if (!k) return;
        const c = k.crew[0]?.p ?? k.v, h = k.crew[0] ? k.crew[0].p.h : k.v.h;
        // Behind and to one side of the firefighter, looking past her at the fire.
        const x = c.x - Math.sin(h) * 6 + Math.cos(h) * 5, z = c.z - Math.cos(h) * 6 - Math.sin(h) * 5;
        G.teleport(x, z, h - 0.5);
      });
      await t.step(10);
      await t.shot(path.join(OUT, 'spraying.png'));
    }
    if (leaveAt > 0 && sec > leaveAt + 2) break;
  }
  console.log('final', JSON.stringify(s.stats), 'row', s.row.join(','));
  check(firstWreck > 0, 'the lit car goes up and is left a burning wreck', `at ${firstWreck}s`);
  check(spreadAt > 0, 'the fire spreads along the row by itself', `first neighbour alight at ${spreadAt}s; row ${s.row.join(',')}`);
  check(maxFires <= 6, 'never more than the cap of fires at once', `max ${maxFires}`);
  check(dispatchAt > 0, 'an engine is dispatched', `at ${dispatchAt}s`);
  check(arriveAt > 0, 'the engine drives there and parks near the fire', `at ${arriveAt}s`);
  check(sprayAt > 0, 'the crew sprays water', `at ${sprayAt}s`);
  check(outAt > 0, 'every fire goes out', `at ${outAt}s`);
  check(leaveAt > 0, 'the engine leaves', `at ${leaveAt}s`);
  check(maxTrucks <= 2, 'at most two engines', `max ${maxTrucks}`);
  check(kinds.size === 1 && kinds.has('engine'), 'the engine is Engine No. 9 (kind engine), not a dressed wrecker', [...kinds].join(','));

  // Grass: never in rain.
  const rain = await t.page.evaluate(async () => {
    const G = window.__game, g = G.game, f = g.systems.find((x) => x.tag === 'fire');
    g.sky.ask(13, 'rain', true);
    const p = g.player, before = f.stats.grass;
    const b = f.light('wreck', p.x + 6, p.z + 6, null, 0);
    for (let i = 0; i < 40; i++) G.step(60);
    const after = f.stats.grass;
    g.sky.ask(13, 'clear', true);
    return { lit: !!b, grass: after - before };
  });
  if (t.errors.length) console.log('errors so far', t.errors.length);
  check(rain.lit && rain.grass === 0, 'in rain no grass catches', `grass lit ${rain.grass}`);

  // Frame time: none against three fires in view.
  const ft = await t.page.evaluate(() => {
    const G = window.__game, g = G.game, f = g.systems.find((x) => x.tag === 'fire');
    for (const k of [...f.trucks]) f.removeTruck(k);
    while (f.blazes.length) f.out(0, false);
    const gl = g.renderer.getContext();
    const time = () => { const a = []; for (let i = 0; i < 90; i++) { const t0 = performance.now(); G.step(1); gl.finish(); a.push(performance.now() - t0); } a.sort((x, y) => x - y); return +a[45].toFixed(2); };
    const p = g.player, sh = Math.sin(p.person.h), ch = Math.cos(p.person.h);
    time();
    const none = time();
    for (let k = 0; k < 3; k++) f.light('wreck', p.x + sh * (14 + k * 5) + ch * (k - 1) * 4, p.z + ch * (14 + k * 5) - sh * (k - 1) * 4, null, 9);
    // (Keep the department home: this is the fires' own cost.)
    f.dispatch = () => {};
    time();
    const three = time();
    return { none, three, blazes: f.blazes.length };
  });
  // (The machine these run on is shared and noisy: within half again plus 2 ms is a pass; the numbers are printed.)
  check(ft.blazes === 3 && ft.three < ft.none * 1.5 + 2, 'frame time with three fires', `${ft.none} ms -> ${ft.three} ms (median drawn step)`);
  if (SHOTS) await t.shot(path.join(OUT, 'three.png'));
  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
