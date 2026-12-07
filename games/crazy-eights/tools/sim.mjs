// npm run sim: robots against robots, headless, thousands of hands. Checks no hand gets stuck, and Hard > Normal > Easy: each difficulty
// takes a seat at a four-player table (with one more Normal), seats rotating, and the share of hands won is reported.
//   HANDS=2000 npm run sim
import { create, apply, view, score } from '../src/rules/eights.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const HANDS = Number(process.env.HANDS ?? 1200);
const PARTY = !!process.env.PARTY;
const seats = ['easy', 'normal', 'hard', 'normal'];
const wins = { easy: 0, normal: 0, hard: 0 }, points = { easy: 0, normal: 0, hard: 0 };
const persona = { easy: 0, normal: 0, hard: 0 };
let moves = 0, stuck = 0;
const started = Date.now();
for (let k = 0; k < HANDS; k++) {
  const rng = seededRng(`sim-${k}`);
  const rot = k % 4;
  const at = (seat) => seats[(seat + rot) % 4];
  let s = create({ players: 4, party: PARTY }, rng, { dealer: k % 4 });
  let n = 0;
  while (!s.over && n < 1500) {
    const seat = s.turn;
    const m = decide(view(s, seat), { level: DIFFICULTIES[at(seat)], persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
    const r = apply(s, m, rng);
    if (r.error) throw new Error(`hand ${k}: ${r.error}`);
    s = r.state;
    n++;
  }
  moves += n;
  if (!s.over) { stuck++; continue; }
  const sc = score(s);
  wins[at(s.winner)] += at(s.winner) === 'normal' ? 0.5 : 1;
  sc.forEach((x, seat) => { points[at(seat)] += at(seat) === 'normal' ? x / 2 : x; });
}
const secs = (Date.now() - started) / 1000;
console.log(`${HANDS} hands${PARTY ? ' (party cards)' : ''}, ${(moves / HANDS).toFixed(1)} moves a hand, ${stuck} stuck, ${secs.toFixed(1)} s (${((secs * 1000) / moves).toFixed(2)} ms a move)`);
for (const d of ['easy', 'normal', 'hard']) console.log(`${d.padEnd(7)} won ${(100 * wins[d] / HANDS).toFixed(1)}% of hands (a fair share is 25%), ${(points[d] / HANDS).toFixed(1)} points a hand`);
const ok = stuck === 0 && wins.hard > wins.normal && wins.normal > wins.easy;
console.log(ok ? 'ok: no stuck hands, Hard > Normal > Easy' : 'PROBLEM: stuck hands or the difficulties out of order');
if (!ok) process.exitCode = 1;
