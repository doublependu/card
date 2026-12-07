// npm run sim: robots against robots, headless, whole matches. Checks no hand gets stuck and no robot makes an illegal move, and that
// Hard > Normal > Easy: each difficulty partners itself against another, over the same deals with the teams' seats swapped, and the
// matches won (and the levels gained a hand) are compared. Personalities rotate round the seats.
//   MATCHES=20 npm run sim   (6 by default: 12 matches a pairing, about 4 minutes)
//   SHORT=1 npm run sim       (matches from 10)
import { playMatch } from './headless.mjs';
import { decide } from '../src/bots/decide.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const MATCHES = Number(process.env.MATCHES ?? 6);
const options = { short: !!process.env.SHORT };
const pairs = [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']];
let illegal = 0, stuck = 0, hands = 0, ok = true;
const started = Date.now();
const out = [];
for (const [a, b] of pairs) {
  let winsA = 0, gainA = 0, gainB = 0, defendersPts = 0, n = 0;
  for (let k = 0; k < MATCHES; k++) {
    for (const swap of [false, true]) {
      // Team 0 (seats 0, 2) plays `a` unless swapped
      const levelOf = (seat) => ((seat & 1) === (swap ? 1 : 0) ? a : b);
      let calls = 0;
      const chooser = (seat, v) => decide(v, { level: DIFFICULTIES[levelOf(seat)], persona: ROBOTS[(seat + k) % 6], seed: `sim-${a}-${b}-${k}-${swap}-${calls++}` });
      const r = playMatch(`sim-${k}`, chooser, { options });
      illegal += r.illegal;
      stuck += r.stuck;
      hands += r.hands;
      const teamA = swap ? 1 : 0;
      if (r.match.winner === teamA) winsA++;
      const start = options.short ? 8 : 0;
      gainA += r.match.levels[teamA] - start;
      gainB += r.match.levels[1 - teamA] - start;
      defendersPts += r.points.reduce((x, p) => x + p.points, 0);
      n += r.points.length;
    }
  }
  const pct = (100 * winsA) / (2 * MATCHES);
  out.push(`${a.padEnd(6)} vs ${b.padEnd(6)}: ${a} won ${pct.toFixed(0)}% of ${2 * MATCHES} matches; levels at the end ${(gainA / (2 * MATCHES)).toFixed(1)} to ${(gainB / (2 * MATCHES)).toFixed(1)}; defenders average ${(defendersPts / n).toFixed(0)} points`);
  if (pct <= 50) ok = false;
  console.log(out[out.length - 1]);
}
const secs = (Date.now() - started) / 1000;
console.log(`${hands} hands in ${secs.toFixed(0)} s, ${stuck} stuck, ${illegal} illegal robot moves`);
ok = ok && stuck === 0 && illegal === 0;
console.log(ok ? 'ok: no stuck hands, no illegal moves, Hard > Normal > Easy' : 'PROBLEM: stuck hands, illegal moves or the difficulties out of order');
if (!ok) process.exitCode = 1;
