// Fails the build when what loads before play grows past the budget: index.html and the scripts and styles it loads, gzipped.
// Runs in a game's folder, after vite build.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { currentGame } from './games.mjs';

const BUDGET_KB = Number(process.env.BUDGET_KB ?? 260);
const { id, dir } = currentGame();
const dist = join(dir, 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
let total = gzipSync(html).length;
const rows = [['index.html', gzipSync(html).length]];
for (const ref of refs) {
  const size = gzipSync(readFileSync(join(dist, ref))).length;
  total += size;
  rows.push([ref, size]);
}
const assets = join(dist, 'assets');
let lazy = [];
try {
  lazy = readdirSync(assets).filter((f) => !refs.includes(`assets/${f}`) && /\.(js|css)$/.test(f))
    .map((f) => [f, statSync(join(assets, f)).size, gzipSync(readFileSync(join(assets, f))).length]);
} catch { /* no assets folder */ }
for (const [name, size] of rows) console.log(`before play  ${(size / 1024).toFixed(1).padStart(7)} KB gz  ${name}`);
for (const [name, , gz] of lazy) console.log(`lazy         ${(gz / 1024).toFixed(1).padStart(7)} KB gz  ${name}`);
console.log(`${id}: ${(total / 1024).toFixed(1)} KB gzip before play (budget ${BUDGET_KB} KB)`);
if (total / 1024 > BUDGET_KB) {
  console.error('Over budget.');
  process.exit(1);
}
