// Dec 6 lane 5: AI rivals in solo street races (game/rivals.ts). Offline (net=0), real time, no sound.
//
//   node tools/race/rivals.mjs [--routes "The Ledger Loop,Downtown Circuit"] [--noshots] [--dist]
//
// For each route: a car at the marker, the race started alone with rivals, the player driven along the route by script
// (13 m/s, about a careful player's pace, on the left), and every rival watched ten times a second until the podium:
//  - every rival finishes (how 1) and is on the podium, in time order with the player;
//  - no rival goes more than 10 s without making 3 m of headway before it finishes (crashes and recoveries allowed);
//  - no rival's middle is ever inside a building or wall (game.col.pointBlocked at the car's height);
//  - the player's own time is the race clock (records stay comparable), and no record names a rival.
// Prints PASS / FAIL per check and ALL PASS; exits 1 on a FAIL. Pictures in shots/rivals-*.png unless --noshots.

import { boot } from '../pw.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const ROUTES = arg('--routes', 'The Ledger Loop,Downtown Circuit').split(',');
const SHOTS = !process.argv.includes('--noshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ start: true, query: 'net=0&q=low', dist: process.argv.includes('--dist') });
await t.page.evaluate(() => { window.__game.freeze(false); });
const R = (fn, a) => t.page.evaluate(`(${fn.toString()})(window.__game.game.todo.racing, window.__game, ${JSON.stringify(a ?? null)})`);

for (const name of ROUTES) {
  console.log(`-- ${name}`);
  const r = await R((rc, G, name) => {
    const g = G.game, r = rc.def(g.todo.jobs.races.find((x) => x.name === name)?.idx ?? -1);
    if (!r) return null;
    const p = g.systems.find((s) => s && s.constructor && s.constructor.name === 'Police'); g.player.heat = 0; if (p) p.clear();
    const h = Math.atan2(r.cps[0].x - r.start.x, r.cps[0].z - r.start.z);
    G.teleport(r.start.x, r.start.z, h);
    const v = g.vehicles.spawn('sedan', r.start.x, r.start.z, h); g.player.enter(v, true); g.cam.snap();
    rc.withRivals = true;
    rc.call(r);
    return { idx: r.idx, laps: r.laps, n: r.cps.length, par: r.par };
  }, name.trim());
  if (!r) { check(false, `route ${name} exists`); continue; }
  const grid = await (async () => { for (let i = 0; i < 40; i++) { const x = await R((rc) => rc.info()); if (x.phase === 'grid') return x; await sleep(100); } return null; })();
  check(!!grid && grid.rivals.length >= 3 && grid.rivals.length <= 5, 'alone: the grid has 3-5 rivals', grid ? grid.rivals.map((x) => `${x.name} (${x.style}, ${x.kind})`).join(', ') : 'no grid');
  // The watcher and the scripted player.
  await R((rc, G) => {
    const g = G.game, W = window.__rv = { samples: 0, inWall: 0, walls: [], stuck: {}, lastMove: {}, maxStuck: {}, t0: performance.now(), blips: 0 };
    let pts = null, seg = 0, along = 0, last = performance.now();
    const speed = 13, side = 3.5;
    W.id = setInterval(() => {
      const now = performance.now();
      if (rc.phase === 'race' || rc.phase === 'done') {
        for (const c of rc.rivals.cars()) {
          const v = c.v;
          if (c.how || !v) continue;
          W.samples++;
          const x = { id: c.id, x: v.x, z: v.z };
          if (g.col.pointBlocked(v.x, v.z, v.y + 0.7)) { W.inWall++; if (W.walls.length < 5) W.walls.push(`${c.name}@${v.x.toFixed(0)},${v.z.toFixed(0)}`); }
          const lm = W.lastMove[x.id];
          if (!lm || Math.hypot(x.x - lm.x, x.z - lm.z) > 3) W.lastMove[x.id] = { x: x.x, z: x.z, t: now };
          else W.maxStuck[x.id] = Math.max(W.maxStuck[x.id] ?? 0, (now - lm.t) / 1000);
        }
        const out = []; rc.blips(out); W.blips = Math.max(W.blips, out.filter((b) => b.kind === 'giver').length);
      }
      const v = g.player.vehicle;
      if (!v) return;
      if (rc.phase !== 'race') { last = now; if (['podium', 'idle'].includes(rc.phase)) clearInterval(W.id); return; }
      if (!pts) pts = rc.path();
      let d = speed * (now - last) / 1000; last = now;
      while (d > 0 && seg < pts.length - 1) {
        const a = pts[seg], b = pts[seg + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
        if (along + d < L) { along += d; d = 0; } else { d -= L - along; along = 0; seg++; }
      }
      if (seg >= pts.length - 1) { seg = pts.length - 2; along = Math.hypot(pts[seg + 1].x - pts[seg].x, pts[seg + 1].z - pts[seg].z); }
      const a = pts[seg], b = pts[seg + 1], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, k = along / L, dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
      v.x = a.x + (b.x - a.x) * k + dz * side; v.z = a.z + (b.z - a.z) * k - dx * side; v.h = Math.atan2(dx, dz);
      v.vx = dx * speed * 0.2; v.vz = dz * speed * 0.2; v.vy = 0;
    }, 100);
  });
  // Pictures: just after GO, and mid-race behind a rival.
  let shot = 0;
  const t0 = Date.now();
  let end = null;
  while (Date.now() - t0 < 300000) {
    const x = await R((rc) => ({ phase: rc.phase, rt: rc.info().rt, board: rc.info().board, rivals: rc.rivals.info() }));
    if (SHOTS && x.phase === 'race' && ((shot === 0 && x.rt > 3000) || (shot === 1 && x.rt > 25000))) {
      await t.shot(`shots/rivals-${r.idx}-${shot}.png`); shot++;
      console.log(`      ${(x.rt / 1000).toFixed(0)} s: ${x.board.join(' | ')}`);
    }
    if (x.phase === 'podium') { end = await R((rc) => rc.info()); break; }
    await sleep(1000);
  }
  if (SHOTS && end) await t.shot(`shots/rivals-${r.idx}-podium.png`);
  const W = await t.page.evaluate(() => window.__rv);
  const res = end ? end.results : [];
  console.log('      results: ' + res.map((q) => `${q.place}.${q.name}${q.how === 1 ? ' ' + (q.total / 1000).toFixed(1) : ' out'}`).join('  '));
  console.log('      rivals: ' + (end ? end.rivals.map((q) => `${q.name}: recovered ${q.recovered}, longest no-headway ${q.maxStuck}s`).join('; ') : ''));
  console.log('      marshal: ' + (await R((rc) => rc.rivals.backs.join(' / '))));
  const riv = res.filter((q) => q.id < 0);
  check(!!end && riv.length >= 3 && riv.every((q) => q.how === 1), 'every rival finished and is on the podium', `${riv.filter((q) => q.how === 1).length}/${riv.length}`);
  const fin = res.filter((q) => q.how === 1);
  check(fin.every((q, i) => !i || q.total >= fin[i - 1].total), 'the podium is in time order, player and rivals together');
  const ms = Object.values(W.maxStuck);
  check(Math.max(0, ...ms) <= 10, 'no rival stuck (no 3 m of headway) for more than 10 s', `longest ${Math.max(0, ...ms).toFixed(1)} s`);
  check(W.inWall === 0 && W.samples > 100, 'no rival inside a wall or building', `${W.inWall} of ${W.samples} samples${W.walls.length ? ': ' + W.walls.join(' ') : ''}`);
  check(W.blips >= 3, 'the rivals are on the radar', `${W.blips} blips`);
  const me = res.find((q) => q.id >= 0);
  check(!!me && (me.how !== 1 || me.total > 0), "the player's own time is on the podium", me ? `${me.place}. ${(me.total / 1000).toFixed(1)} s` : 'missing');
  const recs = end ? end.records.find((q) => q.route === name.trim()) : null;
  check(!recs || !recs.rec || recs.rec.raceBy === 'you', 'no record names a rival', JSON.stringify(recs?.rec ?? null));
  await R((rc) => { if (rc.phase === 'podium') rc.abort(); });
  await sleep(500);
  const left = await t.page.evaluate(() => window.__game.game.vehicles.list.filter((v) => v.held && v !== window.__game.game.player.vehicle).length);
  check(left === 0, 'the rival cars are gone after the podium', `${left} left`);
}
check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
