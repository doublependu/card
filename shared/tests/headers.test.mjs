// dist/_headers and the loading screen's names: the CSP allows Cloudflare's analytics beacon (which Cloudflare adds to every page it
// serves on maize.live), the offline file is served `no-transform` at the path it's linked from and at the one it's served from after
// Workers assets drop the .html (so Cloudflare adds nothing to it), and a game with several names shows them all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headersFor, cspFor, nativeHtml, shellParts } from '../vite.js';

/** _headers as { path: { header: value } } */
function parse(text) {
  const out = {};
  let path = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) { path = line.trim(); out[path] = {}; continue; }
    const [, k, v] = line.trim().match(/^([^:]+):\s*(.*)$/);
    out[path][k] = v;
  }
  return out;
}

const directive = (csp, name) => csp.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name)?.slice(1) ?? [];

test('the CSP allows the analytics beacon, its reports and nothing else from elsewhere', () => {
  const csp = cspFor();
  assert.ok(directive(csp, 'script-src').includes('https://static.cloudflareinsights.com'), 'the beacon script');
  assert.ok(directive(csp, 'connect-src').includes("'self'"), 'reports to /cdn-cgi/rum on the same origin');
  assert.ok(directive(csp, 'connect-src').includes('https:'), 'reports from a manual setup, and a p3p2 server over https');
  assert.ok(directive(csp, 'connect-src').includes('wss:'), 'a p3p2 room’s socket');
  assert.deepEqual(directive(csp, 'default-src'), ["'self'"]);
  assert.deepEqual(directive(csp, 'frame-ancestors'), ["'none'"]);
  const h = parse(headersFor('crazy-eights'));
  assert.equal(h['/*']['Content-Security-Policy'], csp, 'every path gets it');
});

test('the offline file is cached a day and served no-transform, where it is linked and where it lands', () => {
  const h = parse(headersFor('crazy-eights'));
  for (const path of ['/crazy-eights', '/crazy-eights.html']) {
    const cc = h[path]?.['Cache-Control'] ?? '';
    assert.match(cc, /\bpublic\b/, `${path}: public`);
    assert.match(cc, /max-age=86400/, `${path}: a day`);
    assert.match(cc, /\bno-transform\b/, `${path}: no-transform`);
  }
  for (const path of ['/', '/index.html']) assert.equal(h[path]['Cache-Control'], 'public, max-age=0, must-revalidate', `${path} revalidates`);
  assert.match(h['/assets/*']['Cache-Control'], /immutable/);
});

test('the download link names the file it saves', () => {
  const { body } = shellParts({ id: 'shengji', title: 'Tractor', tagline: 't', accent: '#000', version: 'abcd' });
  assert.match(body, /<a href="\.\/shengji\.html" download="shengji\.html" data-download>/);
});

test('one Chinese name goes before the tagline; several get a line of their own', () => {
  assert.equal(nativeHtml({}), '');
  assert.equal(nativeHtml({ pinyin: 'Guandan', chinese: '掼蛋' }), '<b class="aka">Guandan <span lang="zh">掼蛋</span></b> · ');
  const aka = [{ name: 'Tuolaji', chinese: '拖拉机' }, { name: 'Shengji', chinese: '升级' }, { name: '80 Points', chinese: '八十分' }];
  const html = nativeHtml({ pinyin: 'Shengji', chinese: '升级', aka });
  assert.match(html, /^<span class="akas">/);
  assert.equal(html.replace(/<[^>]+>/g, ''), 'Tuolaji 拖拉机 · Shengji 升级 · 80 Points 八十分');
});
