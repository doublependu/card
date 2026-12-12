// The property tests every game's room.js must pass (shared/src/net/mask.js), over many random hands played by random legal moves:
//   - your choices are the same: on the seat to move, legal(masked, seat) equals legal(full, seat), so a page offers exactly the moves
//     the dealing page will accept;
//   - nothing leaks: renaming the cards a viewer can't see (within each group it can't tell apart) leaves its masked state unchanged, and
//     leaves each update it's sent unchanged too (the cards renamed are those it can't see after the update, among those it couldn't
//     before, or among those put back face down together); what an update shows everyone is only what lies face up (`faceUp`); and what
//     it shows a seat beyond that is only cards in that seat's own hand (`holds`); and a masked state names a card as itself only if it
//     lies face up or in the viewer's hand (every other id in it is a stand-in);
//   - each page keeps up: a viewer's masked state, rebuilt from the start by its updates alone (swaps, then the change), is the dealing
//     page's at every step.
// Used by each game's tests: `roomProperties(ROOM, { hands, options })` returns a list of problems.
import { Aliases } from '../src/net/alias.js';
import { startViews, maskUpdate, applyUpdate, mapCards, viewersOf } from '../src/net/mask.js';
import { same } from '../src/net/diff.js';
import { seededRng, shuffle, randomInt } from '../src/rules/deck.js';

const pack = (c) => (c >= 54 ? 1 : 0);

/** A random one-to-one renaming of cards within each group (cards a viewer can't tell apart): c → f(c) */
function renaming(groups, rng) {
  const f = new Map();
  for (const list of groups) {
    const to = shuffle(list.slice(), rng);
    list.forEach((c, k) => f.set(c, to[k]));
  }
  return (c) => f.get(c) ?? c;
}

/** Every card id in `value`'s card places, history aside */
function cardsIn(value, keys, history) {
  const out = [];
  const walk = (node, cardy) => {
    if (Array.isArray(node)) for (const n of node) walk(n, cardy);
    else if (node && typeof node === 'object') { for (const [k, x] of Object.entries(node)) if (!history?.has(k)) walk(x, keys.has(k) || (cardy && /^\d+$/.test(k))); }
    else if (cardy && Number.isInteger(node)) out.push(node);
  };
  walk(value, false);
  return out;
}

export function roomProperties(game, { hands = 40, options = {}, seed = 'props', leakEvery = 3, maxMoves = 400 } = {}) {
  const problems = [];
  const bad = (text) => { if (problems.length < 12) problems.push(text); };
  for (let h = 0; h < hands; h++) {
    const rng = seededRng(`${seed}-${h}`);
    const pick = seededRng(`${seed}-moves-${h}`);
    const deck = shuffle(game.cards(options), rng);
    let full = game.create(options, rng, { deck, dealer: h % (options.players ?? 4) });
    const aliases = new Aliases(seededRng(`${seed}-aliases-${h}`));
    const pages = startViews(game, full, aliases);
    const viewers = viewersOf(full.n);
    for (let step = 0; step < maxMoves && !game.over(full); step++) {
      // In an open phase (game.open: Shengji's deal) every seat may move, and the table (game.tableMoves)
      const open = !!game.open?.(full);
      const seat = game.turn(full);
      const movers = open ? Array.from({ length: full.n }, (_, s) => s) : [seat];
      const where = `hand ${h}, move ${step}`;
      // Your choices are the same
      for (const s of movers) {
        const mine = game.mask(full, s, aliases);
        if (!same(game.legal(mine, s), game.legal(full, s))) bad(`${where}: seat ${s}'s legal moves differ on its page`);
      }
      // Nothing leaks: the state
      if (step % leakEvery === 0) {
        const up = game.faceUp(full);
        for (const v of viewers) {
          const may = new Set([...up, ...(v >= 0 ? game.holds(full, v) : []), ...aliases.view(v).to.values()]);
          const named = cardsIn(game.mask(full, v, aliases), game.cardKeys, game.historyKeys).filter((c) => !may.has(c));
          if (named.length) bad(`${where}: viewer ${v}'s masked state names ${named.slice(0, 4).join(', ')}, which it can't see`);
          const f = renaming(aliases.groups(v), seededRng(`${seed}-rename-${h}-${step}-${v}`));
          const other = mapCards(full, f, game.cardKeys, game.historyKeys);
          if (!same(game.mask(other, v, aliases.renamed(f)), game.mask(full, v, aliases))) bad(`${where}: viewer ${v}'s masked state shows a card it can't see`);
        }
      }
      const moves = open ? [...movers.flatMap((s) => game.legal(full, s)), ...(game.tableMoves?.(full) ?? [])] : game.legal(full, seat);
      if (!moves.length) { bad(`${where}: no move to make`); break; }
      const move = moves[randomInt(pick, moves.length)];
      const before = Aliases.from(aliases.toJSON(), null);
      const res = game.apply(full, move, rng);
      if (res.error) { bad(`${where}: a legal move refused (${res.error})`); break; }
      full = res.state;
      let shownAll = new Set();
      for (const v of viewers) {
        // Nothing leaks: the update, against the same deal with the cards v never sees in it renamed
        if (step % leakEvery === 0) {
          const probe = Aliases.from(before.toJSON(), seededRng(`${seed}-hide-${h}-${step}`));
          const done = maskUpdate(game, full, res.events, v, probe, pages.get(v));
          const f = renaming(probe.groups(v), seededRng(`${seed}-rename2-${h}-${step}-${v}`));
          const twin = Aliases.from(before.toJSON(), seededRng(`${seed}-hide-${h}-${step}`)).renamed(f, seededRng(`${seed}-hide-${h}-${step}`));
          const other = maskUpdate(game, mapCards(full, f, game.cardKeys, game.historyKeys), mapCards(res.events, f, game.cardKeys), v, twin, pages.get(v));
          const strip = (u) => ({ swaps: u.swaps, shown: u.shown, events: u.events, state: u.state });
          if (!same(strip(done), strip(other))) bad(`${where}: viewer ${v}'s update shows a card it can't see`);
        }
        // Each page keeps up
        const u = maskUpdate(game, full, res.events, v, aliases, pages.get(v));
        if (v === -1) {
          shownAll = new Set(u.shown);
          const up = new Set(game.faceUp(full));
          const extra = u.shown.filter((c) => !up.has(c));
          if (extra.length) bad(`${where}: everyone is shown ${extra.join(', ')}, which doesn't lie face up`);
        } else {
          const own = new Set(game.holds(full, v));
          const extra = u.shown.filter((c) => !shownAll.has(c) && !own.has(c));
          if (extra.length) bad(`${where}: seat ${v} is shown ${extra.join(', ')}, which isn't shown to everyone or in its hand`);
        }
        const next = applyUpdate(game, pages.get(v), u);
        if (!next || !same(next, u.state)) { bad(`${where}: viewer ${v}'s page doesn't rebuild the dealing page's state`); pages.set(v, u.state); } else pages.set(v, next);
      }
    }
  }
  return problems;
}
