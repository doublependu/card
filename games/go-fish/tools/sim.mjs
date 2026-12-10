// npm run sim: robots against robots, headless, thousands of games. Checks no game gets stuck, and Hard > Normal > Easy: each difficulty
// takes a seat at a four-player table (with one more Normal), seats rotating, and the share of games won is reported (a tie shares it).
//   GAMES=2000 npm run sim
import { create, apply, view } from '../src/rules/fish.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const GAMES = Number(process.env.GAMES ?? 2000);
const seats = ['easy', 'normal', 'hard', 'normal'];
const wins = { easy: 0, normal: 0, hard: 0 }, books = { easy: 0, normal: 0, hard: 0 };
let moves = 0, stuck = 0;
const started = Date.now();
for (let k = 0; k < GAMES; k++) {
  const rng = seededRng(`sim-${k}`);
  const rot = k % 4;
  const at = (seat) => seats[(seat + rot) % 4];
  let s = create({ players: 4 }, rng, { dealer: k % 4 });
  let n = 0;
  while (!s.over && n < 3000) {
    const seat = s.turn;
    const m = decide(view(s, seat), { level: DIFFICULTIES[at(seat)], persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
    const r = apply(s, m);
    if (r.error) throw new Error(`game ${k}: ${r.error}`);
    s = r.state;
    n++;
  }
  moves += n;
  if (!s.over) { stuck++; continue; }
  for (const w of s.winners) wins[at(w)] += (at(w) === 'normal' ? 0.5 : 1) / s.winners.length;
  s.books.forEach((b, seat) => { books[at(seat)] += at(seat) === 'normal' ? b.length / 2 : b.length; });
}
const secs = (Date.now() - started) / 1000;
console.log(`${GAMES} games, ${(moves / GAMES).toFixed(1)} moves a game, ${stuck} stuck, ${secs.toFixed(1)} s (${((secs * 1000) / moves).toFixed(3)} ms a move)`);
for (const d of ['easy', 'normal', 'hard']) console.log(`${d.padEnd(7)} won ${(100 * wins[d] / GAMES).toFixed(1)}% of games (a fair share is 25%), ${(books[d] / GAMES).toFixed(2)} books a game`);
const ok = stuck === 0 && wins.hard > wins.normal && wins.normal > wins.easy;
console.log(ok ? 'ok: no stuck games, Hard > Normal > Easy' : 'PROBLEM: stuck games or the difficulties out of order');
if (!ok) process.exitCode = 1;
