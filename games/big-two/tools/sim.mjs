// npm run sim: robots against robots, headless, thousands of hands. Checks no hand gets stuck, and Hard > Normal > Easy: each difficulty
// takes a seat at a four-player table (with one more Normal), seats rotating, and the share of hands won and the penalty points per
// hand are reported (both must be in order). Then each robot's personality at Normal, four at a time, to show they play differently.
//   HANDS=2000 npm run sim          PASS_FINAL=1 for the Indonesian rule, PLAYERS=3 for three players
import { create, apply, view, score } from '../src/rules/bigtwo.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { rankOf } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const HANDS = Number(process.env.HANDS ?? 1200);
const PLAYERS = Number(process.env.PLAYERS ?? 4);
const passFinal = !!process.env.PASS_FINAL;
const seats = PLAYERS === 3 ? ['easy', 'normal', 'hard'] : ['easy', 'normal', 'hard', 'normal'];
const share = (d) => seats.filter((x) => x === d).length;
const wins = { easy: 0, normal: 0, hard: 0 }, points = { easy: 0, normal: 0, hard: 0 };
let moves = 0, stuck = 0, slowest = 0;
const started = Date.now();
for (let k = 0; k < HANDS; k++) {
  const rng = seededRng(`sim-${k}`);
  const rot = k % PLAYERS;
  const at = (seat) => seats[(seat + rot) % PLAYERS];
  let s = create({ players: PLAYERS, passFinal }, rng, { dealer: k % PLAYERS });
  let n = 0;
  while (!s.over && n < 600) {
    const seat = s.turn;
    const t0 = performance.now();
    const m = decide(view(s, seat), { level: DIFFICULTIES[at(seat)], persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
    slowest = Math.max(slowest, performance.now() - t0);
    const r = apply(s, m);
    if (r.error) throw new Error(`hand ${k}: ${r.error} for ${JSON.stringify(m)}`);
    s = r.state;
    n++;
  }
  moves += n;
  if (!s.over) { stuck++; continue; }
  const sc = score(s);
  wins[at(s.winner)] += 1 / share(at(s.winner));
  sc.forEach((x, seat) => { points[at(seat)] += x / share(at(seat)); });
}
const secs = (Date.now() - started) / 1000;
console.log(`${HANDS} hands, ${PLAYERS} players${passFinal ? ', passing final' : ''}: ${(moves / HANDS).toFixed(1)} moves a hand, ${stuck} stuck, ${secs.toFixed(1)} s (${((secs * 1000) / moves).toFixed(2)} ms a move, slowest ${slowest.toFixed(0)} ms)`);
for (const d of ['easy', 'normal', 'hard']) console.log(`${d.padEnd(7)} won ${(100 * wins[d] / HANDS).toFixed(1)}% of hands (a fair share is ${(100 / PLAYERS).toFixed(0)}%), ${(points[d] / HANDS).toFixed(1)} penalty points a hand`);
// Matches go by penalty points, so the order must hold for those too (fewer is better)
const ok = stuck === 0 && wins.hard > wins.normal && wins.normal > wins.easy && points.hard < points.normal && points.normal < points.easy;
console.log(ok ? 'ok: no stuck hands, Hard > Normal > Easy in hands won and in penalty points' : 'PROBLEM: stuck hands or the difficulties out of order');

// Personalities: the six robots at Normal, four to a table in turn; how often each goes out, and how it spends its 2s
if (!process.env.NO_PERSONAS) {
  const P = Math.min(HANDS, 600);
  const won = ROBOTS.map(() => 0), sat = ROBOTS.map(() => 0), twosEarly = ROBOTS.map(() => 0), twos = ROBOTS.map(() => 0);
  for (let k = 0; k < P; k++) {
    const rng = seededRng(`persona-${k}`);
    const who = [0, 1, 2, 3].map((i) => (k + i) % 6);
    let s = create({ players: 4 }, rng, { dealer: k % 4 });
    let n = 0;
    while (!s.over && n < 600) {
      const seat = s.turn;
      const m = decide(view(s, seat), { level: DIFFICULTIES.normal, persona: ROBOTS[who[seat]], seed: `p${k}-${n}` });
      if (m.type === 'play') for (const c of m.cards) if (rankOf(c) === 0) { twos[who[seat]]++; if (s.hands[seat].length >= 9) twosEarly[who[seat]]++; }
      s = apply(s, m).state;
      n++;
    }
    who.forEach((r) => sat[r]++);
    won[who[s.winner]]++;
  }
  for (let r = 0; r < 6; r++) console.log(`${ROBOTS[r].name.padEnd(9)} won ${(100 * won[r] / sat[r]).toFixed(1)}% of ${sat[r]} hands; ${(100 * twosEarly[r] / Math.max(1, twos[r])).toFixed(0)}% of its 2s played with 9+ cards in hand`);
}
if (!ok) process.exitCode = 1;
