// npm run balance: the play strategies (tools/policies.mjs) at a four-player table against three robots of each difficulty, headless,
// over whole matches (penalty points, the lowest total wins when someone reaches the target), against the plan's targets: an even share
// is 25%; Solid should win 35-45% on Easy, 25-32% on Normal and 18-26% on Hard, and Novice at least 20% on Easy.
//   MATCHES=200 npm run balance [-- solid]       TARGET=50 for longer matches, LEVELS=normal,hard for some levels only
import { create, apply, view, score, DEFAULT_OPTIONS } from '../src/rules/bigtwo.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { newMatch, addHand } from '@card/shared/rules/match.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

// 400 matches: a win rate's standard error is then about 2.3 points, enough to tell whether it's inside a 7-point band (150 gives 3.8)
const MATCHES = Number(process.env.MATCHES ?? 400);
const TARGET = Number(process.env.TARGET ?? DEFAULT_OPTIONS.target);
const only = process.argv[2];
const LEVELS = (process.env.LEVELS ?? 'easy,normal,hard').split(',');
const TARGETS = {
  solid: { easy: [35, 45], normal: [25, 32], hard: [18, 26] },
  novice: { easy: [20, 100] },
  learner: { easy: [30, 100], normal: [24, 100] }
};

function playMatch(policy, level, seed) {
  const m = newMatch({ players: 4, target: TARGET, dealer: 3, lowWins: true });
  let hands = 0, out = 0, points = 0;
  while (!m.over && hands < 60) {
    const rng = seededRng(`${seed}-${hands}`);
    let s = create({ players: 4, target: TARGET }, rng, { dealer: m.dealer });
    let n = 0;
    while (!s.over && n < 600) {
      const seat = s.turn;
      const v = view(s, seat);
      const move = seat === 0 ? policy(v) : decide(v, { level: DIFFICULTIES[level], persona: ROBOTS[(seat + hands) % 6], seed: `${seed}-${hands}-${n}` });
      const r = apply(s, move);
      if (r.error) throw new Error(`${r.error}: ${JSON.stringify(move)}`);
      s = r.state;
      n++;
    }
    const sc = score(s);
    addHand(m, { scores: sc });
    out += s.winner === 0 ? 1 : 0;
    points += sc[0];
    hands++;
  }
  return { won: m.winner === 0, hands, out, points };
}

let failed = false;
for (const [name, policy] of Object.entries(POLICIES)) {
  if (only && name !== only) continue;
  for (const level of LEVELS) {
    const target = TARGETS[name]?.[level];
    if (!target && name !== 'solid') continue;
    const started = Date.now();
    let won = 0, hands = 0, out = 0, points = 0;
    for (let k = 0; k < MATCHES; k++) {
      const r = playMatch(policy, level, `bal-${name}-${level}-${k}`);
      won += r.won ? 1 : 0;
      hands += r.hands;
      out += r.out;
      points += r.points;
    }
    const pct = (100 * won) / MATCHES;
    const ok = !target || (pct >= target[0] && pct <= target[1]);
    if (!ok) failed = true;
    console.log(`${name.padEnd(8)} ${level.padEnd(7)} won ${pct.toFixed(1)}% of ${MATCHES} matches to ${TARGET} (${(hands / MATCHES).toFixed(1)} hands each; out first in ${(100 * out / hands).toFixed(0)}% of hands, ${(points / hands).toFixed(1)} penalty a hand)${target ? ` target ${target[0]}-${target[1]}%` : ''} ${ok ? 'ok' : 'OUT'}  ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
if (failed) process.exitCode = 1;
