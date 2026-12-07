// npm run balance: how the players fare on the deals the game actually deals (the baked winnable list), and a re-check of that list.
//   - Solid should win most winnable draw-1 deals, Novice some (it's a fair game for a careful player, not a lottery).
//   - The solver re-solves every baked deal in its claimed class and replays each win through the rules with that many passes allowed,
//     so no deal the game calls winnable (for the passes set) is one it can't win.
//   GAMES=400 CHECK=all WORKERS=6 npm run balance      (CHECK=200 checks only the first 200 of each list)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { create, apply } from '../src/rules/klondike.js';
import { solve } from '../src/bots/solver.js';
import { codes, winnable } from '../src/bots/deals.js';
import { BAKED } from '../src/bots/seeds.js';
import { POLICIES } from './policies.mjs';
import { playOut } from './sim.mjs';

/** Replays moves from a fresh deal under these passes: true if they win */
function replays(seed, draw, passes, moves) {
  let s = create({ draw, passes }, null, { seed });
  for (const m of moves) {
    const r = apply(s, m);
    if (r.error) return false;
    s = r.state;
  }
  return s.won;
}

/** Checks a deal's code: a win with unlimited passes (1), within three (2), within one (3), each replayed under those rules */
export function verify(seed, draw, code, budget) {
  const first = solve(create({ draw, passes: 0 }, null, { seed }), { budget });
  if (!first.won || !replays(seed, draw, 0, first.moves)) return false;
  for (const [need, passes] of [[2, 3], [3, 1]]) {
    if (code < need) break;
    const sol = first.passes <= passes ? first : solve(create({ draw, passes }, null, { seed }), { budget });
    if (!sol.won || !replays(seed, draw, passes, sol.moves)) return false;
  }
  return true;
}

if (!isMainThread) {
  const { draw, budget } = workerData;
  parentPort.on('message', (batch) => {
    if (batch === null) process.exit(0);
    parentPort.postMessage(batch.map(([seed, code]) => [seed, verify(seed, draw, code, budget)]));
  });
} else {
  const GAMES = Number(process.env.GAMES ?? 400);
  const CHECK = process.env.CHECK ?? 'all';
  const WORKERS = Number(process.env.WORKERS ?? Math.max(1, Math.min(6, cpus().length - 2)));
  const started = Date.now();
  let ok = true;
  for (const draw of [1, 3]) {
    const seeds = winnable(draw, 0).slice(0, GAMES);
    const won = { solid: 0, novice: 0 };
    for (const seed of seeds) for (const name of ['solid', 'novice']) if (playOut(create({ draw, passes: 0 }, null, { seed }), POLICIES[name]).won) won[name]++;
    const pct = (n) => (100 * n) / seeds.length;
    console.log(`draw ${draw}, ${seeds.length} winnable deals: Solid won ${pct(won.solid).toFixed(1)}%, Novice ${pct(won.novice).toFixed(1)}%`);
    if (draw === 1 && !(pct(won.solid) > 50 && pct(won.novice) >= 3 && won.solid > won.novice)) { ok = false; console.log('PROBLEM: Solid should win most winnable draw-1 deals, Novice some'); }
  }
  for (const draw of [1, 3]) {
    const all = codes(draw);
    let list = [];
    all.forEach((code, i) => { if (code > 0) list.push([i + 1, code]); });
    if (CHECK !== 'all') list = list.slice(0, Number(CHECK));
    const queue = [];
    for (let i = 0; i < list.length; i += 16) queue.push(list.slice(i, i + 16));
    const failed = [];
    let done = 0;
    await Promise.all(Array.from({ length: WORKERS }, () => new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { draw, budget: BAKED.budget } });
      const next = () => w.postMessage(queue.shift() ?? null);
      w.on('message', (rows) => {
        for (const [seed, good] of rows) if (!good) failed.push(seed);
        done += rows.length;
        if (done % 160 < rows.length) process.stdout.write(`\rdraw ${draw}: checked ${done}/${list.length}`);
        next();
      });
      w.on('error', reject);
      w.on('exit', resolve);
      next();
    })));
    const byCode = [1, 2, 3].map((c) => list.filter(([, code]) => code >= c).length);
    console.log(`\rdraw ${draw}: the solver re-checked ${list.length} baked deals (${byCode[0]} winnable, ${byCode[1]} within 3 passes, ${byCode[2]} within 1): ${failed.length ? `${failed.length} FAILED (${failed.slice(0, 10).join(', ')})` : 'every one wins'}`);
    if (failed.length) ok = false;
  }
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s. ${ok ? 'ok' : 'PROBLEM'}`);
  if (!ok) process.exitCode = 1;
}
