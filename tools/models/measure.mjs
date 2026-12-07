// Measure every model file the game downloads. Changes nothing; re-run any time.
//
//   node tools/models/measure.mjs                 table for every public/models/*.glb (and the .webp/.json beside them)
//   node tools/models/measure.mjs --md            the same table as Markdown
//   node tools/models/measure.mjs --detail riverfront,civic,mainst,houses
//                                                 per-file breakdown: bytes per attribute and level, duplicated and unused
//                                                 data, tiny islands, triangles per level per design (lower level vs above)
//   node tools/models/measure.mjs --json scratch/models.json    also write everything measured as JSON
//   node tools/models/measure.mjs --shipped scratch/models/opt   add what the production build ships (bytes, gz) from a
//                                                 folder made by tools/assets/optimize.mjs, e.g.
//     node -e "import('./tools/assets/optimize.mjs').then(m=>m.optimizeAssets({out:'scratch/models/opt',cache:'scratch/models/optcache'}))"
//                                                 (about 100 s cold). The site serves THOSE files (meshopt + quantized), gzipped.
//   node tools/models/measure.mjs --no-validate   skip the Khronos validator (it takes a few seconds per big file)
//
// Validity comes from the Khronos glTF validator (node_modules/gltf-validator, a dev-only package already present through
// @gltf-transform/cli; nothing is shipped to players). Gzip is zlib level 9, a fair stand-in for what the host sends.
// Triangles count mode-4 primitives (indices/3, or vertices/3 without indices); levels come from mesh names ending _0/_1/_2.
// "Tiny islands": connected pieces (vertices welded at 0.1 mm) whose bounding-box diagonal projects under 1 px on a
// 1080-px-tall screen (60 degree vertical FOV, src/core/game.ts) at the distance their level starts (the loaders'
// switch distances, LOD_START below). A piece under 1 px at the nearest distance its level is ever drawn cannot be seen.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const DIR = path.join(ROOT, 'public/models');
const args = process.argv.slice(2);
const flag = (k) => args.includes(k);
const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };

// Where each level starts (metres from the camera), read from the loaders on Dec 7. Key: file, then mesh-name prefix.
// riverfrontAssets.ts NEAR, civicAssets.ts NEAR (default [50,170]), mainStreetAssets.ts NEAR1/NEAR2, houseAssets.ts 55/170.
const LOD_START = {
  riverfront: { mill: [42, 170], fb: [110, 380], stack: [80, 260], '': [42, 170] },
  civic: { ph: [60, 210], dlo: [45, 150], chw: [50, 190], chb: [60, 230], chs: [45, 160], '': [50, 170] },
  mainst: { '': [48, 150] },
  houses: { '': [55, 170] },
};
const PX_PER_RAD = 540 / Math.tan(Math.PI / 6);   // 1080-px screen, 60 degree vertical FOV
const NEAREST_L0 = 2;                              // the closest a player's camera gets to a wall, for level 0

const CT = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

export function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb');
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

function imageInfo(b) {
  if (!b || b.length < 30) return { fmt: '?', w: 0, h: 0 };
  if (b[0] === 0x89 && b[1] === 0x50) return { fmt: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], l = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { fmt: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + l;
    }
    return { fmt: 'jpg', w: 0, h: 0 };
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const k = b.toString('ascii', 12, 16);
    if (k === 'VP8 ') return { fmt: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return { fmt: 'webp', w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
    if (k === 'VP8X') return { fmt: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  }
  return { fmt: '?', w: 0, h: 0 };
}

const accBytes = (a) => a.count * NC[a.type] * CT[a.componentType];
function accView(g, a) {
  const bv = g.json.bufferViews[a.bufferView];
  const es = NC[a.type] * CT[a.componentType], stride = bv.byteStride || es;
  const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
  return { bv, es, stride, start };
}
function readAcc(g, ai) {
  const a = g.json.accessors[ai]; const { es, stride, start } = accView(g, a);
  const n = NC[a.type], out = new Float64Array(a.count * n), dv = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength);
  const rd = { 5126: (o) => dv.getFloat32(o, true), 5125: (o) => dv.getUint32(o, true), 5123: (o) => dv.getUint16(o, true), 5121: (o) => dv.getUint8(o), 5122: (o) => dv.getInt16(o, true), 5120: (o) => dv.getInt8(o) }[a.componentType];
  const cs = CT[a.componentType];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = rd(start + i * stride + c * cs);
  void es; return out;
}
function accHash(g, ai) {
  const a = g.json.accessors[ai]; if (a.bufferView === undefined) return 'sparse' + ai;
  const { es, stride, start } = accView(g, a); const h = crypto.createHash('sha1');
  h.update(a.type + a.componentType + ':');
  if (stride === es) h.update(g.bin.subarray(start, start + a.count * es));
  else for (let i = 0; i < a.count; i++) h.update(g.bin.subarray(start + i * stride, start + i * stride + es));
  return h.digest('hex');
}

const levelOf = (name) => { const m = /_(\d)$/.exec(name || ''); return m ? Number(m[1]) : -1; };
const cat = (sem) => sem === 'POSITION' ? 'pos' : sem === 'NORMAL' ? 'nrm' : sem.startsWith('COLOR') ? 'col' : sem.startsWith('TEXCOORD') ? 'uv' : sem === 'TANGENT' ? 'tan' : 'other';

function measure(file) {
  const buf = fs.readFileSync(path.join(DIR, file));
  const g = parseGlb(buf); const J = g.json;
  const r = { file, bytes: buf.length, gz: zlib.gzipSync(buf, { level: 9 }).length, meshes: (J.meshes || []).length, nodes: (J.nodes || []).length,
    materials: (J.materials || []).length, tris: 0, verts: 0, levels: {}, images: [], ext: J.extensionsUsed || [], json: 0, cats: {} };
  r.json = Buffer.byteLength(JSON.stringify(J));
  for (const m of J.meshes || []) {
    const L = levelOf(m.name);
    for (const p of m.primitives) {
      const pos = J.accessors[p.attributes.POSITION];
      const t = (p.mode ?? 4) === 4 ? (p.indices !== undefined ? J.accessors[p.indices].count : pos.count) / 3 : 0;
      r.tris += t; r.verts += pos.count;
      const k = L < 0 ? '-' : String(L); r.levels[k] ??= { tris: 0, verts: 0 }; r.levels[k].tris += t; r.levels[k].verts += pos.count;
    }
  }
  // bytes per kind (each accessor once)
  const seen = new Set();
  const add = (k, ai) => { if (seen.has(ai)) return; seen.add(ai); r.cats[k] = (r.cats[k] || 0) + accBytes(J.accessors[ai]); };
  for (const m of J.meshes || []) for (const p of m.primitives) {
    for (const [s, ai] of Object.entries(p.attributes)) add(cat(s), ai);
    if (p.indices !== undefined) add('idx', p.indices);
  }
  for (const im of J.images || []) {
    let b = null, size = 0;
    if (im.bufferView !== undefined) { const bv = J.bufferViews[im.bufferView]; b = g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength); size = bv.byteLength; }
    else if (im.uri && !im.uri.startsWith('data:')) { try { b = fs.readFileSync(path.join(DIR, im.uri)); size = b.length; } catch { /* missing */ } }
    const info = imageInfo(b); r.images.push({ name: im.name || '', ...info, bytes: size }); r.cats.img = (r.cats.img || 0) + size;
  }
  return { r, g };
}

async function validate(file) {
  let V; try { V = (await import('gltf-validator')).default; } catch { return { err: -1, warn: -1, info: -1, top: 'gltf-validator not installed' }; }
  const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, file)));
  const rep = await V.validateBytes(bytes, { uri: file, maxIssues: 200, externalResourceFunction: (u) => Promise.resolve(new Uint8Array(fs.readFileSync(path.join(DIR, decodeURIComponent(u))))) });
  const codes = {};
  for (const m of rep.issues.messages) if (m.severity <= 1) codes[m.code] = (codes[m.code] || 0) + 1;
  return { err: rep.issues.numErrors, warn: rep.issues.numWarnings, info: rep.issues.numInfos, top: Object.entries(codes).map(([c, n]) => `${c}x${n}`).join(' ') };
}

// ---- detail for one file ----
function startFor(base, name) {
  const t = LOD_START[base] || { '': [50, 170] };
  const k = Object.keys(t).filter((p) => p && name.startsWith(p)).sort((a, b) => b.length - a.length)[0] ?? '';
  return t[k];
}
function detail(file) {
  const base = file.replace(/\.glb$/, ''); const { r, g } = measure(file); const J = g.json;
  const D = { file, perLevel: {}, dupAcc: { n: 0, bytes: 0 }, unused: {}, tiny: {}, designs: {}, mirrorBytes: 0, dupMeshes: [], dupMaterials: 0, attrs: {} };
  // bytes per kind per level
  const seen = new Set(); const hashes = new Map();
  for (const m of J.meshes) {
    const L = String(levelOf(m.name)); D.perLevel[L] ??= {};
    let mb = 0;
    for (const p of m.primitives) {
      const sig = Object.keys(p.attributes).sort().join(',') + (p.indices !== undefined ? '+idx' : ''); D.attrs[sig] = (D.attrs[sig] || 0) + 1;
      for (const [s, ai] of [...Object.entries(p.attributes), ...(p.indices !== undefined ? [['idx', p.indices]] : [])]) {
        if (seen.has(ai)) continue; seen.add(ai);
        const b = accBytes(J.accessors[ai]); mb += b; const k = s === 'idx' ? 'idx' : cat(s);
        D.perLevel[L][k] = (D.perLevel[L][k] || 0) + b;
        const h = accHash(g, ai); if (hashes.has(h)) { D.dupAcc.n++; D.dupAcc.bytes += b; } else hashes.set(h, ai);
      }
    }
    if (/m_\d$/.test(m.name) && J.meshes.some((o) => o.name === m.name.replace(/m_(\d)$/, '_$1'))) D.mirrorBytes += mb;
    // flat normals: every vertex normal equals the normal of each triangle that uses it (then NORMAL could be rebuilt)
    for (const p of m.primitives) {
      if (p.attributes.NORMAL === undefined || p.indices === undefined) continue;
      const P = readAcc(g, p.attributes.POSITION), N = readAcc(g, p.attributes.NORMAL), I = readAcc(g, p.indices);
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        let flat = true; for (const v of [a, b, c]) if (N[v] * nx + N[v + 1] * ny + N[v + 2] * nz < 0.999) flat = false;
        D.flatTris = (D.flatTris || 0) + (flat ? 1 : 0); D.allTris = (D.allTris || 0) + 1;
      }
    }
    // design and triangles
    const dn = m.name.replace(/_\d$/, '');
    D.designs[dn] ??= {};
    let t = 0; for (const p of m.primitives) t += (p.indices !== undefined ? J.accessors[p.indices].count : J.accessors[p.attributes.POSITION].count) / 3;
    D.designs[dn][L] = (D.designs[dn][L] || 0) + t;
  }
  // duplicate meshes (identical primitive data under two names)
  const mh = new Map();
  for (const m of J.meshes) {
    const h = m.primitives.map((p) => [p.attributes.POSITION, p.indices].map((ai) => ai === undefined ? '' : accHash(g, ai)).join('/')).join('|');
    if (mh.has(h)) D.dupMeshes.push(`${m.name}=${mh.get(h)}`); else mh.set(h, m.name);
  }
  // duplicate materials (same content but name)
  const ms = new Set(); for (const mt of J.materials || []) { const { name, ...rest } = mt; void name; const s = JSON.stringify(rest); if (ms.has(s)) D.dupMaterials++; else ms.add(s); }
  // unused
  const usedAcc = new Set(seen), usedMat = new Set(), usedMesh = new Set();
  for (const m of J.meshes) for (const p of m.primitives) if (p.material !== undefined) usedMat.add(p.material);
  for (const n of J.nodes || []) if (n.mesh !== undefined) usedMesh.add(n.mesh);
  for (const im of J.images || []) void im;
  D.unused = { accessors: J.accessors.length - usedAcc.size, materials: (J.materials || []).length - usedMat.size, meshes: J.meshes.length - usedMesh.size };
  // tiny islands per level
  for (const m of J.meshes) {
    const L = levelOf(m.name); const st = startFor(base, m.name);
    const d = L <= 0 ? NEAREST_L0 : st[L - 1];
    const key = String(L); D.tiny[key] ??= { islands: 0, tinyIslands: 0, tinyTris: 0, under2px: 0, under2pxTris: 0, dist: new Set() };
    D.tiny[key].dist.add(d);
    for (const p of m.primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      const P = readAcc(g, p.attributes.POSITION); const nv = P.length / 3;
      const I = p.indices !== undefined ? readAcc(g, p.indices) : Float64Array.from({ length: nv }, (_, i) => i);
      const par = new Int32Array(nv).map((_, i) => i); const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
      const weld = new Map();
      for (let i = 0; i < nv; i++) { const k = `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`; const j = weld.get(k); if (j === undefined) weld.set(k, i); else par[find(i)] = find(j); }
      for (let t = 0; t < I.length; t += 3) { const a = find(I[t]), b = find(I[t + 1]), c = find(I[t + 2]); par[b] = a; par[find(c)] = a; }
      const box = new Map();
      for (let t = 0; t < I.length; t += 3) {
        const root = find(I[t]); let bb = box.get(root); if (!bb) { bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9, 0]; box.set(root, bb); }
        for (let k = 0; k < 3; k++) { const v = I[t + k] * 3; for (let c = 0; c < 3; c++) { bb[c] = Math.min(bb[c], P[v + c]); bb[c + 3] = Math.max(bb[c + 3], P[v + c]); } }
        bb[6]++;
      }
      for (const bb of box.values()) {
        const diag = Math.hypot(bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]); const px = diag / d * PX_PER_RAD;
        D.tiny[key].islands++;
        if (px < 1) { D.tiny[key].tinyIslands++; D.tiny[key].tinyTris += bb[6]; }
        if (px < 2) { D.tiny[key].under2px++; D.tiny[key].under2pxTris += bb[6]; }
      }
    }
  }
  for (const k in D.tiny) D.tiny[k].dist = [...D.tiny[k].dist].join('/');
  return { r, D };
}

// ---- main (only when run, not when imported for parseGlb) ----
const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (IS_MAIN) await main();
async function main() {
const kB = (b) => (b / 1024).toFixed(0);
const MB = (b) => (b / 1048576).toFixed(2);
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.glb')).sort();
const out = { files: [], other: [], details: [] };
const det = val('--detail');
if (det) {
  for (const n of det.split(',')) {
    const { r, D } = detail(n.endsWith('.glb') ? n : n + '.glb');
    out.details.push({ r, D });
    console.log(`\n== ${D.file}  ${MB(r.bytes)} MB (gz ${MB(r.gz)})  JSON ${kB(r.json)} kB  bytes by kind (kB): ${Object.entries(r.cats).map(([k, v]) => `${k} ${kB(v)}`).join(', ')}`);
    console.log('  attribute sets:', Object.entries(D.attrs).map(([k, v]) => `${k} x${v}`).join('; '));
    for (const [L, c] of Object.entries(D.perLevel)) console.log(`  level ${L}: ${Object.entries(c).map(([k, v]) => `${k} ${kB(v)}`).join(', ')}  = ${kB(Object.values(c).reduce((a, b) => a + b, 0))} kB`);
    console.log(`  duplicate accessors: ${D.dupAcc.n} (${kB(D.dupAcc.bytes)} kB); duplicate meshes: ${D.dupMeshes.length} ${D.dupMeshes.slice(0, 6).join(' ')}; duplicate materials: ${D.dupMaterials}; unused: ${JSON.stringify(D.unused)}; mirror-hand meshes: ${kB(D.mirrorBytes)} kB; flat-shaded triangles ${(100 * D.flatTris / D.allTris).toFixed(1)}%`);
    for (const [L, t] of Object.entries(D.tiny)) console.log(`  level ${L} (seen from ${t.dist} m): ${t.islands} pieces, ${t.tinyIslands} under 1 px (${t.tinyTris} tris), ${t.under2px} under 2 px (${t.under2pxTris} tris)`);
    const rows = Object.entries(D.designs).map(([dn, l]) => `${dn} ${[0, 1, 2].map((i) => l[i] ?? '-').join('/')}` + (l[0] && l[1] ? ` (1/0 ${(l[1] / l[0] * 100).toFixed(0)}%` + (l[2] ? `, 2/1 ${(l[2] / l[1] * 100).toFixed(0)}%)` : ')') : ''));
    console.log('  triangles per design 0/1/2:\n    ' + rows.join('\n    '));
  }
} else {
  const doVal = !flag('--no-validate');
  for (const f of files) {
    const { r } = measure(f);
    if (doVal) r.valid = await validate(f);
    const sd = val('--shipped');
    if (sd && fs.existsSync(path.resolve(ROOT, sd, f))) { const b = fs.readFileSync(path.resolve(ROOT, sd, f)); r.ship = b.length; r.shipGz = zlib.gzipSync(b, { level: 9 }).length; }
    out.files.push(r);
  }
  for (const f of fs.readdirSync(DIR).filter((f) => !f.endsWith('.glb')).sort()) {
    const b = fs.readFileSync(path.join(DIR, f)); out.other.push({ file: f, bytes: b.length, gz: zlib.gzipSync(b, { level: 9 }).length, ...(f.endsWith('.webp') ? imageInfo(b) : {}) });
  }
  const md = flag('--md');
  const head = ['file', 'MB', 'gz MB', 'shipped MB', 'shipped gz MB', 'meshes', 'tris', 'verts', 'tris per level 0/1/2', 'mats', 'images', 'valid E/W/I'];
  const row = (r) => [r.file, MB(r.bytes), MB(r.gz), r.ship ? MB(r.ship) : '-', r.shipGz ? MB(r.shipGz) : '-', r.meshes, r.tris, r.verts,
    Object.keys(r.levels).some((k) => k !== '-') ? ['0', '1', '2'].map((k) => r.levels[k]?.tris ?? '-').join('/') + (r.levels['-'] ? ` +${r.levels['-'].tris}` : '') : '-',
    r.materials, r.images.length ? r.images.map((i) => `${i.fmt} ${i.w}x${i.h}`).join(' ') : '-',
    r.valid ? `${r.valid.err}/${r.valid.warn}/${r.valid.info}${r.valid.top ? ' ' + r.valid.top : ''}` : '-'];
  const rows = out.files.sort((a, b) => b.bytes - a.bytes).map(row);
  if (md) { console.log('| ' + head.join(' | ') + ' |'); console.log('|' + head.map(() => '---').join('|') + '|'); for (const x of rows) console.log('| ' + x.join(' | ') + ' |'); }
  else { console.log(head.join('\t')); for (const x of rows) console.log(x.join('\t')); }
  const tg = out.files.reduce((a, r) => a + r.bytes, 0), tz = out.files.reduce((a, r) => a + r.gz, 0);
  const og = out.other.reduce((a, r) => a + r.bytes, 0), oz = out.other.reduce((a, r) => a + r.gz, 0);
  const sg = out.files.reduce((a, r) => a + (r.ship || 0), 0), sz = out.files.reduce((a, r) => a + (r.shipGz || 0), 0);
  if (sg) console.log(`\nshipped .glb (production build): ${MB(sg)} MB, gz ${MB(sz)} MB on the wire`);
  console.log(`\n${out.files.length} .glb: ${MB(tg)} MB (gz ${MB(tz)}); ${out.other.length} other files: ${MB(og)} MB (gz ${MB(oz)}); all ${MB(tg + og)} MB (gz ${MB(tz + oz)})`);
  if (md) { console.log('\n| other file | kB | gz kB | image |\n|---|---|---|---|'); for (const o of out.other.sort((a, b) => b.bytes - a.bytes)) console.log(`| ${o.file} | ${kB(o.bytes)} | ${kB(o.gz)} | ${o.fmt ? `${o.fmt} ${o.w}x${o.h}` : '-'} |`); }
}
const jp = val('--json');
if (jp) fs.writeFileSync(path.resolve(ROOT, jp), JSON.stringify(out, null, 1));
}
