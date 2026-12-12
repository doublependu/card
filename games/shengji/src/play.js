// Shengji at the table: the match (levels from 2, saved after each hand), each hand's paced deal with trumps declared during it, the
// kitty and the burial, the 25 tricks, the result card and the score sheet. You sit South with a robot partner North (a notch better
// on Easy and Normal). Play goes anticlockwise: seat 1 (East, on your right) plays after you, then North, then West. Lessons run this
// same controller with stacked deals, hands started part-way and scripted robots.
//
// In a room (shared/src/net/room-page.js, the rules' side in room.js) the same drawing runs from this page's masked state: `me` is your
// seat there (-1 watching), the match is the room's, and the deal runs on the room's clock. The deal's ruling holds every hand at once,
// and card k leaves the deck at the deal's server time + pace.dealTime(k), on every page alike; your Declare buttons light for the
// cards that have reached you, and a declaration that comes in first deals the cards up to it.

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng, randomInt } from '@card/shared/rules/deck.js';
import { cardText, SUITS, SUIT_NAMES } from '@card/shared/cards/ids.js';
import { loadSettings, ruleSettings, bumpStats, saveMatch, speedScale } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown, MARK } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import {
  ALL, create, apply, view, legal, check, setup, dealTo, declareOptions, declarationOf, currentDeclaration, teamOf, partnerOf, ctxOf, KITTY,
  playChoices, buryChoices, levelName
} from './rules/shengji.js';
import { isTrump, keyOf, byKey, pointsIn, pointsOf, cardsText, className, trumpText, levelText, sortKey } from './rules/cards.js';
import { classify, describe, followError, followable, winningPlay, kindWords } from './rules/combos.js';
import { newMatch, levelFor, settle, band, bandText } from './rules/levels.js';
import { decide, chooseDeclare, chooseBury } from './bots/decide.js';
import { explainHand } from './explain.js';

/** Pip's level for hints: no slips, every card remembered */
const COACH_LEVEL = { mistakes: 0, memory: 1, search: 0 };
const portrait = (t) => t.stage.height > t.stage.width * 1.05;
const NAMES = ['South', 'East', 'North', 'West'];

/** The sort keys read the hand's trumps from here (the hand sorts with them) */
export const sortCtx = { ctx: null };
export const sortKeys = {
  rank: (c) => sortKey(c, sortCtx.ctx),
  suit: (c) => sortKey(c, null)
};

/** What the camera frames: the trick spots, the piles and the kitty (and the seats' fans in landscape) */
export function shengjiFit(table) {
  // On an upright phone the other seats sit in the band across the top: the camera frames only the middle (the trick, piles, kitty)
  const pts = portrait(table) ? [new Vector3(0, FELT_Y, 0)] : table.defaultFitPoints();
  for (const p of table.sjExtra ?? []) pts.push(p);
  return pts;
}

export class ShengjiGame extends Controller {
  /**
   * options: { mode, seed, rules (overrides), match (a saved match to resume) }; in a room also page (the room page) and pace (room.js's
   * dealTime and closeTime)
   */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.options = { levels: rules.levels ?? 'free', simpleA: !!rules.simpleA, short: !!rules.short };
    this.rng = this.seed ? seededRng(`shengji-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(4, this.seed ? seededRng(`seats-${this.seed}`) : null);
    this.me = 0; // your seat (in a room, -1 when you watch)
    this.page = options.page ?? null;
    this.pace = options.pace ?? null;
    this.cancelled = false;
    this.roomNames = null;
    if (this.page) Object.defineProperty(this, 'match', { get: () => this.page.net.match });
    else {
      this.match = options.match ?? newMatch(this.options);
      if (!options.match) this.match.first = randomInt(this.rng, 4);
    }
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.waiting = false;
    this.resolveHuman = null;
    this.moves = 0;
    this.redeals = 0;
    this.ui = null;
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.duringDeal = null; // lessons: (state) => a promise to wait on, or null: called as each card is dealt
    this.want = null; // lessons: (state) => the move Pip asks for (the lesson walker tries it first)
    this.hud = h('div', { class: 'sj-hud', hidden: true, role: 'status' });
    this.banner = h('div', { class: 'sj-banner', hidden: true, 'aria-hidden': 'true' });
    app.ui.append(this.hud, this.banner);
    this.place = () => { this.relayoutIfTurned(); this.placeUi(); };
    app.stage.onCamera.add(this.place);
    app.stage.onResize.add(this.place);
    this.table.sjExtra = [];
    this.moving = new Set(); // table cards still flying to their place
    // The action bar keeps above the HUD when the HUD sits beside your hand (and the bar isn't to its right)
    this.hudBeside = false;
    this.avoidHud = () => {
      const hud = this.hud, bar = this.app.actions;
      if (!this.hudBeside || hud.hidden) return Infinity;
      const r = hud.getBoundingClientRect(), a = bar.el.getBoundingClientRect();
      return a.width && a.left > r.right + 4 ? Infinity : r.top - 4;
    };
    app.actions.avoid.add(this.avoidHud);
  }

  onLeave() {
    this.resolveHuman?.(null);
    this.host.dispose();
    this.hud.remove();
    this.banner.remove();
    this.app.actions.avoid.delete(this.avoidHud);
    this.app.actions.el.style.maxWidth = '';
    this.app.stage.onCamera.delete(this.place);
    this.app.stage.onResize.delete(this.place);
    this.stopDealClock();
    this.table.sjExtra = [];
    sortCtx.ctx = null;
    const t = this.table;
    t.hand.tapToPlay = false;
    t.hand.onTap = null;
    t.hand.onSelect = null;
    t.hand.onDoubleTap = null;
    t.hand.setEnabled(false);
    for (let c = 0; c < 108; c++) t.deck.set(c, { mark: 0, dim: 0 });
  }

  name(seat) { return seat === this.me ? 'You' : this.roomNames ? this.roomNames[seat] : this.robots[seat].name; }
  names() { return [0, 1, 2, 3].map((s) => this.name(s)); }
  /** Your team (in a room you watch, the team at the bottom of the table) */
  myTeam() { return teamOf(this.me >= 0 ? this.me : Math.max(0, this.table.seating.me)); }

  /** Your declarations now; in a room, from the cards that have reached you (the masked state holds all 25 from the start) */
  declareChoices(state) {
    if (this.me < 0) return [];
    return declareOptions(this.page && state.phase === 'deal' ? { ...state, hands: { [this.me]: this.dealtHand(state) } } : state, this.me);
  }

  /** Your cards dealt so far (in a room, as the clock deals them) */
  dealtHand(state) {
    const all = state.hands[this.me] ?? [];
    return this.page && state.phase === 'deal' ? all.slice(0, this.dealtCount?.[this.me] ?? 0) : all;
  }

  // --- the match ---

  async run() {
    this.setupSeats();
    while (!this.match.over) {
      const s = await this.playHand();
      this.check();
      if (s.redeal) { this.redeals++; toast('Nobody declared trumps: the cards are dealt again.', 2.6); await this.wait(1.2); continue; }
      const row = this.settleHand(s);
      if (this.mode === 'play') saveMatch(this.match.over ? null : { options: this.options, match: this.match });
      await this.showHandResult(s, row);
      this.check();
    }
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== 4) t.setSeats(4, { direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', role: '', tag: s === 2 ? 'partner' : '', out: false, winner: false, acting: false }));
  }

  /** One hand from the shuffle to the last trick. Lessons: `deck` stacks the deal; `start` begins part-way (see rules setup()). */
  async playHand({ deck = null, start = null, prepare = null } = {}) {
    const t = this.table;
    const m = this.match;
    this.phase = 'deal';
    const level = start?.level ?? levelFor(m);
    const first = start ? start.starter : m.starter < 0 ? (m.first + m.hands.length + this.redeals) % 4 : m.starter;
    let state = start ? setup(this.options, start) : create(this.options, this.rng, { deck, first, level, starter: m.starter });
    prepare?.(state);
    this.state = state;
    this.declared = new Map(); // seat → cards shown on the table in the deal
    this.trickCards = [];
    this.pileCount = [0, 0];
    this.inFlight = new Map();
    this.wasTall = portrait(t);
    sortCtx.ctx = state.trump !== null && state.phase !== 'deal' ? ctxOf(state) : { level, trump: -1 };
    t.hand.setSort(t.hand.sort);
    t.hand.reserve(start ? Math.max(...state.hands.map((x) => x.length)) : 25);
    this.setupSeats();
    t.plates.clearNotes();
    this.setExtra();
    this.updateHud();
    if (start) {
      await this.layStart(state);
    } else {
      await t.shuffle(ALL, this.rng);
      this.check();
      this.showBanner(`Level ${levelText(level)}`, m.starter < 0 ? 'The first to declare trumps starts' : `${this.name(m.starter)} ${m.starter === this.me ? 'start' : 'starts'}`);
      state = await this.dealPhase(state);
      this.check();
      if (state.redeal) { this.phase = 'result'; return state; }
    }
    this.markRoles();
    while (!state.over) {
      await this.gate();
      const seat = state.turn;
      t.plates.setActing(seat);
      this.phase = state.phase;
      const move = seat === this.me ? await this.humanMove(state) : await this.robotMove(seat, state);
      this.check();
      let res = apply(state, move);
      if (res.error) {
        console.warn('refused', move, res.error);
        res = apply(state, legal(state, seat)[0]);
      }
      this.moves++;
      this.state = res.state;
      await this.present(res.events, res.state);
      state = this.state;
      this.updateHud();
      if (this.afterEvents) await this.afterEvents(res.events, state);
      this.check();
    }
    t.plates.setActing(-1);
    this.phase = 'result';
    return state;
  }

  /** A lesson's hand started part-way: the hands dealt at once, trumps set */
  async layStart(state) {
    const t = this.table;
    t.reset();
    const order = [];
    const n = Math.max(...state.hands.map((x) => x.length));
    for (let r = 0; r < n; r++) for (let s = 0; s < 4; s++) if (r < state.hands[s].length) order.push([s, state.hands[s][r]]);
    const used = new Set([...order.map(([, c]) => c), ...state.kitty, ...state.buried]);
    for (const c of ALL) if (!used.has(c)) t.deck.set(c, { visible: false });
    // In the burial the kitty waits in the middle and goes to the starter after the deal
    const kitty = state.phase === 'bury' ? state.kitty : [];
    const dealt = order.filter(([, c]) => !kitty.includes(c));
    const pile = [...dealt.map(([, c]) => c), ...kitty];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k), visible: true }));
    this.applyTrumpMarks(state);
    await t.deal(dealt, { gap: this.fast ? 0.004 : 0.03 });
    this.check();
    this.showBanner(`Level ${levelText(state.level)}`, trumpText(state.trump));
    if (state.phase === 'play') this.layBuried(state, true);
    else {
      await this.wait(0.6);
      if (state.starter === this.me) await this.toHand(kitty, { stagger: this.fast ? 0 : 0.05 });
      else await t.give(state.starter, kitty, { stagger: this.fast ? 0 : 0.05 });
      this.plateNote(state.starter, this.kittyNote());
    }
  }

  // --- the deal and declaring ---

  /** The paced deal: one card at a time from the middle, with declaring live throughout. Returns the state after the close. */
  async dealPhase(state) {
    const t = this.table;
    const deck = state.deck;
    // The deck squares up in the middle in its real order (top first); the kitty is the last 8
    deck.forEach((c, k) => t.deck.set(c, { ...t.stackPose(deck.length - 1 - k), visible: true }));
    for (const c of ALL) t.deck.set(c, { dim: 0 });
    this.applyTrumpMarks(state);
    const order = [];
    for (let k = 0; k < 100; k++) order.push([dealTo(state, k), deck[k]]);
    this.humanDeclare = null;
    this.declareKey = '';
    this.dealing = true;
    // A lesson may pause the deal at a card: deal in chunks up to each pause
    const stops = this.dealStops?.(state) ?? [];
    let from = 0;
    for (const stop of [...stops, 100]) {
      if (stop <= from) continue;
      state = await this.dealChunk(state, order.slice(from, stop), from);
      this.check();
      from = stop;
      if (stop < 100 && this.duringDeal) { await this.duringDeal(state); this.check(); state = this.state; }
    }
    // A last chance to declare: a short pause with the button still live
    state = await this.lastCall(state);
    this.check();
    this.dealing = false;
    this.app.actions.hide();
    this.waiting = false;
    const res = apply(state, { type: 'close' });
    this.state = res.state;
    await this.present(res.events, res.state);
    return this.state;
  }

  /**
   * Deals a run of cards ([seat, card] from index `from`), one at a time, each applied to the rules as it leaves the deck (so a robot
   * may declare as it gets a card, and your Declare button lights as yours comes in). Paced by the clock, so a slow frame doesn't slow
   * the deal; pausing holds it.
   */
  async dealChunk(state, order, from) {
    const t = this.table;
    const gapMs = (this.fast ? 0.004 : 0.06) * speedScale() * 1000;
    const flights = [];
    let next = performance.now();
    t.trails?.set(true, { width: 0.005 });
    this.offerDeclare(state);
    for (const [seat, card] of order) {
      await this.gate();
      next = Math.max(next, performance.now() - gapMs);
      const ms = next - performance.now();
      if (ms > 4) await new Promise((r) => setTimeout(r, ms));
      this.check();
      next += gapMs;
      flights.push(this.dealCard(seat, card));
      const res = apply(state, { type: 'deal' });
      state = res.state;
      this.state = state;
      if (seat !== this.me) { t.plates.set(seat, { count: state.hands[seat].length }); state = await this.robotDeclare(seat, state); }
      else this.offerDeclare(state);
      if (this.humanDeclare) state = await this.takeHumanDeclare(state);
    }
    await Promise.all(flights);
    t.trails?.set(false);
    for (let seat = 1; seat < 4; seat++) t.layFan(seat);
    t.hand.relayout();
    return state;
  }

  /** One card off the deck: into a seat's fan, or flying into your hand. Kept in inFlight until it lands (a declaration waits for it). */
  dealCard(seat, card) {
    const t = this.table;
    let p;
    if (seat === this.me) p = this.toHand([card], { stagger: 0, duration: 0.36, leave: true });
    else {
      const fan = t.fans.get(seat) ?? [];
      t.fans.set(seat, fan);
      fan.push(card);
      p = t.deck.move(card, t.fanPose(seat, fan.length - 1, 25), { duration: 0.32, lift: 0.015, group: 'deal', spin: 1, leave: true });
    }
    this.inFlight.set(card, p);
    return p.then(() => this.inFlight.delete(card));
  }

  /** Cards into your hand, face up, flying from where they lie */
  toHand(cards, { stagger = 0.05, duration = 0.32, leave = false } = {}) {
    const hand = this.table.hand;
    for (const c of cards) this.table.setFace(c, c % 54);
    return hand.add(cards, { stagger, duration, leave });
  }

  /** After the last card: everyone may still declare, briefly */
  async lastCall(state) {
    for (let k = 1; k < 4; k++) state = await this.robotDeclare((state.first + k) % 4, state, true);
    const opts = declareOptions(state, 0);
    if (opts.length && !this.fast) {
      this.offerDeclare(state, true);
      const until = performance.now() + 1600 * speedScale();
      while (performance.now() < until && !this.humanDeclare && this.declareKey) {
        await new Promise((r) => setTimeout(r, 60));
        this.check();
        await this.gate();
      }
      if (this.humanDeclare) {
        state = await this.takeHumanDeclare(state);
        for (let k = 1; k < 4; k++) state = await this.robotDeclare((state.first + k) % 4, state, true);
      }
    }
    return state;
  }

  /** The Declare buttons: lit when you hold a level card (and can declare), with the pair or the jokers when you have them */
  offerDeclare(state, last = false) {
    if (!this.dealing) return;
    const opts = this.declareChoices(state);
    const key = JSON.stringify([opts, last]);
    if (key === this.declareKey) return;
    this.declareKey = key;
    const lv = levelName(state.level);
    const cur = currentDeclaration(state);
    const buttons = opts.length ? opts.map((cards, i) => {
      const d = declarationOf(cards, state.level);
      const label = d.kind === 'jokers' ? 'No trumps' : d.kind === 'pair' ? `Pair ${SUITS[d.suit]}` : `Declare ${SUITS[d.suit]}`;
      const sub = d.kind === 'jokers' ? `${d.strength === 4 ? 'red' : 'black'} jokers` : d.kind === 'pair' ? `${cardText(cards[0])} ×2${cur ? ', overrules' : ''}` : cardText(cards[0]);
      return { id: `declare-${i}`, label, sub, kind: `primary suit${d.suit === 1 || d.suit === 2 ? ' red' : ''}`, key: String(i + 1) };
    }) : [{ id: 'declare', label: 'Declare', sub: cur ? 'a pair overrules' : `no ${lv} yet`, kind: 'ghost', disabled: true }];
    const info = last ? 'The deal is done: declare now, or let it stand.' : cur
      ? `${this.name(cur.seat)} declared ${cur.suit < 0 ? 'no trumps' : SUIT_NAMES[cur.suit]}. Dealing…`
      : `Dealing… show a ${lv} to name trumps.`;
    this.waiting = opts.length > 0;
    this.app.actions.ask(buttons, { info }).then((id) => {
      if (!id || !id.startsWith('declare-')) return;
      const cards = opts[Number(id.slice(8))];
      // In a room your declaration goes to the room page (ask)
      if (cards && this.page) this.resolveHuman?.({ type: 'declare', seat: this.me, cards });
      else if (cards) this.humanDeclare = { type: 'declare', seat: this.me, cards };
      this.declareKey = '';
    });
  }

  async takeHumanDeclare(state) {
    const move = this.humanDeclare;
    this.humanDeclare = null;
    const refuse = this.vet?.(move, state);
    if (refuse) {
      await this.app.coach?.say(refuse, { buttons: [['OK', true]] });
      this.app.coach?.hideBubble();
      this.declareKey = '';
      this.offerDeclare(state);
      return state;
    }
    const res = apply(state, move);
    if (res.error) { toast(res.error); this.declareKey = ''; this.offerDeclare(state); return state; }
    this.state = res.state;
    await this.present(res.events, res.state);
    if (this.afterEvents) await this.afterEvents(res.events, res.state);
    this.declareKey = '';
    this.offerDeclare(this.state);
    return this.state;
  }

  /** Lessons, with the deal held: waits until `done(state)` (you've pressed a Declare button and it was taken) */
  async waitDeclare(done = (s) => s.declarations.some((d) => d.seat === 0)) {
    while (!done(this.state)) {
      if (this.humanDeclare) { this.state = await this.takeHumanDeclare(this.state); continue; }
      await new Promise((r) => setTimeout(r, 60));
      this.check();
    }
    return this.state;
  }

  /** A robot may declare when it gets a card (and once more after the deal) */
  async robotDeclare(seat, state, last = false) {
    const scripted = this.script.declare?.[seat];
    let move = null;
    if (scripted) {
      const m = typeof scripted === 'function' ? scripted(state) : scripted;
      if (m && !check(state, { ...m, seat })) { move = { ...m, seat }; delete this.script.declare[seat]; }
    } else if (!this.script.noDeclare) {
      move = chooseDeclare(view(state, seat), this.robots[seat], seededRng(`${this.seed ?? 'x'}-${this.match.hands.length}-${state.dealt}-${seat}-${last}`));
    }
    if (!move || check(state, move)) return state;
    const res = apply(state, move);
    this.state = res.state;
    await this.present(res.events, res.state);
    if (this.afterEvents) await this.afterEvents(res.events, res.state);
    this.offerDeclare(this.state);
    return this.state;
  }

  // --- moves ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) { await this.think(seat, 0.3); return { ...scripted, seat }; }
    const v = view(state, seat);
    const level = this.levelFor(seat, seat === 2);
    const persona = this.robots[seat];
    const lead = state.phase === 'play' && !state.trick.length;
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona, seed: this.seed ? `${this.seed}-${this.match.hands.length}-${this.moves}-${seat}` : null }),
      this.think(seat, state.phase === 'bury' ? 0.8 : lead ? 0.6 : 0.35)
    ]);
    this.check();
    if (move && !check(state, move)) { this.lastReason = { seat, reason: move.reason }; return move; }
    return legal(state, seat)[0];
  }

  async humanMove(state) {
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    for (;;) {
      const move = state.phase === 'bury' ? await this.humanBury(state) : await this.humanPlay(state);
      this.check();
      if (!move) throw new Stopped();
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      return move;
    }
  }

  /** Select cards in your hand, then press the button; resolves with a move, or null when you leave */
  async selecting(state, { buttons, info, update, press, onDouble = null, initial = [] }) {
    const t = this.table;
    const hand = t.hand;
    hand.tapToPlay = false;
    hand.onTap = null;
    hand.setEnabled(true);
    this.waiting = true;
    this.app.coach?.showHint(true);
    const move = await new Promise((resolve) => {
      this.resolveHuman = resolve;
      this.ui = { state, update, resolve, press };
      hand.onSelect = (cards) => update(cards);
      hand.onDoubleTap = onDouble ? (card) => onDouble(card, resolve) : null;
      hand.onEnter = null;
      this.app.actions.ask(buttons, { info }).then((id) => {
        if (id === null) return;
        const r = this.ui?.press?.(id, hand.selectedCards());
        if (r) resolve(r);
      });
      if (initial.length) hand.select(initial); else if (hand.selected.size) hand.clearSelection(); else update([]);
    });
    this.waiting = false;
    this.resolveHuman = null;
    this.ui = null;
    hand.onSelect = null;
    hand.onDoubleTap = null;
    hand.setEnabled(false);
    hand.setDim([]);
    hand.setGlow([]);
    this.app.actions.hide();
    this.app.coach?.showHint(false);
    return move;
  }

  /** You're the starter: pick 8 cards to bury (Group suggests the robots' choice) */
  async humanBury(state) {
    const hand = this.table.hand;
    const ctx = ctxOf(state);
    const suggestion = chooseBury(view(state, this.me), COACH);
    const info = `You start: bury ${KITTY} cards. Points you bury count for the defenders if they win the last trick.`;
    const update = (cards) => {
      const n = cards.length;
      const pts = pointsIn(cards);
      this.app.actions.update('bury', { disabled: n !== KITTY, sub: n === KITTY ? (pts ? `${pts} points in it` : 'no points') : `${n} of ${KITTY} picked` });
      const trumps = cards.filter((c) => isTrump(c, ctx)).length;
      this.app.actions.setInfo(n > KITTY ? `That’s ${n}: bury exactly ${KITTY}.` : trumps ? `${info} (Burying trumps is allowed, but they’re your strength.)` : info);
    };
    const press = (id, cards) => (id === 'bury' && cards.length === KITTY ? { type: 'bury', seat: this.me, cards } : null);
    return this.selecting(state, {
      buttons: [
        // (In a room with hints off, no suggestions)
        ...(this.page && this.hints === false ? [] : [{ id: 'group', label: 'Group', sub: 'suggests 8', kind: 'ghost', key: 'g', onClick: () => { hand.select(suggestion.cards); toast(suggestion.reason, 3.2); } }]),
        { id: 'sort', label: 'Sort', sub: hand.sort === 'suit' ? 'by suit' : 'by rank', kind: 'ghost', key: 's', onClick: () => this.toggleSort() },
        { id: 'bury', label: 'Bury', kind: 'primary', key: 'Enter', disabled: true, sub: `0 of ${KITTY} picked` }
      ],
      info, update, press
    });
  }

  /** Your play: select cards, then Play (named for what's selected, or why it can't be played) */
  async humanPlay(state) {
    const t = this.table;
    const hand = t.hand;
    const ctx = ctxOf(state);
    const leading = !state.trick.length;
    const lead = leading ? null : classify(state.trick[0].cards, ctx);
    const can = leading ? hand.cards.slice() : followable(state.hands[this.me], lead, ctx);
    hand.setDim(loadSettings().dimUnplayable && !leading ? hand.cards.filter((c) => !can.includes(c)) : []);
    const leadBy = leading ? '' : `${state.trick[0].seat === this.me ? 'your' : `${this.name(state.trick[0].seat)}’s`} ${describe(state.trick[0].cards, ctx).replace(/,.*$/, '').toLowerCase()}`;
    const base = leading ? 'Your lead: a single, a pair, a tractor, or a throw of top cards.' : `Follow ${leadBy} in ${className(lead.cls)}: ${lead.n} card${lead.n === 1 ? '' : 's'}.`;
    const hints = this.page && this.hints === false ? [] : this.hintPlays(state);
    let hintAt = -1;
    const update = (cards) => {
      const a = this.app.actions;
      if (!cards.length) { a.update('play', { disabled: true, sub: leading ? 'pick cards' : `pick ${lead.n}` }); a.setInfo(base); return; }
      const err = check(state, { type: 'play', seat: this.me, cards });
      if (err) { a.update('play', { disabled: true, sub: shortWhy(err, cards, lead) }); a.setInfo(err); return; }
      const c = classify(cards, ctx);
      a.update('play', { disabled: false, sub: describe(cards, ctx) });
      a.setInfo(leading && c.kind === 'throw' ? 'A throw is checked as you play it: if anyone could beat part of it, that part is played instead and you pay 10 points a card taken back.' : base);
    };
    const press = (id, cards) => (id === 'play' && !check(state, { type: 'play', seat: this.me, cards }) ? { type: 'play', seat: this.me, cards } : null);
    const onDouble = (card, resolve) => {
      // The smallest legal play holding the card
      const options = playChoices(state, this.me).filter((p) => p.includes(card)).sort((a, b) => a.length - b.length);
      const pick = leading ? [card] : options[0];
      if (!pick || check(state, { type: 'play', seat: this.me, cards: pick })) { this.app.sound.play('pass'); toast(check(state, { type: 'play', seat: this.me, cards: [card] }) ?? 'Pick the cards, then Play.'); return; }
      hand.select(pick);
      resolve({ type: 'play', seat: this.me, cards: pick });
    };
    return this.selecting(state, {
      buttons: [
        ...(this.page && this.hints === false ? [] : [{ id: 'hint', label: 'Hint', kind: 'ghost', key: 'h', onClick: () => { if (!hints.length) return; hintAt = (hintAt + 1) % hints.length; hand.select(hints[hintAt]); } }]),
        { id: 'sort', label: 'Sort', sub: hand.sort === 'suit' ? 'by suit' : 'by rank', kind: 'ghost', key: 's', onClick: () => this.toggleSort() },
        { id: 'play', label: 'Play', kind: 'primary', key: 'Enter', disabled: true, sub: leading ? 'pick cards' : `pick ${lead.n}` }
      ],
      info: base, update, press, onDouble
    });
  }

  /** Hint: the coach's play first, then the other plays it rated */
  hintPlays(state) {
    try {
      const v = view(state, this.me);
      const m = decide(v, { level: COACH_LEVEL, persona: COACH, seed: `hint-${this.moves}` });
      const first = m?.cards ? [m.cards] : [];
      const rest = playChoices(state, this.me).filter((p) => !check(state, { type: 'play', seat: this.me, cards: p }) && !(first[0] && sameSet(p, first[0])));
      return [...first, ...rest].slice(0, 12);
    } catch { return []; }
  }

  toggleSort() {
    const hand = this.table.hand;
    hand.setSort(hand.sort === 'suit' ? 'rank' : 'suit');
    this.app.actions.update('sort', { sub: hand.sort === 'suit' ? 'by suit' : 'by rank' });
    if (this.ui) this.ui.update(hand.selectedCards());
  }

  refreshDim() {
    const s = this.state;
    if (!s || !this.waiting || s.phase !== 'play' || s.turn !== this.me || !s.trick.length) return;
    const ctx = ctxOf(s);
    const can = followable(s.hands[this.me], classify(s.trick[0].cards, ctx), ctx);
    const hand = this.table.hand;
    hand.setDim(loadSettings().dimUnplayable ? hand.cards.filter((c) => !can.includes(c)) : []);
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    const ctx = ctxOf(state);
    let turns = this.turns;
    if (this.page) { this.state = state; this.phase = state.over ? 'result' : state.phase; }
    for (const e of events) {
      this.check();
      if (this.turns !== turns) { turns = this.turns; this.snapLayout(); }
      // In a room the deal runs on the clock: a declaration deals the cards up to it first, anything else the whole deal
      if (this.page && e.type === 'declare') await this.dealThrough(Math.max(...e.cards.map((c) => state.deck.indexOf(c))));
      else if (this.page) await this.dealThrough(99);
      if (e.type === 'declare') {
        await this.showDeclare(e, state);
      } else if (e.type === 'redeal' && this.page) {
        toast('Nobody declared trumps: the cards are dealt again.', 2.6);
        announce('Nobody declared trumps: the cards are dealt again.');
      } else if (e.type === 'flip') {
        toast(`Nobody declared: the kitty is turned up. The ${cardText(e.card)} makes ${SUIT_NAMES[e.trump]} trumps.`, 3);
        for (const [k, c] of e.cards.entries()) {
          t.setFace(c, c % 54);
          await t.move([c], [this.centrePose(k, e.cards.length)], { duration: 0.25 });
          await this.wait(0.12);
        }
        t.glow([e.card], 0.6);
        await this.wait(0.9);
        t.glow([]);
      } else if (e.type === 'kitty') {
        await this.takeKitty(e, state);
      } else if (e.type === 'buried') {
        await this.layBuried(state);
        this.plateNote(e.seat, 'Buried 8');
        announce(`${this.name(e.seat)} ${e.seat === this.me ? 'bury' : 'buries'} eight cards.`);
      } else if (e.type === 'throw-failed') {
        await this.showFailedThrow(e, state);
      } else if (e.type === 'play') {
        this.hideBanner(); // out of the way of the trick
        if (e.lead) { this.clearNotes(); }
        for (const c of e.cards) this.moving.add(c);
        await t.play(e.seat, e.cards, this.playPoses(e.seat, e.cards, ctx), { duration: this.fast ? 0.05 : 0.3 });
        for (const c of e.cards) this.moving.delete(c);
        this.trickCards.push(...e.cards);
        this.applyTrumpMarks(state, e.cards);
        if (e.lead) this.plateNote(e.seat, KIND_NOTE[e.kind] ?? '');
        t.plates.set(e.seat, { count: e.seat === this.me ? null : state.hands[e.seat].length });
        announce(`${this.name(e.seat)} ${e.seat === this.me ? 'play' : 'plays'} ${describe(e.cards, ctx)}`);
        await this.wait(0.05);
      } else if (e.type === 'trick') {
        await this.collectTrick(e, state);
      } else if (e.type === 'over') {
        await this.showKittyEnd(e, state);
      }
    }
    if (this.turns !== turns) this.snapLayout();
    if (this.page) this.updateHud();
  }

  /** A declaration: the cards go face up on the table in front of the seat; an overruled one stays, dimmed */
  async showDeclare(e, state) {
    const t = this.table;
    const shown = this.declared.get(e.seat) ?? [];
    const fresh = e.cards.filter((c) => !shown.includes(c));
    // A card still on its way from the deck lands first (two moves at once on one card would fight)
    await Promise.all(fresh.map((c) => this.inFlight.get(c)).filter(Boolean));
    this.check();
    for (const [seat, cards] of this.declared) for (const c of cards) t.deck.set(c, { dim: 0.55 });
    const all = [...shown, ...fresh];
    this.declared.set(e.seat, all);
    if (e.seat === this.me) t.hand.remove(fresh);
    else {
      const fan = t.fans.get(e.seat) ?? [];
      t.fans.set(e.seat, fan.filter((c) => !fresh.includes(c)));
    }
    for (const c of fresh) t.setFace(c, c % 54);
    const poses = this.declarePoses(e.seat, all);
    for (const c of all) this.moving.add(c);
    await t.move(all, all.map((c) => poses.get(c)), { duration: this.fast ? 0.05 : 0.3, lift: 0.04 });
    for (const c of all) this.moving.delete(c);
    for (const c of e.cards) t.deck.set(c, { dim: 0 });
    t.glow(e.cards, 0.5);
    sortCtx.ctx = { level: state.level, trump: e.suit };
    t.hand.setSort(t.hand.sort);
    this.applyTrumpMarks(state);
    const what = e.suit < 0 ? 'No trumps' : `${SUITS[e.suit]} trumps`;
    this.plateNote(e.seat, e.overruled ? `${what}!` : what);
    this.app.sound.play('select');
    const by = this.name(e.seat);
    const msg = e.overruled ? `${by} ${e.seat === this.me ? 'overrule' : 'overrules'} with ${e.kind === 'jokers' ? 'a pair of jokers: no trumps' : `a pair: ${SUIT_NAMES[e.suit]} are trumps`}.`
      : `${by} ${e.seat === this.me ? 'declare' : 'declares'} ${e.suit < 0 ? 'no trumps' : SUIT_NAMES[e.suit]}${e.first ? ` and ${e.seat === this.me ? 'start' : 'starts'}` : ''}.`;
    toast(msg, 2.2);
    announce(msg);
    this.updateHud();
    await this.wait(0.25);
    t.glow([]);
  }

  /** The deal closes: declared cards go back to their hands, then the kitty goes to the starter */
  async takeKitty(e, state) {
    const t = this.table;
    const ctx = ctxOf(state);
    sortCtx.ctx = ctx;
    // Declared cards back to their owners
    const back = [];
    for (const [seat, cards] of this.declared) {
      for (const c of cards) t.deck.set(c, { dim: 0 });
      if (seat !== this.me) for (const c of cards) t.setFace(c, null);
      back.push(seat === this.me ? this.toHand(cards, { stagger: 0.02 }) : t.give(seat, cards, { stagger: 0.02 }));
    }
    await Promise.all(back);
    this.declared.clear();
    t.hand.setSort(t.hand.sort);
    this.applyTrumpMarks(state);
    this.markRoles();
    this.updateHud();
    this.showBanner(`Level ${levelText(state.level)}`, `${state.trump < 0 ? 'No trumps' : `${SUITS[state.trump]} trumps`} · ${this.name(e.seat)} ${e.seat === this.me ? 'start' : 'starts'}`);
    announce(`${trumpText(state.trump)}. ${this.name(e.seat)} ${e.seat === this.me ? 'take' : 'takes'} the kitty.`);
    await this.wait(0.5);
    if (e.seat === this.me) t.hand.reserve(state.hands[this.me].length);
    for (const c of e.cards) if (e.seat !== this.me) t.setFace(c, null);
    if (e.seat === this.me) await this.toHand(e.cards, { stagger: this.fast ? 0 : 0.05 });
    else await t.give(e.seat, e.cards, { stagger: this.fast ? 0 : 0.05 });
    t.plates.set(e.seat, { count: e.seat === this.me ? null : state.hands[e.seat].length });
    this.plateNote(e.seat, this.kittyNote());
  }

  /** The buried 8, face down by the starter */
  layBuried(state, snap = false) {
    const t = this.table;
    const cards = state.buried;
    const seat = state.starter;
    if (seat === this.me) t.hand.remove(cards);
    else t.fans.set(seat, (t.fans.get(seat) ?? []).filter((c) => !cards.includes(c)));
    for (const c of cards) { t.setFace(c, null); t.deck.set(c, { visible: true, dim: 0, glow: 0 }); }
    const poses = cards.map((c, k) => this.kittyPose(seat, k));
    if (seat === this.me) t.hand.reserve(state.hands[this.me].length);
    this.setExtra();
    if (snap) { cards.forEach((c, k) => t.deck.set(c, poses[k])); return Promise.resolve(); }
    const moves = [t.move(cards, poses, { duration: this.fast ? 0.05 : 0.35, stagger: 0.02 })];
    if (seat !== this.me) moves.push(t.layFan(seat));
    t.plates.set(seat, { count: seat === this.me ? null : state.hands[seat].length });
    return Promise.all(moves);
  }

  async showFailedThrow(e, state) {
    const t = this.table;
    const ctx = ctxOf(state);
    const who = this.name(e.seat);
    // The throw shows, then the part someone could beat stays and the rest goes back
    const tried = e.tried;
    for (const c of tried) t.setFace(c, c % 54);
    await t.play(e.seat, tried, this.playPoses(e.seat, tried, ctx), { duration: this.fast ? 0.05 : 0.3 });
    const msg = `${who}${e.seat === this.me ? 'r' : '’s'} throw fails: ${this.name(e.by)} could beat the ${cardsText(e.cards, ctx)}. ${e.seat === this.me ? 'You play' : `${who} plays`} that instead, and ${e.penalty} points go to the ${e.defender ? 'declarers' : 'defenders'}.`;
    toast(msg, 3.6);
    announce(msg);
    this.app.sound.play('pass');
    t.glow(e.cards, 0.5);
    await this.wait(1.4);
    t.glow([]);
    const backCards = tried.filter((c) => !e.cards.includes(c));
    if (e.seat === this.me) await this.toHand(backCards, { stagger: 0.02 });
    else { for (const c of backCards) t.setFace(c, null); await t.give(e.seat, backCards, { stagger: 0.02 }); }
    this.updateHud(e.points);
  }

  /** The trick's winner glows, then the cards slide to that side's pile, face down */
  async collectTrick(e, state) {
    const t = this.table;
    const winCards = e.plays.find((p) => p.seat === e.winner).cards;
    t.glow(winCards, 0.5);
    this.plateNote(e.winner, e.defenders && e.points ? `+${e.points}` : 'Wins');
    announce(`${this.name(e.winner)} ${e.winner === this.me ? 'win' : 'wins'} the trick${e.points ? ` with ${e.points} points${e.defenders ? ' for the defenders' : ''}` : ''}.`);
    if (e.defenders && e.points) this.flashTally(e.points);
    await this.wait(this.fast ? 0.05 : 0.75);
    t.glow([]);
    const cards = e.plays.flatMap((p) => p.cards);
    for (let s = 0; s < 4; s++) if (s !== e.winner) this.plateNote(s, '');
    const team = teamOf(e.winner);
    const base = this.pileCount[team] ?? 0;
    this.pileCount[team] = base + cards.length;
    await t.collect(cards, (j) => this.pilePose(team, base + j), { duration: this.fast ? 0.05 : 0.34, flip: 'down' });
    this.trickCards = [];
    this.updateHud();
  }

  /** The end: the kitty turns up by the starter; if the defenders took the last trick, its points multiply */
  async showKittyEnd(e, state) {
    const t = this.table;
    const cards = e.kitty;
    for (const c of cards) t.setFace(c, c % 54);
    this.applyTrumpMarks(state, cards);
    await t.move(cards, cards.map((c, k) => this.kittyPose(state.starter, k, true)), { duration: this.fast ? 0.05 : 0.4, stagger: 0.03 });
    if (e.bonus) {
      t.glow(cards.filter((c) => pointsOf(c)), 0.6);
      toast(`The defenders took the last trick: the kitty’s ${e.kittyPoints} points × ${e.multiplier} = ${e.bonus} more.`, 3.4);
      this.flashTally(e.bonus);
    } else if (e.kittyPoints) {
      toast(`The kitty held ${e.kittyPoints} points, but the declarers took the last trick.`, 2.6);
    }
    this.updateHud();
    await this.wait(this.fast ? 0.05 : 1.4);
    t.glow([]);
  }

  // --- where things lie ---

  /** A seat's trick spot: towards them from the middle (closer in on an upright phone) */
  trickSpot(seat) {
    const t = this.table;
    if (portrait(t)) {
      const place = t.seating.place(seat);
      return { x: place === 1 ? -0.095 : place === 3 ? 0.095 : 0, z: place === 0 ? 0.115 : place === 2 ? -0.11 : 0 };
    }
    const p = t.trickPose(seat).pos;
    return { x: p.x * 0.92, z: p.z * (p.z < 0 ? 0.86 : 0.9) };
  }

  /** A seat's play: a row across its trick spot, sorted, overlapped so each index shows */
  playPoses(seat, cards, ctx) {
    const sorted = cards.slice().sort(byKey(ctx));
    const sp = this.trickSpot(seat);
    const tall = portrait(this.table);
    const scale = tall ? (cards.length > 4 ? 0.72 : 0.82) : cards.length > 6 ? 0.85 : 1;
    const gap = (tall ? 0.018 : 0.024) * scale;
    const order = new Map(sorted.map((c, k) => [c, k]));
    return cards.map((c) => {
      const k = order.get(c);
      return { pos: new Vector3(sp.x + (k - (cards.length - 1) / 2) * gap, pileY(k + 2), sp.z), quat: faceUp(0), scale, bend: 0, peel: 0 };
    });
  }

  /** Declarations lie on the trick spots (the deal is before the play) */
  declarePoses(seat, cards) {
    const sp = this.trickSpot(seat);
    const tall = portrait(this.table);
    const scale = tall ? 0.8 : 0.95;
    return new Map(cards.map((c, k) => [c, { pos: new Vector3(sp.x + (k - (cards.length - 1) / 2) * 0.02 * scale, pileY(k + 2), sp.z), quat: faceUp(0), scale, bend: 0, peel: 0 }]));
  }

  centrePose(k, n) {
    const tall = portrait(this.table);
    const gap = tall ? 0.03 : CARD_W * 0.8;
    return { pos: new Vector3((k - (n - 1) / 2) * gap, pileY(k + 1), 0), quat: faceUp(0), scale: tall ? 0.7 : 0.9, bend: 0, peel: 0 };
  }

  /** The kitty by the starter: beside their trick spot, towards their seat; face up at the end */
  kittyPose(seat, k, up = false) {
    const t = this.table;
    const tall = portrait(t);
    const place = t.seating.place(seat);
    let x, z;
    if (tall) {
      [x, z] = [[0.105, 0.16], [-0.115, 0.075], [-0.105, -0.16], [0.115, -0.075]][place];
    } else {
      const sp = this.trickSpot(seat);
      const s = t.seating.spot(seat, 0.2);
      const tx = -s.nz, tz = s.nx;
      x = sp.x + (s.x - sp.x) * 0.45 + tx * 0.13;
      z = sp.z + (s.z - sp.z) * 0.45 + tz * 0.13;
    }
    const scale = tall ? 0.55 : 0.7;
    if (up) return { pos: new Vector3(x + (k - 3.5) * 0.016 * scale * 1.6, pileY(k + 1), z), quat: faceUp(0), scale, bend: 0, peel: 0 };
    return { pos: new Vector3(x + k * 0.0006, pileY(k), z - k * 0.0004), quat: faceDown(0.1), scale, bend: 0, peel: 0 };
  }

  /** Each side's won cards, face down in a pile: yours bottom right, theirs top left */
  pilePose(team, n) {
    const tall = portrait(this.table);
    const dir = team === this.myTeam() ? 1 : -1;
    const scale = tall ? 0.5 : 0.7;
    const x = dir * (tall ? 0.125 : 0.3), z = dir * (tall ? 0.105 : 0.17);
    const j = n % 4, layer = Math.floor(n / 4);
    return { pos: new Vector3(x + (j - 1.5) * 0.002, pileY(layer), z + (j - 1.5) * 0.001), quat: faceDown(Math.PI / 2 + (layer % 3 - 1) * 0.08), scale, bend: 0, peel: 0 };
  }

  setExtra() {
    const t = this.table;
    const pts = [];
    const add = (p, w = CARD_W, hh = CARD_H) => { pts.push(new Vector3(p.x - w / 2, FELT_Y, p.z - hh / 2), new Vector3(p.x + w / 2, FELT_Y, p.z + hh / 2)); };
    const tall = portrait(t);
    for (let s = 0; s < 4; s++) add(this.trickSpot(s), CARD_W * (tall ? 1.7 : 2.4), CARD_H * (tall ? 0.85 : 1));
    // Upright, your plate and the HUD sit just above your hand: keep your trick card clear of them
    if (tall) { const me = this.trickSpot(t.seating.me); pts.push(new Vector3(me.x, FELT_Y, me.z + CARD_H * 1.3)); }
    for (const team of [0, 1]) add(this.pilePose(team, 0).pos, CARD_W * 0.7, CARD_H * 0.7);
    const st = this.state?.starter ?? -1;
    if (st >= 0 && this.state?.phase !== 'deal') add(this.kittyPose(st, 0).pos, CARD_W * 0.8, CARD_H * 0.6);
    t.sjExtra = pts;
    t.stage.setLayout(t.stage.layout, this.fast || !t.stage.frames ? 0 : 0.6);
  }

  /** When the screen turns mid-hand: everything on the table moves to the new orientation's places */
  relayoutIfTurned() {
    const tall = portrait(this.table);
    if (tall === this.wasTall) return;
    this.wasTall = tall;
    this.turns = (this.turns ?? 0) + 1;
    this.snapLayout();
  }

  /**
   * Every card on the table to its place for the screen's shape now (a new pose stops a card's flight). present() calls this again
   * after an event that saw a turn, for cards that started a flight to the old places during the event.
   */
  snapLayout() {
    const t = this.table;
    const s = this.state;
    if (!s || this.phase === 'idle') return;
    const ctx = ctxOf(s);
    for (const p of s.trick) this.playPoses(p.seat, p.cards, ctx).forEach((pose, k) => t.deck.set(p.cards[k], pose));
    for (const [seat, cards] of this.declared ?? []) { const poses = this.declarePoses(seat, cards); for (const c of cards) t.deck.set(c, poses.get(c)); }
    if (s.phase === 'play' || s.phase === 'done') s.buried.forEach((c, k) => t.deck.set(c, this.kittyPose(s.starter, k, s.phase === 'done')));
    const counts = [0, 0];
    for (const tr of s.tricks) {
      const team = teamOf(tr.winner);
      for (const p of tr.plays) for (const c of p.cards) t.deck.set(c, this.pilePose(team, counts[team]++));
    }
    this.setExtra();
  }

  /** Trumps wear a tint band: every instance (it shows only on faces) */
  applyTrumpMarks(state, cards = null) {
    const t = this.table;
    if (state.trump === null || state.trump === undefined) {
      // In the deal: the level cards and jokers are trumps whatever's declared
      for (const c of cards ?? ALL) t.deck.set(c, { mark: c % 54 >= 52 || (c % 54 >> 2) === state.level ? MARK.trump : 0 });
      return;
    }
    const ctx = ctxOf(state);
    for (const c of cards ?? ALL) t.deck.set(c, { mark: isTrump(c, ctx) ? MARK.trump : 0 });
  }

  // --- plates, HUD, banner ---

  /** Short on an upright phone, where the three plates share the top band */
  kittyNote() { return portrait(this.table) ? 'Kitty' : 'Takes the kitty'; }

  /** A word under a seat's name; your plate changing size moves the HUD beside it */
  plateNote(seat, note) {
    this.table.plates.set(seat, { note });
    if (seat === this.table.seating.me) this.placeUi();
  }

  clearNotes() {
    for (let s = 0; s < 4; s++) this.table.plates.set(s, { note: '' });
    this.placeUi();
  }

  markRoles() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < 4; seat++) {
      const role = s.starter >= 0 && seat === s.starter ? 'Starter' : '';
      this.table.plates.set(seat, { role, count: seat === this.me ? null : s.hands[seat].length });
    }
    this.placeUi();
  }

  /** The level and trumps, large, for a moment */
  showBanner(big, small) {
    const el = this.banner;
    el.replaceChildren(h('b', {}, big), small ? h('span', {}, small) : null);
    el.hidden = false;
    el.classList.remove('fade', 'out');
    this.placeBanner();
    void el.offsetWidth;
    el.classList.add('fade');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { el.hidden = true; }, (this.fast ? 400 : 2600));
  }

  /** A quick fade, when the first card goes down under it */
  hideBanner() {
    const el = this.banner;
    if (el.hidden || el.classList.contains('out')) return;
    clearTimeout(this.bannerTimer);
    el.classList.remove('fade');
    el.classList.add('out');
    this.bannerTimer = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 250);
  }

  /** The defenders' points jump on the tally */
  flashTally(points) {
    const el = this.hud.querySelector('.tally');
    if (!el) return;
    const pop = h('span', { class: 'sj-pop' }, `+${points}`);
    el.append(pop);
    setTimeout(() => pop.remove(), 1200);
  }

  updateHud(pointsNow = null) {
    const s = this.state;
    const el = this.hud;
    if (!s) { el.hidden = true; return; }
    el.hidden = false;
    const m = this.match;
    const lv = levelText(s.level);
    const trump = s.trump === null || s.trump === undefined ? (s.phase === 'deal' ? 'trumps not named yet' : '') : s.trump < 0 ? 'no trumps' : `${SUITS[s.trump]} trumps`;
    // In the first hand the first to declare starts, before the deal is even done
    const starter = s.starter >= 0 ? s.starter : s.declarations[0]?.seat ?? -1;
    const decl = starter < 0 ? null : teamOf(starter);
    const points = pointsNow ?? s.points;
    const pct = Math.max(0, Math.min(100, (points / 160) * 100));
    const red = s.trump === 1 || s.trump === 2;
    const mine = this.myTeam();
    const us = `${levelText(Math.min(12, m.levels[mine]))}`, them = `${levelText(Math.min(12, m.levels[1 - mine]))}`;
    // Watching a room: the sides by the bottom seat and the seat after it
    const bottom = Math.max(0, this.table.seating.me);
    const sides = this.me >= 0 ? ['you', 'them'] : [this.name(bottom), this.name((bottom + 1) % 4)].map((n) => `${n}’s side`);
    el.replaceChildren(
      h('div', { class: 'line1' }, h('b', {}, `Level ${lv}`), ' · ', h('b', { class: red ? 'red' : '' }, trump)),
      h('div', { class: 'line2' }, decl === null ? 'Starter: the first to declare' : `${this.name(starter)} ${starter === this.me ? 'start' : 'starts'}${this.me >= 0 ? ` · you ${decl === mine ? 'declare' : 'defend'}` : ''}`),
      h('div', { class: 'tally', title: 'The defenders’ points: 80 wins them the hand' },
        h('span', { class: 'row' }, h('span', { class: 'lbl' }, `Defenders ${points}`), h('small', {}, points >= 80 ? 'past 80' : 'need 80')),
        h('span', { class: 'bar' }, h('i', { style: { width: `${pct}%` } }), h('em', { style: { left: '50%' } }))),
      h('div', { class: 'line3' }, `Levels: ${sides[0]} ${us} · ${sides[1]} ${them}`)
    );
    this.placeUi();
  }

  /**
   * The HUD sits top left, unless a seat's plate is there (a short landscape screen) or the phone is upright: then it sits beside your
   * plate, above your hand, compact, and the action bar keeps above it where they'd meet.
   */
  placeUi() {
    const t = this.table;
    const hud = this.hud;
    const tall = portrait(t);
    hud.classList.toggle('compact', tall);
    hud.style.left = hud.style.top = hud.style.maxWidth = '';
    let beside = tall;
    if (!tall && !hud.hidden) {
      const r = hud.getBoundingClientRect();
      beside = t.plates.els.some((el, seat) => seat !== t.seating.me && !el.hidden && overlaps(r, el.getBoundingClientRect(), 6));
    }
    if (beside) {
      hud.classList.add('compact');
      const mine = t.plates.els[t.seating.me];
      const r = mine && !mine.hidden ? mine.getBoundingClientRect() : { right: 10, top: t.hand.bandTop() - 60 };
      hud.style.left = `${Math.round(r.right + 8)}px`;
      hud.style.top = `${Math.round(Math.min(r.top, t.hand.bandTop() - (hud.offsetHeight || 70) - 6))}px`;
      hud.style.maxWidth = `${Math.round(Math.min(300, t.stage.width - r.right - 18))}px`;
    }
    // Beside the HUD on a wide screen the buttons and their line keep to its right; where they can't (an upright phone), above it
    const bar = this.app.actions;
    bar.el.style.maxWidth = '';
    if (beside && !tall) {
      const room = t.stage.width - hud.getBoundingClientRect().right - 18;
      if (room >= 280) bar.el.style.maxWidth = `${Math.round(room)}px`;
    }
    this.hudBeside = beside;
    bar.place();
    this.placeBanner();
  }

  /** The banner over the table's centre, below any plate it would cover (a short landscape screen) and above your hand */
  placeBanner() {
    const t = this.table;
    const el = this.banner;
    const p = t.project({ x: 0, z: 0 });
    let x = p.x, y = p.y;
    if (!el.hidden) {
      const w = el.offsetWidth, h = el.offsetHeight;
      const box = () => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });
      for (const r of t.plates.rects()) if (overlaps(box(), r, 4)) y = Math.max(y, r.bottom + 6 + h / 2);
      y = Math.min(y, t.hand.bandTop() - 6 - h / 2);
      // Beside the HUD rather than over it
      const hud = this.hud.hidden ? null : this.hud.getBoundingClientRect();
      if (hud && overlaps(box(), hud, 4)) x = Math.min(t.stage.width - w / 2 - 8, hud.right + 8 + w / 2);
    }
    el.style.transform = `translate(-50%, -50%) translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // --- results ---

  settleHand(s) {
    const m = this.match;
    const row = settle(m, { starter: s.starter, level: s.level, points: s.points, trump: s.trump }, this.options);
    row.kittyBonus = s.kittyBonus;
    row.penalties = s.penalties.length;
    if (this.mode === 'play') {
      const mine = teamOf(s.starter) === 0;
      bumpStats({
        hands: 1, declared: mine ? 1 : 0, declaredWon: mine && !row.defendersWin ? 1 : 0,
        defended: mine ? 0 : 1, defendedWon: !mine && row.defendersWin ? 1 : 0,
        pointsTaken: mine ? 0 : Math.max(0, s.points), bestLevel: m.levels[0]
      });
    }
    this.updateHud(); // the levels after the hand
    return row;
  }

  async showHandResult(s, row) {
    const names = this.names();
    const hints = loadSettings().hints || this.mode === 'lesson';
    const weDeclared = teamOf(s.starter) === 0;
    const weRose = row.team === 0;
    const declarers = weDeclared ? 'You and your partner' : `${names[1]} and ${names[3]}`;
    const title = row.won ? (weRose ? 'You went past A!' : 'They went past A')
      : row.defendersWin ? (weDeclared ? `The defenders took ${s.points}` : `You took ${s.points} points!`)
        : (weDeclared ? `You held them to ${Math.max(0, s.points)}` : `Only ${Math.max(0, s.points)} for you`);
    const sub = `${bandText(s.points)}${row.by ? ` ${weRose ? 'You' : 'They'} go${weRose ? '' : ''} from ${levelText(row.from)} to ${levelText(Math.min(12, row.to))}${row.to > 12 ? ' and past A' : ''}.` : ''}${row.stopped ? ' (A level that must be played stopped the rise.)' : ''}`;
    this.app.sound.play(weRose ? 'win' : 'lose');
    const rows = [
      ['Trumps', `Level ${levelText(s.level)}, ${trumpText(s.trump)}`],
      ['Declarers', `${declarers}${s.starter >= 0 ? ` (${names[s.starter]} started)` : ''}`],
      ['Defenders’ points', `${s.points}`, row.defendersWin === !weDeclared ? 'plus' : 'minus']
    ];
    if (s.kittyBonus) rows.push(['… from the kitty', `${pointsIn(s.buried)} × ${s.multiplier} = ${s.kittyBonus}`]);
    if (s.penalties.length) rows.push(['Throw penalties', s.penalties.map((p) => `${names[p.seat]} ${p.penalty}`).join(', ')]);
    rows.push(['Levels', `You ${levelText(Math.min(12, this.match.levels[0]))}${this.match.levels[0] > 12 ? '+' : ''} · them ${levelText(Math.min(12, this.match.levels[1]))}${this.match.levels[1] > 12 ? '+' : ''}`]);
    if (!this.match.over) rows.push(['Next', `${names[row.nextStarter]} ${row.nextStarter === 0 ? 'start' : 'starts'} at level ${levelText(this.match.levels[teamOf(row.nextStarter)])}`]);
    const what = await showResult(this.app, {
      title, sub, rows,
      why: hints ? explainHand(s, row, names) : null,
      next: this.match.over ? 'See the result' : 'Next hand',
      sheet: () => this.app.openSheet(() => { this.app.hidePanel('playing'); })
    });
    if (what === 'hidden') throw new Stopped();
  }

  async showMatchResult() {
    const m = this.match;
    const won = m.winner === 0;
    if (this.mode === 'play') bumpStats({ played: 1, won: won ? 1 : 0 });
    this.app.sound.play(won ? 'win' : 'lose');
    await showResult(this.app, {
      title: won ? `You and ${this.robots[2].name} won the match!` : `${this.robots[1].name} and ${this.robots[3].name} won the match`,
      sub: `After ${m.hands.length} hand${m.hands.length === 1 ? '' : 's'}, ${won ? 'your side' : 'their side'} went past A.`,
      rows: [['You and your partner', levelText(Math.min(12, m.levels[0])) + (m.levels[0] > 12 ? '+' : ''), won ? 'plus' : ''], ['Them', levelText(Math.min(12, m.levels[1])) + (m.levels[1] > 12 ? '+' : ''), won ? '' : 'plus']],
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    const names = this.names();
    const rows = m.hands.map((r, i) => [
      `Hand ${i + 1}`, `${names[r.starter]}`, `${levelText(r.level)} ${r.trump === null || r.trump === undefined ? '' : r.trump < 0 ? 'NT' : SUITS[r.trump]}`, String(r.points),
      levelText(Math.min(12, r.levels[0])) + (r.levels[0] > 12 ? '+' : ''), levelText(Math.min(12, r.levels[1])) + (r.levels[1] > 12 ? '+' : '')
    ]);
    const start = this.options.short ? '10' : '2';
    return {
      title: 'Score sheet', sub: `Levels from ${start}: the first side past A wins. Defenders need 80 points.`,
      body: sheetBox({ columns: ['Starter', 'Trumps', 'Points', 'You', 'Them'], rows, totals: ['', '', '', levelText(Math.min(12, m.levels[0])), levelText(Math.min(12, m.levels[1]))] })
    };
  }

  // --- in a room: shared/src/net/room-page.js draws this page's masked state through these ---

  /** The seats: `me` drawn at the bottom, `hand` the seat whose cards are your hand (-1 watching), each seat's name and colour */
  seatRoom({ me, hand, names, colors }) {
    const t = this.table;
    this.me = hand;
    this.roomNames = names.slice();
    this.roomColors = colors.slice();
    t.setSeats(4, { me, hand, direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    const partner = hand >= 0 ? partnerOf(hand) : -1;
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', role: '', tag: s === partner ? 'partner' : '', out: false, winner: false, acting: false }));
    this.placeUi();
  }

  /** Another player sat down or left: the plates, the pillows and the HUD's names */
  seatNames({ names, colors, hand }) {
    const t = this.table;
    this.roomNames = names.slice();
    this.roomColors = colors.slice();
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s] }));
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    this.updateHud();
  }

  /** A new hand on this page: what the last one left is cleared */
  beginRoomHand(state) {
    const t = this.table;
    this.stopDealClock();
    this.state = state;
    this.phase = state.over ? 'result' : state.phase;
    this.declared = new Map();
    this.trickCards = [];
    this.pileCount = [0, 0];
    this.inFlight = new Map();
    this.moving.clear();
    this.flights = [];
    this.dealEnd = Promise.resolve();
    this.dealtK = 0;
    this.dealtCount = [0, 0, 0, 0];
    t.trails?.set(false);
    this.wasTall = portrait(t);
    sortCtx.ctx = state.trump !== null && state.phase !== 'deal' ? ctxOf(state) : { level: state.level, trump: -1 };
    t.hand.setSort(t.hand.sort);
    t.hand.reserve(Math.max(25, this.me >= 0 ? state.hands[this.me].length : 0));
    t.glow([]);
    t.plates.clearNotes();
    for (let s = 0; s < 4; s++) t.plates.set(s, { count: s === this.me ? null : 0, role: '', winner: false, out: false });
  }

  /** The deal's server time (null until this page has the deal's ruling) */
  dealStart() {
    const h = this.page?.net.hand;
    return h && h.k >= 1 && Number.isFinite(h.dealTs) ? h.dealTs : null;
  }

  /** The deck squared up in the middle from deck place `from` on (top first), face down; the kitty is the last 8 */
  layDeck(state, from = 0) {
    const t = this.table;
    const deck = state.deck;
    for (let k = from; k < deck.length; k++) {
      t.setFace(deck[k], null);
      t.deck.set(deck[k], { ...t.stackPose(deck.length - 1 - k), visible: true, dim: 0, glow: 0 });
    }
  }

  /** The shuffle, the level, then the deal on the room's clock (it runs on while the declarations come in) */
  async dealShow(state) {
    const t = this.table;
    this.beginRoomHand(state);
    t.fans.clear();
    this.setExtra();
    this.updateHud();
    await t.shuffle(ALL, this.rng);
    this.check();
    t.hand.set([]);
    t.fans.clear();
    this.layDeck(state);
    for (const c of ALL) t.deck.set(c, { dim: 0 });
    this.applyTrumpMarks(state);
    this.showBanner(`Level ${levelText(state.level)}`, state.starter < 0 ? 'The first to declare trumps starts' : `${this.name(state.starter)} ${state.starter === this.me ? 'start' : 'starts'}`);
    this.startDealClock();
  }

  /** The deal: each card leaves the deck when the room's clock reaches its time (a few at a time when this page is behind) */
  startDealClock() {
    this.stopDealClock();
    const clock = { timer: 0 };
    this.dealClock = clock;
    this.table.trails?.set(true, { width: 0.005 });
    const step = () => {
      if (this.dealClock !== clock) return;
      this.dealDue();
      if (this.dealClock === clock) clock.timer = setTimeout(step, 40);
    };
    step();
  }

  stopDealClock() {
    if (this.dealClock) clearTimeout(this.dealClock.timer);
    this.dealClock = null;
  }

  /** Deals the cards the clock has reached (at most `most` at once), and every card up to deck place `upTo` */
  dealDue({ upTo = -1, most = 3 } = {}) {
    const s = this.state, t = this.table, start = this.dealStart();
    if (!s || !this.dealClock || s.phase === undefined) return;
    const now = this.page.room.now();
    let n = 0, mine = false;
    while (this.dealtK < 100 && (this.dealtK <= upTo || (start !== null && n < most && this.pace.dealTime(start, this.dealtK) <= now))) {
      const k = this.dealtK++;
      n++;
      const seat = dealTo(s, k);
      this.dealtCount[seat]++;
      this.flights.push(this.dealCard(seat, s.deck[k]));
      if (seat === this.me) mine = true;
      else t.plates.set(seat, { count: this.dealtCount[seat] });
    }
    if (this.dealtK >= 100) this.endDealClock();
    if (mine || this.dealtK >= 100) this.offerDeclare(this.state, this.dealtK >= 100);
  }

  /** The last card is out: once they land, the fans close up */
  endDealClock() {
    this.stopDealClock();
    const flights = this.flights;
    this.flights = [];
    const state = this.state;
    this.dealEnd = Promise.all(flights).then(() => {
      if (this.state !== state && this.state?.deck?.[0] !== state.deck[0]) return;
      const t = this.table;
      t.trails?.set(false);
      for (let seat = 0; seat < 4; seat++) if (seat !== this.me) t.layFan(seat);
      t.hand.relayout();
    });
  }

  /** Before an event: the cards up to deck place k dealt now (a declaration's own), or the whole deal (99), landed */
  async dealThrough(k) {
    if (this.dealClock) this.dealDue({ upTo: k });
    if (k >= 99) await this.dealEnd;
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up (in the deal, as far as the clock has come) */
  lay(state) {
    const t = this.table;
    this.beginRoomHand(state);
    const deal = state.phase === 'deal';
    // In the deal: the cards the clock has reached, and at least every declared card
    let dealt = 100;
    const start = this.dealStart();
    if (deal) {
      const now = this.page.room.now();
      dealt = 0;
      if (start !== null) while (dealt < 100 && this.pace.dealTime(start, dealt) <= now) dealt++;
      for (const d of state.declarations) for (const c of d.cards) dealt = Math.max(dealt, state.deck.indexOf(c) + 1);
    }
    this.dealtK = dealt;
    for (let k = 0; k < dealt; k++) this.dealtCount[dealTo(state, k)]++;
    // Declarations lie face up in front of their seats until the deal closes (the overruled ones dimmed)
    if (deal) for (const d of state.declarations) this.declared.set(d.seat, [...new Set([...(this.declared.get(d.seat) ?? []), ...d.cards])]);
    const shown = new Set([...this.declared.values()].flat());
    const held = (seat) => (deal ? state.hands[seat].slice(0, this.dealtCount[seat]) : state.hands[seat]).filter((c) => !shown.has(c));
    t.fans.clear();
    for (let seat = 0; seat < 4; seat++) {
      if (seat === this.me) continue;
      const cards = held(seat);
      t.fans.set(seat, cards.slice());
      const n = deal && dealt < 100 ? 25 : cards.length;
      cards.forEach((c, k) => { t.setFace(c, null); t.deck.set(c, { ...t.fanPose(seat, k, n), visible: true, glow: 0, dim: 0 }); });
      t.plates.set(seat, { count: deal ? this.dealtCount[seat] : state.hands[seat].length });
    }
    if (this.me >= 0) {
      const cards = held(this.me);
      for (const c of cards) { t.setFace(c, c % 54); t.deck.set(c, { visible: true, glow: 0, dim: 0 }); }
      t.hand.set(cards);
    } else t.hand.set([]);
    if (deal) this.layDeck(state, dealt);
    const last = currentDeclaration(state);
    for (const cards of this.declared.values()) for (const c of cards) { t.setFace(c, c % 54); t.deck.set(c, { visible: true, glow: 0, dim: last?.cards.includes(c) ? 0 : 0.55 }); }
    // The trick, the sides' piles, the buried eight (face up at the end)
    this.trickCards = state.trick.flatMap((p) => p.cards);
    for (const c of this.trickCards) { t.setFace(c, c % 54); t.deck.set(c, { visible: true, glow: 0, dim: 0 }); }
    for (const tr of state.tricks) {
      for (const p of tr.plays) for (const c of p.cards) { t.setFace(c, null); t.deck.set(c, { visible: true, glow: 0, dim: 0 }); }
      this.pileCount[teamOf(tr.winner)] += tr.plays.reduce((n, p) => n + p.cards.length, 0);
    }
    for (const c of state.buried) { t.setFace(c, state.over ? c % 54 : null); t.deck.set(c, { visible: true, glow: 0, dim: 0 }); }
    sortCtx.ctx = state.trump !== null && !deal ? ctxOf(state) : { level: state.level, trump: state.trump ?? -1 };
    t.hand.setSort(t.hand.sort);
    this.applyTrumpMarks(state);
    this.snapLayout();
    if (!deal) this.markRoles();
    else for (const [seat, cards] of this.declared) {
      const d = state.declarations.findLast((x) => x.seat === seat);
      const what = d.suit < 0 ? 'No trumps' : `${SUITS[d.suit]} trumps`;
      this.plateNote(seat, what);
    }
    if (state.starter >= 0 && !deal && !state.over) this.plateNote(state.starter, state.phase === 'bury' ? this.kittyNote() : 'Starter');
    if (deal && dealt < 100) this.startDealClock();
    // Declare buttons up when the table was laid again (a catch-up): lit for the cards dealt now
    if (deal && this.dealing) { this.declareKey = ''; this.offerDeclare(state, dealt >= 100); }
    this.updateHud();
    t.plates.setActing(state.over || deal ? -1 : state.turn);
    t.changed();
  }

  /** Your chance in a room: Declare during the deal (live as your cards come), else your burial or your play; null if it's taken away */
  async ask(state) {
    this.state = state;
    this.cancelled = false;
    try {
      return state.phase === 'deal' ? await this.askDeclare(state) : await this.humanMove(state);
    } catch (error) {
      if (error instanceof Stopped) return null;
      throw error;
    }
  }

  askDeclare(state) {
    this.dealing = true;
    this.declareKey = '';
    const move = new Promise((resolve) => {
      this.resolveHuman = resolve;
      this.offerDeclare(state, this.dealtK >= 100);
    });
    return move.finally(() => {
      this.resolveHuman = null;
      this.dealing = false;
      this.waiting = false;
      this.declareKey = '';
      this.app.actions.hide();
    });
  }

  cancelAsk() {
    this.cancelled = true;
    this.resolveHuman?.(null);
    this.app.actions.cancel?.();
  }

  /** A robot's burial or play on the dealing page: a Normal robot, from the seat's view (it declares through ROOM.openMove) */
  async decideFor(seat, v, { persona }) {
    const lead = v.phase === 'play' && !v.trick.length;
    const [move] = await Promise.all([
      this.host.decide(v, { level: DIFFICULTIES.normal, persona, seed: null }),
      this.think(seat, v.phase === 'bury' ? 0.8 : lead ? 0.6 : 0.35)
    ]);
    return move?.cards ? { type: move.type, seat, cards: move.cards.slice() } : null;
  }

  /** Each seat's tag (deals, away, robot playing; else your partner's) and who is to play */
  plates({ tags, acting }) {
    const partner = this.me >= 0 ? partnerOf(this.me) : -1;
    tags.forEach((tag, s) => this.table.plates.set(s, { tag: tag || (s === partner ? 'partner' : '') }));
    this.table.plates.setActing(acting);
  }

  /** A side, as you see it: you and your partner, them; watching, its two players */
  sideName(team, names) {
    if (this.me >= 0) return team === teamOf(this.me) ? 'You and your partner' : `${names[team]} and ${names[team + 2]}`;
    return `${names[team]} and ${names[team + 2]}`;
  }

  /** The hand's result card in a room: the points, the kitty, the levels after it */
  resultCard({ state: s, names, me, next }) {
    const m = this.match;
    const row = m.hands[m.hands.length - 1];
    const n = names.map((x, i) => (i === me ? 'You' : x));
    if (!row || row.redeal) return showResult(this.app, { title: 'Dealt again', sub: 'Nobody declared trumps in the first hand, so the cards are dealt again.', rows: [], next });
    const mine = this.myTeam();
    const watching = me < 0;
    const weDeclared = teamOf(row.starter) === mine, weRose = row.team === mine;
    const pts = Math.max(0, row.points);
    const title = watching
      ? (row.won ? `${this.sideName(row.team, names)} went past A` : row.defendersWin ? `The defenders took ${row.points}` : `The declarers held them to ${pts}`)
      : row.won ? (weRose ? 'You went past A!' : 'They went past A')
        : row.defendersWin ? (weDeclared ? `The defenders took ${row.points}` : `You took ${row.points} points!`)
          : (weDeclared ? `You held them to ${pts}` : `Only ${pts} for you`);
    const who = watching ? this.sideName(row.team, names) : weRose ? 'You' : 'They';
    const sub = `${bandText(row.points)}${row.by ? ` ${who} go from ${levelText(row.from)} to ${levelText(Math.min(12, row.to))}${row.to > 12 ? ' and past A' : ''}.` : ''}${row.stopped ? ' (A level that must be played stopped the rise.)' : ''}`;
    const lv = (x) => `${levelText(Math.min(12, x))}${x > 12 ? '+' : ''}`;
    const rows = [
      ['Trumps', `Level ${levelText(row.level)}, ${trumpText(row.trump)}`],
      ['Declarers', `${this.sideName(teamOf(row.starter), names)} (${n[row.starter]} started)`],
      ['Defenders’ points', `${row.points}`, watching ? '' : row.defendersWin === !weDeclared ? 'plus' : 'minus']
    ];
    if (row.kittyBonus) rows.push(['… from the kitty', `${pointsIn(s.buried)} × ${s.multiplier} = ${row.kittyBonus}`]);
    if (s.penalties.length) rows.push(['Throw penalties', s.penalties.map((p) => `${n[p.seat]} ${p.penalty}`).join(', ')]);
    rows.push(['Levels', watching ? `${n[0]}’s side ${lv(m.levels[0])} · ${n[1]}’s side ${lv(m.levels[1])}` : `You ${lv(m.levels[mine])} · them ${lv(m.levels[1 - mine])}`]);
    if (!m.over) rows.push(['Next', `${n[row.nextStarter]} ${row.nextStarter === me ? 'start' : 'starts'} at level ${levelText(Math.min(12, m.levels[teamOf(row.nextStarter)]))}`]);
    return showResult(this.app, { title, sub, rows, why: loadSettings().hints && this.hints !== false ? explainHand(s, row, n, me) : null, next });
  }

  /** The score sheet in a room: each hand's starter, trumps and points, and both sides' levels after it */
  roomSheet({ match: m, names }) {
    const mine = this.myTeam();
    const label = (team) => (this.me >= 0 ? (team === mine ? 'You' : 'Them') : `${names[team]}’s side`);
    const lv = (x) => `${levelText(Math.min(12, x))}${x > 12 ? '+' : ''}`;
    const rows = m.hands.map((r, i) => (r.redeal ? [`Hand ${i + 1}`, 'Dealt again', '', '', '', '']
      : [`Hand ${i + 1}`, names[r.starter], `${levelText(r.level)} ${r.trump === null || r.trump === undefined ? '' : r.trump < 0 ? 'NT' : SUITS[r.trump]}`, String(r.points), lv(r.levels[mine]), lv(r.levels[1 - mine])]));
    return {
      title: 'Score sheet', sub: `Levels from ${this.options.short ? '10' : '2'}: the first side past A wins. Defenders need 80 points.`,
      body: sheetBox({ columns: ['Starter', 'Trumps', 'Points', label(mine), label(1 - mine)], rows, totals: ['', '', '', lv(m.levels[mine]), lv(m.levels[1 - mine])] })
    };
  }

  /** The match's result in a room: a side wins */
  matchCard({ match: m, names, me }) {
    const won = me >= 0 && m.winner === teamOf(me);
    const mine = this.myTeam();
    const lv = (x) => `${levelText(Math.min(12, x))}${x > 12 ? '+' : ''}`;
    return {
      won, title: won ? `You and ${names[partnerOf(me)]} won the match!` : `${names[m.winner]} and ${names[m.winner + 2]} won the match`,
      sub: `After ${m.hands.length} hand${m.hands.length === 1 ? '' : 's'}, they went past A.`,
      rows: [mine, 1 - mine].map((team) => [this.sideName(team, names), lv(m.levels[team]), team === m.winner ? 'plus' : ''])
    };
  }

  /** For the room checks: what the table draws against the state (after the deal: in it, the hands fill as the clock deals) */
  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s || s.phase === 'deal' || this.dealClock) return out;
    const me = this.me;
    const list = (a) => a.slice().sort((x, y) => x - y).join(',');
    if (me >= 0 && list(t.hand.cards) !== list(s.hands[me])) out.push(`your hand ${list(t.hand.cards)}, not ${list(s.hands[me])}`);
    for (let seat = 0; seat < 4; seat++) if (seat !== me && (t.fans.get(seat) ?? []).length !== s.hands[seat].length) out.push(`seat ${seat + 1} holds ${(t.fans.get(seat) ?? []).length}, not ${s.hands[seat].length}`);
    // A face shows only on a card this page may see
    const up = new Set([...(me >= 0 ? s.hands[me] : []), ...s.trick.flatMap((p) => p.cards), ...s.tricks.flatMap((tr) => tr.plays.flatMap((p) => p.cards)),
      ...s.declarations.flatMap((d) => d.cards), ...(s.flipped?.cards ?? []), ...s.penalties.flatMap((p) => p.tried), ...(s.over || me === s.starter ? s.buried : [])]);
    for (const c of ALL) {
      const p = t.deck.pose(c);
      if (!p.visible || p.layer >= 54) continue;
      if (p.layer !== c % 54) out.push(`card ${c} shows face ${p.layer}`);
      else if (!up.has(c)) out.push(`card ${c} lies face up`);
    }
    return out;
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.over || !this.waiting) return null;
    const t = this.table;
    if (s.phase === 'deal') {
      const opts = this.declareChoices(s);
      if (!opts.length) return null;
      const hand = this.dealtHand(s);
      const m = chooseDeclare({ ...view(s, this.me), hand }, { ...COACH, bidder: 0.7 }, seededRng(`hint-${hand.length}`));
      if (!m) return { text: 'You could declare, but your suit is short so far: wait for a few more cards (or a pair).', show: () => {}, hide: () => {} };
      return { text: m.reason, move: m, show: () => t.hand.setGlow(m.cards.filter((c) => t.hand.cards.includes(c))), hide: () => t.hand.setGlow([]) };
    }
    if (s.turn !== this.me) return null;
    const move = decide(view(s, this.me), { level: { ...COACH_LEVEL, search: 300 }, persona: COACH, seed: `hint-${this.moves}` });
    if (!move) return null;
    return {
      text: move.reason, move,
      show: () => { t.hand.setGlow(move.cards); },
      hide: () => { t.hand.setGlow([]); }
    };
  }

  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const cards = [...(this.trickCards ?? []), ...[...(this.declared ?? new Map()).values()].flat()];
    const rects = cards.map((c) => {
      const r = t.cardRect(c);
      return { left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6 };
    });
    if (!this.hud.hidden) {
      const r = this.hud.getBoundingClientRect();
      rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 1 });
    }
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const t = this.table;
    const playing = (s.phase === 'play' || s.phase === 'bury') && s.turn === this.me && !s.over;
    const mine = this.waiting && playing && !!this.resolveHuman;
    const ctx = ctxOf(s);
    const declare = s.phase === 'deal' && this.dealing ? this.declareChoices(s) : [];
    // In a room a Declare you could press is your turn (the room's deal is open to every seat)
    const declaring = !!this.page && declare.length > 0 && !!this.resolveHuman;
    return {
      phase: this.phase === 'result' ? 'result' : s.phase, turn: s.turn, myTurn: mine || declaring, me: this.me, hand: this.me >= 0 ? this.dealtHand(s).slice() : [],
      selected: t.hand.selectedCards(), level: s.level, trump: s.trump, starter: s.starter, points: s.points,
      counts: s.hands.map((x) => x.length), dealt: s.dealt, firstHand: s.firstHand,
      // Face up and settled (not still flying there)
      tableCards: [...s.trick.flatMap((p) => p.cards), ...[...(this.declared ?? new Map()).values()].flat()].filter((c) => !this.moving.has(c)),
      declarations: s.declarations.map((d) => ({ seat: d.seat, cards: d.cards.slice(), kind: d.kind, suit: d.suit })),
      declare, legal: mine ? legal(s, this.me) : declaring ? declare.map((cards) => ({ type: 'declare', seat: this.me, cards })) : [],
      lead: s.trick.length ? s.trick[0].cards.slice() : null,
      trick: s.trick.map((p) => ({ seat: p.seat, cards: p.cards.slice() })),
      played: s.tricks.map((tr) => ({ winner: tr.winner, points: tr.points, plays: tr.plays.map((p) => ({ seat: p.seat, cards: p.cards.slice() })) })),
      buried: s.starter === this.me && s.phase !== 'deal' ? s.buried.slice() : null,
      levels: this.match.levels.slice(), hands: this.match.hands.length, matchOver: this.match.over, options: this.options, myTeam: this.myTeam(),
      want: (mine || declare.length) && this.want ? this.want(s) : null
    };
  }
}

const KIND_NOTE = { pair: 'Pair', tractor: 'Tractor', throw: 'Throw' };
const overlaps = (a, b, pad = 0) => a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad;
const sameSet = (a, b) => a.length === b.length && a.every((c) => b.includes(c));

/** A few words for the Play button when the selection can't be played */
function shortWhy(err, cards, lead) {
  if (/all one suit/.test(err)) return 'mixed suits';
  if (lead && cards.length !== lead.n) return `pick ${lead.n}`;
  if (/pair/.test(err)) return 'needs pairs';
  if (/Follow suit|all your/.test(err)) return 'follow suit';
  return 'can’t play';
}
