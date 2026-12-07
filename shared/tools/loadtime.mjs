// npm run loadtime (in a game's folder): time from navigation until the menu answers (interactive), from a cold cache, on a laptop, a
// phone on good 4G and the Spec's slow case (Fast 4G and a 4× slower CPU). Five runs each, median reported. Fails above 4 s.
import { join } from 'node:path';
import { serveDist, launchBrowser, openGame, stamp, writeJson, RECORDINGS, GAME } from './play/lib.mjs';

const RUNS = Number(process.env.RUNS ?? 5);
const LIMIT = 4000;
const server = await serveDist();
const browser = await launchBrowser({ gpu: process.env.GPU ?? 'auto' });
const rows = [];
let failed = false;
for (const profile of ['laptop', 'phone', 'slow-phone']) {
  const times = [];
  for (let k = 0; k < RUNS; k++) {
    const game = await openGame(browser, server.url, { profile, settle: false });
    const inPage = await game.page.evaluate(() => window.__game.state().interactiveMs);
    times.push({ wall: game.wallMs, inPage: Math.round(inPage), errors: game.errors.length });
    await game.context.close();
  }
  const sorted = times.map((t) => t.wall).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const ok = median <= LIMIT;
  if (!ok) failed = true;
  rows.push({ profile, median, runs: times });
  console.log(`${GAME.id} ${profile.padEnd(11)} interactive in ${median} ms (median of ${RUNS}; ${sorted.join(', ')})  ${ok ? 'ok' : `OVER ${LIMIT} ms`}`);
}
await browser.close();
await server.close();
writeJson(join(RECORDINGS, `loadtime-${stamp()}.json`), rows);
if (failed) process.exitCode = 1;
