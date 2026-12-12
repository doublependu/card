// Big Two at the table: the match, each hand's deal, the turns (robots in their worker, you through your hand and the action bar), and
// what the table shows: each player's last play in front of them, the play to beat raised and lit, the round's plays swept to the
// middle when everyone passes, and a player down to one card glowing amber. Lessons run the same controller with a stacked deck and
// scripted robots. In a room (shared/src/net/room-page.js) the same drawing runs from this page's masked state, and `me` is your seat
// there (0 offline).

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { newMatch, addHand } from '@card/shared/rules/match.js';
import { cardText, cardsText } from '@card/shared/cards/ids.js';
import { loadSettings, saveSettings, ruleSettings, bumpStats, saveMatch } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, legalFromView, classify, describe, playFor, whyNot, sizeWords, THREE_D, ALL, sortCards, value, KIND_NAMES } from './rules/bigtwo.js';
import { decide, scoreMoves, COACH_LEVEL } from './bots/decide.js';
import { explainHand, penaltyText } from './explain.js';

/** The middle of the table: the deck before the deal, and the round's plays once they're swept aside */
export const MIDDLE = { x: 0, z: 0 };
const GAP = 0.024; // how far apart the cards of a play lie, so every index shows
const RAISE = 0.004; // the play to beat sits a little higher

/** What the camera frames: the seats' fans and every play row, five cards wide */
export function bigTwoFit(table) {
  const pts = table.defaultFitPoints();
  const half = 2 * GAP + CARD_W / 2;
  for (let s = 0; s < table.seating.n; s++) {
    const p = table.playSpot(s);
    pts.push(new Vector3(p.x - half, FELT_Y, p.z - CARD_H / 2), new Vector3(p.x + half, FELT_Y, p.z + CARD_H / 2));
  }
  return pts;
}

/** A short name for a play, for the seat's plate: the cards for up to three, the kind for five */
export function shortLabel(cards) {
  const c = classify(cards);
  if (!c) return cardsText(cards);
  if (c.size <= 3) return cardsText(cards);
  return KIND_NAMES[c.kind].replace(/^./, (x) => x.toUpperCase());
}

const sameMove = (a, b) => a.type === b.type && (a.type === 'pass' || (a.cards.length === b.cards.length && a.cards.every((c) => b.cards.includes(c))));

export class BigTwoGame extends Controller {
  /** options: { mode, seed, players, rules (overrides), match (a saved match to resume) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.players = options.players ?? Number(rules.players ?? 4);
    this.options = { players: this.players, passFinal: !!rules.passFinal, target: Number(rules.target ?? 30) };
    this.rng = this.seed ? seededRng(`big-two-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(this.players, this.seed ? seededRng(`seats-${this.seed}`) : null);
    // Your seat, and each seat's name and colour (offline: you at 0, the robots round the table)
    this.me = 0;
    this.names = this.robots.map((r, s) => (s === 0 ? 'You' : r.name));
    this.colors = this.robots.map((r) => r.look.body);
    this.cancelled = false;
    this.match = options.match ?? newMatch({ players: this.players, target: this.options.target, dealer: this.players - 1, lowWins: true });
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.onTable = new Map(); // seat → its play this round, face up in front of it
    this.topCards = [];
    this.pile = 0; // cards swept to the middle this hand
    this.ui = null; // your turn's moves and baseline info, while it's your turn
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    // Turning a phone moves the play spots (they gather round the middle when upright): the plays on the table follow
    this.portrait = this.isPortrait();
    this.onResize = () => this.replaceTable();
    app.stage.onResize.add(this.onResize);
  }

  /** As the shared table decides it (table.playSpot) */
  isPortrait() {
    const st = this.app.stage;
    return st.height > st.width * 1.05;
  }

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
    this.resolveHuman?.(null);
    this.host.dispose();
    const hand = this.table.hand;
    hand.onSelect = null;
    hand.onDoubleTap = null;
    hand.onEnter = null;
    hand.setEnabled(false);
  }

  // --- the match ---

  async run() {
    this.setupSeats();
    while (!this.match.over) {
      await this.playHand();
      this.check();
      if (this.mode === 'play') saveMatch(this.match.over ? null : { players: this.players, options: this.options, match: this.match });
      await this.showHandResult();
      this.check();
    }
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== this.players || t.seating.direction !== 'ccw') t.setSeats(this.players, { direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', warnAt: 1, out: false, winner: false, acting: false }));
  }

  /** One hand, from the shuffle to the last card. `deck` stacks it and `prepare(state)` can start it mid-hand (lessons, tests). */
  async playHand({ deck = null, prepare = null } = {}) {
    const t = this.table;
    this.phase = 'deal';
    const state = create(this.options, this.rng, { deck, dealer: this.match.dealer });
    prepare?.(state);
    this.state = state;
    this.onTable.clear();
    this.topCards = [];
    this.pile = 0;
    t.hand.reserve(Math.max(...state.hands.map((x) => x.length)));
    t.plates.clearNotes();
    this.robots.forEach((r, s) => t.plates.set(s, { out: false, winner: false }));
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.check();
    this.phase = 'play';
    this.updatePlates();
    let s = state;
    while (!s.over) {
      await this.gate();
      const seat = s.turn;
      t.plates.setActing(seat);
      const move = seat === this.me ? await this.humanMove(s) : await this.robotMove(seat, s);
      this.check();
      let res = apply(s, move);
      if (res.error) {
        // A move the rules refused (shouldn't happen): the first legal move instead
        console.warn('refused', move, res.error);
        res = apply(s, legal(s, seat).find((m) => m.type === 'pass') ?? legal(s, seat)[0]);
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

  /** The deal: round the table from the dealer's right, then the spare card (three players) to the 3♦'s holder */
  async dealAnimation(state) {
    const t = this.table;
    const n = state.n;
    const first = (state.dealer + 1) % n;
    const dealt = state.hands.map((h, s) => (state.spare && s === state.spare.to ? h.filter((c) => c !== state.spare.card) : h.slice()));
    const order = [];
    const each = Math.max(...dealt.map((x) => x.length));
    for (let r = 0; r < each; r++) for (let p = 0; p < n; p++) { const seat = (first + p) % n; if (r < dealt[seat].length) order.push([seat, dealt[seat][r]]); }
    // Cards already played (a lesson that starts mid-hand) lie in the middle; the deck squares up there in dealing order
    const inHands = new Set(state.hands.flat());
    for (const c of state.played) this.toPile(c, true);
    const pile = [...order.map(([, c]) => c), ...(state.spare ? [state.spare.card] : []), ...ALL.filter((c) => !inHands.has(c) && !state.played.includes(c))];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k, { spot: MIDDLE }), visible: true, glow: 0 }));
    await t.deal(order, { gap: this.fast ? 0.004 : 0.045 });
    this.check();
    if (state.spare) {
      const { card, to } = state.spare;
      t.setFace(card, card);
      await t.move([card], [{ ...t.stackPose(0, { spot: MIDDLE, up: true }), pos: new Vector3(MIDDLE.x, pileY(2), MIDDLE.z) }], { duration: 0.3, lift: 0.03 });
      const mine = to === t.handSeat;
      toast(`The spare card, ${cardText(card)}, goes to ${mine ? 'you' : this.names[to]}: ${card === THREE_D ? 'the 3♣’s holder' : 'the 3♦’s holder'}.`, 2.4);
      await this.wait(0.9);
      if (!mine) t.setFace(card, null);
      await t.give(to, [card]);
    }
    for (const c of ALL) if (!inHands.has(c) && !state.played.includes(c)) t.deck.set(c, { visible: false });
    this.check();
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

  /** Sweeps cards on the table into the middle */
  async sweep(cards, duration = 0.3) {
    if (!cards.length) return;
    const poses = cards.map((c) => this.toPile(c));
    await this.table.collect(cards, poses, { duration: this.fast ? 0.05 : duration, flip: 'down' });
  }

  // --- turns ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) {
      await this.think(seat, 0.3);
      const m = { ...scripted, seat };
      if (legal(state, seat).some((x) => sameMove(x, m))) return m;
      console.warn('a scripted move that isn’t legal', m);
    }
    const v = view(state, seat);
    const moves = legal(state, seat);
    const level = this.levelFor(seat);
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona: this.robots[seat], seed: this.seed ? `${this.seed}-${this.match.hands.length}-${state.log.length}-${seat}` : null, names: this.names }),
      this.think(seat, moves.length > 6 ? 0.7 : moves.length > 2 ? 0.4 : 0.15)
    ]);
    this.check();
    if (move && moves.some((m) => sameMove(m, move))) return { type: move.type, seat, cards: move.cards };
    return moves.find((m) => m.type === 'pass') ?? moves[0];
  }

  /** Your turn: select cards (the 3♦ is ready on the opening lead), then Play, or Pass; Hint picks plays for you; a double tap plays */
  async humanMove(state) {
    const t = this.table;
    const hand = t.hand;
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    const me = this.me;
    for (;;) {
      if (this.cancelled) throw new Stopped();
      const moves = legal(state, me);
      const plays = moves.filter((m) => m.type === 'play');
      const canPass = moves.some((m) => m.type === 'pass');
      const top = state.top;
      const opening = state.leads === 0 && !top && hand.cards.includes(THREE_D);
      const by = top ? (top.seat === me ? 'your' : `${this.names[top.seat]}’s`) : '';
      const base = opening ? 'You hold the 3♦: lead it, alone or in a combination.'
        : !top ? 'Your lead: a single, a pair, a triple or a five-card hand.'
          : plays.length ? `Beat ${by} ${describeLower(top.combo)}, or pass.` : `Nothing you hold beats ${by} ${describeLower(top.combo)}: pass.`;
      this.ui = { state, moves, plays, base, hints: this.hintOrder(state, moves), hintAt: -1 };
      this.refreshDim();
      hand.tapToPlay = false;
      hand.onTap = null;
      hand.setEnabled(true);
      if (this.hints !== false) this.app.coach?.showHint(true);
      const move = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        hand.onSelect = (cards) => this.updatePlay(cards);
        hand.onDoubleTap = (card) => {
          // The smallest legal play holding the card
          const options = plays.filter((m) => m.cards.includes(card));
          if (!options.length) { this.app.sound.play('pass'); toast(top ? `No play with ${cardText(card)} beats ${describeLower(top.combo)}.` : `${cardText(card)} can’t lead: the first play must include the 3♦.`); return; }
          hand.select(options[0].cards);
          resolve(options[0]);
        };
        hand.onEnter = null;
        this.app.actions.ask([
          { id: 'hint', label: 'Hint', kind: 'ghost', key: 'h', onClick: () => this.nextHint() },
          { id: 'sort', label: 'Sort', sub: hand.sort === 'suit' ? 'by suit' : 'by rank', kind: 'ghost', key: 's', onClick: () => this.toggleSort() },
          { id: 'pass', label: 'Pass', kind: 'pass', key: 'p', disabled: !canPass, sub: canPass ? '' : 'you lead' },
          { id: 'play', label: 'Play', kind: 'primary', key: 'Enter', disabled: true, sub: 'pick cards' }
        ], { info: base }).then((id) => {
          if (id === 'pass') resolve({ type: 'pass', seat: me });
          else if (id === 'play') resolve(playFor(moves, hand.selectedCards()));
        });
        if (opening) hand.select([THREE_D]); else if (hand.selected.size) hand.clearSelection(); else this.updatePlay([]);
      });
      this.resolveHuman = null;
      hand.onSelect = null;
      hand.onDoubleTap = null;
      hand.setEnabled(false);
      this.app.actions.hide();
      this.app.coach?.showHint(false);
      this.ui = null;
      this.check();
      if (!move) throw new Stopped();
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

  /** The Play button and the line above it, for the cards selected now */
  updatePlay(cards) {
    const u = this.ui;
    if (!u) return;
    const a = this.app.actions;
    if (!cards.length) {
      a.update('play', { disabled: true, sub: 'pick cards' });
      a.setInfo(u.base);
      return;
    }
    const combo = classify(cards);
    const move = playFor(u.moves, cards);
    if (move) {
      a.update('play', { disabled: false, sub: describe(combo) });
      a.setInfo(u.state.top ? `${describe(combo)} beats ${describeLower(u.state.top.combo)}.` : `${describe(combo)}: Play to lead it.`);
      return;
    }
    const top = u.state.top?.combo;
    const short = !combo ? 'not a play' : top && combo.size !== top.size ? `needs ${sizeWords(top.size)}` : top ? 'too low' : 'needs the 3♦';
    a.update('play', { disabled: true, sub: short });
    a.setInfo(whyNot(u.state, this.me, cards) ?? u.base);
  }

  /** Hint: the plays that beat the table, weakest first (when leading: the plays the coach likes best, in order), one per press */
  hintOrder(state, moves) {
    const plays = moves.filter((m) => m.type === 'play');
    if (state.top || plays.length <= 1) return plays;
    const scored = scoreMoves(view(state, this.me), plays, { persona: COACH, names: this.names });
    return scored.sort((a, b) => b.score - a.score).map((x) => x.move);
  }

  nextHint() {
    const u = this.ui;
    if (!u) return;
    if (!u.hints.length) { toast('Nothing in your hand beats it: pass.'); return; }
    u.hintAt = (u.hintAt + 1) % u.hints.length;
    this.table.hand.select(u.hints[u.hintAt].cards);
  }

  toggleSort() {
    const hand = this.table.hand;
    const next = hand.sort === 'rank' ? 'suit' : 'rank';
    hand.setSort(next);
    saveSettings({ sort: next });
    this.app.actions.update('sort', { sub: next === 'suit' ? 'by suit' : 'by rank' });
  }

  /** Dims the cards that are in no legal play (a setting), on your turn */
  refreshDim() {
    const hand = this.table.hand;
    const u = this.ui;
    if (!u || !loadSettings().dimUnplayable) { hand.setDim([]); return; }
    const used = new Set(u.plays.flatMap((m) => m.cards));
    hand.setDim(hand.cards.filter((c) => !used.has(c)));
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
    this.state = state;
    const me = t.handSeat;
    const who = (seat) => (seat === me ? 'You' : this.names[seat]);
    for (const e of events) {
      this.check();
      if (e.type === 'play') {
        const name = who(e.seat);
        const before = this.onTable.get(e.seat) ?? [];
        if (before.length) { this.onTable.delete(e.seat); await this.sweep(before, 0.22); }
        // The play it beat steps down
        const old = this.topCards.filter((c) => [...this.onTable.values()].some((cards) => cards.includes(c)));
        if (old.length) {
          const seat = [...this.onTable.entries()].find(([, cards]) => cards.includes(old[0]))[0];
          t.glow([]);
          t.move(old, (k, n) => t.playPose(seat, k, n, { gap: GAP }), { duration: 0.15, lift: 0 });
        }
        const shape = this.isPortrait();
        await t.play(e.seat, e.cards, (k, n) => t.playPose(e.seat, k, n, { raise: RAISE, gap: GAP }), { duration: this.fast ? 0.05 : 0.34, stagger: this.fast ? 0 : 0.035 });
        this.onTable.set(e.seat, e.cards);
        this.topCards = e.cards;
        // The phone turned while the cards were in the air
        if (shape !== this.isPortrait()) t.move(e.cards, (k, n) => t.playPose(e.seat, k, n, { raise: RAISE, gap: GAP }), { duration: 0.2, lift: 0 });
        t.glow(e.cards, 0.32);
        const count = state.hands[e.seat].length;
        t.plates.set(e.seat, { note: shortLabel(e.cards), count: e.seat === me ? null : count });
        this.markLastCard(state);
        announce(`${name} ${e.seat === me ? 'play' : 'plays'} ${describe(e.combo)}${e.seat !== me && count === 1 ? `. ${name} has one card left` : ''}`);
        if (e.seat !== me && count === 1 && !state.over) this.app.sound.play('select');
      } else if (e.type === 'pass') {
        t.plates.set(e.seat, { note: 'Pass' });
        announce(`${who(e.seat)} ${e.seat === me ? 'pass' : 'passes'}`);
      } else if (e.type === 'round') {
        // Everyone else passed: the round's plays are swept aside, and its winner leads
        await this.wait(0.45);
        t.glow([]);
        const cards = [...this.onTable.values()].flat();
        this.onTable.clear();
        this.topCards = [];
        await this.sweep(cards);
        t.plates.clearNotes();
        t.plates.set(e.leader, { note: 'Leads' });
        announce(`${who(e.winner)} ${e.winner === me ? 'win' : 'wins'} the round and ${e.winner === me ? 'lead' : 'leads'}`);
      } else if (e.type === 'out') {
        t.plates.set(e.seat, { winner: true, note: 'Out!' });
      } else if (e.type === 'over') {
        this.app.sound.play(e.winner === me ? 'win' : me < 0 ? 'play' : 'lose');
        t.glow([]);
        // Everyone's cards turn up where they sit
        for (let s = 0; s < state.n; s++) {
          if (s === me) continue;
          const cards = sortCards(state.hands[s]);
          if (!cards.length) continue;
          t.fans.set(s, cards);
          for (const c of cards) t.deck.set(c, { glow: 0 });
          await t.move(cards, (k, n) => ({ ...t.fanPose(s, k, n), quat: faceUp(0) }), { duration: this.fast ? 0.05 : 0.3 });
          for (const c of cards) t.setFace(c, c);
        }
      }
      if (e.type === 'play' || e.type === 'pass') await this.wait(e.type === 'play' ? 0.15 : 0.08);
    }
    this.updatePlates();
  }

  /** A robot down to one card: its plate glows amber (warnAt) and so does its last card */
  markLastCard(state) {
    for (let s = 0; s < state.n; s++) {
      if (s === this.table.handSeat) continue;
      const h = state.hands[s];
      if (h.length === 1 && !state.over) this.table.deck.set(h[0], { glow: 0.7 });
    }
  }

  updatePlates() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < s.n; seat++) this.table.plates.set(seat, { count: seat === this.table.handSeat ? null : s.hands[seat].length });
  }

  // --- results ---

  async showHandResult() {
    const s = this.state;
    const scores = s.scores;
    const name = (seat) => this.robots[seat].name;
    addHand(this.match, { scores, note: `${name(s.winner)} went out` });
    if (this.mode === 'play') bumpStats({ hands: 1, handsWon: s.winner === 0 ? 1 : 0, penalty: scores[0], bestRun: 0 });
    const rows = s.hands.map((hh, seat) => [`${name(seat)}${seat === s.winner ? ' (out)' : ''}`, seat === s.winner ? 'out' : penaltyText(hh.length), seat === s.winner ? 'plus' : scores[seat] >= 10 ? 'minus' : '']);
    rows.push(['Match', this.match.totals.map((x, i) => `${name(i)} ${x}`).join(' · ')]);
    const over = this.match.over;
    const mine = s.hands[0].length;
    const what = await showResult(this.app, {
      title: s.winner === 0 ? 'You went out!' : `${name(s.winner)} went out`,
      sub: s.winner === 0 ? 'No penalty for you: the others pay for the cards they still hold.' : `You had ${mine} card${mine === 1 ? '' : 's'} left: ${scores[0]} penalty point${scores[0] === 1 ? '' : 's'}.`,
      rows, why: loadSettings().hints || this.mode === 'lesson' ? explainHand(s, this.robots.map((r, i) => (i === 0 ? 'You' : r.name))) : null,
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
      title: won ? 'You won the match!' : `${this.robots[m.winner].name} won the match`,
      sub: `Lowest penalty total when someone reached ${m.target}, after ${m.hands.length} hands.`,
      rows: m.totals.map((x, i) => [this.robots[i].name, String(x), i === m.winner ? 'plus' : '']),
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    const names = this.robots.map((r) => r.name);
    return {
      title: 'Score sheet', sub: `Penalty points: the lowest total wins when someone reaches ${m.target}`,
      body: sheetBox({
        columns: names, rows: m.hands.map((hh, i) => [`Hand ${i + 1}`, ...hh.scores.map((x) => (x ? String(x) : '·'))]), totals: m.totals,
        note: 'Cards left when someone goes out: 1 point a card for 1-9, 2 a card for 10-12, 3 a card for 13 or more. · means went out.'
      })
    };
  }

  // --- in a room: shared/src/net/room-page.js draws this page's masked state through these ---

  /** The seats: `me` drawn at the bottom, `hand` the seat whose cards are your hand (-1 watching), each seat's name and colour */
  seatRoom({ n, me, hand, names, colors }) {
    const t = this.table;
    this.players = n;
    this.me = hand;
    this.names = names;
    this.colors = colors;
    t.setSeats(n, { me, hand, direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', tag: '', warnAt: 1, out: false, winner: false, acting: false }));
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up */
  lay(state) {
    const t = this.table;
    this.state = state;
    this.phase = state.over ? 'result' : 'play';
    const me = t.handSeat;
    t.hand.reserve(Math.max(...state.hands.map((x) => x.length), 13));
    t.fans.clear();
    t.glow([]);
    for (let s = 0; s < state.n; s++) {
      if (s === me) continue;
      const cards = state.over ? sortCards(state.hands[s]) : state.hands[s];
      t.fans.set(s, cards.slice());
      cards.forEach((c, k) => {
        t.deck.set(c, { ...t.fanPose(s, k, cards.length), ...(state.over ? { quat: faceUp(0) } : {}), visible: true, glow: 0, dim: 0 });
        t.setFace(c, state.over ? c : null);
      });
    }
    // The round's plays in front of their seats (the play to beat raised), and the rounds before swept face down into the middle
    this.onTable.clear();
    this.topCards = [];
    this.pile = 0;
    if (state.top) {
      state.last.forEach((x, seat) => { if (Array.isArray(x)) this.onTable.set(seat, sortCards(x)); });
      this.topCards = this.onTable.get(state.top.seat) ?? state.top.cards.slice();
    }
    const showing = new Set([...this.onTable.values()].flat());
    for (const c of state.played) if (!showing.has(c)) this.toPile(c, true);
    for (const [seat, cards] of this.onTable) {
      const raise = cards === this.topCards ? RAISE : 0;
      cards.forEach((c, k) => {
        t.deck.set(c, { ...t.playPose(seat, k, cards.length, { raise, gap: GAP }), visible: true, glow: 0, dim: 0 });
        t.setFace(c, c);
      });
    }
    if (this.topCards.length && !state.over) t.glow(this.topCards, 0.32);
    if (me >= 0) {
      for (const c of state.hands[me]) t.setFace(c, c);
      t.hand.set(state.hands[me]);
    } else t.hand.set([]);
    t.plates.clearNotes();
    state.last.forEach((x, seat) => { if (state.top && x) t.plates.set(seat, { note: x === 'pass' ? 'Pass' : shortLabel(x) }); });
    for (let s = 0; s < state.n; s++) t.plates.set(s, { out: false, winner: state.out[0] === s });
    if (state.out.length) t.plates.set(state.out[0], { note: 'Out!' });
    this.updatePlates();
    this.markLastCard(state);
    t.plates.setActing(state.over ? -1 : state.turn);
    t.changed();
  }

  /** The shuffle and the deal, drawn from the masked state after the deal */
  async dealShow(state) {
    const t = this.table;
    this.state = state;
    this.phase = 'deal';
    this.onTable.clear();
    this.topCards = [];
    this.pile = 0;
    t.glow([]);
    t.hand.reserve(Math.max(...state.hands.map((x) => x.length)));
    t.plates.clearNotes();
    for (let s = 0; s < state.n; s++) t.plates.set(s, { out: false, winner: false });
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.phase = 'play';
    this.updatePlates();
    t.plates.setActing(state.turn);
  }

  /** Your turn in a room: your move, or null if it's taken away (cancelAsk) */
  async ask(state) {
    this.state = state;
    this.cancelled = false;
    try {
      return await this.humanMove(state);
    } catch (error) {
      if (error instanceof Stopped) return null;
      throw error;
    }
  }

  cancelAsk() {
    this.cancelled = true;
    this.resolveHuman?.(null);
    this.app.actions.cancel();
  }

  /** A robot's move on the dealing page: a Normal robot, from the seat's view */
  async decideFor(seat, v, { persona }) {
    const moves = legalFromView(v);
    const [move] = await Promise.all([
      this.host.decide(v, { level: DIFFICULTIES.normal, persona, seed: null, names: this.names }),
      this.think(seat, moves.length > 6 ? 0.7 : moves.length > 2 ? 0.4 : 0.15)
    ]);
    return move && { type: move.type, seat, ...(move.type === 'play' ? { cards: move.cards } : {}) };
  }

  /** Each seat's tag (deals, away, robot playing) and who is to play */
  plates({ tags, acting }) {
    tags.forEach((tag, s) => this.table.plates.set(s, { tag }));
    this.table.plates.setActing(acting);
  }

  /** The hand's result card in a room */
  resultCard({ state: s, scores, totals, names, me, next }) {
    const who = (seat) => (seat === me ? 'You' : names[seat]);
    const w = s.winner;
    const rows = s.hands.map((hh, seat) => [`${who(seat)}${seat === w ? ' (out)' : ''}`, seat === w ? 'out' : penaltyText(hh.length), seat === w ? 'plus' : (scores[seat] ?? 0) >= 10 ? 'minus' : '']);
    rows.push(['Match', totals.map((x, i) => `${who(i)} ${x}`).join(' · ')]);
    const mine = me >= 0 ? s.hands[me].length : 0;
    return showResult(this.app, {
      title: w === me ? 'You went out!' : `${names[w]} went out`,
      sub: w === me ? 'No penalty for you: the others pay for the cards they still hold.'
        : me >= 0 ? `You had ${mine} card${mine === 1 ? '' : 's'} left: ${scores[me] ?? 0} penalty point${scores[me] === 1 ? '' : 's'}.` : `${names[w]} pays no penalty.`,
      rows, why: loadSettings().hints && this.hints !== false ? explainHand(s, names.map((n, i) => who(i))) : null, next
    });
  }

  /** The score sheet in a room: penalty points */
  roomSheet({ match: m, names }) {
    return {
      title: 'Score sheet', sub: `Penalty points: the lowest total wins when someone reaches ${m.target}`,
      body: sheetBox({ columns: names, rows: m.hands.map((hh, i) => [`Hand ${i + 1}`, ...hh.scores.map((x) => (x ? String(x) : '·'))]), totals: m.totals })
    };
  }

  /** The match's result in a room: the lowest total wins */
  matchCard({ match: m, names, me }) {
    return {
      won: m.winner === me, title: m.winner === me ? 'You won the match!' : `${names[m.winner]} won the match`,
      sub: `Lowest penalty total when someone reached ${m.target}, after ${m.hands.length} hands.`,
      rows: m.totals.map((x, i) => [names[i], String(x), i === m.winner ? 'plus' : ''])
    };
  }

  /** For the room checks: what the table draws against the state, as a list of differences */
  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s) return out;
    const me = t.handSeat;
    const list = (a) => a.slice().sort((x, y) => x - y).join(',');
    if (me >= 0 && list(t.hand.cards) !== list(s.hands[me])) out.push(`your hand ${list(t.hand.cards)}, not ${list(s.hands[me])}`);
    for (let seat = 0; seat < s.n; seat++) if (seat !== me && list(t.fans.get(seat) ?? []) !== list(s.hands[seat])) out.push(`seat ${seat + 1} holds ${(t.fans.get(seat) ?? []).length}, not ${s.hands[seat].length}`);
    const up = new Set([...(me >= 0 ? s.hands[me] : []), ...(s.over ? s.hands.flat() : [])]);
    for (const cards of this.onTable.values()) for (const c of cards) up.add(c);
    if (s.spare) up.add(s.spare.card);
    for (const c of ALL) {
      const p = t.deck.pose(c);
      if (!p.visible || p.layer >= 54) continue;
      if (p.layer !== c) out.push(`card ${c} shows face ${p.layer}`);
      else if (!up.has(c)) out.push(`card ${c} lies face up`);
    }
    if (s.top && !s.over) for (const c of s.top.cards) if (t.deck.pose(c).layer !== c) out.push(`the play to beat's ${c} is face down`);
    return out;
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.turn !== this.me || s.over || !this.resolveHuman) return null;
    const move = decide(view(s, this.me), { level: COACH_LEVEL, persona: COACH, seed: `hint-${s.log.length}`, names: this.names });
    if (!move) return null;
    const hand = this.table.hand;
    return {
      text: move.reason,
      move,
      show: () => { if (move.type === 'play') { hand.setGlow(move.cards); hand.select(move.cards); } },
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
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const me = this.me;
    const mine = me >= 0 && s.turn === me && !s.over && !!this.resolveHuman;
    const hand = this.table.hand;
    return {
      phase: this.phase, me, players: s.n, turn: s.turn, myTurn: mine, hand: me >= 0 ? sortCards(s.hands[me]) : [], selected: mine ? hand.selectedCards() : [],
      legal: mine ? legal(s, me) : [], top: s.top ? { seat: s.top.seat, cards: s.top.cards.slice(), label: describe(s.top.combo), size: s.top.combo.size } : null,
      table: Object.fromEntries([...this.onTable.entries()].map(([seat, cards]) => [seat, cards.slice()])), counts: s.hands.map((x) => x.length),
      leads: s.leads, passed: s.passed.slice(), opening: s.leads === 0 && !s.top, totals: this.match.totals.slice(), target: this.match.target,
      hands: this.match.hands.length, matchOver: this.match.over, options: this.options, over: s.over
    };
  }
}

const describeLower = (combo) => { const d = describe(combo); return combo.size === 1 ? d : d.replace(/^./, (x) => x.toLowerCase()); };
export { value };
