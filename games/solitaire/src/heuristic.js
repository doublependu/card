// The heuristic behind a hint when the solver finds no sure win within its budget, with the reason in words. Small and searchless, so it
// loads with the game (Pip's ? asks for a hint at once, before any worker answers).
import { legal, kRank, isRed, foundationFor, reachableTalon, recyclesLeft, describe } from './rules/klondike.js';

/**
 * A sensible move without searching, and why: a card that can go up safely, then turning face-down cards (from the longest pile first),
 * then a king into an empty column, then from the waste, then drawing. Null when nothing helps.
 */
export function heuristic(s) {
  const moves = legal(s);
  let best = null;
  const offer = (move, score, reason) => { if (!best || score > best.score) best = { move, score, reason }; };
  const safeUp = (c) => {
    const k = kRank(c);
    if (k <= 2) return true;
    const other = isRed(c) ? [0, 3] : [1, 2];
    const height = (suit) => s.found.find((f) => f.length && (f[0] & 3) === suit)?.length ?? 0;
    return other.every((suit) => height(suit) >= k - 1);
  };
  for (const m of moves) {
    if (m.type !== 'move') continue;
    const src = m.src[0], i = Number(m.src.slice(1));
    if (m.dst[0] === 'f') {
      const reveals = src === 't' && s.down[i] > 0 && s.down[i] === s.tab[i].length - 1;
      if (safeUp(m.card)) offer(m, 100 + (reveals ? 10 : 0), reveals ? 'It goes up safely and turns a card.' : 'It can go up to the foundations, and nothing will need it in the columns.');
      else if (reveals) offer(m, 70 + s.down[i], 'Moving it up turns over a face-down card.');
      else offer(m, 20, 'It can go up to the foundations.');
      continue;
    }
    const j = Number(m.dst.slice(1));
    if (src === 't') {
      if (m.at === s.down[i] && s.down[i] > 0) { offer(m, 80 + s.down[i] * 2, 'It turns over a face-down card: the more cards a column hides, the sooner you want to dig into it.'); continue; }
      if (m.at === 0 && kRank(m.card) !== 13) {
        // Empties a column: worth it when a king is waiting for it
        const kingWaits = s.tab.some((col, x) => x !== i && s.down[x] > 0 && kRank(col[s.down[x]]) === 13) || reachableTalon(s).some((c) => kRank(c) === 13);
        if (kingWaits) offer(m, 60, 'It empties a column for a king.');
        continue;
      }
      // Only for a card that can go up safely: otherwise the run could just as well come back, and the hints would go round in circles
      if (m.at > s.down[i] && foundationFor(s, s.tab[i][m.at - 1]) >= 0 && safeUp(s.tab[i][m.at - 1])) offer(m, 55, 'It frees a card that can go up.');
      continue;
    }
    if (src === 'w') {
      if (!s.tab[j].length) offer(m, kRank(m.card) === 13 ? 50 : 0, 'A king from the waste fills the empty column.');
      else offer(m, 45, 'It plays a card from the waste onto a column.');
      continue;
    }
  }
  if (best) return best;
  if (s.stock.length) return { move: { type: 'draw' }, reason: 'Nothing on the table helps yet: draw from the stock.' };
  if (s.waste.length && recyclesLeft(s) > 0) return { move: { type: 'recycle' }, reason: 'The stock is empty: turn the waste over and go through it again.' };
  return null;
}

/** The text of a hint for a move */
export const hintText = (s, move, reason) => `${capital(describe(s, move))}. ${reason ?? ''}`.trim();
const capital = (t) => t[0].toUpperCase() + t.slice(1);

/** A position's key (the cards' places; not the score or the move count): how a hint's plan is followed from position to position */
export const stateKey = (s) => JSON.stringify([s.tab, s.down, s.stock, s.waste, s.found.map((f) => (f.length ? f[f.length - 1] : -1)), s.pass]);
