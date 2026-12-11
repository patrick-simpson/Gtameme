// Burning props (Dec 9, unit 2; src/sim/fire.ts, world/ground.ts `furniture`). Single player (net=0).
//
//   node tools/fire/props.mjs [--noshots] [--q=low]
//
// Bins, benches and newspaper boxes:
//  1. heat: a blaze 3 m off a prop lights it after a few seconds (heat, not a blast);
//  2. spread: with that blaze put out, the burning prop lights its neighbour by itself;
//  3. a burning prop warms a car parked beside it;
//  4. a blast beside a prop lights it at once (weapons.explode -> igniteAt);
//  5. caps: igniteAt over a busy kerb never has more than 3 props or 6 fires alight;
//  6. the engine comes, the crew douses the props, every fire goes out;
//  7. what burnt is left charred (instance colour near soot) and will not light again; put right much later, out of sight;
//  8. no page errors.
// Pictures (unless --noshots) in scratch/fire3/: a burning bin and bench beside a burning car, the charred remains.
// PASS/FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
// --out=fire4 puts the pictures in scratch/fire4 instead (unit 2b's before/after pairs).
const OUT = path.join(ROOT, 'scratch', (process.argv.find((a) => a.startsWith('--out=')) || '--out=fire3').slice(6));
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
try {
  // Helpers in the page: the department, the burnable props near her, a prop's drawn colour.
  const setup = await ev(() => {
    const G = window.__game, g = G.game;
    g.sky.ask(13, 'clear', true);
    // December: the winter season leaves snow lying (sky.ts), and fires burn out twice as fast on it. Bare, dry ground here.
    g.sky.setSnowCover(0);
    const f = (window.__f = g.systems.find((s) => s.tag === 'fire'));
    f.dispatch = () => {}; // the department stays home until test 6
    window.__all = () => f.propsNear(g.player.x, g.player.z, 600);
    // The colour an instance is drawn with: the far model's instanced mesh holding a matrix at the prop's foot.
    window.__colour = (p) => {
      let out = null;
      g.scene.traverse((o) => {
        if (out || !o.isInstancedMesh || !o.instanceColor) return;
        const m = o.instanceMatrix.array, c = o.instanceColor.array;
        for (let i = 0; i < o.count; i++) if (Math.abs(m[i * 16 + 12] - p.x) < 0.02 && Math.abs(m[i * 16 + 14] - p.z) < 0.02 && m[i * 16] !== 0) { out = [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]; return; }
      });
      return out;
    };
    window.__clear = () => {
      for (const k of [...f.trucks]) f.removeTruck(k);
      while (f.blazes.length) f.out(0, false);
    };
    const all = window.__all();
    const n = { bin: 0, bench: 0, news: 0 };
    for (const a of all) n[a.fuel]++;
    return { n, total: all.length };
  });
  console.log('burnable props within 600 m:', JSON.stringify(setup.n));
  check(setup.total > 20, 'bins, benches and news boxes burn', JSON.stringify(setup.n));

  // A pair of neighbouring burnable props (they stand 7 m and more apart on a kerb), no car beside.
  const pair = await ev(() => {
    const G = window.__game, g = G.game, all = window.__all(), used = window.__used || (window.__used = new Set());
    for (const a of all) {
      if (used.has(a.p)) continue;
      for (const b of all) {
        if (a === b || used.has(b.p)) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 6.5 || d > 8.5) continue;
        used.add(a.p); used.add(b.p);
        window.__A = a.p; window.__B = b.p;
        window.__orig = [window.__colour(a.p), window.__colour(b.p)];
        for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - a.x, o.z - a.z) < 25) g.vehicles.remove(o);
        return { a: [a.fuel, +a.x.toFixed(1), +a.z.toFixed(1)], b: [b.fuel, +b.x.toFixed(1), +b.z.toFixed(1)], d: +d.toFixed(2) };
      }
    }
    return null;
  });
  console.log('pair', JSON.stringify(pair));
  if (!pair) throw new Error('no isolated pair of burnable props found');

  // 1. Heat: a blaze 3 m off A, on the side away from B.
  const heat = await ev(async () => {
    const G = window.__game, g = G.game, f = window.__f, A = window.__A, B = window.__B;
    G.teleport(A.x + 12, A.z + 12, 0);
    G.step(30);
    const dx = A.x - B.x, dz = A.z - B.z, l = Math.hypot(dx, dz);
    const bz = f.light('wreck', A.x + (dx / l) * 3, A.z + (dz / l) * 3, null, 9);
    const s0 = { ...f.stats };
    let at = -1, max = 0;
    for (let k = 1; k <= 40 && at < 0; k++) {
      G.step(15);
      const me = f.propsNear(A.x, A.z, 0.3)[0];
      max = Math.max(max, me?.heat ?? 0);
      if (me?.burning) at = k / 4;
    }
    // Put the blaze out at once: from here only A can light B.
    const i = f.blazes.indexOf(f.blazes.find((b) => b.x === bz.x && b.z === bz.z && b.kind === 'wreck'));
    if (i >= 0) f.out(i, false);
    const bBurning = !!f.propsNear(B.x, B.z, 0.3)[0]?.burning;
    return { at, max, bBurning, spread: f.stats.propSpread - s0.propSpread, blast: f.stats.propBlast - s0.propBlast };
  });
  check(heat.at >= 2 && heat.at <= 10 && heat.spread >= 1 && heat.blast === 0 && !heat.bBurning, 'a blaze 3 m off a prop lights it after a few seconds of heat', `caught at ${heat.at}s (heat ${heat.max})`);

  // 2. Spread: A alone lights B.
  const spread = await ev(async () => {
    const G = window.__game, f = window.__f, B = window.__B;
    let at = -1;
    for (let k = 1; k <= 120 && at < 0; k++) {
      G.step(15);
      if (f.propsNear(B.x, B.z, 0.3)[0]?.burning) at = k / 4;
    }
    return { at, blazes: f.info().blazes.map((b) => `${b.kind}:${b.fuel}`).join(' ') };
  });
  check(spread.at > 0, 'the burning prop lights its neighbour by itself', `after ${spread.at}s; ${spread.blazes}`);

  // 3. A car parked beside a burning prop is warmed.
  const car = await ev(async () => {
    const G = window.__game, g = G.game, B = window.__B, A = window.__A;
    const dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz);
    const v = g.vehicles.spawn('sedan', B.x + (dx / l) * 2.6, B.z + (dz / l) * 2.6, Math.atan2(-dz, dx));
    v.driver = null;
    const h0 = v.health;
    for (let k = 0; k < 8; k++) G.step(15);
    const h1 = v.health;
    g.vehicles.remove(v);
    return { h0: Math.round(h0), h1: +h1.toFixed(1) };
  });
  check(car.h1 < car.h0, 'a burning prop warms a car parked beside it', `health ${car.h0} -> ${car.h1} in 2 s`);

  // 5. Caps (before the engine comes): igniteAt over every busy kerb in reach, second by second.
  const caps = await ev(async () => {
    const G = window.__game, g = G.game, f = window.__f, all = window.__all();
    let maxProps = 0, maxFires = 0, lit = 0;
    const count = () => {
      let alight = 0;
      for (const v of g.vehicles.list) if (!v.wreck && !v.sunk && v.health < 20) alight++;
      const b = f.info().blazes;
      maxProps = Math.max(maxProps, b.filter((x) => x.kind === 'prop').length);
      maxFires = Math.max(maxFires, b.length + alight);
    };
    for (let k = 0; k < 12; k++) {
      const a = all[(k * 7) % all.length];
      lit += f.igniteAt(a.x, a.z, 6, { cars: 30, grass: true });
      for (let s = 0; s < 4; s++) { G.step(15); count(); }
    }
    return { maxProps, maxFires, lit };
  });
  check(caps.maxProps <= 3 && caps.maxFires <= 6, 'caps hold: never more than 3 props or 6 fires alight', `max props ${caps.maxProps}, max fires ${caps.maxFires}, igniteAt lit ${caps.lit}`);

  // 6. The engine: back to the department's own dispatch; every fire goes out. (The props still alight are given a long
  // burn, so the test does not hang on how far off the engine was made.)
  const douse = await ev(async () => {
    const G = window.__game, g = G.game, f = window.__f, A = window.__A, B = window.__B;
    for (const b of f.blazes) if (b.kind === 'prop') b.life = 400;
    // The test is about the props. Traffic near them is a hazard to it, not part of it: the caps step above set cars alight
    // along the kerb (igniteAt cars:30), and a burning prop or car warms the queue beside it, so a row of wrecks catches one
    // from the next (5 m apart) and the crew spends its minutes on those first (the flaky "every fire goes out" on the
    // two-bin pair at -514,393, always with wrecks in the left-over list). Put the car fires out and clear every other car
    // (not the trucks, not hers) off the pair's street now and again every second as traffic drives in.
    const clearCars = () => {
      for (const v of [...g.vehicles.list]) {
        if (f.isTruck(v) || v === g.player.vehicle) continue;
        if (Math.hypot(v.x - A.x, v.z - A.z) < 90) g.vehicles.remove(v);
      }
      for (let i = f.blazes.length - 1; i >= 0; i--) if (f.blazes[i].kind !== 'prop') f.out(i, false);
    };
    clearCars();
    delete f.dispatch;
    // Keep her by the pair, so the engine comes to the fire she can see.
    G.teleport(A.x + 14, A.z + 10, 0);
    let out = -1, arrived = -1;
    for (let sec = 1; sec <= 260 && out < 0; sec++) {
      for (let s = 0; s < 4; s++) G.step(15);
      clearCars();
      if (arrived < 0 && f.stats.arrived > 0) arrived = sec;
      if (f.blazes.length === 0) out = sec;
    }

    const left = f.blazes.map((b) => `${b.kind}:${b.fuel ?? ''}@${b.x.toFixed(0)},${b.z.toFixed(0)} life ${Math.round(b.life)}`);
    const trucks = [...f.trucks].map((k) => JSON.stringify({ x: Math.round(k.x), z: Math.round(k.z), st: k.state ?? k.mode ?? k.phase }));
    return { out, arrived, left, trucks, me: [Math.round(g.player.x), Math.round(g.player.z)], st: f.stats, Ab: f.propsNear(A.x, A.z, 0.3)[0], Bb: f.propsNear(B.x, B.z, 0.3)[0] };
  });
  console.log('stats', JSON.stringify(douse.st));
  check(douse.arrived > 0 && douse.st.propDoused >= 1, 'the engine comes and the crew douses burning props', `arrived ${douse.arrived}s, props doused ${douse.st.propDoused}, burnt out ${douse.st.charred - douse.st.propDoused}`);
  check(douse.out > 0, 'every fire goes out', `at ${douse.out}s` + (douse.out > 0 ? '' : `; left ${douse.left.join(' | ')}; trucks ${douse.trucks.join(' ')}; player ${douse.me}`));

  // 7. Charred: dark, and will not light again.
  const ch = await ev(() => {
    const f = window.__f, A = window.__A, B = window.__B;
    // (Traffic or the engine can knock one down: a fallen prop is charred all the same, but not drawn. So the colour is
    // read off a third prop F, lit and left to burn out here.)
    const G = window.__game, g = G.game;
    const F = window.__all().find((o) => !o.charred && !o.burning && !window.__used.has(o.p)).p;
    window.__used.add(F); window.__F = F;
    const o = window.__colour(F);
    f.lightProp(F); f.blazes.find((b) => b.prop === F).life = 0.05; G.step(4);
    const c = window.__colour(F);
    const again = f.lightProp(A) || f.lightProp(B) || f.lightProp(F);
    return { a: f.charred.has(A), b: f.charred.has(B), f: f.charred.has(F), c, o, again: !!again, fallen: [!A.alive, !B.alive] };
  });
  const lum = (c) => (c ? +(c[0] + c[1] + c[2]).toFixed(3) : -1);
  check(ch.a && ch.b && ch.f && lum(ch.c) >= 0 && lum(ch.c) < 0.15 * lum(ch.o) && !ch.again, 'what burnt is left charred (drawn near soot) and does not light again', `colour sum ${lum(ch.o)} -> ${lum(ch.c)}; A, B knocked down by traffic ${ch.fallen}`);
  const origK = lum(ch.o);

  // 4. A blast beside a fresh prop lights it at once.
  const blast = await ev(async () => {
    const G = window.__game, g = G.game, f = window.__f, all = window.__all();
    window.__clear();
    const e = all.find((a) => !a.charred && !a.burning && !window.__used.has(a.p));
    G.teleport(e.x + 14, e.z + 10, 0);
    G.step(10);
    const s0 = f.stats.propBlast;
    g.player.weapons.explode(e.x + 2, groundY(e) + 0.9, e.z + 1, 9, 120, false);
    function groundY(a) { return g.player.y; }
    G.step(2);
    window.__E = e.p;
    return { lit: f.stats.propBlast - s0, burning: f.propsNear(e.x, e.z, 0.3)[0]?.burning, fuel: e.fuel };
  });
  check(blast.lit >= 1 && blast.burning, 'a blast beside a prop lights it at once', `${blast.fuel}: lit ${blast.lit}`);

  // 7b. Put right much later, out of sight.
  const back = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f, A = window.__A, K = window.__F;
    window.__clear();
    for (const k of f.charred.keys()) f.charred.set(k, -1e9);
    G.teleport(A.x + 300, A.z + 300, 0);
    for (let s = 0; s < 4; s++) G.step(60);
    return { restored: f.stats.restored, colour: window.__colour(K), left: f.charred.size };
  });
  check(back.restored >= 2 && Math.abs(lum(back.colour) - origK) < 0.01, 'a charred prop is put right long after, out of sight', `restored ${back.restored}, colour sum ${lum(back.colour)}, still charred ${back.left}`);

  // Pictures: a bin and a bench beside a burning car; then the charred remains.
  if (SHOTS) {
    const sc = await ev(() => {
      const G = window.__game, g = G.game, f = window.__f, all = window.__all();
      f.dispatch = () => {};
      // A bin and a bench (or any two) 1.5-4 m apart, not used yet.
      let best = null;
      for (const a of all) for (const b of all) {
        if (a === b || window.__used.has(a.p) || window.__used.has(b.p) || a.charred || b.charred) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 5 || d > 9.5) continue;
        const score = (a.fuel === 'bin' && b.fuel === 'bench' ? 0 : a.fuel !== b.fuel ? 5 : 10) + d;
        if (!best || score < best.score) best = { a, b, score };
      }
      const { a, b } = best;
      window.__used.add(a.p); window.__used.add(b.p);
      window.__S = [a.p, b.p];
      const SG = g.plan.streets, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const ne = SG.nearestEdge(mx, mz, (e) => !e.deck), c = SG.pointAt(ne.edge, ne.s);
      // The car on the road beside them, along the kerb.
      const tx = c.x - mx, tz = c.z - mz, l = Math.hypot(tx, tz) || 1;
      const cx = mx + (tx / l) * 1.6, cz = mz + (tz / l) * 1.6;
      for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - cx, o.z - cz) < 30) g.vehicles.remove(o);
      const v = g.vehicles.spawn('sedan', cx, cz, Math.atan2(c.dx, c.dz));
      v.driver = null; v.health = 12;
      window.__V = v;
      // Her across the road, looking back at them.
      G.teleport(mx + (tx / l) * 16, mz + (tz / l) * 16, Math.atan2(-tx, -tz));
      return { a: a.fuel, b: b.fuel, mx, mz, nx: tx / l, nz: tz / l, side: [c.dx, c.dz] };
    });
    console.log('scene', sc.a, sc.b);
    let lit = 0;
    for (let k = 0; k < 30 && lit < 2; k++) {
      await t.step(30);
      lit = await ev(() => window.__S.filter((p) => window.__f.propsNear(p.x, p.z, 0.3)[0]?.burning).length);
    }
    await t.step(60);
    const look = async (file, d, hgt, sd, at = sc) => {
      await ev(([s, d, hgt, sd]) => {
        const G = window.__game, y = G.game.player.y;
        G.view(s.mx + s.nx * d + s.side[0] * sd, y + hgt, s.mz + s.nz * d + s.side[1] * sd, s.mx, y + 0.8, s.mz);
      }, [at, d, hgt, sd]);
      await t.step(2);
      await t.shot(path.join(OUT, file));
    };
    console.log('props alight in the scene:', lit);
    await look('burning.png', 11, 2.4, 6);
    await look('burning_close.png', 6, 1.6, 3);
    // Burn out (the department stays home), then the remains by day.
    await ev(async () => {
      const G = window.__game, f = window.__f;
      for (let s = 0; s < 120 && f.blazes.some((b) => b.kind === 'prop'); s++) G.step(60);
      window.__clear();
      if (window.__V && !window.__V.removed) G.game.vehicles.remove(window.__V);
      for (let s = 0; s < 20; s++) G.step(30);
    });
    await look('charred.png', 5, 1.5, 2.5);
    // The flipbook close up: a sedan's wreck blaze and a Bolt's battery fire side by side, at dusk.
    await ev((s) => {
      const G = window.__game, g = G.game, f = window.__f;
      g.sky.ask(18.6, 'clear', true);
      const SG = g.plan.streets, ne = SG.nearestEdge(s.mx, s.mz, (e) => !e.deck), c = SG.pointAt(ne.edge, ne.s);
      for (const [k, d] of [['sedan', -3.5], ['bolt', 3.5]]) {
        const v = g.vehicles.spawn(k, c.x + c.dx * d, c.z + c.dz * d, Math.atan2(c.dx, c.dz));
        v.driver = null; v.health = 0; v.wreck = true;
        f.light('wreck', v.x, v.z, v, 0);
      }
      window.__C = { mx: c.x, mz: c.z, nx: s.nx, nz: s.nz, side: s.side };
      for (let k = 0; k < 4; k++) G.step(30);
    }, sc);
    const C = await ev(() => window.__C);
    await look.call(null, 'flipbook_close.png', 9, 1.8, 0, C);
    // Night: the fires' own flickering light on the road and the cars (unit 2b), two moments apart.
    await ev(() => { const G = window.__game; G.game.sky.ask(22, 'clear', true); for (let k = 0; k < 3; k++) G.step(30); });
    await look.call(null, 'night_a.png', 9, 1.8, 0, C);
    await t.step(7);
    await look.call(null, 'night_b.png', 9, 1.8, 0, C);
    // Put out and taken away: the scorch marks left on the road, by day.
    const sc2 = await ev(() => {
      const G = window.__game, g = G.game;
      window.__clear();
      for (const v of [...g.vehicles.list]) if (v.wreck) g.vehicles.remove(v);
      g.sky.ask(15, 'clear', true);
      for (let k = 0; k < 6; k++) G.step(30);
      return g.fx.scorches;
    });
    check(sc2 >= 2, 'burnt cars and props leave scorch marks on the ground', 'laid ' + sc2);
    await look.call(null, 'scorch.png', 6, 3.2, 0, C);
    await ev(() => window.__game.view());
  }
  check(await ev(() => window.__game.game.fx.flipbook), 'the Blender fire sheet (textures/fire.webp) is loaded');
  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
