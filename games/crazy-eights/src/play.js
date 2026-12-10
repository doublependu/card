// Crazy Eights at the table: the match, each hand's deal, the turns (robots in their worker, you through your hand, the stock and the
// action bar), and what the table shows. Lessons run the same controller with a stacked deck and scripted robots. In a room
// (shared/src/net/room-page.js) the same drawing runs from this page's masked state, and `me` is your seat there (0 offline).

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng, shuffle } from '@card/shared/rules/deck.js';
import { newMatch, addHand } from '@card/shared/rules/match.js';
import { rankOf, suitOf, cardText, SUITS, SUIT_NAMES, packs } from '@card/shared/cards/ids.js';
import { loadSettings, ruleSettings, bumpStats, saveMatch, loadSave } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { pileY, FELT_Y } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, handPoints, EIGHT, handSize } from './rules/eights.js';
import { decide } from './bots/decide.js';
import { explainHand } from './explain.js';

export const STOCK = { x: -0.048, z: -0.02 };
export const DISCARD = { x: 0.048, z: -0.02 };

/** What the camera frames: the seats' fans and the piles; on an upright phone (the seats are in the band at the top) the piles alone */
export function eightsFit(table) {
  if (table.stage.height > table.stage.width * 1.05) {
    return [[-0.17, -0.11], [0.17, -0.11], [-0.17, 0.07], [0.17, 0.07]].map(([x, z]) => new Vector3(x, FELT_Y, z));
  }
  return table.defaultFitPoints();
}

const ALL = packs(1);

export class EightsGame extends Controller {
  /** options: { mode, seed, players, rules (overrides), match (a saved match to resume), robots (ids, for lessons) } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.players = options.players ?? Number(rules.players ?? 4);
    this.options = { players: this.players, draw: rules.draw ?? 'one', party: !!rules.party, target: Number(rules.target ?? 100) };
    this.rng = this.seed ? seededRng(`eights-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(this.players, this.seed ? seededRng(`seats-${this.seed}`) : null);
    // Your seat, and each seat's name and colour (offline: you at 0, the robots round the table)
    this.me = 0;
    this.names = this.robots.map((r) => r.name);
    this.colors = this.robots.map((r) => r.look.body);
    this.cancelled = false;
    this.match = options.match ?? newMatch({ players: this.players, target: this.options.target, dealer: this.players - 1 });
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.suitSign = h('div', { class: 'suit-sign', hidden: true, 'aria-hidden': 'true' });
    app.ui.append(this.suitSign);
    this.placeSign = () => this.updateSign();
    app.stage.onCamera.add(this.placeSign);
    app.stage.onResize.add(this.placeSign);
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
  }

  onLeave() {
    this.resolveHuman?.(null);
    this.host.dispose();
    this.suitSign.remove();
    this.app.stage.onCamera.delete(this.placeSign);
    this.app.stage.onResize.delete(this.placeSign);
    const t = this.table;
    t.hand.tapToPlay = false;
    t.hand.onTap = null;
    t.hand.setEnabled(false);
  }

  // --- the match ---

  async run() {
    this.setupSeats();
    while (!this.match.over) {
      await this.playHand();
      this.check();
      const over = this.match.over;
      if (this.mode === 'play') saveMatch(over ? null : { players: this.players, options: this.options, match: this.match });
      await this.showHandResult();
      this.check();
    }
    await this.showMatchResult();
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== this.players) t.setSeats(this.players);
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, note: '', warnAt: 1, out: false, winner: false }));
  }

  /** One hand, from the shuffle to the last card. `deck` stacks it (lessons, tests). Resolves with the final state. */
  async playHand({ deck = null, prepare = null } = {}) {
    const t = this.table;
    this.phase = 'deal';
    const state = create(this.options, this.rng, { deck, dealer: this.match.dealer });
    // Lessons may start mid-hand: shorter hands, a log of what went before
    prepare?.(state);
    this.state = state;
    t.hand.reserve(handSize(state.n));
    t.plates.clearNotes();
    this.updateSign(true);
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
      const res = apply(s, move, this.rng);
      if (res.error) {
        // A robot's move the rules refused (shouldn't happen): play the first legal move instead
        console.warn('refused', move, res.error);
        const fallback = legal(s, seat)[0];
        const again = apply(s, fallback, this.rng);
        s = again.state;
        this.state = s;
        await this.present(again.events, s);
        continue;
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

  /** Cards fly from the stock round the table, then the first discard turns up */
  async dealAnimation(state) {
    const t = this.table;
    // The stock squares up at its spot in its real order (top first), then the hands are dealt off its top
    const order = [];
    const n = state.n, each = Math.max(...state.hands.map((x) => x.length));
    const first = (state.dealer + 1) % n;
    for (let r = 0; r < each; r++) for (let p = 0; p < n; p++) { const seat = (first + p) % n; if (r < state.hands[seat].length) order.push([seat, state.hands[seat][r]]); }
    const dealt = order.map(([, c]) => c);
    const pile = [...dealt, ...state.discard.slice().reverse(), ...state.stock];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k, { spot: STOCK }), visible: true, layer: 54 }));
    await t.deal(order, { gap: this.fast ? 0.005 : 0.07 });
    this.check();
    this.layStock(state);
    await this.wait(0.15);
    for (const [k, c] of state.discard.entries()) {
      t.setFace(c, c);
      await t.move([c], [this.discardPose(k)], { duration: k === state.discard.length - 1 ? 0.35 : 0.12, lift: 0.04 });
    }
    this.app.sound.play('play');
    this.updateSign();
  }

  layStock(state) {
    const t = this.table;
    const n = state.stock.length;
    state.stock.forEach((c, k) => t.deck.set(c, { ...t.stackPose(n - 1 - k, { spot: STOCK }), layer: 54, visible: true, glow: 0 }));
  }

  discardPose(k) {
    const r = Math.sin(k * 12.9898) * 43758.5453;
    const jitter = (r - Math.floor(r) - 0.5) * 0.5;
    return { pos: new Vector3(DISCARD.x + jitter * 0.01, pileY(k), DISCARD.z + jitter * 0.006), quat: faceUp(jitter * 0.35), scale: 1, bend: 0, peel: 0 };
  }

  // --- turns ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) { await this.think(seat, 0.3); return { ...scripted, seat }; }
    const v = view(state, seat);
    const level = this.levelFor(seat);
    const persona = this.robots[seat];
    const moves = legal(state, seat);
    const [move] = await Promise.all([
      this.host.decide(v, { level, persona, seed: this.seed ? `${this.seed}-${this.match.hands.length}-${state.log.length}-${seat}` : null }),
      this.think(seat, moves.length > 3 ? 0.6 : 0.25)
    ]);
    this.check();
    return move && legal(state, seat).some((m) => sameMove(m, move)) ? move : moves[0];
  }

  /** Your turn: tap a playable card, tap the stock (or Draw), and after a draw play it or keep it */
  async humanMove(state) {
    const t = this.table;
    const hand = t.hand;
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    const me = this.me;
    for (;;) {
      if (this.cancelled) throw new Stopped();
      const moves = legal(state, me);
      const playableCards = new Set(moves.filter((m) => m.type === 'play').map((m) => m.card));
      const dim = loadSettings().dimUnplayable ? hand.cards.filter((c) => !playableCards.has(c)) : [];
      hand.setDim(dim);
      hand.tapToPlay = true;
      hand.setEnabled(true);
      if (this.hints !== false) this.app.coach?.showHint(true);
      const canDraw = moves.some((m) => m.type === 'draw');
      const drawn = state.drawn;
      const buttons = drawn !== null
        ? [{ id: 'play-drawn', label: `Play ${cardText(drawn)}`, kind: 'primary', key: 'Enter', disabled: !playableCards.has(drawn) }, { id: 'pass', label: 'Keep it', kind: 'pass', key: 'k' }]
        : canDraw ? [{ id: 'draw', label: state.pending ? `Draw ${state.pending}` : 'Draw', sub: state.pending ? 'or play a 2' : 'from the stock', kind: playableCards.size ? 'ghost' : 'primary', key: 'd' }]
          : [{ id: 'pass', label: 'Pass', kind: 'pass', key: 'p' }];
      const info = state.pending ? `Play a 2 or draw ${state.pending}.` : drawn !== null ? `You drew ${cardText(drawn)}.` : playableCards.size ? 'Your turn: play a card that matches.' : 'Nothing matches: draw a card.';
      this.glowStock(canDraw && !playableCards.size);
      const move = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        hand.onTap = (card) => {
          if (!playableCards.has(card)) {
            this.app.sound.play('pass');
            toast(state.drawn !== null && card !== state.drawn ? 'After drawing, only the card you drew can be played.' : state.pending ? `Play a 2, or draw ${state.pending}.` : `Match the ${SUIT_NAMES[state.suit]} or the ${cardText(state.discard[state.discard.length - 1]).slice(0, -1)}, or play an 8.`);
            return;
          }
          resolve({ type: 'play', seat: me, card });
        };
        this.app.actions.ask(buttons, { info }).then((id) => {
          if (id === 'draw') resolve({ type: 'draw', seat: me });
          else if (id === 'pass') resolve({ type: 'pass', seat: me });
          else if (id === 'play-drawn') resolve({ type: 'play', seat: me, card: drawn });
        });
      });
      this.resolveHuman = null;
      hand.onTap = null;
      hand.setEnabled(false);
      this.glowStock(false);
      this.app.actions.hide();
      this.app.coach?.showHint(false);
      this.check();
      if (!move) throw new Stopped();
      if (move.type === 'play' && rankOf(move.card) === EIGHT && state.pending === 0) {
        const suit = await this.askSuit(move.card);
        this.check();
        if (this.cancelled) throw new Stopped();
        if (suit === null) continue;
        move.suit = suit;
      }
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      hand.setDim([]);
      return move;
    }
  }

  /** The four-suit picker for an 8 */
  async askSuit(card) {
    const id = await this.app.actions.ask([
      ...[3, 2, 0, 1].map((s) => ({ id: `suit-${s}`, label: SUITS[s], kind: `suit${s === 1 || s === 2 ? ' red' : ''}`, key: ['c', 'd', 'h', 's'][s] })),
      { id: 'back', label: 'Back', kind: 'ghost', key: 'Escape' }
    ], { info: `Name a suit for your ${cardText(card)}` });
    if (!id || id === 'back') return null;
    return Number(id.slice(5));
  }

  glowStock(on) {
    const s = this.state;
    if (!s) return;
    const top = s.stock[0];
    if (top !== undefined) this.table.deck.set(top, { glow: on ? 0.5 : 0 });
  }

  /** A tap on the table: the stock draws, on your turn */
  onTableTap(x, y) {
    const s = this.state;
    if (!this.resolveHuman || !s || s.turn !== this.me || s.drawn !== null) return false;
    const hit = this.table.cardAt(x, y, s.stock.slice(0, 3));
    if (hit === null) return false;
    if (legal(s, this.me).some((m) => m.type === 'draw')) this.resolveHuman({ type: 'draw', seat: this.me });
    return true;
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    this.state = state;
    const me = t.handSeat;
    const name = (seat) => (seat === me ? 'You' : this.names[seat]);
    const count = (seat) => (seat === me ? null : state.hands[seat].length);
    for (const e of events) {
      this.check();
      if (e.type === 'play') {
        const k = state.discard.indexOf(e.card);
        await t.play(e.seat, [e.card], [this.discardPose(k)], { duration: this.fast ? 0.05 : 0.32 });
        t.plates.set(e.seat, { note: e.eight ? `${cardText(e.card)} → ${SUITS[e.suit]}` : cardText(e.card), count: count(e.seat) });
        announce(`${name(e.seat)} ${e.seat === me ? 'play' : 'plays'} ${cardText(e.card)}${e.eight ? `, naming ${SUIT_NAMES[e.suit]}` : ''}`);
        this.updateSign();
        if (e.eight) this.app.sound.play('select');
      } else if (e.type === 'draw') {
        await t.give(e.seat, [e.card], { stagger: 0 });
        t.plates.set(e.seat, { note: 'Draws', count: count(e.seat) });
        this.layStock(state);
      } else if (e.type === 'refill') {
        // The discards but the top go back under, face down, and become the stock
        toast('The stock is empty: the discards are shuffled into a new one.');
        await t.collect(state.stock, (k, n) => t.stackPose(n - 1 - k, { spot: STOCK }), { duration: 0.45, flip: 'down' });
        this.layStock(state);
        const top = state.discard[state.discard.length - 1];
        t.deck.set(top, this.discardPose(0));
      } else if (e.type === 'pass') {
        t.plates.set(e.seat, { note: 'Keeps it' });
      } else if (e.type === 'skip') {
        t.plates.set(e.seat, { note: 'Skipped!' });
        toast(`${name(e.seat)} ${e.seat === me ? 'are' : 'is'} skipped.`, 1.6);
      } else if (e.type === 'reverse') {
        toast(e.dir === 1 ? 'Play goes left again.' : 'Reversed: play goes right.', 1.8);
      } else if (e.type === 'pending') {
        t.plates.set(e.seat, { note: `Draw ${e.count}?` });
      } else if (e.type === 'over') {
        this.app.sound.play(e.winner === me ? 'win' : me < 0 ? 'play' : 'lose');
        t.plates.set(e.winner, { winner: true, note: 'Out!' });
        // Everyone's cards turn up
        for (let s = 0; s < state.n; s++) {
          if (s === me) continue;
          const cards = state.hands[s];
          await t.move(cards, (k, n) => ({ ...t.fanPose(s, k, n), quat: faceUp(0) }), { duration: 0.3 });
          for (const c of cards) t.setFace(c, c);
        }
      }
      if (e.type !== 'over') await this.wait(e.type === 'play' ? 0.12 : 0.05);
    }
    this.updatePlates();
  }

  updatePlates() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < s.n; seat++) this.table.plates.set(seat, { count: seat === this.table.handSeat ? null : s.hands[seat].length });
  }

  /** The suit an 8 named, as a large sign by the pile */
  updateSign(hide = false) {
    const s = this.state;
    const el = this.suitSign;
    if (hide || !s || this.phase === 'deal') { el.hidden = true; return; }
    const top = s.discard[s.discard.length - 1];
    if (rankOf(top) !== EIGHT) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = SUITS[s.suit];
    el.className = `suit-sign s${s.suit}`;
    const p = this.table.project({ x: DISCARD.x + 0.06, z: DISCARD.z - 0.02 });
    el.style.transform = `translate(${Math.round(p.x - 24)}px, ${Math.round(p.y - 30)}px)`;
  }

  // --- results ---

  async showHandResult() {
    const s = this.state;
    const scores = s.hands.map((hh, seat) => (seat === s.winner ? s.hands.reduce((a, x, i) => a + (i === seat ? 0 : handPoints(x)), 0) : 0));
    addHand(this.match, { scores, note: `${this.robots[s.winner].name} went out` });
    if (this.mode === 'play') bumpStats({ hands: 1, handsWon: s.winner === 0 ? 1 : 0, points: scores[0] });
    const name = (seat) => this.robots[seat].name;
    const rows = s.hands.map((hh, seat) => [`${name(seat)}${seat === s.winner ? ' (out)' : ''}`, seat === s.winner ? `+${scores[seat]}` : `${handPoints(hh)} left`, seat === s.winner ? 'plus' : '']);
    rows.push(['Match', this.match.totals.map((x, i) => `${name(i)} ${x}`).join(' · ')]);
    const over = this.match.over;
    const what = await showResult(this.app, {
      title: s.winner === 0 ? 'You went out!' : `${name(s.winner)} went out`,
      sub: s.winner === 0 ? `You score ${scores[0]} from the cards left in the others’ hands.` : `${name(s.winner)} scores ${scores[s.winner]}.`,
      rows, why: loadSettings().hints || this.mode === 'lesson' ? explainHand(s, this.robots.map((r) => r.name)) : null,
      next: over ? 'See the result' : 'Next hand', sheet: () => this.app.openSheet(() => { this.app.hidePanel('playing'); })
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
      sub: `First to ${m.target}, after ${m.hands.length} hands.`,
      rows: m.totals.map((x, i) => [this.robots[i].name, String(x), i === m.winner ? 'plus' : '']),
      next: 'Menu'
    });
  }

  sheet() {
    const m = this.match;
    const names = this.robots.map((r) => r.name);
    return {
      title: 'Score sheet', sub: `First to ${m.target} wins`,
      body: sheetBox({ columns: names, rows: m.hands.map((hh, i) => [`Hand ${i + 1}`, ...hh.scores.map((x) => (x ? `+${x}` : '·'))]), totals: m.totals })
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
    t.setSeats(n, { me, hand });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', warnAt: 1, out: false, winner: false }));
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up */
  lay(state) {
    const t = this.table;
    this.state = state;
    this.phase = state.over ? 'result' : 'play';
    const me = t.handSeat;
    t.hand.reserve(handSize(state.n));
    t.fans.clear();
    for (let s = 0; s < state.n; s++) {
      if (s === me) continue;
      const cards = state.hands[s];
      t.fans.set(s, cards.slice());
      cards.forEach((c, k) => {
        t.deck.set(c, { ...t.fanPose(s, k, cards.length), ...(state.over ? { quat: faceUp(0) } : {}), visible: true, glow: 0, dim: 0 });
        t.setFace(c, state.over ? c % 54 : null);
      });
    }
    this.layStock(state);
    state.discard.forEach((c, k) => { t.deck.set(c, { ...this.discardPose(k), visible: true, glow: 0, dim: 0 }); t.setFace(c, c % 54); });
    if (me >= 0) {
      for (const c of state.hands[me]) t.setFace(c, c % 54);
      t.hand.set(state.hands[me]);
    } else t.hand.set([]);
    this.updatePlates();
    t.plates.setActing(state.over ? -1 : state.turn);
    if (state.over) t.plates.set(state.winner, { winner: true, note: 'Out!' });
    this.updateSign();
    t.changed();
  }

  /** The shuffle and the deal, drawn from the masked state after the deal */
  async dealShow(state) {
    const t = this.table;
    this.state = state;
    this.phase = 'deal';
    t.hand.reserve(handSize(state.n));
    t.plates.clearNotes();
    for (let s = 0; s < state.n; s++) t.plates.set(s, { winner: false, out: false });
    this.updateSign(true);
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
    const [move] = await Promise.all([
      this.host.decide(v, { level: DIFFICULTIES.normal, persona, seed: null }),
      this.think(seat, 0.4)
    ]);
    return move;
  }

  /** Each seat's tag (deals, away, robot playing) and who is to play */
  plates({ tags, acting }) {
    tags.forEach((tag, s) => this.table.plates.set(s, { tag }));
    this.table.plates.setActing(acting);
  }

  /** The hand's result card in a room */
  resultCard({ state: s, scores, totals, names, me, next }) {
    const w = s.winner;
    const who = (seat) => (seat === me ? 'You' : names[seat]);
    const rows = s.hands.map((hh, seat) => [`${who(seat)}${seat === w ? ' (out)' : ''}`, seat === w ? `+${scores[seat] ?? 0}` : `${handPoints(hh)} left`, seat === w ? 'plus' : '']);
    rows.push(['Match', totals.map((x, i) => `${who(i)} ${x}`).join(' · ')]);
    return showResult(this.app, {
      title: w === me ? 'You went out!' : `${names[w]} went out`,
      sub: w === me ? `You score ${scores[w] ?? 0} from the cards left in the others’ hands.` : `${names[w]} scores ${scores[w] ?? 0}.`,
      rows, why: loadSettings().hints && this.hints !== false ? explainHand(s, names.map((n, i) => who(i))) : null, next
    });
  }

  /** For the room checks: what the table draws against the state, as a list of differences */
  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s) return out;
    const me = t.handSeat;
    const list = (a) => a.slice().sort((x, y) => x - y).join(',');
    if (me >= 0 && list(t.hand.cards) !== list(s.hands[me])) out.push(`your hand ${list(t.hand.cards)}, not ${list(s.hands[me])}`);
    for (let seat = 0; seat < s.n; seat++) if (seat !== me && list(t.fans.get(seat) ?? []) !== list(s.hands[seat])) out.push(`seat ${seat + 1} holds ${(t.fans.get(seat) ?? []).length}, not ${s.hands[seat].length}`);
    const up = new Set([...s.discard, ...(me >= 0 ? s.hands[me] : []), ...(s.over ? s.hands.flat() : [])]);
    for (const c of ALL) {
      const p = t.deck.pose(c);
      if (!p.visible || p.layer >= 54) continue;
      if (p.layer !== c % 54) out.push(`card ${c} shows face ${p.layer}`);
      else if (!up.has(c)) out.push(`card ${c} lies face up`);
    }
    const top = s.discard[s.discard.length - 1];
    if (t.deck.pose(top).layer !== top % 54) out.push(`the pile's top ${top} is face down`);
    return out;
  }

  // --- for Pip and the play scripts ---

  advice() {
    const s = this.state;
    if (!s || s.turn !== this.me || s.over || !this.resolveHuman) return null;
    const move = decide(view(s, this.me), { level: { ...DIFFICULTIES.hard, search: 120 }, persona: COACH, seed: `hint-${s.log.length}` });
    if (!move) return null;
    const t = this.table;
    return {
      text: move.reason,
      move,
      show: () => { if (move.type === 'play') t.hand.setGlow([move.card]); else this.glowStock(true); },
      hide: () => { t.hand.setGlow([]); }
    };
  }

  avoidRects() {
    const t = this.table;
    const s = this.state;
    if (!s) return [];
    const top = s.discard[s.discard.length - 1];
    const rects = [top, s.stock[0]].filter((c) => c !== undefined).map((c) => {
      const r = t.cardRect(c);
      return { left: r.x - r.w / 2 - 8, top: r.y - r.h / 2 - 8, right: r.x + r.w / 2 + 8, bottom: r.y + r.h / 2 + 8 };
    });
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const me = this.me;
    const mine = me >= 0 && s.turn === me && !s.over && !!this.resolveHuman;
    return {
      phase: this.phase, players: s.n, turn: s.turn, myTurn: mine, hand: me >= 0 ? s.hands[me].slice() : [], top: s.discard[s.discard.length - 1], suit: s.suit,
      drawn: s.turn === me ? s.drawn : null, pending: s.pending, stockCount: s.stock.length, counts: s.hands.map((x) => x.length),
      legal: mine ? legal(s, me) : [], totals: this.match.totals.slice(), target: this.match.target, hands: this.match.hands.length,
      matchOver: this.match.over, stockRect: s.stock.length ? this.table.cardRect(s.stock[0]) : null, options: this.options
    };
  }
}

const sameMove = (a, b) => a.type === b.type && (a.card ?? null) === (b.card ?? null) && (a.suit ?? null) === (b.suit ?? null);
