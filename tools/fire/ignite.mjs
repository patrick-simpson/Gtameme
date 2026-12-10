// Cars catching fire, and the Bolt's battery fire (Dec 9, unit 1; src/sim/fire.ts). Single player (net=0).
//
//   node tools/fire/ignite.mjs [--noshots] [--q=low]
//
// Proves each of the four new ways a car catches fire, with numbers, and the Bolt:
//  1. crash: head-on hits fed to the 'impact' event at closing speeds 10..60 m/s (300 each): none light at or under
//     highway speed, some do well above it; a rear hit never; a real head-on crash (two sedans driven at each other) and a
//     real fender-bender; falls: landings fed at 10..30 m/s down, and a real drop from 40 m;
//  2. heat: the player drives a moving car through a blaze (passes until it lights), and sits in a car beside a burning one;
//  3. fuel tank: tankHit over the rolls 0..1 for the rear of a sedan (about 8%), its front (0), a Bolt's rear (0);
//  4. overheat: the player floors a car at 35 health: smoke, then flames; at 80 health, and at 35 idling, nothing;
//  5. the Bolt: a bigger flame, heat that reaches farther (a sedan 6 m off a Bolt blaze warms, 6 m off a sedan's does not),
//     ~6x the water to douse, and it goes up again once after it seems out; a burning Bolt beside a burning sedan (pictures).
// Pictures in scratch/fire2/. PASS/FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fire2');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
try {
  // A long quiet straight street near her: a frame along it (origin, direction) for everything below.
  const st = await ev(() => {
    const G = window.__game, g = G.game;
    g.sky.ask(13, 'clear', true);
    const SG = g.plan.streets, p = g.player;
    let best = null;
    for (const e of SG.edges) {
      if (e.deck || e.closed || e.oneWay || e.len < 150) continue;
      const c = SG.pointAt(e, e.len / 2);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      // Straight: the ends and the middle in a line.
      const a = SG.pointAt(e, e.len / 2 - 70), b = SG.pointAt(e, e.len / 2 + 70);
      const bend = 1 - Math.abs(a.dx * b.dx + a.dz * b.dz);
      const score = d + bend * 40000;
      if (!best || score < best.score) best = { e, d, score, bend };
    }
    const e = best.e, m = SG.pointAt(e, e.len / 2);
    window.__st = { x: m.x, z: m.z, dx: m.dx, dz: m.dz, hw: e.hw };
    window.__f = g.systems.find((s) => s.tag === 'fire');
    // Clear the street of traffic.
    for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - m.x, o.z - m.z) < 120) g.vehicles.remove(o);
    G.teleport(m.x + m.dz * (e.hw + 12), m.z - m.dx * (e.hw + 12), Math.atan2(-m.dz, m.dx));
    window.__at = (s, side = 0) => { const S = window.__st; return { x: S.x + S.dx * s - S.dz * side, z: S.z + S.dz * s + S.dx * side, h: Math.atan2(S.dx, S.dz) }; };
    window.__spawn = (kind, s, side = 0, back = false) => { const a = window.__at(s, side); const v = g.vehicles.spawn(kind, a.x, a.z, back ? a.h + Math.PI : a.h); v.driver = null; return v; };
    window.__clear = () => {
      const f = window.__f;
      for (const k of [...f.trucks]) f.removeTruck(k);
      while (f.blazes.length) f.out(0, false);
      const S = window.__st;
      for (const o of [...g.vehicles.list]) if (o !== g.player.vehicle && Math.hypot(o.x - S.x, o.z - S.z) < 150) g.vehicles.remove(o);
    };
    return { street: e.name, len: Math.round(e.len), d: Math.round(best.d), bend: +best.bend.toFixed(4) };
  });
  console.log('street', JSON.stringify(st));
  await t.step(60);

  // ── 1. Crash ──
  const crash = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f;
    const v = window.__spawn('sedan', 40, -2);
    const rate = (speed, front, fall) => {
      let lit = 0;
      for (let i = 0; i < 300; i++) {
        v.health = 100;
        const s = Math.sin(v.h), c = Math.cos(v.h), k = front ? 0.9 : -0.9;
        if (fall) g.emit('impact', { vehicle: v, speed: speed * 0.45, other: null, x: v.x, z: v.z });
        else g.emit('impact', { vehicle: v, speed, other: null, x: v.x + s * v.hl * k, z: v.z + c * v.hl * k });
        if (v.health < 20) lit++;
      }
      v.health = 100;
      return +(lit / 300).toFixed(3);
    };
    const head = {}, fall = {};
    for (const sp of [10, 20, 30, 33, 40, 50, 60]) head[sp] = rate(sp, true, false);
    const rear60 = rate(60, false, false);
    for (const sp of [10, 15, 18, 20, 25, 30]) fall[sp] = rate(sp, false, true);
    g.vehicles.remove(v);
    return { head, rear60, fall, stats: { crash: f.stats.crash, fall: f.stats.fall } };
  });
  console.log('head-on ignition rate by closing m/s', JSON.stringify(crash.head), 'rear 60:', crash.rear60);
  console.log('fall ignition rate by landing m/s', JSON.stringify(crash.fall));
  check(crash.head[10] === 0 && crash.head[20] === 0 && crash.head[30] === 0 && crash.head[33] === 0, 'no fire from a head-on hit at or under highway speed (33 m/s)');
  check(crash.head[40] > 0 && crash.head[60] > crash.head[40], 'a very fast head-on hit can light a car, likelier the faster', `40: ${crash.head[40]}, 60: ${crash.head[60]}`);
  check(crash.rear60 === 0, 'a hit to the back never counts as head-on');
  check(crash.fall[10] === 0 && crash.fall[15] === 0 && crash.fall[25] > 0, 'a big fall can light a car, a jump never', `25 m/s: ${crash.fall[25]}`);

  // Real crashes: two sedans at each other. Fender-bender first, then flat out (up to 6 tries for a fire).
  const real = async (each) => ev((each) => {
    const G = window.__game, g = G.game, f = window.__f;
    const a = window.__spawn('sedan', -14, 1.8), b = window.__spawn('sedan', 14, 1.8, true);
    let peak = 0;
    const on = (e) => { if (e.vehicle === a || e.vehicle === b) peak = Math.max(peak, e.speed); };
    g.on('impact', on);
    const before = f.stats.crash;
    for (let i = 0; i < 300; i++) {
      if (i < 240 && peak === 0) for (const [v, sg] of [[a, 1], [b, -1]]) {
        if (Math.hypot(a.x - b.x, a.z - b.z) < 7) break;
        v.vx = window.__st.dx * each * sg; v.vz = window.__st.dz * each * sg; v.asleep = false;
      }
      G.step(1);
    }
    const lit = f.stats.crash - before, ha = Math.round(a.health), hb = Math.round(b.health);
    const off = g.off ?? null; void off;
    a.health = 100; b.health = 100;
    g.vehicles.remove(a); g.vehicles.remove(b);
    return { peak: +peak.toFixed(1), lit, ha, hb };
  }, each);
  const fb = await real(6);
  console.log('fender-bender (6 m/s each):', JSON.stringify(fb));
  check(fb.peak > 3 && fb.lit === 0, 'a real fender-bender does not light anything', `closing ${fb.peak} m/s`);
  let fast = null;
  for (let k = 0; k < 6; k++) { fast = await real(28); console.log(`  head-on 28 m/s each, try ${k + 1}:`, JSON.stringify(fast)); if (fast.lit) break; }
  check(fast.peak > 40, 'a real head-on at 28 m/s each reports a hard impact', `closing ${fast.peak} m/s`);
  check(fast.lit > 0, 'a real head-on at 28 m/s each lit a car (a chance per try)', JSON.stringify(fast));
  await ev(() => window.__clear());

  // A real drop: a sedan let go of 40 m up.
  const drop = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f;
    let lit = 0, land = 0;
    for (let k = 0; k < 6 && !lit; k++) {
      const v = window.__spawn('sedan', 30, -2);
      const on = (e) => { if (e.vehicle === v) land = Math.max(land, e.speed / 0.45); };
      g.on('impact', on);
      const before = f.stats.fall;
      g.vehicles.wake(v);
      v.y += 40; v.yF += 40; v.yR += 40; v.vyF = v.vyR = 0;
      for (let i = 0; i < 240; i++) G.step(1);
      lit = f.stats.fall - before;
      v.health = 100; g.vehicles.remove(v);
    }
    return { land: +land.toFixed(1), lit };
  });
  console.log('drop from 40 m:', JSON.stringify(drop));
  check(drop.land > 18, 'a real 40 m drop lands hard', `${drop.land} m/s down`);
  await ev(() => window.__clear());

  // ── 2. Heat: driving through a blaze, sitting beside a burning car ──
  const through = [];
  await ev(() => { const a = window.__at(0, 1.8); window.__f.light('wreck', a.x, a.z, null, 9); window.__f.dispatch = () => {}; });
  const carId = await ev(() => { const v = window.__spawn('sedan', -40, 1.8); window.__car = v; return window.__game.drive(v.id); });
  void carId;
  for (let pass = 1; pass <= 8; pass++) {
    await ev(() => { const v = window.__car, a = window.__at(-60, 1.8); v.x = a.x; v.z = a.z; v.h = a.h; v.vx = v.vz = 0; v.yawRate = 0; });
    await t.page.keyboard.down('KeyW');
    let s = null;
    for (let k = 0; k < 16; k++) {
      await t.step(30);
      // (Its engine is kept cool here, so only the blaze's heat counts: a car this hurt driven flat out overheats too.)
      s = await ev(() => { const v = window.__car, S = window.__st; window.__f.hot.delete(v); return { h: +v.health.toFixed(1), sp: +v.speed.toFixed(1), along: +((v.x - S.x) * S.dx + (v.z - S.z) * S.dz).toFixed(1) }; });
      if (s.along > 15 || s.h < 20) break;
    }
    await t.page.keyboard.up('KeyW');
    through.push(s);
    if (s.h < 20) break;
    await ev(() => { window.__car.health = window.__car.health; });
  }
  console.log('drive-through passes (health, speed, along):', JSON.stringify(through));
  const lastPass = through[through.length - 1];
  check(through[0].sp > 8 && through[0].h < 100, 'a car driven through a blaze at speed is warmed', `after pass 1: ${through[0].h} health at ${through[0].sp} m/s`);
  check(lastPass.h < 20, 'driving through it again and again sets it alight', `alight after ${through.length} passes`);
  const heatStats = await ev(() => window.__f.stats.heat);
  await ev(() => { const g = window.__game.game; g.player.exit(); window.__car.health = 100; window.__clear(); });
  await t.step(30);
  // Sitting in a car parked beside a burning one.
  const sit = await ev(() => {
    const G = window.__game, g = G.game;
    const hot = window.__spawn('sedan', 0, 1.8); hot.health = 15;
    const mine = window.__spawn('hatch', 0, -1.8); G.drive(mine.id);
    const h0 = mine.health;
    G.step(120);
    const h1 = mine.health;
    g.player.exit(); mine.health = 100; hot.health = 100;
    return { h0, h1: +h1.toFixed(1) };
  });
  console.log('sitting beside a burning car for 2 s:', JSON.stringify(sit));
  check(sit.h1 < sit.h0 - 3 && heatStats >= 1, "the player's own car beside a burning car warms; a moving car lit by heat counted", `${sit.h0} -> ${sit.h1}; heat-lit ${heatStats}`);
  await ev(() => window.__clear());

  // ── 3. Fuel tank ──
  const tank = await ev(() => {
    const f = window.__f;
    const s = window.__spawn('sedan', 20, -2), b = window.__spawn('bolt', 30, -2), bike = window.__spawn('bike', 36, -2);
    const at = (v, along, up) => ({ x: v.x + Math.sin(v.h) * v.hl * along, y: v.y + v.spec.height * up, z: v.z + Math.cos(v.h) * v.hl * along });
    const rate = (v, along, up) => { const p = at(v, along, up); let n = 0; for (let i = 0; i < 1000; i++) if (f.tankHit(v, p.x, p.y, p.z, i / 1000)) n++; return n / 1000; };
    return { rear: rate(s, -0.8, 0.35), front: rate(s, 0.8, 0.35), roof: rate(s, -0.8, 0.95), bolt: rate(b, -0.8, 0.35), bike: rate(bike, -0.8, 0.35) };
  });
  console.log('tank odds per round:', JSON.stringify(tank));
  check(tank.rear > 0.05 && tank.rear < 0.12 && tank.front === 0 && tank.roof === 0, 'a round low in the back of a sedan lights the tank now and then', `${tank.rear}`);
  check(tank.bolt === 0 && tank.bike === 0, 'never the Bolt, never a bike');
  await ev(() => window.__clear());

  // ── 4. Overheat: floored at 35 health ──
  const hotRun = async (health, gas) => {
    await ev(() => { const G = window.__game, a = window.__at(-60, 14); G.teleport(a.x, a.z, 0); });
    await t.step(180);
    await ev((health) => { const G = window.__game; const v = window.__spawn('sedan', -70, 1.8); window.__car = v; G.drive(v.id); v.health = health; }, health);
    if (gas) await t.page.keyboard.down('KeyW');
    const rec = { smokeAt: -1, fireAt: -1, minH: 100, sp: 0 };
    const s0 = await ev(() => ({ ...window.__f.stats }));
    for (let k = 1; k <= 28; k++) {
      await t.step(30);
      const s = await ev(() => { const v = window.__car, f = window.__f; return { h: v.health, sp: v.speed, smoke: f.stats.smoke, ov: f.stats.overheat, in: window.__game.game.player.vehicle === v }; });
      if (k === 6) rec.inCar = s.in;
      rec.minH = Math.min(rec.minH, Math.round(s.h)); rec.sp = Math.max(rec.sp, +s.sp.toFixed(1));
      if (rec.smokeAt < 0 && s.smoke > s0.smoke) rec.smokeAt = k / 2;
      if (rec.fireAt < 0 && s.ov > s0.overheat) { rec.fireAt = k / 2; break; }
      // Keep it on the straight: back to the start when it runs out of street.
      if (k % 8 === 0) await ev(() => { const v = window.__car, a = window.__at(-70, 1.8); v.x = a.x; v.z = a.z; v.h = a.h; });
      if (k === 17 && SHOTS && gas && health < 40) await t.shot(path.join(OUT, 'overheat-smoke.png'));
    }
    if (gas) await t.page.keyboard.up('KeyW');
    await ev(() => { const g = window.__game.game; if (g.player.vehicle) g.player.exit(); window.__car.health = 100; window.__clear(); });
    await t.step(10);
    return rec;
  };
  const ok80 = await hotRun(80, true), oh = await hotRun(35, true), idle = await hotRun(35, false);
  console.log('overheat 35 floored:', JSON.stringify(oh), ' 80 floored:', JSON.stringify(ok80), ' 35 idle:', JSON.stringify(idle));
  check(oh.smokeAt > 0 && oh.fireAt > oh.smokeAt, 'a hurt car driven hard smokes first, then catches fire', `smoke at ${oh.smokeAt}s, flames at ${oh.fireAt}s, top ${oh.sp} m/s`);
  check(ok80.fireAt < 0 && ok80.smokeAt < 0 && idle.fireAt < 0, 'a healthy car driven hard, and a hurt one idling, do not');

  // ── 5. The Bolt ──
  const reach = await ev(() => {
    const G = window.__game, f = window.__f;
    f.dispatch = () => {};
    const bolt = window.__spawn('bolt', -40, 1.8), sed = window.__spawn('sedan', 40, 1.8);
    const pb = window.__spawn('sedan', -40, 1.8 - 2.2 - 0.9 * 1.4 - 5.5), ps = window.__spawn('sedan', 40, 1.8 - 2.2 - 0.9 * 1.4 - 5.5);
    const bb = f.light('wreck', bolt.x, bolt.z, bolt, 9), bs = f.light('wreck', sed.x, sed.z, sed, 9);
    G.step(300);
    const r = { boltProbe: +pb.health.toFixed(1), sedanProbe: +ps.health.toFixed(1), boltScale: bb.fire.scale, sedanScale: bs.fire.scale, boltNeed: bb.need, sedanNeed: bs.need, boltLife: bb.life, sedanLife: bs.life };
    return r;
  });
  console.log('bolt vs sedan blaze:', JSON.stringify(reach));
  check(reach.boltScale > reach.sedanScale * 1.5, 'a Bolt burns much bigger', `${reach.boltScale} vs ${reach.sedanScale}`);
  check(reach.boltProbe < 95 && reach.sedanProbe === 100, 'a Bolt\'s heat reaches a car a sedan\'s does not', `probe 5.5 m gap: ${reach.boltProbe} vs ${reach.sedanProbe}`);
  check(Math.abs(reach.boltNeed / reach.sedanNeed - 6) < 0.01 && reach.boltLife > reach.sedanLife, 'a Bolt takes 6x the water, and lingers longer', `${reach.boltNeed} vs ${reach.sedanNeed} s of water`);
  await ev(() => { delete window.__f.dispatch; window.__clear(); });

  // A burning Bolt beside a burning sedan, the engine, the hosing, the relight.
  await ev(() => {
    const G = window.__game, g = G.game;
    window.__b = window.__spawn('bolt', 0, -window.__st.hw + 1.3); window.__s = window.__spawn('sedan', 8, -window.__st.hw + 1.3);
    window.__b.health = 12; window.__s.health = 12;
    const a = window.__at(-3, window.__st.hw + 10);
    G.teleport(a.x, a.z, Math.atan2(window.__b.x - a.x, window.__b.z - a.z));
    g.sky.ask(19.6, 'clear', true);
  });
  let shotBurn = false, shotWreck = false, shotHose = false, shotHiss = false;
  const rec = { boltSprayS: 0, sedanSprayS: 0, boltOutAt: -1, sedanOutAt: -1, seemsOutAt: -1, relitAt: -1, maxFires: 0, arrived: -1 };
  for (let sec = 1; sec <= 330; sec++) {
    await t.step(60);
    const s = await ev(() => {
      const f = window.__f, i = f.info(), g = window.__game.game;
      let alight = 0;
      for (const v of g.vehicles.list) if (!v.wreck && !v.sunk && v.health < 20) alight++;
      const bb = f.blazes.find((b) => b.v === window.__b), sb = f.blazes.find((b) => b.v === window.__s);
      return {
        alight, n: f.blazes.length, arrived: i.stats.arrived, spraying: i.trucks.reduce((n, k) => n + k.spraying, 0),
        trucks: i.trucks.map((k) => k.state + '@' + k.d).join(' '),
        bolt: bb ? { water: +bb.water.toFixed(1), need: bb.need, smoulder: +bb.smoulder.toFixed(1), relit: bb.relit, tgt: !!bb.truck } : null,
        sedan: sb ? { water: +sb.water.toFixed(1), tgt: !!sb.truck } : null,
        wb: window.__b.wreck, ws: window.__s.wreck, rs: !!window.__s.removed, stats: i.stats,
      };
    });
    rec.maxFires = Math.max(rec.maxFires, s.n + s.alight);
    if (rec.arrived < 0 && s.arrived > 0) rec.arrived = sec;
    if (s.bolt && s.bolt.water > 0 && s.bolt.smoulder <= 0) rec.boltSprayS++;
    if (s.sedan && s.sedan.water > 0) rec.sedanSprayS++;
    if (rec.sedanOutAt < 0 && s.ws && !s.sedan && sec > 10) { rec.sedanOutAt = sec; console.log('  sedan blaze gone at', sec, 'removed', s.rs, 'doused', s.stats.doused); }
    if (rec.seemsOutAt < 0 && s.stats.seemsOut > 0) rec.seemsOutAt = sec;
    if (rec.relitAt < 0 && s.stats.relit > 0) rec.relitAt = sec;
    if (rec.boltOutAt < 0 && s.wb && !s.bolt && sec > 10) rec.boltOutAt = sec;
    if (sec % 15 === 0) console.log(`t=${sec}s fires ${s.n}+${s.alight} trucks ${s.trucks} bolt ${JSON.stringify(s.bolt)} sedan ${JSON.stringify(s.sedan)}${t.errors.length ? ' ERRORS ' + t.errors.length : ''}`);
    const close = (file) => ev(() => {
      const G = window.__game, b = window.__b, c = window.__s, S = window.__st;
      const mx = (b.x + c.x) / 2, mz = (b.z + c.z) / 2;
      G.view(mx - S.dz * 11 - S.dx * 3, 2.6 + b.y, mz + S.dx * 11 - S.dz * 3, mx, b.y + 1.2, mz);
    }).then(() => t.step(2)).then(() => t.shot(path.join(OUT, file))).then(() => ev(() => window.__game.view()));
    if (SHOTS && !shotBurn && sec === 3) { shotBurn = true; await close('bolt-and-sedan-alight.png'); }
    if (SHOTS && !shotWreck && s.wb && s.ws && sec >= 9) { shotWreck = true; await close('bolt-and-sedan-blazes.png'); }
    if (SHOTS && !shotHose && s.spraying > 0 && s.bolt && s.bolt.water > 3) { shotHose = true; await t.shot(path.join(OUT, 'bolt-hosed.png')); }
    if (SHOTS && !shotHiss && s.bolt && s.bolt.smoulder > 0 && rec.seemsOutAt > 0 && sec >= rec.seemsOutAt + 2) { shotHiss = true; await t.shot(path.join(OUT, 'bolt-hissing.png')); }
    if (rec.boltOutAt > 0 && rec.sedanOutAt > 0) break;
  }
  console.log('bolt run', JSON.stringify(rec));
  check(rec.maxFires <= 6, 'never more than the cap of fires at once', `max ${rec.maxFires}`);
  check(rec.arrived > 0 && rec.sedanOutAt > 0, 'the engine comes; the blaze of the sedan is gone (water, or snow on the ground burns a wreck out at 2x)', `sedan under water ${rec.sedanSprayS}s, gone at ${rec.sedanOutAt}s`);
  check(rec.seemsOutAt > 0 && rec.relitAt > rec.seemsOutAt, 'the Bolt seems out, hisses, and goes up again', `seems out at ${rec.seemsOutAt}s, relit at ${rec.relitAt}s`);
  // A petrol wreck takes 4.5 s of one hose: 3.75 s with the crew's two.
  check(rec.boltOutAt > 0 && rec.boltSprayS >= 3.75 * 6, 'the Bolt takes far longer to douse, and is out at last', `Bolt under water ${rec.boltSprayS}s (both douses) vs 3.75 s for a petrol wreck; out at ${rec.boltOutAt}s`);
  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
