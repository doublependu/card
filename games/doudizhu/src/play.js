// Dou Dizhu at the table: the match (a set number of hands), each hand's deal with its face-up card, the auction (1, 2, 3 or Pass, each
// bid on the bidder's plate), the landlord's three cards turned up and handed over, then the play: robots in their worker, you through
// your hand and the action bar. The table shows each player's last play in front of them, the play to beat raised and lit, the round
// swept to the middle when two pass in a row, sparks for a bomb, and the landlord's plate in its hat. Lessons run the same controller
// with a stacked deck and scripted robots. In a room (shared/src/net/room-page.js) the same drawing runs from this page's masked state,
// and `me` is your seat there (0 offline).

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { newMatch, addHand, endMatch } from '@card/shared/rules/match.js';
import { cardText, cardsText } from '@card/shared/cards/ids.js';
import { loadSettings, saveSettings, ruleSettings, bumpStats, saveMatch } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, legalFromView, classify, describe, shortName, playFor, whyNot, sortCards, rankKey, ALL, DEFAULT_OPTIONS, partnerOf } from './rules/doudizhu.js';
import { decide, scoreMoves, COACH_LEVEL } from './bots/decide.js';
import { groupHand } from './bots/plan.js';
import { explainHand, stakeText } from './explain.js';
import { Hud, counterOn } from './hud.js';

const HUD_ROW = 34; // the HUD's row under the seats' band on an upright phone

/** The middle of the table: the deck before the deal, the landlord's cards during the auction, and the swept rounds */
export const MIDDLE = { x: 0, z: 0 };
const KITTY_Z = -0.01;
const GAP = 0.024; // how far apart the cards of a play lie, so every index shows
const RAISE = 0.004; // the play to beat sits a little higher
// A long play (a straight of 12, an airplane with wings) closes up so it stays this wide (metres)
const WIDE = { landscape: 0.18, portrait: 0.12 };

// A side seat's play keeps its outer end where a five-card play's would be, and grows towards the middle: a long play never runs under
// the seat's plate or off the side of the screen
const SPAN = 4 * GAP;

/** What the camera frames: the seats' fans and every play row (five cards wide at a side seat; a longer one grows inwards) */
export function doudizhuFit(table) {
  const pts = table.defaultFitPoints();
  const half = SPAN / 2 + CARD_W / 2 + 0.005;
  for (let s = 0; s < table.seating.n; s++) {
    const p = table.playSpot(s);
    pts.push(new Vector3(p.x - half, FELT_Y, p.z - CARD_H / 2), new Vector3(p.x + half, FELT_Y, p.z + CARD_H / 2));
  }
  return pts;
}

const sameMove = (a, b) => a.type === b.type && (a.type !== 'play' ? a.bid === b.bid : a.cards.length === b.cards.length && a.cards.every((c) => b.cards.includes(c)));
const lower = (s) => s.replace(/^[A-Z](?=[a-z ])/, (x) => x.toLowerCase());
const signed = (n) => (n > 0 ? `+${n}` : String(n));

export class DoudizhuGame extends Controller {
  /** options: { mode, seed, rules (overrides), match (a saved match to resume) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...DEFAULT_OPTIONS, ...ruleSettings(), ...(options.rules ?? {}) };
    this.options = { reveal: rules.reveal !== false && rules.reveal !== 'false', hands: Number(rules.hands ?? DEFAULT_OPTIONS.hands) };
    this.rng = this.seed ? seededRng(`doudizhu-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(3, this.seed ? seededRng(`seats-${this.seed}`) : null);
    // Your seat, and each seat's name and colour (offline: you at 0, the robots round the table)
    this.me = 0;
    this.names = this.robots.map((r, s) => (s === 0 ? 'You' : r.name));
    this.colors = this.robots.map((r) => r.look.body);
    this.cancelled = false;
    this.match = options.match ?? newMatch({ players: 3, target: null, dealer: 2 });
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.onTable = new Map(); // seat → its play this round, face up in front of it
    this.topCards = [];
    this.kittyUp = false; // the landlord's cards lie face up in the middle
    this.pile = 0;
    this.ui = null;
    this.grouped = !!loadSettings().group;
    this.hud = new Hud(app, this.mode);
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.portrait = this.isPortrait();
    this.onResize = () => this.replaceTable();
    app.stage.onResize.add(this.onResize);
  }

  isPortrait() {
    const st = this.app.stage;
    return st.height > st.width * 1.05;
  }

  gapFor(n) {
    const wide = this.isPortrait() ? WIDE.portrait : WIDE.landscape;
    return Math.min(GAP, wide / Math.max(1, n - 1));
  }

  poseFor(seat, cards, raise = 0) {
    const t = this.table;
    const gap = this.gapFor(cards.length);
    const spot = t.playSpot(seat);
    const inward = seat === t.seating.me ? 0 : -Math.sign(spot.x) * Math.max(0, ((cards.length - 1) * gap - SPAN) / 2);
    return (k, n) => {
      const p = t.playPose(seat, k, n, { raise, gap });
      p.pos.x += inward;
      return p;
    };
  }

  replaceTable() {
    const portrait = this.isPortrait();
    if (portrait === this.portrait) return;
    this.portrait = portrait;
    const t = this.table;
    for (const [seat, cards] of this.onTable) t.move(cards, this.poseFor(seat, cards, cards === this.topCards ? RAISE : 0), { duration: 0.3, lift: 0 });
    this.table.applyLayout();
  }

  onLeave() {
    this.app.stage.onResize.delete(this.onResize);
    this.resolveHuman?.(null);
    this.host.dispose();
    this.hud.dispose();
    this.table.setReserveTop(0);
    for (let s = 0; s < 3; s++) this.table.plates.els[s]?.classList.remove('landlord');
    const hand = this.table.hand;
    hand.onSelect = null;
    hand.onDoubleTap = null;
    hand.onEnter = null;
    hand.setGroups(null);
    hand.setEnabled(false);
  }

  // --- the match ---

  async run() {
    this.setupSeats();
    while (!this.match.over) {
      const s = await this.playHand();
      this.check();
      if (s.redeal) continue;
      await this.showHandResult();
      this.check();
      if (this.mode === 'play') saveMatch(this.match.over ? null : { options: this.options, match: this.match });
    }
    if (this.mode === 'play') saveMatch(null);
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== 3 || t.seating.direction !== 'ccw') t.setSeats(3, { direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', role: '', warnAt: 2, out: false, winner: false, acting: false }));
    this.hud.show(true);
    // On an upright phone the HUD sits under the plates' band: the camera leaves room for it
    t.setReserveTop(HUD_ROW);
    this.hud.setStake(0, 0);
    this.hud.setKitty(null);
    this.hud.setSeen([], []);
  }

  /** The landlord's plate wears the hat; the others are peasants */
  markRoles(landlord) {
    const t = this.table;
    for (let s = 0; s < 3; s++) {
      t.plates.els[s]?.classList.toggle('landlord', s === landlord);
      t.plates.set(s, { role: landlord < 0 ? '' : s === landlord ? 'Landlord' : 'Peasant' });
    }
  }

  /**
   * One hand, from the shuffle to the last card. `deck` stacks it, `first` says who bids first, and `prepare(state)` can change it before
   * it starts (lessons and tests: skipAuction, or a hand already part played). Returns the final state (redeal set if all passed).
   */
  async playHand({ deck = null, prepare = null, first = null } = {}) {
    const t = this.table;
    this.phase = 'deal';
    const state = create(this.options, this.rng, { deck, dealer: this.match.dealer, first });
    prepare?.(state);
    this.state = state;
    this.onTable.clear();
    this.topCards = [];
    this.pile = 0;
    this.kittyUp = false;
    t.hand.reserve(state.phase === 'play' ? Math.max(17, state.hands[0].length) : 17);
    t.hand.setGroups(null);
    t.plates.clearNotes();
    this.markRoles(state.phase === 'play' ? state.landlord : -1);
    this.robots.forEach((r, s) => t.plates.set(s, { out: false, winner: false, count: null }));
    this.hud.setStake(state.phase === 'play' ? state.bid : 0, state.bombs);
    this.hud.setKitty(state.phase === 'play' && (this.options.reveal || state.landlord === this.me) ? sortCards(state.kitty) : null);
    this.hud.setSeen([], state.played);
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.check();
    this.hud.setSeen(this.mine(state), state.played);
    this.updatePlates();
    let s = state;
    if (s.phase === 'bid') {
      this.phase = 'bid';
      await this.showMarker(s);
      this.check();
    } else {
      this.phase = 'play';
      this.regroup();
    }
    while (!s.over) {
      await this.gate();
      const seat = s.turn;
      t.plates.setActing(seat);
      const move = seat === this.me ? await this.humanMove(s) : await this.robotMove(seat, s);
      this.check();
      let res = apply(s, move);
      if (res.error) {
        // A move the rules refused (shouldn't happen): a pass, or the first legal move, instead
        console.warn('refused', move, res.error);
        const moves = legal(s, seat);
        res = apply(s, moves.find((m) => m.type === 'pass' || (m.type === 'bid' && m.bid === 0)) ?? moves[0]);
      }
      s = res.state;
      this.state = s;
      await this.present(res.events, s);
      if (this.afterEvents) await this.afterEvents(res.events, s);
      this.check();
    }
    t.plates.setActing(-1);
    this.phase = 'result';
    if (s.redeal) {
      // Everyone passed: the cards are thrown in, and the next player deals
      toast('Everyone passed: the cards are thrown in and dealt again.', 2.4);
      await this.wait(1.2);
      this.check();
      this.match.dealer = (this.match.dealer + 1) % 3;
    }
    return s;
  }

  /** The deal: one card at a time from the dealer's right, 17 each; the last three stay face down in the middle */
  async dealAnimation(state) {
    const t = this.table;
    const first = (state.dealer + 1) % 3;
    const order = [];
    const each = Math.max(...state.hands.map((x) => x.length));
    for (let r = 0; r < each; r++) for (let p = 0; p < 3; p++) { const seat = (first + p) % 3; if (r < state.hands[seat].length) order.push([seat, state.hands[seat][r]]); }
    const inHands = new Set(state.hands.flat());
    for (const c of state.played) this.toPile(c, true);
    const kitty = state.phase === 'bid' ? state.kitty : [];
    const pile = [...order.map(([, c]) => c), ...kitty, ...ALL.filter((c) => !inHands.has(c) && !state.played.includes(c) && !kitty.includes(c))];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k, { spot: MIDDLE }), visible: true, glow: 0 }));
    await t.deal(order, { gap: this.fast ? 0.003 : 0.032 });
    this.check();
    for (const c of ALL) if (!inHands.has(c) && !state.played.includes(c) && !kitty.includes(c)) t.deck.set(c, { visible: false });
    if (kitty.length) await t.move(kitty, (k, n) => t.centrePose(k, n, { z: KITTY_Z, up: false }), { duration: this.fast ? 0.05 : 0.3, stagger: 0.05 });
    this.check();
  }

  /** The face-up card turned in the deal: whoever drew it bids first */
  async showMarker(state) {
    const c = state.marker;
    if (c === null || c === undefined) return;
    const t = this.table;
    const who = state.first;
    const mine = who === t.handSeat;
    const words = `The face-up card, ${cardText(c)}, went to ${mine ? 'you' : this.names[who]}, so ${mine ? 'you bid' : `${this.names[who]} bids`} first.`;
    toast(words, 2.6);
    announce(words);
    if (mine) {
      t.hand.setGlow([c]);
      await this.wait(1.1);
      t.hand.setGlow([]);
      return;
    }
    t.setFace(c, c % 54);
    const spot = t.seating.spot(who, 0.2);
    await t.move([c], [{ pos: new Vector3(spot.x * 0.8, FELT_Y + 0.03, spot.z * 0.8), quat: faceUp(0), scale: 1, bend: 0, peel: 0 }], { duration: this.fast ? 0.05 : 0.3, lift: 0.03 });
    await this.wait(1.1);
    t.setFace(c, null);
    await t.layFan(who);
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
    await this.table.collect(cards, poses, { duration: this.fast ? 0.05 : duration, flip: 'down' });
  }

  // --- turns ---

  async robotMove(seat, state) {
    const moves = legal(state, seat);
    const scripted = this.scripted(seat, state);
    if (scripted) {
      await this.think(seat, 0.3);
      const m = { ...scripted, seat };
      if (m.type === 'play') m.cards = sortCards(m.cards);
      if (m.type === 'play' ? !whyNot(state, seat, m.cards) : moves.some((x) => sameMove(x, m))) return m;
      console.warn('a scripted move that isn’t legal', m);
    }
    const v = view(state, seat);
    const partnerOfMe = state.phase === 'play' && state.landlord !== 0 && seat !== state.landlord;
    const level = this.levelFor(seat, partnerOfMe);
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona: this.robots[seat], seed: this.seed ? `${this.seed}-${this.match.hands.length}-${state.log.length}-${seat}` : null, names: this.names }),
      this.think(seat, state.phase === 'bid' ? 0.5 : moves.length > 8 ? 0.7 : moves.length > 2 ? 0.4 : 0.15)
    ]);
    this.check();
    if (move && move.type === 'play' && !whyNot(state, seat, move.cards)) return { type: 'play', seat, cards: sortCards(move.cards) };
    if (move && move.type !== 'play' && moves.some((m) => sameMove(m, move))) return { type: move.type, seat, bid: move.bid };
    return moves.find((m) => m.type === 'pass' || (m.type === 'bid' && m.bid === 0)) ?? moves[0];
  }

  async humanMove(state) {
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    for (;;) {
      if (this.cancelled) throw new Stopped();
      const move = state.phase === 'bid' ? await this.humanBid(state) : await this.humanPlay(state);
      this.check();
      if (!move) throw new Stopped();
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      this.table.hand.setDim([]);
      this.table.hand.setGlow([]);
      return move;
    }
  }

  /** Your bid: 1, 2 or 3 (higher than the bid so far), or Pass */
  async humanBid(state) {
    const high = state.high;
    const me = this.me;
    const by = high ? (state.highSeat === me ? 'you' : this.names[state.highSeat]) : '';
    const info = high ? `${by === 'you' ? 'You' : by} bid ${high}. Bid higher to be the landlord, or pass.` : 'Bid to be the landlord (the bid is the stake), or pass.';
    this.ui = { state, moves: legal(state, me), base: info };
    if (this.hints !== false) this.app.coach?.showHint(true);
    const buttons = [
      { id: 'bid-0', label: 'Pass', kind: 'pass', key: 'p' },
      ...[1, 2, 3].map((b) => ({ id: `bid-${b}`, label: String(b), sub: b === 3 ? 'ends it' : 'bid', kind: b === 3 ? 'primary' : 'ghost', key: String(b), disabled: b <= high }))
    ];
    const id = await this.app.actions.ask(buttons, { info });
    this.app.actions.hide();
    this.app.coach?.showHint(false);
    this.ui = null;
    if (!id) return null;
    return { type: 'bid', seat: me, bid: Number(id.slice(4)) };
  }

  /** Your play: select cards, then Play, or Pass; Hint picks plays for you; a double tap plays; Group arranges the hand into plays */
  async humanPlay(state) {
    const t = this.table;
    const hand = t.hand;
    const me = this.me;
    const moves = legal(state, me);
    const plays = moves.filter((m) => m.type === 'play');
    const canPass = moves.some((m) => m.type === 'pass');
    const top = state.top;
    const partner = partnerOf(state, me);
    const by = top ? (top.seat === me ? 'your' : `${this.names[top.seat]}’s`) : '';
    const what = top ? lower(describe(top.combo)) : '';
    const base = !top ? (state.leads === 0 && state.landlord === me ? 'You’re the landlord: lead anything.' : 'Your lead: any combination.')
      : top.seat === partner ? `${this.names[partner]}, your partner, is winning with ${what}: pass, or play over it.`
        : plays.length ? `Beat ${by} ${what}, or pass.` : `Nothing you hold beats ${by} ${what}: pass.`;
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
        const options = plays.filter((m) => m.cards.includes(card));
        if (!options.length) { this.app.sound.play('pass'); toast(top ? `No play with ${cardText(card)} beats ${what}.` : `${cardText(card)} isn’t in a play.`); return; }
        hand.select(options[0].cards);
        resolve(options[0]);
      };
      hand.onEnter = null;
      this.app.actions.ask([
        { id: 'hint', label: 'Hint', kind: 'ghost', key: 'h', onClick: () => this.nextHint() },
        { id: 'group', label: 'Group', sub: this.grouped ? 'on' : 'off', kind: 'ghost', key: 's', onClick: () => this.toggleGroup() },
        { id: 'pass', label: 'Pass', kind: 'pass', key: 'p', disabled: !canPass, sub: canPass ? '' : 'you lead' },
        { id: 'play', label: 'Play', kind: 'primary', key: 'Enter', disabled: true, sub: 'pick cards' }
      ], { info: base }).then((id) => {
        if (id === 'pass') resolve({ type: 'pass', seat: me });
        else if (id === 'play') resolve(playFor(state, me, hand.selectedCards()));
        else if (id === null) resolve(null);
      });
      if (hand.selected.size) hand.clearSelection(); else this.updatePlay([]);
    });
    this.resolveHuman = null;
    hand.onSelect = null;
    hand.onDoubleTap = null;
    hand.setEnabled(false);
    this.app.actions.hide();
    this.app.coach?.showHint(false);
    this.ui = null;
    return move;
  }

  /** The Play button and the line above it, for the cards selected now */
  updatePlay(cards) {
    const u = this.ui;
    if (!u || !u.plays) return;
    const a = this.app.actions;
    if (!cards.length) {
      a.update('play', { disabled: true, sub: 'pick cards' });
      a.setInfo(u.base);
      return;
    }
    const combo = classify(cards);
    const move = playFor(u.state, this.me, cards);
    if (move) {
      a.update('play', { disabled: false, sub: shortName(combo) });
      a.setInfo(u.state.top ? `${describe(combo)} beats ${lower(describe(u.state.top.combo))}.` : `${describe(combo)}: Play to lead it.`);
      return;
    }
    const top = u.state.top?.combo;
    const short = !combo ? 'not a play' : top && (combo.type !== top.type || combo.size !== top.size) ? 'wrong shape' : 'too low';
    a.update('play', { disabled: true, sub: short });
    a.setInfo(whyNot(u.state, this.me, cards) ?? u.base);
  }

  /** Hint: the plays that beat the table, weakest first (bombs last); on a lead, the coach's favourites first. One per press. */
  hintOrder(state, moves) {
    const plays = moves.filter((m) => m.type === 'play');
    if (plays.length <= 1) return plays;
    if (state.top) return plays;
    const scored = scoreMoves(view(state, this.me), plays, { persona: COACH, names: this.names });
    return scored.sort((a, b) => b.score - a.score).map((x) => x.move);
  }

  nextHint() {
    const u = this.ui;
    if (!u?.hints) return;
    if (!u.hints.length) { toast('Nothing in your hand beats it: pass.'); return; }
    u.hintAt = (u.hintAt + 1) % u.hints.length;
    this.table.hand.select(u.hints[u.hintAt].cards);
  }

  /** A change in Settings (the shell's settingsRows): the counter and Group apply at once */
  onSetting(key, value) {
    if (key === 'counter') { this.hud.open = counterOn(this.hud.mode); this.hud.renderCounter(); }
    if (key === 'group' && this.grouped !== value) {
      this.grouped = value;
      this.regroup();
      if (this.app.actions.buttons.has('group')) this.app.actions.update('group', { sub: this.grouped ? 'on' : 'off' });
    }
  }

  toggleGroup() {
    this.grouped = !this.grouped;
    saveSettings({ group: this.grouped });
    this.regroup();
    this.app.actions.update('group', { sub: this.grouped ? 'on' : 'off' });
  }

  /** Group on: the hand in the plays a robot would make (bombs, airplanes, straights, pairs in a row, triples, pairs, singles) */
  regroup() {
    const hand = this.table.hand;
    if (!this.grouped || !hand.cards.length) { if (hand.groups) hand.setGroups(null); return; }
    hand.setGroups(groupHand(hand.cards));
  }

  refreshDim() {
    const hand = this.table.hand;
    const u = this.ui;
    if (!u?.plays || !loadSettings().dimUnplayable) { hand.setDim([]); return; }
    const used = new Set(u.plays.flatMap((m) => m.cards));
    // The canonical plays use each rank's lowest cards: any card of a rank in a play is playable
    const ranks = new Set([...used].map(rankKey));
    hand.setDim(hand.cards.filter((c) => !ranks.has(rankKey(c))));
  }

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
      if (e.type === 'bid') {
        t.plates.set(e.seat, { note: e.bid ? `Bid ${e.bid}` : 'Pass' });
        this.hud.setStake(0, 0);
        announce(`${who(e.seat)} ${e.bid ? `${e.seat === me ? 'bid' : 'bids'} ${e.bid}` : e.seat === me ? 'pass' : 'passes'}`);
        await this.wait(0.25);
      } else if (e.type === 'landlord') {
        await this.wait(0.35);
        await this.handOver(e, state);
      } else if (e.type === 'redeal') {
        t.plates.clearNotes();
      } else if (e.type === 'play') {
        await this.showPlay(e, state);
      } else if (e.type === 'pass') {
        t.plates.set(e.seat, { note: 'Pass' });
        announce(`${who(e.seat)} ${e.seat === me ? 'pass' : 'passes'}`);
      } else if (e.type === 'round') {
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
        await this.showOver(e, state);
      }
      if (e.type === 'play' || e.type === 'pass') await this.wait(e.type === 'play' ? 0.15 : 0.08);
    }
    this.updatePlates();
  }

  /** The auction is over: the landlord's cards turn up for all (or stay down, a house rule), then go to the landlord */
  async handOver(e, state) {
    const t = this.table;
    const L = e.seat;
    const kitty = e.kitty;
    const mine = L === t.handSeat;
    const show = this.options.reveal || mine;
    this.phase = 'play';
    t.plates.clearNotes();
    this.markRoles(L);
    t.plates.set(L, { note: `Bid ${e.bid}` });
    this.hud.setStake(e.bid, 0);
    const words = `${mine ? 'You are' : `${this.names[L]} is`} the landlord (stake ${e.bid}).`;
    announce(words);
    if (show) {
      for (const c of kitty) t.setFace(c, c % 54);
      this.kittyUp = true;
      await t.move(kitty, (k, n) => t.centrePose(k, n, { z: KITTY_Z, up: true }), { duration: this.fast ? 0.05 : 0.35, stagger: 0.08, lift: 0.03 });
      this.check();
      toast(`${words} ${mine ? 'You take' : 'It takes'} ${cardsText(sortCards(kitty))}.`, 2.6);
      await this.wait(1.3);
      this.check();
    } else toast(words, 2.2);
    this.kittyUp = false;
    if (!mine) for (const c of kitty) t.setFace(c, null);
    t.hand.reserve(mine ? 20 : 17);
    await t.give(L, kitty, { stagger: 0.06 });
    this.check();
    if (mine) {
      t.hand.setGlow(kitty);
      setTimeout(() => { if (!this.stopped && !this.resolveHuman) this.table.hand.setGlow([]); }, 1600);
    }
    this.regroup();
    this.hud.setKitty(show ? sortCards(kitty) : null);
    this.hud.setSeen(this.mine(state), state.played);
  }

  /** Your cards (none for a page watching a room) */
  mine(state) {
    const me = this.table.handSeat;
    return me >= 0 ? state.hands[me] : [];
  }

  async showPlay(e, state) {
    const t = this.table;
    const me = t.handSeat;
    const name = e.seat === me ? 'You' : this.names[e.seat];
    const before = this.onTable.get(e.seat) ?? [];
    if (before.length) { this.onTable.delete(e.seat); await this.sweep(before, 0.22); }
    // The play it beat steps down
    const old = this.topCards.filter((c) => [...this.onTable.values()].some((cards) => cards.includes(c)));
    if (old.length) {
      const seat = [...this.onTable.entries()].find(([, cards]) => cards.includes(old[0]))[0];
      t.glow([]);
      t.move(old, this.poseFor(seat, old), { duration: 0.15, lift: 0 });
    }
    const shape = this.isPortrait();
    const p = t.play(e.seat, e.cards, this.poseFor(e.seat, e.cards, RAISE), { duration: this.fast ? 0.05 : 0.34, stagger: this.fast ? 0 : Math.min(0.035, 0.3 / e.cards.length) });
    // The hand forgets its groups when cards leave: arrange it again at once
    if (e.seat === me) this.regroup();
    await p;
    this.onTable.set(e.seat, e.cards);
    this.topCards = e.cards;
    if (shape !== this.isPortrait()) t.move(e.cards, this.poseFor(e.seat, e.cards, RAISE), { duration: 0.2, lift: 0 });
    t.glow(e.cards, 0.32);
    const count = state.hands[e.seat].length;
    t.plates.set(e.seat, { note: shortName(e.combo), count: e.seat === me ? null : count });
    this.markLastCards(state);
    this.hud.setSeen(this.mine(state), state.played);
    if (e.bomb) {
      const spot = t.playSpot(e.seat);
      t.sparks?.burst(new Vector3(spot.x, FELT_Y + 0.02, spot.z), e.combo.type === 'rocket' ? 90 : 60);
      this.app.sound.play('snap');
      this.hud.setStake(state.bid, state.bombs);
      toast(`${e.combo.type === 'rocket' ? 'The rocket' : 'A bomb'}! The stake doubles: now ${state.bid * 2 ** state.bombs}.`, 2);
    }
    announce(`${name} ${e.seat === me ? 'play' : 'plays'} ${describe(e.combo)}${e.seat !== me && count <= 2 && count > 0 ? `. ${name} has ${count === 1 ? 'one card' : 'two cards'} left` : ''}`);
    if (e.seat !== me && count === 1 && !state.over) this.app.sound.play('select');
  }

  async showOver(e, state) {
    const t = this.table;
    const L = state.landlord;
    const me = t.handSeat;
    const mine = me < 0 ? null : L === me ? e.winner === me : e.winner !== L;
    this.app.sound.play(mine === null ? 'play' : mine ? 'win' : 'lose');
    t.glow([]);
    if (e.spring || e.antiSpring) toast(`${e.spring ? 'A spring' : 'An anti-spring'}! The stake doubles: ${state.stake}.`, 2.4);
    // Everyone's cards turn up where they sit
    for (let s = 0; s < 3; s++) {
      if (s === me) continue;
      const cards = sortCards(state.hands[s]);
      if (!cards.length) continue;
      t.fans.set(s, cards);
      for (const c of cards) t.deck.set(c, { glow: 0 });
      await t.move(cards, (k, n) => ({ ...t.fanPose(s, k, n), quat: faceUp(0) }), { duration: this.fast ? 0.05 : 0.3 });
      for (const c of cards) t.setFace(c, c % 54);
    }
  }

  /** A robot down to one card glows its last card (its plate glows amber at two or fewer) */
  markLastCards(state) {
    for (let s = 0; s < 3; s++) {
      if (s === this.table.handSeat) continue;
      const h = state.hands[s];
      if (h.length === 1 && !state.over) this.table.deck.set(h[0], { glow: 0.7 });
    }
  }

  updatePlates() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < 3; seat++) this.table.plates.set(seat, { count: seat === this.table.handSeat ? null : s.hands[seat].length });
  }

  // --- results ---

  async showHandResult() {
    const s = this.state;
    const L = s.landlord;
    const name = (seat) => this.names[seat];
    const lordWon = s.winner === L;
    addHand(this.match, { scores: s.scores, note: `${name(L)} landlord, ${lordWon ? 'won' : 'lost'}`, extra: { landlord: L, stake: s.stake } });
    if (this.match.hands.length >= this.options.hands) endMatch(this.match);
    const mine = s.scores[0];
    if (this.mode === 'play') {
      bumpStats({ hands: 1, handsWon: mine > 0 ? 1 : 0, points: mine, asLandlord: L === 0 ? 1 : 0, landlordWon: L === 0 && lordWon ? 1 : 0, springs: s.spring || s.antiSpring ? 1 : 0, bestHand: mine });
    }
    const title = L === 0 ? (lordWon ? 'You won as the landlord!' : 'The peasants beat you')
      : lordWon ? `${name(L)}, the landlord, won` : `You and ${name(partnerOf(s, 0))} won!`;
    const m = this.match;
    const rows = [0, 1, 2].map((seat) => [`${name(seat)}${seat === L ? ', landlord' : ''}`, `${signed(s.scores[seat])}  (total ${signed(m.totals[seat])})`, s.scores[seat] > 0 ? 'plus' : 'minus']);
    const what = await showResult(this.app, {
      title,
      sub: `${stakeText(s)}. The landlord ${lordWon ? 'wins' : 'pays'} ${s.stake} ${lordWon ? 'from' : 'to'} each peasant. Hand ${m.hands.length} of ${this.options.hands}.`,
      rows, why: loadSettings().hints || this.mode === 'lesson' ? explainHand(s, this.names) : null,
      next: this.mode === 'lesson' ? 'Next' : m.over ? 'See the result' : 'Next hand', sheet: () => this.app.openSheet(() => { this.app.hidePanel('playing'); })
    });
    if (what === 'hidden') throw new Stopped();
  }

  async showMatchResult() {
    const m = this.match;
    const won = m.winner === 0;
    if (this.mode === 'play') bumpStats({ played: 1, won: won ? 1 : 0 });
    this.app.sound.play(won ? 'win' : 'lose');
    await showResult(this.app, {
      title: won ? 'You won the match!' : `${this.names[m.winner]} won the match`,
      sub: `The most points after ${m.hands.length} hands.`,
      rows: m.totals.map((x, i) => [this.names[i], signed(x), i === m.winner ? 'plus' : '']),
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    return {
      title: 'Score sheet', sub: `Points after each hand; the most after ${this.options.hands} hands wins`,
      body: sheetBox({
        columns: this.names, rows: m.hands.map((hh, i) => [`Hand ${i + 1}`, ...hh.scores.map((x, seat) => `${signed(x)}${hh.extra?.landlord === seat ? ' L' : ''}`)]), totals: m.totals.map(signed),
        note: 'L marks the landlord, who wins or pays the stake to each peasant. The stake is the bid, doubled for each bomb or rocket and for a spring or anti-spring.'
      })
    };
  }

  // --- in a room: shared/src/net/room-page.js draws this page's masked state through these ---

  /** The seats: `me` drawn at the bottom, `hand` the seat whose cards are your hand (-1 watching), each seat's name and colour */
  seatRoom({ me, hand, names, colors }) {
    const t = this.table;
    this.me = hand;
    this.names = names;
    this.colors = colors;
    t.setSeats(3, { me, hand, direction: 'ccw' });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', tag: '', role: '', warnAt: 2, out: false, winner: false, acting: false }));
    this.hud.show(true);
    t.setReserveTop(HUD_ROW);
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up */
  lay(state) {
    const t = this.table;
    this.state = state;
    this.phase = state.over ? 'result' : state.phase === 'bid' ? 'bid' : 'play';
    const me = t.handSeat;
    const ended = state.over && !state.redeal;
    t.hand.reserve(state.landlord === me ? 20 : 17);
    t.fans.clear();
    t.glow([]);
    this.markRoles(state.landlord);
    for (let s = 0; s < 3; s++) {
      if (s === me) continue;
      const cards = ended ? sortCards(state.hands[s]) : state.hands[s];
      t.fans.set(s, cards.slice());
      cards.forEach((c, k) => {
        t.deck.set(c, { ...t.fanPose(s, k, cards.length), ...(ended ? { quat: faceUp(0) } : {}), visible: true, glow: 0, dim: 0 });
        t.setFace(c, ended ? c % 54 : null);
      });
    }
    // The landlord's cards face down in the middle during the auction (after it, they're in the landlord's hand)
    this.kittyUp = false;
    if (state.landlord < 0) state.kitty.forEach((c, k) => { t.deck.set(c, { ...t.centrePose(k, 3, { z: KITTY_Z, up: false }), visible: true, glow: 0, dim: 0 }); t.setFace(c, null); });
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
      const pose = this.poseFor(seat, cards, cards === this.topCards ? RAISE : 0);
      cards.forEach((c, k) => { t.deck.set(c, { ...pose(k, cards.length), visible: true, glow: 0, dim: 0 }); t.setFace(c, c % 54); });
    }
    if (this.topCards.length && !state.over) t.glow(this.topCards, 0.32);
    if (me >= 0) {
      for (const c of state.hands[me]) t.setFace(c, c % 54);
      t.hand.set(state.hands[me]);
    } else t.hand.set([]);
    this.regroup();
    t.plates.clearNotes();
    if (state.phase === 'bid' || state.redeal) for (const b of state.bids) t.plates.set(b.seat, { note: b.bid ? `Bid ${b.bid}` : 'Pass' });
    else if (state.top) state.last.forEach((x, seat) => { if (x) t.plates.set(seat, { note: x === 'pass' ? 'Pass' : shortName(classify(x)) }); });
    for (let s = 0; s < 3; s++) t.plates.set(s, { out: false, winner: ended && state.winner === s });
    if (ended) t.plates.set(state.winner, { note: 'Out!' });
    const shown = state.landlord >= 0 && (this.options.reveal || state.landlord === me);
    this.hud.setStake(state.bid, state.bombs);
    this.hud.setKitty(shown ? sortCards(state.kitty) : null);
    this.hud.setSeen(this.mine(state), state.played);
    this.updatePlates();
    this.markLastCards(state);
    t.plates.setActing(state.over ? -1 : state.turn);
    t.changed();
  }

  /** The shuffle, the deal and the face-up card, drawn from the masked state after the deal */
  async dealShow(state) {
    const t = this.table;
    this.state = state;
    this.phase = 'deal';
    this.onTable.clear();
    this.topCards = [];
    this.pile = 0;
    this.kittyUp = false;
    t.glow([]);
    t.hand.reserve(17);
    t.hand.setGroups(null);
    t.plates.clearNotes();
    this.markRoles(-1);
    for (let s = 0; s < 3; s++) t.plates.set(s, { out: false, winner: false, count: null });
    this.hud.setStake(0, 0);
    this.hud.setKitty(null);
    this.hud.setSeen([], []);
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.check();
    this.hud.setSeen(this.mine(state), state.played);
    this.updatePlates();
    this.phase = 'bid';
    await this.showMarker(state);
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
      this.think(seat, v.phase === 'bid' ? 0.5 : moves.length > 8 ? 0.7 : moves.length > 2 ? 0.4 : 0.15)
    ]);
    if (!move) return null;
    return move.type === 'play' ? { type: 'play', seat, cards: sortCards(move.cards) } : move.type === 'bid' ? { type: 'bid', seat, bid: move.bid } : { type: move.type, seat };
  }

  /** Each seat's tag (deals, away, robot playing) and who is to play */
  plates({ tags, acting }) {
    tags.forEach((tag, s) => this.table.plates.set(s, { tag }));
    this.table.plates.setActing(acting);
  }

  /** The hand's result card in a room */
  resultCard({ state: s, scores, totals, names, me, next }) {
    const who = (seat) => (seat === me ? 'You' : names[seat]);
    if (s.redeal) {
      return showResult(this.app, {
        title: 'Thrown in', sub: 'Everyone passed: the cards are dealt again. This hand doesn’t count.',
        rows: [['Match', totals.map((x, i) => `${who(i)} ${signed(x)}`).join(' · ')]], next
      });
    }
    const L = s.landlord;
    const lordWon = s.winner === L;
    const title = me < 0 ? (lordWon ? `${names[L]}, the landlord, won` : 'The peasants won')
      : L === me ? (lordWon ? 'You won as the landlord!' : 'The peasants beat you')
        : lordWon ? `${names[L]}, the landlord, won` : `You and ${names[partnerOf(s, me)]} won!`;
    const rows = [0, 1, 2].map((seat) => [`${who(seat)}${seat === L ? ', landlord' : ''}`, `${signed(scores[seat] ?? 0)}  (total ${signed(totals[seat])})`, (scores[seat] ?? 0) > 0 ? 'plus' : 'minus']);
    return showResult(this.app, {
      title, sub: `${stakeText(s)}. The landlord ${lordWon ? 'wins' : 'pays'} ${s.stake} ${lordWon ? 'from' : 'to'} each peasant.`,
      rows, why: loadSettings().hints && this.hints !== false ? explainHand(s, names.map((n, i) => who(i))) : null, next
    });
  }

  /** The score sheet in a room: points after each hand (L the landlord); a deal thrown in scores nothing */
  roomSheet({ match: m, names }) {
    return {
      title: 'Score sheet', sub: `Points after each hand; the most after ${m.length} hands wins`,
      body: sheetBox({
        columns: names, rows: m.hands.map((hh, i) => [`Hand ${i + 1}`, ...hh.scores.map((x) => (hh.extra?.redeal ? '·' : signed(x)))]), totals: m.totals.map(signed),
        note: 'The landlord wins or pays the stake to each peasant. · marks a deal everyone passed, thrown in.'
      })
    };
  }

  /** For the room checks: what the table draws against the state, as a list of differences */
  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s) return out;
    const me = t.handSeat;
    const list = (a) => a.slice().sort((x, y) => x - y).join(',');
    if (me >= 0 && list(t.hand.cards) !== list(s.hands[me])) out.push(`your hand ${list(t.hand.cards)}, not ${list(s.hands[me])}`);
    for (let seat = 0; seat < 3; seat++) if (seat !== me && list(t.fans.get(seat) ?? []) !== list(s.hands[seat])) out.push(`seat ${seat + 1} holds ${(t.fans.get(seat) ?? []).length}, not ${s.hands[seat].length}`);
    const up = new Set([...(me >= 0 ? s.hands[me] : []), ...(s.over && !s.redeal ? s.hands.flat() : [])]);
    for (const cards of this.onTable.values()) for (const c of cards) up.add(c);
    if (this.kittyUp) for (const c of s.kitty) up.add(c);
    if (s.marker !== null && s.marker !== undefined) up.add(s.marker);
    for (const c of ALL) {
      const p = t.deck.pose(c);
      if (!p.visible || p.layer >= 54) continue;
      if (p.layer !== c % 54) out.push(`card ${c} shows face ${p.layer}`);
      else if (!up.has(c)) out.push(`card ${c} lies face up`);
    }
    if (s.top && !s.over) for (const c of s.top.cards) if (t.deck.pose(c).layer !== c % 54) out.push(`the play to beat's ${c} is face down`);
    return out;
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.turn !== this.me || s.over || !this.ui) return null;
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
    const cards = [...this.onTable.values()].flat();
    if (this.kittyUp && this.state) cards.push(...this.state.kitty);
    for (const c of cards) {
      const r = t.cardRect(c);
      rects.push({ left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6 });
    }
    const hud = this.hud.rect();
    if (hud) rects.push(hud);
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const me = this.me;
    const mine = me >= 0 && s.turn === me && !s.over && !!this.ui;
    const hand = this.table.hand;
    const shown = s.phase !== 'bid' && (this.options.reveal || s.landlord === me);
    return {
      phase: this.phase, rulesPhase: s.phase, me, players: 3, turn: s.turn, myTurn: mine, hand: me >= 0 ? sortCards(s.hands[me]) : [], selected: mine && s.phase === 'play' ? hand.selectedCards() : [],
      legal: mine ? legal(s, me) : [], top: s.top ? { seat: s.top.seat, cards: s.top.cards.slice(), label: describe(s.top.combo), type: s.top.combo.type, size: s.top.combo.size } : null,
      table: Object.fromEntries([...this.onTable.entries()].map(([seat, cards]) => [seat, cards.slice()])), kitty: this.kittyUp ? s.kitty.slice() : [],
      landlordCards: shown ? s.kitty.slice() : null, counts: s.hands.map((x) => x.length), bids: s.bids.map((b) => ({ ...b })), high: s.high,
      landlord: s.landlord, bid: s.bid, bombs: s.bombs, played: s.played.slice(), playCount: s.playCount.slice(), first: s.first, stake: s.bid ? s.bid * 2 ** s.bombs : 0, leads: s.leads, passes: s.passes, grouped: this.grouped,
      counter: this.hud.open ? this.hud.outCounts() : null, totals: this.match.totals.slice(), hands: this.match.hands.length, handsInMatch: this.options.hands,
      matchOver: this.match.over, options: this.options, over: s.over, winner: s.over ? s.winner : -1
    };
  }
}
