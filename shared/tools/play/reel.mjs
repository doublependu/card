// npm run reel: a video of the canvas at each graphics level, from the menu through the shuffle, the deal and some play.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `reel-${lib.stamp()}`);
for (const level of (process.env.LEVELS ?? 'low,medium,high').split(',')) {
  const game = await lib.openGame(browser, server.url, { profile: process.env.PROFILE ?? 'laptop', query: `quality=${level}`, settings: { speed: 'normal', shuffle: 'full', ...(mod.SETTINGS ?? {}) } });
  const stop = await lib.startRecording(game, join(dir, `${level}.mp4`));
  await (mod.start ?? ((g) => lib.press(g, '[data-go="play"]')))(game, lib);
  await game.page.waitForTimeout(Number(process.env.SECONDS ?? 12) * 1000);
  await stop();
  await game.context.close();
}
await browser.close();
await server.close();
console.log(`videos: ${dir}`);
