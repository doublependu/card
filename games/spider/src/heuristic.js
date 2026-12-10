// The heuristic behind a hint when the solver finds no sure win within its budget, with the reason in words. Small and searchless, so it
// loads with the game (Pip's ? asks for a hint at once, before any worker answers).
import { legal, useful, rankOf, suitIn, runStart, describe, canDeal, emptyColumns } from './rules/spider.js';

/**
 * A sensible move without searching, and why: completing a run, joining a card to its own suit, turning a face-down card (from the
 * column that hides the most), emptying a column, then other builds; dealing when nothing helps. Null when nothing does.
 */
export function heuristic(s) {
  const suits = s.options.suits;
  let best = null;
  const offer = (move, score, reason) => { if (!best || score > best.score) best = { move, score, reason }; };
  for (const m of legal(s)) {
    if (m.type !== 'move' || !useful(s, m)) continue;
    const i = Number(m.src.slice(1)), j = Number(m.dst.slice(1));
    const c = s.tab[i], dest = s.tab[j];
    const card = m.card;
    const sameDest = dest.length && suitIn(dest[dest.length - 1], suits) === suitIn(card, suits);
    // Does it finish a run where it goes? (the dest's run in one suit, from a king, with these on it)
    if (sameDest) {
      const r = runStart(s, j);
      const len = dest.length - r + (c.length - m.at);
      if (len >= 13 && rankOf(dest[r]) === 13) { offer(m, 200, 'It completes a run from king to ace: it goes off to the foundations.'); continue; }
    }
    const turns = m.at === s.down[i] && s.down[i] > 0;
    if (sameDest) { offer(m, 120 + (turns ? 20 : 0) + c.length - m.at, turns ? 'It builds in suit and turns a face-down card.' : 'It joins the cards to their own suit: a run in one suit can move together later, and goes off when it’s complete.'); continue; }
    if (turns) { offer(m, 90 + s.down[i] * 3, 'It turns over a face-down card: the more cards a column hides, the sooner you want to dig into it.'); continue; }
    if (m.at === 0 && dest.length) { offer(m, 80, 'It empties a column: an empty column takes any card or run, the most useful place on the table.'); continue; }
    if (!dest.length) { offer(m, 20, 'Into the empty column for now, so the card under it can move.'); continue; }
    offer(m, 40, 'It frees the card underneath.');
  }
  if (best) return best;
  if (canDeal(s)) return { move: { type: 'deal' }, reason: 'Nothing on the table helps any more: deal a row from the stock.' };
  if (s.stock.length && emptyColumns(s)) {
    const m = legal(s).find((x) => x.type === 'move' && !s.tab[Number(x.dst.slice(1))].length);
    if (m) return { move: m, reason: 'A deal needs every column filled: put a card in the empty column, then deal.' };
  }
  return null;
}

/** The text of a hint for a move */
export const hintText = (s, move, reason) => `${capital(describe(s, move))}. ${reason ?? ''}`.trim();
const capital = (t) => t[0].toUpperCase() + t.slice(1);

/** A position's key (the cards' places; not the move count): how a hint's plan is followed from position to position */
export const stateKey = (s) => JSON.stringify([s.tab, s.down, s.stock.length, s.found.length]);
