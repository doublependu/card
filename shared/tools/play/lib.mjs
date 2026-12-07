// Shared by every game's play scripts, viewports, perf and load-time checks: serve a game's production build as Cloudflare would (brotli
// on text), drive the installed Chrome, open the game at a device profile, and read what it shows through ?test=1 (window.__game), which
// holds only what's on screen, never another seat's cards. Ported from poker's tools/play/lib.mjs. Runs in a game's folder.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { constants, brotliCompressSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { currentGame, recordingsDir } from '../games.mjs';

export const GAME = currentGame();
export const RECORDINGS = recordingsDir(GAME.id);

export const PROFILES = {
  desktop: { viewport: { width: 1920, height: 1080 } },
  laptop: { viewport: { width: 1280, height: 720 } },
  // A phone: the CPU slowed 4x (which flatters a real phone's GPU), 50 Mbps
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'phone-landscape': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'small-phone': { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, touch: true },
  'small-landscape': { viewport: { width: 640, height: 360 }, deviceScaleFactor: 2, touch: true },
  // The Spec's slow case: "Fast 4G" (about 9 Mbps, 170 ms) and a 4x slower CPU
  'slow-phone': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, touch: true, cpuThrottle: 4, mbps: 9, latency: 170 },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, touch: true },
  'tablet-landscape': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, touch: true },
  'touch-laptop': { viewport: { width: 1280, height: 720 }, touch: true, mobile: false },
  ultrawide: { viewport: { width: 2560, height: 1080 } }
};

const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };

/** Serves the game's dist/ as Cloudflare would: brotli on text */
export function serveDist(port = 0, root = join(GAME.dir, 'dist')) {
  if (!existsSync(join(root, 'index.html'))) throw new Error(`No build found for ${GAME.id}: run "npm run build" first.`);
  const compressed = new Map();
  const server = http.createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    if (!file.startsWith(root + sep) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const ext = extname(file);
    const headers = { 'content-type': CONTENT_TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' };
    let body = readFileSync(file);
    if (['.html', '.js', '.css', '.json', '.svg'].includes(ext) && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      if (!compressed.has(file)) compressed.set(file, brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
      body = compressed.get(file);
      headers['content-encoding'] = 'br';
    }
    headers['content-length'] = body.length;
    res.writeHead(200, headers).end(body);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((closed) => { server.close(closed); server.closeAllConnections(); })
  })));
}

export function launchBrowser({ headed = false, gpu = 'auto', args: extra = [] } = {}) {
  const args = ['--ignore-gpu-blocklist', '--enable-precise-memory-info', '--autoplay-policy=no-user-gesture-required', ...extra];
  // SwiftShader: drawing in software, a pessimistic stand-in for a weak GPU
  if (gpu === 'software') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  else args.push('--use-angle=vulkan', '--enable-features=Vulkan');
  return chromium.launch({ channel: 'chrome', headless: !headed, args });
}

const warmedUp = new WeakSet();
/** A fresh profile each time, so nothing is cached. Waits for the menu (the game is interactive then). */
export async function openGame(browser, url, { profile = 'laptop', query = '', timeout = 60000, stayThrottled = false, video = null, storage = null, settings = {}, settle = true } = {}) {
  const { viewport, deviceScaleFactor = 1, touch = false, mobile = touch, cpuThrottle, mbps, latency = 40 } = PROFILES[profile];
  const context = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: touch, isMobile: mobile, ...(video ? { recordVideo: { dir: video, size: viewport } } : {}) });
  if (!warmedUp.has(browser)) {
    warmedUp.add(browser);
    const warm = await context.newPage();
    await warm.goto('data:text/html,<!doctype html><body style="background:%23000"><canvas></canvas>');
    await warm.waitForTimeout(600);
    await warm.close();
  }
  const page = await context.newPage();
  const errors = [], warnings = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  // Sound off unless a scenario says otherwise
  const saved = { [`${GAME.id}-settings`]: JSON.stringify({ sound: false, ...settings }), ...(storage ?? {}) };
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(s)) if (v !== null) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, saved);
  const cdp = await context.newCDPSession(page);
  if (cpuThrottle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  if (mbps) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbps * 125000, uploadThroughput: mbps * 40000 });
  }
  const started = Date.now();
  await page.goto(`${url}?test=1${query ? `&${query}` : ''}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__game?.state && ['menu', 'failed'].includes(window.__game.state().screen), null, { timeout, polling: 50 });
  const wallMs = Date.now() - started;
  if (cpuThrottle && !stayThrottled) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (settle) await page.waitForTimeout(300);
  return { context, page, cdp, errors, warnings, wallMs, profile, touch };
}

export const state = (game) => game.page.evaluate(() => window.__game.state());

/** What the game shows, with the interface over it */
export async function screenshot(game, path) {
  mkdirSync(dirname(path), { recursive: true });
  const shot = await game.page.screenshot().catch(() => null);
  if (shot) writeFileSync(path, shot);
  return !!shot;
}

/** Waits until fn(state) is true, polling the hook */
export async function until(game, fn, { timeout = 30000, every = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const s = await state(game);
    if (fn(s)) return s;
    if (Date.now() > end) throw new Error(`Timed out waiting; last state: ${JSON.stringify(s).slice(0, 900)}`);
    await game.page.waitForTimeout(every);
  }
}

/** A real click or tap on an element */
export async function press(game, selector) {
  const el = game.page.locator(selector).first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  if (game.touch) await el.tap();
  else await el.click();
}

/** A real click or tap at a point (CSS px) */
export async function tapAt(game, x, y) {
  if (game.touch) await game.page.touchscreen.tap(x, y);
  else await game.page.mouse.click(x, y);
}

/** Taps card `c` in your hand, where it shows on screen */
export async function tapCard(game, c) {
  const p = await game.page.evaluate((card) => window.__game.handPoint(card), c);
  if (!p) throw new Error(`Card ${c} isn't in the hand`);
  await tapAt(game, p.x, p.y);
}

/** Taps a card lying on the table (the stock, dummy), at the point the game gives (a strip of an overlapped card shows) */
export async function tapTableCard(game, c) {
  const r = await game.page.evaluate((card) => window.__game.tablePoint(card), c);
  await tapAt(game, r.x, r.y);
}

/** Presses an action-bar button by id */
export const act = (game, id) => press(game, `[data-act="${id}"]`);

/** Pip's buttons: the primary (last) one, or by label */
export async function coachNext(game, label = null) {
  const sel = label ? `[data-coach] button:has-text("${label}")` : '[data-coach] .row button:last-child';
  await press(game, sel);
}

/** Frames grabbed from the game's canvas into ffmpeg (the interface isn't in them) */
export async function startRecording(game, file) {
  mkdirSync(dirname(file), { recursive: true });
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-use_wallclock_as_timestamps', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-',
    '-fps_mode', 'vfr', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'ignore', 'inherit'] });
  ffmpeg.stdin.on('error', () => {});
  let recording = true;
  const frames = (async () => {
    while (recording) {
      const url = await game.page.evaluate(() => window.__game?.grab?.()).catch(() => null);
      if (url) ffmpeg.stdin.write(Buffer.from(url.split(',')[1], 'base64'));
      await new Promise((done) => setTimeout(done, 80));
    }
  })();
  return async () => {
    recording = false;
    await frames;
    ffmpeg.stdin.end();
    await new Promise((done) => ffmpeg.on('close', done));
  };
}

export function stamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
}

export function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2));
}

/** The game's own play strategies and lesson walkers (games/<id>/tools/strategies.mjs) */
export async function gameStrategies() {
  const file = join(GAME.dir, 'tools', 'strategies.mjs');
  if (!existsSync(file)) throw new Error(`${GAME.id} has no tools/strategies.mjs yet`);
  return import(pathToFileURL(file).href);
}

/** A tiny seeded generator for the scripts' own choices */
export function scriptRng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
