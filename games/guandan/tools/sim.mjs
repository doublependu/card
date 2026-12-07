// npm run sim: robots against robots, headless, many hands. Checks no hand gets stuck, and Hard > Normal > Easy: two teams of one
// difficulty each face each other (Hard v Normal, Normal v Easy, Hard v Easy), teams swapping sides every hand, each hand with tribute
// from the one before; the share of hands won and the levels won a hand are reported (both must be in order). Then the six robots'
// personalities at Normal, to show they play differently.
//   HANDS=300 npm run sim          JUMP=4 for +4 after a 1-2
import { create, apply, view, legal } from '../src/rules/guandan.js';
import { newMatch, addResult, handLevel } from '../src/rules/levels.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const HANDS = Number(process.env.HANDS ?? 300);
const options = { jump: Number(process.env.JUMP ?? 3), simpleA: false, short: false, returnRule: 'any' };
let moves = 0, stuck = 0, slowest = 0, time = 0, decisions = 0;

/** Plays one hand; `who(seat)` gives each seat's { level, persona }. Returns the final state. */
function playHand(k, who, previous, level, dealer) {
  const rng = seededRng(`sim-${k}`);
  let s = create(options, rng, { dealer, level, previous });
  let n = 0;
  while (!s.over && n < 1500) {
    const seat = s.turn;
    const t0 = performance.now();
    const { level: lv, persona } = who(seat);
    const m = decide(view(s, seat), { level: lv, persona, seed: `${k}-${n}` });
    const dt = performance.now() - t0;
    time += dt; decisions++;
    slowest = Math.max(slowest, dt);
    const r = apply(s, m);
    if (r.error) throw new Error(`hand ${k}: ${r.error} for ${JSON.stringify(m)} (legal: ${legal(s, seat).length})`);
    s = r.state;
    n++;
  }
  moves += n;
  if (!s.over) stuck++;
  return s;
}

const started = Date.now();
const pairs = [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']];
let ok = true;
for (const [a, b] of pairs) {
  const won = { [a]: 0, [b]: 0 }, levels = { [a]: 0, [b]: 0 };
  const m = newMatch(options);
  for (let k = 0; k < HANDS; k++) {
    // Team 0 (seats 0, 2) plays `a` on even hands, `b` on odd ones
    const teamLevel = (team) => ((team === 0) === (k % 2 === 0) ? a : b);
    const who = (seat) => ({ level: DIFFICULTIES[teamLevel(seat % 2)], persona: ROBOTS[(seat + k) % 6] });
    const s = playHand(`${a}${b}-${k}`, who, m.previous, handLevel(m), k % 4);
    if (!s.over) continue;
    const r = addResult(m, s.order, options);
    const d = teamLevel(r.team);
    won[d]++;
    levels[d] += r.gain;
    levels[d === a ? b : a] -= 0;
    if (m.over) { m.over = false; m.levels = [0, 0]; m.declarers = null; m.failures = [0, 0]; }
  }
  const pa = (100 * won[a]) / HANDS;
  console.log(`${a} v ${b}: ${a} won ${pa.toFixed(1)}% of ${HANDS} hands (${(levels[a] / HANDS).toFixed(2)} levels a hand v ${(levels[b] / HANDS).toFixed(2)})`);
  if (!(won[a] > won[b] && levels[a] > levels[b])) ok = false;
}
const secs = (Date.now() - started) / 1000;
console.log(`${pairs.length * HANDS} hands: ${(moves / (pairs.length * HANDS)).toFixed(1)} moves a hand, ${stuck} stuck, ${secs.toFixed(1)} s (${(time / decisions).toFixed(2)} ms a decision, slowest ${slowest.toFixed(0)} ms)`);
ok = ok && stuck === 0;
console.log(ok ? 'ok: no stuck hands, Hard > Normal > Easy in hands won and levels won' : 'PROBLEM: stuck hands or the difficulties out of order');

// Personalities: the six robots at Normal, two teams of two drawn in turn; how often each one's team wins, and how readily it bombs
if (!process.env.NO_PERSONAS) {
  const P = Math.min(HANDS, 240);
  const won = ROBOTS.map(() => 0), sat = ROBOTS.map(() => 0), bombs = ROBOTS.map(() => 0);
  for (let k = 0; k < P; k++) {
    const ids = [0, 1, 2, 3].map((i) => (k + i * (1 + (k % 5))) % 6);
    const uniq = [...new Set(ids)];
    while (uniq.length < 4) uniq.push([0, 1, 2, 3, 4, 5].find((x) => !uniq.includes(x)));
    const rng = seededRng(`persona-${k}`);
    let s = create(options, rng, { dealer: k % 4, level: k % 13 });
    let n = 0;
    while (!s.over && n < 1500) {
      const seat = s.turn;
      const mv = decide(view(s, seat), { level: DIFFICULTIES.normal, persona: ROBOTS[uniq[seat]], seed: `p${k}-${n}` });
      if (mv.type === 'play' && /^(bomb|sflush|jokers)/.test(mv.as ?? '')) bombs[uniq[seat]]++;
      s = apply(s, mv).state;
      n++;
    }
    uniq.forEach((r) => sat[r]++);
    for (const seat of [0, 1, 2, 3]) if (seat % 2 === s.order[0] % 2) won[uniq[seat]]++;
  }
  for (let r = 0; r < 6; r++) console.log(`${ROBOTS[r].name.padEnd(9)} on the winning team in ${(100 * won[r] / sat[r]).toFixed(1)}% of ${sat[r]} hands; ${(bombs[r] / sat[r]).toFixed(2)} bombs a hand`);
}
if (!ok) process.exitCode = 1;
