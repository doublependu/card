// Screenshots of the moments that matter (the auction, each dummy position, a claim, the result) on a laptop and a phone, for review
// by eye: node tools/shots.mjs [profiles] [mode]. They go to recordings/bridge/shots-<date>/.
import { join } from 'node:path';
import * as lib from '../../../shared/tools/play/lib.mjs';
import { STRATEGIES } from './strategies.mjs';

const profiles = (process.argv[2] ?? 'laptop,phone').split(',');
const mode = process.argv[3] ?? 'play';
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `shots-${lib.stamp()}`);
for (const profile of profiles) {
  const game = await lib.openGame(browser, server.url, { profile, settings: { speed: 'fast', shuffle: 'off', hints: true, rules: { declareAll: process.env.DECLARE === '1', scoring: 'chicago', honours: true } } });
  await lib.press(game, `[data-go="${mode}"]`);
  const seen = new Set();
  const rng = lib.scriptRng(3);
  const started = Date.now();
  let results = 0, lastKey = '', lastChange = Date.now();
  while (Date.now() - started < 240000 && results < Number(process.env.DEALS ?? 2)) {
    const s = await lib.state(game);
    const g = s.game;
    const key = JSON.stringify([g?.phase, g?.turn, g?.tricks, g?.trick?.length, g?.auction?.length, s.buttons.map((b) => b.id), !!s.result]);
    if (key !== lastKey) { lastKey = key; lastChange = Date.now(); }
    if (Date.now() - lastChange > 30000) { console.log('stalled', JSON.stringify({ g, buttons: s.buttons, info: s.info, coach: s.coach }).slice(0, 1500)); await lib.screenshot(game, join(dir, `${profile}-stalled.png`)); break; }
    const shot = async (name) => { if (!seen.has(name)) { seen.add(name); await game.page.waitForTimeout(500); await lib.screenshot(game, join(dir, `${profile}-${name}.png`)); } };
    if (s.result) { await shot(`result-${results}`); results++; await lib.press(game, '[data-next]'); continue; }
    if (g?.phase === 'auction' && g.auction.length >= 3) await shot('auction');
    if (g?.phase === 'play' && g.dummy && g.trick.length >= 2) await shot(`play-dummy${g.dummySeat}`);
    if (g?.myTurn) { await STRATEGIES.solid(game, s, rng, lib); await game.page.waitForTimeout(100); continue; }
    await game.page.waitForTimeout(150);
  }
  if (game.errors.length) console.log(profile, 'errors:', game.errors.slice(0, 3));
  await game.context.close();
}
await browser.close();
await server.close();
console.log(`screenshots: ${dir}`);
