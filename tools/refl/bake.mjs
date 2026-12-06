// Bake the town's pre-made reflections (src/world/townRefl.ts) from the running game: a 6 x 128 cube strip at the
// grade's four moods (day, golden hour, night, storm) from a downtown street, written to public/textures/refl/.
//   node tools/refl/bake.mjs [--at x,z] [--size 128] [--only day,night] [--name town]
// --name falls --at 20,-1830: Tepid Falls's set (Main Street by the square), read on the mainland (townRefl.ts reflAt).
// Never the live town (net=0), no sound (pw.mjs mutes), summer ground so no lying snow is baked into the picture.
import fs from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const [X, Z] = arg('at', '-30,0').split(',').map(Number);
const SIZE = +arg('size', 128);
const only = arg('only', 'day,golden,night,storm').split(',');
const NAME = arg('name', 'town');
const out = path.join(ROOT, 'public/textures/refl');
fs.mkdirSync(out, { recursive: true });

const t = await boot({ query: 'q=high&net=0&save=0&season=summer' });
try {
  // The player stands aside, so the camera's own body is not in the picture; the town streams in round here.
  await t.game((g, a) => g.teleport(a[0], a[1] + 45, 0), [X, Z]);
  await t.step(60); await t.page.waitForTimeout(9000); await t.step(60); await t.page.waitForTimeout(3000); await t.step(30);
  const y = (await t.info()).y + 1.3;
  // Golden hour: the evening hour the sun stands about 4 degrees up (inside filmLook's golden band).
  let golden = 18;
  for (let h = 15; h <= 21; h += 0.25) {
    const s = await t.game((g, h) => { g.setTime(h); g.step(2); return g.townRefl().sunY; }, h);
    if (s < 0.07) { golden = h - 0.25; break; }
  }
  const moods = { day: [13, 'clear'], golden: [golden, 'clear'], night: [23, 'clear'], storm: [13, 'rain'] };
  const log = {};
  for (const m of only) {
    const [h, w] = moods[m];
    await t.game((g, a) => { g.setWeather(a[1]); g.setTime(a[0]); }, [h, w]);
    await t.step(120); await t.page.waitForTimeout(1500); await t.step(30);
    const r = await t.game((g, a) => g.captureTown(a[0], a[1], a[2], a[3]), [X, y, Z, SIZE]);
    const buf = Buffer.from(r.url.split(',')[1], 'base64');
    fs.writeFileSync(path.join(out, `${NAME}_${m}.webp`), buf);
    log[m] = { hour: h, weather: w, kb: +(buf.length / 1024).toFixed(1), maxLinear: +r.max.toFixed(2), townShare: +r.townShare.toFixed(3) };
  }
  console.log(JSON.stringify({ at: [X, y, Z], log, errors: t.errors }));
} finally { await t.close(); }
