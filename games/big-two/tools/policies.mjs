// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots (no planner, no search), so a robot
// weakness can't hide.
import { decide, COACH_LEVEL } from '../src/bots/decide.js';
import { legalFromView, classify, allPlays, rankKey, TWO_KEY } from '../src/rules/bigtwo.js';
import { COACH } from '@card/shared/bots/robots.js';

const TWOS_FROM = 10; // hand size from which Solid follows with its 2s
const counts = (hand) => { const a = new Array(13).fill(0); for (const c of hand) a[rankKey(c)]++; return a; };

/** The five-card hand Solid is saving for a lead: a straight, flush or full house without 2s, from loose cards if there is one */
function keptFive(hand, loose, hasTwo) {
  const list = allPlays(hand, 5).filter((p) => !hasTwo(p.cards));
  return (list.find((p) => loose(p.cards)) ?? list[0])?.cards ?? [];
}

/** Solid's choice: a plain player's rules of thumb */
export function solidChoice(v) {
  const moves = legalFromView(v);
  const plays = moves.filter((m) => m.type === 'play');
  if (!plays.length) return moves[0];
  const hand = v.hand;
  const n = counts(hand);
  const others = [];
  for (let s = 0; s < v.n; s++) if (s !== v.seat) others.push(v.counts[s]);
  const oppMin = Math.min(...others);
  const late = hand.length <= 6 || oppMin <= 3;
  const hasTwo = (cards) => cards.some((c) => rankKey(c) === TWO_KEY);
  // A play is "loose" if it doesn't break up a pair or triple to make it
  const loose = (cards) => cards.every((c) => cards.filter((x) => rankKey(x) === rankKey(c)).length === n[rankKey(c)] || n[rankKey(c)] === 4);
  const out = plays.find((m) => m.cards.length === hand.length);
  if (out) return out;
  if (!v.top) {
    if (oppMin === 1) {
      const multi = plays.filter((m) => m.cards.length > 1 && loose(m.cards));
      if (multi.length) return multi[0];
      return plays.filter((m) => m.cards.length === 1).pop() ?? plays[0];
    }
    // Two plays left and one of them a 2: the 2 first, to win the lead for the last play
    const top = hand[hand.length - 1];
    if (rankKey(top) === TWO_KEY && classify(hand.slice(0, -1))) return plays.find((m) => m.cards.length === 1 && m.cards[0] === top);
    // Someone's nearly out: shed as many cards as you can at once
    if (oppMin <= 3) {
      const most = Math.max(...plays.filter((m) => loose(m.cards)).map((m) => m.cards.length));
      const big = plays.find((m) => m.cards.length === most && loose(m.cards));
      if (big) return big;
    }
    // Five-card hands first (without 2s and from loose cards), then the lowest pair or triple, then the lowest single
    // (a straight or flush is worth breaking up a pair for)
    const fivesNoTwo = plays.filter((m) => m.cards.length === 5 && !hasTwo(m.cards));
    const five = fivesNoTwo.find((m) => loose(m.cards) || classify(m.cards).kind === 'fullhouse') ?? fivesNoTwo[0];
    if (five) return five;
    const lowest = plays[0].cards[0];
    const set = plays.filter((m) => m.cards.length > 1 && m.cards.length < 5 && m.cards.includes(lowest) && loose(m.cards));
    if (set.length) return set[set.length - 1];
    return plays.find((m) => m.cards.length === 1 && loose(m.cards)) ?? plays[0];
  }
  // Following: block a last card high; otherwise the lowest play that fits, saving 2s until late, and keeping a straight or flush in
  // the hand together for a lead
  if (oppMin === 1 && v.top.combo.size === 1) return plays[plays.length - 1];
  const kept = v.top.combo.size < 5 ? keptFive(hand, loose, hasTwo) : [];
  const fit = plays.filter((m) => loose(m.cards) && (late || hand.length <= TWOS_FROM || !hasTwo(m.cards)) && (late || !m.cards.some((c) => kept.includes(c))));
  if (fit.length) return fit[0];
  if (late) return plays[0];
  return moves.find((m) => m.type === 'pass') ?? plays[0];
}

export const POLICIES = {
  /** The first legal move: the lowest single on a lead, the lowest play that beats when following */
  novice(v) {
    return legalFromView(v)[0];
  },
  solid: solidChoice,
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: COACH_LEVEL, persona: COACH, seed: `learn-${v.log.length}-${v.hand.length}` });
  }
};
