// Checks the two builds of a game: the single file exists, fetches nothing from the network (it may still link out), and both carry
// the same version. Runs in a game's folder.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { currentGame } from './games.mjs';

const { id, dir } = currentGame();
const dist = join(dir, 'dist');
const single = join(dist, `${id}.html`);
const fail = (msg) => { console.error(`check-dist: ${msg}`); process.exitCode = 1; };
if (!existsSync(join(dist, 'index.html'))) fail('no dist/index.html');
if (!existsSync(join(dist, '_headers'))) fail('no dist/_headers');
if (!existsSync(single)) fail(`no dist/${id}.html`);
else {
  const text = readFileSync(single, 'utf8');
  const site = readFileSync(join(dist, 'index.html'), 'utf8');
  const version = (s) => s.match(/v\.([0-9a-f]{4}|dev)</)?.[1];
  if (!version(text) || version(text) !== version(site)) fail(`versions differ: single ${version(text)}, site ${version(site)}`);
  // Anything the page would load by itself: scripts, styles, modules, fetches of other files
  const loads = [
    ...text.matchAll(/<script[^>]+src="([^"]+)"/g), ...text.matchAll(/<link[^>]+rel="(?:stylesheet|modulepreload|preload)"[^>]+href="([^"]+)"/g),
    ...text.matchAll(/import\(\s*["'](\.\/[^"']+|https?:[^"']+)["']\s*\)/g)
  ].map((m) => m[1]);
  if (loads.length) fail(`the single file loads: ${loads.join(', ')}`);
  if (!text.includes('maize.live') || !text.includes('Fork me on GitHub')) fail('the links are missing');
  const mb = (Buffer.byteLength(text) / 1024 / 1024).toFixed(2);
  if (!process.exitCode) console.log(`check-dist: ok (${id}.html ${mb} MB, version ${version(text)})`);
}
