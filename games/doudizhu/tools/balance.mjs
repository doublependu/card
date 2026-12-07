// npm run balance: the play strategies (tools/policies.mjs) in seat 0 against two robots of each difficulty, headless, hand after hand
// (the auction included; a hand everyone passes is dealt again), against the plan's targets: Solid's points should go up on Easy, sit
// near even on Normal and go down on Hard. As in the game, a robot partnering you (when you're a peasant) plays a notch better on Easy
// and Normal.
//   HANDS=3000 npm run balance [-- solid]       LEVELS=normal,hard for some levels only
import { create, apply, view, score } from '../src/rules/doudizhu.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS, partnerLevel } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

// 1500 hands: points a hand then have a standard error of about 0.07 (the stake's spread is about 2.7)
const HANDS = Number(process.env.HANDS ?? 1500);
const only = process.argv[2];
const LEVELS = (process.env.LEVELS ?? 'easy,normal,hard').split(',');
// Points a hand: [min, max]
const TARGETS = {
  solid: { easy: [0.15, 9], normal: [-0.35, 0.35], hard: [-9, -0.1] },
  novice: { easy: [-9, 9] }, // shown, with no target
  learner: { easy: [0.15, 9], normal: [-0.2, 9] }
};

function playHand(policy, level, seed, dealer) {
  const rng = seededRng(seed);
  let s, n = 0;
  for (let deal = 0; deal < 20; deal++) {
    s = create({}, rng, { dealer: (dealer + deal) % 3 });
    while (!s.over && n < 900) {
      const seat = s.turn;
      const v = view(s, seat);
      let move;
      if (seat === 0) move = policy(v);
      else {
        const partner = s.phase === 'play' && s.landlord !== 0 && seat !== s.landlord;
        move = decide(v, { level: DIFFICULTIES[partner ? partnerLevel(level) : level], persona: ROBOTS[(seat + n) % 6], seed: `${seed}-${n}` });
      }
      const r = apply(s, move);
      if (r.error) throw new Error(`${r.error}: ${JSON.stringify(move)}`);
      s = r.state;
      n++;
    }
    if (!s.redeal) break;
  }
  return s;
}

let failed = false;
for (const [name, policy] of Object.entries(POLICIES)) {
  if (only && name !== only) continue;
  for (const level of LEVELS) {
    const target = TARGETS[name]?.[level];
    if (!target && name !== 'solid') continue;
    const started = Date.now();
    let points = 0, won = 0, lord = 0, lordWon = 0, played = 0;
    for (let k = 0; k < HANDS; k++) {
      const s = playHand(policy, level, `bal-${name}-${level}-${k}`, k % 3);
      if (!s.over || s.redeal) continue;
      played++;
      const sc = score(s);
      points += sc[0];
      if (sc[0] > 0) won++;
      if (s.landlord === 0) { lord++; if (s.winner === 0) lordWon++; }
    }
    const pts = points / played;
    const ok = !target || (pts >= target[0] && pts <= target[1]);
    if (!ok) failed = true;
    const range = !target || (target[0] <= -9 && target[1] >= 9) ? '' : target[0] <= -9 ? ` target below ${target[1]}` : target[1] >= 9 ? ` target above ${target[0]}` : ` target ${target[0]} to ${target[1]}`;
    console.log(`${name.padEnd(8)} ${level.padEnd(7)} ${pts >= 0 ? '+' : ''}${pts.toFixed(2)} points a hand over ${played} hands, won ${(100 * won / played).toFixed(1)}%; landlord in ${(100 * lord / played).toFixed(0)}% (won ${(100 * lordWon / Math.max(1, lord)).toFixed(0)}% of those)${range} ${ok ? 'ok' : 'OUT'}  ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
if (failed) process.exitCode = 1;
