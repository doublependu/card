// Spider at the table: a deal (random, or winnable in one suit and two from the baked lists, as Settings say), the shuffle and the deal,
// then you: drag
// a card or a run in one suit onto a column, tap a card to send it to its best place, tap the stock to deal a row. A finished run, king
// down to ace in one suit, goes off by itself. Unlimited undo (each costs a point), a hint from the solver (in the worker), and the win's
// cascade. The game saves after every move, so a reload resumes it. Lessons run the same controller with a stacked deal and the hooks
// beforeHuman, vet and afterEvents; a room races it (shared/src/net/race-page.js).

import { Vector3 } from 'three';
import { Controller, Stopped } from '@card/shared/game/controller.js';
import { solverHost } from '@card/shared/patience/solver.js';
import { History, UNDO } from '@card/shared/patience/history.js';
import { Drag } from '@card/shared/patience/drag.js';
import { recordGame, recentGames, RECENT } from '@card/shared/patience/stats.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { loadSettings, ruleSettings, saveMatch, loadSave, speedScale } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_H } from '@card/shared/table/layout.js';
import { pressOnTable, bestPlace } from '@card/shared/patience/input.js';
import {
  create, apply, legal, check, stuck, describe, movingCards, runStart, cardText, score, facedown, runsOff, rankOf, suitIn, CARDS, COLS, home, suitsLabel
} from './rules/spider.js';

export { suitsLabel };
import { heuristic, hintText, stateKey } from './heuristic.js';
import { spiderView } from './view.js';
import { cascade, skipCascade } from './flourish.js';
import { explainGame, clock } from './explain.js';

const roundRect = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
const sameMove = (a, b) => a && b && a.type === b.type && (a.src ?? null) === (b.src ?? null) && (a.dst ?? null) === (b.dst ?? null) && (a.at ?? null) === (b.at ?? null);

export class SpiderGame extends Controller {
  /** options: { mode ('play' | 'lesson' | 'race'), seed (a deal number), rules (overrides), resume (a saved game), buttons (lessons: which show) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.options = { suits: [1, 2, 4].includes(Number(rules.suits)) ? Number(rules.suits) : 1 };
    this.random = rules.deals === 'random';
    this.saved = options.resume ?? null;
    this.forcedSeed = this.seed ? Number(this.seed) || null : null;
    this.rng = this.seed ? seededRng(`spider-${this.seed}`) : cryptoRng();
    this.buttons = options.buttons ?? ['undo', 'hint', 'new'];
    this.view = spiderView(app);
    this.state = null;
    this.deal = null;
    this.history = new History();
    this.undos = 0;
    this.phase = 'idle';
    this.resolveAction = null;
    this.queued = null;
    this.dragging = null;
    this.seconds = 0;
    this.running = false;
    this.lastTick = 0;
    this.plan = null;
    this.lastHint = null;
    this.games = 0;
    this.beforeHuman = null; // lessons: async (state) => {} before each of your moves
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.want = null; // lessons: (move) => the move Pip asked for (the play scripts see which)
    this.ready = false;
    this.raceInfo = null; // racing in a room: { no, seed, options, label, beginAt, now(), hints, trail, onMove(trail, state), onEnd(result) }
    // Budgets in positions: about a second in the worker on a phone for a hard two-suit position, a fraction of that on the page
    this.solver = solverHost(() => import('./bots/hint.js'), () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }),
      { budget: 100000, pageBudget: 15000, limitMs: 6000 });
    this.missAt = -Infinity;
  }

  /** Listeners, the score line and the clock: once, from the first hand (lessons call playHand without run) */
  setup() {
    if (this.ready) return;
    this.ready = true;
    this.view.install();
    this.view.setSuits(this.options.suits);
    this.view.applyFaces();
    this.table.hand.setVisible(false);
    this.table.plates.hideAll();
    this.hud = h('div', { class: 'sol-hud', 'data-hud': '', 'aria-live': 'off' });
    this.app.ui.append(this.hud);
    this.keys = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keys);
    this.relayout = () => this.onRelayout();
    this.view.listeners.add(this.relayout);
    this.timer = setInterval(() => this.tick(), 500);
  }

  onLeave() {
    this.resolveAction?.(null);
    this.resolveAction = null;
    this.hud?.remove();
    if (this.keys) window.removeEventListener('keydown', this.keys);
    if (this.relayout) this.view.listeners.delete(this.relayout);
    clearInterval(this.timer);
    clearTimeout(this.backgroundTimer);
    this.solver.dispose();
    this.table.glow([]);
    this.view.marks(null);
    this.view.applyFaces(false);
    this.app.coach?.hideBubble();
    this.table.hand.setVisible(true);
  }

  pause() { super.pause(); this.tick(); if (!this.raceInfo) this.running = false; }
  resume() { super.resume(); this.startClock(); }

  saveForLater() {
    this.tick();
    if (this.mode === 'play' && this.state && !this.state.won && this.history.moves.length) this.save();
  }

  // --- the games ---

  async run() {
    this.setup();
    for (;;) {
      const outcome = await this.playHand(this.saved ? { resume: this.saved } : {});
      this.saved = null;
      this.check();
      if (outcome === 'won') await this.showWin();
      this.check();
      this.games++;
    }
  }

  /**
   * A race in a room (shared/src/net/race-page.js runs it): the race's deal, the server's clock from your Start, the moves so far after a
   * reload. Resolves when you win or give up: { won, trail (every move, undos included), score }.
   */
  async race(r) {
    this.raceInfo = r;
    this.options = { ...r.options };
    this.buttons = r.hints ? ['undo', 'hint', 'new'] : ['undo', 'new'];
    this.buttonSig = null;
    this.setup();
    this.view.setSuits(this.options.suits);
    const outcome = await this.playHand({ seed: r.seed, trail: r.trail });
    this.check();
    this.tick();
    this.running = false;
    this.updateHud();
    if (outcome === 'abort') return { aborted: true };
    const out = { won: outcome === 'won', trail: this.history.trail.slice(), score: this.score() };
    r.onEnd?.(out);
    if (outcome === 'won') await this.raceWin();
    return out;
  }

  /** The deal for the next game: the URL's deal number first, then a winnable one (or a random one, as Settings say; four suits always) */
  async chooseDeal() {
    const { pickDeal, isWinnable } = await import('./bots/deals.js');
    const { suits } = this.options;
    if (this.forcedSeed) {
      const seed = this.forcedSeed;
      this.forcedSeed = null;
      return { seed, winnable: isWinnable(seed, suits), random: !isWinnable(seed, suits) };
    }
    const recent = (loadSave().stats.recent ?? []).filter((g) => g.d === suits).map((g) => g.n);
    const d = pickDeal({ suits, random: this.random, recent, rng: this.rng });
    return { seed: d.seed, winnable: d.winnable, random: !d.winnable };
  }

  /**
   * One game, from the shuffle to the win or giving up: 'won' | 'new' | 'abort'. `deck` stacks it (lessons, tests) and `prepare(state)`
   * may set up a position; `resume` is a saved game; `trail` the moves so far in a race (undos included).
   */
  async playHand({ deck = null, prepare = null, seed = null, resume = null, trail = null } = {}) {
    this.setup();
    const t = this.table;
    this.phase = 'deal';
    this.plan = null;
    this.lastHint = null;
    this.history.clear();
    this.undos = 0;
    let state;
    if (resume) {
      this.options = { ...resume.options };
      this.deal = { seed: resume.seed, winnable: resume.winnable, random: resume.random };
      state = create(this.options, null, { seed: resume.seed });
      this.seconds = resume.seconds ?? 0;
      trail = resume.trail ?? [];
    } else {
      this.deal = deck ? { seed: null, winnable: false, random: false, stacked: true } : seed !== null ? { seed, winnable: false, random: false } : await this.chooseDeal();
      this.check();
      state = create(this.options, this.rng, { deck, seed: this.deal.seed });
      prepare?.(state);
      this.seconds = 0;
    }
    // The moves so far: a saved game's, or a race's after a reload (undos included: each costs a point)
    for (const m of trail ?? []) {
      if (m === UNDO) { const back = this.history.undo(); if (back) { state = back; this.undos++; } continue; }
      const r = apply(state, m);
      if (r.error) break;
      this.history.push(state, m);
      state = r.state;
    }
    this.state = state;
    this.view.setSuits(state.options.suits);
    this.running = false;
    this.view.marks(state);
    this.updateHud();
    this.app.actions.hide();
    t.glow([]);
    t.reset(CARDS);
    if (resume || trail?.length) {
      await this.view.sync(state, { instant: true });
    } else {
      if (this.mode !== 'lesson') await t.shuffle(CARDS, this.rng);
      this.check();
      await this.dealAnimation(state);
    }
    this.check();
    if (resume || this.raceInfo) this.startClock();
    return this.loop();
  }

  /** The cards fly from the deck to their places: the columns row by row, as dealt at a table, then the stock and any runs off */
  async dealAnimation(state) {
    const order = [];
    const longest = Math.max(...state.tab.map((c) => c.length));
    for (let r = 0; r < longest; r++) for (let c = 0; c < COLS; c++) if (state.tab[c][r] !== undefined) order.push(state.tab[c][r]);
    const fast = this.fast;
    const k = speedScale();
    const gap = fast ? 0.002 : 0.03 * k;
    if (!fast) order.forEach((_, i) => { if (i % 2 === 0) this.app.sound.play('select', i * gap * 1.1); });
    await this.view.sync(state, { moving: order, order, duration: fast ? 0.05 : 0.28 * k, stagger: gap, lift: 0.02 });
    this.check();
    const rest = [...state.found.flat(), ...state.stock];
    await this.view.sync(state, { moving: rest, order: rest, duration: fast ? 0.05 : 0.24 * k, stagger: fast ? 0 : 0.004 * k, lift: 0.01 });
  }

  /** Your moves until the game is won or you give it up */
  async loop() {
    for (;;) {
      await this.gate();
      if (this.state.won) return 'won';
      if (this.beforeHuman) {
        this.phase = 'lesson';
        await this.beforeHuman(this.state);
        this.check();
      }
      this.phase = 'play';
      this.showButtons();
      this.app.coach?.showHint(true);
      this.scheduleBackground();
      let act = this.queued ?? await new Promise((resolve) => { this.resolveAction = resolve; });
      this.queued = null;
      this.resolveAction = null;
      this.check();
      if (!act) throw new Stopped();
      if (act.stockTap) {
        const m = { type: 'deal' };
        const why = check(this.state, m);
        if (why) { this.app.sound.play('pass'); toast(why, 2.4); continue; }
        act = { move: m };
      }
      this.clearHint();
      if (act.cmd === 'undo') { await this.undo(); continue; }
      if (act.cmd === 'abort') return 'abort';
      if (act.cmd === 'new') { if (await this.confirmNew()) return 'new'; continue; }
      const refuse = this.vet?.(act.move, this.state);
      if (refuse) {
        this.app.sound.play('pass');
        await this.view.sync(this.state, { duration: 0.2 });
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      await this.play(act.move, { dragged: !!act.dragged });
    }
  }

  /** Hands an action to the loop (or keeps one for when the cards stop moving) */
  act(a) {
    if (this.resolveAction) { const r = this.resolveAction; this.resolveAction = null; r(a); return true; }
    if (this.phase === 'play' && a.cmd) this.queued = a;
    return false;
  }

  command(cmd) {
    if (cmd === 'undo' && !this.history.length) return;
    this.act({ cmd });
  }

  /**
   * The position a move's runs went off from: the run back at the top of its column (and the card under it face down again), so the
   * table can show the run land, then leave
   */
  beforeRuns(state, events) {
    const runs = events.filter((e) => e.type === 'run');
    if (!runs.length) return null;
    const s = structuredClone(state);
    for (let k = events.length - 1; k >= 0; k--) {
      const e = events[k];
      if (e.type !== 'run') continue;
      const flipped = events.slice(k + 1).some((x) => x.type === 'flip' && x.col === e.col);
      s.found.pop();
      if (flipped) s.down[e.col] = s.tab[e.col].length;
      s.tab[e.col].push(...e.cards);
    }
    return s;
  }

  /** Applies a move and shows it */
  async play(move, { dragged = false, quick = false } = {}) {
    const r = apply(this.state, move);
    if (r.error) {
      this.app.sound.play('pass');
      toast(r.error);
      await this.view.sync(this.state, { duration: 0.2 });
      return false;
    }
    this.startClock();
    this.history.push(this.state, move);
    const before = this.state;
    this.state = r.state;
    this.view.marks(this.state);
    const moving = move.type === 'move' ? movingCards(before, move) : r.events[0].cards;
    this.app.sound.play(move.type === 'deal' ? 'riffle' : 'play');
    announce(this.announceFor(before, move, r.events));
    this.updateHud();
    this.save();
    this.raceInfo?.onMove(this.history.trail, this.state);
    const fast = this.fast;
    const k = Math.min(1, speedScale());
    const mid = this.beforeRuns(this.state, r.events);
    await this.view.sync(mid ?? this.state, {
      moving, order: move.type === 'deal' ? moving : null, duration: fast ? 0.02 : (quick ? 0.13 : dragged ? 0.16 : move.type === 'deal' ? 0.26 : 0.22) * k,
      stagger: fast ? 0 : (move.type === 'deal' ? 0.05 : 0.025) * k, lift: dragged ? 0.004 : 0.012
    });
    if (mid) {
      // The run goes off: ace first, up to the king, onto its place in the top row
      const runCards = r.events.filter((e) => e.type === 'run').flatMap((e) => e.cards.slice().reverse());
      this.app.sound.play('snap');
      await this.view.sync(this.state, { moving: runCards, order: runCards, duration: fast ? 0.02 : 0.24 * k, stagger: fast ? 0 : 0.03 * k, lift: 0.02 });
      this.app.sound.play('chime');
    }
    this.check();
    if (this.afterEvents) await this.afterEvents(r.events, this.state);
    this.check();
    if (!this.state.won && stuck(this.state) && this.mode !== 'lesson') {
      toast(this.history.length ? 'No moves left that help. Undo, or start a new deal.' : 'No moves at all: start a new deal.', 4);
    }
    return true;
  }

  announceFor(s, move, events) {
    const flip = events.find((e) => e.type === 'flip');
    const run = events.find((e) => e.type === 'run');
    const text = move.type === 'deal' ? 'A row is dealt from the stock' : describe(s, move);
    return `${text}${run ? '; a run goes off' : ''}${flip ? `; the ${cardText(flip.card, s.options.suits)} turns up` : ''}`;
  }

  async undo() {
    if (!this.history.length) return;
    const before = this.state;
    this.state = this.history.undo();
    this.undos++;
    this.view.marks(this.state);
    this.app.sound.play('select');
    this.updateHud();
    this.save();
    this.raceInfo?.onMove(this.history.trail, this.state);
    const moved = CARDS.filter((c) => {
      const a = this.view.poses(before).get(c), b = this.view.poses(this.state).get(c);
      return a && b && a.pos.distanceToSquared(b.pos) > 1e-8;
    });
    await this.view.sync(this.state, { moving: moved, duration: this.fast ? 0.02 : 0.2, stagger: this.fast ? 0 : 0.01 });
  }

  // --- input on the table ---

  /** The shared gesture hook: a press on a card or the stock is a tap or a drag (input.js) */
  onTablePress(x, y, e) {
    return pressOnTable(this, x, y, e);
  }

  /** What's under a screen point that the player can take hold of: { cards, src, at } or { stock: true }, or null */
  hit(x, y) {
    if (this.phase === 'won') return null;
    const s = this.state;
    if (!s) return null;
    if (!this.resolveAction) return this.phase === 'play' && this.onStock(x, y) ? { stock: true, early: true } : null;
    const candidates = [];
    s.tab.forEach((col, i) => { for (let k = s.down[i]; k < col.length; k++) candidates.push(col[k]); });
    if (s.stock.length) candidates.push(s.stock[s.stock.length - 1]);
    const c = this.table.cardAt(x, y, candidates);
    if (c !== null) {
      if (s.stock.includes(c)) return { stock: true };
      for (let i = 0; i < COLS; i++) {
        const at = s.tab[i].indexOf(c);
        if (at >= 0) return { cards: s.tab[i].slice(at), src: `t${i}`, at };
      }
    }
    if (!s.stock.length && this.onStock(x, y)) return { stock: true };
    return null;
  }

  /** Is a screen point on the stock (its top card, or its place when it's empty)? */
  onStock(x, y) {
    const s = this.state;
    const r = s.stock.length ? this.table.cardRect(s.stock[s.stock.length - 1]) : this.view.slotRect('stock');
    return Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2;
  }

  /** The moves for the cards held: legal moves from that column and index */
  movesFor(hit) {
    return legal(this.state).filter((m) => m.type === 'move' && m.src === hit.src && m.at === hit.at);
  }

  /** How good a place is for a tap: completing a run, then a card of its own suit, then any card, then an empty column */
  tapRank(m) {
    const s = this.state;
    const j = Number(m.dst.slice(1));
    const dest = s.tab[j];
    const card = m.card;
    if (!dest.length) return m.at === 0 ? Infinity : 3;
    const top = dest[dest.length - 1];
    if (suitIn(top, s.options.suits) !== suitIn(card, s.options.suits)) return 2;
    const r = runStart(s, j);
    const len = dest.length - r + s.tab[Number(m.src.slice(1))].length - m.at;
    return len >= 13 && rankOf(dest[r]) === 13 ? 0 : 1;
  }

  /** A tap's move: the stock deals; a card goes to its best place */
  tapMove(hit) {
    if (hit.stock) return { type: 'deal' };
    return bestPlace(this.movesFor(hit), (m) => this.tapRank(m));
  }

  tap(hit) {
    if (!this.resolveAction) {
      if (hit.early && this.phase === 'play' && !this.queued) this.queued = { stockTap: true };
      return;
    }
    if (hit.stock) { this.act({ stockTap: true }); return; }
    const move = this.tapMove(hit);
    if (!move) {
      this.app.sound.play('pass');
      const c = hit.cards?.[0];
      if (c !== undefined) {
        const why = hit.at < runStart(this.state, Number(hit.src.slice(1))) ? check(this.state, { type: 'move', src: hit.src, at: hit.at, dst: hit.src === 't0' ? 't1' : 't0' }) : null;
        toast(why ?? `The ${cardText(c, this.state.options.suits)} has nowhere to go${hit.cards.length > 1 ? ' with the cards on it' : ''}.`, 2);
        this.shake(hit.cards);
      }
      return;
    }
    this.act({ move });
  }

  /** A little side-to-side for cards that can't go anywhere */
  shake(cards) {
    const deck = this.table.deck;
    for (const c of cards) {
      const p = deck.pose(c);
      const home0 = p.pos.clone();
      const to = (dx) => ({ pos: home0.clone().setX(home0.x + dx), quat: p.quat });
      deck.move(c, to(0.004), { duration: 0.05, lift: 0 })
        .then(() => deck.move(c, to(-0.004), { duration: 0.08, lift: 0 }))
        .then(() => deck.move(c, { pos: home0, quat: p.quat }, { duration: 0.05, lift: 0 }));
    }
  }

  dragStart(hit, x, y) {
    if (!this.resolveAction || !hit.cards?.length) return false;
    if (hit.at < runStart(this.state, Number(hit.src.slice(1)))) {
      // Not a run in one suit: say why rather than lift cards that can't go together
      this.app.sound.play('pass');
      toast(check(this.state, { type: 'move', src: hit.src, at: hit.at, dst: hit.src === 't0' ? 't1' : 't0' }) ?? 'Only a run in one suit moves together.', 2.2);
      this.shake(hit.cards);
      return false;
    }
    this.dragging = new Drag(this.view, hit, x, y, this.movesFor(hit));
    this.table.glow(this.dragging.moves.map((m) => this.destCard(m)).filter((c) => c !== null), 0.35);
    this.view.marks(this.state, { glow: this.dragging.moves.filter((m) => this.destCard(m) === null).map((m) => m.dst) });
    this.app.sound.play('select');
    return true;
  }

  /** The card a move lands on (a column's top), or null for an empty column */
  destCard(m) {
    const pile = this.state.tab[Number(m.dst.slice(1))];
    return pile.length ? pile[pile.length - 1] : null;
  }

  dragMove(x, y) {
    this.dragging?.move(x, y);
  }

  /** Drops on the nearest legal place to where the cards are, if it's close enough; else they go back */
  dragEnd() {
    const d = this.dragging;
    this.dragging = null;
    if (!d) return;
    this.table.glow([]);
    this.view.marks(this.state);
    const best = d.drop((m) => {
      const land = this.view.landing(this.state, m.dst);
      const i = Number(m.dst.slice(1));
      return this.state.tab[i].length ? { x: land.x, z: land.z, top: this.view.L.cols[i].z } : { x: land.x, z: land.z };
    });
    if (best) { this.act({ move: best, dragged: true }); return; }
    if (d.at && d.moves.length === 0) toast(`The ${cardText(d.hit.cards[0], this.state.options.suits)} has nowhere to go.`, 1.6);
    this.app.sound.play('pass');
    this.view.sync(this.state, { duration: 0.2 });
  }

  dragCancel() {
    if (!this.dragging) return;
    this.dragging = null;
    this.table.glow([]);
    this.view.marks(this.state);
    this.view.sync(this.state, { duration: 0.2 });
  }

  /** Taps the shared input passes on: skip the cascade */
  onTableTap() {
    if (this.phase === 'won') { skipCascade(); return true; }
    return false;
  }

  onKey(e) {
    if (this.app.screen !== 'playing' || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, button')) return;
    if ((e.key === ' ' || e.key === 'd' || e.key === 'D') && this.resolveAction) {
      e.preventDefault();
      this.act({ stockTap: true });
    }
  }

  onRelayout() {
    this.view.applyFaces();
    if (!this.state || this.phase === 'deal' || this.phase === 'won') return;
    if (this.dragging) this.dragCancel();
    this.view.marks(this.state);
    this.view.sync(this.state, { duration: 0.35 });
    this.updateHud();
  }

  // --- the buttons, the score line and the clock ---

  showButtons() {
    const list = [];
    if (this.buttons.includes('undo')) list.push({ id: 'undo', label: 'Undo', kind: 'ghost', key: 'u', disabled: !this.history.length, onClick: () => this.command('undo') });
    if (this.buttons.includes('hint')) list.push({ id: 'hint', label: 'Hint', kind: 'ghost', key: 'h', onClick: () => this.hint() });
    if (this.buttons.includes('new')) list.push({ id: 'new', label: 'New deal', kind: 'ghost', key: 'n', onClick: () => this.command('new') });
    const sig = list.map((b) => `${b.id}${b.disabled ? '-' : ''}`).join(',');
    if (sig === this.buttonSig && !this.app.actions.el.hidden) return;
    this.buttonSig = sig;
    if (!list.length) { this.app.actions.hide(); return; }
    this.app.actions.ask(list);
  }

  startClock() {
    if (this.mode === 'lesson' || !this.state || this.state.won || this.running || (this.paused && !this.raceInfo)) return;
    this.running = true;
    this.lastTick = performance.now();
  }

  tick() {
    if (!this.running) return;
    if (this.raceInfo) { this.seconds = Math.max(0, (this.raceInfo.now() - this.raceInfo.beginAt) / 1000); this.updateHud(); return; }
    const now = performance.now();
    if (this.app.screen === 'playing' && !this.paused && document.visibilityState !== 'hidden') this.seconds += (now - this.lastTick) / 1000;
    this.lastTick = now;
    this.updateHud();
  }

  /** Every move and undo made: each costs a point */
  get actions() { return this.history.trail.length; }

  score() {
    return score(this.state, this.actions);
  }

  updateHud() {
    if (!this.hud || !this.state) return;
    const s = this.state;
    const deal = this.raceInfo ? this.raceInfo.label : this.deal?.seed ? `Deal ${this.deal.seed}${this.deal.random ? ' (random)' : ''}` : this.mode === 'lesson' ? 'Lesson' : '';
    const moves = this.actions;
    const parts = this.mode === 'lesson'
      ? [['Moves', moves], ['Runs', `${runsOff(s)}/8`]]
      : [['Score', this.score()], ['Time', clock(this.seconds)], ['Moves', moves]];
    this.hud.replaceChildren(
      ...parts.map(([k, v]) => h('span', { class: 'cell' }, h('small', {}, k), h('b', {}, String(v)))),
      h('span', { class: 'deal' }, `${deal}${deal ? ' · ' : ''}${suitsLabel(s.options.suits)}`));
  }

  // --- hints ---

  planned(s) {
    return this.plan?.get(stateKey(s)) ?? null;
  }

  async solveFor(s) {
    const res = await this.solver.solve(s);
    if (res?.plan) {
      const { planSteps } = await import('./bots/hint.js');
      this.plan = planSteps(s, res.plan);
    } else this.missAt = this.actions;
    return res;
  }

  /** With hints on, the solver looks ahead while you think, so Pip's ? answers at once */
  scheduleBackground() {
    clearTimeout(this.backgroundTimer);
    if (!(this.raceInfo ? this.raceInfo.hints : loadSettings().hints && this.mode === 'play') || !this.state || this.planned(this.state)) return;
    // The solver found no win a moment ago: a few moves on is soon enough to look again (four suits rarely has one in its budget)
    if (this.actions - this.missAt < 4) return;
    const s = this.state;
    this.backgroundTimer = setTimeout(() => { if (this.state === s && !this.stopped) this.solveFor(s).catch(() => {}); }, 600);
  }

  /** The Hint button: the solver's next move towards a win, or a sensible move and why */
  async hint() {
    const s = this.state;
    if (!s || this.phase !== 'play' || this.hinting) return;
    let move = this.planned(s);
    let text = move ? hintText(s, move, 'It keeps you on the way to a win.') : null;
    if (!move) {
      this.hinting = true;
      this.app.actions.update('hint', { label: 'Thinking…', disabled: true });
      let res = null;
      try { res = await this.solveFor(s); } catch { res = null; }
      this.hinting = false;
      this.app.actions.update('hint', { label: 'Hint', disabled: false });
      if (this.stopped || this.state !== s) return;
      move = res?.move ?? heuristic(s)?.move ?? null;
      if (res?.plan) text = hintText(s, move, res.reason);
      else if (move) text = hintText(s, move, `${res?.reason ?? heuristic(s)?.reason ?? ''} I can’t see a sure win from here, though.`);
      else text = 'Nothing helps now: undo a few moves, or start a new deal.';
    }
    this.showHint(s, move, text);
  }

  showHint(s, move, text) {
    this.lastHint = move ? { move, key: stateKey(s) } : null;
    if (move?.type === 'move') {
      const dest = this.destCard(move);
      this.table.glow([...movingCards(s, move), ...(dest !== null ? [dest] : [])], 0.6);
      if (dest === null) this.view.marks(s, { glow: [move.dst] });
    } else if (move) {
      if (s.stock.length) this.table.glow([s.stock[s.stock.length - 1]], 0.6);
    }
    this.app.loadCoach().then((coach) => {
      if (this.state !== s || this.stopped) return;
      coach.say(text, { buttons: [['Got it', true]] }).then((i) => { if (i >= 0 && this.state === s) this.clearHint(); });
    });
  }

  clearHint() {
    if (!this.lastHint && !this.table.glowing?.length) return;
    this.lastHint = null;
    this.table.glow([]);
    if (this.state) this.view.marks(this.state);
    if (this.mode !== 'lesson') this.app.coach?.hideBubble();
  }

  /** Pip's ? (with hints on): the plan's move if the solver has one, else the heuristic's */
  advice() {
    const s = this.state;
    if (!s || this.phase !== 'play' || !this.resolveAction || (this.raceInfo && !this.raceInfo.hints)) return null;
    const planned = this.planned(s);
    const h0 = planned ? null : heuristic(s);
    const move = planned ?? h0?.move;
    if (!move) return { text: 'Nothing helps now: undo a few moves, or start a new deal.' };
    const text = hintText(s, move, planned ? 'It keeps you on the way to a win.' : h0.reason);
    return {
      text, move,
      show: () => {
        this.lastHint = { move, key: stateKey(s) };
        if (move.type === 'move') this.table.glow([...movingCards(s, move), ...[this.destCard(move)].filter((c) => c !== null)]);
        else if (s.stock.length) this.table.glow([s.stock[s.stock.length - 1]]);
      },
      hide: () => { this.table.glow([]); }
    };
  }

  // --- results ---

  /** Records a finished game in the stats (per suit mode) and the recent list */
  record(won) {
    if (this.mode !== 'play') return;
    const s = this.state;
    recordGame(s.options.suits, { won, score: this.score(), seconds: this.seconds, moves: this.actions, deal: this.deal?.seed ?? 0, random: this.deal?.random, home: home(s) });
    saveMatch(null);
  }

  save() {
    if (this.mode !== 'play' || !this.state || !this.deal?.seed) return;
    if (this.state.won || !this.history.moves.length) { saveMatch(null); return; }
    saveMatch({ kind: 'spider', options: this.options, seed: this.deal.seed, winnable: this.deal.winnable, random: this.deal.random, moves: this.history.moves, trail: this.history.trail, seconds: Math.round(this.seconds) });
  }

  rows() {
    const s = this.state;
    return [
      ['Score', String(this.score()), s.won ? 'plus' : ''],
      ...(this.mode !== 'lesson' ? [['Time', clock(this.seconds)]] : []),
      ['Moves', String(this.actions)],
      ...(s.won ? [] : [['Runs off', `${runsOff(s)} of 8`], ['Still face down', String(facedown(s))]])
    ];
  }

  why(won) {
    return explainGame({ state: this.state, seconds: this.seconds, actions: this.actions, undos: this.undos, won, winnable: this.deal?.winnable, random: this.deal?.random, timed: this.mode === 'play' });
  }

  async showWin() {
    this.phase = 'won';
    this.tick();
    this.running = false;
    this.app.actions.hide();
    this.app.coach?.hideBubble();
    this.updateHud();
    this.record(true);
    this.app.sound.play('win');
    announce('You win!');
    if (!this.fast) await cascade(this.table, this.state, this.view.L.region);
    this.check();
    const s = this.state;
    const stats = loadSave().stats;
    const n = s.options.suits;
    const extra = this.mode === 'play' ? [['Wins in a row', String(stats[`streak${n}`] ?? 0)], [`Your fastest (${suitsLabel(n)})`, clock(stats[`fastTime${n}`] ?? this.seconds)]] : [];
    const what = await showResult(this.app, {
      title: 'You won!', sub: this.mode === 'play' ? `${this.deal?.seed ? `Deal ${this.deal.seed}, ` : ''}${suitsLabel(n)}: all eight runs off in ${clock(this.seconds)}.` : 'All eight runs off.',
      rows: [...this.rows(), ...extra], why: this.why(true), next: this.mode === 'lesson' ? 'Next' : 'New deal',
      sheet: this.mode === 'play' ? () => this.app.openSheet() : null
    });
    this.app.onHide = null;
    if (what === 'hidden') throw new Stopped();
  }

  /** New deal mid-game: give this one up (a game lost), or keep playing */
  async confirmNew() {
    const s = this.state;
    if (this.raceInfo) return this.confirmGiveUp();
    if (!s.moves || this.mode !== 'play') return true;
    this.tick();
    this.running = false;
    this.app.actions.hide();
    let keep = false;
    const what = await showResult(this.app, {
      title: 'Give up this deal?', sub: 'It counts as a game lost in your stats.',
      rows: this.rows(), why: this.why(false), next: 'New deal',
      extra: h('div', { class: 'row end keep-row' }, h('button', { class: 'chip-btn', 'data-keep': '', onclick: () => { keep = true; this.app.onHide?.(); } }, 'Keep playing'))
    });
    this.app.onHide = null;
    if (what === 'hidden' && !keep) throw new Stopped();
    if (keep) { this.buttonSig = null; this.startClock(); return false; }
    this.record(false);
    return true;
  }

  /** New deal in a race: give it up (it goes on the board as given up), or keep racing. The clock runs on. */
  async confirmGiveUp() {
    this.app.actions.hide();
    let keep = false;
    const what = await showResult(this.app, {
      title: 'Give up this race?', sub: 'It goes on the board as given up, with your score so far. The clock keeps running while you decide.',
      rows: this.rows(), next: 'Give up',
      extra: h('div', { class: 'row end keep-row' }, h('button', { class: 'chip-btn', 'data-keep': '', onclick: () => { keep = true; this.app.onHide?.(); } }, 'Keep racing'))
    });
    this.app.onHide = null;
    if (what === 'hidden' && !keep) throw new Stopped();
    if (keep) { this.buttonSig = null; return false; }
    return true;
  }

  /** A race won: the cascade, and the race card takes over */
  async raceWin() {
    this.phase = 'won';
    this.tick();
    this.running = false;
    this.app.actions.hide();
    this.app.coach?.hideBubble();
    this.updateHud();
    this.app.sound.play('win');
    announce('You win!');
    if (!this.fast) await cascade(this.table, this.state, this.view.L.region);
    this.check();
  }

  sheet() {
    const recent = recentGames();
    const stats = loadSave().stats;
    const rows = recent.map((g) => [new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), `${g.n}${g.r ? '*' : ''}`, suitsLabel(g.d), g.w ? 'won' : `${Math.round(g.up / 13)}/8`, String(g.s), clock(g.t), String(g.m)]);
    return {
      title: 'Your games', sub: `The last ${RECENT}, newest first`,
      body: h('div', {},
        sheetBox({ columns: ['Deal', 'Suits', 'Runs', 'Score', 'Time', 'Moves'], rows: rows.length ? rows : [['No games yet', '', '', '', '', '', '']],
          note: [1, 2, 4].map((n) => `${suitsLabel(n)[0].toUpperCase()}${suitsLabel(n).slice(1)}: ${stats[`wins${n}`] ?? 0} won of ${stats[`games${n}`] ?? 0}.`).join(' ') + ' * a random deal.' }))
    };
  }

  // --- for Pip and the play scripts ---

  /** What Pip keeps clear of: the cards a hint or a lesson lights, every face-up card a little, the stock, and the score line */
  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const pad = (r, weight) => ({ left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6, weight });
    const lit = new Set(t.glowing ?? []);
    const rects = [];
    for (const c of lit) rects.push(pad(t.cardRect(c), 5));
    s.tab.forEach((col, i) => { for (let k = s.down[i]; k < col.length; k++) if (!lit.has(col[k])) rects.push(pad(t.cardRect(col[k]), 0.6)); });
    rects.push(pad(this.view.slotRect('stock'), 0.6));
    const box = (el, weight) => { if (!el || el.hidden) return; const r = el.getBoundingClientRect(); if (r.width) rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight }); };
    box(this.hud, 0.2);
    return rects;
  }

  /** The zoom button frames the columns */
  zoomPoints() {
    const L = this.view.L;
    const s = this.state;
    let bottom = L.colTop + CARD_H;
    if (s) for (let i = 0; i < COLS; i++) { const p = this.view.columnPoses(s, i); if (p.length) bottom = Math.max(bottom, p[p.length - 1].pos.z + CARD_H / 2); }
    return [[L.region.x0, L.colTop - CARD_H / 2], [L.region.x1, L.colTop - CARD_H / 2], [L.region.x0, bottom], [L.region.x1, bottom]]
      .map(([x, z]) => new Vector3(x, FELT_Y, z));
  }

  /** A point to press on a face-up card: its visible strip when others lie on it */
  pointFor(c) {
    const s = this.state;
    const t = this.table;
    const r = t.cardRect(c);
    for (let i = 0; i < COLS; i++) {
      const at = s.tab[i].indexOf(c);
      if (at < 0 || at === s.tab[i].length - 1) continue;
      const next = t.cardRect(s.tab[i][at + 1]);
      const strip = Math.max(4, (next.y - next.h / 2) - (r.y - r.h / 2));
      return { x: Math.round(r.x), y: Math.round(r.y - r.h / 2 + Math.min(strip, r.h) / 2), w: Math.round(r.w), h: Math.round(r.h), strip: Math.round(strip) };
    }
    return roundRect(r);
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase, myTurn: false, hand: [] };
    const mine = this.phase === 'play' && !!this.resolveAction && !this.dragging;
    const t = this.table;
    const L = this.view.L;
    const moves = mine ? legal(s) : [];
    const taps = {};
    if (mine) {
      for (const m of moves) {
        if (m.type !== 'move') continue;
        const key = `${m.src}:${m.at}`;
        if (key in taps) continue;
        const tm = this.tapMove({ src: m.src, at: m.at, cards: [m.card] });
        taps[key] = tm?.dst ?? null;
      }
    }
    return {
      phase: this.phase, turn: s.moves, myTurn: mine, hand: [], legal: moves, taps, suits: s.options.suits,
      cols: s.tab.map((col, i) => ({ down: s.down[i], run: runStart(s, i), cards: col.slice(s.down[i]).map((c) => ({ c, rank: rankOf(c), suit: suitIn(c, s.options.suits), ...this.pointFor(c) })), slot: roundRect(this.view.slotRect(`t${i}`)) })),
      stock: { count: s.stock.length, rect: roundRect(s.stock.length ? t.cardRect(s.stock[s.stock.length - 1]) : this.view.slotRect('stock')) },
      runs: runsOff(s), moves: s.moves, undos: this.undos, score: this.score(), seconds: Math.round(this.seconds), won: s.won, stuck: stuck(s),
      deal: this.deal?.seed ?? null, winnable: !!this.deal?.winnable, games: this.games, hint: this.lastHint?.move ?? null,
      want: mine && this.want ? moves.filter(this.want) : null,
      hud: this.hud ? roundRect((() => { const r = this.hud.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()) : null,
      layout: { portrait: L.portrait, cardPx: Math.round(L.cardPx), bigIndex: !!L.bigIndex, indexPx: +(L.cardPx * (L.bigIndex ? 0.3 : 0.21)).toFixed(1) }
    };
  }
}

export { sameMove, stateKey };
