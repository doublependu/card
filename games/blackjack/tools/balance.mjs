// npm run balance: the engine, more than the robots (the house can't be tuned). Solid plays basic strategy for HANDS hands (2 million by
// default) at a table of three; its result per hand must match the calculator's house edge for the rules within the sim's error
// (2.5 standard errors). Novice ("never bust") must lose noticeably more (at least 2 points per 100 hands worse). Pace: a hand at the
// table should take 15-30 s, from the moves made (a robot's turn about a second, yours about three, the deal and the dealer's draws).
//   HANDS=2000000 npm run balance [solid|novice]
import { create, apply, view, inPlay } from '../src/rules/blackjack.js';
import { houseEdge } from '../src/rules/strategy.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { ROBOTS } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

const HANDS = Number(process.env.HANDS ?? 2000000);
const only = process.argv[2];
const RULES = JSON.parse(process.env.RULES ?? '{}');
let failed = false;
const results = {};
for (const name of only ? [only] : ['solid', 'novice']) {
  const rng = seededRng(`balance-${name}`);
  const policy = POLICIES[name];
  let sum = 0, sq = 0, s = null, mine = 0, theirs = 0, dealerCards = 0;
  const robots = [ROBOTS[0], ROBOTS[3]];
  for (let k = 0; k < HANDS; k++) {
    s = create({ ...RULES, players: 3 }, rng, s ? { shoe: s.shoe, discards: [...s.discards, ...inPlay(s)], reshuffle: s.reshuffle } : {});
    while (!s.over) {
      const v = view(s, s.turn);
      const m = s.turn === 0 ? policy(v) : decide(v, { persona: robots[s.turn - 1] });
      if (s.turn === 0) mine++; else theirs++;
      const r = apply(s, m);
      if (r.error) throw new Error(`${name} hand ${k}: ${r.error}`);
      s = r.state;
    }
    dealerCards += s.dealer.cards.length;
    const x = s.results[0].total;
    sum += x;
    sq += x * x;
  }
  const mean = sum / HANDS, sd = Math.sqrt(sq / HANDS - mean * mean), se = sd / Math.sqrt(HANDS);
  // Seconds a hand: the deal (about 4 s), each robot's play (about 1 s), each of yours (about 3 s), each dealer card (0.8 s), the result
  const pace = 4 + theirs / HANDS * 1.1 + mine / HANDS * 3 + dealerCards / HANDS * 0.8 + 3;
  results[name] = { mean, se, pace };
  let verdict = '';
  if (name === 'solid') {
    const edge = -houseEdge({ ...RULES });
    const ok = Math.abs(mean - edge) <= 2.5 * se + 0.0005;
    verdict = `calculator ${(edge * 100).toFixed(3)}: ${ok ? 'ok' : 'OUT'}`;
    if (!ok) failed = true;
  }
  if (name === 'novice' && results.solid) {
    const ok = mean < results.solid.mean - 0.02;
    verdict = `${((results.solid.mean - mean) * 100).toFixed(2)} worse than Solid: ${ok ? 'ok' : 'OUT'}`;
    if (!ok) failed = true;
  }
  const paceOk = pace >= 15 && pace <= 30;
  if (!paceOk) failed = true;
  console.log(`${name.padEnd(7)} ${(mean * 100).toFixed(3)} ± ${(se * 100).toFixed(3)} points per 100 hands over ${HANDS} hands; ${verdict}; ~${pace.toFixed(0)} s a hand ${paceOk ? 'ok' : 'OUT'}`);
}
if (failed) process.exitCode = 1;
