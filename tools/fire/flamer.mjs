// The flamethrower, "Patio Heater" (Dec 9, fire part two, unit 4; src/ent/flamer.ts, weapons.ts slot 6). Single player (net=0).
//
//   node tools/fire/flamer.mjs [--noshots] [--q=low]
//
//  1. buy: Forms & Rounds sells it for $650 (a full tank) once the Molotovs are owned; select: the wand in her hands, the
//     pack on her back, the hose between, the pilot lit; the model is the Blender file (public/models/flamer.glb);
//  2. hold fire (the game's own fire input): a stream about 8 m out, tongues flying, fuel draining 5 a second;
//  3. fuel runs out, the tank is swapped (reload) from the spares;
//  4. the stream stops at a wall;
//  5. a car in the stream catches in about 2-3 s;
//  6. a walker in it catches at once; 7. a prop where it lands catches;
//  8. arson is raised; 9. cap: with the fire cap full no brief fires are left, and fires never pass MAX_BLAZES;
//  10. frame time with the stream on and off; 11. no page errors; 12. a phone: holding the touch FIRE key burns.
// Pictures (unless --noshots) in scratch/fire6/: the weapon equipped (tank on back, pilot lit), the stream at dusk hitting
// a car, at night lighting the street. Browsers muted (pw.mjs passes --mute-audio). PASS/FAIL per check; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fire6');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
const shot = async (name) => { if (SHOTS) await t.shot(path.join(OUT, name + (Q ? '-' + Q : '') + '.png')); };
try {
  const st = await ev(() => {
    const G = window.__game, g = G.game;
    g.sky.ask(13, 'clear', true);
    g.sky.setSnowCover(0);
    const SG = g.plan.streets, p = g.player;
    let best = null;
    for (const e of SG.edges) {
      if (e.deck || e.closed || e.oneWay || e.len < 150) continue;
      const c = SG.pointAt(e, e.len / 2), d = Math.hypot(c.x - p.x, c.z - p.z);
      const a = SG.pointAt(e, e.len / 2 - 70), b = SG.pointAt(e, e.len / 2 + 70);
      const score = d + (1 - Math.abs(a.dx * b.dx + a.dz * b.dz)) * 40000;
      if (!best || score < best.score) best = { e, score };
    }
    const e = best.e, m = SG.pointAt(e, e.len / 2);
    window.__st = { x: m.x, z: m.z, dx: m.dx, dz: m.dz, hw: e.hw };
    const f = (window.__f = g.systems.find((s) => s.tag === 'fire'));
    f.dispatch = () => {};
    window.__F = g.player.weapons.flamer;
    window.__M = g.player.weapons.molotov;
    window.__at = (s, side = 0) => { const S = window.__st; return { x: S.x + S.dx * s - S.dz * side, z: S.z + S.dz * s + S.dx * side, h: Math.atan2(S.dx, S.dz) }; };
    window.__spawn = (kind, s, side = 0) => { const a = window.__at(s, side); const v = g.vehicles.spawn(kind, a.x, a.z, a.h); v.driver = null; return v; };
    window.__clear = () => {
      for (const k of [...f.trucks]) f.removeTruck(k);
      while (f.blazes.length) f.out(0, false);
      const M = window.__M;
      while (M.pools.length) { for (const h of M.pools[0].fires) h.stop(); M.pools.shift(); }
      for (const b of [...M.burners]) b.t = 0;
      const F = window.__F;
      while (F.puddles.length) { F.puddles[0].fire?.stop(); F.puddles.shift(); }
      const S = window.__st;
      for (const o of [...g.vehicles.list]) if (o !== g.player.vehicle && Math.hypot(o.x - S.x, o.z - S.z) < 150) g.vehicles.remove(o);
      g.player.heat = 0;
    };
    // Hold the trigger n frames (the game's own fire input), then let go.
    window.__burn = (n) => { const G = window.__game, g = G.game; g.input.press('fire'); for (let i = 0; i < n; i++) G.step(1); g.input.held.delete('fire'); G.step(1); };
    window.__clear();
    window.__crimes = [];
    g.on('crime', (c) => window.__crimes.push(c.kind));
    return { street: e.name };
  });
  console.log('street', st.street);

  // ── 1. Buy and select ──
  const buy = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons, shops = g.todo.shops;
    const A = shops.list.find((s) => s.letter === 'A').at;
    w.clear(); w.give('pistol', 24); w.give('molotov', 2); w.select(0);
    g.player.money = 2000;
    G.teleport(A.x, A.z + 1.5, Math.PI);
    G.step(5);
    const prompt = shops.prompt;
    g.input.press('interact'); G.step(2); g.input.held.delete('interact');
    G.step(30);
    return { prompt, owned: w.owned[6], mag: w.mags[6], spare: w.spare[6], slot: w.slot, money: g.player.money, name: w.spec.name };
  });
  check(/Patio Heater/.test(buy.prompt || '') && buy.owned && buy.mag === 100 && buy.money === 1350 && buy.slot === 6, 'buy: Forms & Rounds sells the Patio Heater, a full tank, for $650', JSON.stringify(buy));
  await t.page.waitForTimeout(2500);
  const eq = await ev(() => {
    const G = window.__game, g = G.game, a = window.__at(-30, window.__st.hw + 4);
    G.teleport(a.x, a.z, a.h); G.step(20);
    const i = window.__F.info();
    let meshes = 0;
    window.__F.wand.traverse((o) => { if (o.isMesh) meshes++; });
    return { wand: i.wand, pack: i.shown, hose: i.hose, pilot: i.pilot, meshes, blender: !!window.__F.wand.getObjectByName('flamer_wand'), ammoText: document.querySelector('.hud-arm-mag')?.textContent, res: document.querySelector('.hud-arm-res')?.textContent };
  });
  check(eq.wand && eq.pack && eq.hose && eq.pilot && eq.blender, 'select: wand in hand (the Blender model), pack on her back, hose, pilot lit', JSON.stringify(eq));
  check(/Fuel 100%/.test(eq.ammoText || ''), 'HUD: a fuel gauge', `${eq.ammoText}${eq.res}`);

  if (SHOTS) {
    await ev(() => {
      const G = window.__game, g = G.game;
      g.sky.ask(17.6, 'clear', true);
      G.step(10);
      const p = g.player.person, s = Math.sin(p.h), c = Math.cos(p.h);
      // Behind her and off to her right, so the pack, the hose and the wand all show.
      G.view(p.x - s * 1.7 - c * 1.3, p.y + 1.55, p.z - c * 1.7 + s * 1.3, p.x + s * 0.3, p.y + 1.0, p.z + c * 0.3);
      G.step(4);
    });
    await t.page.waitForTimeout(1500);
    await ev(() => window.__game.step(2));
    await shot('1-equipped-back');
    await ev(() => {
      const G = window.__game, g = G.game, p = g.player.person, s = Math.sin(p.h), c = Math.cos(p.h);
      // In front, low, close on the nozzle and the pilot.
      G.view(p.x + s * 1.1 - c * 0.7, p.y + 1.05, p.z + c * 1.1 + s * 0.7, p.x + s * 0.4 - c * 0.2, p.y + 0.75, p.z + c * 0.4 + s * 0.2);
      G.step(2);
    });
    await t.page.waitForTimeout(600);
    await shot('2-equipped-pilot');
    await ev(() => window.__game.view());
  }

  // ── 2. Hold fire out along the street ──
  const fire = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons, F = window.__F, a = window.__at(-30, 0);
    g.sky.ask(13, 'clear', true);
    G.teleport(a.x, a.z, a.h); G.step(10);
    const m0 = w.mags[6], t0 = F.stats.tongues;
    g.input.press('fire');
    for (let i = 0; i < 60; i++) G.step(1);
    const i1 = F.info(), live = g.fx.live;
    g.input.held.delete('fire'); G.step(2);
    const i2 = F.info();
    const S = F.stats, p = g.player;
    return { on: i1.on, off: !i2.on, used: +(m0 - w.mags[6]).toFixed(2), tongues: S.tongues - t0, maxLive: S.maxLive, kind: S.lastKind, endT: S.lastEnd,
      reach: +Math.hypot(S.lastX - p.x, S.lastZ - p.z).toFixed(1), live };
  });
  check(fire.on && fire.off && fire.tongues > 30, 'hold fire: a stream while held, out when let go', JSON.stringify(fire));
  check(fire.used > 4.5 && fire.used < 5.5, 'fuel drains 5 a second (20 s a tank)', `${fire.used} in 1 s`);
  check(fire.reach > 6 && fire.reach < 10.5, 'the stream reaches about 8 m', `${fire.reach} m, end kind ${fire.kind}`);
  check(fire.maxLive <= 72, 'sprites in the stream are capped', `${fire.maxLive} at most`);

  // ── 3. Empty and refill ──
  const fuel = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons;
    w.mags[6] = 2; w.spare[6] = 150;
    window.__burn(40);
    const after = w.mags[6], reloading = w.reloading > 0;
    G.step(150);
    return { after, reloading, mag: w.mags[6], spare: w.spare[6] };
  });
  check(fuel.after === 0 && fuel.reloading && fuel.mag === 100 && fuel.spare === 50, 'out of fuel: the tank is swapped from the spares', JSON.stringify(fuel));

  // ── 4. A wall ──
  const wall = await ev(() => {
    const G = window.__game, g = G.game, F = window.__F, S = window.__st;
    // Across the street toward the buildings: find a wall within 40 m of the kerb, stand 3.5 m from it facing it.
    const rh = { t: 0, nx: 0, ny: 0, nz: 0 };
    for (const side of [1, -1]) for (let s = -60; s <= 60; s += 10) {
      const a = window.__at(s, 0), dx = -S.dz * side, dz = S.dx * side, y = g.player.y + 1.3;
      const d = g.col.raycast(a.x, y, a.z, dx, 0, dz, 60, rh, true);
      if (d < 60 && d > 8) {
        const x = a.x + dx * (d - 3.5), z = a.z + dz * (d - 3.5);
        G.teleport(x, z, Math.atan2(dx, dz)); G.step(10);
        window.__burn(20);
        const p = g.player;
        return { d, kind: F.stats.lastKind, reach: +Math.hypot(F.stats.lastX - p.x, F.stats.lastZ - p.z).toFixed(2), endT: F.stats.lastEnd };
      }
    }
    return null;
  });
  check(!!wall && wall.kind === 1 && wall.reach < 4.2, 'the stream stops at a wall', JSON.stringify(wall));

  // ── 5. A car in the stream ──
  const car = await ev(() => {
    const G = window.__game, g = G.game, F = window.__F, S = window.__st;
    window.__clear();
    const a = window.__at(0, -1.5);
    G.teleport(a.x, a.z, a.h); G.step(5);
    const v = window.__spawn('sedan', 5.5, -1.5);
    G.step(5);
    window.__crimes.length = 0;
    g.input.press('fire');
    let caught = -1, k = 0;
    for (; k < 60 * 6; k++) { G.step(1); if (v.health < 20) { caught = k / 60; break; } }
    g.input.held.delete('fire'); G.step(1);
    return { caught: +caught.toFixed(2), kind: F.stats.lastKind, health: +v.health.toFixed(1), lit: F.stats.carsLit, crimes: [...new Set(window.__crimes)] };
  });
  check(car.caught > 1.5 && car.caught < 3.5, 'a car in the stream catches in about 2-3 s', JSON.stringify(car));
  check(car.crimes.includes('arson'), 'crime: arson is raised', car.crimes.join(','));

  // ── 6. A walker ──
  const ped = await ev(() => {
    const G = window.__game, g = G.game, M = window.__M, w = g.player.weapons, me = g.player;
    window.__clear(); G.step(30);
    let best = null, bd = 1e9;
    for (const k of w.peds.walkers) {
      if (!k.active || k.mode === 5 || !k.p.visible || k.p.occupant || k.p.pose !== 'stand' && k.p.pose !== 'walk') continue;
      const d = Math.hypot(k.p.x - me.x, k.p.z - me.z);
      if (d < bd) { bd = d; best = k.p; }
    }
    if (!best) return null;
    window.__crimes.length = 0;
    let tries = 0;
    for (; tries < 3 && !M.burners.some((b) => b.p === best); tries++) {
      // Three metres off, facing them, a short burst.
      const h = best.h + Math.PI * 0.5, x = best.x - Math.sin(h) * 3, z = best.z - Math.cos(h) * 3;
      G.teleport(x, z, Math.atan2(best.x - x, best.z - z)); G.step(1);
      window.__burn(18);
    }
    const lit = M.burners.some((b) => b.p === best);
    window.__victim = best;
    return { tries, lit, flail: best.flail, crimes: [...new Set(window.__crimes)], peopleLit: window.__F.stats.peopleLit };
  });
  check(!!ped && ped.lit && ped.flail > 0, 'a person in the stream catches at once', JSON.stringify(ped));
  check(!!ped && ped.crimes.includes('shotPerson'), 'setting somebody alight is a crime', ped ? ped.crimes.join(',') : '');

  // ── 7. A prop ──
  const prop = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f;
    window.__clear(); G.step(10);
    const all = f.propsNear(g.player.x, g.player.z, 500).filter((o) => !o.burning && !o.charred);
    for (const P of all.slice(0, 4)) {
      for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - P.x, o.z - P.z) < 15) g.vehicles.remove(o);
      // Eight metres off along the kerb (the hip spray lands about there), facing it.
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const x = P.x + Math.sin(a) * 6.5, z = P.z + Math.cos(a) * 6.5;
        G.teleport(x, z, Math.atan2(P.x - x, P.z - z)); G.step(3);
        window.__burn(50);
        if (f.propsNear(P.x, P.z, 0.5).some((o) => o.burning)) return { fuel: P.fuel, burning: true, ignites: window.__F.stats.ignites, end: [window.__F.stats.lastX - P.x, window.__F.stats.lastZ - P.z].map((v) => +v.toFixed(1)) };
      }
    }
    return { burning: false, end: [window.__F.stats.lastX, window.__F.stats.lastZ], n: all.length };
  });
  check(prop.burning, 'a prop where the stream lands catches', JSON.stringify(prop));

  // ── 9. Cap ──
  const cap = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f, F = window.__F;
    window.__clear(); G.step(10);
    const a = window.__at(-20, 0);
    G.teleport(a.x, a.z, a.h); G.step(5);
    for (let i = 0; i < 6; i++) { const b = window.__at(-140 + i * 12, 20); f.light('grass', b.x, b.z, null, 3); }
    const d0 = F.stats.puddleDuds, p0 = F.stats.puddles;
    window.__burn(60);
    const full = { duds: F.stats.puddleDuds - d0, made: F.stats.puddles - p0, blazes: f.info().blazes.length };
    window.__clear(); G.step(5);
    const q0 = F.stats.puddles;
    g.input.press('fire');
    let most = 0;
    for (let i = 0; i < 90; i++) {
      G.step(1);
      if (i === 30) for (let k = 0; k < 6; k++) { const b = window.__at(-140 + k * 12, 20); f.light('grass', b.x, b.z, null, 3); }
      most = Math.max(most, f.info().blazes.length + (F.puddles.length ? 1 : 0));
    }
    g.input.held.delete('fire'); G.step(1);
    return { full, made: F.stats.puddles - q0, most };
  });
  check(cap.full.duds >= 1 && cap.full.made === 0, 'cap: with six fires burning, the stream leaves no brief fires', JSON.stringify(cap.full));
  check(cap.made >= 1 && cap.most <= 6, 'brief fires where it lands count toward the cap; never more than six', JSON.stringify(cap));

  // ── 10. Frame time and draw calls, stream on vs off ──
  const perf = await ev(() => {
    const G = window.__game, g = G.game, gl = g.renderer.getContext();
    window.__clear();
    const a = window.__at(-20, 0);
    G.teleport(a.x, a.z, a.h);
    G.step(30);
    const run = (fire) => {
      if (fire) g.input.press('fire'); else g.input.held.delete('fire');
      for (let i = 0; i < 30; i++) { G.step(1); gl.finish(); }
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) { g.tick(1 / 60); g.render(); gl.finish(); }
      const ms = (performance.now() - t0) / 120;
      return { ms: +ms.toFixed(2), calls: g.renderer.info.render.calls };
    };
    g.player.weapons.mags[6] = 100; g.player.weapons.spare[6] = 300;
    const off1 = run(false), on = run(true), off2 = run(false);
    g.input.held.delete('fire'); G.step(2);
    return { off: +((off1.ms + off2.ms) / 2).toFixed(2), on: on.ms, callsOff: off1.calls, callsOn: on.calls };
  });
  console.log('perf', JSON.stringify(perf));
  check(perf.on - perf.off < 3, 'frame time with the stream on is close to off', `${perf.off} ms off, ${perf.on} ms on; draw calls ${perf.callsOff} -> ${perf.callsOn}`);

  // ── Pictures: the stream at dusk on a car, and at night lighting the street ──
  if (SHOTS) {
    await ev(() => {
      const G = window.__game, g = G.game, S = window.__st;
      window.__clear();
      g.sky.ask(18.8, 'clear', true);
      const a = window.__at(-60, -1.6);
      G.teleport(a.x, a.z, a.h);
      const v = window.__spawn('sedan', -53, -1.6);
      v.color = 0x2c4a7a;
      window.__pc = v;
      G.step(20);
      g.input.press('fire');
      for (let i = 0; i < 40; i++) { G.step(1); v.health = Math.max(v.health, 60); }
      const p = g.player;
      // From the kerb, to the side and a little ahead of her, the car and the stream both in frame.
      G.view(p.x + S.dx * 3.2 - S.dz * 6.5, p.y + 1.7, p.z + S.dz * 3.2 + S.dx * 6.5, p.x + S.dx * 4.5, p.y + 0.9, p.z + S.dz * 4.5);
      G.step(2);
    });
    await t.page.waitForTimeout(400);
    await ev(() => { const G = window.__game; G.step(1); });
    await shot('3-dusk-car');
    await ev(() => {
      const G = window.__game, g = G.game, S = window.__st;
      g.input.held.delete('fire'); G.step(1);
      window.__clear();
      g.sky.ask(22.5, 'clear', true);
      const a = window.__at(-90, -2);
      G.teleport(a.x, a.z, a.h);
      G.step(30);
      g.input.press('fire');
      for (let i = 0; i < 40; i++) G.step(1);
      const p = g.player;
      G.view(p.x - S.dx * 3.5 - S.dz * 4.5, p.y + 2.4, p.z - S.dz * 3.5 + S.dx * 4.5, p.x + S.dx * 5, p.y + 0.6, p.z + S.dz * 5);
      G.step(2);
    });
    await t.page.waitForTimeout(400);
    await ev(() => window.__game.step(1));
    await shot('4-night-street');
    await ev(() => { const G = window.__game; G.game.input.held.delete('fire'); G.view(); G.step(2); });
  }

  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
} catch (e) {
  console.log('FAIL  the script threw', e.message);
  failed++;
} finally {
  await t.close();
}
// ── Phones: hold the touch FIRE key (a real touch, held), the stream burns while it is down ──
{
  const m = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, mobile: true });
  try {
    const box = await m.page.evaluate(() => {
      const G = window.__game, g = G.game, w = g.player.weapons;
      w.give('flamer', 100); w.select(6);
      G.step(20);
      const el = document.querySelector('.t-fire');
      const r = el && el.getBoundingClientRect();
      if (!r || r.width <= 0) return null;
      // A point of the key nothing else lies over (the chat key overlaps it on some phones, a known old overlap).
      for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.75], [0.75, 0.5], [0.25, 0.5], [0.5, 0.25], [0.75, 0.75], [0.25, 0.75]]) {
        const x = r.x + r.width * fx, y = r.y + r.height * fy, hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit)) return { x, y };
      }
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, covered: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.className };
    });
    const cdp = await m.page.context().newCDPSession(m.page);
    let res = null;
    if (box) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
      res = await m.page.evaluate(() => { const G = window.__game, w = G.game.player.weapons, m0 = w.mags[6]; for (let i = 0; i < 60; i++) G.step(1); return { on: w.flamer.info().on, used: +(m0 - w.mags[6]).toFixed(1) }; });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      res.after = await m.page.evaluate(() => { const G = window.__game; G.step(3); return G.game.player.weapons.flamer.info().on; });
    }
    check(!!res && res.on && res.used > 4 && res.after === false, 'phone: holding the touch FIRE key burns; letting go stops it', JSON.stringify({ box, res }));
    check(m.errors.length === 0, 'phone: no page errors', m.errors.slice(0, 3).join(' | '));
  } catch (e) { console.log('FAIL  the phone part threw', e.message); failed++; } finally { await m.close(); }
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
