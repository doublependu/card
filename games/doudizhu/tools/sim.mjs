// npm run sim: robots against robots, headless, thousands of hands. Checks that no hand gets stuck, that Hard > Normal > Easy (each
// difficulty takes one of the three seats, rotating, and its points per hand are reported), and that the landlord wins 40-50% of hands
// among robots of one level (the plan's target). Then each robot's personality at Normal, to show they bid and bomb differently.
//   HANDS=1200 npm run sim          LEVEL=hard for the landlord share at another level; NO_PERSONAS=1 to skip the personalities
import { create, apply, view, score } from '../src/rules/doudizhu.js';
import { decide } from '../src/bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const HANDS = Number(process.env.HANDS ?? 1200);
const SAME = process.env.LEVEL ?? 'normal';

/** Plays one hand (redealing while everyone passes); levels[seat] and personas[seat]. Returns the final state and its move count. */
function playHand(seed, levels, personas, dealer, stats) {
  const rng = seededRng(seed);
  let s, n = 0;
  for (let deal = 0; deal < 20; deal++) {
    s = create({}, rng, { dealer: (dealer + deal) % 3 });
    while (!s.over && n < 800) {
      const seat = s.turn;
      const t0 = performance.now();
      const m = decide(view(s, seat), { level: DIFFICULTIES[levels[seat]], persona: personas[seat], seed: `${seed}-${n}` });
      stats.slowest = Math.max(stats.slowest, performance.now() - t0);
      const r = apply(s, m);
      if (r.error) throw new Error(`${seed}: ${r.error} for ${JSON.stringify(m)}`);
      s = r.state;
      n++;
    }
    if (!s.redeal) break;
    stats.redeals++;
  }
  return { s, n };
}

const stats = { slowest: 0, redeals: 0 };
const started = Date.now();
// 1. Easy, Normal and Hard at one table, seats rotating
const points = { easy: 0, normal: 0, hard: 0 }, won = { easy: 0, normal: 0, hard: 0 }, lord = { easy: 0, normal: 0, hard: 0 }, lordWon = { easy: 0, normal: 0, hard: 0 };
let moves = 0, stuck = 0;
const order = ['easy', 'normal', 'hard'];
for (let k = 0; k < HANDS; k++) {
  const levels = [0, 1, 2].map((seat) => order[(seat + k) % 3]);
  const personas = [0, 1, 2].map((seat) => ROBOTS[(seat + Math.floor(k / 3)) % 6]);
  const { s, n } = playHand(`sim-${k}`, levels, personas, k % 3, stats);
  moves += n;
  if (!s.over || s.redeal) { stuck++; continue; }
  const sc = score(s);
  sc.forEach((x, seat) => { points[levels[seat]] += x; if (x > 0) won[levels[seat]]++; });
  lord[levels[s.landlord]]++;
  if (s.winner === s.landlord) lordWon[levels[s.landlord]]++;
}
const secs = (Date.now() - started) / 1000;
console.log(`${HANDS} hands, Easy v Normal v Hard: ${(moves / HANDS).toFixed(1)} moves a hand, ${stuck} stuck, ${stats.redeals} redeals, ${secs.toFixed(1)} s (${((secs * 1000) / moves).toFixed(2)} ms a move, slowest ${stats.slowest.toFixed(0)} ms)`);
for (const d of order) {
  console.log(`${d.padEnd(7)} ${(points[d] / HANDS).toFixed(2).padStart(6)} points a hand, won ${(100 * won[d] / HANDS).toFixed(1)}% of hands; landlord in ${(100 * lord[d] / HANDS).toFixed(0)}%, winning ${(100 * lordWon[d] / Math.max(1, lord[d])).toFixed(0)}% of those`);
}
const ordered = stuck === 0 && points.hard > points.normal && points.normal > points.easy;

// 2. The landlord's share among robots of one level (the plan: 40-50%)
const H2 = Math.min(HANDS, 900);
let lw = 0, played = 0, springs = 0, antis = 0, bombs = 0, stake = 0;
const bids = [0, 0, 0, 0];
for (let k = 0; k < H2; k++) {
  const personas = [0, 1, 2].map((seat) => ROBOTS[(seat + k) % 6]);
  const { s } = playHand(`share-${k}`, [SAME, SAME, SAME], personas, k % 3, stats);
  if (!s.over || s.redeal) continue;
  played++;
  if (s.winner === s.landlord) lw++;
  if (s.spring) springs++;
  if (s.antiSpring) antis++;
  bombs += s.bombs;
  stake += s.stake;
  bids[s.bid]++;
}
const share = (100 * lw) / played;
console.log(`${played} hands at ${SAME}: the landlord won ${share.toFixed(1)}% (target 40-50%); bids 1/2/3: ${bids.slice(1).map((b) => `${(100 * b / played).toFixed(0)}%`).join(' / ')}; ${(bombs / played).toFixed(2)} bombs a hand; springs ${(100 * springs / played).toFixed(1)}%, anti-springs ${(100 * antis / played).toFixed(1)}%; stake ${(stake / played).toFixed(1)} a hand`);
const shareOk = share >= 40 && share <= 50;

// 3. Personalities at Normal: how often each bids, wins as landlord, and bombs
if (!process.env.NO_PERSONAS) {
  const P = Math.min(HANDS, 600);
  const sat = ROBOTS.map(() => 0), asLord = ROBOTS.map(() => 0), lordWins = ROBOTS.map(() => 0), pts = ROBOTS.map(() => 0), bombed = ROBOTS.map(() => 0);
  for (let k = 0; k < P; k++) {
    const who = [0, 1, 2].map((i) => (k + i * 2) % 6);
    const { s } = playHand(`persona-${k}`, ['normal', 'normal', 'normal'], who.map((r) => ROBOTS[r]), k % 3, stats);
    if (!s.over || s.redeal) continue;
    who.forEach((r, seat) => { sat[r]++; pts[r] += s.scores[seat]; });
    asLord[who[s.landlord]]++;
    if (s.winner === s.landlord) lordWins[who[s.landlord]]++;
    for (const e of s.log) if (e.combo && (e.combo.type === 'bomb' || e.combo.type === 'rocket')) bombed[who[e.seat]]++;
  }
  for (let r = 0; r < 6; r++) {
    console.log(`${ROBOTS[r].name.padEnd(9)} landlord in ${(100 * asLord[r] / sat[r]).toFixed(0)}% of ${sat[r]} hands (won ${(100 * lordWins[r] / Math.max(1, asLord[r])).toFixed(0)}%), ${(pts[r] / sat[r]).toFixed(2)} points a hand, ${(bombed[r] / sat[r]).toFixed(2)} bombs a hand`);
  }
}
console.log(ordered ? 'ok: no stuck hands, Hard > Normal > Easy in points' : 'PROBLEM: stuck hands or the difficulties out of order');
console.log(shareOk ? 'ok: the landlord’s share is in 40-50%' : 'PROBLEM: the landlord’s share is outside 40-50%');
if (!ordered || !shareOk) process.exitCode = 1;
