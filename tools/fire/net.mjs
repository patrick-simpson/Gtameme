// Fire and the Fire Department in a shared town (push Dec 6, lane 4; src/sim/fire.ts). LOCAL services only (the Node
// home, as tools/net/*.mjs; never the live town). Run `npm ci` in server/ once.
//
//   node tools/fire/net.mjs
//
// Two visitors. On the host: a parked car beside both players is set alight. Checks:
//  - the guest sees it alight, then burnt out (car health rides the traffic frames, as before);
//  - the host's department dispatches an engine; the guest runs none of its own (no blazes, no trucks there);
//  - the guest is shown that engine as the real thing (kind 'engine', sent as the wrecker's index with paint nibble ENGINE_PAINT; bar,
//    a siren unit), and it comes up the street to the fire on the guest's screen too;
//  - no page errors.
// PASS/FAIL per check; exits 1 on a FAIL.

import { services, wait, sleep, check, failures, rolesSoon } from '../net/hardlib.mjs';

const S = services({ main: 8961, lookup: 8962, backup: 8963 });
S.startMain(); S.startBackup();
try {
  if (!(await S.up(8961)) || !(await S.up(8963))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
  const A = await S.visitor('A', S.viaMain, [640, 360]), B = await S.visitor('B', S.viaMain, [640, 360]);
  const ok = await Promise.all([A, B].map((t) => t.until((x) => x.status === 'online' && x.count === 2, 90000)));
  if (!ok.every(Boolean)) throw new Error('not online');
  const r = await rolesSoon([A, B]);
  const host = r?.host, guest = r?.guests[0];
  if (!host || !guest) throw new Error('no host');
  // Both players by a quiet street; a sedan parked at the kerb between them, the host's.
  const spot = await host.page.evaluate(() => {
    const G = window.__game, g = G.game, SG = g.plan.streets, p = g.player;
    g.sky.ask(13, 'clear', true);
    let best = null;
    for (const e of SG.edges) {
      if (e.deck || e.closed || e.oneWay || e.divided || e.len < 70) continue;
      const c = SG.pointAt(e, e.len / 2), d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 200 && (!best || d < best.d)) best = { e, d };
    }
    const e = best.e, c = SG.pointAt(e, e.len / 2), off = e.hw - 1.25;
    const x = c.x - c.dz * off, z = c.z + c.dx * off;
    for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - x, o.z - z) < 6) g.vehicles.remove(o);
    const v = g.vehicles.spawn('sedan', x, z, Math.atan2(c.dx, c.dz));
    v.driver = null;
    window.__lit = v;
    const px = c.x + c.dz * (e.hw + 9), pz = c.z - c.dx * (e.hw + 9);
    G.teleport(px, pz, Math.atan2(x - px, z - pz));
    return { x, z, px, pz };
  });
  await guest.page.evaluate(([x, z, px, pz]) => window.__game.teleport(px + 3, pz, Math.atan2(x - px, z - pz)), [spot.x, spot.z, spot.px, spot.pz]);
  await sleep(4000);
  await host.page.evaluate(() => { window.__lit.health = 12; });
  const guestView = () => guest.page.evaluate(([x, z]) => {
    const g = window.__game.game, f = g.systems.find((s) => s.tag === 'fire');
    const near = g.vehicles.list.filter((v) => Math.hypot(v.x - x, v.z - z) < 3);
    const eng = g.vehicles.list.filter((v) => v.spec.kind === 'engine' && v.shared);
    return {
      alight: near.some((v) => !v.wreck && v.health < 20), wreck: near.some((v) => v.wreck),
      dressed: f.dressed.size, units: f.units.length, kinds: eng.map((v) => v.spec.kind), wreckers: g.vehicles.list.filter((v) => v.spec.kind === 'tow' && v.shared).length, ownBlazes: f.blazes.length, ownTrucks: f.trucks.length,
      engine: eng.length ? Math.round(Math.min(...eng.map((v) => Math.hypot(v.x - x, v.z - z)))) : -1,
    };
  }, [spot.x, spot.z]);
  const alight = await wait(async () => (await guestView()).alight, 30000, 200);
  // Dec 9: the guest's OWN car is the guest's to light. Parked nose to tail with the host's burning car, it warms; a shown
  // car is never lit from the guest; its own car can be, and the host is shown that fire.
  const own = await guest.page.evaluate(async ([x, z]) => {
    const G = window.__game, g = G.game, f = g.systems.find((s) => s.tag === 'fire');
    const lit = g.vehicles.list.find((v) => Math.hypot(v.x - x, v.z - z) < 3);
    if (!lit) return { none: true };
    const ax = lit.x - Math.sin(lit.h) * 5.3, az = lit.z - Math.cos(lit.h) * 5.3;
    g.player.teleport(ax + 3, az, 0);
    const v = g.vehicles.spawn('hatch', ax, az, lit.h);
    G.drive(v.id);
    const h0 = v.health;
    await new Promise((r) => setTimeout(r, 2500));
    const h1 = v.health;
    const shownLit = f.ignite(lit, 'crash');
    const mine = f.ignite(v, 'crash');
    return { h0, h1: +h1.toFixed(1), shownLit, mine, now: +v.health.toFixed(1) };
  }, [spot.x, spot.z]);
  check(own.h1 < own.h0 && !own.shownLit && own.mine && own.now < 20, "guest: its own car warms beside the host's fire and can be lit there; a shown car never", JSON.stringify(own));
  const hostSees = await wait(async () => (await host.page.evaluate(([x, z]) => {
    const g = window.__game.game, w = g.systems.find((s) => typeof s.burnInfo === 'function');
    return w.burnInfo().some((b) => b.told && Math.hypot(b.x - x, b.z - z) < 12);
  }, [spot.x, spot.z])), 15000, 200);
  check(!!hostSees, "the host is shown the guest's own car alight");
  await guest.page.evaluate(() => { const g = window.__game.game; if (g.player.vehicle) g.player.exit(); });
  check(!!alight, 'the guest sees the host\'s parked car alight');
  const wreck = await wait(async () => (await guestView()).wreck, 40000);
  check(!!wreck, 'the guest sees it burnt out');
  const hostSent = await wait(async () => (await host.page.evaluate(() => window.__game.game.systems.find((s) => s.tag === 'fire').info().stats.dispatched)) > 0, 60000);
  check(!!hostSent, 'the host dispatches an engine');
  const shown = await wait(async () => { const v = await guestView(); return v.dressed > 0 && v.kinds.length > 0 ? v : null; }, 60000);
  check(!!shown, 'the guest is shown the engine as kind engine (light bar, siren unit)', shown ? `kinds ${shown.kinds}, ${shown.dressed} dressed, ${shown.units} siren units, ${shown.engine} m off` : '');
  const g1 = await guestView();
  check(g1.ownBlazes === 0 && g1.ownTrucks === 0, 'the guest runs no fire or engines of its own', JSON.stringify(g1));
  const closer = await wait(async () => { const v = await guestView(); return v.engine >= 0 && v.engine < 40 ? v : null; }, 150000, 1000);
  const hi = await host.page.evaluate(() => window.__game.game.systems.find((s) => s.tag === 'fire').info());
  check(!!closer, 'the engine comes up to the fire on the guest\'s screen', closer ? `${closer.engine} m` : `host: ${JSON.stringify(hi.trucks)}`);
  const errs = [...A.errs(), ...B.errs()];
  check(errs.length === 0, 'no page errors', errs.slice(0, 3).join(' | '));
} catch (e) {
  check(false, 'ran', String(e && e.stack || e));
} finally {
  await S.end();
}
console.log(failures() ? `${failures()} FAILED` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
