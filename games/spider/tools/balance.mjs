// npm run balance: how the players fare on the deals the game deals as winnable (the baked lists), and a re-check of those lists.
//   - Solid should win most winnable one-suit deals and some two-suit ones, Novice some one-suit ones (a fair game for a careful
//     player, not a lottery).
//   - The solver re-solves every baked deal with the budget it was baked with and replays each win through the rules, so no deal the
//     game calls winnable is one it can't win.
//   GAMES=300 CHECK=all WORKERS=6 npm run balance      (CHECK=200 checks only the first 200 of each list)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { create } from '../src/rules/spider.js';
import { winnable } from '../src/bots/deals.js';
import { BAKED } from '../src/bots/seeds.js';
import { classify } from './bake-seeds.mjs';
import { POLICIES } from './policies.mjs';
import { playOut } from './sim.mjs';

if (!isMainThread) {
  const { suits, budget, policies } = workerData;
  parentPort.on('message', (batch) => {
    if (batch === null) process.exit(0);
    parentPort.postMessage(batch.map((seed) => {
      if (policies) {
        const s = create({ suits }, null, { seed });
        return [seed, ...['solid', 'novice'].map((name) => playOut(s, POLICIES[name]).won)];
      }
      return [seed, classify(seed, suits, budget).won];
    }));
  });
} else {
  const GAMES = Number(process.env.GAMES ?? 300);
  const CHECK = process.env.CHECK ?? 'all';
  const WORKERS = Number(process.env.WORKERS ?? Math.max(1, Math.min(6, cpus().length - 2)));
  const started = Date.now();
  let ok = true;

  /** Runs batches of seeds on the workers: each row the worker's answer */
  const farm = (seeds, data, label) => {
    const queue = [];
    for (let i = 0; i < seeds.length; i += 10) queue.push(seeds.slice(i, i + 10));
    const rows = [];
    return Promise.all(Array.from({ length: WORKERS }, () => new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: data });
      const next = () => w.postMessage(queue.shift() ?? null);
      w.on('message', (r) => {
        rows.push(...r);
        if (rows.length % 100 < r.length) process.stdout.write(`\r${label}: ${rows.length}/${seeds.length}`);
        next();
      });
      w.on('error', reject);
      w.on('exit', resolve);
      next();
    }))).then(() => rows);
  };

  for (const suits of [1, 2]) {
    const seeds = winnable(suits).slice(0, GAMES);
    const rows = await farm(seeds, { suits, policies: true }, `${suits} suit${suits > 1 ? 's' : ''}: playing`);
    const pct = (k) => (100 * rows.filter((r) => r[k]).length) / rows.length;
    const solid = pct(1), novice = pct(2);
    console.log(`\r${suits} suit${suits > 1 ? 's' : ''}, ${rows.length} winnable deals: Solid won ${solid.toFixed(1)}%, Novice ${novice.toFixed(1)}%`);
    if (suits === 1 && !(solid > 50 && novice >= 3 && solid > novice)) { ok = false; console.log('PROBLEM: Solid should win most winnable one-suit deals, Novice some'); }
    if (suits === 2 && !(solid >= 3)) { ok = false; console.log('PROBLEM: Solid should win some winnable two-suit deals'); }
  }
  for (const suits of [1, 2]) {
    let list = winnable(suits);
    if (CHECK !== 'all') list = list.slice(0, Number(CHECK));
    const rows = await farm(list, { suits, budget: BAKED.budget, policies: false }, `${suits} suit${suits > 1 ? 's' : ''}: checking`);
    const failed = rows.filter((r) => !r[1]).map((r) => r[0]);
    console.log(`\r${suits} suit${suits > 1 ? 's' : ''}: the solver re-checked ${list.length} baked deals: ${failed.length ? `${failed.length} FAILED (${failed.slice(0, 10).join(', ')})` : 'every one wins'}`);
    if (failed.length) ok = false;
  }
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s. ${ok ? 'ok' : 'PROBLEM'}`);
  if (!ok) process.exitCode = 1;
}
