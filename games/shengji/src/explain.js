// Why? after a hand, and the words for a trick: who declared what, what the kitty held, where the defenders' points came from, the
// last trick's kitty bonus, any failed throws, and how the points moved the levels.
import { SUIT_NAMES } from '@card/shared/cards/ids.js';
import { classOf, pointsIn, cardsText, className, levelText, trumpName, TRUMP } from './rules/cards.js';
import { classify, winningPlay, describe, kindWords } from './rules/combos.js';
import { declarationText, ctxOf, teamOf } from './rules/shengji.js';
import { bandText } from './rules/levels.js';

/** One trick in words: 'East trumped in (out of hearts) and took 15 points.' me: your seat (in a room; -1 watching) */
export function trickWords(trick, ctx, names, me = 0) {
  const w = winningPlay(trick, ctx);
  const lead = w.lead;
  const leader = trick[0];
  const pts = pointsIn(trick.flatMap((p) => p.cards));
  const win = names[w.seat];
  const lines = [`${names[leader.seat]} led ${kindWords(lead).replace(/^a /, 'a ')} (${cardsText(leader.cards, ctx)}).`];
  if (w.seat === leader.seat) lines.push(`Nobody beat it${lead.kind === 'throw' ? ': a throw of top cards can only be beaten by trumps' : ''}, so ${win} ${w.seat === me ? 'win' : 'wins'}${pts ? ` ${pts} points` : ''}.`);
  else {
    const trumped = w.power.tier === 1;
    lines.push(trumped
      ? `${win}, out of ${className(lead.cls)}, trumped in with ${cardsText(w.play.cards, ctx)} and ${w.seat === me ? 'take' : 'takes'} it${pts ? ` (${pts} points)` : ''}.`
      : `${win}'s ${cardsText(w.play.cards, ctx)} was higher${pts ? `: ${pts} points` : ''}.`);
  }
  return lines.join(' ');
}

export function explainHand(s, row, names, me = 0) {
  const ctx = ctxOf(s);
  const lines = [];
  const decl = s.declarations;
  if (decl.length) {
    const last = decl[decl.length - 1];
    const before = decl.slice(0, -1).map((d) => `${names[d.seat]} ${declarationText(d, s.level)}`).join(', then ');
    lines.push(`Trumps: ${before ? `${before}, overruled by ` : ''}${names[last.seat]} with ${declarationText(last, s.level)}. Level ${levelText(s.level)}: ${trumpName(s.trump)}.`);
  } else if (s.flipped) {
    lines.push(`Nobody declared, so the kitty was turned up: the ${cardsText([s.flipped.card], ctx)} made ${SUIT_NAMES[s.trump]} trumps.`);
  }
  const kittyPts = pointsIn(s.buried);
  lines.push(`${names[s.starter]} started, took the kitty and buried ${kittyPts ? `${kittyPts} points` : 'no points'}.`);
  // Where the defenders' points came from
  const defTricks = s.tricks.map((t, i) => ({ ...t, i })).filter((t) => t.defenders && t.points);
  if (defTricks.length) {
    const big = defTricks.slice().sort((a, b) => b.points - a.points).slice(0, 3);
    lines.push(`The defenders won points in ${defTricks.length} trick${defTricks.length === 1 ? '' : 's'}. The biggest: ${big.map((t) => `trick ${t.i + 1}, ${t.points} to ${names[t.winner]}`).join('; ')}.`);
    const top = big[0];
    lines.push(`Trick ${top.i + 1}: ${trickWords(top.plays, ctx, names, me)}`);
  } else lines.push('The defenders won no points in the tricks.');
  for (const p of s.penalties) {
    lines.push(`${names[p.seat]}'s throw of ${cardsText(p.tried, ctx)} failed (${names[p.by]} could beat part of it): ${p.penalty} points to the ${p.defender ? 'declarers' : 'defenders'}.`);
  }
  const lastTrick = s.tricks[s.tricks.length - 1];
  if (lastTrick) {
    const lt = lastTrick.plays[0].cards.length;
    if (s.kittyBonus) lines.push(`${names[lastTrick.winner]} took the last trick for the defenders, so the kitty's ${kittyPts} points counted × ${s.multiplier} (twice the ${lt} card${lt === 1 ? '' : 's'} led) = ${s.kittyBonus}.`);
    else if (kittyPts) lines.push(`The declarers took the last trick, so the kitty's ${kittyPts} points didn't count.`);
  }
  lines.push(bandText(s.points));
  if (row) {
    if (row.won) lines.push(`${me < 0 ? `${names[row.team]} and ${names[row.team + 2]}` : row.team === teamOf(me) ? 'You' : 'They'} went past A and win the match.`);
    else if (row.stopped) lines.push('The rise stopped at a level that must be played (Settings: levels).');
    lines.push(row.defendersWin ? 'The defenders become the declarers: the player after the starter starts next.' : 'The declarers keep the deal: the starter’s partner starts next.');
  }
  return lines;
}

/** For lessons: the class a card belongs to, in words */
export const classWords = (c, ctx) => (classOf(c, ctx) === TRUMP ? 'a trump' : `a ${className(classOf(c, ctx)).replace(/s$/, '')}`);
export { describe, classify, teamOf };
