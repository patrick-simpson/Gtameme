// The flamethrower in a shared town (Dec 9, fire part two, unit 4; src/ent/flamer.ts, net/fight.ts Flame events). LOCAL
// services only (the Node home, as tools/net/*.mjs; never the live town). Run `npm ci` in server/ once.
//
//   node tools/fire/flamer-net.mjs
//
// Two visitors by a quiet street, a sedan of the town's parked at the kerb. Checks:
//  - the GUEST holds its flamethrower on the town's car: the host hears the stream (Flame events: on, the aim, off), draws
//    it from the guest's body, and the town's car (the host's to count) catches; the guest lights nothing of the town's;
//  - the Flame events are few: a handful a second while held (on/off and the aim, never particles);
//  - the HOST holds its stream on the guest: the guest draws it and the guest's OWN player catches fire;
//  - no page errors on either page.
// PASS/FAIL per check; exits 1 on a FAIL.

import { services, wait, sleep, check, failures, rolesSoon } from '../net/hardlib.mjs';

const S = services({ main: 8981, lookup: 8982, backup: 8983 });
S.startMain(); S.startBackup();
try {
  if (!(await S.up(8981)) || !(await S.up(8983))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
  const A = await S.visitor('A', S.viaMain, [640, 360]), B = await S.visitor('B', S.viaMain, [640, 360]);
  const ok = await Promise.all([A, B].map((t) => t.until((x) => x.status === 'online' && x.count === 2, 90000)));
  if (!ok.every(Boolean)) throw new Error('not online');
  const r = await rolesSoon([A, B]);
  const host = r?.host, guest = r?.guests[0];
  if (!host || !guest) throw new Error('no host');
  const spot = await host.page.evaluate(() => {
    const G = window.__game, g = G.game, SG = g.plan.streets, p = g.player;
    g.sky.ask(13, 'clear', true);
    g.sky.setSnowCover?.(0);
    let best = null;
    for (const e of SG.edges) {
      if (e.deck || e.closed || e.oneWay || e.divided || e.len < 70) continue;
      const c = SG.pointAt(e, e.len / 2), d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 200 && (!best || d < best.d)) best = { e, d };
    }
    const e = best.e, c = SG.pointAt(e, e.len / 2), off = e.hw - 1.25;
    const x = c.x - c.dz * off, z = c.z + c.dx * off;
    for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - x, o.z - z) < 10) g.vehicles.remove(o);
    const v = g.vehicles.spawn('sedan', x, z, Math.atan2(c.dx, c.dz));
    v.driver = null;
    window.__car = v;
    // The host out in the road, eight metres up the street: clear lines both ways.
    const px = c.x + c.dx * 8, pz = c.z + c.dz * 8;
    G.teleport(px, pz, Math.atan2(x - px, z - pz));
    // The guest stands out in the road across from the car: a clear throw.
    return { x, z, px, pz, y: p.y, gx: c.x + c.dz * 3, gz: c.z - c.dx * 3 };
  });
  await guest.page.evaluate(([x, z, px, pz]) => window.__game.teleport(px, pz, Math.atan2(x - px, z - pz)), [spot.x, spot.z, spot.gx, spot.gz]);
  await sleep(5000);

  // ── The guest holds its flamethrower on the town's car ──
  const h0 = await host.page.evaluate(() => ({ ...window.__game.game.player.weapons.flamer.stats }));
  const gSetup = await guest.page.evaluate(([x, z]) => {
    const G = window.__game, g = G.game, p = g.player, w = p.weapons;
    w.give('flamer', 100); w.select(6);
    // Four metres off the car's flank, facing it.
    const l = Math.hypot(p.x - x, p.z - z), px = x + (p.x - x) / l * 4.2, pz = z + (p.z - z) / l * 4.2;
    G.teleport(px, pz, Math.atan2(x - px, z - pz));
    return { at: [+px.toFixed(1), +pz.toFixed(1)] };
  }, [spot.x, spot.z]);
  await sleep(2500);
  const f0 = await guest.page.evaluate(() => ({ ...(window.__game.net().fight || {}) }));
  await guest.page.evaluate(() => window.__game.game.input.press('fire'));
  const t0 = Date.now();
  const heard = await wait(async () => {
    const i = await host.page.evaluate(() => window.__game.game.player.weapons.flamer.info());
    return i.streams.some((s) => s.from > 0 && s.on) ? i : null;
  }, 6000, 50);
  check(!!heard, "host: hears the guest's stream and draws it", heard ? JSON.stringify(heard.streams) : JSON.stringify(gSetup));
  const caught = await wait(async () => (await host.page.evaluate(() => window.__car.health)) < 20, 9000, 100);
  const secs = (Date.now() - t0) / 1000;
  const gi = await guest.page.evaluate(() => { const g = window.__game.game, F = g.player.weapons.flamer; return { kind: F.stats.lastKind, on: F.info().on, blazes: g.systems.find((s) => s.tag === 'fire').blazes.length, carsLit: F.stats.carsLit }; });
  check(!!caught, "host: the town's car in the guest's stream catches (the host counts it)", `${secs.toFixed(1)} s; guest's stream ends on kind ${gi.kind} (4 = a car)`);
  check(gi.on && gi.carsLit === 0, "guest: its stream burns on its own screen and lights nothing of the town's", JSON.stringify(gi));
  await sleep(1000);
  await guest.page.evaluate(() => window.__game.game.input.held.delete('fire'));
  const held = (Date.now() - t0) / 1000;
  const off = await wait(async () => {
    const i = await host.page.evaluate(() => window.__game.game.player.weapons.flamer.info());
    return i.streams.every((s) => s.from === 0 || !s.on) ? i : null;
  }, 4000, 50);
  check(!!off, "host: the guest's stream goes out when the trigger is let go");
  const f1 = await guest.page.evaluate(() => ({ ...(window.__game.net().fight || {}) }));
  const sent = f1.flamesSent - f0.flamesSent, bytes = f1.flameBytesSent - f0.flameBytesSent;
  check(sent >= 2 && sent / held <= 6.5, 'the stream travels as a few Flame events a second, not particles', `${sent} events, ${bytes} bytes over ${held.toFixed(1)} s held`);
  await sleep(4000);

  // ── The host holds its stream on the guest ──
  const at = await guest.page.evaluate(([gx, gz]) => { const G = window.__game, p = G.game.player; p.heat = 0; p.weapons.select(0); G.teleport(gx, gz, 0); p.health = 100; return { x: p.x, z: p.z }; }, [spot.gx, spot.gz]);
  await sleep(1500);
  const g1 = await guest.page.evaluate(() => ({ ...window.__game.game.player.weapons.flamer.stats }));
  await host.page.evaluate(([x, z]) => {
    const G = window.__game, g = G.game, p = g.player, w = p.weapons;
    p.heat = 0;
    w.give('flamer', 100); w.select(6);
    const l = Math.hypot(p.x - x, p.z - z) || 1, px = x + (p.x - x) / l * 3.5, pz = z + (p.z - z) / l * 3.5;
    G.teleport(px, pz, Math.atan2(x - px, z - pz));
  }, [at.x, at.z]);
  await sleep(1200);
  await host.page.evaluate(() => window.__game.game.input.press('fire'));
  const burnt = await wait(async () => {
    const i = await guest.page.evaluate(() => { const g = window.__game.game, F = g.player.weapons.flamer; return { burning: g.player.weapons.molotov.playerBurning, health: g.player.health, remote: F.stats.remoteOn, streams: F.info().streams }; });
    return i.burning ? i : null;
  }, 7000, 50);
  await host.page.evaluate(() => window.__game.game.input.held.delete('fire'));
  const gw = burnt || await guest.page.evaluate(() => { const g = window.__game.game, p = g.player, F = p.weapons.flamer; return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), streams: F.info().streams, stats: F.stats }; });
  check(!!burnt && burnt.remote > g1.remoteOn, "guest: draws the host's stream, and its own player in it catches fire", JSON.stringify(gw));
  const errs = [...A.errs(), ...B.errs()];
  check(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
} catch (e) {
  check(false, 'ran', String(e && e.stack || e));
} finally {
  await S.end();
}
console.log(failures() ? `${failures()} FAILED` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
