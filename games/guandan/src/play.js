// Guandan at the table: the match (levels, declarers, tribute), each hand's deal of 108 cards, the tribute and its return, the turns
// (robots in their worker, you through your hand and the action bar), and what the table shows: each player's last play in front of
// them, the play to beat raised and lit, the round swept to the middle when everyone passes, the wild hearts' gold badge, the score
// badge with both teams' levels, and the level shown large as each hand starts. Lessons run the same controller with a stacked deck and
// scripted robots.

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, ROBOTS, YOU, COACH } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { cardText, cardsText, faceOf, isJoker, suitOf, HEARTS, RANKS } from '@card/shared/cards/ids.js';
import { loadSettings, saveSettings, ruleSettings, bumpStats, saveMatch } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown, MARK } from '@card/shared/cards/deck-view.js';
import { sameCards } from '@card/shared/rules/combos.js';
import { Vector3 } from 'three';
import {
  ALL, create, apply, view, legal, describe, readSelection, sortCards, sortKey, levelKey, isWild, levelText, partnerOf, teamOf,
  tributeOptions, returnOptions, KIND_WORDS
} from './rules/guandan.js';
import { newMatch, addResult, handLevel, finishText, ACE_LEVEL } from './rules/levels.js';
import { explainHand, ordinal, exchangeText } from './explain.js';

/** The middle of the table: the deck before the deal, and the round's plays once they're swept aside */
export const MIDDLE = { x: 0, z: 0 };
const GAP = 0.021; // how far apart the cards of a play lie, so every index shows
const RAISE = 0.004; // the play to beat sits a little higher
const BADGE_H = 30; // the score badge under the seats' band on an upright phone

// The hand sorts in this hand's level order: the level's cards above the aces, the wilds with them, then the jokers
let LEVEL = 0;
export const setSortLevel = (level) => { LEVEL = level; };
// The wild hearts go at the right-hand end, past the jokers, where their gold badge (in the card's corner) isn't covered
const suitGroup = (c) => (isWild(c, LEVEL) ? 6 : isJoker(c) ? 5 : suitOf(c));
export const SORT_KEYS = { rank: (c) => (isWild(c, LEVEL) ? 200 + c : sortKey(c, LEVEL)), suit: (c) => suitGroup(c) * 20 + levelKey(c, LEVEL) };
export const columnKey = (c) => (isWild(c, LEVEL) ? 16 : levelKey(c, LEVEL));

/** What the camera frames: the seats' fans and every play row, six cards wide */
export function guandanFit(table) {
  const pts = table.defaultFitPoints();
  const half = 2.5 * GAP + CARD_W / 2;
  for (let s = 0; s < table.seating.n; s++) {
    const p = table.playSpot(s);
    pts.push(new Vector3(p.x - half, FELT_Y, p.z - CARD_H / 2), new Vector3(p.x + half, FELT_Y, p.z + CARD_H / 2));
  }
  return pts;
}

/** A short name for a play, for the seat's plate: the cards for up to three (no wilds), else a compact name ('Full house K', 'Straight 5-9') */
export function shortLabel(cards, combo, level) {
  if (!combo) return cardsText(cards);
  if (cards.length <= 3 && !combo.wilds.length) return cardsText(cards);
  const k = combo.rank;
  const key = (x) => (x === 14 ? 'BJ' : x === 15 ? 'RJ' : RANKS[x === 13 ? level : x]);
  const place = (p) => RANKS[p === 0 ? 12 : p - 1];
  switch (combo.type) {
    case 'single': return cardsText(cards);
    case 'pair': return `Pair ${key(k)}`;
    case 'triple': return `Three ${key(k)}`;
    case 'fullhouse': return `Full house ${key(k)}`;
    case 'straight': return `Straight ${place(k)}–${place(k + 4)}`;
    case 'tube': return `Tube ${place(k)}–${place(k + 2)}`;
    case 'plate': return `Plate ${place(k)}–${place(k + 1)}`;
    case 'bomb': return `Bomb ${combo.size}×${key(k)}`;
    case 'sflush': return `Str. flush ${place(k)}–${place(k + 4)}`;
    case 'jokers': return 'Four jokers';
    default: return describe(combo, level, cards).split(',')[0];
  }
}

/** A card in a sentence: '7♥', 'the red joker' */
export const cardName = (c) => (faceOf(c) === 53 ? 'the red joker' : faceOf(c) === 52 ? 'the black joker' : cardText(c));

const sameMove = (a, b) => a.type === b.type && (a.type === 'pass' || (a.type === 'play' ? sameCards(a.cards, b.cards) && (!a.as || !b.as || a.as === b.as) : a.card === b.card));
const lowerFirst = (s) => s.replace(/^[A-Z][a-z]/, (x) => x.toLowerCase());

export class GuandanGame extends Controller {
  /** options: { mode, seed, rules (overrides), match (a saved match to resume), robots (robot ids for seats 1-3) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.options = { jump: Number(rules.jump ?? 3), simpleA: !!rules.simpleA, short: !!rules.short, returnRule: rules.returnRule ?? 'any' };
    this.rng = this.seed ? seededRng(`guandan-${this.seed}`) : cryptoRng();
    const ids = options.robots;
    this.robots = ids?.length === 3 ? [YOU, ...ids.map((id) => ROBOTS.find((r) => r.id === id) ?? ROBOTS[0])] : seatRobots(4, this.seed ? seededRng(`seats-${this.seed}`) : null);
    this.names = this.robots.map((r, s) => (s === 0 ? 'You' : r.name));
    this.match = options.match ?? newMatch(this.options);
    this.host = createRobotHost({ decide: (v, ctx) => this.bots?.decide(v, ctx) ?? null, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    // The robots' code (Pip's hints, Group, the robots on the main thread) loads after the menu
    this.bots = null;
    this.botsReady = import('./bots/decide.js').then((m) => { this.bots = m; return m; });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.onTable = new Map(); // seat → its play this round, face up in front of it
    this.tributeShown = new Set(); // tribute cards lying face up on their way across
    this.topCards = [];
    this.pile = 0;
    this.ui = null;
    this.grouped = false;
    this.lastEntry = null;
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    // The score badge, the level banner and the tribute panel
    this.badge = h('div', { class: 'gd-badge', hidden: true, 'aria-label': 'Levels' });
    this.banner = h('div', { class: 'gd-banner', hidden: true, 'aria-live': 'polite' });
    this.tributeBox = h('div', { class: 'gd-tribute', hidden: true, 'data-tribute': '' });
    app.ui.append(this.badge, this.banner, this.tributeBox);
    this.portrait = this.isPortrait();
    this.onResize = () => { this.replaceTable(); this.placeBadge(); };
    this.onCamera = () => this.placeBadge();
    app.stage.onResize.add(this.onResize);
    app.stage.onCamera.add(this.onCamera);
  }

  isPortrait() {
    const st = this.app.stage;
    return st.height > st.width * 1.05;
  }

  /** Turning a phone moves the play spots (they gather round the middle when upright): the plays on the table follow */
  replaceTable() {
    const portrait = this.isPortrait();
    if (portrait === this.portrait) return;
    this.portrait = portrait;
    const t = this.table;
    for (const [seat, cards] of this.onTable) {
      const raise = cards === this.topCards ? RAISE : 0;
      t.move(cards, (k, n) => t.playPose(seat, k, n, { raise, gap: GAP }), { duration: 0.3, lift: 0 });
    }
  }

  onLeave() {
    this.app.stage.onResize.delete(this.onResize);
    this.app.stage.onCamera.delete(this.onCamera);
    this.resolveHuman?.(null);
    this.host.dispose();
    this.badge.remove();
    this.banner.remove();
    this.tributeBox.remove();
    this.app.ui.style.removeProperty('--gd-toast-top');
    const t = this.table;
    t.setReserveTop(0);
    t.plates.onPlace.delete(this.onPlates);
    const hand = t.hand;
    hand.onSelect = null;
    hand.onDoubleTap = null;
    hand.onEnter = null;
    hand.setEnabled(false);
    if (this.grouped) hand.setGroups(null);
  }

  // --- the match ---

  async run() {
    this.setupSeats();
    while (!this.match.over) {
      const s = await this.playHand();
      this.check();
      const entry = addResult(this.match, s.order, this.options);
      this.lastEntry = entry;
      if (this.mode === 'play') {
        saveMatch(this.match.over ? null : { options: this.options, match: this.match, robots: this.robots.slice(1).map((r) => r.id) });
        bumpStats({ hands: 1, handsWon: entry.team === 0 ? 1 : 0, doubles: entry.team === 0 && entry.finish === 2 ? 1 : 0, levelsUp: entry.team === 0 ? entry.gain : 0, bestLevel: this.match.levels[0] });
      }
      this.updateBadge();
      await this.showHandResult(s, entry);
      this.check();
    }
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== 4 || t.seating.direction !== 'ccw') t.setSeats(4, { direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    // The badge follows the plates' band: a note can make a plate taller, and the plates may place after this controller on a resize
    this.onPlates ??= () => this.placeBadge();
    t.plates.onPlace.add(this.onPlates);
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', warnAt: 4, out: false, winner: false, acting: false, role: s === 2 ? 'partner' : '' }));
    // On an upright phone the score badge sits under the seats' band: the camera leaves room for it
    t.setReserveTop(BADGE_H);
    this.updateBadge();
  }

  /** One hand, from the shuffle to the last card. `deck` stacks it, `prepare(state)` can start it mid-hand, `leader` says who leads (lessons). */
  async playHand({ deck = null, prepare = null, leader = null } = {}) {
    const t = this.table;
    this.phase = 'deal';
    const level = handLevel(this.match);
    setSortLevel(level);
    const previous = this.match.previous;
    const dealer = previous ? (previous[3] + 3) % 4 : 3;
    const state = create(this.options, this.rng, { deck, dealer, level, previous, leader });
    prepare?.(state);
    this.state = state;
    this.onTable.clear();
    this.tributeShown.clear();
    this.topCards = [];
    this.pile = 0;
    if (this.grouped) { this.grouped = false; t.hand.setGroups(null); }
    t.hand.setSort(t.hand.sort);
    t.hand.reserve(Math.max(...state.hands.map((x) => x.length)));
    t.plates.clearNotes();
    this.robots.forEach((r, s) => t.plates.set(s, { out: false, winner: false }));
    this.updateBadge();
    await t.shuffle(ALL, this.rng);
    this.check();
    // The two wild hearts wear the gold badge (it shows only on a card face up)
    for (const c of ALL) t.deck.set(c, { mark: isWild(c, level) ? MARK.wild : 0 });
    await this.dealAnimation(state);
    this.check();
    this.updatePlates();
    await this.showLevel(level);
    this.check();
    if (state.turnUp !== null) {
      const who = state.hands.findIndex((x) => x.includes(state.turnUp));
      if (who === 0) t.hand.setGlow([state.turnUp]);
      toast(`${who === 0 ? 'You' : this.names[who]} got the card turned up in the deal (${cardText(state.turnUp)}), so ${who === 0 ? 'you lead' : `${this.names[who]} leads`}.`, 3);
      await this.wait(1.2);
      t.hand.setGlow([]);
    }
    if (state.tribute?.anti) {
      const who = state.tribute.payers.map((s) => this.names[s]).join(' and ');
      toast(`No tribute: ${who} ${state.tribute.payers.length > 1 || state.tribute.payers[0] === 0 ? 'hold' : 'holds'} both red jokers.`, 3.2);
      for (const s of state.tribute.payers) t.plates.set(s, { note: 'Both red jokers!' });
      await this.wait(1.4);
    }
    let s = state;
    if (s.phase === 'tribute') s = await this.tributePhase(s);
    this.phase = 'play';
    t.plates.clearNotes();
    t.plates.set(s.turn, { note: 'Leads' });
    while (!s.over) {
      await this.gate();
      const seat = s.turn;
      t.plates.setActing(seat);
      const move = seat === 0 ? await this.humanMove(s) : await this.robotMove(seat, s);
      this.check();
      let res = apply(s, move);
      if (res.error) {
        console.warn('refused', move, res.error);
        const moves = legal(s, seat);
        res = apply(s, moves.find((m) => m.type === 'pass') ?? moves[0]);
      }
      s = res.state;
      this.state = s;
      await this.present(res.events, s);
      if (this.afterEvents) await this.afterEvents(res.events, s);
      this.check();
    }
    t.plates.setActing(-1);
    this.phase = 'result';
    return s;
  }

  /** The deal: round the table from the dealer's right, 27 each */
  async dealAnimation(state) {
    const t = this.table;
    const first = (state.dealer + 1) % 4;
    const order = [];
    const each = Math.max(...state.hands.map((x) => x.length));
    for (let r = 0; r < each; r++) for (let p = 0; p < 4; p++) { const seat = (first + p) % 4; if (r < state.hands[seat].length) order.push([seat, state.hands[seat][r]]); }
    const inHands = new Set(state.hands.flat());
    // Cards already played (a lesson that starts mid-hand) lie in the middle; the deck squares up there in dealing order
    for (const c of state.played) this.toPile(c, true);
    const rest = ALL.filter((c) => !inHands.has(c) && !state.played.includes(c));
    const pile = [...order.map(([, c]) => c), ...rest];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k, { spot: MIDDLE }), visible: true, glow: 0 }));
    await t.deal(order, { gap: this.fast ? 0.002 : 0.02 });
    for (const c of rest) t.deck.set(c, { visible: false });
    this.check();
  }

  /** The level, large, as the hand starts */
  async showLevel(level) {
    const decl = this.match.declarers;
    const whose = decl === null ? 'Both teams start here' : decl === 0 ? 'Your team’s level' : `${this.names[1]} and ${this.names[3]}’s level`;
    this.banner.replaceChildren(h('b', {}, `Level ${levelText(level)}`), h('span', {}, whose), h('span', { class: 'wild' }, `Both ${levelText(level)}♥ are wild`));
    this.banner.hidden = false;
    this.banner.classList.remove('fade');
    announce(`Level ${levelText(level)}. ${whose}. The ${levelText(level)} of hearts are wild.`);
    await this.wait(1.5);
    this.banner.classList.add('fade');
    setTimeout(() => { if (this.banner.classList.contains('fade')) this.banner.hidden = true; }, 400);
  }

  /** A card swept face down into the heap in the middle */
  toPile(c, snap = false) {
    const k = this.pile++;
    const r = Math.sin(k * 12.9898 + 4.1) * 43758.5453;
    const j = r - Math.floor(r) - 0.5;
    const pose = { pos: new Vector3(MIDDLE.x + j * 0.012, pileY(k), MIDDLE.z + j * 0.008), quat: faceDown(j * 0.6), scale: 1, bend: 0, peel: 0 };
    if (snap) { this.table.deck.set(c, { ...pose, visible: true, glow: 0, dim: 0 }); this.table.setFace(c, null); return null; }
    this.table.deck.set(c, { glow: 0 });
    return pose;
  }

  async sweep(cards, duration = 0.3) {
    if (!cards.length) return;
    const poses = cards.map((c) => this.toPile(c));
    await this.table.move(cards, poses, { duration: this.fast ? 0.05 : duration, stagger: 0.008, flip: 'down' });
  }

  // --- tribute ---

  /** Tribute and its return, until the first lead */
  async tributePhase(state) {
    const t = this.table;
    this.phase = 'tribute';
    const tr = state.tribute;
    const n = this.names;
    const who = (s) => (s === 0 ? 'you' : n[s]);
    const lines = h('div', { class: 'lines' });
    const head = tr.kind === 'double'
      ? `${n[tr.payers[0]]} and ${who(tr.payers[1])} pay tribute: each gives their highest card, the higher to ${who(tr.receivers[0])}, the other to ${who(tr.receivers[1])}.`
      : `${n[tr.payers[0]]} finished last and ${tr.payers[0] === 0 ? 'give' : 'gives'} ${tr.payers[0] === 0 ? 'your' : 'their'} highest card to ${who(tr.receivers[0])}.`;
    this.tributeBox.replaceChildren(h('h3', {}, 'Tribute'), h('p', {}, head), lines);
    this.tributeBox.hidden = false;
    this.placeBadge();
    let s = state;
    while (s.phase === 'tribute') {
      await this.gate();
      const seat = s.turn;
      t.plates.setActing(seat);
      const move = seat === 0 ? await this.humanTribute(s) : await this.robotMove(seat, s);
      this.check();
      let res = apply(s, move);
      if (res.error) { console.warn('refused', move, res.error); res = apply(s, legal(s, seat)[0]); }
      s = res.state;
      this.state = s;
      await this.presentTribute(res.events, s, lines);
      if (this.afterEvents) await this.afterEvents(res.events, s);
      this.check();
    }
    t.plates.setActing(-1);
    await this.wait(0.8);
    this.tributeBox.hidden = true;
    this.placeBadge();
    return s;
  }

  /** Where a tribute card lies face up for all to see: in front of the seat that gave it */
  tributePose(seat, k = 0, count = 1) {
    return this.table.playPose(seat, k, count, { gap: CARD_W * 1.1 });
  }

  async presentTribute(events, state, lines) {
    const t = this.table;
    const n = this.names;
    for (const e of events) {
      if (e.type === 'tribute') {
        await t.play(e.seat, [e.card], [this.tributePose(e.seat)], { duration: this.fast ? 0.05 : 0.4 });
        this.tributeShown.add(e.card);
        t.plates.set(e.seat, { note: `Tribute ${cardText(e.card)}`, count: e.seat === 0 ? null : state.hands[e.seat].length });
        announce(`${n[e.seat]} ${e.seat === 0 ? 'give' : 'gives'} ${cardName(e.card)} as tribute`);
        await this.wait(0.5);
      } else if (e.type === 'assign') {
        for (const g of e.given) {
          lines.append(h('p', { class: 'ex' }, exchangeText(g, n)));
          if (g.to !== 0) t.setFace(g.card, g.card % 54);
          this.tributeShown.delete(g.card);
          await t.give(g.to, [g.card]);
          if (g.to !== 0) t.setFace(g.card, null);
          t.plates.set(g.to, { count: g.to === 0 ? null : state.hands[g.to].length });
        }
        if (this.grouped) this.regroup();
        await this.wait(0.3);
      } else if (e.type === 'return') {
        lines.append(h('p', { class: 'ex' }, exchangeText({ from: e.seat, to: e.to, card: e.card }, n)));
        await t.play(e.seat, [e.card], [this.tributePose(e.seat)], { duration: this.fast ? 0.05 : 0.4 });
        this.tributeShown.add(e.card);
        t.plates.set(e.seat, { note: `Gives back ${cardText(e.card)}` });
        announce(`${n[e.seat]} ${e.seat === 0 ? 'give' : 'gives'} back ${cardName(e.card)}`);
        await this.wait(0.6);
        this.tributeShown.delete(e.card);
        await t.give(e.to, [e.card]);
        if (e.to !== 0) t.setFace(e.card, null);
        this.updatePlates();
      } else if (e.type === 'lead') {
        lines.append(h('p', { class: 'lead' }, `${n[e.seat]} ${e.seat === 0 ? 'lead' : 'leads'}.`));
      }
    }
  }

  /** Your tribute (your highest card, ready selected) or your card back (any you choose), then Give */
  async humanTribute(state) {
    const t = this.table;
    const hand = t.hand;
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    const tr = state.tribute;
    const returning = tr.step === 'return';
    const got = returning ? tr.given.find((g) => g.to === 0) : null;
    for (;;) {
      const options = returning ? returnOptions(state.hands[0], state.level, got.card, state.options.returnRule) : tributeOptions(state.hands[0], state.level);
      const faces = new Set(options.map(faceOf));
      const ok = (c) => faces.has(faceOf(c));
      const info = returning
        ? `${this.names[got.from]} gave you ${cardName(got.card)}. Choose a card to give back${state.options.returnRule === 'ten' ? ' (a 10 or lower)' : ' (any other card)'}.`
        : tr.kind === 'double' ? `Tribute: your highest card (not a wild). The higher of the two goes to ${this.names[tr.receivers[0]]}, the other to ${this.names[tr.receivers[1]]}.`
          : `Tribute: your highest card (not a wild) goes to ${this.names[tr.receivers[0]]}.`;
      hand.setDim(loadSettings().dimUnplayable ? hand.cards.filter((c) => !ok(c)) : []);
      hand.tapToPlay = false;
      hand.onTap = null;
      hand.setEnabled(true);
      this.ui = { tribute: true };
      const move = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        let prev = [];
        const refresh = (cards) => {
          const c = cards[0];
          this.app.actions.update('give', { disabled: c === undefined, sub: c === undefined ? 'pick a card' : cardText(c) });
        };
        hand.onSelect = (cards) => {
          const added = cards.filter((c) => !prev.includes(c));
          let next = cards;
          if (added.length) {
            const c = added[added.length - 1];
            if (ok(c)) next = [c];
            else {
              this.app.sound.play('pass');
              toast(returning ? (faceOf(c) === faceOf(got.card) ? 'Give back a different card from the one you received.' : 'Give back a 10 or lower.') : isWild(c, state.level) ? 'A wild heart is never tribute: your highest other card goes.' : `Tribute is your highest card: ${cardText(options[0])}.`);
              next = prev;
            }
          } else if (cards.length > 1) next = [cards[cards.length - 1]];
          if (!sameCards(next, cards)) { prev = next; hand.select(next); return; }
          prev = next;
          refresh(next);
        };
        hand.onDoubleTap = (c) => { if (ok(c)) { hand.select([c]); resolve({ type: returning ? 'return' : 'tribute', seat: 0, card: c }); } };
        hand.onEnter = null;
        this.app.actions.ask([{ id: 'give', label: returning ? 'Give back' : 'Give', kind: 'primary', key: 'Enter', disabled: true, sub: 'pick a card' }], { info }).then((id) => {
          const c = hand.selectedCards()[0];
          if (id === 'give' && c !== undefined) resolve({ type: returning ? 'return' : 'tribute', seat: 0, card: c });
        });
        if (!returning) { prev = [options[0]]; hand.select([options[0]]); refresh([options[0]]); } else if (hand.selected.size) hand.clearSelection(); else refresh([]);
      });
      this.resolveHuman = null;
      this.ui = null;
      hand.onSelect = null;
      hand.onDoubleTap = null;
      hand.setEnabled(false);
      hand.setDim([]);
      this.app.actions.hide();
      this.check();
      if (!move) throw new Stopped();
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      hand.clearSelection();
      return move;
    }
  }

  // --- turns ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) {
      await this.think(seat, 0.3);
      const m = { ...scripted, seat };
      if (legal(state, seat).some((x) => sameMove(x, m)) || !apply(state, m).error) return m;
      console.warn('a scripted move that isn’t legal', m);
    }
    await this.botsReady;
    this.check();
    const v = view(state, seat);
    const moves = legal(state, seat);
    const level = this.levelFor(seat, seat === 2);
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona: this.robots[seat], seed: this.seed ? `${this.seed}-${this.match.hands.length}-${state.log.length}-${state.phase}-${seat}` : null, names: this.names }),
      this.think(seat, moves.length > 8 ? 0.7 : moves.length > 2 ? 0.4 : 0.15)
    ]);
    this.check();
    if (move && moves.some((m) => sameMove(m, move))) {
      return move.type === 'play' ? { type: 'play', seat, cards: move.cards, as: move.as } : move.type === 'pass' ? { type: 'pass', seat } : { type: move.type, seat, card: move.card };
    }
    return moves.find((m) => m.type === 'pass') ?? moves[0];
  }

  /** Your turn: select cards, then Play (naming the play, wilds and all), or Pass; Hint picks plays for you; Group arranges your hand */
  async humanMove(state) {
    const t = this.table;
    const hand = t.hand;
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    for (;;) {
      const moves = legal(state, 0);
      const plays = moves.filter((m) => m.type === 'play');
      const canPass = moves.some((m) => m.type === 'pass');
      const top = state.top;
      const by = top ? (top.seat === 0 ? 'your' : top.seat === 2 ? `your partner ${this.names[2]}’s` : `${this.names[top.seat]}’s`) : '';
      const what = top ? lowerFirst(describe(top.combo, state.level, top.cards)) : '';
      const base = !top ? (state.leads === 0 ? 'You lead: any play.' : 'Your lead: any play.')
        : top.seat === 2 && plays.length ? `Your partner’s ${what} is winning: pass, or beat it.`
          : plays.length ? `Beat ${by} ${what}, or pass.` : `Nothing you hold beats ${by} ${what}: pass.`;
      this.ui = { state, moves, plays, base, hints: this.hintOrder(state, moves), hintAt: -1, hinted: null };
      this.refreshDim();
      hand.tapToPlay = false;
      hand.onTap = null;
      hand.setEnabled(true);
      this.app.coach?.showHint(true);
      const picked = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        hand.onSelect = (cards) => this.updatePlay(cards);
        hand.onDoubleTap = (card) => {
          // The smallest legal play holding the card
          const options = plays.filter((m) => m.cards.includes(card));
          if (!options.length) { this.app.sound.play('pass'); toast(top ? `No play with ${cardText(card)} beats ${what}.` : `${cardText(card)} isn’t in any play.`); return; }
          hand.select(options[0].cards);
          resolve(options[0]);
        };
        hand.onEnter = null;
        this.app.actions.ask([
          { id: 'hint', label: 'Hint', kind: 'ghost', key: 'h', onClick: () => this.nextHint() },
          { id: 'group', label: this.grouped ? 'Sort' : 'Group', sub: this.grouped ? 'grouped' : 'by plays', kind: 'ghost', key: ['g', 's'], onClick: () => this.toggleGroup() },
          { id: 'pass', label: 'Pass', kind: 'pass', key: 'p', disabled: !canPass, sub: canPass ? '' : 'you lead' },
          { id: 'play', label: 'Play', kind: 'primary', key: 'Enter', disabled: true, sub: 'pick cards' }
        ], { info: base }).then((id) => {
          if (id === 'pass') resolve({ type: 'pass', seat: 0 });
          else if (id === 'play') resolve({ type: 'play', seat: 0, cards: hand.selectedCards(), as: null });
        });
        if (hand.selected.size) hand.clearSelection(); else this.updatePlay([]);
      });
      this.resolveHuman = null;
      hand.onSelect = null;
      hand.onDoubleTap = null;
      hand.setEnabled(false);
      this.app.actions.hide();
      this.app.coach?.showHint(false);
      const u = this.ui;
      this.ui = null;
      this.check();
      if (!picked) throw new Stopped();
      let move = picked;
      if (move.type === 'play' && !move.as) {
        // Which play the selection makes: the hint's, the only one, or the one you choose
        const read = readSelection(state, 0, move.cards);
        if (!read.options.length) { toast(read.why ?? 'That isn’t a play.'); continue; }
        if (u?.hinted && sameCards(u.hinted.cards, move.cards)) move.as = u.hinted.as;
        else if (read.options.length === 1) move.as = read.options[0].id;
        else {
          const chosen = await this.choose(read.options, move.cards, state.level);
          this.check();
          if (!chosen) continue;
          move.as = chosen.id;
        }
      }
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      hand.setDim([]);
      hand.setGlow([]);
      return move;
    }
  }

  /** The wilds could make more than one play of these cards: a small chooser asks which */
  async choose(options, cards, level) {
    this.choosing = options.map((o, i) => ({ id: `as-${i}`, as: o.id }));
    const id = await this.app.actions.ask([
      ...options.map((o, i) => ({ id: `as-${i}`, label: describe(o, level, cards).split(',')[0], sub: KIND_WORDS[o.type], kind: i === 0 ? 'primary' : 'ghost', key: String(i + 1) })),
      { id: 'back', label: 'Back', kind: 'ghost', key: 'Escape' }
    ], { info: `Your wild${options[0].wilds.length > 1 ? 's' : ''} can make more than one play: which?` });
    this.choosing = null;
    if (!id || id === 'back') return null;
    return options[Number(id.slice(3))];
  }

  /** The Play button and the line above it, for the cards selected now */
  updatePlay(cards) {
    const u = this.ui;
    if (!u || u.tribute) return;
    const a = this.app.actions;
    if (!cards.length) {
      a.update('play', { disabled: true, sub: 'pick cards' });
      a.setInfo(u.base);
      return;
    }
    const level = u.state.level;
    const read = readSelection(u.state, 0, cards);
    const hinted = u.hinted && sameCards(u.hinted.cards, cards) ? read.options.find((o) => o.id === u.hinted.as) : null;
    if (read.options.length) {
      const o = hinted ?? read.options[0];
      const name = describe(o, level, cards);
      const more = !hinted && read.options.length > 1;
      a.update('play', { disabled: false, sub: more ? `${read.options.length} ways: choose` : name });
      a.setInfo(more ? `Your wilds make ${read.options.map((x) => lowerFirst(describe(x, level, cards).split(',')[0])).join(' or ')}: Play to choose.`
        : u.state.top ? `${name} beats ${lowerFirst(describe(u.state.top.combo, level, u.state.top.cards))}.` : `${name}: Play to lead it.`);
      return;
    }
    const top = u.state.top?.combo;
    const any = read.why && !/doesn’t beat|Only a bigger|The play to beat/.test(read.why);
    a.update('play', { disabled: true, sub: any ? 'not a play' : top && top.bomb ? 'needs a bigger bomb' : 'doesn’t beat it' });
    a.setInfo(read.why ?? u.base);
  }

  /** Hint: the plays that beat the table, weakest first, bombs last (when leading: the coach's order), one per press */
  hintOrder(state, moves) {
    const plays = moves.filter((m) => m.type === 'play');
    if (state.top || plays.length <= 1 || !this.bots) return plays;
    try {
      const { scored } = this.bots.scoreMoves(view(state, 0), plays, { persona: COACH, names: this.names });
      const order = scored.filter((x) => x.move.type === 'play').sort((a, b) => b.score - a.score).map((x) => x.move);
      return [...order, ...plays.filter((m) => !order.includes(m))];
    } catch {
      return plays;
    }
  }

  nextHint() {
    const u = this.ui;
    if (!u || u.tribute) return;
    if (!u.hints.length) { toast('Nothing in your hand beats it: pass.'); return; }
    u.hintAt = (u.hintAt + 1) % u.hints.length;
    u.hinted = u.hints[u.hintAt];
    this.table.hand.select(u.hinted.cards);
  }

  /** Group: your hand as the plays a robot would make of it (bombs, straights, triples …); again to sort as before */
  toggleGroup() {
    const hand = this.table.hand;
    if (this.grouped) {
      this.grouped = false;
      hand.setGroups(null);
    } else {
      if (!this.bots) { toast('One moment…'); return; }
      this.grouped = true;
      this.regroup();
    }
    this.app.actions.update('group', { label: this.grouped ? 'Sort' : 'Group', sub: this.grouped ? 'grouped' : 'by plays' });
  }

  regroup() {
    const s = this.state;
    if (!this.bots || !s) return;
    this.table.hand.setGroups(this.bots.groupHand(this.table.hand.cards.slice(), s.level, s.played));
  }

  /** Dims the cards that are in no legal play (a setting), on your turn */
  refreshDim() {
    const hand = this.table.hand;
    const u = this.ui;
    if (!u || u.tribute || !loadSettings().dimUnplayable) { if (!u?.tribute) hand.setDim([]); return; }
    const used = new Set(u.plays.flatMap((m) => m.cards));
    // Every card is in some play when leading; following, a card is playable if any play beating the table can use its face
    const faces = new Set([...used].map(faceOf));
    hand.setDim(u.state.top ? hand.cards.filter((c) => !faces.has(faceOf(c)) && !(isWild(c, u.state.level) && u.plays.some((m) => m.cards.some((x) => isWild(x, u.state.level))))) : []);
  }

  /** A tap on the empty table clears your selection */
  onTableTap() {
    if (!this.resolveHuman || !this.table.hand.selected.size || this.app.stage.viewControl?.zoomed) return false;
    this.table.hand.clearSelection();
    return true;
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    const n = this.names;
    for (const e of events) {
      this.check();
      if (e.type === 'play') {
        const before = this.onTable.get(e.seat) ?? [];
        if (before.length) { this.onTable.delete(e.seat); await this.sweep(before, 0.22); }
        // The play it beat steps down
        const old = this.topCards.filter((c) => [...this.onTable.values()].some((cards) => cards.includes(c)));
        if (old.length) {
          const seat = [...this.onTable.entries()].find(([, cards]) => cards.includes(old[0]))[0];
          t.glow([]);
          t.move(old, (k, cnt) => t.playPose(seat, k, cnt, { gap: GAP }), { duration: 0.15, lift: 0 });
        }
        const shape = this.isPortrait();
        await t.play(e.seat, e.cards, (k, cnt) => t.playPose(e.seat, k, cnt, { raise: RAISE, gap: GAP }), { duration: this.fast ? 0.05 : 0.34, stagger: this.fast ? 0 : 0.03 });
        this.onTable.set(e.seat, e.cards);
        this.topCards = e.cards;
        if (shape !== this.isPortrait()) t.move(e.cards, (k, cnt) => t.playPose(e.seat, k, cnt, { raise: RAISE, gap: GAP }), { duration: 0.2, lift: 0 });
        t.glow(e.cards, e.combo.bomb ? 0.55 : 0.32);
        const count = state.hands[e.seat].length;
        t.plates.set(e.seat, { note: shortLabel(e.cards, e.combo, state.level), count: e.seat === 0 ? null : count });
        if (e.seat === 0 && this.grouped) this.regroup();
        announce(`${n[e.seat]} ${e.seat === 0 ? 'play' : 'plays'} ${lowerFirst(describe(e.combo, state.level, e.cards))}${e.seat !== 0 && count > 0 && count <= 4 ? `. ${n[e.seat]} has ${count} left` : ''}`);
        if (e.combo.bomb) { this.app.sound.play('snap'); if (!this.fast) toast(`${n[e.seat]}: ${lowerFirst(describe(e.combo, state.level, e.cards))}!`, 1.6); }
      } else if (e.type === 'pass') {
        t.plates.set(e.seat, { note: 'Pass' });
        announce(`${n[e.seat]} ${e.seat === 0 ? 'pass' : 'passes'}`);
      } else if (e.type === 'round') {
        await this.wait(0.45);
        t.glow([]);
        const cards = [...this.onTable.values()].flat();
        this.onTable.clear();
        this.topCards = [];
        await this.sweep(cards);
        t.plates.clearNotes();
        t.plates.set(e.leader, { note: e.jiefeng ? 'Leads for partner' : 'Leads' });
        if (e.jiefeng) toast(`${n[e.winner]} ${e.winner === 0 ? 'are' : 'is'} out and nobody beat it: the lead goes to ${e.winner === 0 ? 'your' : 'their'} partner, ${e.leader === 0 ? 'you' : n[e.leader]} (jiefeng).`, 3);
        announce(`${n[e.winner]} ${e.winner === 0 ? 'win' : 'wins'} the round. ${n[e.leader]} ${e.leader === 0 ? 'lead' : 'leads'}`);
      } else if (e.type === 'out') {
        t.plates.set(e.seat, { winner: e.place === 1, out: e.place > 1, note: `${ordinal(e.place)} out!`, count: e.seat === 0 ? null : 0 });
        if (!state.over) toast(`${n[e.seat]} ${e.seat === 0 ? 'are' : 'is'} out ${ordinal(e.place)}!`, 1.8);
      } else if (e.type === 'over') {
        const ours = e.result.team === 0;
        this.app.sound.play(ours ? 'win' : 'lose');
        t.glow([]);
        // The cards still held turn up where they sit
        for (let s = 1; s < 4; s++) {
          const cards = sortCards(state.hands[s], state.level);
          if (!cards.length) continue;
          t.fans.set(s, cards);
          for (const c of cards) t.deck.set(c, { glow: 0 });
          await t.move(cards, (k, cnt) => ({ ...t.fanPose(s, k, cnt), quat: faceUp(0) }), { duration: this.fast ? 0.05 : 0.3 });
          for (const c of cards) t.setFace(c, c % 54);
        }
      }
      if (e.type === 'play' || e.type === 'pass') await this.wait(e.type === 'play' ? 0.15 : 0.08);
    }
    this.updatePlates();
  }

  updatePlates() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < 4; seat++) this.table.plates.set(seat, { count: seat === 0 ? null : s.hands[seat].length });
  }

  // --- the score badge ---

  updateBadge() {
    const m = this.match;
    const chip = (team) => {
      const decl = m.declarers === team;
      const tries = m.failures[team] && m.levels[team] === ACE_LEVEL ? ` · try ${m.failures[team] + 1}/3` : '';
      return h('span', { class: `team${decl ? ' decl' : ''}${team === 0 ? ' us' : ''}`, title: decl ? 'Declarers: this hand is played at their level' : '' },
        h('small', {}, team === 0 ? 'Us' : 'Them'), h('b', {}, levelText(m.levels[team])), tries ? h('small', {}, tries) : null);
    };
    const playing = this.state ? levelText(this.state.level) : levelText(handLevel(m));
    this.badge.replaceChildren(chip(0), h('span', { class: 'now' }, h('small', {}, 'Level'), h('b', {}, playing)), chip(1));
    this.badge.hidden = false;
    this.placeBadge();
  }

  /** Top left under the version on a wide screen; under the seats' band on an upright phone (the tribute panel below it) */
  placeBadge() {
    const st = this.app.stage;
    const portrait = this.isPortrait();
    const band = this.table.plates.band?.bottom ?? 0;
    const b = this.badge;
    if (portrait) {
      b.style.left = '50%';
      b.style.top = `${band + 2}px`;
      b.style.transform = 'translateX(-50%)';
      // The shared toasts drop below the badge, instead of covering it and the plates
      if (!b.hidden) this.app.ui.style.setProperty('--gd-toast-top', `${Math.round(b.getBoundingClientRect().bottom + 6)}px`);
    } else {
      this.app.ui.style.removeProperty('--gd-toast-top');
      b.style.left = 'calc(10px + var(--safe-l))';
      b.style.top = `calc(${st.height <= 480 ? 24 : 30}px + var(--safe-t))`;
      b.style.transform = '';
    }
    const box = this.tributeBox;
    if (!box.hidden && !b.hidden) {
      const r = b.getBoundingClientRect();
      box.style.top = `${Math.round(r.bottom + 6)}px`;
    }
  }

  // --- results ---

  async showHandResult(s, entry) {
    // A toast from the last round (a jiefeng, a bomb) would be stale over the result
    document.querySelector('#ui > .toast')?.classList.add('gone');
    const n = this.names;
    const ours = entry.team === 0;
    const winners = ours ? `You and ${n[2]}` : `${n[1]} and ${n[3]}`;
    const rows = entry.order.map((seat, k) => [`${k === 3 && entry.finish === 2 ? 'Last' : ordinal(k + 1)}${k === 2 && entry.finish === 2 ? ' (last)' : ''}`, n[seat], teamOf(seat) === 0 ? 'plus' : '']);
    if (entry.finish === 2) rows.splice(2, 2, ['Last', `${n[entry.order[2]]}, ${n[entry.order[3]]}`, '']);
    rows.push(['Us', `${levelText(entry.before[0])} → ${levelText(entry.after[0])}`, entry.team === 0 ? 'plus' : '']);
    rows.push(['Them', `${levelText(entry.before[1])} → ${levelText(entry.after[1])}`, entry.team === 1 ? 'minus' : '']);
    const over = this.match.over;
    const sub = entry.won ? `${winners} won at A with a ${finishText(entry.finish)} finish.`
      : `A ${finishText(entry.finish)} finish: ${ours ? 'your team goes' : 'they go'} up ${entry.gain} level${entry.gain === 1 ? '' : 's'}${entry.after[entry.team] === ACE_LEVEL ? ' to A' : ''}.${entry.dropped !== null ? ` ${entry.dropped === 0 ? 'Your team' : 'They'} failed at A three times: back to 2.` : ''}`;
    const what = await showResult(this.app, {
      title: entry.won ? (ours ? 'You won the match!' : `${winners} won the match`) : ours ? 'Your team went out first!' : `${winners} went out first`,
      sub, rows,
      why: loadSettings().hints || this.mode === 'lesson' ? explainHand(s, entry, n, this.options) : null,
      next: this.mode === 'lesson' ? 'Next' : over ? 'See the result' : 'Next hand', sheet: () => this.app.openSheet(() => { this.app.hidePanel('playing'); })
    });
    if (what === 'hidden') throw new Stopped();
  }

  async showMatchResult() {
    const m = this.match;
    const won = m.winner === 0;
    if (this.mode === 'play') bumpStats({ played: 1, won: won ? 1 : 0 });
    this.app.sound.play(won ? 'win' : 'lose');
    await showResult(this.app, {
      title: won ? 'You won the match!' : `${this.names[1]} and ${this.names[3]} won the match`,
      sub: `After ${m.hands.length} hands${m.start ? ', from 10' : ''}.`,
      rows: [['Us', levelText(m.levels[0]), won ? 'plus' : ''], ['Them', levelText(m.levels[1]), won ? '' : 'plus']],
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    return {
      title: 'Score sheet', sub: `Levels from ${levelText(m.start)} to A: win a hand at your A with a 1-2 or 1-3`,
      body: sheetBox({
        columns: ['Level', 'Won', 'Us', 'Them'],
        rows: m.hands.map((x, i) => [`Hand ${i + 1}`, `${levelText(x.played)}${x.declarers === null ? '' : x.declarers === 0 ? ' (us)' : ' (them)'}`, `${x.team === 0 ? 'Us' : 'Them'} ${finishText(x.finish)}${x.won ? ' ★' : ''}`, levelText(x.after[0]), levelText(x.after[1])]),
        totals: ['', '', levelText(m.levels[0]), levelText(m.levels[1])],
        note: `A 1-2 finish is worth ${this.options.jump} levels, a 1-3 two, a 1-4 one. The winners become declarers: the next hand is played at their level.${m.failures.some((x) => x) ? ` Failed tries at A: us ${m.failures[0]}, them ${m.failures[1]}.` : ''}`
      })
    };
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.turn !== 0 || s.over || !this.resolveHuman || !this.bots) return null;
    const move = this.bots.decide(view(s, 0), { level: this.bots.COACH_LEVEL, persona: COACH, seed: `hint-${s.log.length}`, names: this.names });
    if (!move) return null;
    const hand = this.table.hand;
    return {
      text: move.reason,
      move,
      show: () => {
        const cards = move.type === 'play' ? move.cards : move.card !== undefined ? [move.card] : [];
        hand.setGlow(cards);
        if (cards.length) {
          if (this.ui && move.type === 'play') this.ui.hinted = { cards: move.cards, as: move.as };
          hand.select(cards);
        }
      },
      hide: () => { hand.setGlow([]); }
    };
  }

  avoidRects() {
    const t = this.table;
    const rects = [];
    for (const cards of this.onTable.values()) {
      for (const c of cards) {
        const r = t.cardRect(c);
        rects.push({ left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6 });
      }
    }
    for (const el of [this.badge, this.tributeBox]) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 1 });
    }
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const mine = s.turn === 0 && !s.over && !!this.resolveHuman;
    const hand = this.table.hand;
    const tr = s.tribute;
    return {
      phase: this.phase, players: 4, turn: s.turn, myTurn: mine, hand: sortCards(s.hands[0], s.level), selected: mine ? hand.selectedCards() : [],
      legal: mine ? legal(s, 0) : [], level: s.level, levels: this.match.levels.slice(), declarers: this.match.declarers,
      wilds: s.hands[0].filter((c) => faceOf(c) === s.level * 4 + HEARTS),
      top: s.top ? { seat: s.top.seat, cards: s.top.cards.slice(), label: describe(s.top.combo, s.level, s.top.cards), type: s.top.combo.type, as: s.top.combo.id } : null,
      table: Object.fromEntries([...this.onTable.entries()].map(([seat, cards]) => [seat, cards.slice()])), counts: s.hands.map((x) => x.length),
      // Every card face up on the table (the plays, a tribute card crossing over) with its rectangle on screen (CSS px, centre and size)
      rects: Object.fromEntries([...[...this.onTable.values()].flat(), ...this.tributeShown].map((c) => { const r = this.table.cardRect(c); return [c, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }]; })),
      tributeShown: [...this.tributeShown],
      out: s.out.slice(), leads: s.leads, passed: s.passed.slice(),
      tribute: tr ? { kind: tr.kind, anti: tr.anti, step: tr.step ?? 'pay', payers: tr.payers.slice(), receivers: tr.receivers.slice(), given: tr.given.map((g) => ({ ...g })), returned: tr.returned.map((g) => ({ ...g })) } : null,
      choosing: this.choosing ?? null, grouped: this.grouped, hands: this.match.hands.length, matchOver: this.match.over, options: this.options, over: s.over
    };
  }
}

export { cardText };
