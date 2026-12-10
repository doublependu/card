// Go Fish at the table: each game's deal, the turns (robots in their worker, you through your hand, the plates and the action bar), and
// what the table shows: the pond (the stock, a loose spread in the middle, as it's played at home), each player's books in front of them,
// what's said on the plates ("Rivet, any 7s?", "Go fish!"), and the asks log. Lessons run the same controller with a stacked deck and
// scripted robots. In a room (shared/src/net/room-page.js) the same drawing runs from this page's masked state, and `me` is your seat
// there (0 offline).

import { Controller, Stopped } from '@card/shared/game/controller.js';
import { createRobotHost } from '@card/shared/bots/host.js';
import { seatRobots, COACH, DIFFICULTIES } from '@card/shared/bots/robots.js';
import { cryptoRng, seededRng } from '@card/shared/rules/deck.js';
import { rankOf, packs } from '@card/shared/cards/ids.js';
import { loadSettings, ruleSettings, bumpStats, speedScale } from '@card/shared/save.js';
import { showResult, sheetBox } from '@card/shared/ui/result.js';
import { h, announce, toast } from '@card/shared/ui/dom.js';
import { FELT_Y, CARD_W, CARD_H, CARD_T } from '@card/shared/table/layout.js';
import { faceUp, faceDown } from '@card/shared/cards/deck-view.js';
import { Vector3 } from 'three';
import { create, apply, view, legal, handSize, bookCards, targets } from './rules/fish.js';
import { decide } from './bots/decide.js';
import { explainGame } from './explain.js';
import { W, many } from './words.js';

const ALL = packs(1);
/** The pond: the stock spread loose round the middle */
export const POND = { x: 0, z: 0, rx: 0.08, rz: 0.04 };
// On an upright phone the seats are a band of plates at the top: the pond moves up a little and spreads less, the others' books go in a
// row under the band (each under its plate), and yours sit above the action bar
const POND_UPRIGHT = { x: 0, z: -0.035, rx: 0.07, rz: 0.028 };
const upright = (stage) => stage.height > stage.width * 1.05;
// Room for the action bar and its line above your plate on an upright phone (your books go above it)
const ACTION_BAR_PX = 104;
const ray = new Vector3();

/** The point on the felt under a screen point (CSS px) */
function feltAt(stage, sx, sy) {
  const cam = stage.camera;
  ray.set((sx / stage.width) * 2 - 1, -(sy / stage.height) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
  const k = (FELT_Y - cam.position.y) / ray.y;
  return new Vector3(cam.position.x + ray.x * k, FELT_Y, cam.position.z + ray.z * k);
}

/** Screen pixels to a metre across, on the felt at a point */
function pxPerMetre(stage, p) {
  const a = p.clone().project(stage.camera), b = p.clone().setX(p.x + 0.1).project(stage.camera);
  return (Math.abs(b.x - a.x) * 0.5 * stage.width) / 0.1;
}
export const pondSpot = (stage) => (upright(stage) ? POND_UPRIGHT : POND);

/** What the camera frames: the seats and the pond; on an upright phone (the seats are in the band at the top) the middle */
export function fishFit(table) {
  if (table.stage.height > table.stage.width * 1.05) {
    return [[-0.16, -0.12], [0.16, -0.12], [-0.16, 0.09], [0.16, 0.09]].map(([x, z]) => new Vector3(x, FELT_Y, z));
  }
  return table.defaultFitPoints();
}

/** A fixed random number in [0, 1) per card and salt */
const hash = (c, salt) => { const r = Math.sin(c * 12.9898 + salt * 78.233) * 43758.5453; return r - Math.floor(r); };

/**
 * Where a card lies in the pond: its own place in the spread, face down. `level`: its height among the cards left (each at a height of
 * its own, so none shares one, and the pile settles as it's fished)
 */
export function pondPose(c, P = POND, level = c % 52) {
  const a = hash(c, 1) * Math.PI * 2, r = Math.sqrt(hash(c, 2));
  const pos = new Vector3(P.x + Math.cos(a) * r * P.rx, FELT_Y + CARD_T * (1 + level) * 1.05, P.z + Math.sin(a) * r * P.rz);
  return { pos, quat: faceDown((hash(c, 3) - 0.5) * 2.4), scale: 1, bend: 0, peel: 0 };
}

const sameMove = (a, b) => a.type === b.type && (a.target ?? null) === (b.target ?? null) && (a.rank ?? null) === (b.rank ?? null);

export class FishGame extends Controller {
  /** options: { mode, seed, players, rules (overrides), robots } */
  constructor(app, options = {}) {
    super(app, options);
    const rules = { ...ruleSettings(), ...(options.rules ?? {}) };
    this.players = options.players ?? Number(rules.players ?? 4);
    this.options = { players: this.players, ending: rules.ending === 'quick' ? 'quick' : 'all', after: rules.after === 'fisher' ? 'fisher' : 'left' };
    this.rng = this.seed ? seededRng(`fish-${this.seed}`) : cryptoRng();
    this.robots = seatRobots(this.players, this.seed ? seededRng(`seats-${this.seed}`) : null);
    this.me = 0;
    this.names = this.robots.map((r) => r.name);
    this.colors = this.robots.map((r) => r.look.body);
    this.cancelled = false;
    this.dealer = this.players - 1;
    this.games = 0;
    this.totals = Array(this.players).fill(0);
    this.host = createRobotHost({ decide, seeded: !!this.seed, worker: () => new Worker(new URL('./bots/worker.js', import.meta.url), { type: 'module' }) });
    this.state = null;
    this.phase = 'idle';
    this.resolveHuman = null;
    this.picked = null; // the rank you're asking for
    this.lastTarget = null;
    this.logEl = h('div', { class: 'asks-log', hidden: true, 'aria-hidden': 'true', 'data-asks': '' });
    app.ui.append(this.logEl);
    this.plateTap = (e) => {
      const el = e.target.closest?.('.plate[data-seat]');
      if (el) this.onPlate(Number(el.dataset.seat));
    };
    app.ui.addEventListener('click', this.plateTap);
    this.placeLog = () => this.positionLog();
    this.turned = () => this.relayTable();
    app.table.plates.onPlace.add(this.placeLog);
    app.stage.onResize.add(this.placeLog);
    app.stage.onResize.add(this.turned);
    app.stage.onCamera.add(this.turned);
    this.beforeHuman = null; // lessons: async (state) => {} before each of your turns
    this.vet = null; // lessons: (move, state) => null or a reason to refuse a legal move
    this.afterEvents = null; // lessons: async (events, state) => {}
    this.asksLog = null; // lessons: force the asks log on
  }

  onLeave() {
    this.resolveHuman?.(null);
    this.host.dispose();
    this.logEl.remove();
    this.app.ui.removeEventListener('click', this.plateTap);
    this.app.table.plates.onPlace.delete(this.placeLog);
    this.app.stage.onResize.delete(this.placeLog);
    this.app.stage.onResize.delete(this.turned);
    this.app.stage.onCamera.delete(this.turned);
    this.markTargets([]);
    const t = this.table;
    t.hand.tapToPlay = false;
    t.hand.onTap = null;
    t.hand.clearSelection();
    t.hand.setEnabled(false);
  }

  // --- the games ---

  async run() {
    this.setupSeats();
    for (;;) {
      await this.playHand();
      this.check();
      await this.showGameResult();
      this.check();
      this.dealer = (this.dealer + 1) % this.players;
    }
  }

  setupSeats() {
    const t = this.table;
    if (t.seating.n !== this.players) t.setSeats(this.players);
    t.pillows.colour?.(Object.fromEntries(this.robots.map((r, s) => [t.seating.place(s), r.look.body])));
    this.robots.forEach((r, s) => t.plates.set(s, { name: r.name, color: r.look.body, count: null, tag: '', note: '', out: false, winner: false }));
  }

  /** One game, from the shuffle to the last book. `deck` stacks it (lessons, tests). Resolves with the final state. */
  async playHand({ deck = null, prepare = null } = {}) {
    const t = this.table;
    this.phase = 'deal';
    const state = create(this.options, this.rng, { deck, dealer: this.dealer });
    prepare?.(state);
    this.state = state;
    this.picked = null;
    t.hand.reserve(handSize(state.n) + 3);
    t.plates.clearNotes();
    for (let s = 0; s < state.n; s++) t.plates.set(s, { winner: false, out: false, tag: '' });
    this.renderLog();
    t.deckSpot = pondSpot(t.stage);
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
        console.warn('refused', move, res.error);
        res = apply(s, legal(s, seat)[0]);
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

  /** The cards fly round the table from a squared pack, the rest spread out into the pond, and books dealt whole go down */
  async dealAnimation(state) {
    const t = this.table;
    const n = state.n;
    const first = (state.dealer + 1) % n;
    // The hands as dealt: what each holds, and the books that went straight down
    const dealt = state.hands.map((hh, s) => [...hh, ...state.books[s].flatMap(bookCards)]);
    const order = [];
    const each = Math.max(...dealt.map((x) => x.length));
    for (let r = 0; r < each; r++) for (let p = 0; p < n; p++) { const seat = (first + p) % n; if (r < dealt[seat].length) order.push([seat, dealt[seat][r]]); }
    const pile = [...order.map(([, c]) => c), ...state.stock];
    pile.forEach((c, k) => t.deck.set(c, { ...t.stackPose(pile.length - 1 - k, { spot: pondSpot(t.stage) }), visible: true, layer: 54 }));
    await t.deal(order, { gap: this.fast ? 0.005 : 0.06 });
    this.check();
    await this.spreadPond(state.stock);
    this.check();
    for (let s = 0; s < n; s++) {
      for (const [b, rank] of state.books[s].entries()) await this.layBook(s, rank, b, bookCards(rank));
    }
    this.phase = 'play';
    this.relayTable();
  }

  /** The stock spreads out from its squared pile into the pond, top card first so none passes through another */
  async spreadPond(cards) {
    const t = this.table;
    const k = this.fast ? 0.05 : 1;
    const level = new Map(cards.slice().sort((a, b) => (a % 52) - (b % 52)).map((c, k) => [c, k]));
    const flights = cards.map((c, i) => t.deck.move(c, pondPose(c, pondSpot(t.stage), level.get(c)), { duration: 0.28 * k, delay: i * 0.006 * k, lift: 0.004 + (cards.length - i) * CARD_T, group: 'cards' }));
    await Promise.all(flights);
    t.changed();
  }

  /** Each card of the pond at its place at once */
  layPond(state) {
    const P = pondSpot(this.table.stage);
    const order = state.stock.slice().sort((a, b) => (a % 52) - (b % 52));
    order.forEach((c, k) => this.table.deck.set(c, { ...pondPose(c, P, k), visible: true, layer: 54, glow: 0, dim: 0 }));
  }

  /** Book b of a seat (from the left), card j of its four: a small, squared-ish stack in a row in front of them, facing up */
  /**
   * Where a seat's books go, and how: { x, z, tx, tz (along the row), nx, nz (towards the next row), scale, perRow }. Towards the middle
   * from each seat, clear of its plate and the pond; on an upright phone, under each plate in the band (in the band's order), and yours
   * above the action bar.
   */
  bookSpot(seat) {
    const t = this.table;
    if (upright(t.stage)) {
      const stage = t.stage;
      if (seat === t.seating.me) {
        // Above the action bar, which sits over your plate
        const scale = 0.72;
        const bottom = feltAt(stage, stage.width / 2, t.plates.mineTop() - ACTION_BAR_PX);
        return { x: 0, z: bottom.z - (CARD_H * scale) / 2, tx: 1, tz: 0, nx: 0, nz: -1, scale, perRow: 7 };
      }
      // Under the band of plates, below its own plate: as many to a row as fit in its share of the width
      const scale = 0.6;
      const el = t.plates.els[seat];
      const r = el && !el.hidden ? el.getBoundingClientRect() : null;
      const sx = r ? r.left + r.width / 2 : stage.width / 2;
      const top = feltAt(stage, sx, (t.plates.band?.bottom ?? 90) + 6);
      const share = (stage.width - 70) / Math.max(1, t.seating.n - 1);
      const perRow = Math.max(2, Math.floor((share / pxPerMetre(stage, top) - CARD_W * scale) / (CARD_W * scale * 0.46)) + 1);
      return { x: top.x, z: top.z + (CARD_H * scale) / 2, tx: 1, tz: 0, nx: 0, nz: 1, scale, perRow: Math.min(6, perRow) };
    }
    // Towards the middle from the seat, and further in while its plate covers them (on a short screen a plate sits inside its fan)
    const scale = 0.85;
    const el = t.plates.els[seat];
    const pr = seat !== t.seating.me && el && !el.hidden ? el.getBoundingClientRect() : null;
    let inset = seat === t.seating.me ? 0.17 : 0.29;
    for (let i = 0; pr && i < 6; i++) {
      const s = t.seating.spot(seat, inset);
      const c = t.project({ x: s.x, z: s.z });
      const k = pxPerMetre(t.stage, new Vector3(s.x, FELT_Y, s.z));
      const hw = CARD_W * scale * k * 1.2, hh = CARD_H * scale * k * 0.5;
      if (c.x + hw < pr.left - 4 || c.x - hw > pr.right + 4 || c.y + hh < pr.top - 4 || c.y - hh > pr.bottom + 4) break;
      inset += 0.025;
    }
    const s = t.seating.spot(seat, inset);
    const P = pondSpot(t.stage);
    // Over the pond's edge (they've come in a long way): they lie on top of it
    const over = Math.abs(s.x - P.x) < P.rx + CARD_H && Math.abs(s.z - P.z) < P.rz + CARD_H;
    return { x: s.x, z: s.z, tx: -s.nz, tz: s.nx, nx: s.nx, nz: s.nz, scale, perRow: 7, base: over ? 56 : 0 };
  }

  /**
   * Book b of a seat, card j of its four: the books in a row across the seat's spot, each overlapping the one before so its index shows
   * (a later book lies higher), the four of a book nearly squared, so it reads as a pile. Every book faces you: they're what you look
   * at to see who's ahead. A full row starts another, nearer the middle.
   */
  bookPose(seat, b, j, count = Math.max(b + 1, this.state?.books[seat].length ?? 0)) {
    const p = this.bookSpot(seat);
    const row = Math.floor(b / p.perRow), inRow = Math.min(p.perRow, count - row * p.perRow);
    const col = b % p.perRow;
    const gap = CARD_W * p.scale * 0.46;
    const along = (col - (inRow - 1) / 2) * gap + j * 0.0022 * p.scale;
    const back = row * CARD_H * p.scale * 0.62 + j * 0.0012 * p.scale;
    const pos = new Vector3(p.x + p.tx * along + p.nx * back, FELT_Y + CARD_T * ((p.base ?? 0) + (b * 4 + j + 1) * 1.2), p.z + p.tz * along + p.nz * back);
    return { pos, quat: faceUp((hash(b * 7 + seat, 4) - 0.5) * 0.1), scale: p.scale, bend: 0, peel: 0 };
  }

  /** The pond and the books where they go now (the screen turned): at once */
  relayTable() {
    const s = this.state;
    if (!s || this.phase === 'deal' || this.laying) return;
    this.layPond(s);
    s.books.forEach((b, seat) => b.forEach((rank, i) => bookCards(rank).forEach((c, j) => this.table.deck.set(c, this.bookPose(seat, i, j)))));
    this.table.changed();
  }

  /** A seat's books slide along to make room for one more, so the row stays centred */
  async relayBooks(seat, count) {
    const books = this.state?.books[seat] ?? [];
    const moves = [];
    books.slice(0, count - 1).forEach((rank, b) => bookCards(rank).forEach((c, j) => moves.push(this.table.deck.move(c, this.bookPose(seat, b, j, count), { duration: this.fast ? 0.05 : 0.22, lift: 0, group: 'cards' }))));
    await Promise.all(moves);
  }

  async layBook(seat, rank, b, cards) {
    const t = this.table;
    const from = cards.filter((c) => (seat === t.handSeat ? t.hand.cards.includes(c) : (t.fans.get(seat) ?? []).includes(c)));
    const loose = cards.filter((c) => !from.includes(c));
    for (const c of cards) t.setFace(c, c % 54);
    this.laying = true;
    const moves = [this.relayBooks(seat, b + 1)];
    if (from.length) moves.push(t.play(seat, from, from.map((c) => this.bookPose(seat, b, cards.indexOf(c))), { duration: this.fast ? 0.05 : 0.4 }));
    for (const c of loose) moves.push(t.deck.move(c, this.bookPose(seat, b, cards.indexOf(c)), { duration: this.fast ? 0.05 : 0.4, lift: 0.03, group: 'cards' }));
    try { await Promise.all(moves); } finally { this.laying = false; }
    t.changed();
  }

  // --- turns ---

  async robotMove(seat, state) {
    const scripted = this.scripted(seat, state);
    if (scripted) { await this.think(seat, 0.3); return { ...scripted, seat }; }
    const v = { ...view(state, seat), names: this.names };
    const moves = legal(state, seat);
    const [move] = await Promise.all([
      this.host.decide(v, { level: this.levelFor(seat), persona: this.robots[seat], seed: this.seed ? `${this.seed}-${this.games}-${state.log.length}-${seat}` : null }),
      this.think(seat, moves.length > 4 ? 0.5 : 0.25)
    ]);
    this.check();
    return move && moves.some((m) => sameMove(m, move)) ? move : moves[0];
  }

  /** The cards of a rank in your hand lift; the players you could ask light up */
  pick(rank) {
    const hand = this.table.hand;
    this.picked = rank;
    hand.select(rank === null ? [] : hand.cards.filter((c) => rankOf(c) === rank));
  }

  /** The plates you can tap to ask: lit, with a pointer */
  markTargets(seats) {
    this.table.plates.els.forEach((el, s) => el.classList.toggle('askable', seats.includes(s)));
  }

  onPlate(seat) {
    if (!this.resolveHuman || this.picked === null || seat === this.me || !this.state) return;
    if (!targets(this.state, this.me).includes(seat)) { this.app.sound.play('pass'); toast(`${this.names[seat]} has no cards to give.`, 1.6); return; }
    this.resolveHuman({ type: 'ask', seat: this.me, target: seat, rank: this.picked });
  }

  /** Your turn: tap a card for its rank, then a player's plate or a button; with no cards (or nobody to ask), draw from the pond */
  async humanMove(state) {
    const t = this.table;
    const hand = t.hand;
    if (this.beforeHuman) await this.beforeHuman(state);
    this.check();
    const me = this.me;
    for (;;) {
      if (this.cancelled) throw new Stopped();
      const moves = legal(state, me);
      const drawing = moves[0]?.type === 'draw';
      if (this.picked !== null && !hand.cards.some((c) => rankOf(c) === this.picked)) this.picked = null;
      if (this.picked === null && !drawing && hand.cards.length && ranksHeld(hand.cards).length === 1) this.picked = rankOf(hand.cards[0]);
      this.pick(drawing ? null : this.picked);
      hand.tapToPlay = true;
      hand.setEnabled(!drawing);
      if (this.hints !== false) this.app.coach?.showHint(true);
      const ts = drawing ? [] : targets(state, me);
      this.markTargets(this.picked === null ? [] : ts);
      const order = ts.slice().sort((a, b) => (b === this.lastTarget) - (a === this.lastTarget) || a - b);
      const buttons = drawing
        ? [{ id: 'draw', label: 'Draw', sub: 'from the pond', kind: 'primary', key: 'd' }]
        : this.picked === null ? [{ id: 'ask', label: 'Ask', sub: 'tap a card first', kind: 'ghost', disabled: true }]
          : order.map((s, i) => ({ id: `ask-${s}`, label: ts.length >= 4 ? this.names[s] : W.askButton(this.names[s]), sub: ts.length >= 4 ? null : W.askFor(this.picked), kind: i === 0 ? 'primary' : 'ghost', key: i === 0 ? 'a' : String(i + 1) }));
      const info = drawing ? (state.hands[me].length ? W.drawNobody : W.drawOne) : this.picked === null ? W.pickRank : W.pickPlayer(this.picked);
      this.glowPond(drawing);
      const move = await new Promise((resolve) => {
        this.resolveHuman = resolve;
        hand.onTap = (card) => {
          if (drawing) return;
          const r = rankOf(card);
          resolve({ pick: this.picked === r && ts.length > 1 ? null : r });
        };
        this.app.actions.ask(buttons, { info }).then((id) => {
          if (id === 'draw') resolve({ type: 'draw', seat: me });
          else if (id?.startsWith('ask-')) resolve({ type: 'ask', seat: me, target: Number(id.slice(4)), rank: this.picked });
        });
      });
      this.resolveHuman = null;
      hand.onTap = null;
      this.glowPond(false);
      this.app.actions.hide();
      this.check();
      if (!move) throw new Stopped();
      if ('pick' in move) { this.picked = move.pick; continue; }
      hand.setEnabled(false);
      this.markTargets([]);
      this.app.coach?.showHint(false);
      const refuse = this.vet?.(move, state);
      if (refuse) {
        await this.app.coach?.say(refuse, { buttons: [['Try again', true]] });
        this.app.coach?.hideBubble();
        continue;
      }
      if (move.type === 'ask') this.lastTarget = move.target;
      this.pick(null);
      return move;
    }
  }

  glowPond(on) {
    const s = this.state;
    if (!s) return;
    for (const c of s.stock) this.table.deck.set(c, { glow: on ? 0.35 : 0 });
  }

  /** A tap on the table: the pond draws, when that's your move */
  onTableTap(x, y) {
    const s = this.state;
    if (!this.resolveHuman || !s || s.turn !== this.me) return false;
    if (!legal(s, this.me).some((m) => m.type === 'draw')) return false;
    if (this.table.cardAt(x, y, s.stock) === null) return false;
    this.resolveHuman({ type: 'draw', seat: this.me });
    return true;
  }

  // --- what the table shows ---

  async present(events, state) {
    const t = this.table;
    this.state = state;
    const me = t.handSeat;
    const name = (seat) => (seat === me ? 'You' : this.names[seat]);
    const pause = (s) => this.wait(s * Math.min(1.4, speedScale()));
    for (const e of events) {
      this.check();
      if (e.type === 'ask') {
        t.plates.clearNotes();
        t.plates.set(e.seat, { note: W.ask(e.target === me ? 'you' : this.names[e.target], e.rank) });
        this.app.sound.play('select');
        announce(W.said(name(e.seat), e.target === me ? 'you' : this.names[e.target], e.rank));
        await pause(0.75);
      } else if (e.type === 'give') {
        t.plates.set(e.seat, { note: W.here(e.cards.length) });
        announce(W.gave(name(e.seat), e.to === me ? 'you' : this.names[e.to], e.cards.length, e.rank));
        // Handed over face up across the middle, for everyone to see, then into the asker's hand
        const mid = (k, n) => { const p = t.centrePose(k, n, { gap: CARD_W * 0.5, z: pondSpot(t.stage).z }); p.pos.y = FELT_Y + 0.03 + k * CARD_T * 2; return p; };
        await t.play(e.seat, e.cards, mid, { duration: this.fast ? 0.05 : 0.36 });
        await pause(0.35);
        await t.give(e.to, e.cards, { stagger: 0.03 });
        if (e.to !== me) for (const c of e.cards) t.setFace(c, null);
      } else if (e.type === 'gofish') {
        t.plates.set(e.seat, { note: W.goFish });
        this.app.sound.play('pass');
        await pause(0.5);
      } else if (e.type === 'fish') {
        if (e.lucky && e.seat !== me) {
          t.setFace(e.card, e.card % 54);
          await t.deck.move(e.card, { ...t.centrePose(0, 1), pos: new Vector3(0, FELT_Y + 0.04, pondSpot(t.stage).z) }, { duration: this.fast ? 0.05 : 0.3, lift: 0.03, group: 'cards' });
          await pause(0.35);
        }
        await t.give(e.seat, [e.card], { stagger: 0 });
        if (e.seat !== me) t.setFace(e.card, null);
        this.layPond(state);
        t.plates.set(e.seat, { note: e.lucky ? W.lucky(e.rank) : e.rank === undefined ? W.draws : t.plates.info[e.seat]?.note });
        announce(W.fished(name(e.seat), e.lucky, e.rank));
        if (e.lucky) this.app.sound.play('win');
      } else if (e.type === 'book') {
        const b = state.books[e.seat].indexOf(e.rank);
        t.plates.set(e.seat, { note: W.book(e.rank) });
        this.app.sound.play('snap');
        announce(`${name(e.seat)} ${e.seat === me ? 'make' : 'makes'} a book of ${many(e.rank)}.`);
        await this.layBook(e.seat, e.rank, b, e.cards);
        await pause(0.3);
      } else if (e.type === 'turn') {
        t.plates.setActing(e.seat);
        if (e.again) t.plates.set(e.seat, { tag: W.again });
      } else if (e.type === 'over') {
        for (const w of e.winners) t.plates.set(w, { winner: true });
        this.app.sound.play(e.winners.includes(me) ? 'win' : me < 0 ? 'play' : 'lose');
        // Cards still held (the quick ending) turn up
        for (let s = 0; s < state.n; s++) {
          if (s === me || !state.hands[s].length) continue;
          const cards = state.hands[s];
          await t.move(cards, (k, n) => ({ ...t.fanPose(s, k, n), quat: faceUp(0) }), { duration: 0.3 });
          for (const c of cards) t.setFace(c, c % 54);
        }
      }
      this.updatePlates();
    }
    this.relayTable();
    this.renderLog();
  }

  updatePlates() {
    const s = this.state;
    if (!s) return;
    for (let seat = 0; seat < s.n; seat++) {
      const tag = this.table.plates.info[seat]?.tag === W.again && s.turn === seat ? W.again : s.books[seat].length ? W.books(s.books[seat].length) : '';
      this.table.plates.set(seat, { count: seat === this.table.handSeat ? null : s.hands[seat].length, tag });
    }
  }

  /** The asks log: the last few asks, on Easy and in lessons (or as Settings say) */
  logOn() {
    if (this.asksLog !== null) return this.asksLog;
    const setting = loadSettings().asksLog ?? 'auto';
    return setting === 'on' || (setting === 'auto' && (this.mode === 'lesson' || (this.mode === 'play' && loadSettings().difficulty === 'easy')));
  }

  renderLog() {
    const s = this.state;
    const on = !!s && this.logOn() && this.phase !== 'deal';
    this.logEl.hidden = !on;
    if (!on) return;
    const me = this.table.handSeat;
    const who = (seat) => (seat === me ? 'You' : this.names[seat]);
    const asks = s.log.filter((e) => e.type === 'ask').slice(-4);
    this.logEl.replaceChildren(h('b', {}, 'Asks'), ...(asks.length ? asks : [null]).map((e) => (e ? h('div', { class: e.got ? 'got' : '' }, W.logLine(who(e.seat), who(e.target), e.rank, e.got, e.lucky)) : h('div', {}, '–'))));
    this.positionLog();
  }

  /**
   * The asks log: on an upright phone under the band of plates and the books under them. Otherwise in the corner it covers least of:
   * top left (under any plate there), bottom right, bottom left, clear of the plates, the others' cards, your hand and the buttons.
   */
  positionLog() {
    const el = this.logEl;
    if (el.hidden) return;
    const stage = this.app.stage, t = this.table, plates = t.plates;
    const place = (left, top) => { el.style.left = `${Math.round(left)}px`; el.style.top = `${Math.round(top)}px`; };
    const w = el.offsetWidth, hgt = el.offsetHeight;
    if (upright(stage)) {
      let top = Math.round((plates.band?.bottom ?? 0) + 4);
      const s = this.state;
      if (s) for (let seat = 0; seat < s.n; seat++) {
        if (seat === t.handSeat) continue;
        for (const rank of s.books[seat]) { const r = t.cardRect(bookCards(rank)[3]); top = Math.max(top, Math.round(r.y + r.h / 2 + 6)); }
      }
      place(10, top);
      return;
    }
    const boxes = plates.rects().map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
    for (const [seat, cards] of t.fans) {
      if (seat === t.handSeat || !cards.length) continue;
      const rs = cards.map((c) => t.cardRect(c));
      boxes.push({ left: Math.min(...rs.map((r) => r.x - r.w / 2)), top: Math.min(...rs.map((r) => r.y - r.h / 2)), right: Math.max(...rs.map((r) => r.x + r.w / 2)), bottom: Math.max(...rs.map((r) => r.y + r.h / 2)) });
    }
    boxes.push({ left: stage.width / 2 - 320, top: t.hand.bandTop() - 90, right: stage.width / 2 + 320, bottom: stage.height });
    boxes.push(...plates.cornerRects());
    const cover = (x, y) => boxes.reduce((a, b) => a + Math.max(0, Math.min(x + w, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + hgt, b.bottom) - Math.max(y, b.top)), 0);
    // Top left: pushed down below whatever plate it meets
    let y0 = 10;
    for (const b of boxes) if (b.left < 10 + w && b.right > 10 && b.top < y0 + hgt && b.bottom > y0 && b.top < stage.height / 3) y0 = Math.max(y0, b.bottom + 6);
    const spots = [[10, y0], [stage.width - w - 10, stage.height - hgt - 10], [10, stage.height - hgt - 10]];
    const best = spots.map(([x, y]) => ({ x, y, c: cover(x, y) })).sort((a, b) => a.c - b.c)[0];
    place(best.x, best.y);
  }

  /** A change in Settings: the asks log opens or closes at once */
  onSetting(key) {
    if (key === 'asksLog') this.renderLog();
  }

  // --- results ---

  rowsFor(s, names) {
    return s.books.map((b, seat) => [names[seat], `${W.books(b.length)}${b.length ? `: ${b.map(many).join(', ')}` : ''}`, s.winners.includes(seat) ? 'plus' : '']);
  }

  async showGameResult() {
    const s = this.state;
    this.games++;
    const mine = s.books[0].length;
    const won = s.winners.includes(0);
    s.books.forEach((b, i) => { this.totals[i] += b.length; });
    if (this.mode === 'play') bumpStats({ played: 1, won: won ? 1 : 0, books: mine, ties: won && s.winners.length > 1 ? 1 : 0 });
    const names = this.names.map((n, i) => (i === 0 ? 'You' : n));
    const what = await showResult(this.app, {
      title: this.titleFor(s, names),
      sub: `${W.books(Math.max(...s.books.map((b) => b.length)))} ${s.winners.length > 1 ? 'each' : 'wins'}.`,
      rows: this.rowsFor(s, names),
      why: loadSettings().hints || this.mode === 'lesson' ? explainGame(s, names) : null,
      next: 'New game', sheet: this.mode === 'play' ? () => this.app.openSheet(() => { this.app.hidePanel('playing'); }) : null
    });
    if (what === 'hidden') throw new Stopped();
  }

  titleFor(s, names) {
    const w = s.winners;
    if (w.length > 1) return `A tie: ${w.map((x) => names[x]).join(' and ')}`;
    return w[0] === this.table.handSeat ? 'You win!' : `${names[w[0]]} ${names[w[0]] === 'You' ? 'win' : 'wins'}!`;
  }

  sheet() {
    const names = this.names.map((n, i) => (i === 0 ? 'You' : n));
    return {
      title: 'Books', sub: `${this.games} game${this.games === 1 ? '' : 's'} this time`,
      body: sheetBox({ columns: names, rows: [['Books, all games', ...this.totals.map(String)]], note: 'Most books wins each game.' })
    };
  }

  // --- in a room: shared/src/net/room-page.js draws this page's masked state through these ---

  seatRoom({ n, me, hand, names, colors }) {
    const t = this.table;
    this.players = n;
    this.me = hand;
    this.names = names;
    this.colors = colors;
    t.setSeats(n, { me, hand });
    t.pillows.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
    names.forEach((name, s) => t.plates.set(s, { name: s === hand ? `${name} (you)` : name, color: colors[s], count: null, note: '', tag: '', out: false, winner: false }));
  }

  /** The table laid out from a masked state at once: on joining, sitting down, and catching up */
  lay(state) {
    const t = this.table;
    this.state = state;
    this.phase = state.over ? 'result' : 'play';
    const me = t.handSeat;
    t.hand.reserve(handSize(state.n) + 3);
    t.fans.clear();
    const known = new Set([...state.shown, ...(state.over ? state.hands.flat() : [])]);
    for (let s = 0; s < state.n; s++) {
      if (s === me) continue;
      const cards = state.hands[s];
      t.fans.set(s, cards.slice());
      cards.forEach((c, k) => {
        t.deck.set(c, { ...t.fanPose(s, k, cards.length), ...(state.over ? { quat: faceUp(0) } : {}), visible: true, glow: 0, dim: 0 });
        t.setFace(c, state.over ? c % 54 : null);
      });
    }
    this.layPond(state);
    state.books.forEach((b, s) => b.forEach((rank, i) => bookCards(rank).forEach((c, j) => {
      t.deck.set(c, { ...this.bookPose(s, i, j), visible: true, glow: 0, dim: 0 });
      t.setFace(c, c % 54);
    })));
    if (me >= 0) {
      for (const c of state.hands[me]) t.setFace(c, c % 54);
      t.hand.set(state.hands[me]);
    } else t.hand.set([]);
    void known;
    this.updatePlates();
    t.plates.setActing(state.over ? -1 : state.turn);
    if (state.over) for (const w of state.winners) t.plates.set(w, { winner: true });
    this.renderLog();
    t.changed();
  }

  async dealShow(state) {
    const t = this.table;
    this.state = state;
    this.phase = 'deal';
    t.hand.reserve(handSize(state.n) + 3);
    t.plates.clearNotes();
    for (let s = 0; s < state.n; s++) t.plates.set(s, { winner: false, out: false, tag: '' });
    this.renderLog();
    t.deckSpot = pondSpot(t.stage);
    await t.shuffle(ALL, this.rng);
    this.check();
    await this.dealAnimation(state);
    this.phase = 'play';
    this.updatePlates();
    t.plates.setActing(state.turn);
    this.renderLog();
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
    this.markTargets([]);
    this.app.actions.cancel();
  }

  /** A robot's move on the dealing page: a Normal robot, from the seat's view */
  async decideFor(seat, v, { persona }) {
    const [move] = await Promise.all([
      this.host.decide({ ...v, names: this.names }, { level: DIFFICULTIES.normal, persona, seed: null }),
      this.think(seat, 0.4)
    ]);
    return move;
  }

  plates({ tags, acting }) {
    tags.forEach((tag, s) => this.table.plates.set(s, { tag: tag || (this.state?.books[s].length ? W.books(this.state.books[s].length) : '') }));
    this.table.plates.setActing(acting);
  }

  resultCard({ state: s, totals, names, me, next }) {
    const who = names.map((n, i) => (i === me ? 'You' : n));
    const rows = this.rowsFor(s, who);
    rows.push(['All games', totals.map((x, i) => `${who[i]} ${x}`).join(' · ')]);
    return showResult(this.app, {
      title: this.titleFor(s, who), sub: `${W.books(Math.max(...s.books.map((b) => b.length)))} ${s.winners.length > 1 ? 'each' : 'wins'}.`,
      rows, why: loadSettings().hints && this.hints !== false ? explainGame(s, who) : null, next
    });
  }

  drawnProblems() {
    const s = this.state, t = this.table, out = [];
    if (!s) return out;
    const me = t.handSeat;
    const list = (a) => a.slice().sort((x, y) => x - y).join(',');
    if (me >= 0 && list(t.hand.cards) !== list(s.hands[me])) out.push(`your hand ${list(t.hand.cards)}, not ${list(s.hands[me])}`);
    for (let seat = 0; seat < s.n; seat++) if (seat !== me && list(t.fans.get(seat) ?? []) !== list(s.hands[seat])) out.push(`seat ${seat + 1} holds ${(t.fans.get(seat) ?? []).length}, not ${s.hands[seat].length}`);
    const up = new Set([...s.books.flat().flatMap(bookCards), ...(me >= 0 ? s.hands[me] : []), ...(s.over ? s.hands.flat() : [])]);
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
    if (!s || s.turn !== this.me || s.over || !this.resolveHuman) return null;
    const move = decide({ ...view(s, this.me), names: this.names }, { level: DIFFICULTIES.hard, persona: COACH, seed: `hint-${s.log.length}` });
    if (!move) return null;
    const t = this.table;
    return {
      text: move.reason, move,
      show: () => {
        if (move.type === 'ask') { t.hand.setGlow(t.hand.cards.filter((c) => rankOf(c) === move.rank)); t.plates.set(move.target, { note: '?' }); } else this.glowPond(true);
      },
      hide: () => { t.hand.setGlow([]); }
    };
  }

  avoidRects() {
    const s = this.state;
    if (!s) return [];
    const t = this.table;
    const rects = [];
    for (let seat = 0; seat < s.n; seat++) {
      for (const rank of s.books[seat]) {
        const r = t.cardRect(bookCards(rank)[0]);
        rects.push({ left: r.x - r.w / 2 - 6, top: r.y - r.h / 2 - 6, right: r.x + r.w / 2 + 6, bottom: r.y + r.h / 2 + 6, weight: 0.4 });
      }
    }
    const box = (el) => { if (!el || el.hidden) return; const r = el.getBoundingClientRect(); if (r.width) rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 0.5 }); };
    box(this.logEl);
    return rects;
  }

  visible() {
    const s = this.state;
    if (!s) return { phase: this.phase };
    const me = this.me;
    const mine = me >= 0 && s.turn === me && !s.over && !!this.resolveHuman;
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; };
    return {
      phase: this.phase, me, players: s.n, turn: s.turn, myTurn: mine, hand: me >= 0 ? s.hands[me].slice() : [], picked: this.picked,
      counts: s.hands.map((x) => x.length), books: s.books.map((b) => b.slice()), stockCount: s.stock.length, over: s.over, winners: s.winners.slice(),
      legal: mine ? legal(s, me) : [], log: s.log.slice(-60), names: this.names.slice(), options: this.options, games: this.games,
      plates: this.table.plates.els.map((el, i) => (el.hidden ? null : { seat: i, ...rect(el), askable: el.classList.contains('askable') })),
      pond: s.stock.length ? rect({ getBoundingClientRect: () => { const r = this.table.cardRect(s.stock[0]); return { x: r.x - r.w / 2, y: r.y - r.h / 2, width: r.w, height: r.h }; } }) : null,
      asksLog: !this.logEl.hidden,
      // Where each seat's books show (the last card laid), for the checks: on screen, and clear of the plates
      bookRects: s.books.map((b) => b.map((rank) => { const r = this.table.cardRect(bookCards(rank)[3]); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }; }))
    };
  }
}

const ranksHeld = (cards) => [...new Set(cards.map(rankOf))];
