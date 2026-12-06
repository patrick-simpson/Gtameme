// Phone graphics BASELINE (quality-dec4 unit 7). Re-run for the after-numbers of units 8-10: same scenarios, same
// places, same hour, same seconds, one comparable table.
//
//   node tools/phone/baseline.mjs                         everything (inventory, load, scenes) -> tools/phone/baseline.json
//   node tools/phone/baseline.mjs --only inventory|load|scenes
//   node tools/phone/baseline.mjs --q auto,low,medium --secs 8 --cpu 4 --out tools/phone/after-unit8.json
//   node tools/phone/baseline.mjs --phone              measure a REAL phone over adb/CDP (needs `adb devices` to list one)
//   --dist     run the scenes on the production build in dist/ too (the source server has no .ktx2 pictures)
//   --townrefl 0  add ?townrefl=0 (no pre-made town reflections: the before half of round3 unit 4)
//   --ktx 0    add ?ktx=0 (the build's original .webp pictures instead of its .ktx2): the before half of unit 8's before/after
// texMB counts a compressed texture by its real mip bytes (BC7/ASTC/ETC2 as transcoded), others as w*h*4 (+1/3 mips),
// over every texture a scene material reaches, its own uniforms included (custom shaders).
//
// Hardware: by default this is PHONE EMULATION on the laptop: headed Chromium (real laptop GPU, not software), a
// Pixel-class landscape viewport (915x412 css px, device scale 2.625, touch), CPU throttled 4x through
// Emulation.setCPUThrottlingRate. Every number is therefore "emulated": the GPU is the laptop's, which is much faster than
// a phone GPU, so GPU-bound costs (fill rate, texture bandwidth) are UNDERSTATED and CPU/JS costs are roughly a 4x slow-down.
// Use the numbers to compare before/after on the same machine, not as phone fps.
// --phone: the same scenes in the phone's own Chrome (adb forward tcp:9222 localabstract:chrome_devtools_remote, then
// chromium.connectOverCDP). Nothing on the phone is changed; the tab is closed at the end. Always ?net=0 and muted.
//
// Scenes (all ?net=0&save=0, 13:00, downtown at -30,0 facing north): stand = on foot, still; drive = a sedan held on the
// street at speed (x and heading pinned, throttle held, turned round at the ends), over 'secs' seconds of the real loop
// (requestAnimationFrame deltas, no forced sync). Load runs the production build (dist/) gzipped like the live site, cold
// cache, "Fast 4G" (9 Mbit/s, 165 ms) + the CPU throttle.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../pw.mjs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const only = opt.only ? String(opt.only).split(',') : ['inventory', 'load', 'scenes'];
const QS = String(opt.q ?? 'auto,low,medium,high').split(',');
// --desktop: a 1280x720 laptop window, no CPU throttle, no network throttle (the desktop half of a load comparison).
// --distdir <dir>: serve another build folder than dist/ (a before-build kept aside).
const SECS = Number(opt.secs ?? 8), CPU = Number(opt.cpu ?? (opt.desktop ? 1 : 4));
const OUT = path.resolve(ROOT, String(opt.out ?? 'tools/phone/baseline.json'));
const ADB = 'C:/Users/User/AppData/Local/Android/Sdk/platform-tools/adb.exe';
const FAST4G = { offline: false, latency: 165, downloadThroughput: 9 * 1024 * 1024 / 8, uploadThroughput: 1.5 * 1024 * 1024 / 8 };
// Pixel-class, landscape (what the game is played in).
const PHONE = { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36' };
const DEVICE = opt.desktop ? { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false } : PHONE;
const KTXQ = (opt.ktx !== undefined && String(opt.ktx) === '0' ? '&ktx=0' : '')
  // --grade 0: the film look of quality-dec4 unit 9 off (core/look.ts), for its before-numbers.
  + (opt.grade !== undefined && String(opt.grade) === '0' ? '&grade=0' : '')
  // --townrefl 0: the town's pre-made reflections off (src/world/townRefl.ts, round3 unit 4), for its before-numbers.
  + (opt.townrefl !== undefined && String(opt.townrefl) === '0' ? '&townrefl=0' : '')
  // --paint 0: the city's sheets painted at start-up instead of the pre-painted files (unit 10's before-numbers).
  + (opt.paint !== undefined && String(opt.paint) === '0' ? '&paint=0' : '')
  // --ao 0: no baked contact shadow (unit 10's before-numbers for it).
  + (opt.ao !== undefined && String(opt.ao) === '0' ? '&ao=0' : '');
const result = { when: new Date().toISOString(), mode: opt.phone ? 'REAL PHONE' : `emulated (Pixel-class, CPU ${CPU}x, laptop GPU)`, secs: SECS, cpu: CPU };
const kb = (n) => Math.round(n / 1024);
const mb = (n) => +(n / 1048576).toFixed(1);

// ---------------------------------------------------------------- 1. texture inventory (files, no browser)
function dimsOf(buf) {
  if (buf.length > 24 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const f = buf.toString('latin1', 12, 16);
    if (f === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    if (f === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
    if (f === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p < buf.length - 9) { if (buf[p] !== 0xff) { p++; continue; } const m = buf[p + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [buf.readUInt16BE(p + 7), buf.readUInt16BE(p + 5)]; p += 2 + buf.readUInt16BE(p + 2); }
  }
  return [0, 0];
}
function inventory() {
  const rows = [], PUB = path.join(ROOT, 'public');
  const gpu = (w, h) => Math.round(w * h * 4 * 4 / 3); // RGBA8 + full mip chain
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else {
    const ext = path.extname(e.name).toLowerCase(), rel = path.relative(PUB, p).replace(/\\/g, '/');
    if (['.webp', '.png', '.jpg', '.jpeg'].includes(ext) && !/^(promo|audio)\//.test(rel)) { const buf = fs.readFileSync(p), [w, h] = dimsOf(buf); rows.push({ file: rel, src: 'file', w, h, disk: buf.length, gpu: gpu(w, h) }); }
    if (ext === '.glb') {
      const buf = fs.readFileSync(p), jl = buf.readUInt32LE(12), j = JSON.parse(buf.toString('utf8', 20, 20 + jl));
      const binStart = 20 + jl + 8;
      (j.images || []).forEach((im, i) => { if (im.bufferView === undefined) return; const bv = j.bufferViews[im.bufferView], data = buf.subarray(binStart + (bv.byteOffset || 0), binStart + (bv.byteOffset || 0) + bv.byteLength), [w, h] = dimsOf(data); rows.push({ file: `${rel}#img${i}`, src: 'glb-embedded', w, h, disk: bv.byteLength, gpu: gpu(w, h) }); });
    } } } };
  walk(PUB);
  rows.sort((a, b) => b.gpu - a.gpu);
  const sum = (f) => rows.filter(f).reduce((a, r) => ({ n: a.n + 1, disk: a.disk + r.disk, gpu: a.gpu + r.gpu }), { n: 0, disk: 0, gpu: 0 });
  const all = sum(() => true), tot = { ...all, 'ktx2 gpu @8bpp+mips (x0.25 of RGBA8)': Math.round(all.gpu / 4), 'ktx2 gpu @4bpp+mips (x0.125)': Math.round(all.gpu / 8) };
  return { total: tot, files: sum((r) => r.src === 'file'), embedded: sum((r) => r.src === 'glb-embedded'), top: rows.slice(0, 40), all: rows };
}

// ---------------------------------------------------------------- servers
async function sourceServer() {
  const server = await createServer({ root: ROOT, logLevel: 'error', clearScreen: false, optimizeDeps: { noDiscovery: true, include: [] },
    cacheDir: path.join(os.tmpdir(), 'pc-vite-phone-' + process.pid), server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  return { url: `http://127.0.0.1:${server.httpServer.address().port}`, close: () => server.close() };
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ktx2': 'image/ktx2' };
const ZIP = new Set(['.html', '.js', '.css', '.glb', '.svg', '.json', '.wasm']);
async function distServer() {
  const DIST = path.resolve(ROOT, String(opt.distdir ?? 'dist')), zipped = new Map(), sent = { files: 0, bytes: 0, byExt: {}, raw: 0 };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const file = path.join(DIST, p);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(file).toLowerCase(); let body = fs.readFileSync(file); const rawLen = body.length;
    const head = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (ZIP.has(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) { if (!zipped.has(file)) zipped.set(file, zlib.gzipSync(body, { level: 9 })); body = zipped.get(file); head['Content-Encoding'] = 'gzip'; }
    const e = ext.slice(1) || 'html'; sent.files++; sent.bytes += body.length; sent.raw += rawLen; sent.byExt[e] = (sent.byExt[e] || 0) + body.length;
    head['Content-Length'] = body.length; res.writeHead(200, head); res.end(body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, sent, close: () => srv.close(), built: fs.statSync(path.join(DIST, 'index.html')).mtime.toISOString() };
}

// ---------------------------------------------------------------- browser (emulated or phone)
async function openPage() {
  if (opt.phone) {
    const { execSync } = await import('node:child_process');
    execSync(`"${ADB}" forward tcp:9222 localabstract:chrome_devtools_remote`);
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    const ctx = browser.contexts()[0], page = await ctx.newPage();
    return { page, browser, cdp: await ctx.newCDPSession(page), close: async () => { await page.close(); await browser.close().catch(() => {}); } };
  }
  const browser = await chromium.launch({ channel: 'chromium', headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--window-size=1000,560'] });
  const ctx = await browser.newContext(DEVICE), page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  return { page, browser, cdp, close: () => browser.close() };
}
const errorsOf = (page) => { const e = []; page.on('pageerror', (x) => e.push(String(x.message || x).slice(0, 200))); page.on('console', (m) => { if (m.type() === 'error' && !/youtube|google|gstatic|doubleclick|ytimg/.test(m.text() + (m.location()?.url ?? ''))) e.push(m.text().slice(0, 200)); }); return e; };

// ---------------------------------------------------------------- 2. load to playable (dist, Fast 4G)
async function loadRun(q) {
  const srv = await distServer(), b = await openPage(), errors = errorsOf(b.page);
  try {
    await b.cdp.send('Network.enable'); if (!opt.desktop) await b.cdp.send('Network.emulateNetworkConditions', FAST4G);
    await b.cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const t0 = Date.now();
    await b.page.goto(`${srv.url}/index.html?net=0&save=0${KTXQ}${q === 'auto' ? '' : '&q=' + q}`, { waitUntil: 'commit', timeout: 120000 });
    await b.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 240000, polling: 250 });
    const readyWall = Date.now() - t0;
    await b.page.evaluate(() => window.__game.start());
    await b.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000, polling: 250 });
    const boot = await b.page.evaluate(() => ({ ...window.__game.boot, quality: window.__game.game.quality.name }));
    // let the tail of the download finish, then count what was sent
    let last = -1, quiet = 0; while (quiet < 6) { await b.page.waitForTimeout(1000); quiet = srv.sent.bytes === last ? quiet + 1 : 0; last = srv.sent.bytes; }
    return { q, quality: boot.quality, distBuilt: srv.built, titleMs: Math.round(boot.titleAt), readyWallMs: readyWall, playableMs: Math.round(boot.playableAt),
      wireKB: kb(srv.sent.bytes), rawKB: kb(srv.sent.raw), files: srv.sent.files, wireKBByType: Object.fromEntries(Object.entries(srv.sent.byExt).map(([k, v]) => [k, kb(v)])), errors };
  } finally { await b.close(); srv.close(); }
}

// ---------------------------------------------------------------- 3. scenes (source, real loop)
const pageMeasure = async ([mode, secs, name]) => {
  const G = window.__game, g = G.game;
  const at = [-30, 0, 3.14], path = [-30, 60, -30, -200];
  if (mode === 'stand') { G.teleport(at[0], at[1], at[2]); } else {
    G.teleport(path[0], path[1], 3.14); G.drive('sedan');
  }
  const inner = g.tick, stamps = [];
  let T = 0;
  const veh = () => g.player.vehicle;
  g.tick = function (dt) {
    if (mode === 'drive') { const v = veh(); if (v) { Object.defineProperty(g.input, 'moveY', { configurable: true, get: () => 1, set: () => {} }); v.x = path[0]; v.h = Math.PI; if (v.z < path[3]) { v.z = path[1]; } } }
    return inner.call(g, dt);
  };
  g.frozen = false;
  const d = [];
  await new Promise((res) => { let prev = 0, start = performance.now(); const f = (t) => { if (prev && t - start > 1500) d.push(t - prev); prev = t; if (t - start < secs * 1000 + 1500) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  g.tick = inner; Object.defineProperty(g.input, 'moveY', { configurable: true, writable: true, enumerable: true, value: 0 });
  const v = veh(); const speed = v ? Math.hypot(v.vx ?? 0, v.vz ?? 0) : 0;
  if (v) g.player.exit();
  d.sort((a, b) => a - b);
  const avg = d.reduce((a, b) => a + b, 0) / d.length, pc = (p) => d[Math.min(d.length - 1, Math.floor(d.length * p))];
  return { frames: d.length, fps: +(1000 / avg).toFixed(1), median: +pc(0.5).toFixed(1), p95: +pc(0.95).toFixed(1), p99: +pc(0.99).toFixed(1), worst: +d[d.length - 1].toFixed(1), over33: Math.round(100 * d.filter((x) => x > 33.4).length / d.length), speed: +speed.toFixed(1) };
};
const pageStats = () => {
  const G = window.__game, g = G.game, r = g.renderer;
  // draw calls by category, one frame, main pass and shadow pass apart
  const owner = new Map();
  const mark = (o, k) => { if (o && o.isObject3D) o.traverse((x) => { if (!owner.has(x)) owner.set(x, k); }); };
  const scan = (obj, k, d) => { for (const key of Object.keys(obj)) { if (['game', 'scene', 'world', 'camera', 'renderer'].includes(key)) continue; let v; try { v = obj[key]; } catch { continue; } if (!v || typeof v !== 'object' || v.isTexture) continue; if (v.isObject3D) mark(v, k); else if (d < 2) { if (Array.isArray(v)) v.slice(0, 400).forEach((e) => { if (e && e.isObject3D) mark(e, k); else if (e && typeof e === 'object') scan(e, k, d + 1); }); else scan(v, k, d + 1); } } };
  scan(g.vehicles, 'cars', 0); scan(g.people, 'people', 0); if (g.occupants) scan(g.occupants, 'people', 0);
  const W = new Map(); [...g.world.group.children].forEach((c) => c.traverse((x) => W.set(x, c.name || 'unnamed')));
  const BUILD = /building|landmark|places|campus|civic|casino|hero|house|store|shop|mainland|pardon|speedscan|hall|church/i, STREET = /ground|road|street|sidewalk|puddle/i;
  const cat = (o) => { const c = owner.get(o); if (c) return c; if (/^people/.test(o.name)) return 'people'; const w = W.get(o); if (w) return BUILD.test(w) ? 'buildings' : STREET.test(w) ? 'streets+ground (incl. its instanced props)' : 'props/other'; return 'props/other'; };
  const calls = {}, tris = {}; const orig = r.renderBufferDirect.bind(r);
  r.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) { const k = cat(obj) + (mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial ? ' [shadow]' : ''); calls[k] = (calls[k] || 0) + 1; tris[k] = (tris[k] || 0) + (geo.index ? (grp ? grp.count : geo.index.count) / 3 : (geo.attributes.position?.count ?? 0) / 3) * (obj.isInstancedMesh ? obj.count : 1); return orig(cam, sc, geo, mat, obj, grp); };
  r.info.autoReset = false; r.info.reset(); g.render(); const ri = { ...r.info.render }; r.info.autoReset = true; r.renderBufferDirect = orig;
  // GPU memory estimate: every texture reachable from scene materials + geometry buffers
  const seen = new Set(), tex = []; let geoBytes = 0; const gs = new Set();
  g.scene.traverse((o) => {
    if (o.geometry && !gs.has(o.geometry)) { gs.add(o.geometry); for (const k in o.geometry.attributes) { const a = o.geometry.attributes[k]; geoBytes += (a.array?.byteLength ?? 0); } if (o.geometry.index) geoBytes += o.geometry.index.array.byteLength; }
    for (const m of [].concat(o.material || [])) {
      const slots = Object.keys(m).map((k) => [k, m[k]]);
      if (m.uniforms) for (const k in m.uniforms) slots.push([k, m.uniforms[k] && m.uniforms[k].value]);
      if (m.userData && m.userData.shader && m.userData.shader.uniforms) for (const k in m.userData.shader.uniforms) slots.push([k, m.userData.shader.uniforms[k].value]);
      for (const [k, t] of slots) { if (t && t.isTexture && !seen.has(t.uuid)) { seen.add(t.uuid); const im = t.image || {}, w = im.width || im.naturalWidth || t.source?.data?.width || 0, h = im.height || im.naturalHeight || t.source?.data?.height || 0;
        const comp = t.isCompressedTexture && t.mipmaps && t.mipmaps.length && t.mipmaps[0].data;
        const mip = t.generateMipmaps && t.minFilter >= 1004 ? 4 / 3 : 1;
        const bytes = comp ? t.mipmaps.reduce((a, l) => a + (l.data ? l.data.byteLength : 0), 0) : Math.round(w * h * 4 * mip);
        tex.push({ name: t.name || k, w, h, bytes, fmt: comp ? t.format : 'rgba8' }); } }
    }
  });
  tex.sort((a, b) => b.bytes - a.bytes);
  const pm = performance.memory;
  const gl = r.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?', dpr: window.devicePixelRatio, canvas: `${r.domElement.width}x${r.domElement.height}`, pixelRatioSet: r.getPixelRatio(),
    quality: g.quality.name, governorStep: g.gov.step, governorChoice: g.gov.choice && g.gov.choice.reason || null, calls: ri.calls, triangles: ri.triangles, points: ri.points, callsByCategory: calls, trisByCategory: Object.fromEntries(Object.entries(tris).map(([k, v]) => [k, Math.round(v)])),
    glTextures: r.info.memory.textures, glGeometries: r.info.memory.geometries, programs: r.info.programs ? r.info.programs.length : 0,
    sceneTextures: tex.length, sceneTextureBytes: tex.reduce((a, t) => a + t.bytes, 0), compressedTextures: tex.filter((t) => t.fmt !== 'rgba8').length, compressedBytes: tex.filter((t) => t.fmt !== 'rgba8').reduce((a, t) => a + t.bytes, 0), topTextures: tex.slice(0, 12), geometryBytes: geoBytes, jsHeapMB: pm ? +(pm.usedJSHeapSize / 1048576).toFixed(0) : null };
};
async function sceneRun(q, srvUrl) {
  const b = await openPage(), errors = errorsOf(b.page);
  try {
    const t0 = Date.now();
    await b.page.goto(`${srvUrl}/index.html?net=0&save=0${KTXQ}${q === 'auto' ? '' : '&q=' + q}`, { waitUntil: 'commit', timeout: 180000 });
    await b.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 300000, polling: 250 });
    const readyMs = Date.now() - t0;
    await b.page.evaluate(() => { const G = window.__game; G.start(); G.setTime(13); G.freeze(false); G.teleport(-30, 0, 3.14); });
    // wait for the downloads and the opening view to settle (the models arrive in the first seconds)
    let last = -1, quiet = 0; for (let i = 0; i < 90 && quiet < 4; i++) { await b.page.waitForTimeout(1000); const st = await b.page.evaluate(() => JSON.stringify(window.__game.loads())); quiet = st === last ? quiet + 1 : 0; last = st; }
    const out = { q, readyMs, rows: {} };
    for (const mode of ['stand', 'drive']) out.rows[mode] = await b.page.evaluate(pageMeasure, [mode, SECS, q]);
    await b.page.evaluate(() => { window.__game.teleport(-30, 0, 3.14); window.__game.freeze(true); });
    await b.page.waitForTimeout(500);
    out.stats = await b.page.evaluate(pageStats);
    out.errors = [...new Set(errors)].slice(0, 8);
    return out;
  } finally { await b.close(); }
}

// ---------------------------------------------------------------- run
if (opt.phone) { const { execSync } = await import('node:child_process'); const d = execSync(`"${ADB}" devices`).toString(); result.adb = d.trim(); if (!/\tdevice/.test(d)) { console.log('NO PHONE ATTACHED (adb devices: none authorised). Re-run without --phone for emulation.'); process.exit(2); } }
if (only.includes('inventory')) { const inv = inventory(); result.inventory = { total: inv.total, files: inv.files, embedded: inv.embedded, top: inv.top, all: inv.all.map((r) => [r.file, r.w, r.h, r.disk, r.gpu]) }; console.log('INVENTORY', JSON.stringify({ total: inv.total, files: inv.files, embedded: inv.embedded })); for (const r of inv.top.slice(0, 15)) console.log(`  ${String(kb(r.gpu)).padStart(7)} KB gpu ${String(kb(r.disk)).padStart(6)} KB disk ${r.w}x${r.h}  ${r.file}`); }
if (only.includes('load')) { result.load = []; for (const q of (opt.loadall ? QS : QS.filter((x) => ['auto', 'low'].includes(x)))) { try { const r = await loadRun(q); result.load.push(r); console.log('LOAD', JSON.stringify(r)); } catch (e) { result.load.push({ q, error: String(e).slice(0, 300) }); console.log('LOAD FAIL', q, String(e).slice(0, 200)); } } }
if (only.includes('scenes')) {
  result.scenes = []; const srv = opt.phone ? { url: String(opt.url ?? 'https://gta.doofus.live'), close() {} } : opt.dist ? await distServer() : await sourceServer();
  result.scenesOn = opt.phone ? 'phone' : opt.dist ? 'dist' + (KTXQ ? ' ' + KTXQ : '') : 'source';
  try { for (const q of QS) { try { const r = await sceneRun(q, srv.url); result.scenes.push(r); console.log('SCENE', q, JSON.stringify(r.rows), r.stats.quality, 'calls', r.stats.calls, 'tris', r.stats.triangles); } catch (e) { result.scenes.push({ q, error: String(e).slice(0, 300) }); console.log('SCENE FAIL', q, String(e).slice(0, 300)); } } } finally { srv.close(); }
  console.log(`\n${result.mode}: downtown, ${SECS}s real loop, ms per frame\nq        mode   fps   med   p95   p99  worst  >33ms%  calls  tris(k)  textures  texMB  geoMB  heapMB  quality`);
  for (const s of result.scenes) { if (s.error) continue; for (const m of ['stand', 'drive']) { const r = s.rows[m], t = s.stats; console.log(`${s.q.padEnd(8)} ${m.padEnd(6)} ${String(r.fps).padStart(5)} ${String(r.median).padStart(5)} ${String(r.p95).padStart(5)} ${String(r.p99).padStart(5)} ${String(r.worst).padStart(6)} ${String(r.over33).padStart(6)} ${String(t.calls).padStart(6)} ${String(Math.round(t.triangles / 1000)).padStart(8)} ${String(t.sceneTextures).padStart(9)} ${String(mb(t.sceneTextureBytes)).padStart(6)} ${String(mb(t.geometryBytes)).padStart(6)} ${String(t.jsHeapMB).padStart(7)}  ${t.quality}`); } } }
fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); console.log('wrote', path.relative(ROOT, OUT));
