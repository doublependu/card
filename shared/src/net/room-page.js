// A card game in a p3p2 room, as every page plays it. The room's log is the record (state.js): seats, Deal, each move and each ruling's
// public part. One page deals each hand (designated(): the table screen if there is one, else whoever pressed Deal from my page, else
// the p3p2 host, else anyone here). It holds the full state in a Referee (referee.js): it shuffles, logs a commitment for every card,
// rules on each move with the game's own rules, plays the robots and any player whose clock ran out or who is away, and after each
// ruling seals every page the change to what that page may see (sendEach, AES-GCM): its masked state, where each card it can't see is a
// stand-in (mask.js). A page draws its masked state through the game's own controller, which knows cards by id as it does offline: when a
// card is named, the table swaps the stand-in's instance with the card's own (both face down, so it can't be seen) before the card
// flies face up. A page that falls behind (in the background, drawing slower than the table plays, or holding a state that doesn't hash
// as it should) skips to now and lays the table out at once. A status line on every page says what the table waits for (status.js).
//
// The game gives (its room.js): ROOM, the pure part (mask.js says what's in it), and controller(app, page), its controller in room mode:
//   seatRoom({ n, me, hand, names, colors })   the seats, the bottom one, the seat whose cards are your hand (-1: none), names, colours
//   seatNames({ names, colors, hand })          another player sat down or left (optional: without it the plates' names and colours, and
//                                               the controller's own names and colors arrays, are set here)
//   lay(state)                                  the table laid out from a masked state at once (joining, catching up)
//   dealShow(state)                             the shuffle and the deal, from the masked state after the deal
//   present(events, state)                      one ruling's events, its stand-ins already swapped
//   ask(state) → move | null                    your turn (or, in an open phase, your chance to move); cancelAsk() takes it away (a
//                                               robot played for you, the hand was voided, another move came first)
//   decideFor(seat, view, { persona }) → move   a robot's move from its view, with thinking time (the dealing page only)
//   resultCard({ state, scores, totals, names, me, matchOver, next }) → Promise   the hand's result card (optional)
//   roomSheet({ match, names }) → { title, sub, body }      the score sheet (optional: a game whose match isn't points, Guandan's levels)
//   matchCard({ match, names, me }) → { won, title, sub, rows }   the match's result (optional: a team game's winner is a team)
//   plates({ tags })                            each seat's tag ("deals", "robot playing")
//   drawnProblems() → [text]                    for the checks: what the table draws against the masked state
//   visible(), advice(), avoidRects(), onTableTap(x, y), leave()

import { createNet, netApply, sanitize, seatOf, live, waitingFor, nextHandAt, nextNo, canDeal, waitingOnDealer, VOID_MS } from './state.js';
import { statusLine } from './status.js';
import { Referee } from './referee.js';
import { applyUpdate } from './mask.js';
import { hashOf, same } from './diff.js';
import { myKeys, sharedKey, seal, unseal } from './seal.js';
import { cryptoRng } from '../rules/deck.js';
import { ROBOTS } from '../bots/robots.js';
import { toast, announce } from '../ui/dom.js';
import { finish, resume } from '../render/anim.js';
import { SHUFFLE_GROUP } from '../cards/shuffle.js';
import { showResult, sheetBox } from '../ui/result.js';

const DEAL_STORE = 'card-net-deal';
// The tween groups a catch-up ends at once
const GROUPS = ['deal', 'cards', SHUFFLE_GROUP];
// An update that waited this long to be drawn means the page is behind
const LAG_MS = 8000;
// A player whose page isn't here gets this long into a turn before the dealing page plays it; a robot playing for a player who is here
// again waits this long for them
const AWAY_GRACE = 2500;
const AUTO_WAIT = 2500;
// How often a page asks the dealing page for its whole state, while it lacks it
const WHOLE_EVERY = 2500;

/** The robot in a seat no player holds: the same on every page */
export const robotFor = (seat) => ROBOTS[seat % ROBOTS.length];

/** A colour for a person, from their player id */
export function colorFor(pid) {
  let x = 0;
  for (const c of String(pid)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${x % 360} 45% 55%)`;
}

/** A move as the rules give it: the legal move that matches a robot's (which may carry a reason and the like), or null */
export function matchMove(legal, move) {
  if (!move) return null;
  return legal.find((m) => Object.keys(m).every((k) => same(m[k], move[k]))) ?? null;
}

const key = (u) => `${u.c}:${u.k}:${u.v}:${u.state ? 'w' : 'd'}`;

export class RoomPage {
  constructor(app, room, mod, { settings = {} } = {}) {
    this.app = app;
    this.table = app.table;
    this.room = room;
    this.mod = mod;
    this.game = mod.ROOM;
    this.mode = 'room';
    this.wanted = sanitize(settings, this.game);
    this.net = createNet(this.wanted, this.game);
    this.ctx = { count: 52, game: this.game };
    this.view = null; // this page's masked state: { no, c (the deal), k (the ruling), v (the viewer), state }
    this.inbox = new Map(); // updates waiting for the one before, or for their hand's start
    this.chain = Promise.resolve();
    this.queued = 0;
    this.epoch = 0;
    this.ref = null; // the dealing page's Referee
    this.sent = new Set();
    this.sending = Promise.resolve();
    this.rng = cryptoRng();
    this.offs = [];
    this.stopped = false;
    this.ready = false;
    this.mySeat = -1;
    this.viewer = -2;
    this.catching = false;
    this.missed = false;
    this.dealingDrawn = false;
    this.catchUps = 0;
    this.resultFor = 0;
    this.asking = null;
    this.moved = null;
    this._fast = false;
    this.test = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')
      ? { received: [], mine: [], dealt: [], secret: [], hiddenAt: [], drawnChecks: 0, bad: [], everShown: null } : null;
  }

  get pid() { return this.room.self.pid; }
  get fast() { return this._fast; }
  set fast(on) {
    this._fast = !!on;
    if (this.ctl) this.ctl.fast = this._fast || this.catching;
  }

  /** The game's options for the room's settings, and for the match so far (the level a hand is played at, the vulnerability) */
  options() {
    return this.mod.options?.(this.net.settings, this.net.match) ?? { ...this.net.settings.rules, players: this.net.settings.players };
  }

  /** Until the room is left */
  async run() {
    await this.open();
    if (this.stopped) return;
    await new Promise((r) => { this.done = r; });
  }

  async open() {
    const room = this.room;
    const keys = await myKeys();
    room.send('key', keys.pub, { retain: 'player' });
    // The first page in an empty room sets the table; everyone else takes what's there
    const table = await room.offer('table', this.wanted);
    this.net = createNet(table ?? this.wanted, this.game);
    this.ctx = { count: this.game.cards(this.options()).length, game: this.game };
    this.ctl = await this.mod.controller(this.app, this);
    this.ctl.fast = this._fast;
    this.restoreRef();
    this.offs.push(
      room.on('upd', (data, from) => this.onSealed(data, from)),
      room.on('catch', (data, from) => this.onCatch(data, from)),
      room.on('member-state', () => this.changed()),
      room.on('member-join', () => this.changed()),
      room.on('member-leave', () => this.changed()),
      room.on('host-change', () => this.changed()),
      room.on('status', () => this.changed()),
      room.on('close', (reason) => this.closed(reason))
    );
    const visible = () => { if (!document.hidden) this.changed(); };
    document.addEventListener('visibilitychange', visible);
    this.offs.push(() => document.removeEventListener('visibilitychange', visible));
    await room.log.open({
      load: (state) => { if (state?.v === 1 && state.settings && state.match) this.net = state; },
      apply: (op, entry) => this.onOp(op, entry),
      save: () => this.net
    });
    if (this.stopped) return;
    this.ready = true;
    this.relayout();
    this.timer = setInterval(() => this.tick(), 400);
    this.tick();
  }

  // --- the log ---
  onOp(op, entry) {
    const r = netApply(this.net, op, { pid: entry.pid, ts: entry.ts }, this.ctx);
    if (r.error) return;
    this.net = r.net;
    if (!this.ready || entry.replayed) return;
    const h = this.net.hand;
    if (op.t === 'start') {
      this.startedAt = { no: op.no, at: Date.now() };
      this.closeResult();
    }
    if (op.t === 'refuse' && h?.refused?.seat === this.mySeat) {
      this.moved = null;
      toast(op.why || 'That move wasn’t allowed.');
    }
    if (op.t === 'void') { this.cancelAsk(); toast('The hand was cancelled: the dealing page went quiet. It’s dealt again.', 3.5); }
    // A snapshot after each hand keeps the log short
    if (op.t === 'rule' && op.over && this.room.isHost) setTimeout(() => { try { this.room.log.snapshot(this.net); } catch { /* next time */ } }, 1500);
    if (op.t === 'new') { this.resultFor = 0; this.closeResult(); }
    if (seatOf(this.net, this.pid) !== this.mySeat || this.viewerOf(this.pid) !== this.viewer) this.relayout();
    else this.rename();
    this.pump();
    this.dealerJobs();
    this.changed();
  }

  viewerOf(pid) {
    return this.net.screen === pid ? -1 : seatOf(this.net, pid);
  }

  /** Each seat's name: its player's, or its robot's */
  names() {
    return Array.from({ length: this.net.settings.players }, (_, s) => this.net.names[s] ?? robotFor(s).name);
  }

  colors() {
    return Array.from({ length: this.net.settings.players }, (_, s) => (this.net.owners[s] ? colorFor(this.net.owners[s]) : robotFor(s).look.body));
  }

  /** Another player sat down or left (or a robot took a seat): the names and colours on the plates and pillows follow */
  rename() {
    const names = this.names(), colors = this.colors();
    const key = JSON.stringify([names, colors]);
    if (key === this.namesKey) return;
    this.namesKey = key;
    if (this.ctl.seatNames) { this.ctl.seatNames({ names, colors, hand: this.viewer }); return; }
    const t = this.table;
    if (Array.isArray(this.ctl.names)) this.ctl.names = names;
    if (Array.isArray(this.ctl.colors)) this.ctl.colors = colors;
    names.forEach((name, s) => t.plates.set(s, { name: s === this.viewer ? `${name} (you)` : name, color: colors[s] }));
    t.pillows?.colour?.(Object.fromEntries(colors.map((c, s) => [t.seating.place(s), c])));
  }

  /** Everything drawn again: on opening, and whenever this page's seat changes */
  relayout() {
    const net = this.net;
    this.mySeat = seatOf(net, this.pid);
    const viewer = this.viewerOf(this.pid);
    const moved = viewer !== this.viewer;
    this.viewer = viewer;
    this.epoch++;
    this.cancelAsk();
    this.ctl.seatRoom({ n: net.settings.players, me: viewer >= 0 ? viewer : 0, hand: viewer, names: this.names(), colors: this.colors() });
    this.namesKey = JSON.stringify([this.names(), this.colors()]);
    // A new seat sees other cards: this page waits for its whole state from the dealing page
    if (moved && this.view && this.view.v !== viewer) this.view = null;
    if (this.view) this.ctl.lay(this.view.state);
    else this.table.reset();
    this.askWhole();
    this.changed();
  }

  // --- updates: what this page may see, sealed for it ---
  async onSealed(data, from) {
    if (!(data instanceof Uint8Array) || !from) return;
    const pub = this.room.retained('key', { player: from.pid });
    if (typeof pub !== 'string') return;
    const u = await unseal(await sharedKey(pub), data);
    if (!u || typeof u !== 'object') return;
    this.receive(u, from.pid);
  }

  receive(u, from) {
    if (!u || this.stopped) return;
    const x = { ...u, from };
    if (this.test) {
      this.test.received.push({ no: u.no, k: u.k, v: u.v, viewer: this.viewer, whole: !!u.state });
      if (this.test.received.length > 3000) this.test.received.splice(0, 1000);
    }
    this.inbox.set(key(x), x);
    this.pump();
  }

  /** Takes the updates that follow this page's state, in order, for the hand in play from its dealing page */
  pump() {
    const h = this.net.hand;
    if (!h || !this.ctl) return;
    const c = h.commits[0];
    for (const [k, u] of this.inbox) if (u.no < h.no || (u.no === h.no && (u.c !== c || u.from !== h.dealerPid) && !(h.voided && u.c !== c)) || u.v !== this.viewer) this.inbox.delete(k);
    const list = [...this.inbox.values()].filter((u) => u.c === c).sort((a, b) => a.k - b.k || (b.state ? 1 : 0) - (a.state ? 1 : 0));
    for (const u of list) {
      const v = this.view;
      const ours = v && v.c === u.c && v.v === u.v;
      if (u.state) {
        this.inbox.delete(key(u));
        if (ours && u.k <= v.k) continue;
        if (hashOf(u.state) !== u.hash) continue;
        this.view = { no: u.no, c: u.c, k: u.k, v: u.v, state: u.state };
        this.show(u.deal && !ours && h.k <= 1 ? 'deal' : 'whole', u, u.state);
        continue;
      }
      if (!ours) continue;
      if (u.k <= v.k) { this.inbox.delete(key(u)); continue; }
      if (u.k > v.k + 1) break;
      this.inbox.delete(key(u));
      const state = applyUpdate(this.game, v.state, u);
      if (!state) { this.askWhole(true); break; }
      this.view = { ...v, k: u.k, state };
      this.show('update', u, state);
    }
  }

  /** This page lacks its state for the hand in play (it joined, reloaded, sat down, or drifted): the dealing page sends it whole */
  askWhole(force = false) {
    const h = this.net.hand;
    if (!live(this.net) || h.k < 1) return;
    const v = this.view;
    const ours = v && v.c === h.commits[0] && v.v === this.viewer;
    if (!force && ours && v.k >= h.k) return;
    if (!force && ours && (!this.behindSince || Date.now() - this.behindSince < 1500)) return;
    const now = Date.now();
    if (now - (this.askedAt ?? 0) < WHOLE_EVERY) return;
    this.askedAt = now;
    if (h.dealerPid === this.pid) {
      if (this.ref?.no === h.no) this.receive(this.ref.whole(this.viewer), this.pid);
      return;
    }
    const to = this.room.members.filter((m) => m.pid === h.dealerPid).map((m) => m.id);
    if (to.length) this.room.send('catch', { no: h.no }, { to });
  }

  async onCatch(data, from) {
    const h = this.net.hand;
    if (!from || !h || h.dealerPid !== this.pid || this.ref?.no !== h.no || data?.no !== h.no) return;
    const pub = this.room.retained('key', { player: from.pid });
    if (typeof pub !== 'string') return;
    const bytes = await seal(await sharedKey(pub), this.ref.whole(this.viewerOf(from.pid)));
    this.room.send('upd', bytes, { to: from.id });
  }

  /**
   * Draws one update, after any still drawing. A page that's behind skips to now instead: updates that came while it was in the
   * background, a new deal while two wait, more than six waiting, one that waited LAG_MS, or a whole state.
   */
  show(kind, u, state) {
    const arrived = performance.now();
    const epoch = this.epoch;
    if (document.hidden) this.missed = true;
    if (!this.catching && (this.missed || this.queued > 6 || (kind === 'deal' && this.queued >= 2) || kind === 'whole')) this.beginCatchUp();
    this.queued++;
    this.chain = this.chain.then(async () => {
      if (this.stopped || epoch !== this.epoch) return;
      if (!this.catching && performance.now() - arrived > LAG_MS) this.beginCatchUp();
      if (this.catching) {
        if (this.queued === 1) this.catchUp();
        return;
      }
      if (kind === 'deal') {
        this.dealingDrawn = true;
        try { await this.ctl.dealShow(state); } finally { this.dealingDrawn = false; }
      } else {
        // The cards just named take their stand-ins' places, unseen
        for (const [a, b] of u.swaps ?? []) this.table.swapCards(a, b);
        await this.ctl.present(u.events ?? [], state);
      }
      this.drawn(u);
    }).catch((error) => console.warn('present', error)).finally(() => { this.queued--; this.tick(); });
  }

  /** Behind: what's moving ends at once, and the updates still waiting are skipped */
  beginCatchUp() {
    this.catching = true;
    if (this.ctl) this.ctl.fast = true;
    for (const g of GROUPS) finish(g);
    this.status();
  }

  /** The last of a catch-up: the table laid out from the state, as on joining */
  catchUp() {
    this.catchUps++;
    for (const g of GROUPS) resume(g);
    this.catching = false;
    this.missed = false;
    this.ctl.fast = this._fast;
    if (this.view) this.ctl.lay(this.view.state);
    this.drawn(this.view);
  }

  /** For the checks: the table against the state just drawn, and your own hand at each ruling */
  drawn(u) {
    if (!this.test || !u || !this.view) return;
    const problems = this.ctl.drawnProblems?.() ?? [];
    this.test.drawnChecks++;
    if (problems.length) this.test.bad.push({ no: this.view.no, k: this.view.k, problems: problems.slice(0, 4) });
    const c = this.view.c;
    if (this.viewer >= 0) this.test.mine.push({ c, no: this.view.no, k: this.view.k, seat: this.viewer, cards: this.game.holds(this.view.state, this.viewer).slice().sort((a, b) => a - b) });
    if (this.test.bad.length > 200) this.test.bad.splice(0, 100);
    if (this.test.mine.length > 3000) this.test.mine.splice(0, 1000);
  }

  // --- who deals ---
  /**
   * The page that deals the next hand: the table screen, if it's here; else the player who pressed Deal from my page, if they're here;
   * else the p3p2 host; else, while the host is away, the earliest page here. Pages may disagree for a moment as presence changes: the
   * room takes only the first `start` for a hand.
   */
  designated() {
    const here = (pid) => (pid ? this.room.members.find((m) => m.pid === pid && m.state === 'here') : null);
    const host = this.room.host;
    return here(this.net.screen) ?? here(this.net.dealer) ?? (host?.state === 'here' ? host : null) ?? this.room.members.find((m) => m.state === 'here') ?? host;
  }

  amDesignated() {
    return this.designated()?.id === this.room.self.id;
  }

  /** The page that deals: this hand's while a hand is in play, else the one that would deal the next */
  dealerPid() {
    if (live(this.net)) return this.net.hand.dealerPid;
    return this.designated()?.pid ?? null;
  }

  herePids() {
    return new Set(this.room.members.filter((m) => m.state === 'here').map((m) => m.pid));
  }

  /** 'here', 'away' or 'lost' for a player's page, or null when it isn't in the room */
  presence(pid) {
    const ms = this.room.members.filter((m) => m.pid === pid);
    if (!ms.length) return null;
    return ms.some((m) => m.state === 'here') ? 'here' : ms.some((m) => m.state === 'away') ? 'away' : 'lost';
  }

  /** How the status line names a page: "your page", "the table screen", "Ada’s page" */
  pageLabel(pid) {
    if (pid === this.pid) return this.net.screen === this.pid ? 'this screen' : 'your page';
    if (pid === this.net.screen) return 'the table screen';
    const seat = seatOf(this.net, pid);
    const name = seat >= 0 ? this.net.names[seat] : this.room.members.find((m) => m.pid === pid)?.name;
    return `${name ?? 'another player'}’s page`;
  }

  // --- the dealing page ---
  saveRef() {
    try { sessionStorage.setItem(DEAL_STORE, JSON.stringify({ server: this.room.server, room: this.room.name, ref: this.ref })); } catch { /* a reload can't carry on */ }
  }

  restoreRef() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(DEAL_STORE));
      if (saved?.server === this.room.server && saved?.room === this.room.name && saved.ref) this.ref = Referee.from(this.game, saved.ref, this.rng);
    } catch { this.ref = null; }
  }

  submit(op, once) {
    if (once) {
      if (this.sent.has(once)) return false;
      this.sent.add(once);
      if (this.sent.size > 400) this.sent = new Set([...this.sent].slice(-200));
    }
    return this.room.log.submit(op);
  }

  /** The dealing page's jobs, after every op and tick: deal, rule, log a ruling again that was lost, play robots */
  dealerJobs() {
    if (!this.ready || this.stopped) return;
    const net = this.net, h = net.hand, now = this.room.now();
    if (!live(net)) {
      if (!this.amDesignated() || this.queued || !canDeal(net) || now < nextHandAt(net, this.herePids())) return;
      const no = nextNo(net);
      if (!this.ref || this.ref.no !== no || this.ref.k > 0) {
        this.ref = Referee.deal(this.game, { options: this.options(), dealer: net.match.dealer, rng: this.rng, no });
        this.saveRef();
      }
      this.submit({ t: 'start', no, commits: this.ref.commits }, `start${no}:${this.ref.commits[0]}`);
      return;
    }
    if (h.dealerPid !== this.pid || this.ref?.no !== h.no) return;
    const ref = this.ref;
    if (h.k === 0 && ref.k === 0) { this.publish(ref.first()); return; }
    if (ref.k > h.k) {
      // A ruling the log hasn't got (lost on its way, or this page reloaded): again
      if (now - (this.publishedAt ?? 0) > 3000) {
        const p = ref.publics[h.k + 1];
        this.publishedAt = now;
        if (p) this.room.log.submit({ t: 'rule', no: h.no, k: h.k + 1, ...p });
      }
      return;
    }
    if (ref.k < h.k) return;
    if (h.pending) {
      const once = `ruled${h.no}:${h.k}:${h.pending.ts}`;
      if (this.sent.has(once)) return;
      this.sent.add(once);
      const res = ref.rule(h.pending.m, { ts: h.pending.ts, start: h.dealTs });
      if (res.error) { this.room.log.submit({ t: 'refuse', no: h.no, k: h.k, why: res.error }); return; }
      this.publish(res);
      return;
    }
    this.robotJobs(now);
  }

  publish(r) {
    const h = this.net.hand;
    this.publishedAt = this.room.now();
    // Saved first: a reload carries on from this ruling, which the log is about to have
    this.saveRef();
    this.room.log.submit({ t: 'rule', no: h.no, k: this.ref.k, ...r.public });
    this.sendUpdates(r.updates);
    if (this.test) {
      const full = this.ref.full;
      this.test.dealt.push({ c: this.ref.commits[0], no: h.no, k: this.ref.k, hands: Array.from({ length: this.net.settings.players }, (_, s) => this.game.holds(full, s).slice().sort((a, b) => a - b)) });
      // Mid-hand: the salts of cards no ruling of this hand has shown yet (at the deal, and every fifth ruling). No page may have one
      // by the time it has this ruling. Only from a page that dealt the hand from its start, so it knows every card shown so far.
      if (this.ref.k === 1) this.test.everShown = { c: this.ref.commits[0], k: 0, pos: new Set() };
      const seen = this.test.everShown;
      // Every ruling of the deal, in order, from this page (else it may not know a card shown by another page's ruling)
      if (seen && (seen.c !== this.ref.commits[0] || seen.k !== this.ref.k - 1)) this.test.everShown = null;
      else if (seen) {
        seen.k = this.ref.k;
        for (const x of r.public.shown ?? []) seen.pos.add(x[0]);
        if (!r.public.over && (this.ref.k === 1 || this.ref.k % 5 === 0)) {
          const salts = this.ref.deck.map((c, pos) => (seen.pos.has(pos) ? null : this.ref.salts[pos])).filter(Boolean).slice(0, 8);
          if (salts.length) this.test.hiddenAt.push({ no: h.no, k: this.ref.k, salts });
          if (this.test.hiddenAt.length > 400) this.test.hiddenAt.splice(0, 100);
        }
      }
      if (r.public.over) {
        // The salts of cards never shown: no page may ever receive one
        const opened = new Set(Object.values(this.ref.publics).flatMap((p) => p.shown.map((x) => x[0])));
        const shownAll = new Set(this.game.faceUp(full));
        this.test.secret.push({ no: h.no, salts: this.ref.deck.map((c, pos) => (shownAll.has(c) || opened.has(pos) ? null : this.ref.salts[pos])).filter(Boolean).slice(0, 12) });
      }
      if (this.test.dealt.length > 3000) this.test.dealt.splice(0, 1000);
    }
  }

  /** Each page its update, sealed for it; this page's own at once */
  sendUpdates(updates) {
    const mine = updates.get(this.viewer) ?? updates.get(-1);
    this.receive(mine, this.pid);
    const net = this.net;
    this.sending = this.sending.then(async () => {
      const parts = [];
      for (const m of this.room.members) {
        if (m.pid === this.pid) continue;
        const pub = this.room.retained('key', { player: m.pid });
        if (typeof pub !== 'string') continue;
        const v = net.screen === m.pid ? -1 : seatOf(net, m.pid);
        const u = updates.get(v) ?? updates.get(-1);
        parts.push([m, await seal(await sharedKey(pub), u)]);
      }
      if (parts.length) this.room.sendEach('upd', parts);
    }).catch((error) => console.warn('send', error));
  }

  /** An open phase: the table's own move (closing Shengji's deal) or a robot's, when the game (ROOM.openMove) says one is due */
  openJobs(now) {
    const h = this.net.hand;
    if (!this.game.openMove) return;
    const robots = Array.from({ length: this.net.settings.players }, (_, s) => s).filter((s) => this.net.owners[s] === undefined);
    let m = null;
    try { m = this.game.openMove(this.ref.full, { now, start: h.dealTs, robots, persona: robotFor }); } catch (error) { console.warn('open', error); }
    if (!m) return;
    const seat = Number.isInteger(m.seat) && m.seat >= 0 ? m.seat : -1;
    // Once per two seconds: a move the referee refused (a clock a little ahead) goes again
    this.submit({ t: 'move', no: h.no, k: h.k, seat, m }, `open${h.no}:${h.k}:${seat}:${JSON.stringify(m)}:${Math.floor(now / 2000)}`);
  }

  /** The seat to move, when this page plays it: a robot's, or a player's whose clock ran out, who is away, or whom a robot plays for */
  robotJobs(now) {
    const net = this.net, h = net.hand, s = h.turn;
    if (h.open) { this.openJobs(now); return; }
    if (s < 0) return;
    const owner = net.owners[s];
    if (owner !== undefined) {
      const total = net.settings.seconds * 1000;
      const out = total > 0 && now >= h.turnTs + total;
      const away = this.presence(owner) !== 'here' && now >= h.turnTs + AWAY_GRACE;
      const auto = !!h.auto?.[s];
      if (!out && !away && !(auto && now >= h.turnTs + AUTO_WAIT)) return;
    }
    // (Keys carry the deal's first commitment: a new match counts its hands from 1 again, and a voided hand is dealt again as the same no)
    const once = `robot${h.no}:${h.k}:${h.commits[0]}`;
    if (this.sent.has(once)) return;
    this.sent.add(once);
    this.robotMove(s);
  }

  async robotMove(seat) {
    const h = this.net.hand;
    const no = h.no, k = h.k;
    let move = null;
    try {
      move = await this.ctl.decideFor(seat, this.ref.view(seat), { persona: robotFor(seat) });
    } catch (error) { console.warn('robot', error); }
    const now = this.net.hand;
    if (this.stopped || !now || now.no !== no || now.k !== k || now.pending || now.turn !== seat || this.ref?.no !== no) return;
    const legal = this.game.legal(this.ref.full, seat);
    // A game whose legal() is a spread, not every move (Shengji's throws and burials), says itself whether the robot's move is good
    const fine = move && this.game.valid ? this.game.valid(this.ref.full, { ...move, seat }) : false;
    const m = (fine ? { ...move, seat } : null) ?? matchMove(legal, move) ?? legal[0];
    if (m) this.room.log.submit({ t: 'move', no, k, seat, m });
  }

  // --- you ---
  async myTurn() {
    const h = this.net.hand;
    if (this.asking?.no === h.no && this.asking.k === h.k) return;
    if (this.moved?.no === h.no && this.moved.k === h.k && Date.now() - this.moved.at < 6000) return;
    const ask = { no: h.no, k: h.k };
    this.asking = ask;
    let move = null;
    try { move = await this.ctl.ask(this.view.state); } catch { move = null; }
    if (this.asking !== ask) return;
    this.asking = null;
    if (!move || this.stopped) return;
    this.moved = { no: ask.no, k: ask.k, at: Date.now() };
    this.room.log.submit({ t: 'move', no: ask.no, k: ask.k, seat: this.mySeat, m: move });
  }

  cancelAsk() {
    if (!this.asking) return;
    this.asking = null;
    this.ctl?.cancelAsk();
  }

  // --- the hand's end ---
  closeResult() {
    this.app.closeResult?.();
  }

  showHandResult() {
    const net = this.net, h = net.hand, me = this.mySeat;
    const matchOver = net.match.over;
    const canReady = me >= 0 && !matchOver;
    const next = canReady ? 'Next hand' : matchOver ? 'See the result' : 'Close';
    const args = { state: this.view.state, scores: h.scores ?? [], totals: net.match.totals, names: this.names(), me, matchOver, next };
    const shown = this.ctl.resultCard ? this.ctl.resultCard(args) : showResult(this.app, {
      title: `Hand ${h.no}`, rows: args.names.map((n, s) => [n, `${args.scores[s] >= 0 ? '+' : ''}${args.scores[s] ?? 0} · ${args.totals[s]}`]), next
    });
    const no = h.no;
    shown.then((what) => {
      if (what !== 'next' || this.stopped) return;
      if (canReady) this.sendReady(no);
      if (matchOver) this.showMatchResult();
      this.changed();
    });
  }

  showMatchResult() {
    const m = this.net.match, names = this.names();
    const own = this.ctl?.matchCard?.({ match: m, names, me: this.mySeat });
    const won = own ? own.won : m.winner === this.mySeat;
    this.app.sound.play(won ? 'win' : 'lose');
    const canNew = this.mySeat >= 0 || this.net.screen === this.pid;
    showResult(this.app, {
      title: own?.title ?? (won ? 'You won the match!' : `${names[m.winner] ?? 'Someone'} won the match`),
      sub: own?.sub ?? `After ${m.hands.length} hands.`,
      rows: own?.rows ?? m.totals.map((x, i) => [names[i] ?? `Seat ${i + 1}`, String(x), i === m.winner ? 'plus' : '']),
      next: canNew ? 'New match' : 'Close'
    }).then((what) => { if (what === 'next' && canNew && this.net.match.over) this.submit({ t: 'new' }, `new${m.hands.length}:${this.net.seq}`); });
  }

  sendReady(no) {
    const h = this.net.hand;
    if (this.stopped || this.mySeat < 0 || h?.no !== no || (!h.over && !h.voided) || h.ready.includes(this.mySeat)) return;
    this.submit({ t: 'ready', no, seat: this.mySeat }, `ready${no}:${h.commits[0]}`);
  }

  // --- often ---
  changed() {
    if (!this.ready || this.stopped) return;
    const net = this.net, h = net.hand;
    const dealer = this.dealerPid();
    const tags = Array.from({ length: net.settings.players }, (_, s) => {
      const pid = net.owners[s];
      if (live(net) && h.auto?.[s]) return 'robot playing';
      if (pid && this.presence(pid) !== 'here') return this.presence(pid) === 'away' ? 'away' : this.presence(pid) ? 'connection lost' : 'gone';
      if (pid && pid === dealer) return 'deals';
      return '';
    });
    this.ctl.plates?.({ tags, acting: live(net) ? h.turn : -1 });
    this.tick();
  }

  tick() {
    if (!this.ready || this.stopped) return;
    const net = this.net, h = net.hand, v = this.view, now = this.room.now();
    const isLive = live(net);
    const behind = isLive && h.k >= 1 && (!v || v.c !== h.commits[0] || v.v !== this.viewer || v.k < h.k);
    if (behind) this.behindSince ??= Date.now(); else this.behindSince = null;
    if (behind) this.askWhole();
    this.status();
    // Your turn, once your page has drawn the ruling before it
    // (In an open phase every seat may move: each seated page is asked)
    const mine = isLive && this.mySeat >= 0 && this.viewer === this.mySeat && (h.turn === this.mySeat || !!h.open) && !h.pending && !behind && !this.queued && !this.catching;
    if (mine) this.myTurn();
    else if (this.asking && !(isLive && (h.turn === this.mySeat || !!h.open) && h.no === this.asking.no && h.k === this.asking.k && !h.pending)) this.cancelAsk();
    // The hand's result, once this page has drawn its end
    if (h?.over && !this.queued && !this.catching && v?.c === h.commits[0] && this.game.over(v.state) && this.resultFor !== h.no) {
      this.resultFor = h.no;
      this.showHandResult();
    }
    // A dealing page gone quiet, or a clock long run out that it didn't play: anyone at the table may cancel the hand
    if (isLive && h.dealerPid !== this.pid && (this.mySeat >= 0 || net.screen === this.pid)) {
      const quiet = waitingOnDealer(net) && now >= h.lastTs + VOID_MS + 300;
      const clock = net.settings.seconds > 0 && h.turn >= 0 && now >= h.turnTs + net.settings.seconds * 1000 + VOID_MS + 300;
      if (quiet || clock) this.submit({ t: 'void', no: h.no }, `void${h.no}:${h.lastTs}`);
    }
    this.controls();
    this.dealerJobs();
  }

  /** The status line, recomputed on every change and tick; a screen reader hears it when who or what changes */
  status() {
    if (!this.ready || this.stopped) return;
    const pid = this.dealerPid();
    const h = this.net.hand, v = this.view;
    const line = statusLine({
      net: this.net, me: this.mySeat, screen: this.net.screen === this.pid, name: (s) => this.names()[s] ?? `Seat ${s + 1}`,
      presence: (p) => this.presence(p), dealer: pid ? { pid, label: this.pageLabel(pid) } : null, now: this.room.now(),
      connected: this.room.status !== 'reconnecting', catching: this.catching, dealing: this.dealingDrawn,
      behind: live(this.net) && h.k >= 1 && (!v || v.c !== h.commits[0] || v.k < h.k), verb: this.mod.verb, openText: this.mod.openText
    });
    this.statusText = line.text;
    this.app.actions.setStatus(line.text, { screen: this.net.screen === this.pid });
    if (line.key !== this.statusKey) {
      const first = this.statusKey === undefined;
      this.statusKey = line.key;
      if (!first) announce(line.text);
    }
  }

  /** The buttons between hands: Deal, Take a seat, Leave seat. Being the table screen and dealing from your page are in the pause menu */
  controls() {
    const a = this.app.actions;
    if (a.mode === 'turn' || this.asking) return;
    const net = this.net;
    const free = this.freeSeat() >= 0;
    const buttons = [];
    if (!live(net)) {
      if (this.net.screen === this.pid) {
        if (!net.running) buttons.push({ id: 'go', label: 'Deal', kind: 'primary' });
        if (free) buttons.push({ id: 'sit', label: 'Take a seat', kind: 'ghost' });
      } else if (this.mySeat < 0) {
        if (free) buttons.push({ id: 'sit', label: 'Take a seat', kind: 'primary' });
      } else if (!net.running) {
        buttons.push({ id: 'go', label: 'Deal', sub: canDeal({ ...net, running: true }) ? 'when everyone’s in' : 'waiting for players', kind: 'primary', disabled: !canDeal({ ...net, running: true }) });
        buttons.push({ id: 'leave-seat', label: 'Leave seat', kind: 'ghost' });
      }
    } else if (this.mySeat < 0 && free && this.net.screen !== this.pid) {
      buttons.push({ id: 'sit', label: 'Take a seat', sub: 'from the next turn', kind: 'ghost' });
    }
    const key = buttons.map((b) => `${b.id}:${b.disabled}`).join('|');
    if (key === this.controlsKey && (a.mode === 'buttons') === buttons.length > 0) return;
    this.controlsKey = key;
    if (!buttons.length) { if (a.mode === 'buttons') a.hide(); return; }
    a.ask(buttons, { mode: 'buttons' }).then((id) => {
      this.controlsKey = null;
      if (id === 'go') this.room.log.submit({ t: 'go' });
      else if (id === 'sit') this.sit();
      else if (id === 'leave-seat' && this.mySeat >= 0) this.room.log.submit({ t: 'leave', seat: this.mySeat });
    });
  }

  freeSeat() {
    for (let s = 0; s < this.net.settings.players; s++) if (this.net.owners[s] === undefined) return s;
    return -1;
  }

  /** Sit in the first empty seat (a robot's, mid-hand: you take over from its next turn). The table screen that sits stops being the table. */
  sit() {
    const seat = this.freeSeat();
    if (seat < 0 || this.mySeat >= 0) return;
    this.room.log.submit({ t: 'seat', seat, name: this.room.self.name });
  }

  canDealHere() {
    if (this.mySeat < 0 && this.net.screen !== this.pid) return false;
    return !this.amDesignated() && this.net.dealer !== this.pid;
  }

  dealHere() {
    if (!this.canDealHere()) return;
    this.room.log.submit({ t: 'dealer' });
    toast('Your page deals from the next hand. The game never shows you the cards it holds, though your browser’s developer tools could.', 5);
  }

  /** The pause menu's room items: [label, action, note, data-go] */
  pauseItems() {
    const items = [];
    const free = this.freeSeat() >= 0;
    if (this.canDealHere()) items.push(['Deal from my page', () => this.dealHere(), 'Your page holds the cards for each hand: the game never shows them, though your browser’s developer tools could.', 'deal-here']);
    if (this.mySeat < 0 && free) items.push(['Take a seat', () => this.sit(), this.net.screen === this.pid ? 'This screen stops being the table.' : 'From the next turn.', 'sit']);
    if (this.mySeat >= 0) items.push(['Leave the seat', () => this.room.log.submit({ t: 'leave', seat: this.mySeat }), 'A robot plays it to the end of the hand.', 'leave-seat']);
    if (this.mySeat < 0 && !this.net.screen) {
      items.push(['This screen is the table', () => this.room.log.submit({ t: 'screen' }),
        'For a TV or tablet everyone can see: it deals every hand and doesn’t play. Nobody needs one: whoever opened the room deals while they play.', 'screen']);
    }
    if (this.net.running && !this.net.match.over) items.push(['Stop after this hand', () => this.room.log.submit({ t: 'stop' }), null, 'stop']);
    return items;
  }

  pauseSub() {
    return 'The table carries on while you’re here.';
  }

  closed(reason) {
    if (this.stopped) return;
    toast(reason === 'kicked' ? 'You were removed from the room.' : reason === 'ended' ? 'The room was closed.' : reason === 'replaced' ? 'The room is open in another tab.' : 'You left the room.');
    this.app.leaveTable();
  }

  pause() {}
  resume() {}

  /** Leaving: your seat goes back, and the room is left */
  leave() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    if (this.ready && this.mySeat >= 0) this.room.log.submit({ t: 'leave', seat: this.mySeat });
    for (const off of this.offs) off?.();
    this.cancelAsk();
    this.app.actions.setStatus(null);
    this.app.actions.hide();
    this.ctl?.leave();
    // The table as offline: you at the bottom, your cards in your hand
    this.table.setSeats(this.table.seating.n, { me: 0, hand: 0 });
    try { this.room.leave(); } catch { /* already gone */ }
    this.done?.();
  }

  // --- for the shell ---
  onTableTap(x, y) { return this.ctl?.onTableTap?.(x, y) ?? false; }
  advice() { return this.net.settings.hints && this.asking ? this.ctl?.advice?.() ?? null : null; }
  avoidRects() { return this.ctl?.avoidRects?.() ?? []; }
  refreshDim() { this.ctl?.refreshDim?.(); }
  tablePoint(c) { return this.ctl?.tablePoint?.(c) ?? null; }

  sheet() {
    const m = this.net.match, names = this.names();
    const own = this.ctl?.roomSheet?.({ match: m, names });
    if (own) return own;
    return {
      title: 'Score sheet', sub: m.target ? `First to ${m.target} wins` : '',
      body: sheetBox({ columns: names, rows: m.hands.map((x, i) => [`Hand ${i + 1}`, ...x.scores.map((s) => (s ? `+${s}` : '·'))]), totals: m.totals })
    };
  }

  /** For the play scripts: the public table, this page's own view, and nothing it may not see */
  visible() {
    const net = this.net, h = net.hand, v = this.view;
    return {
      mode: 'room', me: this.mySeat, viewer: this.viewer, screen: net.screen === this.pid, running: net.running, dealer: this.amDesignated(),
      dealing: !!h && h.dealerPid === this.pid && live(net), queued: this.queued, catching: this.catching, status: this.statusText ?? null,
      connection: this.room.status, nextAt: nextHandAt(net, this.herePids()) - this.room.now(), startedAt: this.startedAt ?? null,
      names: this.names(), owners: Object.keys(net.owners).map(Number), seq: net.seq, catchUps: this.catchUps,
      hand: h ? { no: h.no, k: h.k, turn: h.turn, over: h.over, voided: h.voided, pending: !!h.pending, open: !!h.open, auto: { ...h.auto }, ready: h.ready.slice() } : null,
      view: v ? { no: v.no, c: v.c, k: v.k, v: v.v, hash: hashOf(v.state), turn: this.game.turn(v.state), mine: this.viewer >= 0 ? this.game.holds(v.state, this.viewer).slice() : null } : null,
      asking: !!this.asking, totals: net.match.totals.slice(), matchOver: net.match.over, hands: net.match.hands.length, matches: net.matches ?? 1,
      waitingFor: waitingFor(net, this.herePids()),
      game: this.ctl?.visible?.() ?? null
    };
  }

  /** For the play scripts: what this page recorded since the last call (updates received, its hand at each ruling, what it dealt) */
  takeTest() {
    if (!this.test) return null;
    const t = this.test;
    const out = { received: t.received.splice(0), mine: t.mine.splice(0), dealt: t.dealt.splice(0), secret: t.secret.splice(0), hiddenAt: t.hiddenAt.splice(0), bad: t.bad.splice(0), drawnChecks: t.drawnChecks };
    return out;
  }
}
