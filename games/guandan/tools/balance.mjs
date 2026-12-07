// npm run balance: the play strategies (tools/policies.mjs) in your seat with a robot partner (one notch better on Easy and Normal, as in
// the game) against two robots of each difficulty, headless, over whole matches, against the plan's targets: Solid should win 65-80% of
// matches on Easy, 45-55% on Normal and 30-45% on Hard. Matches are short (both teams start at 10) unless FULL=1: a full match from 2
// is several times longer, and the targets are for either.
//   MATCHES=300 npm run balance [-- solid]      FULL=1 for full matches, LEVELS=normal,hard for some levels only, JUMP=4 for +4
import { create, apply, view } from '../src/rules/guandan.js';
import { newMatch, addResult, handLevel } from '../src/rules/levels.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS, partnerLevel } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

const MATCHES = Number(process.env.MATCHES ?? 300);
const FULL = !!process.env.FULL;
const options = { jump: Number(process.env.JUMP ?? 3), simpleA: false, short: !FULL, returnRule: 'any' };
const only = process.argv[2];
const LEVELS = (process.env.LEVELS ?? 'easy,normal,hard').split(',');
const TARGETS = {
  solid: { easy: [65, 80], normal: [45, 55], hard: [30, 45] },
  novice: { easy: [0, 100] },
  learner: { easy: [60, 100], normal: [45, 100], hard: [30, 100] }
};

function playMatch(policy, level, seed) {
  const m = newMatch(options);
  let hands = 0, first = 0, gained = 0;
  while (!m.over && hands < 80) {
    const rng = seededRng(`${seed}-${hands}`);
    let s = create(options, rng, { dealer: hands % 4, level: handLevel(m), previous: m.previous });
    let n = 0;
    while (!s.over && n < 1500) {
      const seat = s.turn;
      const v = view(s, seat);
      const lv = DIFFICULTIES[seat === 2 ? partnerLevel(level) : level];
      const move = seat === 0 ? policy(v) : decide(v, { level: lv, persona: ROBOTS[(seat * 2 + hands) % 6], seed: `${seed}-${hands}-${n}` });
      const r = apply(s, move);
      if (r.error) throw new Error(`${r.error}: ${JSON.stringify(move)}`);
      s = r.state;
      n++;
    }
    const r = addResult(m, s.order, options);
    if (r.team === 0) { first++; gained += r.gain; }
    hands++;
  }
  return { won: m.winner === 0, hands, first, gained };
}

let failed = false;
for (const [name, policy] of Object.entries(POLICIES)) {
  if (only && name !== only) continue;
  for (const level of LEVELS) {
    const target = TARGETS[name]?.[level];
    if (!target) continue;
    const started = Date.now();
    let won = 0, hands = 0, first = 0;
    for (let k = 0; k < MATCHES; k++) {
      const r = playMatch(policy, level, `bal-${name}-${level}-${k}`);
      won += r.won ? 1 : 0;
      hands += r.hands;
      first += r.first;
    }
    const pct = (100 * won) / MATCHES;
    const ok = pct >= target[0] && pct <= target[1];
    if (!ok && name === 'solid') failed = true;
    console.log(`${name.padEnd(8)} ${level.padEnd(7)} won ${pct.toFixed(1)}% of ${MATCHES} ${FULL ? 'full' : 'short'} matches (${(hands / MATCHES).toFixed(1)} hands each; your team out first in ${(100 * first / hands).toFixed(0)}% of hands) target ${target[0]}-${target[1]}% ${ok ? 'ok' : 'OUT'}  ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
if (failed) process.exitCode = 1;
