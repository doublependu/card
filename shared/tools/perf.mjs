// npm run perf (in a game's folder): frame times while the cards move (the shuffle, the deal, play) at each graphics level, with the CPU
// slowed 4× and 6×, and drawn in software (SwiftShader, a stand-in for the weakest GPUs). Cards sliding under 30 frames a second look
// broken, so p95 should stay under 33 ms where a level is meant to run. Also what the GPU holds: the card atlas (MB), draw calls and
// triangles. Writes recordings/<game>/perf-<date>.json.
import { join } from 'node:path';
import { serveDist, launchBrowser, openGame, press, until, stamp, writeJson, RECORDINGS, GAME, gameStrategies } from './play/lib.mjs';
import * as lib from './play/lib.mjs';

const LEVELS = (process.env.LEVELS ?? 'low,medium,high').split(',');
const CONDITIONS = (process.env.CONDITIONS ?? 'gpu:1,gpu:4,gpu:6,software:1').split(',').map((c) => { const [g, x] = c.split(':'); return [g, Number(x)]; });
const mod = await gameStrategies().catch(() => ({}));
const server = await serveDist();
const rows = [];

async function measure(game, ms) {
  return game.page.evaluate((ms) => new Promise((done) => {
    const gaps = [];
    const f0 = window.__game.state().frames;
    let last = performance.now();
    const end = last + ms;
    const step = (t) => {
      gaps.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(step);
      else done({ gaps, drawn: window.__game.state().frames - f0 });
    };
    requestAnimationFrame(step);
  }), ms);
}

const summary = ({ gaps, drawn }) => {
  const s = gaps.slice(1).sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0;
  return { fps: Math.round(1000 / (s.reduce((a, b) => a + b, 0) / Math.max(1, s.length))), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), long: s.filter((x) => x > 50).length, drawn };
};

for (const [gpu, cpu] of CONDITIONS) {
  const browser = await launchBrowser({ gpu });
  for (const level of LEVELS) {
    const game = await openGame(browser, server.url, { profile: 'laptop', query: `quality=${level}`, settings: { speed: 'normal', shuffle: 'full', ...(mod.SETTINGS ?? {}) } });
    try {
      await until(game, (s) => s.idleReady, { timeout: 30000 }).catch(() => {});
      if (cpu > 1) await game.cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      await (mod.start ?? ((g) => press(g, '[data-go="play"]')))(game, lib);
      const shuffle = summary(await measure(game, 2500));
      const deal = summary(await measure(game, 2500));
      const play = summary(await measure(game, 3000));
      const memory = await game.page.evaluate(() => window.__game.memory());
      const row = { gpu, cpu, level, shuffle, deal, play, renderMs: +(await game.page.evaluate(() => window.__game.state().lastFrameMs)).toFixed(2), memory, errors: game.errors.slice(0, 3) };
      rows.push(row);
      console.log(`${GAME.id} ${gpu.padEnd(8)} cpu×${cpu} ${level.padEnd(6)} shuffle p95 ${String(shuffle.p95).padStart(5)} ms ${String(shuffle.fps).padStart(3)} fps · deal p95 ${String(deal.p95).padStart(5)} ms · play p95 ${String(play.p95).padStart(5)} ms · long ${shuffle.long + deal.long + play.long} · atlas ${memory.atlasMB} MB, ${memory.calls} draws, ${memory.triangles} tris`);
    } catch (error) {
      console.log(gpu, cpu, level, 'failed:', error.message.split('\n')[0]);
      rows.push({ gpu, cpu, level, failed: error.message.split('\n')[0] });
    }
    await game.context.close();
  }
  await browser.close();
}
await server.close();
writeJson(join(RECORDINGS, `perf-${stamp()}.json`), rows);
