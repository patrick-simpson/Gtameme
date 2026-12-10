// The Molotov in a shared town (Dec 9, fire part two, unit 3; src/ent/molotov.ts, net/fight.ts). LOCAL services only (the
// Node home, as tools/net/*.mjs; never the live town). Run `npm ci` in server/ once.
//
//   node tools/fire/molotov-net.mjs
//
// Two visitors by a quiet street, a sedan of the town's parked at the kerb. Checks:
//  - the GUEST throws one at the town's car: the host is shown it fly (a Rocket event marked as a bottle) and break (a
//    Splash), draws the pool itself, and the town's car (the host's to count) catches in it; the guest's own screen shows
//    the pool too and lights nothing of the town's;
//  - the HOST throws one at the guest's feet: the guest is shown it fly and break and draws the pool, and the guest's OWN
//    player catches fire there (each browser takes what a pool does to its own player);
//  - no page errors on either page.
// PASS/FAIL per check; exits 1 on a FAIL.

import { services, wait, sleep, check, failures, rolesSoon } from '../net/hardlib.mjs';

const S = services({ main: 8971, lookup: 8972, backup: 8973 });
S.startMain(); S.startBackup();
try {
  if (!(await S.up(8971)) || !(await S.up(8973))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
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

  // ── The guest throws at the town's car ──
  const m0 = await host.page.evaluate(() => ({ ...window.__game.game.player.weapons.molotov.stats }));
  const gThrow = await guest.page.evaluate(([x, z, y]) => {
    const g = window.__game.game, p = g.player, M = p.weapons.molotov;
    // Beside the car's flank, on the road side: the pool runs under it.
    // On the road beside the car's flank: the pool runs under it.
    const l = Math.hypot(p.x - x, p.z - z);
    M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, x + (p.x - x) / l * 1.3, y, z + (p.z - z) / l * 1.3);
    return { thrown: M.stats.thrown, me: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)], car: [+x.toFixed(1), +y.toFixed(1), +z.toFixed(1)] };
  }, [spot.x, spot.z, spot.y]);
  const seen = await wait(async () => (await host.page.evaluate(() => window.__game.game.player.weapons.molotov.stats.remoteThrows)) > m0.remoteThrows, 8000, 50);
  check(!!seen, 'host: is shown the guest\'s bottle fly', JSON.stringify(gThrow));
  const broke = await wait(async () => {
    const i = await host.page.evaluate(() => window.__game.game.player.weapons.molotov.info());
    return i.stats.remoteSplashes > m0.remoteSplashes ? i : null;
  }, 8000, 50);
  check(!!broke && broke.pools.some((o) => o.from > 0 && !o.dud), 'host: is shown it break, and draws the guest\'s pool of fire', broke ? JSON.stringify(broke.pools) : '');
  const caught = await wait(async () => (await host.page.evaluate(() => window.__car.health)) < 20, 12000, 100);
  const gk = await guest.page.evaluate(() => window.__game.game.player.weapons.molotov.stats.lastKind);
  check(!!caught, "host: the town's car in the guest's pool catches (the host counts it)", `guest saw it break on kind ${gk} (4 = a car)`);
  const gi = await guest.page.evaluate(() => { const g = window.__game.game; return { m: g.player.weapons.molotov.info(), blazes: g.systems.find((s) => s.tag === 'fire').blazes.length }; });
  check(gi.m.stats.broke >= 1 && gi.m.stats.pools + gi.m.stats.duds >= 1 && gi.blazes === 0, 'guest: its own bottle broke and pooled on its screen; it lit nothing of the town\'s', JSON.stringify({ stats: gi.m.stats, blazes: gi.blazes }));
  await sleep(11000);

  // ── The host throws at the guest's feet ──
  const g0 = await guest.page.evaluate(() => ({ ...window.__game.game.player.weapons.molotov.stats }));
  // (Arson brings the Patrol: the guest may have been booked and moved. Back to the street, nobody looking for her.)
  const at = await guest.page.evaluate(([gx, gz]) => { const G = window.__game, p = G.game.player; p.heat = 0; G.teleport(gx, gz, 0); p.health = 100; return { x: p.x, z: p.z, y: p.person.y }; }, [spot.gx, spot.gz]);
  await sleep(1500);
  await host.page.evaluate(([x, z, y]) => {
    const g = window.__game.game, p = g.player, M = p.weapons.molotov;
    M.throw(p.x, p.y + 1.6, p.z, 0, 0, 1, true, x + 0.4, y, z + 0.4);
  }, [at.x, at.z, at.y]);
  const gs = await wait(async () => {
    const i = await guest.page.evaluate(() => window.__game.game.player.weapons.molotov.info());
    return i.stats.remoteThrows > g0.remoteThrows && i.stats.remoteSplashes > g0.remoteSplashes ? i : null;
  }, 8000, 50);
  check(!!gs, 'guest: is shown the host\'s bottle fly and break', gs ? JSON.stringify(gs.stats) : '');
  check(!!gs && gs.pools.some((o) => o.from > 0), 'guest: draws the host\'s pool', gs ? JSON.stringify(gs.pools) : '');
  const burnt = await wait(async () => {
    const i = await guest.page.evaluate(() => { const g = window.__game.game; return { burning: g.player.weapons.molotov.playerBurning, health: g.player.health }; });
    return i.burning || i.health < 100 ? i : null;
  }, 6000, 50);
  const where = burnt || await guest.page.evaluate(() => { const g = window.__game.game, p = g.player; return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), y: +p.person.y.toFixed(2), seated: !!p.seated, h: p.health, state: g.state, pools: p.weapons.molotov.info().pools }; });
  check(!!burnt, 'guest: its own player standing in the host\'s pool catches fire', JSON.stringify(where));
  const net = await guest.page.evaluate(() => { const f = window.__game.net().fight || {}; return { bottlesGot: f.bottlesGot, splashesGot: f.splashesGot, splashesDone: f.splashesDone, bottlesSent: f.bottlesSent, splashesSent: f.splashesSent }; });
  console.log('guest fight counters', JSON.stringify(net));
  const errs = [...A.errs(), ...B.errs()];
  check(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
} catch (e) {
  check(false, 'ran', String(e && e.stack || e));
} finally {
  await S.end();
}
console.log(failures() ? `${failures()} FAILED` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
