// Check the .glb files the game downloads: valid glTF 2.0, inside the size and triangle budgets. Changes nothing.
//
//   node tools/models/check.mjs                      every public/models/*.glb
//   node tools/models/check.mjs riverfront houses    only these (names with or without .glb, or a path to any .glb, e.g. scratch/x.glb)
//   node tools/models/check.mjs --budgets file.json  use another budget file (default tools/models/budgets.json)
//   node tools/models/check.mjs --seed               rewrite budgets.json from the files as they are now, plus 3% headroom
//                                                    (do this only on purpose, e.g. after a shrink unit; never to hide a regression)
//
// One line per file: name, KB, triangles, OK or FAIL with the reason. Exit code 1 if any file fails (invalid glTF,
// over its byte or triangle budget, or no budget entry), 0 otherwise. Run it after every Blender export.
//
// Validity: the Khronos glTF validator (node_modules/gltf-validator, dev-only, present through @gltf-transform/cli;
// nothing is shipped to players). Its ERRORS fail a file; warnings and infos do not. If that package is missing the
// script says so and falls back to its own check of the GLB container, JSON, buffer views, accessor bounds and index
// ranges (less thorough). The own container/bounds check always runs first, so a truncated file fails fast.
// Triangles: mode 4 primitives (indices/3, or vertices/3 without indices), plus strips and fans, every mesh counted once.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const DIR = path.join(ROOT, 'public/models');
const args = process.argv.slice(2);
let budgets = {};
let budgetFile = path.join(ROOT, 'tools/models/budgets.json');
const names = [];
let seed = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--budgets') budgetFile = path.resolve(args[++i]);
  else if (args[i] === '--seed') seed = true;
  else names.push(args[i]);
}

const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

// Own check: container, JSON, buffer views, accessor bounds, index ranges. Returns { json, tris, errors }.
function ownCheck(buf) {
  const errors = [];
  if (buf.length < 20) return { errors: ['file shorter than a GLB header'], tris: 0 };
  if (buf.readUInt32LE(0) !== 0x46546c67) return { errors: ['not a GLB (bad magic)'], tris: 0 };
  if (buf.readUInt32LE(4) !== 2) errors.push('GLB version is not 2');
  const total = buf.readUInt32LE(8);
  if (total !== buf.length) return { errors: [`truncated or padded: header says ${total} bytes, file is ${buf.length}`], tris: 0 };
  let off = 12, json = null, bin = null;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    if (off + 8 + len > buf.length) { errors.push('chunk runs past end of file'); break; }
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a && !json) { try { json = JSON.parse(body.toString('utf8')); } catch (e) { errors.push('JSON chunk does not parse'); } }
    else if (type === 0x004e4942 && !bin) bin = body;
    off += 8 + len;
  }
  if (!json) { errors.push('no JSON chunk'); return { errors, tris: 0 }; }
  if (json.asset?.version !== '2.0') errors.push('asset.version is not 2.0');
  const bvs = json.bufferViews || [], accs = json.accessors || [];
  const binLen = bin ? bin.length : 0;
  bvs.forEach((v, i) => {
    if (v.buffer !== 0) return; // external buffers are not used by the game
    if ((v.byteOffset || 0) + v.byteLength > binLen) errors.push(`bufferView ${i} runs past the BIN chunk`);
  });
  accs.forEach((a, i) => {
    if (a.bufferView === undefined) return;
    const v = bvs[a.bufferView];
    if (!v) { errors.push(`accessor ${i}: bufferView missing`); return; }
    const el = COMP[a.componentType] * NCOMP[a.type];
    if (!el) { errors.push(`accessor ${i}: bad type`); return; }
    const stride = v.byteStride || el;
    const need = (a.byteOffset || 0) + stride * (a.count - 1) + el;
    if (a.count > 0 && need > v.byteLength) errors.push(`accessor ${i} reads past its bufferView`);
  });
  let tris = 0;
  (json.meshes || []).forEach((m, mi) => (m.primitives || []).forEach((p, pi) => {
    const mode = p.mode ?? 4;
    const pos = accs[p.attributes?.POSITION];
    if (!pos) { errors.push(`mesh ${mi} primitive ${pi}: no POSITION`); return; }
    const idx = p.indices !== undefined ? accs[p.indices] : null;
    const n = idx ? idx.count : pos.count;
    if (mode === 4) tris += Math.floor(n / 3); else if (mode === 5 || mode === 6) tris += Math.max(0, n - 2);
    if (idx && bin && idx.bufferView !== undefined && errors.length < 50) {
      const v = bvs[idx.bufferView]; if (!v) return;
      const base = (v.byteOffset || 0) + (idx.byteOffset || 0), sz = COMP[idx.componentType];
      let max = -1;
      for (let k = 0; k < idx.count; k++) {
        const o = base + k * (v.byteStride || sz);
        if (o + sz > bin.length) { errors.push(`mesh ${mi} primitive ${pi}: indices read past the BIN chunk`); return; }
        const x = sz === 4 ? bin.readUInt32LE(o) : sz === 2 ? bin.readUInt16LE(o) : bin.readUInt8(o);
        if (x > max) max = x;
      }
      if (max >= pos.count) errors.push(`mesh ${mi} primitive ${pi}: index ${max} is outside ${pos.count} vertices`);
    }
  }));
  return { json, tris, errors };
}

let V = null, validatorNote = '';
try { V = (await import('gltf-validator')).default; } catch { validatorNote = 'gltf-validator not installed: using the own check only'; }

async function validate(file, buf) {
  const own = ownCheck(buf);
  const errors = [...own.errors];
  if (V && !own.errors.length) {
    const rep = await V.validateBytes(new Uint8Array(buf), {
      uri: file, maxIssues: 0, // 0 = no cap: with a cap, harmless infos can fill it and hide the errors (flora2, Dec 7)
      externalResourceFunction: (u) => Promise.resolve(new Uint8Array(fs.readFileSync(path.join(path.dirname(file), decodeURIComponent(u))))),
    });
    const errs = rep.issues.messages.filter((m) => m.severity === 0);
    const allowed = new Set((budgets[path.basename(file)] || {}).allowErrors || []);
    const counts = {};
    for (const m of errs) if (!allowed.has(m.code)) counts[m.code] = (counts[m.code] || 0) + 1;
    for (const [code, n] of Object.entries(counts)) errors.push(`${code} x${n}`);
    if (rep.issues.numErrors > errs.length) errors.push(`validator reported ${rep.issues.numErrors} errors but listed ${errs.length}`);
  }
  return { errors, tris: own.tris };
}

// read before validating: a file's allowErrors (known, accepted validator codes) is applied in validate()
if (!seed && fs.existsSync(budgetFile)) { try { budgets = JSON.parse(fs.readFileSync(budgetFile, 'utf8')).files || {}; } catch {} }

let files;
if (names.length) {
  files = names.map((n) => {
    if (fs.existsSync(n)) return path.resolve(n);
    return path.join(DIR, n.endsWith('.glb') ? n : n + '.glb');
  });
} else files = fs.readdirSync(DIR).filter((f) => f.endsWith('.glb')).sort().map((f) => path.join(DIR, f));

const results = [];
for (const f of files) {
  const name = path.basename(f);
  if (!fs.existsSync(f)) { results.push({ name, kb: 0, bytes: 0, tris: 0, fails: ['file not found'] }); continue; }
  const buf = fs.readFileSync(f);
  const { errors, tris } = await validate(f, buf);
  const fails = errors.slice(0, 3).map((e) => 'invalid glTF: ' + e);
  if (errors.length > 3) fails.push(`and ${errors.length - 3} more glTF errors`);
  results.push({ name, bytes: buf.length, kb: buf.length / 1024, tris, fails });
}

if (seed) {
  const b = {};
  for (const r of results) if (!r.fails.length) b[r.name] = { maxBytes: Math.ceil(r.bytes * 1.03), maxTriangles: Math.ceil(r.tris * 1.03) };
  fs.writeFileSync(budgetFile, JSON.stringify({ _about: 'Per-file ceilings for tools/models/check.mjs. Seeded from measured values + 3%; tighten after each shrink unit.', files: b }, null, 1) + '\n');
  console.log(`seeded ${Object.keys(b).length} budgets into ${path.relative(ROOT, budgetFile)}`);
}

try { budgets = JSON.parse(fs.readFileSync(budgetFile, 'utf8')).files || {}; } catch (e) { console.log(`FAIL: cannot read budgets (${budgetFile}): ${e.message}`); process.exit(1); }

let bad = 0;
const w = Math.max(...results.map((r) => r.name.length), 8);
for (const r of results) {
  const fails = [...r.fails];
  if (!r.fails.length) {
    const b = budgets[r.name];
    if (!b) fails.push('no entry in budgets.json (add one, or run --seed on purpose)');
    else {
      if (r.bytes > b.maxBytes) fails.push(`${r.bytes} bytes is over the budget of ${b.maxBytes}`);
      if (r.tris > b.maxTriangles) fails.push(`${r.tris} triangles is over the budget of ${b.maxTriangles}`);
    }
  }
  if (fails.length) bad++;
  console.log(`${r.name.padEnd(w)}  ${r.kb.toFixed(1).padStart(9)} KB  ${String(r.tris).padStart(8)} tris  ${fails.length ? 'FAIL ' + fails.join('; ') : 'OK'}`);
}
if (validatorNote) console.log(validatorNote);
console.log(`${results.length - bad} OK, ${bad} FAIL${V ? ' (Khronos validator + own check)' : ' (own check only)'}`);
process.exit(bad ? 1 : 0);
