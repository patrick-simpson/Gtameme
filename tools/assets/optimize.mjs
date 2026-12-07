// The asset pipeline (see tools/assets/README.md). Sources stay in public/models; this makes the smaller copies the
// production build ships:
//   every .glb      -> meshopt compressed, normals / colours / texture coordinates quantized, duplicate buffers merged,
//                      positions quantized to 16 bit per primitive (quantizePositions below). No node is touched: the
//                      game reads geometry ignoring node transforms, so instead of the usual node scale/offset each
//                      primitive carries its own in extras.pcq, and src/core/assets.ts turns the positions back into
//                      float32 right after GLTFLoader parses (every loader then sees the same geometry as before).
//                      embedded textures (none today) -> KTX2 (KHR_texture_basisu)
//   every picture   -> a .ktx2 beside it (mipmaps; UASTC for normals, masks, logos and signs, ETC1S for colour and
//                      occlusion), unless it is on the `raw` list of tools/assets/config.json (read pixel by pixel)
//   ktx.json        -> what got a .ktx2, for the loader (src/core/ktx.ts)
// Results are cached by content hash in node_modules/.cache/pc-assets, so a build only pays for what changed.
//
//   node tools/assets/optimize.mjs                         everything -> node_modules/.cache/pc-assets/models
//   node tools/assets/optimize.mjs --out some/dir --only civic --force
// vite.config.ts calls optimizeAssets() for `vite build` and copies the result over dist/models (closeBundle).
// ASSETS_OPT=0 skips all of it (the build then ships the originals).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO, PropertyType, Logger, Primitive, Root } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, reorder, quantize, getTextureColorSpace, listTextureSlots } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
/** Bump to throw the cache away when the settings below change. */
const VERSION = 'v5';
const CONFIG = JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8'));
const RAW = CONFIG.raw.map((s) => new RegExp(s, 'i'));
const FLIP = new RegExp(CONFIG.flip, 'i');
const ETC1S_NAMES = new RegExp(CONFIG.etc1s, 'i'), UASTC_NAMES = new RegExp(CONFIG.uastc, 'i'), SRGB_NAMES = new RegExp(CONFIG.srgb, 'i');
/** `alpha` in config.json: picture name -> the mask whose red channel becomes its alpha in the .ktx2 (what the game did in JS). */
const ALPHA = CONFIG.alpha ?? {};
/** UASTC rate-distortion lambda (smaller zstd files for a little error; 0 = off). */
const UASTC_RDO = Number(CONFIG.uastcRdo ?? 0);
/** `lowEtc1s` in config.json: UASTC pictures that also get a small ETC1S copy, <name>_lo.ktx2, for the low preset (phones on a data plan). */
const LOW_ETC1S = CONFIG.lowEtc1s ? new RegExp(CONFIG.lowEtc1s, 'i') : null;

/** toktx: KTX_BIN, the PATH, or where the installers put it. */
export function findToktx() {
  const exe = process.platform === 'win32' ? 'toktx.exe' : 'toktx';
  const dirs = [process.env.KTX_BIN, ...String(process.env.PATH || '').split(path.delimiter),
    'C:/Users/User/KTX-Software/bin', 'C:/Program Files/KTX-Software/bin', '/usr/local/bin', '/usr/bin'].filter(Boolean);
  for (const d of dirs) { const f = path.join(d, exe); if (fs.existsSync(f)) return f; }
  return null;
}

const sha = (...parts) => { const h = crypto.createHash('sha1'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 20); };

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exit ${c}: ${err.slice(0, 400)}`))));
  });
}

/** Pool of `n` at a time. */
function pool(n) {
  let active = 0; const waiting = [];
  const next = () => { while (active < n && waiting.length) { active++; waiting.shift()(); } };
  return (fn) => new Promise((resolve, reject) => {
    waiting.push(() => fn().then(resolve, reject).finally(() => { active--; next(); }));
    next();
  });
}

/** ETC1S [qlevel, clevel] for a standalone picture: `etc1sLevels` in config.json maps a name regex to them (default 255, 4). */
function etc1sLevels(name) {
  for (const [re, q, c] of CONFIG.etc1sLevels ?? []) if (new RegExp(re, 'i').test(name)) return [q, c];
  return [255, 4];
}

/** Which basis mode and colour space a picture gets, from its name (standalone files) or the slot it fills (glTF). */
export function textureMode(name, slot) {
  const n = name.replace(/\.[^.]+$/, '');
  const normal = slot === 'normalTexture' || /(_n|_bn|_nrm|normal)$/i.test(n);
  const uastc = !ETC1S_NAMES.test(n) && (normal || UASTC_NAMES.test(n));
  const srgb = slot ? (slot === 'baseColorTexture' || slot === 'emissiveTexture') : SRGB_NAMES.test(n);
  return { mode: uastc ? 'uastc' : 'etc1s', srgb: normal ? false : srgb };
}

/** A picture's bytes as KTX2 with mipmaps. `png` is what toktx reads. */
async function toKtx2(toktx, pngBytes, mode, srgb, tmp, ql = [255, 4]) {
  const id = sha(pngBytes, mode, String(srgb), ql.join());
  const inp = path.join(tmp, id + '.png'), outp = path.join(tmp, id + '.ktx2');
  fs.writeFileSync(inp, pngBytes);
  const common = ['--t2', '--genmipmap', '--assign_oetf', srgb ? 'srgb' : 'linear', '--assign_primaries', 'none', '--threads', '2'];
  const enc = mode === 'uastc' ? ['--encode', 'uastc', '--uastc_quality', '2', ...(UASTC_RDO > 0 ? ['--uastc_rdo_l', String(UASTC_RDO)] : []), '--zcmp', '18'] : ['--encode', 'etc1s', '--clevel', String(ql[1]), '--qlevel', String(ql[0])];
  try { await run(toktx, [...common, ...enc, outp, inp]); return fs.readFileSync(outp); } finally { fs.rmSync(inp, { force: true }); fs.rmSync(outp, { force: true }); }
}

/** Any picture (webp, png, jpg) as 8-bit PNG for toktx; alpha dropped when it is fully opaque. */
async function toPng(bytes, flip = false, alphaFrom = null) {
  let img = sharp(bytes, { failOn: 'none' });
  if (alphaFrom) {
    const m = await sharp(alphaFrom, { failOn: 'none' }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    // Two passes: sharp runs removeAlpha after joinChannel within one pipeline, which would drop the new alpha again.
    const rgb = await sharp(bytes, { failOn: 'none' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    img = sharp(rgb.data, { raw: { width: rgb.info.width, height: rgb.info.height, channels: rgb.info.channels } })
      .joinChannel(m.data, { raw: { width: m.info.width, height: m.info.height, channels: 1 } });
    return (flip ? img.flip() : img).png().toBuffer();
  }
  const meta = await img.metadata();
  if (meta.hasAlpha) {
    const st = await sharp(bytes, { failOn: 'none' }).stats();
    if (st.channels[st.channels.length - 1].min === 255) img = img.removeAlpha();
  }
  return (flip ? img.flip() : img).png().toBuffer();
}

let ioPromise;
function getIO() {
  ioPromise ??= (async () => {
    await MeshoptDecoder.ready; await MeshoptEncoder.ready;
    return new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  })();
  return ioPromise;
}

/** Are all of this document's texture coordinates inside [0,1]? (Mixed types would break a merge of its geometries.) */
function uvsInRange(doc) {
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    for (const sem of p.listSemantics()) {
      if (!sem.startsWith('TEXCOORD_')) continue;
      const a = p.getAttribute(sem), mn = a.getMin([]), mx = a.getMax([]);
      if (mn.some((v) => v < 0) || mx.some((v) => v > 1)) return false;
    }
  }
  return true;
}

/** Bits for quantized positions (the Dec 7 audit measured 14 as no smaller on the wire than 16). */
const POSITION_BITS = 16;
/**
 * Files whose positions stay float32. Empty: every file is safe because assets.ts restores float positions before any
 * loader sees them. Put a name regex here (with the reason) to opt a file out.
 */
const KEEP_FLOAT_POSITIONS = null;
/**
 * A primitive whose 16-bit step would be coarser than this (metres) keeps float positions: parts laid 1-4 mm off a wall
 * (signs, trims, decals) could round onto the wall and flicker. Dec 7 build: only speedscan's big piece (a 6 mm step over
 * about 400 m) is over it; riverfront's worst is 2.2 mm.
 */
const MAX_POSITION_STEP = 0.004;

/**
 * POSITION accessors -> normalized unsigned 16 bit (KHR_mesh_quantization), one box per accessor, each axis on its own
 * scale. The primitive's extras get pcq = [minX, minY, minZ, sizeX, sizeY, sizeZ]; the game rebuilds
 * min + q / 65535 * size in float32 (src/core/assets.ts, dequantizeScene). Accessors used anywhere but as a POSITION of
 * a primitive without morph targets are left float. Returns the largest step in metres (the worst-case rounding is half).
 */
function quantizePositions(doc, bits) {
  const top = (1 << bits) - 1;
  let maxStep = 0, count = 0;
  const done = new Map();
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const a = prim.getAttribute('POSITION');
    if (!a) continue;
    if (!done.has(a)) {
      const ok = a.getType() === 'VEC3' && a.getComponentType() === 5126 && !a.getNormalized() && !a.getSparse?.() &&
        a.listParents().every((p) => p instanceof Root || (p instanceof Primitive && p.getAttribute('POSITION') === a && p.listTargets().length === 0 && p.listSemantics().filter((s) => p.getAttribute(s) === a).length === 1));
      let q = null;
      if (ok) {
        const arr = a.getArray(), n = a.getCount(), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = arr[i * 3 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
        const size = [0, 1, 2].map((k) => mx[k] - mn[k]);
        if (n && mn.every(Number.isFinite) && mx.every(Number.isFinite) && Math.max(...size) / top <= MAX_POSITION_STEP) {
          const out = new Uint16Array(n * 3);
          for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = size[k] > 0 ? Math.round(((arr[i * 3 + k] - mn[k]) / size[k]) * top) : 0;
          a.setArray(out).setNormalized(true);
          q = [...mn, ...size];
          maxStep = Math.max(maxStep, ...size.map((v) => v / top));
          count++;
        }
      }
      done.set(a, q);
    }
    const q = done.get(a);
    if (q) prim.setExtras({ ...prim.getExtras(), pcq: q });
  }
  if (count) doc.createExtension(KHRMeshQuantization).setRequired(true);
  return { count, maxStep };
}

async function optimizeGlb(bytes, name, toktx, tmp, pend) {
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const info = { textures: 0 };
  // Only accessors and textures are merged or dropped: the game finds materials, meshes and empties by name.
  await doc.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE], keepAttributes: true, keepLeaves: true }),
    reorder({ encoder: MeshoptEncoder }),
  );
  const pattern = uvsInRange(doc) ? /^(NORMAL|COLOR_\d|TEXCOORD_\d)$/ : /^(NORMAL|COLOR_\d)$/;
  // Positions are left alone (no 'POSITION' in the pattern): quantizing them moves the scale onto the nodes.
  await doc.transform(quantize({ pattern, quantizeNormal: 10, quantizeColor: 12, quantizeTexcoord: 16 }));
  if (!(KEEP_FLOAT_POSITIONS && KEEP_FLOAT_POSITIONS.test(name))) Object.assign(info, quantizePositions(doc, POSITION_BITS));
  // Embedded pictures: KTX2 by slot.
  const textures = doc.getRoot().listTextures();
  if (textures.length && toktx) {
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    for (const tex of textures) {
      const img = tex.getImage();
      if (!img || tex.getMimeType() === 'image/ktx2') continue;
      const slotName = listTextureSlots(tex)[0] ?? '';
      const m = textureMode(tex.getName() || name, slotName);
      const srgb = slotName ? m.srgb : getTextureColorSpace(tex) === 'srgb';
      pend.push(toPng(Buffer.from(img)).then((png) => toKtx2(toktx, png, m.mode, srgb, tmp)).then((k) => { tex.setImage(new Uint8Array(k)).setMimeType('image/ktx2'); info.textures++; }));
    }
    await Promise.all(pend.splice(0));
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { out: Buffer.from(await io.writeBinary(doc)), info };
}

/**
 * @param {{ src?: string, out?: string, cache?: string, only?: string, force?: boolean, log?: (s: string) => void }} o
 * @returns the manifest written to <out>/ktx.json plus totals.
 */
export async function optimizeAssets(o = {}) {
  const src = o.src ?? path.join(ROOT, 'public', 'models');
  const out = o.out ?? path.join(ROOT, 'node_modules', '.cache', 'pc-assets', 'models');
  const cache = o.cache ?? path.join(ROOT, 'node_modules', '.cache', 'pc-assets', 'store');
  const log = o.log ?? ((s) => console.log(s));
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(cache, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ktx-'));
  const toktx = findToktx();
  if (!toktx) log('assets: toktx not found (set KTX_BIN or install KTX-Software): pictures stay as they are, models are still compressed');
  const files = fs.readdirSync(src).filter((f) => fs.statSync(path.join(src, f)).isFile()).filter((f) => !o.only || f.includes(o.only));
  // Anything an earlier run left in the output that no longer has a source.
  for (const f of fs.readdirSync(out)) if (/\.(glb|ktx2)$/.test(f) && !files.some((s) => s === f || s.replace(/\.[^.]+$/, '.ktx2') === f || s.replace(/\.[^.]+$/, '_lo.ktx2') === f) && !o.only) fs.rmSync(path.join(out, f), { force: true });
  const limit = pool(Math.max(2, Math.floor(os.cpus().length / 2)));
  const manifest = { version: 1, files: {} };
  const tot = { glbIn: 0, glbOut: 0, texIn: 0, texOut: 0, cached: 0, made: 0 };
  const t0 = Date.now();
  await Promise.all(files.map((f) => limit(async () => {
    const full = path.join(src, f), ext = path.extname(f).toLowerCase();
    const bytes = fs.readFileSync(full);
    if (ext === '.glb') {
      const key = sha(bytes, VERSION, toktx ? 'k' : 'n', JSON.stringify(CONFIG)), cf = path.join(cache, `${f}.${key}`);
      let buf;
      if (!o.force && fs.existsSync(cf)) { buf = fs.readFileSync(cf); tot.cached++; }
      else {
        const r = await optimizeGlb(bytes, f, toktx, tmp, []);
        buf = r.out; fs.writeFileSync(cf, buf); tot.made++;
        for (const old of fs.readdirSync(cache)) if (old.startsWith(f + '.') && old !== path.basename(cf)) fs.rmSync(path.join(cache, old), { force: true });
      }
      fs.writeFileSync(path.join(out, f), buf);
      tot.glbIn += bytes.length; tot.glbOut += buf.length;
    } else if (toktx && /\.(webp|png|jpe?g)$/.test(ext) && !RAW.some((r) => r.test(f))) {
      const { mode, srgb } = textureMode(f);
      const am = ALPHA[f.replace(/\.[^.]+$/, '')], alphaFile = am && fs.readdirSync(src).find((x) => x.replace(/\.[^.]+$/, '') === am);
      const alphaBytes = alphaFile ? fs.readFileSync(path.join(src, alphaFile)) : null;
      const key = sha(bytes, VERSION, mode, String(srgb), etc1sLevels(f).join(), String(UASTC_RDO), alphaBytes ?? ''), cf = path.join(cache, `${f}.${key}.ktx2`);
      let buf;
      if (!o.force && fs.existsSync(cf)) { buf = fs.readFileSync(cf); tot.cached++; }
      else {
        buf = await toKtx2(toktx, await toPng(bytes, FLIP.test(f), alphaBytes), mode, srgb, tmp, etc1sLevels(f)); fs.writeFileSync(cf, buf); tot.made++;
        for (const old of fs.readdirSync(cache)) if (old.startsWith(f + '.') && !old.startsWith(f + '.lo.') && old !== path.basename(cf)) fs.rmSync(path.join(cache, old), { force: true });
      }
      const kf = f.replace(/\.[^.]+$/, '.ktx2');
      fs.writeFileSync(path.join(out, kf), buf);
      manifest.files[f] = { ktx2: kf, mode, srgb, flipped: FLIP.test(f), bytes: buf.length, ...(alphaFile ? { alphaFrom: alphaFile } : {}) };
      if (mode === 'uastc' && LOW_ETC1S && LOW_ETC1S.test(f.replace(/\.[^.]+$/, ''))) {
        const lk = sha(bytes, VERSION, 'lo', String(srgb), alphaBytes ?? ''), lf = path.join(cache, `${f}.lo.${lk}.ktx2`);
        let lb;
        if (!o.force && fs.existsSync(lf)) lb = fs.readFileSync(lf);
        else {
          lb = await toKtx2(toktx, await toPng(bytes, FLIP.test(f), alphaBytes), 'etc1s', srgb, tmp, [255, 5]); fs.writeFileSync(lf, lb);
          for (const old of fs.readdirSync(cache)) if (old.startsWith(f + '.lo.') && old !== path.basename(lf)) fs.rmSync(path.join(cache, old), { force: true });
        }
        const lo = f.replace(/\.[^.]+$/, '_lo.ktx2');
        fs.writeFileSync(path.join(out, lo), lb);
        Object.assign(manifest.files[f], { lo, loBytes: lb.length });
      }
      tot.texIn += bytes.length; tot.texOut += buf.length;
    }
  })));
  fs.writeFileSync(path.join(out, 'ktx.json'), JSON.stringify(manifest));
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`assets: ${files.length} files in ${((Date.now() - t0) / 1000).toFixed(1)}s (${tot.made} made, ${tot.cached} cached); glb ${(tot.glbIn / 1e6).toFixed(1)} -> ${(tot.glbOut / 1e6).toFixed(1)} MB; pictures with a .ktx2 ${(tot.texIn / 1e6).toFixed(1)} -> ${(tot.texOut / 1e6).toFixed(1)} MB`);
  return { manifest, out, ...tot };
}

/** Copy an optimize result over a built models folder (dist/models): glbs replaced, .ktx2 and ktx.json added. */
export function overlay(out, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(dest, f));
}

/** Copy three's Basis transcoder to public/basis (the game's KTX2 loader reads it from there). */
export function copyTranscoder(root = ROOT) {
  const from = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis'), to = path.join(root, 'public', 'basis');
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    const a = path.join(from, f), b = path.join(to, f);
    if (!fs.existsSync(b) || fs.statSync(a).size !== fs.statSync(b).size) fs.copyFileSync(a, b);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = {};
  for (let i = 0; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] !== undefined && !a[i + 1].startsWith('--') ? a[++i] : true; }
  copyTranscoder();
  const r = await optimizeAssets({ out: typeof opt.out === 'string' ? path.resolve(opt.out) : undefined, only: typeof opt.only === 'string' ? opt.only : undefined, force: !!opt.force });
  if (opt.verify) {
    // Read every result back: it must decode, and keep every node and material name of its source.
    const io = await getIO();
    for (const f of fs.readdirSync(r.out).filter((x) => x.endsWith('.glb'))) {
      const a2 = await io.read(path.join(r.out, f)), b2 = await io.read(path.join(ROOT, 'public', 'models', f));
      const names = (d) => [d.getRoot().listNodes().map((n) => n.getName()).sort().join('|'), d.getRoot().listMaterials().map((n) => n.getName()).sort().join('|'), d.getRoot().listMeshes().length, d.getRoot().listSkins().length].join('#');
      if (names(a2) !== names(b2)) { console.log('MISMATCH', f); process.exitCode = 1; }
    }
    console.log('verify done');
  }
}
