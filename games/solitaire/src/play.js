// Solitaire at the table: a deal (winnable by default, from the baked list), the shuffle and the deal, then you: drag a card or a run
// onto a column or a foundation, tap a card to send it to its best place (a foundation first), tap the stock to draw. Unlimited undo,
// a hint from the solver (in the worker), auto-complete once every card is face up, and the win's cascade. The game saves after every
// move, so a reload resumes it. Lessons run the same controller with a stacked deal and the hooks beforeHuman, vet and afterEvents.

import { Vector3 } from 'three';
import { Controller, Stopped } from '@card/shared/game/controller.js';
import { solverHost } from '@card/shared/patience/solver.js';
import { History, UNDO } from '@card/shared/patience/history.js';
import { Drag } from '@card/shared/patience/drag.js';
import { autoComplete } from '@card/shared/patience/auto.js';
import { recordGame, recentGames, RECENT } from '@card/shared/patience/stats.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { loadSettings, ruleSettings, saveMatch, loadSave, speedScale } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { cardText } from '@card/shared/cards/ids.js';
import { FELT_Y, CARD_H } from '@card/shared/table/layout.js';
import {
  create, apply, legal, check, canAutoComplete, autoMove, stuck, timeScore, describe, movingCards, onFoundations, foundationFor,
  fitsColumn, recyclesLeft, facedown
} from './rules/klondike.js';
import { heuristic, hintText, stateKey } from './heuristic.js';
import { solitaireView } from './view.js';
import { pressOnTable, bestPlace } from '@card/shared/patience/input.js';
import { cascade, skipCascade } from './flourish.js';
import { explainGame, clock } from './explain.js';

const ALL = Array.from({ length: 52 }, (_, i) => i);

const roundRect = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
const sameMove = (a, b) => a && b && a.type === b.type && (a.src ?? null) === (b.src ?? null) && (a.dst ?? null) === (b.dst ?? null) && (a.at ?? null) === (b.at ?? null);

export class SolitaireGame extends Controller {
  /** options: { mode ('play' | 'lesson' | 'race'), seed (a deal number), rules (overrides), resume (a saved game), buttons (lessons: which buttons show) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.options = { draw: Number(rules.draw) === 3 ? 3 : 1, passes: Number(rules.passes) || 0 };
    this.random = rules.deals === 'random';
    this.saved = options.resume ?? null;
    this.forcedSeed = this.seed ? Number(this.seed) || null : null;
    this.rng = this.seed ? seededRng(`klondike-${this.seed}`) : cryptoRng();
    this.buttons = options.buttons ?? ['auto', 'undo', 'hint', 'new'];
    this.view = solitaireView(app);
    this.state = null;
    this.deal = null;
    this.history = new History();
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
    this.raceInfo = null; // racing in a room: { no, seed, options, label, beginAt, now(), hints, trail, onMove(trail, state) }
    this.solver = solverHost(() => import('./bots/hint.js'), () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }));
  }

  /** Listeners, the score line and the clock: once, from the first hand (lessons call playHand without run) */
  setup() {
    if (this.ready) return;
    this.ready = true;
    this.view.install();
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
    this.buttons = r.hints ? ['auto', 'undo', 'hint', 'new'] : ['auto', 'undo', 'new'];
    this.buttonSig = null;
    this.setup();
    const outcome = await this.playHand({ seed: r.seed, trail: r.trail });
    this.check();
    // The race's clock stops here, for a win or giving up
    this.tick();
    this.running = false;
    this.updateHud();
    if (outcome === 'abort') return { aborted: true };
    const out = { won: outcome === 'won', trail: this.history.trail.slice(), score: this.score() };
    // The result goes to the room now, before the cascade: the server's clock stops when it gets it
    r.onEnd?.(out);
    if (outcome === 'won') await this.raceWin();
    return out;
  }

  /** The deal for the next game: the URL's deal number first, then a winnable one (or a random one, as Settings say) */
  async chooseDeal() {
    const { pickDeal, isWinnable } = await import('./bots/deals.js');
    const { draw, passes } = this.options;
    if (this.forcedSeed) {
      const seed = this.forcedSeed;
      this.forcedSeed = null;
      return { seed, winnable: isWinnable(seed, draw, passes), random: !isWinnable(seed, draw, passes) };
    }
    const recent = (loadSave().stats.recent ?? []).filter((g) => g.d === draw).map((g) => g.n);
    const d = pickDeal({ draw, passes, random: this.random, recent, rng: this.rng });
    return { seed: d.seed, winnable: d.winnable, random: !d.winnable };
  }

  /**
   * One game, from the shuffle to the win or giving up: 'won' | 'new'. `deck` stacks it (lessons, tests) and `prepare(state)` may set up
   * a position; `resume` is a saved game; `trail` the moves so far in a race (undos included).
   */
  async playHand({ deck = null, prepare = null, seed = null, resume = null, trail = null } = {}) {
    this.setup();
    const t = this.table;
    this.phase = 'deal';
    this.plan = null;
    this.lastHint = null;
    this.history.clear();
    let state;
    if (resume) {
      this.options = { ...resume.options };
      this.deal = { seed: resume.seed, winnable: resume.winnable, random: resume.random };
      state = create(this.options, null, { seed: resume.seed });
      for (const m of resume.moves) {
        const r = apply(state, m);
        if (r.error) break;
        this.history.push(state, m);
        state = r.state;
      }
      this.seconds = resume.seconds ?? 0;
    } else {
      this.deal = deck ? { seed: null, winnable: false, random: false, stacked: true } : seed !== null ? { seed, winnable: false, random: false } : await this.chooseDeal();
      this.check();
      state = create(this.options, this.rng, { deck, seed: this.deal.seed });
      prepare?.(state);
      this.seconds = 0;
      for (const m of trail ?? []) {
        if (m === UNDO) { state = this.history.undo() ?? state; continue; }
        const r = apply(state, m);
        if (r.error) break;
        this.history.push(state, m);
        state = r.state;
      }
    }
    this.state = state;
    this.running = false;
    this.view.marks(state);
    this.updateHud();
    this.app.actions.hide();
    t.glow([]);
    t.reset(ALL);
    if (resume || trail?.length) {
      await this.view.sync(state, { instant: true });
    } else {
      if (this.mode !== 'lesson') await t.shuffle(ALL, this.rng);
      this.check();
      await this.dealAnimation(state);
    }
    this.check();
    if (resume || this.raceInfo) this.startClock();
    return this.loop();
  }

  /** The cards fly from the deck to their places: the columns row by row, as dealt at a table, then the rest */
  async dealAnimation(state) {
    const order = [];
    const longest = Math.max(...state.tab.map((c) => c.length));
    for (let r = 0; r < longest; r++) for (let c = 0; c < 7; c++) if (state.tab[c][r] !== undefined) order.push(state.tab[c][r]);
    const fast = this.fast;
    const k = speedScale();
    const gap = fast ? 0.002 : 0.045 * k;
    if (!fast) order.forEach((_, k) => this.app.sound.play('select', k * gap * 1.1));
    await this.view.sync(state, { moving: order, order, duration: fast ? 0.05 : 0.3 * k, stagger: gap, lift: 0.02 });
    this.check();
    const rest = [...state.found.flat(), ...state.waste, ...state.stock];
    await this.view.sync(state, { moving: rest, order: rest, duration: fast ? 0.05 : 0.26 * k, stagger: fast ? 0 : 0.008 * k, lift: 0.01 });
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
        const m = this.tapMove({ stock: true });
        if (check(this.state, m)) continue;
        act = { move: m };
      }
      this.clearHint();
      if (act.cmd === 'undo') { await this.undo(); continue; }
      if (act.cmd === 'abort') return 'abort';
      if (act.cmd === 'new') { if (await this.confirmNew()) return 'new'; continue; }
      if (act.cmd === 'auto') { await this.autoComplete(); continue; }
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
    const moving = move.type === 'move' ? movingCards(before, move) : move.type === 'draw' ? r.events[0].cards : before.waste;
    if (move.type === 'move') this.app.sound.play(move.dst[0] === 'f' ? 'snap' : 'play');
    else this.app.sound.play(move.type === 'recycle' ? 'riffle' : 'select');
    announce(this.announceFor(before, move, r.events));
    this.updateHud();
    this.save();
    this.raceInfo?.onMove(this.history.trail, this.state);
    const fast = this.fast;
    const k = Math.min(1, speedScale());
    await this.view.sync(this.state, {
      moving, duration: fast ? 0.02 : (quick ? 0.13 : dragged ? 0.16 : move.type === 'recycle' ? 0.3 : 0.22) * k,
      stagger: fast ? 0 : (move.type === 'recycle' ? 0.006 : 0.025) * k, lift: dragged ? 0.004 : 0.012
    });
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
    const text = move.type === 'draw' ? `You draw ${events[0].cards.map(cardText).join(', ')}` : move.type === 'recycle' ? 'The waste turns over' : `${describe(s, move)}`;
    return `${text}${flip ? `; ${cardText(flip.card)} turns up` : ''}`;
  }

  async undo() {
    if (!this.history.length) return;
    const before = this.state;
    this.state = this.history.undo();
    this.view.marks(this.state);
    this.app.sound.play('select');
    this.updateHud();
    this.save();
    this.raceInfo?.onMove(this.history.trail, this.state);
    const moved = ALL.filter((c) => {
      const a = this.view.poses(before).get(c), b = this.view.poses(this.state).get(c);
      return a && b && a.pos.distanceToSquared(b.pos) > 1e-8;
    });
    await this.view.sync(this.state, { moving: moved, duration: this.fast ? 0.02 : 0.2, stagger: this.fast ? 0 : 0.01 });
  }

  /** Every card face up: the rest go up by themselves, lowest first */
  async autoComplete() {
    this.app.actions.hide();
    await autoComplete(this, (s) => (s.won ? null : autoMove(s)));
  }

  // --- input on the table ---

  /** What's under a screen point that the player can take hold of: { cards, src, at } or { stock: true }, or null */
  /** The shared gesture hook: a press on a card or the stock is a tap or a drag (input.js) */
  onTablePress(x, y, e) {
    return pressOnTable(this, x, y, e);
  }

  hit(x, y) {
    if (this.phase === 'won') return null;
    const s = this.state;
    if (!s) return null;
    // While the last move's cards are still landing, the stock still takes taps (quick draws), kept for when they land
    if (!this.resolveAction) return this.phase === 'play' && this.onStock(x, y) ? { stock: true, early: true } : null;
    const t = this.table;
    const candidates = [];
    s.tab.forEach((col, i) => { for (let k = s.down[i]; k < col.length; k++) candidates.push(col[k]); });
    if (s.waste.length) candidates.push(s.waste[s.waste.length - 1]);
    s.found.forEach((f) => { if (f.length) candidates.push(f[f.length - 1]); });
    if (s.stock.length) candidates.push(s.stock[s.stock.length - 1]);
    const c = t.cardAt(x, y, candidates);
    if (c !== null) {
      if (s.stock.includes(c)) return { stock: true };
      if (s.waste.includes(c)) return { cards: [s.waste[s.waste.length - 1]], src: 'w' };
      for (let k = 0; k < 4; k++) if (s.found[k][s.found[k].length - 1] === c) return { cards: [c], src: `f${k}` };
      for (let i = 0; i < 7; i++) {
        const at = s.tab[i].indexOf(c);
        if (at >= 0) return { cards: s.tab[i].slice(at), src: `t${i}`, at };
      }
    }
    if (!s.stock.length) {
      const r = this.view.slotRect('stock');
      if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2) return { stock: true };
    }
    return null;
  }

  /** Is a screen point on the stock (its top card, or its place when it's empty)? */
  onStock(x, y) {
    const s = this.state;
    const r = s.stock.length ? this.table.cardRect(s.stock[s.stock.length - 1]) : this.view.slotRect('stock');
    return Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2;
  }

  /** The moves for the cards held: legal moves from that source and index */
  movesFor(hit) {
    return legal(this.state).filter((m) => m.type === 'move' && m.src === hit.src && (m.at ?? null) === (hit.at ?? null));
  }

  /** A tap's move: the stock draws (or turns over); a card goes to a foundation if it can, else the best column for it */
  tapMove(hit) {
    const s = this.state;
    if (hit.stock) return s.stock.length ? { type: 'draw' } : { type: 'recycle' };
    // A card on a foundation comes down only when dragged: a tap there is more likely a slip
    if (hit.src?.[0] === 'f') return null;
    // A foundation first, then a column with cards before an empty one (a king moving from one empty place to another gains nothing)
    const fromBottom = hit.src?.[0] === 't' && hit.at === 0;
    return bestPlace(this.movesFor(hit), (m) => (m.dst[0] === 'f' ? 0 : s.tab[Number(m.dst.slice(1))].length ? 1 : fromBottom ? Infinity : 2));
  }

  tap(hit) {
    if (!this.resolveAction) {
      if (hit.early && this.phase === 'play' && !this.queued) this.queued = { stockTap: true };
      return;
    }
    const move = this.tapMove(hit);
    if (!move) {
      this.app.sound.play('pass');
      const c = hit.cards?.[0];
      if (c !== undefined) { toast(`The ${cardText(c)} has nowhere to go${hit.cards.length > 1 ? ' with the cards on it' : ''}.`, 1.8); this.shake(hit.cards); }
      return;
    }
    const why = check(this.state, move);
    if (why) { this.app.sound.play('pass'); toast(why); return; }
    this.act({ move });
  }

  /** A little side-to-side for cards that can't go anywhere */
  shake(cards) {
    const deck = this.table.deck;
    for (const c of cards) {
      const p = deck.pose(c);
      const home = p.pos.clone();
      const to = (dx) => ({ pos: home.clone().setX(home.x + dx), quat: p.quat });
      deck.move(c, to(0.004), { duration: 0.05, lift: 0 })
        .then(() => deck.move(c, to(-0.004), { duration: 0.08, lift: 0 }))
        .then(() => deck.move(c, { pos: home, quat: p.quat }, { duration: 0.05, lift: 0 }));
    }
  }

  dragStart(hit, x, y) {
    if (!this.resolveAction || !hit.cards?.length) return false;
    this.dragging = new Drag(this.view, hit, x, y, this.movesFor(hit));
    this.table.glow(this.dragging.moves.map((m) => this.destCard(m)).filter((c) => c !== null), 0.35);
    this.view.marks(this.state, { glow: this.dragging.moves.filter((m) => this.destCard(m) === null).map((m) => m.dst) });
    this.app.sound.play('select');
    return true;
  }

  /** The card a move lands on (a column's top, a foundation's top), or null for an empty place */
  destCard(m) {
    const i = Number(m.dst.slice(1));
    const pile = m.dst[0] === 'f' ? this.state.found[i] : this.state.tab[i];
    return pile.length ? pile[pile.length - 1] : null;
  }

  dragMove(x, y) {
    this.dragging?.move(x, y);
  }

  /** Drops on the nearest legal place to where the card is, if it's close enough; else the cards go back */
  dragEnd() {
    const d = this.dragging;
    this.dragging = null;
    if (!d) return;
    this.table.glow([]);
    this.view.marks(this.state);
    const best = d.drop((m) => {
      const land = this.view.landing(this.state, m.dst);
      const i = Number(m.dst.slice(1));
      return m.dst[0] === 't' && this.state.tab[i].length ? { x: land.x, z: land.z, top: this.view.L.cols[i].z } : { x: land.x, z: land.z };
    });
    if (best) { this.act({ move: best, dragged: true }); return; }
    if (d.at && d.moves.length === 0) toast(`The ${cardText(d.hit.cards[0])} has nowhere to go.`, 1.6);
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
      const s = this.state;
      const m = s.stock.length ? { type: 'draw' } : { type: 'recycle' };
      if (!check(s, m)) this.act({ move: m });
    }
  }

  onRelayout() {
    if (!this.state || this.phase === 'deal' || this.phase === 'won') return;
    if (this.dragging) this.dragCancel();
    this.view.marks(this.state);
    this.view.sync(this.state, { duration: 0.35 });
    this.updateHud();
  }

  // --- the buttons, the score line and the clock ---

  showButtons() {
    const s = this.state;
    const list = [];
    if (canAutoComplete(s) && this.buttons.includes('auto')) list.push({ id: 'auto', label: 'Finish', kind: 'primary', key: 'a', onClick: () => this.command('auto') });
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
    // A race runs on the server's clock, from your Start, through pauses
    if (this.raceInfo) { this.seconds = Math.max(0, (this.raceInfo.now() - this.raceInfo.beginAt) / 1000); this.updateHud(); return; }
    const now = performance.now();
    if (this.app.screen === 'playing' && !this.paused && document.visibilityState !== 'hidden') this.seconds += (now - this.lastTick) / 1000;
    this.lastTick = now;
    this.updateHud();
  }

  score() {
    return timeScore(this.state.points, this.seconds, this.state.won).total;
  }

  updateHud() {
    if (!this.hud || !this.state) return;
    const s = this.state;
    const deal = this.raceInfo ? this.raceInfo.label : this.deal?.seed ? `Deal ${this.deal.seed}${this.deal.random ? ' (random)' : ''}` : this.mode === 'lesson' ? 'Lesson' : '';
    // In a race an undo counts as a move
    const moves = this.raceInfo ? this.history.trail.length : s.moves;
    const parts = this.mode === 'lesson'
      ? [['Moves', moves]]
      : [['Score', this.score()], ['Time', clock(this.seconds)], ['Moves', moves]];
    const passes = s.options.passes ? [['Passes', `${Math.min(s.pass, s.options.passes)}/${s.options.passes}`]] : [];
    this.hud.replaceChildren(
      ...[...parts, ...passes].map(([k, v]) => h('span', { class: 'cell' }, h('small', {}, k), h('b', {}, String(v)))),
      h('span', { class: 'deal' }, `${deal}${deal ? ' · ' : ''}draw ${s.options.draw}`));
  }

  // --- hints ---

  /** The plan's move for this state, if the player is still on it */
  planned(s) {
    return this.plan?.get(stateKey(s)) ?? null;
  }

  /** Asks the solver (in the worker) about a state; remembers the plan if it finds a win */
  async solveFor(s) {
    const res = await this.solver.solve(s);
    if (res?.plan) {
      const { planSteps } = await import('./bots/hint.js');
      this.plan = planSteps(s, res.plan);
    }
    return res;
  }

  /** With hints on, the solver looks ahead while you think, so Pip's ? answers at once */
  scheduleBackground() {
    clearTimeout(this.backgroundTimer);
    if (!(this.raceInfo ? this.raceInfo.hints : loadSettings().hints && this.mode === 'play') || !this.state || this.planned(this.state)) return;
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
      else this.view.marks(s, { glow: ['stock'] });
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
      show: () => { this.lastHint = { move, key: stateKey(s) }; if (move.type === 'move') this.table.glow([...movingCards(s, move), ...[this.destCard(move)].filter((c) => c !== null)]); },
      hide: () => { this.table.glow([]); }
    };
  }

  // --- results ---

  /** Records a finished game in the stats (per draw mode) and the recent list */
  record(won) {
    if (this.mode !== 'play') return;
    const s = this.state;
    recordGame(s.options.draw, { won, score: this.score(), seconds: this.seconds, moves: s.moves, deal: this.deal?.seed ?? 0, random: this.deal?.random, home: onFoundations(s) });
    saveMatch(null);
  }

  save() {
    if (this.mode !== 'play' || !this.state || !this.deal?.seed) return;
    if (this.state.won || !this.history.moves.length) { saveMatch(null); return; }
    saveMatch({ kind: 'klondike', options: this.options, seed: this.deal.seed, winnable: this.deal.winnable, random: this.deal.random, moves: this.history.moves, seconds: Math.round(this.seconds) });
  }

  rows() {
    const s = this.state;
    const ts = timeScore(s.points, this.seconds, s.won);
    return [
      ['Score', String(ts.total), s.won ? 'plus' : ''],
      ...(this.mode !== 'lesson' ? [['Time', clock(this.seconds)]] : []),
      ['Moves', String(s.moves)],
      ...(s.won ? [] : [['On the foundations', `${onFoundations(s)} of 52`], ['Still face down', String(facedown(s))]])
    ];
  }

  why(won) {
    return explainGame({ state: this.state, seconds: this.seconds, won, winnable: this.deal?.winnable, random: this.deal?.random, timed: this.mode === 'play' });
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
    const d = s.options.draw;
    const extra = this.mode === 'play' ? [['Wins in a row', String(stats[`streak${d}`] ?? 0)], [`Your fastest (draw ${d})`, clock(stats[`fastTime${d}`] ?? this.seconds)]] : [];
    const what = await showResult(this.app, {
      title: 'You won!', sub: this.mode === 'play' ? `${this.deal?.seed ? `Deal ${this.deal.seed}, ` : ''}draw ${d}: all 52 cards home in ${clock(this.seconds)}.` : 'All 52 cards home.',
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
    // A deal not yet touched just goes: no game lost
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
    const rows = recent.map((g) => [new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), `${g.n}${g.r ? '*' : ''}`, `draw ${g.d}`, g.w ? 'won' : `${g.up}/52`, String(g.s), clock(g.t), String(g.m)]);
    return {
      title: 'Your games', sub: `The last ${RECENT}, newest first`,
      body: h('div', {},
        sheetBox({ columns: ['Deal', 'Draw', 'Result', 'Score', 'Time', 'Moves'], rows: rows.length ? rows : [['No games yet', '', '', '', '', '', '']],
          note: `Draw 1: ${stats.wins1 ?? 0} won of ${stats.games1 ?? 0}. Draw 3: ${stats.wins3 ?? 0} won of ${stats.games3 ?? 0}. * a random deal.` }))
    };
  }

  // --- for Pip and the play scripts ---

  /** What Pip keeps clear of: the cards a hint or a lesson lights, every face-up card a little, and the buttons */
  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const pad = (r, weight) => ({ left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6, weight });
    const lit = new Set(t.glowing ?? []);
    const rects = [];
    for (const c of lit) rects.push(pad(t.cardRect(c), 5));
    s.tab.forEach((col, i) => { for (let k = s.down[i]; k < col.length; k++) if (!lit.has(col[k])) rects.push(pad(t.cardRect(col[k]), 0.6)); });
    for (const name of ['stock', 'f0', 'f1', 'f2', 'f3']) rects.push(pad(this.view.slotRect(name), 0.6));
    const box = (el, weight) => { if (!el || el.hidden) return; const r = el.getBoundingClientRect(); if (r.width) rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight }); };
    // The score line too: with nothing else in the way Pip took the first free corner, over the score (the coach keeps off the action
    // bar and the corner buttons itself)
    box(this.hud, 0.2);
    return rects;
  }

  /** The zoom button frames the columns */
  zoomPoints() {
    const L = this.view.L;
    const s = this.state;
    let bottom = L.colTop + CARD_H;
    if (s) for (let i = 0; i < 7; i++) { const p = this.view.columnPoses(s, i); if (p.length) bottom = Math.max(bottom, p[p.length - 1].pos.z + CARD_H / 2); }
    return [[L.region.x0, L.colTop - CARD_H / 2], [L.region.x1, L.colTop - CARD_H / 2], [L.region.x0, bottom], [L.region.x1, bottom]]
      .map(([x, z]) => new Vector3(x, FELT_Y, z));
  }

  /** A point to press on a face-up card: its visible strip when others lie on it */
  pointFor(c) {
    const s = this.state;
    const t = this.table;
    const r = t.cardRect(c);
    for (let i = 0; i < 7; i++) {
      const at = s.tab[i].indexOf(c);
      if (at < 0 || at === s.tab[i].length - 1) continue;
      const next = t.cardRect(s.tab[i][at + 1]);
      const strip = Math.max(4, (next.y - next.h / 2) - (r.y - r.h / 2));
      return { x: Math.round(r.x), y: Math.round(r.y - r.h / 2 + Math.min(strip, r.h) / 2), w: Math.round(r.w), h: Math.round(r.h) };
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
      const sources = new Set(moves.filter((m) => m.type === 'move').map((m) => `${m.src}:${m.at ?? ''}`));
      for (const key of sources) {
        const [src, at] = key.split(':');
        const m = this.tapMove({ src, at: at === '' ? undefined : Number(at), cards: [0] });
        if (m) taps[key] = m.dst;
      }
    }
    return {
      phase: this.phase, turn: s.moves, myTurn: mine, hand: [], legal: moves, taps,
      cols: s.tab.map((col, i) => ({ down: s.down[i], cards: col.slice(s.down[i]).map((c) => ({ c, ...this.pointFor(c) })), slot: roundRect(this.view.slotRect(`t${i}`)) })),
      stock: { count: s.stock.length, rect: roundRect(s.stock.length ? t.cardRect(s.stock[s.stock.length - 1]) : this.view.slotRect('stock')) },
      waste: s.waste.slice(-3).map((c) => ({ c, ...roundRect(t.cardRect(c)) })), wasteCount: s.waste.length,
      found: s.found.map((f, k) => ({ top: f.length ? f[f.length - 1] : null, count: f.length, rect: roundRect(f.length ? t.cardRect(f[f.length - 1]) : this.view.slotRect(`f${k}`)) })),
      draw: s.options.draw, passes: s.options.passes, pass: s.pass, recyclesLeft: Number.isFinite(recyclesLeft(s)) ? recyclesLeft(s) : -1,
      moves: s.moves, points: s.points, score: this.score(), seconds: Math.round(this.seconds), won: s.won, auto: canAutoComplete(s), stuck: stuck(s),
      deal: this.deal?.seed ?? null, winnable: !!this.deal?.winnable, games: this.games, hint: this.lastHint?.move ?? null,
      want: mine && this.want ? moves.filter(this.want) : null,
      hud: this.hud ? roundRect((() => { const r = this.hud.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()) : null,
      layout: { portrait: L.portrait, cardPx: Math.round(L.cardPx) }
    };
  }
}

export { sameMove, stateKey, fitsColumn, foundationFor };
