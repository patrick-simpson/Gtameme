// Opens every system the split touches (or sits near) once, on the production build, and reports errors.
//   node tools/split/opencheck.mjs [--src]   (default: dist/; --src: the Vite source server)
// Casino: sits at each game kind straight after boot (before the idle fetch could land: the "shuffling" path) and
// again later, and checks a real game (not the placeholder) is on the panel. Then the race builder, photo mode, the
// wardrobe, and a walk on the mainland.
import { boot } from '../pw.mjs';
const dist = !process.argv.includes('--src');
const t = await boot({ dist, query: 'net=0&save=0&q=low&stage=4', width: 1280, height: 720 });
const out = {};
out.chunks = await t.page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.js$/.test(r.name)).map((r) => r.name.split('/').pop()));
// 1. Casino, early: the pack may not be here yet.
out.casinoEarly = await t.game(async (g) => {
  const f = window.__game.game.todo.casino, res = {};
  for (const kind of ['slots', 'blackjack', 'videopoker', 'roulette', 'craps', 'baccarat', 'keno', 'wheel', 'telnet', 'board']) {
    const s = f.seats.find((q) => q.kind === kind && !f.taken.has(q.id)); if (!s) { res[kind] = 'no seat'; continue; }
    g.teleport(s.x, s.z + 1, 0); g.step(10);
    f.sitAt(s.id);
    for (let i = 0; i < 40 && !f.current; i++) await new Promise((r) => setTimeout(r, 100));
    g.step(20);
    const body = document.querySelector('.cf-body');
    const text = (body?.textContent ?? '').replace(/\s+/g, ' ').trim();
    res[kind] = (f.current?.constructor?.name ?? 'none') + ' | ' + text.slice(0, 50) + (/coming|closed for a moment|shuffling/i.test(text) ? '  <-- NOT A REAL GAME' : '');
    f.leave(); g.step(10);
  }
  return res;
});
// 2. Race builder (the map's panel), photo mode, wardrobe.
out.ui = await t.game(async (g) => {
  const G = window.__game.game, m = G.todo.menu, res = {};
  G.setPaused(true); g.step(2);
  m.setTab(0); m.rbPanel.toggle(true); g.step(2);
  res.raceBuilder = m.rbPanel.open ? 'open, ' + document.querySelectorAll('.rb-on').length + ' host' : 'closed';
  m.rbPanel.toggle(false);
  m.setTab(5); g.step(2);
  res.wardrobe = (document.querySelector('.wd-page, [class*="wd-"]') ? 'shown' : 'no wardrobe dom');
  m.setTab(0);
  G.setPaused(false); g.step(5);
  G.photo.toggle(); g.step(30);
  res.photo = G.photo.open ? 'open' : 'did not open';
  G.photo.toggle(); g.step(5);
  for (let i = 0; i < 100 && !G.spectate; i++) await new Promise((r) => setTimeout(r, 100));
  res.spectate = G.spectate ? 'loaded, on=' + G.spectate.on : 'NOT LOADED';
  G.setPaused(true); g.step(2); G.setPaused(false); g.step(5); // its pause-menu hook runs
  return res;
});
// 3. The mainland: Tepid Falls' Main St and the campus.
out.mainland = await t.game((g) => {
  const res = [];
  for (const [x, z] of [[70, -1500], [-480, -1700], [340, -1300]]) { g.teleport(x, z, 0); g.step(60); const p = window.__game.game.player; res.push(`${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)} ${p.mode}`); }
  return res;
});
out.chunksAfter = await t.page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.js$/.test(r.name)).map((r) => r.name.split('/').pop()));
console.log(JSON.stringify(out, null, 1));
console.log('errors', JSON.stringify(t.errors));
await t.close();
