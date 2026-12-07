// npm run look: screenshots of the menu and a hand in play at each graphics level, on a laptop and a phone, for review by eye.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `look-${lib.stamp()}`);
for (const profile of (process.env.PROFILES ?? 'laptop,phone').split(',')) {
  for (const level of (process.env.LEVELS ?? 'low,medium,high').split(',')) {
    const game = await lib.openGame(browser, server.url, { profile, query: `quality=${level}`, settings: { speed: 'fast', shuffle: 'quick', ...(mod.SETTINGS ?? {}) } });
    await lib.until(game, (s) => s.idleReady, { timeout: 20000 }).catch(() => {});
    await lib.screenshot(game, join(dir, `${profile}-${level}-menu.png`));
    await (mod.start ?? ((g) => lib.press(g, '[data-go="play"]')))(game, lib);
    await lib.until(game, (s) => (mod.dealt ? mod.dealt(s) : (s.hand?.cards?.length ?? 0) > 0), { timeout: 60000 }).catch(() => {});
    await game.page.waitForTimeout(2500);
    await lib.screenshot(game, join(dir, `${profile}-${level}-play.png`));
    if (game.errors.length) console.log(profile, level, 'errors:', game.errors.slice(0, 3));
    await game.context.close();
  }
}
await browser.close();
await server.close();
console.log(`screenshots: ${dir}`);
