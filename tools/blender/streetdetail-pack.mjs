// Photorealism unit 8: scratch/town11/detail_raw.png (tools/blender/streetdetail.py) -> public/textures/detail.webp.
//   node tools/blender/streetdetail-pack.mjs [--size 512] [--q 75]   (75: 215 KB, the shipped file) [--preview]
// The sheet is data (normal x/y, stone albedo, blotch), so it is stored without colour management, alpha kept exact.
// --preview writes scratch/town11/detail_preview.png: the albedo and blotch channels tiled 2x2 (seams would show).
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = {};
for (let i = 0; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; }
const size = +(opt.size ?? 512), q = +(opt.q ?? 75);
const src = path.join(ROOT, 'scratch', 'town11', 'detail_raw.png');
const out = path.join(ROOT, 'public', 'textures', 'detail.webp');
const buf = await sharp(src).resize(size, size, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer();
await sharp(buf, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: q, alphaQuality: 100, smartSubsample: false, effort: 6, exact: true }).toFile(out);
const st = (await import('node:fs')).statSync(out);
console.log('detail.webp', size, 'px', Math.round(st.size / 1024), 'KB');
if (opt.preview) {
  const px = new Uint8Array(size * size * 3), px2 = new Uint8Array(size * size * 3);
  for (let i = 0; i < size * size; i++) { px[i * 3] = px[i * 3 + 1] = px[i * 3 + 2] = buf[i * 4 + 2]; px2[i * 3] = px2[i * 3 + 1] = px2[i * 3 + 2] = buf[i * 4 + 3]; }
  const tile = async (p) => sharp(p, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
  const t1 = await tile(px), t2 = await tile(px2), nrm = await sharp(buf, { raw: { width: size, height: size, channels: 4 } }).removeAlpha().png().toBuffer();
  const comp = [];
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) comp.push({ input: t1, left: x * size, top: y * size }, { input: t2, left: 2 * size + x * size, top: y * size });
  comp.push({ input: nrm, left: 4 * size, top: 0 });
  await sharp({ create: { width: 5 * size, height: 2 * size, channels: 3, background: '#000' } }).composite(comp).png().toFile(path.join(ROOT, 'scratch', 'town11', 'detail_preview.png'));
}
