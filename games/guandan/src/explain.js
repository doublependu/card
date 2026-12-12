// Why?: which play beat which and why, how a hand's finish moved the levels, and what tribute comes next. Pure: the result card, the
// lessons and the tests use it.
import { cardText } from '@card/shared/cards/ids.js';
import { describe, levelText, partnerOf, teamOf, tributePlan } from './rules/guandan.js';
import { finishText, ACE_LEVEL } from './rules/levels.js';

const lower = (s) => s.replace(/^[A-Z][a-z]/, (x) => x.toLowerCase());
export const BOMB_ORDER = 'Bombs, low to high: four of a kind, five of a kind, a straight flush, six, seven, eight, nine and ten of a kind, then the four jokers.';
const ORDINALS = ['', '1st', '2nd', '3rd', '4th'];
export const ordinal = (k) => ORDINALS[k];

/** Why play a beats play b (both interpret() results), in a sentence */
export function explainBeat(a, b, level) {
  if (!a || !b) return '';
  const A = describe(a, level), B = lower(describe(b, level));
  if (a.bomb && !b.bomb) return `${A} beats ${B}: any bomb beats any ordinary play.`;
  if (a.bomb && b.bomb) {
    if (a.type === b.type && a.size === b.size) return a.type === 'sflush' ? `${A} beats ${B}: straight flushes go by their top card.` : `${A} beats ${B}: bombs of the same size go by rank, and the level’s rank (${levelText(level)}) is the highest.`;
    return `${A} beats ${B}: a bigger bomb beats a smaller one. ${BOMB_ORDER}`;
  }
  if (a.type !== b.type) return 'Only a play of the same kind, or a bomb, can beat it.';
  switch (a.type) {
    case 'single': case 'pair': case 'triple':
      return `${A} beats ${B}: higher rank. At level ${levelText(level)} the order is 2 low … A, then the ${levelText(level)}s, then the black and red jokers.`;
    case 'fullhouse': return `${A} beats ${B}: full houses go by their three, in level order; the pair doesn’t count.`;
    case 'straight': case 'tube': case 'plate':
      return `${A} beats ${B}: runs go by their place in the natural order (the level card sits in its own place), with A low or high.`;
    default: return `${A} beats ${B}.`;
  }
}

/** The finish in words, from a team's point of view: '1st and 2nd' */
export function finishWords(finish) {
  return `1st and ${ordinal(finish)}`;
}

/**
 * Why? after a hand: who went out in what order, how that moved the levels (and the A rules), and the tribute it means next hand.
 * `entry` is levels.addResult()'s record; `names` per seat ('You' for your seat); `me` your seat (0 offline; in a room any, -1 watching).
 */
export function explainHand(state, entry, names, options = {}, me = 0) {
  const lines = [];
  const order = entry.order;
  const ours = me >= 0 ? teamOf(me) : -1;
  const team = (t) => (t === ours ? 'Your team' : `${names[t]} and ${names[t + 2]}`);
  const who = (s) => (s === me ? 'you' : names[s]);
  lines.push(`Out: ${order.slice(0, entry.finish === 2 ? 2 : 3).map((s, k) => `${ordinal(k + 1)} ${names[s]}`).join(', ')}${entry.finish === 2 ? '; the other two share last place' : `, last ${names[order[3]]}`}.`);
  const jump = options.jump ?? 3;
  lines.push(`${team(entry.team)} went out first, and their partners finished ${ordinal(entry.finish)}: a ${finishText(entry.finish)} finish, worth ${entry.finish === 2 ? jump : entry.finish === 3 ? 2 : 1} level${entry.finish === 4 ? '' : 's'}. (A 1-2 is worth ${jump}, a 1-3 two, a 1-4 one.)`);
  if (entry.won) lines.push(`${team(entry.team)} won a hand at their own A with a ${finishText(entry.finish)} finish${options.simpleA ? ', going past A' : ''}: that wins the match.`);
  else {
    const before = entry.before[entry.team], after = entry.after[entry.team];
    if (entry.dropped === entry.team) lines.push(`That was their third failed try at A, so they drop back to 2.`);
    else if (after === ACE_LEVEL && before + entry.gain > ACE_LEVEL) lines.push(`They go up from ${levelText(before)} to A: no one goes past A. To win they must now take a hand at their A with a 1-2 or 1-3.`);
    else if (before !== after) lines.push(`They go up from ${levelText(before)} to ${levelText(after)}.`);
    if (entry.failed !== null && entry.dropped !== entry.team) {
      lines.push(entry.dropped === entry.failed
        ? `${team(entry.failed)} failed at A for the third time and drop back to 2.`
        : `${team(entry.failed)} were playing their A and didn’t finish 1-2 or 1-3: a failed try (${entry.tries} of 3).`);
    }
    const next = levelText(entry.after[entry.team]);
    lines.push(`The next hand is played at ${entry.team === ours ? 'your team’s' : 'their'} level, ${next}: the two ${next}♥ are wild.`);
    const plan = tributePlan(order);
    if (plan) {
      lines.push(plan.kind === 'double'
        ? `Tribute: after a 1-2 both ${who(plan.payers[0])} and ${who(plan.payers[1])} give their highest card; the higher goes to ${who(plan.receivers[0])}, the other to ${who(plan.receivers[1])}, and each gives a card back. Holding both red jokers between them cancels it.`
        : `Tribute: ${plan.payers[0] === me ? 'you finished last and give your' : `${names[plan.payers[0]]} finished last and gives their`} highest card to ${who(plan.receivers[0])}${partnerOf(plan.payers[0]) === plan.receivers[0] ? ` (in a 1-4 that’s ${plan.payers[0] === me ? 'your' : 'their'} own partner)` : ''}, who gives one back. Holding both red jokers cancels it.`);
    }
  }
  return lines;
}

/** The tribute in words, for the tribute panel: 'Rivet → You: A♠' */
export const exchangeText = (g, names) => `${names[g.from]} → ${names[g.to]}: ${g.card % 54 === 53 ? 'red joker' : g.card % 54 === 52 ? 'black joker' : cardText(g.card)}`;

export { teamOf };
