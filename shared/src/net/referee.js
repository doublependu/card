// The dealing page's side of a hand: it shuffles (with the page's crypto rng), commits to every card's place, deals with the game's own
// rules, rules on each move over the full state, and masks what each viewer may see (mask.js). Each ruling gives the public part to log
// (the events as a page without a seat is told them, and every card it shows with its deck place and salt) and one update per viewer, to
// seal and send. Each update names its hand (`no`), its deal (`c`, the first commitment: a hand cancelled and dealt again keeps its
// number), its ruling (`k`) and its viewer (`v`). No p3p2 here: room-page.js does the sending, so the tests run this in Node.

import { Aliases } from './alias.js';
import { startViews, maskUpdate, viewersOf } from './mask.js';
import { commitDeck } from './commit.js';
import { hashOf } from './diff.js';
import { shuffle } from '../rules/deck.js';

export class Referee {
  /** A new hand: `options` the game's (the room's rules and seat count), `dealer` the seat that deals at the table */
  static deal(game, { options, dealer, rng, no }) {
    const r = new Referee(game, rng);
    r.no = no;
    r.deck = shuffle(game.cards(options), rng);
    r.full = game.create(options, rng, { deck: r.deck, dealer });
    const { salts, commits } = commitDeck(r.deck);
    r.salts = salts;
    r.commits = commits;
    r.aliases = new Aliases(rng);
    r.last = startViews(game, r.full, r.aliases);
    r.k = 0;
    r.publics = {};
    r.c = r.commits[0];
    return r;
  }

  constructor(game, rng) {
    this.game = game;
    this.rng = rng;
  }

  /** [deck place, card, salt] for each card */
  opened(cards) {
    return cards.map((c) => { const pos = this.deck.indexOf(c); return [pos, c, this.salts[pos]]; });
  }

  /** The deal's ruling (k 1): what lies face up, the first to move, and each viewer's masked state in full */
  first() {
    const g = this.game, full = this.full;
    this.k = 1;
    const updates = new Map();
    for (const v of viewersOf(full.n)) {
      const state = this.last.get(v);
      updates.set(v, { no: this.no, c: this.c, k: 1, v, deal: true, state, hash: hashOf(state) });
    }
    // A hand can end at the deal (Blackjack: the dealer's blackjack): then the deal's ruling is the last, with the scores
    const over = !!g.over(full);
    return this.keep({ public: { ev: [{ type: 'deal' }], shown: this.opened(g.faceUp(full)), turn: g.turn(full), over, scores: over ? g.scores(full) : null, ...this.result(over), ...this.open(over) }, updates });
  }

  /** A ruling on `move`: { error } or { public, updates, events }. ctx: { ts (the move's server time), start (the deal's) } for a game whose
   * rules depend on the room's clock (Shengji's declarations: a card counts once it has been dealt) */
  rule(move, ctx = {}) {
    const g = this.game;
    const res = g.apply(this.full, move, this.rng, ctx);
    if (res.error) return { error: res.error };
    this.full = res.state;
    this.k++;
    const updates = new Map();
    let pub = null;
    for (const v of viewersOf(this.full.n)) {
      const u = maskUpdate(g, this.full, res.events, v, this.aliases, this.last.get(v));
      this.last.set(v, u.state);
      updates.set(v, { no: this.no, c: this.c, k: this.k, v, swaps: u.swaps, events: u.events, ops: u.ops, hash: u.hash });
      if (v === -1) pub = { ev: u.events, shown: this.opened(u.shown) };
    }
    const over = g.over(this.full);
    return this.keep({
      events: res.events, updates,
      public: { ...pub, turn: g.turn(this.full), over, scores: over ? g.scores(this.full) : null, ...this.result(over), ...this.open(over) }
    });
  }

  /** An open phase follows (ROOM.open: Shengji's deal, when anyone may declare), if the game has them */
  open(over) {
    return !over && this.game.open?.(this.full) ? { open: true } : {};
  }

  /** At the end, the game's own record of the hand for its match (ROOM.result: bridge's contract and tricks), if it keeps one */
  result(over) {
    return over && this.game.result ? { result: this.game.result(this.full) } : {};
  }

  /** The last few rulings' public parts, by k, to log again if one was lost on its way */
  keep(r) {
    this.publics[this.k] = r.public;
    delete this.publics[this.k - 4];
    return r;
  }

  /** A viewer's whole masked state, for a page that joined, reloaded or fell behind */
  whole(v) {
    const state = this.last.get(v) ?? this.last.get(-1);
    return { no: this.no, c: this.c, k: this.k, v: this.last.has(v) ? v : -1, whole: true, state, hash: hashOf(state) };
  }

  /** What a robot in `seat` sees */
  view(seat) {
    return this.game.view(this.full, seat);
  }

  toJSON() {
    return { no: this.no, deck: this.deck, salts: this.salts, commits: this.commits, full: this.full, aliases: this.aliases.toJSON(), last: [...this.last], k: this.k, publics: this.publics };
  }

  /** Back from storage (the dealing page reloaded mid-hand) */
  static from(game, json, rng) {
    const r = new Referee(game, rng);
    Object.assign(r, { no: json.no, deck: json.deck, salts: json.salts, commits: json.commits, full: json.full, k: json.k, publics: json.publics ?? {}, c: json.commits[0] });
    r.aliases = Aliases.from(json.aliases, rng);
    r.last = new Map(json.last);
    return r;
  }
}
