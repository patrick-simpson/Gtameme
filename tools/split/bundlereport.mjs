// Bundle report: builds the game (same config as `npm run build`, into dist-report/) and writes what each chunk holds,
// biggest modules first, to tools/split/bundle.json (and a short table to stdout).
// Usage: node tools/split/bundlereport.mjs [--top 40]
import { build } from 'vite';
import fs from 'node:fs';
const args = process.argv.slice(2);
const top = Number(args[args.indexOf('--top') + 1]) || 40;
const out = {};
process.argv.push('build'); // the config's asset pipeline keys on this
await build({
  logLevel: 'warn',
  build: { outDir: 'dist-report', emptyOutDir: true },
  plugins: [{
    name: 'bundle-report',
    generateBundle(_o, bundle) {
      for (const c of Object.values(bundle)) {
        if (c.type !== 'chunk') continue;
        const mods = Object.entries(c.modules).map(([id, m]) => [id.replace(/\\/g, '/').replace(/^.*?\/(src|node_modules)\//, '$1/'), m.renderedLength]).sort((a, b) => b[1] - a[1]);
        out[c.fileName] = { name: c.name, bytes: c.code.length, dynamicEntry: c.isDynamicEntry, imports: c.imports, dynamicImports: c.dynamicImports, modules: mods };
      }
    },
  }],
});
fs.mkdirSync('tools/split', { recursive: true });
fs.writeFileSync('tools/split/bundle.json', JSON.stringify(out, null, 1));
for (const [f, c] of Object.entries(out).sort((a, b) => b[1].bytes - a[1].bytes)) {
  console.log(`${(c.bytes / 1024).toFixed(0).padStart(6)} KB  ${f}`);
}
const big = Object.values(out).sort((a, b) => b.bytes - a.bytes)[0];
console.log(`--- top modules of ${big.name}`);
for (const [id, n] of big.modules.slice(0, top)) console.log(`${(n / 1024).toFixed(0).padStart(5)} KB  ${id}`);
