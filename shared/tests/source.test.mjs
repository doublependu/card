// The source, built the way a bundler reads it (from poker): every module under shared/src and each game's src goes through esbuild,
// and any warning fails. It catches what no unit test reaches, such as a class with two methods of the same name (the later one silently
// replaces the earlier), duplicate object keys, assigning to a constant, or importing a name a module doesn't export. And every room
// channel is one the p3p2 server takes: it closes the connection of a page that sends on any other, and the page reconnects only to be
// cut off again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = join(dir, d.name);
  return d.isDirectory() ? files(p) : /\.js$/.test(d.name) ? [p] : [];
});
const games = readdirSync(join(root, 'games')).filter((g) => existsSync(join(root, 'games', g, 'src')));
const sources = [join(root, 'shared', 'src'), ...games.map((g) => join(root, 'games', g, 'src'))];

test('every module builds with no warnings', async () => {
  const entryPoints = sources.flatMap(files);
  assert.ok(entryPoints.length > 80, 'found the modules');
  const result = await build({
    entryPoints,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    outdir: join(root, 'out'),
    write: false,
    logLevel: 'silent',
    external: ['three', '@p3p2/client'],
    define: { __SINGLE__: 'false', __GAME__: '{"id":"card","title":"Cards"}', 'import.meta.env': '{}' },
    loader: { '.woff2': 'empty', '.css': 'empty', '.png': 'empty', '.svg': 'empty' },
    // Vite's ?inline and ?url suffixes: the file itself is what matters here
    plugins: [{ name: 'vite-suffix', setup(b) { b.onResolve({ filter: /\?(inline|url|raw)$/ }, () => ({ path: 'inline', namespace: 'empty' })); b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' })); } }]
  });
  const text = result.warnings.map((w) => `${w.location ? `${w.location.file}:${w.location.line}: ` : ''}${w.text}`);
  assert.deepEqual([...new Set(text)], []);
});

test('every room channel is a name the p3p2 server takes', () => {
  // p3p2's protocol: frames.ts
  const valid = /^[A-Za-z0-9_.:$-]{1,32}$/;
  const used = new Set();
  for (const f of sources.flatMap(files)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\broom\.(?:on|off|send|sendEach|offer|retained)\(\s*(['"`])([^'"`]*)\1/g)) used.add(m[2]);
  }
  for (const c of ['upd', 'catch', 'key', 'table']) assert.ok(used.has(c), `found the ${c} channel`);
  assert.deepEqual([...used].filter((c) => !valid.test(c)), []);
});
