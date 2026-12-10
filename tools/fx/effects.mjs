// The photographic effects (Dec 10, fire part two, unit 6; src/fx/particles.ts + tools/blender/effects.py). Single player.
//
//   node tools/fx/effects.mjs [--noshots] [--q=low] [--before]
//
//  1. the effects sheet (public/textures/fx.webp, fx_low.webp on q=low) and the fire sheet load;
//  2. an explosion: the flash borrows a fire light (high; none on low), the fireball and its smoke play the rendered
//     frames, the dust ring and the sparks are made, a scorch is laid, and the light is back to 0 afterwards;
//  3. weapons.explode (the launcher and car blasts) goes through the same path;
//  4. a damaged car steams (health ~45) and a worse one smokes black (health ~22);
//  5. the engine crew's water on a burning car makes steam (sim/fire.ts -> emitters.steam);
//  6. bullet impacts on a wall make a flash, sparks and a puff;
//  7. tyre smoke;
//  8. frame time and draw calls with a blast's cloud in view: the rendered sheet vs the painted fallback (--before);
//  9. no page errors.
// --before turns the effects sheet off (the painted puffs every effect used before this unit) for the "before" pictures.
// Pictures (unless --noshots) in scratch/fx8/ (prefix "before_" with --before). Browsers muted (pw.mjs passes
// --mute-audio). PASS/FAIL per check; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
const BEFORE = process.argv.includes('--before');
const Q = (process.argv.find((a) => a.startsWith('--q=')) || '').slice(4);
const OUT = path.join(ROOT, 'scratch', 'fx8');
const PRE = (BEFORE ? 'before_' : '') + (Q ? Q + '_' : '');
if (SHOTS) mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `net=0&stage=4&road=dry&season=summer${Q ? '&q=' + Q : ''}`, width: 1280, height: 720 });
const ev = (fn, arg) => t.page.evaluate(fn, arg);
const shot = async (name) => { if (SHOTS) await t.shot(path.join(OUT, PRE + name)); };
try {
  const st = await ev(() => {
    const G = window.__game, g = G.game;
    g.sky.ask(13, 'clear', true);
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
    window.__at = (s, side = 0) => { const S = window.__st; return { x: S.x + S.dx * s - S.dz * side, z: S.z + S.dz * s + S.dx * side, h: Math.atan2(S.dx, S.dz) }; };
    window.__spawn = (kind, s, side = 0) => { const a = window.__at(s, side); const v = g.vehicles.spawn(kind, a.x, a.z, a.h); v.driver = null; return v; };
    window.__clear = () => {
      for (const k of [...f.trucks]) f.removeTruck(k);
      while (f.blazes.length) f.out(0, false);
      const S = window.__st;
      for (const o of [...g.vehicles.list]) if (o !== g.player.vehicle && Math.hypot(o.x - S.x, o.z - S.z) < 150) g.vehicles.remove(o);
      // Let every particle die.
      for (let i = 0; i < 40; i++) g.tick(0.25);
    };
    // Look at street point s (side metres off the middle) from `back` metres behind and `up` high.
    window.__look = (s, side, back, up, ty = 1.5, off = 0) => {
      const a = window.__at(s, side), S = window.__st;
      const gy = g.player.y;
      G.view(a.x - S.dx * back - S.dz * off, gy + up, a.z - S.dz * back + S.dx * off, a.x, gy + ty, a.z);
    };
    // Count every wisp of steam, whoever asks (the emitter by name and the car's own radiator both end in fx.steam).
    window.__steam = 0;
    const fxo = g.fx, orig = fxo.steam.bind(fxo);
    fxo.steam = (...a) => { window.__steam++; orig(...a); };
    // The pictures are of the effects: the HUD's paperwork is hidden.
    const css = document.createElement('style');
    css.textContent = '[class*="hud"], [class*="toast"], [class*="touch"] { visibility: hidden !important; }';
    document.head.appendChild(css);
    window.__clear();
    const a = window.__at(-30, 0);
    G.teleport(a.x, a.z, a.h);
    G.step(10);
    return { street: e.name };
  });
  console.log('street', st.street);

  // ── 1. The sheets load ──
  let sheets = null;
  for (let i = 0; i < 60; i++) {
    sheets = await ev(() => { const fx = window.__game.game.fx; return { fire: fx.flipbook, fx: fx.fxSheet }; });
    if (sheets.fire && sheets.fx) break;
    await t.page.waitForTimeout(500);
  }
  check(sheets.fire && sheets.fx, 'the fire sheet and the effects sheet load', JSON.stringify(sheets));
  if (BEFORE) await ev(() => { window.__game.game.fx.fxs = false; });

  // Models arrive a few seconds after boot.
  await t.page.waitForTimeout(4000);

  // ── 2. An explosion, at three moments ──
  const ex = await ev(() => {
    const G = window.__game, g = G.game, fx = g.fx, a = window.__at(0, 0);
    window.__look(0, 0, 18, 2.4, 3.5, 5);
    G.step(2);
    const live0 = fx.live, sc0 = fx.scorches;
    const gy = g.player.y;
    window.__exAt = { x: a.x, y: gy + 0.5, z: a.z };
    fx.emitters.explosion(a.x, gy + 0.5, a.z, 1);
    G.step(2);
    const lamps = fx.lamps.map((l) => +l.intensity.toFixed(1));
    return { made: fx.live - live0, scorch: fx.scorches - sc0, lamps, sheet: fx.fxSheet };
  });
  await shot('explosion_1_flash.png');
  await ev(() => window.__game.step(22));
  await shot('explosion_2_fireball.png');
  const ex2 = await ev(() => { const G = window.__game; G.step(150); return { live: G.game.fx.live, lamps: G.game.fx.lamps.map((l) => +l.intensity.toFixed(1)) }; });
  await shot('explosion_3_smoke.png');
  console.log('explosion', JSON.stringify(ex), JSON.stringify(ex2));
  check(ex.made > 40 && ex.scorch === 1, 'an explosion makes its particles and lays a scorch', JSON.stringify(ex));
  if (Q === 'low') check(ex.lamps.length === 0, 'q=low: no lights for the flash (hemisphere lift only)', JSON.stringify(ex.lamps));
  else check(ex.lamps.length > 0 && ex.lamps[ex.lamps.length - 1] > 20, 'the flash lights the street (a fire light lent to it)', JSON.stringify(ex.lamps));
  check(ex2.lamps.every((v) => v === 0), 'the flash light is off again afterwards', JSON.stringify(ex2.lamps));

  // ── 3. weapons.explode goes the same way ──
  const wx = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons, a = window.__at(40, 0), sc0 = g.fx.scorches, b0 = w.stats.blasts;
    w.explode(a.x, g.player.y + 0.5, a.z, 6, 0, false);
    G.step(2);
    return { blasts: w.stats.blasts - b0, scorch: g.fx.scorches - sc0 };
  });
  check(wx.blasts === 1 && wx.scorch === 1, 'weapons.explode (launcher, car blasts) draws the same explosion', JSON.stringify(wx));

  // ── 4. Damaged cars: radiator steam, and black smoke ──
  const dmg = await ev(() => {
    const G = window.__game, g = G.game;
    window.__clear();
    const v1 = window.__spawn('sedan', 0, -1.8), v2 = window.__spawn('sedan', 9, 1.8);
    v1.health = 45; v2.health = 22; v1.color = 0x8a8f96; v2.color = 0x2c4a7a;
    window.__look(4, 0, 14, 2.6, 2, 7);
    const s0 = window.__steam, live0 = g.fx.live;
    for (let i = 0; i < 4; i++) G.step(60);
    return { steam: window.__steam - s0, live: g.fx.live - live0, h: [v1.health, v2.health] };
  });
  await shot('car_smoking.png');
  check(dmg.steam > 10, 'damaged cars steam and smoke', JSON.stringify(dmg));

  // ── 5. Hosed fire steams ──
  const hose = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f;
    window.__clear();
    const v = window.__spawn('sedan', 0, 1.6);
    v.health = 12;
    window.__burn = v;
    return { ok: true };
  });
  let sprayAt = -1, steamAt0 = 0;
  for (let sec = 1; sec <= 200; sec++) {
    const s = await ev(() => {
      const G = window.__game, g = G.game, f = window.__f, v = window.__burn;
      // Keep it alight but not a wreck while the crew comes.
      for (let i = 0; i < 60; i++) { g.tick(1 / 60); if (!v.wreck && v.health < 12) v.health = 12; }
      g.render();
      return { spraying: f.trucks.some((k) => k.crew.some((c) => c.on)), steam: window.__steam, trucks: f.trucks.length };
    });
    if (s.spraying && sprayAt < 0) { sprayAt = sec; steamAt0 = s.steam; }
    if (sprayAt > 0 && sec >= sprayAt + 2) break;
  }
  const hose2 = await ev(() => {
    const G = window.__game, g = G.game, f = window.__f, v = window.__burn, k = f.trucks[0];
    // From across the street, side on: the crew, the water and what boils off the car.
    const S = window.__st, c = k?.crew[0]?.p ?? g.player, sd = ((c.x - v.x) * S.dz - (c.z - v.z) * S.dx) > 0 ? -1 : 1;
    G.view(v.x + S.dz * 11 * sd - S.dx * 4, v.y + 2.6, v.z - S.dx * 11 * sd - S.dz * 4, v.x, v.y + 1.2, v.z);
    G.step(20);
    return { steam: window.__steam, health: Math.round(v.health) };
  });
  await shot('hosed_fire_steam.png');
  check(sprayAt > 0 && hose2.steam - steamAt0 > 5, 'the engine crew\'s water on a burning car steams', `spray at ${sprayAt}s, steam ${hose2.steam - steamAt0}, car ${hose2.health}`);

  // ── 6. Bullet sparks on a wall at night ──
  const bul = await ev(() => {
    const G = window.__game, g = G.game, w = g.player.weapons, S = window.__st;
    window.__clear();
    g.sky.ask(22.5, 'clear', true);
    // Find a wall: trace sideways off the street from a few places along it.
    let hit = null;
    for (let s = -60; s <= 60 && !hit; s += 10) for (const side of [1, -1]) {
      const a = window.__at(s, 0), dx = -S.dz * side, dz = S.dx * side, y = g.player.y + 1.4;
      const d = w.trace(a.x, y, a.z, dx, 0, dz, 40, null);
      if (d < 40 && w.hKind === 1 && d > 4) { hit = { x: a.x + dx * d, y, z: a.z + dz * d, nx: w.hnx, ny: w.hny, nz: w.hnz, d, dx, dz }; break; }
    }
    if (!hit) return { hit: null };
    G.view(hit.x + hit.nx * 4.5 + hit.dz * 1.5, hit.y + 0.6, hit.z + hit.nz * 4.5 - hit.dx * 1.5, hit.x, hit.y, hit.z);
    G.step(30);
    const live0 = g.fx.live;
    for (let i = 0; i < 4; i++) { g.fx.emitters.bulletImpact(hit.x + (Math.random() - 0.5) * 0.6, hit.y + (Math.random() - 0.5) * 0.5, hit.z, hit.nx, hit.ny, hit.nz); G.step(2); }
    G.step(3);
    return { hit, made: g.fx.live - live0 };
  });
  await shot('bullet_sparks_night.png');
  check(!!bul.hit && bul.made > 10, 'bullet impacts on a wall: flash, sparks, a puff', JSON.stringify({ made: bul.made, d: bul.hit && +bul.hit.d.toFixed(1) }));

  // ── 7. Tyre smoke ──
  const tyre = await ev(() => {
    const G = window.__game, g = G.game, fx = g.fx;
    window.__clear();
    g.sky.ask(15, 'clear', true);
    const v = window.__spawn('sports', 0, 0);
    v.color = 0xb3261e;
    window.__look(0, 0, -9, 1.6, 0.8, 5);
    const s = Math.sin(v.h), c = Math.cos(v.h), sp = v.spec, rx = v.x - s * sp.wheelbase * 0.5, rz = v.z - c * sp.wheelbase * 0.5, ht = sp.track * 0.5;
    const live0 = fx.live;
    // A burnout's worth (car() makes 100 x slip a second at the rear wheels).
    for (let f = 0; f < 150; f++) {
      for (let n = 0; n < 1; n++) { const side = f & 1 ? 1 : -1; fx.emitters.tireSmoke(rx - c * ht * side, v.y + 0.12, rz + s * ht * side, 0, 0, 0.8); }
      G.step(1);
    }
    return { made: fx.live - live0 };
  });
  await shot('tyre_smoke.png');
  check(tyre.made > 60, 'tyre smoke', JSON.stringify(tyre));

  // ── 8. Frame time and draw calls ──
  const perf = await ev(() => {
    const G = window.__game, g = G.game, gl = g.renderer.getContext(), fx = g.fx;
    window.__clear();
    g.sky.ask(13, 'clear', true);
    window.__look(0, 0, 24, 3.2, 3, 6);
    const a = window.__at(0, 0);
    G.step(20);
    const run = (blast) => {
      for (let i = 0; i < 20; i++) { G.step(1); gl.finish(); }
      if (blast) { fx.emitters.explosion(a.x, g.player.y + 0.5, a.z, 1); for (let i = 0; i < 30; i++) G.step(1); }
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) { g.tick(1 / 60); g.render(); gl.finish(); }
      return { ms: +((performance.now() - t0) / 120).toFixed(2), calls: g.renderer.info.render.calls, live: fx.live };
    };
    const was = fx.fxs;
    const off = run(false);
    fx.fxs = true; const on = run(true);
    window.__clear();
    fx.fxs = false; const painted = run(true);
    fx.fxs = was;
    window.__clear();
    const off2 = run(false);
    return { idle: +((off.ms + off2.ms) / 2).toFixed(2), sheet: on, painted, callsIdle: off.calls };
  });
  console.log('perf', JSON.stringify(perf));
  check(perf.sheet.ms - perf.painted.ms < 3, 'frame time with a blast in view: rendered sheet close to the painted puffs', `idle ${perf.idle} ms, sheet ${perf.sheet.ms} ms (${perf.sheet.calls} calls, ${perf.sheet.live} live), painted ${perf.painted.ms} ms (${perf.painted.calls} calls)`);
  check(perf.sheet.calls <= perf.callsIdle + 3, 'no extra draw calls for the rendered effects (same two pools)', `idle ${perf.callsIdle}, blast (sheet) ${perf.sheet.calls}, blast (painted) ${perf.painted.calls}`);

  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
} catch (e) {
  console.log('FAIL  threw', e && e.stack || e);
  failed++;
} finally {
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
