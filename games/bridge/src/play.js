// Bridge and MiniBridge at the table: the match (a Chicago, a rubber or four MiniBridge deals), each deal's bidding (or MiniBridge's
// announcements and contract), the play with dummy face up, claims, the result card with its double-dummy line, and what the table
// shows. You sit South; your robot partner is North and plays a notch better than the opponents. Lessons run this same controller with
// stacked deals and scripted robots.

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { rankOf, suitOf, cardText, packs, SUIT_NAMES } from '@card/shared/cards/ids.js';
import { loadSettings, ruleSettings, bumpStats, saveMatch, speedScale } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, pileY } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { wait } from '@card/shared/render/anim.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, controllerOf, declarerTricks, tricksLeft, rotate } from './rules/bridge.js';
import {
  STRAINS, STRAIN_SYMBOLS, STRAIN_NAMES, SEAT_NAMES, SEAT_LETTERS, NT, isBid, levelOf, makeBid, callText, contractText, sideOf, SIDE_NAMES
} from './rules/auction.js';
import {
  newChicago, scoreChicago, CHICAGO_VUL, chicagoDealer, vulText, newRubber, scoreRubber, rubberVul, newMiniMatch, scoreMini, miniLevel
} from './rules/scoring.js';
import { hcp } from './rules/points.js';

const ALL = packs(1);
/** The order of dummy's columns: trumps first, then the colours alternating */
const DISPLAY = [3, 2, 0, 1];
const suitColumns = (trump) => (trump >= 0 && trump < 4 ? [trump, ...DISPLAY.filter((s) => s !== trump)] : DISPLAY);

/** The robots' code (the bidding tables and the solver) loads when play starts */
export const loadBots = () => import('./bots/index.js');

const portrait = (table) => table.stage.height > table.stage.width * 1.05;

/** What the camera frames: the trick, dummy (when it's down) and the won tricks, plus the other seats' fans in landscape */
export function bridgeFit(table) {
  const pts = table.defaultFitPoints();
  for (const p of table.bridgeExtra ?? []) pts.push(p);
  return pts;
}

export class BridgeGame extends Controller {
  /** options: { mode, seed, kind ('bridge' | 'mini'), rules (overrides), match (a saved match to resume), declareAll } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.kind = options.match ? (options.match.kind === 'mini' ? 'mini' : 'bridge') : options.kind ?? 'bridge';
    this.options = { mode: this.kind, scoring: rules.scoring ?? 'chicago', honours: rules.honours !== false };
    this.declareAll = options.declareAll ?? (this.mode === 'lesson' ? true : !!rules.declareAll);
    this.rng = this.seed ? seededRng(`bridge-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(4, this.seed ? seededRng(`seats-${this.seed}`) : null);
    this.match = options.match ?? (this.kind === 'mini' ? newMiniMatch(4) : this.options.scoring === 'rubber' ? newRubber() : newChicago());
    this.match.dealt ??= 0;
    this.botsReady = loadBots();
    this.bots = null;
    this.host = null;
    this.analysis = null;
    this.state = null;
    this.phase = 'idle';
    this.waiting = false;
    this.resolveHuman = null;
    this.hurry = false;
    this.par = null;
    this.moves = 0;
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.want = null; // lessons: (state) => the move Pip asks for, for the lesson walker
    this.hud = h('div', { class: 'bridge-hud', hidden: true, role: 'status', onclick: () => this.toggleAuction() });
    this.auctionBox = h('div', { class: 'auction-box', hidden: true });
    this.dummyTag = h('div', { class: 'dummy-tag', hidden: true });
    app.ui.append(this.hud, this.auctionBox, this.dummyTag);
    this.place = () => { this.relayoutIfTurned(); this.placeUi(); };
    app.stage.onCamera.add(this.place);
    app.stage.onResize.add(this.place);
  }

  async ensureBots() {
    if (this.bots) return this.bots;
    this.bots = await this.botsReady;
    this.check();
    const worker = () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' });
    this.host = createRobotHost({ decide: this.bots.decide, seeded: !!this.seed, worker, limitMs: 2500 });
    // A second worker works out the double-dummy result while the deal is played
    this.analysis = createRobotHost({ decide: this.bots.decide, seeded: !!this.seed, worker, limitMs: 180000 });
    return this.bots;
  }

  onLeave() {
    this.resolveHuman?.(null);
    this.host?.dispose();
    this.analysis?.dispose();
    this.hud.remove();
    this.auctionBox.remove();
    this.dummyTag.remove();
    this.app.stage.onCamera.delete(this.place);
    this.app.stage.onResize.delete(this.place);
    this.table.bridgeExtra = [];
    const t = this.table;
    t.hand.tapToPlay = false;
    t.hand.onTap = null;
    t.hand.setEnabled(false);
  }

  // --- pacing: Speed up makes a robot declarer's play quick ---

  async think(seat, hardness) {
    if (this.hurry) { await this.gate(); return; }
    // Dummy's plate has stepped aside: the declarer, who chooses dummy's card, shows the thinking
    const who = this.hiddenPlates?.has(seat) ? this.state?.declarer ?? seat : seat;
    return super.think(who, hardness);
  }

  async wait(seconds) {
    return super.wait(this.hurry ? seconds * 0.25 : seconds);
  }

  // --- the match ---

  async run() {
    await this.ensureBots();
    this.setupSeats();
    while (!this.match.over) {
      const s = await this.playDeal();
      this.check();
      const row = this.scoreDeal(s);
      if (this.mode === 'play') saveMatch(this.match.over ? null : { kind: this.kind, options: this.options, match: this.match, declareAll: this.declareAll });
      await this.showDealResult(s, row);
      this.check();
    }
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== 4) t.setSeats(4);
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.hiddenPlates = new Set();
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', role: '', tag: s === 2 ? 'partner' : '', out: false, winner: false, acting: false }));
  }

  /** Who deals the next deal, and who is vulnerable */
  dealParams() {
    const m = this.match;
    if (m.kind === 'chicago') return { dealer: chicagoDealer(m.played), vul: CHICAGO_VUL[m.played] };
    if (m.kind === 'rubber') return { dealer: (2 + m.dealt) % 4, vul: rubberVul(m) };
    return { dealer: (2 + m.dealt) % 4, vul: [false, false] };
  }

  /** One deal from the shuffle to the last trick (or claim). `deck` stacks it, `prepare` adjusts the state (lessons, tests). */
  async playDeal({ deck = null, prepare = null, dealer: fixedDealer = null } = {}) {
    await this.ensureBots();
    const t = this.table;
    this.phase = 'deal';
    const params = this.dealParams();
    const dealer = fixedDealer ?? params.dealer, vul = params.vul;
    let state = create(this.options, this.rng, { deck, dealer, vul });
    prepare?.(state);
    this.state = state;
    this.hurry = false;
    this.par = null;
    this.parPromise = null;
    this.swapped = false;
    this.northStacked = false;
    this.wasTall = portrait(t);
    this.setExtra([]);
    this.dummyTag.hidden = true;
    this.auctionBox.hidden = true;
    this.explainLine = '';
    t.hand.reserve(13);
    this.setupSeats();
    t.plates.clearNotes();
    this.updateHud();
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.check();
    this.phase = state.phase;
    if (state.phase === 'auction') { this.renderAuction(); this.auctionBox.hidden = false; this.placeUi(); }
    if (state.phase === 'play' || state.phase === 'choose') await this.startedPlay(state);
    this.updateHud();
    while (!state.over) {
      await this.gate();
      const actor = this.actor(state);
      t.plates.setActing(state.phase === 'choose' ? state.declarer : state.turn);
      const move = actor === 0 ? await this.humanMove(state) : await this.robotMove(actor, state);
      this.check();
      let res = apply(state, move);
      if (res.error) {
        console.warn('refused', move, res.error);
        res = apply(state, legal(state, actor)[0]);
      }
      this.moves++;
      this.state = res.state;
      await this.present(res.events, res.state);
      state = this.state;
      this.phase = state.phase;
      this.updateHud();
      if (this.afterEvents) await this.afterEvents(res.events, state);
      this.check();
    }
    t.plates.setActing(-1);
    this.app.actions.hide();
    this.phase = 'result';
    return state;
  }

  /** Who chooses the next move: the caller, the declarer naming the contract, or the hand's controller (declarer for dummy) */
  actor(state) {
    if (state.phase === 'choose') return state.declarer;
    if (state.phase === 'play') return controllerOf(state, state.turn);
    return state.turn;
  }

  /** The cards go round from the dealer's left, one at a time */
  async dealAnimation(state) {
    const t = this.table;
    const order = [];
    for (let r = 0; r < 13; r++) for (let p = 1; p <= 4; p++) { const seat = (state.dealer + p) % 4; const c = state.deal[seat][r]; if (c !== undefined) order.push([seat, c]); }
    const pile = order.map(([, c]) => c);
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k), visible: true, layer: 54 }));
    // Cards a lesson took out of play stay hidden
    const used = new Set(pile);
    for (const c of ALL) if (!used.has(c)) t.deck.set(c, { visible: false });
    await t.deal(order, { gap: this.fast ? 0.004 : 0.032 });
    this.check();
    // A lesson may start part-way: cards already played go to the trick rows
    for (const [k, tr] of state.tricks.entries()) {
      const side = sideOf(tr.winner);
      for (const [j, p] of tr.plays.entries()) {
        const fan = t.fans.get(p.seat);
        if (fan) t.fans.set(p.seat, fan.filter((c) => c !== p.cards[0]));
        if (p.seat === 0) t.hand.remove(p.cards);
        t.deck.set(p.cards[0], this.rowPose(side, this.rowCount(state, side, k), j));
      }
    }
  }

  // --- moves ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) {
      await this.think(state.phase === 'play' ? state.turn : seat, 0.3);
      return { ...scripted, seat: scripted.type === 'play' ? state.turn : seat };
    }
    const v = view(state, seat);
    const level = this.levelFor(seat, seat === 2);
    const persona = this.robots[seat];
    const moves = legal(state, seat);
    const hard = state.phase === 'auction' ? 0.45 : state.phase === 'play' ? (moves.length > 2 ? 0.55 : 0.15) : 0.3;
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona, seed: this.seed ? `${this.seed}-${this.match.dealt}-${this.moves}-${seat}` : null }),
      this.think(state.phase === 'play' ? state.turn : seat, hard)
    ]);
    this.check();
    if (move?.type === 'claim') {
      const ok = await this.claimHolds(state, move.tricks);
      this.check();
      if (ok) return { type: 'claim', seat: state.declarer, tricks: move.tricks };
      return move.fallback && moves.some((m) => sameMove(m, move.fallback)) ? move.fallback : moves[0];
    }
    if (move) this.lastReason = { seat, reason: move.reason };
    return move && moves.some((m) => sameMove(m, move)) ? move : moves[0];
  }

  /** A claim of `tricks` (of those left) by the declarer holds against every lie of the defenders' cards */
  async claimHolds(state, tricks) {
    const position = { hands: state.hands.map((x) => x.slice()), trump: state.contract.strain, leader: state.trick.length ? state.trick[0].seat : state.turn, trick: state.trick.map((p) => ({ seat: p.seat, card: p.cards[0] })) };
    if (state.trick.length) return false;
    const v = view(state, state.declarer);
    const voids = this.bots.knownVoids(v).map((x) => [...x]);
    const res = await this.host.decide({ kind: 'claim', position, side: sideOf(state.declarer), tricks, voids }, {});
    return !!res?.ok;
  }

  async humanMove(state) {
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    for (;;) {
      let move;
      if (state.phase === 'auction') move = await this.humanCall(state);
      else if (state.phase === 'announce') move = await this.humanAnnounce(state);
      else if (state.phase === 'choose') move = await this.humanContract(state);
      else move = await this.humanPlay(state);
      this.check();
      if (!move) throw new Stopped();
      if (move.retry) continue;
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      if (move.type === 'claim') {
        this.app.actions.ask([], { info: 'Checking your claim…' });
        const ok = await this.claimHolds(state, move.tricks);
        this.app.actions.hide();
        this.check();
        if (!ok) {
          toast('Not yet: if the cards lie badly, the defenders could still take a trick. Play on.', 3.2);
          continue;
        }
      }
      return move;
    }
  }

  /** Asks with the action bar, as your turn (Pip's hint shows; leaving resolves null) */
  async askHuman(buttons, opts) {
    this.waiting = true;
    this.app.coach?.showHint(true);
    const id = await this.app.actions.ask(buttons, opts);
    this.waiting = false;
    this.app.coach?.showHint(false);
    return id;
  }

  /** The bidding box: a level (1-7), then a strain; or Pass, Double, Redouble */
  async humanCall(state) {
    const calls = legal(state, 0).map((m) => m.call);
    const can = new Set(calls);
    const pts = hcp(state.hands[0]);
    for (;;) {
      const buttons = [1, 2, 3, 4, 5, 6, 7].map((l) => ({ id: `level-${l}`, label: String(l), kind: 'bid level', key: String(l), disabled: !calls.some((c) => isBid(c) && levelOf(c) === l) }));
      buttons.push({ id: 'P', label: 'Pass', kind: 'pass bid', key: 'p' });
      if (can.has('X')) buttons.push({ id: 'X', label: 'Double', kind: 'bid dbl', key: 'x' });
      if (can.has('XX')) buttons.push({ id: 'XX', label: 'Redouble', kind: 'bid dbl', key: 'r' });
      const id = await this.askHuman(buttons, { info: `Your call · you have ${pts} points` });
      this.check();
      if (id === null) return null;
      if (!id.startsWith('level-')) return { type: 'call', seat: 0, call: id };
      const l = Number(id.slice(6));
      const strains = [0, 1, 2, 3, 4].map((s) => ({
        id: `strain-${STRAINS[s]}`, label: s === NT ? 'NT' : STRAIN_SYMBOLS[s], kind: `suit bid${s === 1 || s === 2 ? ' red' : ''}${s === NT ? ' nt' : ''}`,
        key: STRAINS[s].toLowerCase(), disabled: !can.has(makeBid(l, s))
      }));
      strains.push({ id: 'back', label: 'Back', kind: 'ghost bid', key: 'Backspace' });
      const id2 = await this.askHuman(strains, { info: `Bid ${l} of…` });
      this.check();
      if (id2 === null) return null;
      if (id2 === 'back') continue;
      return { type: 'call', seat: 0, call: `${l}${id2.slice(7)}` };
    }
  }

  async humanAnnounce(state) {
    const pts = hcp(state.hands[0]);
    const id = await this.askHuman([{ id: 'announce', label: `${pts} points`, sub: 'say it', kind: 'primary', key: 'Enter' }], { info: 'Count your points: ace 4, king 3, queen 2, jack 1.' });
    if (id === null) return null;
    return { type: 'announce', seat: 0, points: pts };
  }

  /** MiniBridge: you're declarer. Trumps (or notrumps), then game or a part score. */
  async humanContract(state) {
    const both = [...state.hands[0], ...state.hands[state.dummy]];
    const pts = hcp(both);
    for (;;) {
      const id = await this.askHuman([0, 1, 2, 3, 4].map((s) => ({ id: `trumps-${s}`, label: s === NT ? 'NT' : STRAIN_SYMBOLS[s], sub: s === NT ? 'no trumps' : `${both.filter((c) => suitOf(c) === s).length} cards`, kind: `suit${s === 1 || s === 2 ? ' red' : ''}${s === NT ? ' nt' : ''}`, key: STRAINS[s].toLowerCase() })),
        { info: `You declare: you and dummy have ${pts} points. Choose trumps.` });
      if (id === null) return null;
      const strain = Number(id.slice(7));
      const gl = miniLevel(true, strain);
      const id2 = await this.askHuman([
        { id: 'game', label: `Game: ${gl}${strain === NT ? 'NT' : STRAIN_SYMBOLS[strain]}`, sub: `${gl + 6} tricks, +300`, kind: 'primary', key: 'g' },
        { id: 'part', label: 'Part score', sub: '7 tricks, +50', kind: 'ghost', key: 'p' },
        { id: 'back', label: 'Back', kind: 'ghost', key: 'Backspace' }
      ], { info: `Trumps: ${strain === NT ? 'none' : STRAIN_NAMES[strain]}. Game or a part score?` });
      if (id2 === null) return null;
      if (id2 === 'back') continue;
      return { type: 'contract', seat: 0, game: id2 === 'game', strain };
    }
  }

  /** Your card: tap one in your hand, or in dummy when it's dummy's turn. As declarer you can claim. */
  async humanPlay(state) {
    const t = this.table;
    const hand = t.hand;
    const fromDummy = state.turn !== 0;
    const moves = legal(state, 0);
    const playable = new Set(moves.map((m) => m.cards[0]));
    this.playable = playable;
    if (!fromDummy) {
      hand.setDim(loadSettings().dimUnplayable ? hand.cards.filter((c) => !playable.has(c)) : []);
      hand.tapToPlay = true;
      hand.setEnabled(true);
    } else {
      hand.setDim(hand.cards.slice());
      for (const c of state.hands[state.turn]) t.deck.set(c, { dim: playable.has(c) ? 0 : 0.45 });
      t.glow([...playable], 0.35);
    }
    const left = tricksLeft(state);
    const buttons = state.declarer === 0 && left > 1 && !state.trick.length ? [{ id: 'claim', label: 'Claim', sub: `the last ${left}`, kind: 'ghost', key: 'c' }] : [];
    const led = state.trick.length ? suitOf(state.trick[0].cards[0]) : -1;
    const whose = fromDummy ? 'Dummy’s turn: tap one of dummy’s cards' : 'Your turn';
    const info = led < 0 ? `${whose}: lead any card.` : `${whose}: follow ${SUIT_NAMES[led]} if you can.`;
    this.waiting = true;
    this.app.coach?.showHint(true);
    const move = await new Promise((resolve) => {
      this.resolveHuman = resolve;
      hand.onTap = (card) => {
        if (fromDummy) { this.app.sound.play('pass'); toast('It’s dummy’s turn: tap a card in dummy, on the table.'); return; }
        if (!playable.has(card)) { this.app.sound.play('pass'); toast(`Follow suit: you have ${SUIT_NAMES[led]}.`); return; }
        resolve({ type: 'play', seat: 0, cards: [card] });
      };
      this.app.actions.ask(buttons, { info }).then((id) => {
        if (id === 'claim') resolve({ type: 'claim', seat: 0, tricks: left });
      });
    });
    this.waiting = false;
    this.resolveHuman = null;
    this.playable = null;
    hand.onTap = null;
    hand.setEnabled(false);
    hand.setDim([]);
    if (fromDummy) for (const c of state.hands[state.turn]) t.deck.set(c, { dim: 0 });
    t.glow([]);
    hand.setGlow([]);
    this.app.actions.hide();
    this.app.coach?.showHint(false);
    return move;
  }

  /** A tap on the table: one of dummy's cards, when you're playing them */
  onTableTap(x, y) {
    const s = this.state;
    if (!this.resolveHuman || !s || s.phase !== 'play' || s.dummy < 0 || s.dummy === 0 || controllerOf(s, s.dummy) !== 0) return false;
    const hit = this.table.cardAt(x, y, s.hands[s.dummy]);
    if (hit === null) return false;
    if (s.turn !== s.dummy) { toast('It’s your own hand’s turn: play from the cards at the bottom.'); return true; }
    if (!this.playable?.has(hit)) { this.app.sound.play('pass'); toast(`Follow suit from dummy: it has ${SUIT_NAMES[suitOf(s.trick[0].cards[0])]}.`); return true; }
    this.resolveHuman({ type: 'play', seat: s.dummy, cards: [hit] });
    return true;
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    for (const e of events) {
      this.check();
      if (e.type === 'call') {
        this.plate(e.seat, { note: callText(e.call) });
        this.renderAuction();
        announce(`${this.name(e.seat)} ${e.seat === 0 ? 'call' : 'calls'} ${callText(e.call)}`);
        this.app.sound.play(e.call === 'P' ? 'pass' : 'select');
        await this.wait(0.1);
      } else if (e.type === 'passed-out') {
        toast('Passed out: nobody opened. The cards are dealt again.', 2.4);
        await this.wait(1);
      } else if (e.type === 'announce') {
        this.plate(e.seat, { note: `${e.points} points` });
        announce(`${this.name(e.seat)}: ${e.points} points`);
        this.app.sound.play('select');
        await this.wait(0.25);
      } else if (e.type === 'redeal') {
        toast('20 points each: the cards are dealt again.', 2.4);
        await this.wait(1);
      } else if (e.type === 'declarer') {
        toast(`${e.ns > e.ew ? 'North-South' : 'East-West'} have more points (${Math.max(e.ns, e.ew)} to ${Math.min(e.ns, e.ew)}): ${this.name(e.seat)} ${e.seat === 0 ? 'declare' : 'declares'}.`, 2.6);
        await this.maybeSwap(state);
        this.markRoles(this.state);
      } else if (e.type === 'contract') {
        await this.wait(0.5);
        await this.maybeSwap(state);
        const s = this.state;
        this.markRoles(s);
        for (let seat = 0; seat < 4; seat++) this.plate(seat, { note: '' });
        this.auctionBox.hidden = true;
        announce(`The contract: ${contractText(s.contract)}. ${this.name(s.turn)} ${s.turn === 0 ? 'lead' : 'leads'}.`);
        if (s.turn !== 0) this.plate(s.turn, { note: 'to lead' });
        this.startPar(s);
        // MiniBridge's dummy went down before the choice: now trumps go to the left
        if (s.mode === 'mini') { if (this.hiddenPlates.has(s.dummy)) this.relayDummy(s); else await this.layDummy(s); }
        if (s.dummy === 0 && s.declarer === 2) this.offerHurry();
      } else if (e.type === 'dummy') {
        await this.layDummy(this.state);
      } else if (e.type === 'play') {
        const card = e.cards[0];
        if (e.lead) for (let seat = 0; seat < 4; seat++) this.plate(seat, { note: '' });
        const k = this.state.trick.length ? this.state.trick.findIndex((p) => p.cards[0] === card) : 3;
        await t.play(e.seat, [card], [this.trickPose(e.seat)], { duration: this.fast ? 0.05 : this.hurry ? 0.14 : 0.3 });
        if (e.seat === this.state.dummy && e.seat !== 0) this.relayDummy(this.state);
        announce(`${this.name(e.seat)}${e.seat === this.state.dummy ? ' (dummy)' : ''} ${e.seat === 0 ? 'play' : 'plays'} ${cardText(card)}`);
        if (k >= 0) await this.wait(0.05);
      } else if (e.type === 'trick') {
        const cards = e.plays.map((p) => p.cards[0]);
        const winCard = e.plays.find((p) => p.seat === e.winner).cards[0];
        t.glow([winCard], 0.5);
        await this.wait(0.7);
        t.glow([]);
        const side = sideOf(e.winner);
        const n = this.rowCount(this.state, side, this.state.tricks.length - 1);
        await t.collect(cards, (j) => this.rowPose(side, n, j), { duration: this.fast ? 0.05 : 0.32, flip: 'down' });
        this.updateHud();
      } else if (e.type === 'claim') {
        const by = this.name(e.seat);
        toast(`${by} ${e.seat === 0 ? 'claim' : 'claims'} ${e.tricks === e.left ? `the last ${e.left} tricks` : `${e.tricks} of the last ${e.left}`}.`, 2.6);
        // The cards still out turn face up, so you can see why
        for (let seat = 1; seat < 4; seat++) {
          const cards = this.state.hands[seat];
          if (seat === this.state.dummy) continue;
          await t.move(cards, (k, nn) => ({ ...t.fanPose(seat, k, nn), quat: faceUp(t.seating.spot(seat).facing + Math.PI) }), { duration: 0.25 });
          for (const c of cards) t.setFace(c, c);
        }
        await this.wait(1.2);
      } else if (e.type === 'done') {
        this.app.actions.hide();
      }
    }
  }

  /** "You declare every contract your side wins": when North would declare, you take North's seat (and cards) for the play */
  async maybeSwap(state) {
    if (!this.declareAll || state.declarer !== 2 || this.swapped) return;
    const t = this.table;
    const s = rotate(state, 2);
    this.state = s;
    this.swapped = true;
    const mine = t.hand.cards.slice();
    const north = (t.fans.get(2) ?? []).slice();
    const west = (t.fans.get(1) ?? []).slice(), east = (t.fans.get(3) ?? []).slice();
    t.hand.remove(mine);
    t.fans.set(2, mine);
    t.fans.set(1, east);
    t.fans.set(3, west);
    toast('You declare: you take North’s cards, and North’s seat gets yours as dummy.', 2.6);
    await Promise.all([t.layFan(2), t.layFan(1), t.layFan(3), t.give(0, north, { stagger: 0.01 })]);
    this.renderAuction();
    for (let seat = 0; seat < 4; seat++) {
      const last = s.auction.filter((a) => a.seat === seat).pop();
      this.plate(seat, { note: s.mode === 'mini' ? (s.announced[seat] !== null ? `${s.announced[seat]} points` : '') : last ? callText(last.call) : '' });
    }
  }

  /** A plate's update, unless it has stepped aside for dummy */
  plate(seat, info) {
    if (this.hiddenPlates?.has(seat)) return;
    this.table.plates.set(seat, info);
  }

  markRoles(s) {
    const t = this.table;
    for (let seat = 0; seat < 4; seat++) this.plate(seat, { role: seat === s.declarer ? 'Declarer' : seat === s.dummy ? 'Dummy' : '' });
  }

  /** While your partner declares (and you're dummy): a button to hurry the play along */
  offerHurry() {
    if (this.fast) return;
    this.app.actions.ask([{ id: 'hurry', label: 'Speed up', sub: 'partner’s play', kind: 'ghost', key: 'f' }], { info: 'You’re dummy: your partner plays both hands.' }).then((id) => {
      if (id === 'hurry') this.hurry = true;
    });
  }

  /** Startup when a lesson's deal begins in the play (or MiniBridge's contract choice) */
  async startedPlay(state) {
    this.markRoles(state);
    if (state.dummyShown) await this.layDummy(state);
    if (state.phase === 'play') this.startPar(state);
  }

  // --- dummy ---

  /** Where dummy's cards lie: face up in a column per suit, trumps first, facing you */
  dummyPoses(state) {
    const t = this.table;
    const seat = state.dummy;
    const cards = state.hands[seat];
    const trump = state.contract ? (state.contract.strain === NT ? -1 : state.contract.strain) : -1;
    const cols = suitColumns(trump).filter((s) => cards.some((c) => suitOf(c) === s));
    const place = t.seating.place(seat);
    const tall = portrait(t);
    // Big enough to read and tap from across the table: the far side shrinks in perspective, so North's dummy is the largest. On an
    // upright phone there's no room at the sides: any dummy lies across the top, as wide as the trick, with its name over it.
    const scale = tall ? 1 : place === 2 ? 1.4 : 1.15;
    const gap = CARD_W * scale + (tall ? 0.004 : 0.006);
    const step = tall ? 0.022 : place === 2 ? 0.027 : 0.022;
    let ax, z0;
    if (place === 2 || tall) { ax = 0; z0 = tall ? -0.36 : -0.3; } else { ax = (place === 1 ? -1 : 1) * 0.46; z0 = -0.14; }
    const poses = new Map();
    cols.forEach((s, i) => {
      const col = cards.filter((c) => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
      col.forEach((c, j) => {
        poses.set(c, { pos: new Vector3(ax + (i - (cols.length - 1) / 2) * gap, pileY(j), z0 + j * step), quat: faceUp(0), scale, bend: 0, peel: 0 });
      });
    });
    // The camera keeps dummy in view
    const extra = [];
    for (const p of poses.values()) {
      extra.push(new Vector3(p.pos.x - (CARD_W * scale) / 2, FELT_Y, p.pos.z - (CARD_H * scale) / 2), new Vector3(p.pos.x + (CARD_W * scale) / 2, FELT_Y, p.pos.z + (CARD_H * scale) / 2));
    }
    return { poses, extra };
  }

  async layDummy(state) {
    const t = this.table;
    if (state.dummy < 0 || state.dummy === 0) return;
    const { poses, extra } = this.dummyPoses(state);
    t.fans.set(state.dummy, []);
    // Dummy's cards lie where its name plate would: the plate steps aside for the deal
    t.plates.set(state.dummy, null);
    this.hiddenPlates.add(state.dummy);
    this.dummyTag.textContent = `${this.robots[state.dummy].name} · dummy${portrait(t) && t.seating.place(state.dummy) !== 2 ? ` (${SEAT_NAMES[state.dummy]})` : ''}`;
    this.dummyTag.style.setProperty('--seat', this.robots[state.dummy].look.body);
    this.dummyTag.hidden = false;
    const cards = [...poses.keys()];
    for (const c of cards) t.setFace(c, c);
    this.setExtra(extra);
    this.arrangeNorth(state);
    await t.move(cards, cards.map((c) => poses.get(c)), { duration: this.fast ? 0.05 : 0.4, stagger: this.fast ? 0 : 0.015 });
    this.placeTag();
  }

  /**
   * On an upright phone a side dummy lies across the top, where North's fan is: North's cards then wait in a small pile behind its plate
   * (they fly from there when North plays). Back in landscape they fan out again.
   */
  arrangeNorth(state) {
    const t = this.table;
    const side = state.dummy === 1 || state.dummy === 3;
    const stack = side && portrait(t) && this.hiddenPlates.has(state.dummy);
    const cards = state.hands[2].slice();
    if (stack) {
      const sp = t.seating.spot(2, 0);
      t.fans.set(2, []);
      cards.forEach((c, k) => t.deck.move(c, { pos: new Vector3(sp.x, pileY(k), sp.z - 0.03), quat: faceDown(sp.facing), scale: 0.6, bend: 0, peel: 0 }, { duration: 0.25 }));
      this.northStacked = true;
    } else if (this.northStacked) {
      t.fans.set(2, cards);
      t.layFan(2);
      this.northStacked = false;
    }
  }

  /** When the screen turns mid-deal: the trick, the won tricks, dummy and North's cards move to the new orientation's places */
  relayoutIfTurned() {
    const t = this.table;
    const tall = portrait(t);
    if (tall === this.wasTall) return;
    this.wasTall = tall;
    const s = this.state;
    if (!s || this.phase === 'deal' || this.phase === 'idle' || s.phase === 'auction' || s.phase === 'announce') return;
    for (const p of s.trick) t.deck.set(p.cards[0], this.trickPose(p.seat));
    s.tricks.forEach((tr, k) => {
      const side = sideOf(tr.winner);
      const n = this.rowCount(s, side, k);
      tr.plays.forEach((p, j) => t.deck.set(p.cards[0], this.rowPose(side, n, j)));
    });
    if (s.dummy > 0 && this.hiddenPlates?.has(s.dummy)) {
      const { poses, extra } = this.dummyPoses(s);
      for (const [c, pose] of poses) t.deck.set(c, pose);
      this.arrangeNorth(s);
      this.setExtra(extra);
    } else this.setExtra([]);
  }

  /** Where each of dummy's cards shows on screen: its rectangle, and a point on the strip the next card in its column leaves uncovered */
  dummyTapPoints(state) {
    const t = this.table;
    const cards = state.hands[state.dummy];
    const rects = new Map(cards.map((c) => [c, t.cardRect(c)]));
    return cards.map((c) => {
      const r = rects.get(c);
      const below = cards.filter((d) => suitOf(d) === suitOf(c) && rankOf(d) < rankOf(c)).sort((a, b) => rankOf(b) - rankOf(a))[0];
      const top = r.y - r.h / 2;
      const y = below === undefined ? r.y : (top + (rects.get(below).y - rects.get(below).h / 2)) / 2;
      return { card: c, x: r.x, y, w: r.w, h: r.h };
    });
  }

  relayDummy(state) {
    const t = this.table;
    if (state.dummy < 0 || state.dummy === 0) return;
    const { poses } = this.dummyPoses(state);
    const cards = [...poses.keys()];
    t.move(cards, cards.map((c) => poses.get(c)), { duration: 0.2, stagger: 0 });
    this.placeTag();
  }

  /** Dummy's name, just above its columns */
  placeTag() {
    const s = this.state;
    const el = this.dummyTag;
    if (!s || el.hidden || s.dummy < 0 || !s.hands[s.dummy].length) { el.hidden = true; return; }
    const t = this.table;
    const { poses } = this.dummyPoses(s);
    let minZ = Infinity, cx = 0, n = 0;
    for (const p of poses.values()) { minZ = Math.min(minZ, p.pos.z - (CARD_H * p.scale) / 2); cx += p.pos.x; n++; }
    const p = t.project({ x: cx / n, z: minZ });
    const w = el.offsetWidth || 90;
    el.style.transform = `translate(${Math.round(Math.max(4, Math.min(t.stage.width - w - 4, p.x - w / 2)))}px, ${Math.round(Math.max(2, p.y - 22))}px)`;
  }

  setExtra(extra) {
    const t = this.table;
    const rows = [0, 1].flatMap((side) => [this.rowPose(side, 0, 0).pos, this.rowPose(side, 7, 0).pos]);
    t.bridgeExtra = [...extra, ...rows, ...this.trickExtent()];
    t.stage.setLayout(t.stage.layout, this.fast ? 0 : 0.6);
  }

  // --- the trick and the won tricks ---

  trickPose(seat) {
    const t = this.table;
    const p = t.trickPose(seat);
    // The trick sits a little nearer you, leaving room for North's dummy
    p.pos.z += 0.04;
    if (portrait(t)) {
      // On an upright phone the trick gathers close round the middle, inside the narrow screen
      const place = t.seating.place(seat);
      p.pos.x = place === 1 ? -0.115 : place === 3 ? 0.115 : 0;
      p.pos.z = place === 0 ? 0.105 : place === 2 ? -0.105 : 0;
    }
    // Above dummy's columns, where they come close
    p.pos.y = pileY(16);
    return p;
  }

  /** The trick's corners, for the camera */
  trickExtent() {
    const out = [];
    for (let seat = 0; seat < 4; seat++) {
      const p = this.trickPose(seat).pos;
      out.push(new Vector3(p.x - CARD_W / 2, FELT_Y, p.z - CARD_H / 2), new Vector3(p.x + CARD_W / 2, FELT_Y, p.z + CARD_H / 2));
    }
    return out;
  }

  /** How many tricks `side` had won before trick k */
  rowCount(state, side, k) {
    return state.tricks.slice(0, k).filter((tr) => sideOf(tr.winner) === side).length;
  }

  /** A won trick's card j, face down in the side's row: North-South top right, East-West top left */
  rowPose(side, n, j) {
    const tall = portrait(this.table);
    const dir = side === 0 ? 1 : -1;
    if (tall) {
      // On an upright phone: small piles in the trick's empty corners, North-South bottom right, East-West top left
      return { pos: new Vector3(dir * (0.112 + n * 0.0016), pileY(n * 4 + j), dir * (0.108 - n * 0.0012)), quat: faceDown(Math.PI / 2), scale: 0.55, bend: 0, peel: 0 };
    }
    const x = dir * (0.25 + n * 0.012);
    return { pos: new Vector3(x, pileY(n * 4 + j), -0.31), quat: faceDown(Math.PI / 2), scale: 0.8, bend: 0, peel: 0 };
  }

  // --- the HUD and the auction ---

  name(seat) { return seat === 0 ? 'You' : this.robots[seat].name; }

  dealLabel() {
    const m = this.match;
    if (m.kind === 'chicago') return `Deal ${Math.min(4, m.played + 1)} of 4`;
    if (m.kind === 'mini') return `MiniBridge · deal ${Math.min(m.deals, m.played + 1)} of ${m.deals}`;
    return `Rubber · games ${m.games[0]}-${m.games[1]}`;
  }

  updateHud() {
    const s = this.state;
    const el = this.hud;
    if (!s) { el.hidden = true; return; }
    el.hidden = false;
    const lines = [];
    if (s.contract && (s.phase === 'play' || s.phase === 'done')) {
      const need = s.contract.level + 6;
      const ns = s.won[0] + s.won[2], ew = s.won[1] + s.won[3];
      lines.push(h('b', {}, `${contractText(s.contract)}${s.mode === 'mini' ? (s.contract.game ? ' · game' : ' · part score') : ''}`));
      lines.push(h('span', {}, `Needs ${need} · tricks N-S ${ns}, E-W ${ew}`));
    } else {
      lines.push(h('b', {}, this.dealLabel()));
      lines.push(h('span', {}, `Dealer ${SEAT_NAMES[s.dealer]}${s.mode === 'bridge' ? ` · ${vulText(s.vul).replace('North-South', 'N-S').replace('East-West', 'E-W')}` : ''}`));
    }
    el.replaceChildren(...lines);
    el.classList.toggle('tappable', s.mode === 'bridge' && s.phase === 'play');
    this.placeUi();
  }

  toggleAuction() {
    const s = this.state;
    if (!s || s.mode !== 'bridge' || s.phase !== 'play') return;
    this.renderAuction();
    this.auctionBox.hidden = !this.auctionBox.hidden;
    this.placeUi();
  }

  /** The auction as a grid, West North East South; with hints on, tap a call to see what it meant */
  renderAuction() {
    const s = this.state;
    if (!s || s.mode !== 'bridge') { this.auctionBox.hidden = true; return; }
    const cols = [1, 2, 3, 0];
    const head = h('tr', {}, ...cols.map((seat) => h('th', { class: s.vul[sideOf(seat)] ? 'vul' : '' }, h('b', {}, SEAT_LETTERS[seat]), h('small', {}, seat === 0 ? 'You' : this.robots[seat].name))));
    const cells = [];
    const start = cols.indexOf(s.dealer);
    for (let i = 0; i < start; i++) cells.push(h('td', {}, ''));
    const canExplain = loadSettings().hints || this.mode === 'lesson';
    s.auction.forEach((a, i) => {
      const txt = callText(a.call, { short: true });
      const red = isBid(a.call) && (a.call[1] === 'D' || a.call[1] === 'H');
      cells.push(h('td', {}, h('button', {
        class: `call${red ? ' red' : ''}${a.call === 'P' ? ' pass' : ''}`, 'data-call': String(i), disabled: !canExplain,
        onclick: () => {
          const e = this.bots?.explain(s.auction, i);
          this.explainLine = e ? `${this.name(a.seat)}, ${callText(a.call)}: ${e.text}` : '';
          this.renderAuction();
        }
      }, txt)));
    });
    if (s.phase === 'auction') cells.push(h('td', {}, h('span', { class: 'next' }, '?')));
    const rows = [];
    for (let i = 0; i < cells.length; i += 4) rows.push(h('tr', {}, ...cells.slice(i, i + 4)));
    const note = this.explainLine ? h('p', { class: 'explain' }, this.explainLine)
      : canExplain && s.auction.some((a) => a.seat !== 0) ? h('p', { class: 'explain dim' }, 'Tap a call to see what it means.') : null;
    // (replaceChildren would write a null as the text "null")
    this.auctionBox.replaceChildren(...[h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows)), note].filter(Boolean));
    this.placeUi();
  }

  placeUi() {
    const t = this.table;
    const tall = portrait(t);
    let top = 30;
    if (tall) {
      // On an upright phone: beside your own plate, above your hand
      const mine = t.plates.els[0];
      const r = mine && !mine.hidden ? mine.getBoundingClientRect() : { right: 10, top: t.hand.bandTop() - 60 };
      top = r.top;
      this.hud.style.left = `${Math.round(r.right + 8)}px`;
      this.hud.style.maxWidth = `${Math.round(t.stage.width - r.right - 18)}px`;
    } else {
      this.hud.style.left = '';
      this.hud.style.maxWidth = '';
    }
    this.hud.style.top = `${Math.round(top)}px`;
    this.placeTag();
    if (!this.auctionBox.hidden) {
      const p = t.project({ x: 0, z: tall ? -0.02 : -0.04 });
      const r = this.auctionBox.getBoundingClientRect();
      const w = r.width || 220, hh = r.height || 140;
      let minTop = tall ? t.plates.band.bottom + 6 : top + (this.hud.offsetHeight || 40) + 6;
      const x = Math.max(8, Math.min(t.stage.width - w - 8, p.x - w / 2));
      // Below any plate above it (North's, on a short landscape screen)
      for (const el of t.plates.els ?? []) {
        if (!el || el.hidden) continue;
        const pr = el.getBoundingClientRect();
        if (pr.width && pr.right > x && pr.left < x + w && pr.top < t.stage.height / 2) minTop = Math.max(minTop, pr.bottom + 6);
      }
      const y = Math.max(minTop, Math.min(t.hand.bandTop() - hh - 70, p.y - hh / 2));
      this.auctionBox.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  // --- the double-dummy line ---

  /** Starts working out the double-dummy result in the analysis worker (the play takes minutes; this takes seconds) */
  startPar(state) {
    if (this.parPromise || !state.contract || !this.analysis) return;
    const start = this.positionAt(state, 0);
    if (!this.analysis.inWorker) return;
    this.parPromise = this.analysis.decide({ kind: 'par', position: start, side: sideOf(state.declarer), budget: 120000000 }, {})
      .then((r) => (r && typeof r.tricks === 'number' ? { tricks: r.tricks, from: 1 } : null)).catch(() => null);
  }

  /** The position at the start of trick k (0-12): the cards each held then, who led */
  positionAt(state, k) {
    const hands = state.deal.map((x) => x.slice());
    for (const tr of state.tricks.slice(0, k)) for (const p of tr.plays) hands[p.seat] = hands[p.seat].filter((c) => c !== p.cards[0]);
    const leader = k === 0 ? (state.declarer + 1) % 4 : state.tricks[k - 1].winner;
    return { hands, trump: state.contract.strain, leader, trick: [] };
  }

  /** The double-dummy tricks for the declaring side: from the worker, or here from as early a trick as a small budget allows */
  async parResult(state) {
    if (!state.contract || state.passedOut) return null;
    if (this.parPromise) {
      const r = await Promise.race([this.parPromise, wait(this.fast ? 20 : 4)]);
      if (r) return r;
    }
    const side = sideOf(state.declarer);
    for (let k = 1; k < Math.min(12, state.tricks.length); k++) {
      try {
        const before = state.tricks.slice(0, k).filter((tr) => sideOf(tr.winner) === side).length;
        const t = this.bots.solve(this.positionAt(state, k), { side, budget: 1500000 });
        return { tricks: before + t, from: k + 1 };
      } catch (e) {
        if (e !== this.bots.BUDGET) throw e;
      }
    }
    return null;
  }

  // --- results ---

  scoreDeal(s) {
    const m = this.match;
    m.dealt++;
    if (s.passedOut || s.redeal || !s.contract) return null;
    const tricks = declarerTricks(s);
    let row;
    if (m.kind === 'chicago') row = scoreChicago(m, s.contract, tricks, { deal: s.deal, useHonours: this.options.honours });
    else if (m.kind === 'rubber') row = scoreRubber(m, s.contract, tricks, { deal: s.deal, useHonours: this.options.honours });
    else {
      row = scoreMini(m, s.contract, tricks);
      if (m.played >= m.deals) m.over = true;
    }
    if (this.mode === 'play') {
      const mine = sideOf(s.declarer) === 0;
      const made = row.made;
      bumpStats({
        deals: 1, mini: s.mode === 'mini' ? 1 : 0, points: row.scores[0] - row.scores[1],
        declared: s.declarer === 0 ? 1 : 0, made: s.declarer === 0 && made ? 1 : 0,
        defended: !mine ? 1 : 0, defeated: !mine && !made ? 1 : 0
      });
    }
    return row;
  }

  async showDealResult(s, row) {
    const names = this.robots.map((r, i) => (i === 0 ? 'You' : r.name));
    const hints = loadSettings().hints || this.mode === 'lesson';
    if (!row) {
      const what = await showResult(this.app, {
        title: s.redeal ? 'Dealt again' : 'Passed out', sub: s.redeal ? 'Both sides had 20 points.' : 'Nobody opened the bidding.',
        rows: [], why: null, next: 'Deal again'
      });
      if (what === 'hidden') throw new Stopped();
      return;
    }
    const par = await this.parResult(s);
    this.check();
    this.par = par;
    const c = s.contract;
    const tricks = declarerTricks(s);
    const need = c.level + 6;
    const made = tricks >= need;
    const ours = sideOf(c.declarer) === 0;
    const we = ours ? (made ? 'win' : 'lose') : made ? 'lose' : 'win';
    this.app.sound.play(we === 'win' ? 'win' : 'lose');
    const title = `${contractText(c)}: ${made ? (tricks > need ? `made, ${tricks - need} over` : 'made') : `${need - tricks} down`}`;
    const who = c.declarer === 0 ? 'You' : this.robots[c.declarer].name;
    const sub = `${who} took ${tricks} trick${tricks === 1 ? '' : 's'} with dummy (needed ${need}). ${ours ? (made ? 'Your side scores.' : 'The defenders score.') : made ? 'They score.' : 'You beat it!'}`;
    const rows = row.lines.filter(([, pts]) => pts > 0).map(([label, pts, side]) => [label, `${side === 0 ? '+' : '−'}${pts}`, side === 0 ? 'plus' : 'minus']);
    const deal = row.scores[0] - row.scores[1];
    rows.push(['This deal', deal >= 0 ? `N-S +${deal}` : `E-W +${-deal}`, deal >= 0 ? 'plus' : 'minus']);
    rows.push(['Match', `N-S ${this.match.totals[0]} · E-W ${this.match.totals[1]}`]);
    if (par) rows.push([`Double dummy${par.from > 1 ? ` (from trick ${par.from})` : ''}`, `${par.tricks} tricks${tricks === par.tricks ? ' (matched)' : tricks > par.tricks ? ` (+${tricks - par.tricks})` : ` (${tricks - par.tricks})`}`]);
    const over = this.match.over;
    const what = await showResult(this.app, {
      title, sub, rows,
      why: hints ? this.bots.explainDeal(s, { names, row, par }) : null,
      next: over ? 'See the result' : 'Next deal',
      sheet: () => this.app.openSheet(() => { this.app.hidePanel('playing'); })
    });
    if (what === 'hidden') throw new Stopped();
  }

  async showMatchResult() {
    const m = this.match;
    const diff = m.totals[0] - m.totals[1];
    const won = diff > 0;
    if (this.mode === 'play') bumpStats({ played: 1, won: won ? 1 : 0 });
    this.app.sound.play(won ? 'win' : 'lose');
    const what = m.kind === 'chicago' ? 'the Chicago' : m.kind === 'rubber' ? 'the rubber' : 'the MiniBridge match';
    await showResult(this.app, {
      title: diff === 0 ? `${what[0].toUpperCase()}${what.slice(1)} is a tie` : won ? `You and ${this.robots[2].name} won ${what}!` : `${this.robots[1].name} and ${this.robots[3].name} won ${what}`,
      sub: `After ${m.rows.length} deal${m.rows.length === 1 ? '' : 's'}: North-South ${m.totals[0]}, East-West ${m.totals[1]}.`,
      rows: [['North-South (you)', String(m.totals[0]), won ? 'plus' : ''], ['East-West', String(m.totals[1]), !won && diff ? 'plus' : '']],
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    const vulShort = (v) => (v ? (v[0] && v[1] ? 'Both' : v[0] ? 'N-S' : v[1] ? 'E-W' : 'None') : '');
    const rows = m.rows.map((r) => [`Deal ${r.deal}`, ...(m.kind === 'mini' ? [] : [vulShort(r.vul)]), contractText(r.contract), String(r.tricks), r.scores[0] ? String(r.scores[0]) : '·', r.scores[1] ? String(r.scores[1]) : '·']);
    const columns = [...(m.kind === 'mini' ? [] : ['Vul']), 'Contract', 'Tricks', 'N-S', 'E-W'];
    const pad = columns.length - 2;
    const sub = m.kind === 'chicago' ? 'Chicago: four deals, vulnerability set for each' : m.kind === 'rubber' ? `Rubber bridge: games ${m.games[0]}-${m.games[1]}` : `MiniBridge: ${m.deals} deals`;
    return { title: 'Score sheet', sub, body: sheetBox({ columns, rows, totals: [...Array(pad).fill(''), String(m.totals[0]), String(m.totals[1])] }) };
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.over || !this.waiting || !this.bots) return null;
    const t = this.table;
    if (s.phase === 'auction') {
      const r = this.bots.choose(s.hands[0], s.auction, 0);
      return { text: r.reason, move: { type: 'call', seat: 0, call: r.call }, show: () => {}, hide: () => {} };
    }
    if (s.phase === 'announce') {
      const honours = s.hands[0].filter((c) => rankOf(c) >= 9).sort((a, b) => rankOf(b) - rankOf(a));
      return { text: `Your high cards: ${honours.map(cardText).join(' ') || 'none'}. That’s ${hcp(s.hands[0])} points.`, move: legal(s, 0)[0], show: () => t.hand.setGlow(honours), hide: () => t.hand.setGlow([]) };
    }
    if (s.phase === 'choose') {
      const r = this.bots.miniContract(s.hands[0], s.hands[s.dummy]);
      return { text: r.reason, move: { type: 'contract', seat: 0, game: r.game, strain: r.strain }, show: () => {}, hide: () => {} };
    }
    const move = this.bots.decide(view(s, 0), { level: { ...DIFFICULTIES.hard, search: 150 }, persona: COACH, seed: `hint-${this.moves}` });
    if (!move) return null;
    const card = move.type === 'play' ? move.cards[0] : move.fallback?.cards?.[0];
    if (move.type === 'claim') return { text: 'Every card you have left is a winner: press Claim.', move, show: () => {}, hide: () => {} };
    return {
      text: move.reason, move,
      show: () => { if (t.hand.cards.includes(card)) t.hand.setGlow([card]); else t.glow([card], 0.7); },
      hide: () => { t.hand.setGlow([]); t.glow([]); }
    };
  }

  refreshDim() {
    const s = this.state;
    if (!s || !this.playable || s.turn !== 0) return;
    const hand = this.table.hand;
    hand.setDim(loadSettings().dimUnplayable ? hand.cards.filter((c) => !this.playable.has(c)) : []);
  }

  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const cards = [...s.trick.map((p) => p.cards[0]), ...(s.dummyShown && s.dummy > 0 ? s.hands[s.dummy] : [])];
    const rects = cards.map((c) => {
      const r = t.cardRect(c);
      return { left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6 };
    });
    if (!this.auctionBox.hidden) {
      const r = this.auctionBox.getBoundingClientRect();
      rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase, mode: this.kind };
    const t = this.table;
    const mine = this.waiting && !s.over;
    const dummyUp = s.dummyShown && s.dummy >= 0 && s.dummy !== 0;
    const myDummy = s.phase === 'play' && dummyUp && controllerOf(s, s.dummy) === 0;
    return {
      phase: s.phase, mode: s.mode, dealer: s.dealer, vul: s.vul.slice(), turn: s.turn, myTurn: mine,
      hand: s.hands[0].slice(), points: hcp(s.hands[0]),
      dummySeat: s.dummy, dummy: dummyUp ? s.hands[s.dummy].slice() : null,
      dummyRects: myDummy && s.turn === s.dummy ? this.dummyTapPoints(s) : null,
      declarer: s.declarer, contract: s.contract ? { ...s.contract } : null,
      auction: s.auction.map((a) => ({ ...a })), announced: s.announced.slice(),
      legal: mine ? legal(s, 0) : [],
      trick: s.trick.map((p) => ({ seat: p.seat, card: p.cards[0] })), won: s.won.slice(), tricks: s.tricks.length, counts: s.hands.map((x) => x.length),
      played: s.tricks.map((tr) => ({ winner: tr.winner, plays: tr.plays.map((p) => ({ seat: p.seat, card: p.cards[0] })) })),
      declarerTricks: declarerTricks(s), totals: this.match.totals.slice(), dealsPlayed: this.match.rows.length,
      matchOver: this.match.over, kind: this.match.kind, swapped: !!this.swapped,
      // In a lesson: the move Pip is asking for (the lesson walker tries it first)
      want: mine && this.want ? this.want(s) : null
    };
  }
}

const sameMove = (a, b) => a.type === b.type && (a.call ?? null) === (b.call ?? null) && (a.cards?.[0] ?? null) === (b.cards?.[0] ?? null)
  && (a.points ?? null) === (b.points ?? null) && (a.strain ?? null) === (b.strain ?? null) && (a.game ?? null) === (b.game ?? null) && (a.seat ?? null) === (b.seat ?? null);
