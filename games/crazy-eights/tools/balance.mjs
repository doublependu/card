// npm run balance: the play strategies (tools/policies.mjs) at a four-player table against three robots of each difficulty, headless,
// over whole matches to 100, against the plan's targets: an even share is 25%; Solid should win 35-45% on Easy, 25-32% on Normal and
// 18-26% on Hard, and Novice at least 20% on Easy.
//   MATCHES=200 npm run balance [-- solid]
import { create, apply, view, score } from '../src/rules/eights.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { newMatch, addHand } from '@card/shared/rules/match.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

const MATCHES = Number(process.env.MATCHES ?? 120);
const only = process.argv[2];
const TARGETS = {
  solid: { easy: [35, 45], normal: [25, 32], hard: [18, 26] },
  novice: { easy: [20, 100] },
  learner: { easy: [30, 100], normal: [24, 100] }
};

function playMatch(policy, level, seed) {
  const m = newMatch({ players: 4, target: 100, dealer: 3 });
  let hands = 0;
  while (!m.over && hands < 60) {
    const rng = seededRng(`${seed}-${hands}`);
    let s = create({ players: 4 }, rng, { dealer: m.dealer });
    let n = 0;
    while (!s.over && n < 1500) {
      const seat = s.turn;
      const v = view(s, seat);
      const move = seat === 0 ? policy(v) : decide(v, { level: DIFFICULTIES[level], persona: ROBOTS[seat], seed: `${seed}-${hands}-${n}` });
      const r = apply(s, move, rng);
      if (r.error) throw new Error(`${r.error}: ${JSON.stringify(move)}`);
      s = r.state;
      n++;
    }
    addHand(m, { scores: score(s) });
    hands++;
  }
  return { won: m.winner === 0, hands };
}

let failed = false;
for (const [name, policy] of Object.entries(POLICIES)) {
  if (only && name !== only) continue;
  for (const level of ['easy', 'normal', 'hard']) {
    const target = TARGETS[name]?.[level];
    if (!target && name !== 'solid') continue;
    const started = Date.now();
    let won = 0, hands = 0;
    for (let k = 0; k < MATCHES; k++) {
      const r = playMatch(policy, level, `bal-${name}-${level}-${k}`);
      won += r.won ? 1 : 0;
      hands += r.hands;
    }
    const pct = (100 * won) / MATCHES;
    const ok = !target || (pct >= target[0] && pct <= target[1]);
    if (!ok) failed = true;
    console.log(`${name.padEnd(8)} ${level.padEnd(7)} won ${pct.toFixed(1)}% of ${MATCHES} matches (${(hands / MATCHES).toFixed(1)} hands each)${target ? ` target ${target[0]}-${target[1]}%` : ''} ${ok ? 'ok' : 'OUT'}  ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
if (failed) process.exitCode = 1;
