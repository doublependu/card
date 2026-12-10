// npm run live [-- <id>…] [--no-browser]: checks the deployed games, read-only, after a deploy. For each game with a wrangler.jsonc, at
// its Custom Domain:
//   1. the page (/), fetched as a browser would: every script it loads from elsewhere (Cloudflare's analytics beacon, which Cloudflare
//      adds to the pages it serves) must be allowed by the page's own CSP;
//   2. the offline file, from the menu's link (/<id>.html, redirects followed): it must load no script from elsewhere, and come with a
//      day's cache and no-transform;
//   3. Chrome opens the page: no CSP violations and no console errors in the first seconds.
// Only GETs; nothing is changed. Exits 1 on any problem.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { allGames, deploys, GAMES_DIR } from './games.mjs';

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith('--'));
const browserToo = !args.includes('--no-browser');
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en'
};

/** The Custom Domain in a game's wrangler.jsonc */
function domainOf(id) {
  const text = readFileSync(join(GAMES_DIR, id, 'wrangler.jsonc'), 'utf8');
  return text.match(/"pattern"\s*:\s*"([^"]+)"/)?.[1] ?? null;
}

/** The sources a CSP directive allows (falling back to default-src) */
function allowed(csp, name) {
  const list = (csp ?? '').split(';').map((d) => d.trim().split(/\s+/));
  return (list.find((d) => d[0] === name) ?? list.find((d) => d[0] === 'default-src') ?? []).slice(1);
}

/** Whether a host source ('https://a.b', 'https:', '*.b.com', "'self'") allows a URL */
function allows(sources, url, origin) {
  const u = new URL(url, origin);
  return sources.some((s) => {
    if (s === "'self'") return u.origin === origin;
    if (/^[a-z]+:$/.test(s)) return u.protocol === s;
    const m = s.match(/^(?:([a-z]+):\/\/)?(\*\.)?([^/:]+)(?::(\d+))?(\/.*)?$/);
    if (!m || s.startsWith("'")) return false;
    const [, scheme, wild, host, , path] = m;
    if (scheme && u.protocol !== `${scheme}:`) return false;
    if (wild ? !u.hostname.endsWith(`.${host}`) : u.hostname !== host) return false;
    return !path || path.endsWith('/') ? u.pathname.startsWith(path ?? '/') : u.pathname === path;
  });
}

const scriptsIn = (html) => [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]);

async function checkGame(id, browser) {
  const domain = domainOf(id);
  const problems = [];
  const notes = [];
  if (!domain) return { id, problems: ['no Custom Domain in wrangler.jsonc'], notes };
  const origin = `https://${domain}`;
  // 1. The page and its CSP
  const page = await fetch(`${origin}/`, { headers: HEADERS });
  const html = await page.text();
  const csp = page.headers.get('content-security-policy');
  if (!csp) problems.push('/ has no CSP');
  const outside = scriptsIn(html).filter((s) => new URL(s, origin).origin !== origin);
  for (const s of outside) if (!allows(allowed(csp, 'script-src'), s, origin)) problems.push(`/ loads ${s}, which its CSP refuses`);
  notes.push(`/ ${page.status}, ${outside.length ? `scripts from elsewhere: ${outside.map((s) => new URL(s).host).join(', ')}` : 'no scripts from elsewhere'}`);
  // 2. The offline file, as the link fetches it
  const file = await fetch(`${origin}/${id}.html`, { headers: { ...HEADERS, 'accept-encoding': 'gzip, br' } });
  const body = await file.text();
  const cc = file.headers.get('cache-control') ?? '';
  const landed = new URL(file.url).pathname;
  if (file.status !== 200) problems.push(`/${id}.html answered ${file.status}`);
  const fileOutside = scriptsIn(body).filter((s) => /^https?:/.test(s));
  if (fileOutside.length) problems.push(`the offline file (served at ${landed}) loads ${fileOutside.join(', ')}`);
  if (/cloudflareinsights|data-cf-beacon/.test(body)) problems.push(`the offline file (served at ${landed}) has the analytics beacon in it`);
  if (!/max-age=86400/.test(cc)) problems.push(`the offline file's Cache-Control is "${cc}", not a day`);
  if (!/no-transform/.test(cc)) problems.push(`the offline file's Cache-Control has no no-transform ("${cc}")`);
  notes.push(`/${id}.html → ${landed} ${file.status}, ${(Buffer.byteLength(body) / 1024).toFixed(0)} KB, ${file.headers.get('content-encoding') ?? 'uncompressed'}, ${cc}`);
  // 3. In Chrome: CSP violations and console errors
  if (browser) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const tab = await context.newPage();
    const errors = [];
    tab.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    tab.on('pageerror', (e) => errors.push(e.message));
    await tab.addInitScript(() => {
      window.__violations = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await tab.goto(`${origin}/`, { waitUntil: 'load', timeout: 60000 });
    await tab.waitForTimeout(6000);
    const violations = await tab.evaluate(() => window.__violations);
    for (const v of violations) problems.push(`CSP violation in Chrome: ${v}`);
    for (const e of errors) problems.push(`console error in Chrome: ${e}`);
    notes.push(`Chrome: ${violations.length} CSP violations, ${errors.length} console errors`);
    await context.close();
  }
  return { id, domain, problems, notes };
}

const games = allGames().filter(deploys).filter((id) => !only.length || only.includes(id));
const browser = browserToo ? await chromium.launch({ channel: 'chrome', headless: true }) : null;
let bad = 0;
try {
  for (const id of games) {
    const r = await checkGame(id, browser).catch((e) => ({ id, problems: [`could not check: ${e.message}`], notes: [] }));
    console.log(`${r.problems.length ? '✗' : '✓'} ${id}${r.domain ? ` (${r.domain})` : ''}`);
    for (const n of r.notes) console.log(`    ${n}`);
    for (const p of r.problems) console.log(`  ! ${p}`);
    if (r.problems.length) bad++;
  }
} finally {
  await browser?.close();
}
console.log(bad ? `live: ${bad} of ${games.length} games have problems` : `live: all ${games.length} games ok`);
process.exitCode = bad ? 1 : 0;
