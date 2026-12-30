// npm run play -- <strategy> <difficulty> <hands> [profile]: one of the game's play strategies plays through the real interface in Chrome
// (taps on cards, buttons and the table), with a video, a trace of what it did, and the console's errors. Recordings go to the main
// checkout's recordings/<game>/. On every second hand it opens the result card's Score sheet and goes Back before the next hand.
// Exit code 1 on page errors or a stall.
//   npm run play -- solid normal 10
//   PROFILE=phone npm run play -- clicker easy 3
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as lib from './lib.mjs';

const [strategyName = 'solid', level = 'normal', handsArg = '5', profileArg] = process.argv.slice(2);
const HANDS = Number(handsArg);
const profile = profileArg ?? process.env.PROFILE ?? 'laptop';
const mod = await lib.gameStrategies();
const strategy = mod.STRATEGIES[strategyName];
if (!strategy) throw new Error(`No strategy "${strategyName}": ${Object.keys(mod.STRATEGIES).join(', ')}`);
const dir = join(lib.RECORDINGS, `play-${strategyName}-${level}-${profile}-${lib.stamp()}`);
mkdirSync(dir, { recursive: true });
const server = await lib.serveDist();
const browser = await lib.launchBrowser({ headed: !!process.env.HEADED });
const game = await lib.openGame(browser, server.url, {
  profile, video: process.env.NOVIDEO ? null : dir, query: process.env.SEED ? `seed=${process.env.SEED}` : '',
  settings: { difficulty: level, speed: process.env.SPEED ?? 'fast', shuffle: 'quick', hints: strategyName === 'learner', ...(mod.SETTINGS ?? {}) }
});
const rng = lib.scriptRng(Number(process.env.SEED ?? 7));
const trace = [];
let hands = 0, lastChange = Date.now(), lastKey = '', failed = null, pausedSince = 0;
try {
  await (mod.start ?? ((g) => lib.press(g, '[data-go="play"]')))(game, lib);
  for (;;) {
    const s = await lib.state(game);
    const key = JSON.stringify([s.screen, s.game?.turn, s.game?.phase, s.hand?.cards?.length, s.result?.text?.length, s.buttons.map((b) => b.id)]);
    if (key !== lastKey) { lastKey = key; lastChange = Date.now(); }
    if (Date.now() - lastChange > 90000) throw new Error(`Stalled: ${JSON.stringify(s).slice(0, 800)}`);
    // Paused with the table showing and no pause screen or panel: nothing on screen can resume it
    pausedSince = s.paused && s.screen === 'playing' ? pausedSince || Date.now() : 0;
    if (pausedSince && Date.now() - pausedSince > 3000) throw new Error(`Stalled: paused, with nothing on screen to resume it: ${JSON.stringify(s).slice(0, 600)}`);
    if (s.screen === 'menu' && hands > 0) break;
    // A hand over: its result card, or (a game with none, as Blackjack) the game's own handOver(s), and its nextHand(game, lib) to go on
    const over = s.result ? s.result.text : mod.handOver?.(s);
    if (over) {
      hands++;
      trace.push({ t: Date.now(), result: over.slice(0, 200) });
      console.log(`hand ${hands}: ${over.slice(0, 120)}`);
      if (hands >= HANDS) { await lib.screenshot(game, join(dir, "last.png")); break; }
      if (s.result && hands % 2 === 1 && await game.page.$('.result-card [data-sheet]')) {
        await lib.press(game, '.result-card [data-sheet]');
        await game.page.waitForFunction(() => window.__game.state().screen === 'sheet', null, { timeout: 5000 });
        await lib.press(game, '[data-screen="sheet"] [data-go="back"]');
        await game.page.waitForTimeout(200);
        trace.push({ t: Date.now(), did: 'score sheet, back' });
      }
      if (s.result) await lib.press(game, '[data-next]');
      else await mod.nextHand(game, lib);
      await game.page.waitForTimeout(200);
      continue;
    }
    if (s.coach?.buttons?.length && !s.game?.myTurn) { await lib.press(game, '[data-coach] .row button:last-child').catch(() => {}); continue; }
    if (mod.myTurn ? mod.myTurn(s) : s.game?.myTurn) {
      const did = await strategy(game, s, rng, lib);
      trace.push({ t: Date.now(), turn: s.game?.turn, did });
      await game.page.waitForTimeout(80);
      continue;
    }
    await game.page.waitForTimeout(120);
  }
} catch (error) {
  failed = error.message;
  await lib.screenshot(game, join(dir, 'failed.png'));
}
const stats = await game.page.evaluate(() => window.__game.state().stats).catch(() => null);
await game.context.close();
await browser.close();
await server.close();
lib.writeJson(join(dir, 'trace.json'), { strategy: strategyName, level, profile, hands, stats, errors: game.errors, failed, trace });
console.log(`${strategyName} on ${level}: ${hands} hands, ${game.errors.length} page errors${failed ? `, FAILED: ${failed.slice(0, 300)}` : ''}`);
if (game.errors.length) console.log(game.errors.slice(0, 5).join('\n'));
console.log(`recording: ${dir}`);
if (failed || game.errors.length) process.exitCode = 1;
