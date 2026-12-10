// The solver's host for a patience game's hints: the game's decide(state, { budget }) in its worker (off the main thread, so a hint never
// costs a frame), or on the page in the single file with a smaller budget. Loaded on the first hint.
//
//   const solver = solverHost(() => import('./bots/hint.js'), () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }));
//   const res = await solver.solve(state);
// The Worker line stays in the game's code: Vite finds workers by that exact form.

import { createRobotHost } from '../bots/host.js';

export function solverHost(load, worker, { limitMs = 4000, budget = 150000, pageBudget = 50000 } = {}) {
  let ready = null;
  return {
    async solve(state) {
      ready ??= load().then(({ decide }) => createRobotHost({ decide, limitMs, worker }));
      const host = await ready;
      // On the page (no worker, or one that didn't answer in time) only the page's budget: the main thread can't spend the worker's
      return host.decide(state, { budget }, { budget: pageBudget });
    },
    dispose() {
      ready?.then((h) => h.dispose()).catch(() => {});
      ready = null;
    }
  };
}
