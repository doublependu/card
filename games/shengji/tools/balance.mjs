// npm run balance: the play strategies (tools/policies.mjs) in your seat with a robot partner opposite (a notch better on Easy and
// Normal, as in the game) against two robots of each difficulty, headless, over whole matches from level 2. The plan's targets: Solid
// should win 65-80% of matches on Easy, 45-55% on Normal and 30-45% on Hard.
//   MATCHES=100 npm run balance [-- solid]     LEVELS=normal,hard for some levels only     SHORT=1 for matches from 10
import { playMatch } from './headless.mjs';
import { decide } from '../src/bots/decide.js';
import { DIFFICULTIES, ROBOTS, partnerLevel } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

const MATCHES = Number(process.env.MATCHES ?? 60);
const options = { short: !!process.env.SHORT };
const only = process.argv[2];
const LEVELS = (process.env.LEVELS ?? 'easy,normal,hard').split(',');
const TARGETS = {
  solid: { easy: [65, 80], normal: [45, 55], hard: [30, 45] },
  novice: { easy: [0, 100] },
  learner: { normal: [0, 100] }
};

let failed = false;
for (const [name, policy] of Object.entries(POLICIES)) {
  if (only && name !== only) continue;
  for (const level of LEVELS) {
    const target = TARGETS[name]?.[level];
    if (!target) continue;
    const started = Date.now();
    let won = 0, hands = 0, declHands = 0, declWon = 0, defPts = 0, defHands = 0, illegal = 0;
    for (let k = 0; k < MATCHES; k++) {
      let calls = 0;
      const chooser = (seat, v) => {
        if (seat === 0) return policy(v);
        const lv = seat === 2 ? partnerLevel(level) : level;
        return decide(v, { level: DIFFICULTIES[lv], persona: ROBOTS[(seat + k) % 6], seed: `bal-${name}-${level}-${k}-${calls++}` });
      };
      const r = playMatch(`bal-${k}`, chooser, { options });
      illegal += r.illegal;
      if (r.match.winner === 0) won++;
      hands += r.hands;
      for (const p of r.points) {
        if (p.starterTeam === 0) { declHands++; if (p.points < 80) declWon++; } else { defHands++; defPts += p.points; }
      }
    }
    const pct = (100 * won) / MATCHES;
    const ok = pct >= target[0] && pct <= target[1];
    if (!ok) failed = true;
    const range = target[0] > 0 || target[1] < 100 ? ` target ${target[0]}-${target[1]}%` : '';
    console.log(`${name.padEnd(8)} ${level.padEnd(7)} won ${pct.toFixed(0)}% of ${MATCHES} matches (${(hands / MATCHES).toFixed(1)} hands each; your side held ${declHands ? ((100 * declWon) / declHands).toFixed(0) : '-'}% of the hands it declared, took ${defHands ? (defPts / defHands).toFixed(0) : '-'} points a hand defending)${range} ${ok ? 'ok' : 'OUT'}${illegal ? ` ${illegal} illegal` : ''}  ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
if (failed) process.exitCode = 1;
