// Blackjack at the table: the shoe and the house, each hand's deal, the turns (robots in their worker, you through the action bar and a
// tap on your cards), and what the table shows. Volt deals from the top, with the shoe at its right (a cut card about three quarters in)
// and the discard tray at its left; the seats sit in an arc at the near side, you in the middle. Every card lies face up on the felt but
// the dealer's hole card. Each hand has a small chip with its total and the points at stake. Lessons run the same controller with a
// stacked shoe and scripted robots. In a room (shared/src/net/room-page.js) the same drawing runs from this page's masked state, and the
// shoe is shuffled fresh each hand.

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { ROBOTS, YOU } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng, shuffle } from '@card/shared/rules/deck.js';
import { packs } from '@card/shared/cards/ids.js';
import { loadSettings, ruleSettings, bumpStats } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, CARD_T, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, total, totalText, isBlackjack, valueOf, inPlay } from './rules/blackjack.js';
import { basicPlay } from './rules/strategy.js';
import { decide } from './bots/decide.js';
import { whyPlay, explainHand, upName, WHY_NO_INSURANCE } from './explain.js';

/** The cut card: a spare instance (pack 0's black joker, never dealt), showing the other pack's back on its face */
export const CUT = 52;
const CARD_SCALE = 0.82;
const PLAY_NAMES = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split', surrender: 'Surrender' };

/** The stage, for the arc's shape: on an upright screen the seats and the shoe draw in, so the cards stay big enough to read */
export const ARC = { stage: null, hands: null };
const upright = () => !!ARC.stage && ARC.stage.height > ARC.stage.width * 1.05;

/** The seats' places round the ring: the players in an arc at the near side (seat 0, first base, on the dealer's left), the dealer far */
export function seatAt(seat, seating) {
  const players = seating.n - 1;
  if (seat >= players) return 0.5;
  const [most, span] = upright() ? [0.045, 0.17] : [0.085, 0.34];
  const step = Math.min(most, span / Math.max(1, players - 1));
  return (seat - (players - 1) / 2) * step;
}

const dealerSeat = (t) => t.seating.n - 1;
/**
 * How far in from the far edge the dealer's cards lie, and the shoe and tray either side of them (upright: behind them, so a long dealer
 * hand runs under them, and the dealer nearer the seats)
 */
const dealerIn = () => (upright() ? 0.34 : 0.26);
const shoeIn = () => (upright() ? 0.2 : 0.21);
/** The shoe at the dealer's right (your left), the tray at the dealer's left */
export const shoeSpot = (t) => { const d = t.seating.spot(dealerSeat(t), shoeIn()); return { x: d.x - (upright() ? 0.13 : 0.2), z: d.z }; };
const traySpot = (t) => { const d = t.seating.spot(dealerSeat(t), shoeIn()); return { x: d.x + (upright() ? 0.13 : 0.2), z: d.z }; };

/** What the camera frames: the dealer's cards with room above them for Volt's plate, the shoe and tray, and every seat's cards */
export function blackjackFit(table) {
  const pts = [];
  const n = table.seating.n;
  // Every seat's hands as they are (ARC.hands: how many each seat has, after splits), each with room for three cards
  for (let s = 0; s < n - 1; s++) {
    const m = ARC.hands?.[s] ?? 1;
    for (let k = 0; k < m; k++) {
      const b = handBase(table, s, k, m);
      pts.push(new Vector3(b.x - CARD_W * CARD_SCALE * 0.55, FELT_Y, b.z), new Vector3(b.x + CARD_W * CARD_SCALE * 1.05, FELT_Y, b.z + CARD_H * 0.6));
    }
  }
  const d = table.seating.spot(n - 1, dealerIn());
  pts.push(new Vector3(d.x, FELT_Y, d.z + CARD_H * 0.5));
  // Volt's plate goes above the cards (in landscape; upright, it's in the band across the top)
  if (!upright()) pts.push(new Vector3(d.x, FELT_Y, d.z - CARD_H * 0.5 - 0.085));
  for (const sp of [shoeSpot(table), traySpot(table)]) pts.push(new Vector3(sp.x - CARD_W * 0.6, FELT_Y, sp.z - CARD_H * 0.6), new Vector3(sp.x + CARD_W * 0.6, FELT_Y, sp.z + CARD_H * 0.6));
  return pts;
}

/** How far apart a seat's hands lie after a split, in card widths */
const SPREAD = 1.35;
/** Where a seat's hand k of m starts (its first card's centre): the hands side by side round the seat's spot */
export function handBase(table, seat, k, m) {
  const p = table.seating.spot(seat, 0.16);
  return { x: p.x + (k - (m - 1) / 2) * CARD_W * CARD_SCALE * SPREAD, z: p.z };
}

/**
 * The camera's band: Blackjack holds no hand, so the cards may come down to just above the action bar (and, upright, your plate under it),
 * and upright stay below the plates' band across the top
 */
export function blackjackBand(table) {
  return (stage) => {
    const portrait = stage.height > stage.width * 1.05;
    const bottom = portrait ? 176 : 104;
    const yMin = Math.min(0.2, 1 - (2 * (stage.height - bottom)) / stage.height);
    const yMax = portrait ? Math.min(0.8, 1 - (2 * (table.plates.band.bottom + 10)) / stage.height) : 0.9;
    return { xMax: portrait ? 0.94 : 0.9, yMin, yMax };
  };
}

const sameMove = (a, b) => a.type === b.type && (a.take ?? null) === (b.take ?? null);

export class BlackjackGame extends Controller {
  /** options: { mode, seed, players (seats at the table), rules (overrides), me (your seat) } */
  constructor(app, options = {}) {
    super(app, options);
    const r = { ...ruleSettings(), ...(options.rules ?? {}) };
    const robots = options.robots ?? Math.max(0, Math.min(4, Number(r.robots ?? 2)));
    this.players = options.players ?? robots + 1;
    this.options = {
      players: this.players, decks: Number(r.decks ?? 2), h17: !!r.h17, peek: r.peek !== false, surrender: !!r.surrender, das: true, maxHands: 4,
      insurance: true, bj: 1.5
    };
    this.rng = this.seed ? seededRng(`bj-${this.seed}`) : cryptoRng();
    this.me = options.me ?? Math.floor((this.players - 1) / 2);
    // The robots at the table (not Volt, who deals), you in your seat
    const pool = ROBOTS.filter((x) => x.id !== 'volt');
    let k = 0;
    this.robots = Array.from({ length: this.players }, (_, s) => (s === this.me ? YOU : pool[k++ % pool.length]));
    this.names = this.robots.map((x) => x.name);
    this.colors = this.robots.map((x) => x.look.body);
    this.dealer = ROBOTS.find((x) => x.id === 'volt');
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.cancelled = false;
    this.hands = 0;
    this.points = 0;
    this.history = [];
    this.decisions = [];
    this.shoe = null; // the last hand's shoe, discards and whether the cut card came out (offline)
    ARC.stage = app.stage;
    this.trayCards = [];
    this.chips = h('div', { class: 'bj-chips', 'aria-hidden': 'true' });
    app.ui.append(this.chips);
    this.placeChips = () => this.renderChips();
    this.onShape = () => this.relayout();
    this.placeDealer = () => this.placeSeatPlates();
    app.stage.onCamera.add(this.placeChips);
    app.stage.onResize.add(this.onShape);
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.afterHand = null; // lessons: async (state) => {} when a hand is over
  }

  onLeave() {
    this.resolveHuman?.(null);
    this.host.dispose();
    this.chips.remove();
    this.app.stage.onCamera.delete(this.placeChips);
    this.app.stage.onResize.delete(this.onShape);
    this.table.plates.onPlace.delete(this.placeDealer);
    this.table.setBand(null);
  }

  // --- the session: hand after hand from one shoe ---

  async run() {
    this.setupSeats();
    for (;;) {
      await this.playHand();
      this.check();
      await this.endHand();
      this.check();
    }
  }

  setupSeats() {
    const t = this.table;
    this.hideUnused();
    t.setSeats(this.players + 1, { me: this.me, hand: -1 });
    t.pillows.colour?.(Object.fromEntries(this.robots.map((x, s) => [s, x.look.body])));
    this.robots.forEach((x, s) => t.plates.set(s, { name: x.name, color: x.look.body, count: null, note: '', tag: '', out: false, winner: false }));
    t.plates.set(this.players, { name: this.dealer.name, role: 'dealer', color: this.dealer.look.body, count: null, note: '', tag: '' });
    t.plates.onPlace.add(this.placeDealer);
    t.setBand(blackjackBand(t));
    t.deckSpot = shoeSpot(t);
    this.renderHud();
  }

  /**
   * The plates in landscape (upright, they're in the band across the top): Volt's above his cards; each robot's beside its cards on the
   * outer side (or above them when the screen's edge is too near). The shared placing puts a plate by a seat's fan at the rim, but
   * Blackjack's cards lie further in.
   */
  placeSeatPlates() {
    const t = this.table;
    if (upright()) return;
    const W = this.app.stage.width, H = this.app.stage.height;
    const put = (el, x, y) => {
      el.style.left = '0';
      el.style.top = '0';
      el.style.transform = `translate(${Math.round(Math.min(Math.max(x, 8), W - el.offsetWidth - 8))}px, ${Math.round(Math.min(Math.max(y, 8), H - el.offsetHeight - 8))}px)`;
    };
    const dealer = t.plates.els[dealerSeat(t)];
    if (dealer && !dealer.hidden) {
      const d = t.seating.spot(dealerSeat(t), dealerIn());
      const top = t.project({ x: d.x, z: d.z - CARD_H * 0.5 });
      const w = dealer.offsetWidth, hgt = dealer.offsetHeight;
      // Above the cards; on a short screen, where that's too tight, beside the shoe on its outer side
      if (top.y - hgt - 8 >= 8) put(dealer, top.x - w / 2, top.y - hgt - 8);
      else {
        const sp = shoeSpot(t);
        const edge = t.project({ x: sp.x - CARD_W * 0.7, z: sp.z });
        put(dealer, edge.x - w - 8, edge.y - hgt / 2);
      }
    }
    for (let seat = 0; seat < dealerSeat(t); seat++) {
      const el = t.plates.els[seat];
      if (!el || el.hidden || seat === t.seating.me) continue;
      const b = this.seatBox(seat);
      const w = el.offsetWidth, hgt = el.offsetHeight;
      const right = (b.left + b.right) / 2 > W / 2;
      const x = right ? b.right + 8 : b.left - 8 - w;
      if (x >= 8 && x + w <= W - 8) put(el, x, (b.top + b.bottom) / 2 - hgt / 2);
      else put(el, (b.left + b.right) / 2 - w / 2, b.top - hgt - 6);
    }
  }

  /** A seat's cards and chip on screen (its hands as they are, or a two-card hand before the deal) */
  seatBox(seat) {
    const t = this.table;
    const hands = this.state?.spots[seat]?.hands ?? [];
    const m = Math.max(1, hands.length);
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    const add = (p) => { box.left = Math.min(box.left, p.x); box.right = Math.max(box.right, p.x); box.top = Math.min(box.top, p.y); box.bottom = Math.max(box.bottom, p.y); };
    for (let k = 0; k < m; k++) {
      const count = Math.max(2, hands[k]?.cards.length ?? 0);
      for (const j of [0, count - 1]) {
        const { pos, scale } = this.cardPose(seat, k, m, j);
        const hw = (CARD_W * scale) / 2, hh = (CARD_H * scale) / 2;
        for (const [dx, dz] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) add(t.project({ x: pos.x + dx, z: pos.z + dz }));
      }
      // The chip under the hand
      const c = this.cardPose(seat, k, m, 0).pos;
      const under = t.project({ x: c.x, z: c.z + CARD_H * CARD_SCALE * 0.55 });
      add({ x: under.x, y: under.y + 24 });
    }
    return box;
  }

  /** The screen changed shape: the arc and the shoe moved (seatAt reads the stage), so the pillows and every card go to their new places */
  relayout() {
    const t = this.table;
    if (t.seating.at && JSON.stringify(t.pillows.at) !== JSON.stringify(t.seating.ringPlaces())) {
      t.rebuildPillows(t.seating.n);
      t.pillows.colour?.(Object.fromEntries(this.colors.map((c, s) => [s, c])));
    }
    t.deckSpot = shoeSpot(t);
    const s = this.state;
    if (!s || t.shuffling) { this.renderChips(); return; }
    const sp = shoeSpot(t);
    for (const c of s.shoe) { const p = t.deck.pose(c); t.deck.set(c, { pos: new Vector3(sp.x, p.pos.y, sp.z) }); }
    this.trayCards.forEach((c, k) => t.deck.set(c, this.trayPose(k)));
    if (this.phase !== 'clear') {
      s.spots.forEach((spot, seat) => spot.hands.forEach((hand, k) => hand.cards.forEach((c, j) => t.deck.set(c, this.cardPose(seat, k, spot.hands.length, j)))));
      s.dealer.cards.forEach((c, j) => t.deck.set(c, this.dealerPose(j, j === 1 && s.dealer.hole)));
    }
    this.placeCut(s);
    t.changed();
    this.renderChips();
  }

  /**
   * One hand from the shoe. `shoe` stacks it (lessons): those cards on top, the rest shuffled under them. `show`: a fresh shoe gets the
   * shuffle show (lessons after their first hand just gather the cards). Resolves with the final state.
   */
  async playHand({ shoe = null, show = true } = {}) {
    const t = this.table;
    this.phase = 'deal';
    this.decisions = [];
    const fresh = !this.shoe || this.shoe.reshuffle || !!shoe;
    if (fresh) this.trayCards = [];
    const stacked = shoe ? [...shoe, ...shuffle(this.allCards().filter((c) => !shoe.includes(c)), this.rng)] : null;
    const state = create(this.options, this.rng, stacked ? { shoe: stacked } : this.shoe ? { shoe: this.shoe.shoe, discards: this.shoe.discards, reshuffle: this.shoe.reshuffle } : {});
    this.state = state;
    t.plates.clearNotes();
    for (let s = 0; s <= this.players; s++) t.plates.set(s, { winner: false, out: false, tag: '' });
    if (fresh && show) {
      await t.shuffle(this.allCards(), this.rng);
      this.check();
      await this.layShoe(state, { before: inPlay(state) });
    } else if (fresh) {
      await this.layShoe(state, { before: inPlay(state), animate: true });
      this.check();
    }
    await this.dealAnimation(state);
    this.check();
    this.phase = 'play';
    let s = state;
    await this.present(state.dealtEvents ?? [], s);
    while (!s.over) {
      await this.gate();
      const seat = s.turn;
      t.plates.setActing(seat);
      const move = seat === this.me ? await this.humanMove(s) : await this.robotMove(seat, s);
      this.check();
      let res = apply(s, move);
      if (res.error) { console.warn('refused', move, res.error); res = apply(s, legal(s, seat)[0]); }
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

  allCards() {
    return packs(this.options.decks);
  }

  /** The table holds two packs and their jokers: what this shoe doesn't use is put away (pack 0's black joker is the cut card) */
  hideUnused() {
    const use = new Set([...this.allCards(), CUT]);
    for (let c = 0; c < this.table.count; c++) if (!use.has(c)) this.table.deck.set(c, { visible: false });
  }

  /**
   * The shoe squared at its spot (top card highest), the cut card sticking out at its depth; `before`: cards already dealt off it.
   * `animate`: the cards slide there (from the tray) rather than appear.
   */
  async layShoe(state, { before = [], animate = false } = {}) {
    const t = this.table;
    const sp = shoeSpot(t);
    const pile = [...before.slice().reverse(), ...state.shoe];
    const n = pile.length;
    const bottomUp = pile.slice().reverse();
    const pose = (k) => ({ pos: new Vector3(sp.x, pileY(k), sp.z), quat: faceDown(0.35), scale: 1, bend: 0, peel: 0 });
    if (animate) {
      for (const c of bottomUp) { t.setFace(c, null); t.deck.set(c, { visible: true, glow: 0, dim: 0 }); }
      await t.move(bottomUp, (k) => pose(k), { duration: this.fast ? 0.1 : 0.45, stagger: 0, lift: 0.03 });
    }
    // Every card of the pile at its height in the stack (top card highest); those dealt fly from there
    bottomUp.forEach((c, k) => {
      t.deck.set(c, { ...pose(k), visible: true, glow: 0, dim: 0 });
      t.setFace(c, null);
    });
    this.placeCut(state, n);
    t.changed();
  }

  /** The cut card: in the shoe at its depth, or (once it's come out) lying by the shoe till the shuffle */
  placeCut(state, height = state.shoe.length) {
    const t = this.table;
    if (this.mode === 'room') { t.deck.set(CUT, { visible: false }); return; }
    const sp = shoeSpot(t);
    t.setFace(CUT, 55);
    if (state.reshuffle) {
      t.deck.set(CUT, { pos: new Vector3(sp.x + CARD_W * 0.9, pileY(0), sp.z + CARD_H * 0.3), quat: faceUp(0.6), scale: 0.9, bend: 0, peel: 0, visible: true });
    } else {
      const k = Math.min(height, state.cutLeft);
      t.deck.set(CUT, { pos: new Vector3(sp.x - CARD_W * 0.18, pileY(k) - CARD_T * 0.5, sp.z - CARD_H * 0.1), quat: faceDown(0.35), scale: 1, bend: 0, peel: 0, visible: true });
    }
  }

  /** A seat's hand k of m, card j: the hands side by side at the seat, each hand's cards cascading up and right so every index shows */
  cardPose(seat, k, m, j) {
    const b = handBase(this.table, seat, k, m);
    const pos = new Vector3(b.x + j * CARD_W * CARD_SCALE * 0.24, pileY(j) + 0.0004, b.z - j * CARD_H * CARD_SCALE * 0.2);
    return { pos, quat: faceUp(0), scale: CARD_SCALE, bend: 0, peel: 0 };
  }

  /** The camera frames every seat's hands: after a split widens a seat (or a new hand brings them back), it glides to the new fit */
  refit(state) {
    const hands = state ? state.spots.map((spot) => Math.max(1, spot.hands.length)) : null;
    if (JSON.stringify(hands) === JSON.stringify(ARC.hands)) return;
    ARC.hands = hands;
    this.table.applyLayout();
  }

  /** The dealer's card j: a row from the left, the hole card face down until it's turned */
  dealerPose(j, down = false) {
    const t = this.table;
    const p = t.seating.spot(dealerSeat(t), dealerIn());
    const step = CARD_W * (upright() ? 0.5 : 0.66);
    const pos = new Vector3(p.x - step / 2 + j * step, pileY(j) + 0.0004, p.z);
    return { pos, quat: down ? faceDown(0) : faceUp(0), scale: 1, bend: 0, peel: 0 };
  }

  /** The tray's pile: k from the bottom */
  trayPose(k) {
    const sp = traySpot(this.table);
    return { pos: new Vector3(sp.x, pileY(k), sp.z), quat: faceDown(-0.35), scale: 1, bend: 0, peel: 0 };
  }

  /** The deal: one card to each seat, the dealer's up card, a second each, the hole card face down */
  async dealAnimation(state) {
    const t = this.table;
    this.refit(state);
    const n = state.n;
    const order = [];
    for (let s = 0; s < n; s++) order.push(['seat', s, state.spots[s].hands[0].cards[0], 0]);
    order.push(['dealer', -1, state.dealer.cards[0], 0]);
    for (let s = 0; s < n; s++) order.push(['seat', s, state.spots[s].hands[0].cards[1], 1]);
    if (state.dealer.cards.length > 1 && state.options.peek) order.push(['dealer', -1, state.dealer.cards[1], 1]);
    const gap = this.fast ? 0.01 : 0.16;
    const flights = order.map(([who, s, c, j], i) => {
      const hole = who === 'dealer' && j === 1;
      const pose = who === 'dealer' ? this.dealerPose(j, hole) : this.cardPose(s, 0, 1, j);
      t.setFace(c, hole ? null : c % 54);
      return t.deck.move(c, pose, { duration: this.fast ? 0.08 : 0.3, delay: i * gap, lift: 0.02, group: 'deal', leave: true });
    });
    this.app.sound.play('flick');
    await Promise.all(flights);
    t.changed();
    this.renderChips();
    t.plates.place();
  }

  // --- turns ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) { await this.think(seat, 0.3); return { ...scripted, seat }; }
    const v = view(state, seat);
    const moves = legal(state, seat);
    const [move] = await Promise.all([
      this.host.decide(v, { level: null, persona: this.robots[seat], seed: this.seed ? `${this.seed}-${this.hands}-${state.log.length}-${seat}` : null }),
      this.think(seat, 0.35)
    ]);
    this.check();
    return move && moves.some((m) => sameMove(m, move)) ? move : moves.find((m) => m.type === 'stand') ?? moves[0];
  }

  /** Your turn: the action bar (H, S, D, P, R), or a tap on your hand to hit; insurance Yes or No */
  async humanMove(state) {
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    const me = this.me;
    for (;;) {
      if (this.cancelled) throw new Stopped();
      const moves = legal(state, me);
      const up = valueOf(state.dealer.cards[0]);
      let buttons, info;
      if (state.phase === 'insurance') {
        buttons = [{ id: 'no-insurance', label: 'No insurance', kind: 'primary', key: 'n' }, { id: 'insurance', label: 'Insurance', sub: 'costs ½', kind: 'ghost', key: 'y' }];
        info = 'The dealer shows an ace. Insurance?';
      } else {
        const hand = state.spots[me].hands[state.hand];
        const order = ['hit', 'stand', 'double', 'split', 'surrender'];
        const keys = { hit: 'h', stand: 's', double: 'd', split: 'p', surrender: 'r' };
        buttons = order.filter((k) => moves.some((m) => m.type === k)).map((k) => ({ id: k, label: PLAY_NAMES[k], sub: k === 'double' ? '2 points' : k === 'surrender' ? 'get ½ back' : null, kind: k === 'hit' || k === 'stand' ? 'primary' : 'ghost', key: keys[k] }));
        const which = state.spots[me].hands.length > 1 ? `Hand ${state.hand + 1}: ` : '';
        info = `${which}${totalText(hand.cards)} against ${upName(up)}.`;
      }
      if (this.hints !== false) this.app.coach?.showHint(true);
      this.glowMine(state, true);
      const move = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        this.app.actions.ask(buttons, { info }).then((id) => {
          if (!id) return;
          if (id === 'insurance' || id === 'no-insurance') resolve({ type: 'insurance', seat: me, take: id === 'insurance' });
          else resolve({ type: id, seat: me });
        });
      });
      this.resolveHuman = null;
      this.glowMine(state, false);
      this.app.actions.hide();
      this.app.coach?.showHint(false);
      this.check();
      if (!move) throw new Stopped();
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      // For Stats and Why?: the chart's play against yours
      if (move.type === 'insurance') this.decisions.push({ play: move.take ? 'insurance-yes' : 'insurance-no' });
      else {
        const hand = state.spots[me].hands[state.hand];
        this.decisions.push({ cards: hand.cards.slice(), up, play: move.type, allowed: moves.map((m) => m.type) });
      }
      return move;
    }
  }

  glowMine(state, on) {
    if (state.phase !== 'play') return;
    const hand = state.spots[this.me]?.hands[state.hand];
    for (const c of hand?.cards ?? []) this.table.deck.set(c, { glow: on ? 0.3 : 0 });
    this.table.changed();
  }

  /** A tap on your hand in play hits */
  onTableTap(x, y) {
    const s = this.state;
    if (!this.resolveHuman || !s || s.turn !== this.me || s.phase !== 'play') return false;
    const hand = s.spots[this.me].hands[s.hand];
    if (this.table.cardAt(x, y, hand.cards) === null) return false;
    if (legal(s, this.me).some((m) => m.type === 'hit')) this.resolveHuman({ type: 'hit', seat: this.me });
    return true;
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    this.state = state;
    const me = this.me;
    const name = (seat) => (seat === me ? 'You' : this.names[seat]);
    const k = this.fast ? 0.15 : 1;
    for (const e of events) {
      this.check();
      if (e.type === 'turn') {
        t.plates.setActing(e.seat);
      } else if (e.type === 'insurance') {
        t.plates.set(e.seat, { note: e.take ? 'Insurance' : 'No insurance' });
      } else if (e.type === 'peek') {
        // The dealer lifts the corner of the hole card
        const hole = state.dealer.cards[1];
        const p = this.dealerPose(1, true);
        await t.deck.move(hole, { ...p, peel: 0.35 }, { duration: 0.25 * k, lift: 0, group: 'cards' });
        await t.deck.move(hole, p, { duration: 0.2 * k, lift: 0, group: 'cards' });
        if (!e.blackjack) t.plates.set(this.players, { note: 'No blackjack' });
      } else if (e.type in PLAY_NAMES) {
        t.plates.set(e.seat, { note: PLAY_NAMES[e.type] });
        announce(`${name(e.seat)} ${e.seat === me ? e.type : `${e.type}s`}`);
        if (e.type === 'split') { this.refit(state); await this.layHands(e.seat, state); }
        this.app.sound.play(e.type === 'stand' ? 'check' : e.type === 'surrender' ? 'fold' : 'select');
      } else if (e.type === 'card') {
        const hands = state.spots[e.seat].hands;
        const j = hands[e.hand].cards.indexOf(e.card);
        t.setFace(e.card, e.card % 54);
        await t.deck.move(e.card, this.cardPose(e.seat, e.hand, hands.length, j), { duration: 0.3 * k, lift: 0.02, group: 'cards' });
        this.app.sound.play('flick');
      } else if (e.type === 'bust') {
        t.plates.set(e.seat, { note: 'Bust!' });
        this.app.sound.play('pass');
        await this.wait(0.3);
      } else if (e.type === 'reveal') {
        t.setFace(e.card, e.card % 54);
        await t.deck.move(e.card, this.dealerPose(1), { duration: 0.32 * k, lift: 0.03, group: 'cards' });
        this.app.sound.play('flip');
      } else if (e.type === 'dealer') {
        const j = state.dealer.cards.indexOf(e.card);
        t.setFace(e.card, e.card % 54);
        await this.wait(0.25);
        await t.deck.move(e.card, this.dealerPose(j), { duration: 0.3 * k, lift: 0.02, group: 'cards' });
        this.app.sound.play('flick');
      } else if (e.type === 'over') {
        const r = state.results;
        t.plates.set(this.players, { note: e.blackjack ? 'Blackjack!' : e.dealer > 21 ? 'Bust!' : String(e.dealer) });
        for (let s = 0; s < state.n; s++) t.plates.set(s, { winner: r[s].total > 0, note: pointsText(r[s].total) });
        if (me >= 0 && me < state.n) this.app.sound.play(r[me].total > 0 ? 'win' : r[me].total < 0 ? 'lose' : 'chime');
        announce(`The dealer has ${totalText(state.dealer.cards)}.${me >= 0 && me < state.n ? ` You ${r[me].total >= 0 ? 'win' : 'lose'} ${pointsText(r[me].total)}.` : ''}`);
      }
      this.renderChips();
      if (e.type === 'card' || e.type === 'split') t.plates.place();
    }
    this.placeCut(state);
    this.renderChips();
  }

  /** A seat's hands where they go now (after a split), the cards sliding along */
  async layHands(seat, state) {
    const hands = state.spots[seat].hands;
    const moves = [];
    hands.forEach((hh, k) => hh.cards.forEach((c, j) => moves.push(this.table.deck.move(c, this.cardPose(seat, k, hands.length, j), { duration: 0.25, lift: 0.01, group: 'cards' }))));
    await Promise.all(moves);
  }

  /** Each hand's chip under its cards: the total and the points at stake (after the hand, what it won); the dealer's total */
  renderChips() {
    const s = this.state;
    const t = this.table;
    if (!s || this.phase === 'idle') { this.chips.replaceChildren(); return; }
    const els = [];
    const at = [];
    const chip = (x, z, text, cls) => {
      at.push(t.project({ x, z }));
      els.push(h('div', { class: `bj-chip ${cls}` }, text));
    };
    s.spots.forEach((spot, seat) => spot.hands.forEach((hand, k) => {
      if (!hand.cards.length) return;
      const p = this.cardPose(seat, k, spot.hands.length, 0).pos;
      const live = s.turn === seat && s.hand === k && s.phase === 'play';
      const res = s.over ? s.results[seat].hands[k] : null;
      const tot = hand.surrendered ? 'Surrendered' : isBlackjack(hand) ? 'Blackjack' : totalText(hand.cards);
      const stake = `${hand.bet} pt${hand.bet === 1 ? '' : 's'}`;
      // Split hands lie close: their chips say less (the total, and ×2 for a double; after the hand, what it won)
      const text = spot.hands.length > 1 ? (res === null ? `${tot}${hand.bet === 2 ? ' ×2' : ''}` : pointsText(res)) : res === null ? `${tot} · ${stake}` : `${tot} · ${pointsText(res)}`;
      chip(p.x + CARD_W * CARD_SCALE * 0.12, p.z + CARD_H * CARD_SCALE * 0.55, text,
        `${live ? 'live' : ''} ${res > 0 ? 'won' : res < 0 ? 'lost' : res === 0 ? 'push' : ''} ${seat === this.me ? 'mine' : ''}`);
    }));
    const d = s.dealer.cards;
    if (d.length) {
      const p = this.dealerPose(0).pos;
      chip(p.x + CARD_W * 0.33, p.z + CARD_H * 0.58, s.dealer.hole || d.length < 2 ? `Shows ${valueOf(d[0]) === 11 ? 'A' : valueOf(d[0])}` : totalText(d), 'dealer');
    }
    this.chips.replaceChildren(...els);
    // Centred under its hand, but never past the screen's edge
    const W = this.app.stage.width;
    els.forEach((el, i) => {
      const w = el.offsetWidth;
      el.style.transform = `translate(${Math.round(Math.min(Math.max(at[i].x - w / 2, 4), W - w - 4))}px, ${Math.round(at[i].y)}px)`;
    });
  }

  /** Your points so far, on your plate (offline: a room's running totals are on the status line and the result card) */
  renderHud() {
    if (this.mode === 'room' || this.me < 0) return;
    this.table.plates.set(this.me, { role: `${pointsText(this.points, true)} pt${Math.abs(this.points) === 1 ? '' : 's'}` });
  }

  // --- after a hand ---

  /** The result on the chips, then Deal (or Why?); the cards go to the tray, and the shoe is shuffled when the cut card came out */
  async endHand() {
    const s = this.state;
    const t = this.table;
    this.hands++;
    const mine = s.results[this.me];
    this.points += mine.total;
    this.history.push({ result: mine.total, hands: s.spots[this.me].hands.length });
    this.renderHud();
    const plays = this.decisions.filter((x) => !x.play.startsWith('insurance'));
    const right = plays.filter((x) => basicPlay(s.options, x.cards, x.up, x.allowed).play === x.play).length;
    if (this.mode === 'play') {
      bumpStats({
        played: 1, won: mine.total > 0 ? 1 : 0, pushes: mine.total === 0 ? 1 : 0, lost: mine.total < 0 ? 1 : 0,
        blackjacks: s.spots[this.me].hands.some(isBlackjack) ? 1 : 0, points: mine.total, decisions: plays.length, chartPlays: right
      });
    }
    if (this.afterHand) await this.afterHand(s);
    this.check();
    for (;;) {
      const id = await this.app.actions.ask([
        { id: 'deal', label: 'Deal', sub: 'next hand', kind: 'primary', key: 'Enter' },
        { id: 'why', label: 'Why?', kind: 'ghost', key: 'w' }
      ], { info: `${resultLine(s, this.me)}` });
      this.check();
      if (!id) throw new Stopped();
      if (id === 'deal') break;
      const why = explainHand(s, this.names.map((n, i) => (i === this.me ? 'You' : n)), this.decisions);
      const what = await showResult(this.app, {
        title: resultTitle(mine.total), sub: resultLine(s, this.me),
        rows: s.spots.map((spot, seat) => [seat === this.me ? 'You' : this.names[seat], pointsText(s.results[seat].total), s.results[seat].total > 0 ? 'plus' : '']),
        extra: h('div', { class: 'why' }, ...why.map((x) => h('p', {}, x))), next: 'Back to the table'
      });
      if (what === 'hidden') throw new Stopped();
    }
    this.app.actions.hide();
    await this.tidy(s);
    if (s.reshuffle) toast('The cut card came out: the dealer shuffles.', 2);
  }

  /** After a hand: the notes cleared, the cards to the tray, and the shoe kept for the next hand */
  async tidy(s) {
    const t = this.table;
    t.plates.clearNotes();
    for (let seat = 0; seat <= s.n; seat++) t.plates.set(seat, { winner: false });
    await this.clearToTray(s);
    this.shoe = { shoe: s.shoe, discards: [...s.discards, ...inPlay(s)], reshuffle: s.reshuffle };
  }

  /** The hand's cards to the tray, face down, squared */
  async clearToTray(s) {
    const t = this.table;
    const cards = inPlay(s);
    const base = s.discards.length;
    this.phase = 'clear';
    this.trayCards = [...s.discards, ...cards];
    this.chips.replaceChildren();
    await t.collect(cards, (k) => this.trayPose(base + k), { duration: this.fast ? 0.1 : 0.45, flip: 'down' });
    t.changed();
  }

  sheet() {
    const rows = this.history.slice(-20).map((x, i) => [`Hand ${this.history.length - Math.min(20, this.history.length) + i + 1}`, pointsText(x.result)]);
    return {
      title: 'Points', sub: `${this.hands} hand${this.hands === 1 ? '' : 's'} this time: ${pointsText(this.points, true)}`,
      body: sheetBox({ columns: ['You'], rows, totals: [pointsText(this.points, true)], note: 'A win +1, a blackjack +1½, a double 2, insurance costs ½.' })
    };
  }

  // --- in a room: shared/src/net/room-page.js draws this page's masked state through these ---

  seatRoom({ n, me, hand, names, colors }) {
    const t = this.table;
    this.hideUnused();
    this.players = n;
    this.options.players = n;
    this.me = hand;
    this.names = names;
    this.colors = colors;
    t.setSeats(n + 1, { me: Math.max(0, me), hand: -1 });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [s, c])));
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', tag: '', out: false, winner: false }));
    t.plates.set(n, { name: this.dealer.name, role: 'dealer', color: this.dealer.look.body, count: null, note: '', tag: '' });
    t.plates.onPlace.add(this.placeDealer);
    t.setBand(blackjackBand(t));
    t.deckSpot = shoeSpot(t);
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up */
  lay(state) {
    const t = this.table;
    this.state = state;
    this.phase = state.over ? 'result' : 'play';
    t.fans.clear();
    t.hand.set([]);
    const shown = new Set(inPlay(state));
    for (const c of this.allCards()) if (!shown.has(c) && !state.shoe.includes(c)) t.deck.set(c, { visible: false });
    void this.layShoe(state);
    state.spots.forEach((spot, seat) => spot.hands.forEach((hand, k) => hand.cards.forEach((c, j) => {
      t.deck.set(c, { ...this.cardPose(seat, k, spot.hands.length, j), visible: true, glow: 0, dim: 0 });
      t.setFace(c, c % 54);
    })));
    this.refit(state);
    state.dealer.cards.forEach((c, j) => {
      const down = j === 1 && state.dealer.hole;
      t.deck.set(c, { ...this.dealerPose(j, down), visible: true, glow: 0, dim: 0 });
      t.setFace(c, down ? null : c % 54);
    });
    t.plates.setActing(state.over ? -1 : state.turn);
    this.renderChips();
    t.changed();
  }

  async dealShow(state) {
    const t = this.table;
    this.state = state;
    this.phase = 'deal';
    t.plates.clearNotes();
    for (let s = 0; s <= state.n; s++) t.plates.set(s, { winner: false, out: false });
    this.chips.replaceChildren();
    await t.shuffle(this.allCards(), this.rng);
    this.check();
    await this.layShoe(state, { before: inPlay(state) });
    await this.dealAnimation(state);
    // A hand that ended at the deal comes with the deal's events (room.js): the peek, the hole card turning over, the result
    if (state.dealtEvents) await this.present(state.dealtEvents, state);
    this.phase = state.over ? 'result' : 'play';
    t.plates.setActing(state.over ? -1 : state.turn);
    this.renderChips();
  }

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

  async decideFor(seat, v, { persona }) {
    const [move] = await Promise.all([this.host.decide(v, { level: null, persona, seed: null }), this.think(seat, 0.4)]);
    return move;
  }

  plates({ tags, acting }) {
    tags.forEach((tag, s) => this.table.plates.set(s, { tag }));
    this.table.plates.setActing(acting);
  }

  resultCard({ state: s, totals, names, me, next }) {
    const who = names.map((n, i) => (i === me ? 'You' : n));
    const rows = s.spots.map((spot, seat) => [who[seat], pointsText(s.results[seat].total), s.results[seat].total > 0 ? 'plus' : '']);
    rows.push(['All hands', totals.map((x, i) => `${who[i]} ${pointsText(x, true)}`).join(' · ')]);
    return showResult(this.app, {
      title: me >= 0 ? resultTitle(s.results[me].total) : `The dealer has ${totalText(s.dealer.cards)}`, sub: me >= 0 ? resultLine(s, me) : '',
      rows, why: loadSettings().hints && this.hints !== false ? explainHand(s, who) : null, next
    });
  }

  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s) return out;
    const up = new Set([...inPlay(s).filter((c) => !(s.dealer.hole && c === s.dealer.cards[1]))]);
    for (const c of this.allCards()) {
      const p = t.deck.pose(c);
      if (!p.visible || p.layer >= 54) { if (up.has(c)) out.push(`card ${c} isn't showing`); continue; }
      if (p.layer !== c % 54) out.push(`card ${c} shows face ${p.layer}`);
      else if (!up.has(c)) out.push(`card ${c} lies face up`);
    }
    return out;
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.turn !== this.me || s.over || !this.resolveHuman) return null;
    const up = valueOf(s.dealer.cards[0]);
    if (s.phase === 'insurance') return { text: WHY_NO_INSURANCE, move: { type: 'insurance', seat: this.me, take: false }, show: () => {}, hide: () => {} };
    const hand = s.spots[this.me].hands[s.hand];
    const allowed = legal(s, this.me).map((m) => m.type);
    const { play } = basicPlay(s.options, hand.cards, up, allowed);
    return {
      text: `${PLAY_NAMES[play]}. ${whyPlay(s.options, hand.cards, up, play)}`, move: { type: play, seat: this.me },
      show: () => this.app.actions.buttons.get(play)?.el.classList.add('hinted'),
      hide: () => this.app.actions.buttons.get(play)?.el.classList.remove('hinted')
    };
  }

  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const rects = [];
    for (const c of [...inPlay(s)]) {
      const r = t.cardRect(c);
      rects.push({ left: r.x - r.w / 2 - 4, top: r.y - r.h / 2 - 4, right: r.x + r.w / 2 + 4, bottom: r.y + r.h / 2 + 4 });
    }
    for (const el of this.chips.children) { const r = el.getBoundingClientRect(); rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 0.5 }); }
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const me = this.me;
    const mine = me >= 0 && s.turn === me && !s.over && !!this.resolveHuman;
    const v = me >= 0 && me < s.n ? view(s, me) : null;
    const myHand = v && s.phase === 'play' && s.turn === me ? s.spots[me].hands[s.hand] : null;
    return {
      phase: this.phase, rulesPhase: s.phase, me, players: s.n, turn: s.turn, hand: s.hand, myTurn: mine, over: s.over, options: s.options,
      dealer: v?.dealer ?? [s.dealer.cards[0]], spots: v?.spots ?? [], legal: mine ? legal(s, me) : [], shoeCount: s.shoe.length,
      results: s.results, points: this.points, hands: this.hands, deal: !this.resolveHuman && this.phase === 'result',
      handRect: myHand ? this.table.cardRect(myHand.cards[myHand.cards.length - 1]) : null, log: s.log.slice(-40), view: mine ? v : null,
      // For the viewport checks: every card on the felt (whose, where, and whether it's still on its way there), and the chips
      cards: this.phase === 'clear' ? [] : [
        ...s.spots.flatMap((spot, seat) => spot.hands.flatMap((hh) => hh.cards.map((c) => ({ c, seat, moving: !!this.table.deck.moving[c], ...this.table.cardRect(c) })))),
        ...s.dealer.cards.map((c) => ({ c, seat: s.n, moving: !!this.table.deck.moving[c], ...this.table.cardRect(c) }))
      ],
      chips: [...this.chips.children].map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent, x: r.x, y: r.y, w: r.width, h: r.height }; })
    };
  }
}

/** "+1", "−1", "+1½", "push" (totals: "+3½", "0") */
export function pointsText(x, running = false) {
  if (x === 0) return running ? '0' : 'push';
  const whole = Math.trunc(Math.abs(x));
  const half = Math.abs(x) % 1 >= 0.5;
  return `${x > 0 ? '+' : '−'}${whole || !half ? whole : ''}${half ? '½' : ''}`;
}

function resultTitle(x) {
  return x > 0 ? `You win ${pointsText(x)}` : x < 0 ? `You lose ${pointsText(x).slice(1)}` : 'A push';
}

function resultLine(s, me) {
  const d = s.dealer.cards;
  const dt = d.length === 2 && total(d).total === 21 ? 'blackjack' : total(d).total > 21 ? `bust (${total(d).total})` : String(total(d).total);
  if (me < 0 || me >= s.n) return `The dealer: ${dt}.`;
  const r = s.results[me].total;
  return `The dealer: ${dt}. You ${r > 0 ? 'win' : r < 0 ? 'lose' : 'push'}${r ? ` ${pointsText(Math.abs(r)).slice(1)} point${Math.abs(r) === 1 ? '' : 's'}` : ''}.`;
}

