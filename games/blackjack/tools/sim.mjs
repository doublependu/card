// npm run sim: the robots at a full table (five seats, every habit), headless, many hands. Checks no hand gets stuck or refused, and
// reports what each robot's habit costs it against the book (Rivet).
//   HANDS=200000 npm run sim
import { create, apply, view, inPlay } from '../src/rules/blackjack.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { ROBOTS } from '@card/shared/bots/robots.js';

const HANDS = Number(process.env.HANDS ?? 200000);
const rng = seededRng('sim');
const seats = ROBOTS.slice(0, 5);
// Volt sits in for Rivet's book play on alternate hands, so all six habits are measured
const points = Object.fromEntries(ROBOTS.map((r) => [r.id, 0])), hands = Object.fromEntries(ROBOTS.map((r) => [r.id, 0]));
let stuck = 0, moves = 0, s = null;
const started = Date.now();
for (let k = 0; k < HANDS; k++) {
  const at = k % 2 ? [...seats.slice(0, 4), ROBOTS[5]] : seats;
  s = create({ players: 5 }, rng, s ? { shoe: s.shoe, discards: [...s.discards, ...inPlay(s)], reshuffle: s.reshuffle } : {});
  let n = 0;
  while (!s.over && n < 200) {
    const m = decide(view(s, s.turn), { persona: at[s.turn] });
    const r = apply(s, m);
    if (r.error) throw new Error(`hand ${k}: ${r.error} (${JSON.stringify(m)})`);
    s = r.state;
    n++;
  }
  moves += n;
  if (!s.over) { stuck++; continue; }
  s.results.forEach((r, seat) => { points[at[seat].id] += r.total; hands[at[seat].id]++; });
}
const secs = (Date.now() - started) / 1000;
console.log(`${HANDS} hands at five seats, ${(moves / HANDS).toFixed(1)} moves a hand, ${stuck} stuck, ${secs.toFixed(1)} s`);
for (const r of ROBOTS) console.log(`${r.name.padEnd(9)} ${(100 * points[r.id] / hands[r.id]).toFixed(2)} points per 100 hands`);
const ok = stuck === 0;
console.log(ok ? 'ok: no stuck hands' : 'PROBLEM: stuck hands');
if (!ok) process.exitCode = 1;
