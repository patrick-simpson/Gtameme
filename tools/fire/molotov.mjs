// The Molotov (Dec 9, fire part two, unit 3; src/ent/molotov.ts, weapons.ts slot 5). Single player (net=0).
//
//   node tools/fire/molotov.mjs [--noshots] [--q=low]
//
//  1. buy: Forms & Rounds sells a first crate (3) for $180 with a sidearm owned; select puts the lit bottle in her hand;
//  2. throw: the game's own fire input throws one (a flight, the count goes down, the next is lit);
//  3. break: it breaks on the ground ahead and leaves a pool of fire POOL_R across, with arson raised as a crime;
//  4. pool lifetime: it burns about ten seconds, then is gone; a scorch mark is laid;
//  5. a prop (bin, bench or news box) in the pool catches;
//  6. a car hit square catches at once; a car parked in a pool catches within a few seconds;
//  7. a walker in the pool is set alight, runs, loses health; the player too, and Jump-rolling or the sea puts her out;
//  8. cap: with the fire cap full a bottle only flares (a dud) and the fire count never passes MAX_BLAZES;
//  9. no page errors.
// Pictures (unless --noshots) in scratch/fire5/: the bottle in hand (lit wick), mid-flight, the pool round a car at dusk,
// a person on fire. Browsers muted (pw.mjs passes --mute-audio). PASS/FAIL per check; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fire5');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
const shot = async (name) => { if (SHOTS) await t.shot(path.join(OUT, name)); };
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
    window.__M = g.player.weapons.molotov;
    window.__at = (s, side = 0) => { const S = window.__st; return { x: S.x + S.dx * s - S.dz * side, z: S.z + S.dz * s + S.dx * side, h: Math.atan2(S.dx, S.dz) }; };
    window.__spawn = (kind, s, side = 0) => { const a = window.__at(s, side); const v = g.vehicles.spawn(kind, a.x, a.z, a.h); v.driver = null; return v; };
    window.__clear = () => {
      for (const k of [...f.trucks]) f.removeTruck(k);
      while (f.blazes.length) f.out(0, false);
      const M = window.__M;
      while (M.pools.length) { for (const h of M.pools[0].fires) h.stop(); M.pools.shift(); }
      const S = window.__st;
      for (const o of [...g.vehicles.list]) if (o !== g.player.vehicle && Math.hypot(o.x - S.x, o.z - S.z) < 150) g.vehicles.remove(o);
    };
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
    w.clear(); w.give('pistol', 24); w.select(0);
    g.player.money = 1000;
    G.teleport(A.x, A.z + 1.5, Math.PI);
    G.step(5);
    const prompt = shops.prompt;
    g.input.press('interact'); G.step(2); g.input.held.delete('interact');
    G.step(30);
    return { prompt, owned: w.owned[5], mag: w.mags[5], spare: w.spare[5], slot: w.slot, money: g.player.money, held: window.__M.info().held, lit: window.__M.info().heldLit };
  });
  check(/Housewarming/.test(buy.prompt || '') && buy.owned && buy.mag + buy.spare === 3 && buy.money === 820, 'buy: Forms & Rounds sells a crate of three for $180', JSON.stringify(buy));
  check(buy.slot === 5 && buy.held && buy.lit, 'select: the bottle is in her hand with its wick lit', `slot ${buy.slot}, shown ${buy.held}, lit ${buy.lit}`);

  // In-hand picture: by the street, late afternoon light, camera close on her right hand.
  await ev(() => {
    const G = window.__game, g = G.game, a = window.__at(-30, window.__st.hw + 4);
    g.sky.ask(18.4, 'clear', true);
    G.teleport(a.x, a.z, a.h);
    G.step(30);
  });
  if (SHOTS) {
    await ev(() => {
      const G = window.__game, g = G.game, p = g.player.person, s = Math.sin(p.h), c = Math.cos(p.h);
      // In front of her and off to her right, looking back at the hand.
      G.view(p.x + s * 1.3 - c * 0.9, p.y + 1.25, p.z + c * 1.3 + s * 0.9, p.x - c * 0.25, p.y + 0.95, p.z + s * 0.25);
      G.step(8);
    });
    await t.page.waitForTimeout(2500);
    await ev(() => window.__game.step(4));
    await shot('1-in-hand.png');
    await ev(() => window.__game.view());
  }

  // ── 2-4. Throw with the fire input, break, pool ──
  const thr = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons, M = window.__M, a = window.__at(-30, 0);
    g.sky.ask(13, 'clear', true);
    const S = window.__st;
    // Stood on the kerb facing across the road: the hip throw goes about 18 m out.
    G.teleport(a.x + S.dz * 9, a.z - S.dx * 9, Math.atan2(-S.dz, S.dx) + Math.PI);
    w.select(5); w.mags[5] = 1; w.spare[5] = 2;
    G.step(20);
    window.__crimes.length = 0;
    const s0 = M.stats.thrown, m0 = w.mags[5] + w.spare[5];
    g.input.press('fire'); G.step(1); g.input.held.delete('fire');
    const fl = M.info().flights.length;
    let steps = 0;
    while (M.stats.broke === 0 && steps < 300) { G.step(1); steps++; }
    const info = M.info();
    return { thrown: M.stats.thrown - s0, left: w.mags[5] + w.spare[5], m0, flights: fl, broke: M.stats.broke, secs: +(steps / 60).toFixed(2), kind: M.stats.lastKind,
      dist: +Math.hypot(M.stats.lastX - g.player.x, M.stats.lastZ - g.player.z).toFixed(1), pools: info.pools, crimes: [...window.__crimes], scorch: g.fx.scorchLaid };
  });
  check(thr.thrown === 1 && thr.flights === 1 && thr.left === thr.m0 - 1, 'throw: the fire input throws one bottle; it flies', JSON.stringify({ thrown: thr.thrown, flights: thr.flights, left: thr.left }));
  check(thr.broke === 1 && thr.kind === 2 && thr.dist > 10 && thr.dist < 26 && thr.secs < 2.5, 'break: it breaks on the ground some 18 m out', `kind ${thr.kind}, ${thr.dist} m, ${thr.secs} s`);
  check(thr.pools.length === 1 && !thr.pools[0].dud && thr.pools[0].fires >= 2, 'a pool of fire, several tongues across it', JSON.stringify(thr.pools));
  check(thr.crimes.includes('arson'), 'crime: arson is raised where it breaks', thr.crimes.join(','));
  const life = await ev(() => {
    const G = window.__game, M = window.__M;
    let steps = 0;
    while (M.pools.length && steps < 60 * 20) { G.step(6); steps += 6; }
    return { secs: +(steps / 60).toFixed(1), left: M.pools.length, scorch: window.__game.game.fx.scorchLaid };
  });
  check(life.left === 0 && life.secs > 8.5 && life.secs < 11.5, 'pool lifetime: it burns about ten seconds and is gone', `${life.secs} s`);

  // ── 5. A prop in the pool ──
  const prop = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f, M = window.__M;
    const all = f.propsNear(g.player.x, g.player.z, 500).filter((o) => !o.burning && !o.charred);
    const P = all[0];
    if (!P) return null;
    for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - P.x, o.z - P.z) < 15) g.vehicles.remove(o);
    G.teleport(P.x + 10, P.z + 6, 0);
    G.step(10);
    const n0 = f.stats.props;
    const b0 = M.stats.broke;
    M.throw(g.player.x, g.player.y + 1.6, g.player.z, 0, 0, 1, true, P.x + 0.6, g.player.y, P.z + 0.4);
    let s = 0;
    while (M.stats.broke === b0 && s < 300) { G.step(1); s++; }
    for (let k = 0; k < 30; k++) G.step(2);
    const lit = f.propsNear(P.x, P.z, 0.5);
    return { fuel: P.fuel, props: f.stats.props - n0, burning: lit.some((o) => o.burning), pool: M.info().pools.length };
  });
  check(!!prop && prop.burning, 'a prop in the pool catches', JSON.stringify(prop));
  await ev(() => { window.__clear(); window.__game.step(30); });

  // ── 6. Cars: a direct hit, and one parked in a pool ──
  const cars = await ev(() => {
    const G = window.__game, g = G.game, M = window.__M, S = window.__st;
    const a = window.__at(0, -16);
    G.teleport(a.x, a.z, Math.atan2(S.dz, -S.dx));
    G.step(5);
    const hit = window.__spawn('sedan', 0, 1.8), near = window.__spawn('hatch', 30, 1.8);
    G.step(5);
    const p = g.player;
    // Square on the roof of the first.
    M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, hit.x, hit.y + 1.2, hit.z);
    const b0 = M.stats.broke;
    let s = 0;
    while (M.stats.broke === b0 && s < 300) { G.step(1); s++; }
    const kind = M.stats.lastKind;
    G.step(2);
    const hitH = hit.health;
    // Beside the second: the pool spreads under it.
    const c = window.__at(30 - 2.9, 1.8);
    M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, c.x, near.y, c.z);
    const b1 = M.stats.broke;
    s = 0;
    while (M.stats.broke === b1 && s < 300) { G.step(1); s++; }
    const t0 = s;
    let caught = -1;
    for (let k = 0; k < 60 * 8; k += 2) { G.step(2); if (near.health < 20) { caught = k / 60; break; } }
    return { kind2: M.stats.lastKind, pools: M.info().pools, near: [+near.x.toFixed(1), +near.z.toFixed(1)], last: [+M.stats.lastX.toFixed(1), +M.stats.lastZ.toFixed(1)], kind, hitH: +hitH.toFixed(1), nearH: +near.health.toFixed(1), caught, carsHit: M.stats.carsHit, burns: g.player.weapons.burnInfo().length, t0 };
  });
  check(cars.kind === 4 && cars.hitH < 20, 'a car hit square by a bottle catches at once', JSON.stringify(cars));
  check(cars.caught > 0 && cars.caught < 5, 'a car standing in a burning pool catches within a few seconds', `${cars.caught} s`);
  await ev(() => { window.__clear(); window.__game.step(60); });

  // ── 7. A walker set alight ──
  const ped = await ev(() => {
    const G = window.__game, g = G.game, M = window.__M, w = g.player.weapons;
    const peds = w.peds;
    const me = g.player;
    let best = null, bd = 1e9;
    for (const k of peds.walkers) {
      if (!k.active || k.mode === 5 || !k.p.visible || k.p.occupant || k.p.pose !== 'stand' && k.p.pose !== 'walk') continue;
      const d = Math.hypot(k.p.x - me.x, k.p.z - me.z);
      if (d < bd) { bd = d; best = k.p; }
    }
    if (!best) return null;
    G.teleport(best.x + 3, best.z + 3, 0);
    G.step(2);
    window.__crimes.length = 0;
    const h0 = best.health, x0 = best.x, z0 = best.z;
    // Thrown straight at them.
    // A walker can step out of the way in the moment the bottle is in the air: up to three throws, each from beside them.
    let tries = 0;
    for (; tries < 3 && !M.burners.some((b) => b.p === best); tries++) {
      if (tries) { G.teleport(best.x + 3, best.z + 3, 0); G.step(1); }
      const lead = (best.speed || 0) * 0.35, b0 = M.stats.broke;
      M.throw(me.x, me.y + 1.6, me.z, 0, 0, 1, true, best.x + Math.sin(best.h) * lead, best.y + 0.9, best.z + Math.cos(best.h) * lead);
      let s = 0;
      while (M.stats.broke === b0 && s < 300) { G.step(1); s++; }
      G.step(2);
    }
    G.step(28);
    const info = M.info();
    const burning = info.burners.filter((b) => !b.player).length;
    const flail = best.flail;
    window.__victim = best;
    let far = 0;
    for (let k = 0; k < 120; k += 4) { G.step(4); far = Math.max(far, Math.hypot(best.x - x0, best.z - z0)); }
    return { tries, brk: [+(M.stats.lastX - x0).toFixed(1), +(M.stats.lastY - best.y).toFixed(1), +(M.stats.lastZ - z0).toFixed(1)], pose: best.pose, kind: M.stats.lastKind, burning, flail, h0, h1: +best.health.toFixed(1), moved: +far.toFixed(1), lit: M.stats.peopleLit, crimes: [...window.__crimes] };
  });
  check(!!ped && ped.burning >= 1 && ped.flail > 0, 'a person hit by a bottle catches fire and flails', JSON.stringify(ped));
  check(!!ped && ped.h1 < ped.h0 - 8 && ped.moved > 2, 'and runs, losing health as they burn', ped ? `health ${ped.h0} -> ${ped.h1}, ran ${ped.moved} m` : '');
  check(!!ped && ped.crimes.includes('shotPerson'), 'setting somebody alight is a crime', ped ? ped.crimes.join(',') : '');
  if (SHOTS) {
    await ev(() => {
      const G = window.__game, g = G.game, M = window.__M, v = window.__victim;
      g.sky.ask(19.2, 'clear', true);
      if (!M.burners.some((b) => b.p === v)) M.alight(v, false);
      M.burners.find((b) => b.p === v).t = 30;
      v.health = 100;
      G.step(20);
      G.view(v.x + 3.2, v.y + 1.6, v.z + 2.4, v.x, v.y + 1, v.z);
      G.step(4);
    });
    await t.page.waitForTimeout(1500);
    await ev(() => { const G = window.__game, v = window.__victim; G.step(3); G.view(v.x + 3.2, v.y + 1.6, v.z + 2.4, v.x, v.y + 1, v.z); G.step(1); });
    await shot('4-person-on-fire.png');
    await ev(() => { window.__game.view(); const M = window.__M; for (const b of [...M.burners]) b.t = 0; window.__game.step(10); });
  }

  // The player: alight in a pool, Jump rolls her, it goes out.
  const me = await ev(() => {
    const G = window.__game, g = G.game, M = window.__M, p = g.player;
    g.sky.ask(13, 'clear', true);
    const a = window.__at(-50, 0);
    G.teleport(a.x, a.z, 0);
    p.health = 100;
    G.step(5);
    M.alightPlayer();
    const lit = M.playerBurning;
    G.step(60);
    const h1 = p.health;
    g.input.press('jump'); G.step(2); g.input.held.delete('jump');
    let s = 0;
    while (M.playerBurning && s < 600) { G.step(2); s += 2; }
    return { lit, hurt: +(100 - h1).toFixed(1), outAfter: +(s / 60).toFixed(1), still: M.playerBurning };
  });
  check(me.lit && me.hurt > 2 && !me.still && me.outAfter < 3, 'the player catches, is hurt, and Jump drops and rolls her out quickly', JSON.stringify(me));

  // ── 8. Cap ──
  const cap = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f, M = window.__M, p = g.player;
    window.__clear();
    const a = window.__at(0, -16);
    G.teleport(a.x, a.z, 0);
    G.step(5);
    // Six grass/wreck blazes: the cap (MAX_BLAZES 6) is full.
    for (let i = 0; i < 6; i++) { const b = window.__at(-120 + i * 12, 20); f.light('grass', b.x, b.z, null, 3); }
    const full0 = f.info().blazes.length;
    const d0 = M.stats.duds;
    const c = window.__at(10, 0);
    M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, c.x, p.y, c.z);
    const b0 = M.stats.broke;
    let s = 0;
    while (M.stats.broke === b0 && s < 300) { G.step(1); s++; }
    const dud = M.stats.duds - d0, pools = M.info().pools;
    window.__clear();
    // Empty again: two pools at once count as two fires toward the cap.
    const n = [];
    for (let i = 0; i < 2; i++) {
      const e = window.__at(-6 + i * 8, 0), bb = M.stats.broke;
      M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, e.x, p.y, e.z);
      let k = 0;
      while (M.stats.broke === bb && k < 300) { G.step(1); k++; }
    }
    for (let i = 0; i < 6; i++) { const b = window.__at(-120 + i * 12, 20); f.light('grass', b.x, b.z, null, 3); }
    const after = f.info().blazes.length + M.info().pools.filter((o) => !o.dud).length;
    window.__clear();
    return { full0, dud, pools, after };
  });
  check(cap.full0 === 6 && cap.dud === 1 && cap.pools.every((o) => o.dud), 'cap: with six fires burning, a bottle only flares (a dud)', JSON.stringify(cap));
  check(cap.after <= 6, 'cap: pools count as blazes, never more than six fires', `${cap.after} fires`);

  // ── Pictures: mid-flight, and the pool round a car at dusk ──
  if (SHOTS) {
    const diag = await ev(() => {
      const G = window.__game, g = G.game, M = window.__M, p = g.player, S = window.__st;
      window.__clear();
      for (const k of [...g.vehicles.list]) if (k !== p.vehicle && Math.hypot(k.x - S.x, k.z - S.z) < 200) g.vehicles.remove(k);
      g.player.heat = 0;
      g.sky.ask(18.7, 'clear', true);
      const a = window.__at(-80, -13);
      G.teleport(a.x, a.z, Math.atan2(S.dz, -S.dx));
      G.step(30);
      const v = window.__spawn('sedan', -80, 1.8);
      v.color = 0x2c4a7a;
      window.__pc = v;
      M.__last = M.stats.broke;
      const at = window.__at(-80 - 2.6, 1.8 + 1.2);
      M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, at.x, v.y, at.z);
      G.step(24);
      const f = M.info().flights[0];
      // From the road, up the line of the throw, a few metres off it.
      if (f) G.view(f.x + S.dx * 1.4 + S.dz * 0.6, f.y + 0.25, f.z + S.dz * 1.4 - S.dx * 0.6, f.x, f.y, f.z);
      G.step(1);
      return { free: g.fx.emitters.fireFree(), flight: f, fire: !!M.flights.find((o) => o.live)?.fire };
    });
    console.log('mid-flight', JSON.stringify(diag));
    await t.page.waitForTimeout(800);
    await shot('2-mid-flight.png');
    const pd = await ev(() => {
      const G = window.__game, g = G.game, M = window.__M, v = window.__pc, S = window.__st;
      G.view();
      let s = 0;
      while (M.stats.broke === M.__last && s < 200) { G.step(1); s++; }
      for (let k = 0; k < 50; k++) G.step(1);
      v.health = Math.max(v.health, 70);
      // From across the road, low, the car side-on with the pool along its flank.
      G.view(v.x - S.dz * 9 - S.dx * 3, v.y + 1.7, v.z + S.dx * 9 - S.dz * 3, v.x + S.dz * 1.2, v.y + 0.5, v.z - S.dx * 1.2);
      G.step(3);
      return { pools: M.info().pools, free: g.fx.emitters.fireFree() };
    });
    console.log('pool', JSON.stringify(pd));
    await t.page.waitForTimeout(1200);
    await ev(() => { const G = window.__game, v = window.__pc, S = window.__st; G.step(2); G.view(v.x - S.dz * 9 - S.dx * 3, v.y + 1.7, v.z + S.dx * 9 - S.dz * 3, v.x + S.dz * 1.2, v.y + 0.5, v.z - S.dx * 1.2); });
    await shot('3-pool-car-dusk.png');
  }
  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 2).join(' | ').slice(0, 300) || '"errors": []');
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
