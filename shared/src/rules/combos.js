// Combination search, shared by the climbing games' rules, robots, hints and Play-button labels. Pure: runs in Node.
//
// Every function here works on card ids and takes a `key(card)` giving the card's rank in the game's own order (or -1 for cards that can
// never be part of the group, such as jokers in a straight). Wild cards are passed separately and fill gaps.

/** Every k-element subset of arr, in order */
export function* choose(arr, k, start = 0, prefix = []) {
  if (prefix.length === k) { yield prefix.slice(); return; }
  for (let i = start; i <= arr.length - (k - prefix.length); i++) {
    prefix.push(arr[i]);
    yield* choose(arr, k, i + 1, prefix);
    prefix.pop();
  }
}

/** Cards grouped by key: Map(key → cards), keys ascending */
export function groupBy(cards, key) {
  const m = new Map();
  for (const c of cards) {
    const k = key(c);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return new Map([...m.entries()].sort((a, b) => a[0] - b[0]));
}

/** How many cards of each key: Map(key → count) */
export const countBy = (cards, key) => new Map([...groupBy(cards, key)].map(([k, v]) => [k, v.length]));

/**
 * Groups of k cards of one rank. With `wilds`, a rank short of k is filled from them (naturals first; never all wild unless `allWild`).
 * `all`: every choice of suits for each rank (Big Two's pairs compare by suit); otherwise one group per rank, using the lowest-sorted
 * naturals (`order` sorts within a rank, default by id).
 * Returns [{ key, cards, wilds: number }].
 */
export function sameRank(cards, k, { key, wilds = [], all = false, order = (a, b) => a - b, allWild = false } = {}) {
  const out = [];
  for (const [rank, group] of groupBy(cards, key)) {
    if (rank < 0) continue;
    const g = group.slice().sort(order);
    if (g.length >= k) {
      if (all) for (const pick of choose(g, k)) out.push({ key: rank, cards: pick, wilds: 0 });
      else out.push({ key: rank, cards: g.slice(0, k), wilds: 0 });
    } else {
      // Every natural of the rank, topped up from the wilds
      const w = k - g.length;
      if (w <= wilds.length && (g.length > 0 || allWild)) out.push({ key: rank, cards: g.concat(wilds.slice(0, w)), wilds: w });
    }
  }
  return out;
}

/**
 * Runs: `length` consecutive ranks, `width` cards of each (1 a straight, 2 pairs in a row, 3 triples in a row). `ranks` is the order a run
 * may follow, as keys (e.g. [0..11] for 3 to A in Dou Dizhu; Guandan's [12, 0, 1, …, 12] puts A at both ends). Gaps are filled from
 * `wilds`. One run per starting place, from the lowest-sorted naturals.
 * Returns [{ high: index into ranks of the top rank, key: the top rank's key, cards, wilds }].
 */
export function runs(cards, { key, length, width = 1, ranks, wilds = [], order = (a, b) => a - b, suit = null, all = false } = {}) {
  const groups = groupBy(cards.filter((c) => suit === null || suit(c) !== -1), key);
  const out = [];
  for (let start = 0; start + length <= ranks.length; start++) {
    if (all && width === 1) {
      // Every choice of one card at each rank (Big Two's straights compare by the top card's suit, so each is a different play)
      const lists = [];
      let need = 0;
      for (let i = start; i < start + length; i++) {
        const g = (groups.get(ranks[i]) ?? []).slice().sort(order);
        if (g.length) lists.push(g); else need++;
      }
      if (need > wilds.length || !lists.length) continue;
      const pick = (k, acc) => {
        if (k === lists.length) {
          out.push({ high: start + length - 1, key: ranks[start + length - 1], cards: acc.concat(wilds.slice(0, need)), wilds: need });
          return;
        }
        for (const c of lists[k]) pick(k + 1, [...acc, c]);
      };
      pick(0, []);
      continue;
    }
    let need = 0;
    const picked = [];
    for (let i = start; i < start + length; i++) {
      const g = (groups.get(ranks[i]) ?? []).slice().sort(order);
      const take = g.slice(0, width);
      picked.push(...take);
      need += width - take.length;
    }
    if (need <= wilds.length && picked.length > 0) {
      out.push({ high: start + length - 1, key: ranks[start + length - 1], cards: picked.concat(wilds.slice(0, need)), wilds: need });
    }
  }
  return out;
}

/** Removes `cards` from `hand` (by id, one each), returning a new array */
export function without(hand, cards) {
  const left = hand.slice();
  for (const c of cards) {
    const i = left.indexOf(c);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

/** True if every card in `cards` is in `hand` (counting duplicates) */
export function holds(hand, cards) {
  const left = hand.slice();
  for (const c of cards) {
    const i = left.indexOf(c);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

/** Same cards, any order */
export const sameCards = (a, b) => a.length === b.length && holds(a, b);
