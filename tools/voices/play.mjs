// The voice packs in the game (U10, Dec 10: every voice American Kokoro, -16 LUFS, Opus 40 kbps): src/audio/voices.ts,
// src/audio/audio.ts (duckSongs / songLevel), src/audio/radio.ts. The browser is muted (tools/pw.mjs --mute-audio):
// nothing is heard; everything is read from the decoded buffers and the gain nodes.
//
//   node tools/voices/play.mjs
//
// 1. Every pack's index: ids unique, clips in order and not overlapping, every clip 0.4-16 s.
// 2. In the game: every pack loads (WebM/Opus in Chromium) and decodes; its buffer covers its last clip; every clip's
//    level in the decoded buffer (RMS) sits within 3 dB of the pack's median and none of them clips.
// 3. A passer-by's bark next to the player plays and pulls the radio's songs down (songLevel < 0.7), and they come back.
// 4. A megaphone from a cruiser nearby plays and ducks the songs too; a bark far away (60 m) does not duck them.
// 5. A generated station's DJ: the song goes down to a fifth under the ident.

import { boot } from '../pw.mjs';
import fs from 'node:fs';

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const PACKS = ['dj-wdoof', 'dj-lowtide', 'dj-ledger', 'dj-cannery', 'dj-fishbone', 'dj-wtpd', 'dj-carols', 'ads', 'police', 'barks', 'dj-claudefm', 'dj-claudefm-react'];

for (const p of PACKS) {
  const ix = JSON.parse(fs.readFileSync(new URL(`../../public/audio/voice/${p}.json`, import.meta.url), 'utf8')).clips;
  const ids = new Set(ix.map((c) => c[0]));
  let ordered = true;
  for (let i = 1; i < ix.length; i++) if (ix[i][1] < ix[i - 1][1] + ix[i - 1][2]) ordered = false;
  const lens = ix.map((c) => c[2]);
  check(ids.size === ix.length && ordered && Math.min(...lens) >= 0.4 && Math.max(...lens) <= 16, `${p}: index sound`, `${ix.length} clips, ${Math.min(...lens).toFixed(2)}..${Math.max(...lens).toFixed(2)} s`);
}

const t = await boot({ query: 'net=0', width: 900, height: 520 });
t.page.on('pageerror', (e) => { console.log('NOTE  page error: ' + String(e).slice(0, 160)); failed++; });
await t.page.mouse.click(450, 260); await t.page.keyboard.press('Shift');
await t.game((g) => { g.setTime(12); g.setWeather('clear'); g.step(30); });
const st = await t.page.evaluate(() => window.__game.game.audio.core.ctx.state);
check(st === 'running', 'audio context running (muted browser)', st);

// 2. every pack loads and decodes
const levels = await t.page.evaluate(async (packs) => {
  const G = window.__game.game, core = G.audio.core, Pack = G.audio.voices.police.constructor;
  const out = {};
  for (const name of packs) {
    const pk = new Pack(name); pk.load(core);
    for (let i = 0; i < 100 && pk.state === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    if (pk.state !== 'ready') { out[name] = { state: pk.state }; continue; }
    const d = pk.buf.getChannelData(0), sr = pk.buf.sampleRate, last = pk.clips[pk.clips.length - 1];
    const db = pk.clips.map((c) => { let s = 0, n = 0, pk2 = 0; for (let i = Math.floor(c.t * sr); i < Math.min(d.length, (c.t + c.d) * sr); i++) { s += d[i] * d[i]; n++; pk2 = Math.max(pk2, Math.abs(d[i])); } return [10 * Math.log10(s / n + 1e-12), pk2]; });
    out[name] = { state: pk.state, covers: pk.buf.duration + 0.05 >= last.t + last.d, sr, db: db.map((x) => x[0]), peak: Math.max(...db.map((x) => x[1])) };
  }
  return out;
}, PACKS);
for (const p of PACKS) {
  const L = levels[p];
  if (L.state !== 'ready') { check(false, `${p}: loads and decodes`, L.state); continue; }
  const s = [...L.db].sort((a, b) => a - b), med = s[s.length >> 1], spread = Math.max(...L.db.map((x) => Math.abs(x - med)));
  check(L.covers && spread <= 3 && L.peak < 0.99, `${p}: decoded, levels even, no clipping`, `RMS median ${med.toFixed(1)} dBFS, worst ${spread.toFixed(1)} dB off, peak ${L.peak.toFixed(2)}`);
}

// 3-5: in a car on a generated station
await t.game((g) => { g.drive('sedan'); g.step(30); });
await t.page.evaluate(() => { const R = window.__game.game.audio.radio; R.station = 2; R.tuneAt = 0; });
const real = async (ms) => { const n = Math.ceil(ms / 50); for (let i = 0; i < n; i++) { await t.page.waitForTimeout(50); await t.game((g) => g.step(1)); } };
await real(1500);
const dj = await t.page.evaluate(() => { const R = window.__game.game.audio.radio; return { st: R.station, player: !!R.player, stats: { ...R.voice.stats }, duck: R.player ? R.player.duck.gain.value : -1 }; });
check(dj.player && dj.stats.idents >= 1 && dj.duck < 0.3, 'a station DJ: the song ducks to a fifth under the ident', `station ${dj.st}, idents ${dj.stats.idents}, ${dj.stats.last}, song gain ${dj.duck.toFixed(2)}`);
await real(9000);
const back = await t.page.evaluate(() => window.__game.game.audio.radio.player?.duck.gain.value ?? -1);
check(back > 0.9, 'and comes back after the line', back.toFixed(2));

const bark = await t.page.evaluate(async () => {
  const G = window.__game.game, V = G.audio.voices, c = G.audio.core;
  for (let i = 0; i < 60 && V.barks.state !== 'ready'; i++) { V.barks.load(c); await new Promise((r) => setTimeout(r, 100)); }
  const before = c.songLevel();
  const ok = V.bark('bump', c.lx + 2, c.lz + 1, 0, 0, true);
  await new Promise((r) => setTimeout(r, 350));
  return { ok, last: V.last, before, during: c.songLevel(), gain: c.songs.gain.value };
});
check(bark.ok && bark.before > 0.99 && bark.during < 0.7 && bark.gain < 0.8, 'a bark 2 m away plays and pulls the songs under it', `${bark.last}, level ${bark.before.toFixed(2)} -> ${bark.during.toFixed(2)}, gain ${bark.gain.toFixed(2)}`);
await real(4000);
const after = await t.page.evaluate(() => { const c = window.__game.game.audio.core; return { l: c.songLevel(), g: c.songs.gain.value }; });
check(after.l > 0.95 && after.g > 0.9, 'the songs come back after the bark', `${after.l.toFixed(2)} gain ${after.g.toFixed(2)}`);

const mega = await t.page.evaluate(async () => {
  const G = window.__game.game, V = G.audio.voices, c = G.audio.core;
  for (let i = 0; i < 60 && V.police.state !== 'ready'; i++) { V.police.load(c); await new Promise((r) => setTimeout(r, 100)); }
  const ok = V.speak({ x: c.lx + 8, y: 0, z: c.lz }, 'mega');
  await new Promise((r) => setTimeout(r, 400));
  return { ok, last: V.last, during: c.songLevel() };
});
check(mega.ok && mega.during < 0.7, 'a megaphone 8 m away plays and ducks the songs', `${mega.last}, level ${mega.during.toFixed(2)}`);
await real(9000);
const far = await t.page.evaluate(async () => {
  const G = window.__game.game, V = G.audio.voices, c = G.audio.core;
  const ok = V.bark('flee', c.lx + 60, c.lz, 1, 0, true);
  await new Promise((r) => setTimeout(r, 350));
  return { ok, during: c.songLevel() };
});
check(far.during > 0.99, 'a bark 60 m away does not duck the radio', `played ${far.ok}, level ${far.during.toFixed(2)}`);

await t.close?.();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
