// The base for a game's controller: the object that runs a match (or a lesson) at the table, asking robots and you for moves, applying
// them to the rules, and telling the table what to show. Each game extends it. It handles what every game needs the same way: pausing,
// leaving (every await checks, so leaving stops the hand at once), robots' human-looking thinking time, fast mode for the play
// scripts, and lessons' hooks (stacked deals and scripted robot moves).

import { wait } from '../render/anim.js';
import { speedScale, loadSettings } from '../save.js';
import { DIFFICULTIES, partnerLevel } from '../bots/robots.js';

export class Stopped extends Error {
  constructor() { super('stopped'); }
}

export class Controller {
  constructor(app, { mode = 'play', seed = null } = {}) {
    this.app = app;
    this.table = app.table;
    this.mode = mode; // 'play' | 'lesson'
    this.seed = seed;
    this.stopped = false;
    this.paused = false;
    this.waiters = [];
    this.fast = false;
    this.level = loadSettings().difficulty;
    // Lessons: moves robots must make, by seat (arrays of moves or functions (state) → move), and a check on your moves
    this.script = { robots: {}, human: null };
  }

  /** Throws Stopped once the player has left */
  check() {
    if (this.stopped) throw new Stopped();
  }

  /** Waits while paused; throws once stopped */
  async gate() {
    // A pause with the table showing and nothing on screen to end it (no pause screen, no panel) would wait for ever: a path that
    // paused and forgot to resume. Resume it, and say so, so the play scripts fail on it.
    if (this.paused && !this.stopped && this.app.screen === 'playing') {
      console.error('Paused with nothing on screen to resume it: resuming');
      this.resume();
    }
    if (this.paused) await new Promise((r) => this.waiters.push(r));
    this.check();
  }

  pause() { this.paused = true; }

  resume() {
    this.paused = false;
    for (const r of this.waiters.splice(0)) r();
  }

  leave() {
    this.stopped = true;
    this.resume();
    this.app.actions.cancel();
    this.onLeave?.();
  }

  /** A pause the speed setting scales (and fast mode skips) */
  async wait(seconds) {
    if (!this.fast) await wait(seconds);
    await this.gate();
  }

  /** A robot's thinking time: quick for an obvious move, longer for a hard one (0-1), scaled by the speed setting */
  async think(seat, hardness = 0.5) {
    if (this.fast) { await this.gate(); return; }
    const plates = this.table.plates;
    plates.set(seat, { thinking: true });
    const seconds = (0.4 + 1.1 * Math.min(1, Math.max(0, hardness)) * (0.6 + 0.4 * Math.random())) * speedScale();
    await new Promise((r) => setTimeout(r, seconds * 1000));
    plates.set(seat, { thinking: false });
    await this.gate();
  }

  /** The difficulty a seat's robot plays at (your partner is one notch better on Easy and Normal) */
  levelFor(seat, partnerOfMe = false) {
    return DIFFICULTIES[partnerOfMe ? partnerLevel(this.level) : this.level];
  }

  /** A scripted robot move for a lesson, if there is one: the next in the seat's list */
  scripted(seat, state) {
    const list = this.script.robots[seat];
    if (!list?.length) return null;
    const next = list.shift();
    return typeof next === 'function' ? next(state) : next;
  }

  /** What the play scripts may see (override): never another seat's cards */
  visible() {
    return null;
  }
}
