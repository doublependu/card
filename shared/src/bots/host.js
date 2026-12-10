// The robots' host in the browser: decisions run in a Web Worker when there is one, so a robot thinking never costs an animation frame,
// and on the main thread otherwise (the single file opens from disk, where workers can't load, and a seeded game runs here so the same
// seed plays the same game). Every decision has a time limit; a worker that doesn't answer in time is asked again here.
//
// A game makes its own worker file (so Vite bundles its rules into it):
//   // games/<id>/src/bots/worker.js
//   import { serveRobots } from '@card/shared/bots/serve.js';
//   import { decide } from './decide.js';
//   serveRobots(decide);
// and hands the host a way to start it:
//   createRobotHost({ decide, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) })
// decide(view, ctx) → move, where view is rules.view(state, seat) and ctx is { level, persona, seed, ... } (plain data).

import { SINGLE } from '../ui/dom.js';

export function createRobotHost({ decide, worker = null, seeded = false, limitMs = 1500 }) {
  let w = null;
  const pending = new Map();
  let next = 1;
  if (worker && !SINGLE && !seeded && typeof Worker !== 'undefined') {
    try {
      w = worker();
      w.onmessage = ({ data }) => {
        const p = pending.get(data.id);
        if (!p) return;
        pending.delete(data.id);
        clearTimeout(p.timer);
        if (data.error) p.fallback(); else p.resolve(data.move);
      };
      w.onerror = () => {
        w = null;
        for (const [, p] of pending) { clearTimeout(p.timer); p.fallback(); }
        pending.clear();
      };
    } catch {
      w = null;
    }
  }
  const local = (view, ctx) => {
    try {
      return decide(view, ctx);
    } catch (error) {
      console.error('robot', error);
      return null;
    }
  };
  return {
    /**
     * Resolves with the robot's move (or null if it failed: the game then plays a safe legal move). `localCtx`: the ctx for deciding on
     * this page instead (a smaller search budget: the main thread can't spend what the worker can)
     */
    decide(view, ctx, localCtx = ctx) {
      if (!w) return Promise.resolve(local(view, localCtx));
      return new Promise((resolve) => {
        const id = next++;
        const fallback = () => resolve(local(view, localCtx));
        const timer = setTimeout(() => { if (pending.delete(id)) fallback(); }, limitMs);
        pending.set(id, { resolve, fallback, timer });
        w.postMessage({ id, view, ctx });
      });
    },
    get inWorker() { return !!w; },
    dispose() {
      w?.terminate();
      w = null;
    }
  };
}
