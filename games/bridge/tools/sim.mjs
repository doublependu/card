// npm run sim: robots against robots, headless. Checks no deal gets stuck and no robot makes an illegal move, and Hard > Normal > Easy:
// each difficulty partners itself against another (both pairings, seats swapped), over the same deals, and the side's Chicago-style
// score per deal is compared. Also reports how close Hard's card play comes to the double-dummy result.
//   DEALS=200 npm run sim
//   MODE=mini npm run sim
import { create, apply, view, legal, declarerTricks } from '../src/rules/bridge.js';
import { contractResult } from '../src/rules/scoring.js';
import { decide } from '../src/bots/decide.js';
import { solve } from '../src/bots/dds.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const DEALS = Number(process.env.DEALS ?? 120);
const MODE = process.env.MODE ?? 'bridge';
const PAR = process.env.PAR !== '0';

/** Plays a deal: levels[side] for each side's robots. Returns { state, moves, illegal } */
export function playDeal(k, levels, { mode = MODE, vul = [false, false], dealer = k % 4 } = {}) {
  const rng = seededRng(`sim-${k}`);
  let s = create({ mode }, rng, { dealer, vul });
  let n = 0, illegal = 0;
  while (!s.over && n < 400) {
    const seat = s.phase === 'play' ? (s.turn === s.dummy ? s.declarer : s.turn) : s.turn;
    const lvl = DIFFICULTIES[levels[seat & 1]];
    let m = decide(view(s, seat), { level: lvl, persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
    if (m?.type === 'claim') {
      // The table checks claims against the real cards (the robots only claim certain tricks)
      const left = 13 - s.tricks.length;
      const pos = { hands: s.hands, trump: s.contract.strain, leader: s.turn, trick: [] };
      const real = solve(pos, { side: s.declarer & 1 });
      if (real >= m.tricks && m.tricks === left) { /* fine */ } else { m = m.fallback; }
    }
    const moves = legal(s, seat);
    const ok = m && (m.type === 'claim' || moves.some((x) => x.type === m.type && JSON.stringify(x.cards ?? x.call ?? x.points ?? [x.game, x.strain]) === JSON.stringify(m.cards ?? m.call ?? m.points ?? [m.game, m.strain])));
    if (!ok) { illegal++; m = moves[0]; }
    const r = apply(s, m);
    if (r.error) throw new Error(`deal ${k}: ${r.error} ${JSON.stringify(m)}`);
    s = r.state;
    n++;
  }
  return { state: s, moves: n, illegal };
}

const sideScore = (s, side, vul) => {
  if (!s.contract) return 0;
  const res = contractResult(s.contract, declarerTricks(s), vul);
  return res.scores[side];
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const started = Date.now();
  let stuck = 0, illegal = 0, moves = 0, passed = 0, claims = 0;
  const pairs = [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']];
  const net = Object.fromEntries(pairs.map((p) => [p.join('>'), 0]));
  const tricksDiff = Object.fromEntries(pairs.map((p) => [p.join('>'), 0]));
  let parN = 0, parDiff = 0, parAbs = 0;
  for (let k = 0; k < DEALS; k++) {
    for (const [a, b] of pairs) {
      for (const flip of [0, 1]) {
        const levels = flip ? [b, a] : [a, b];
        const vul = [k % 4 === 1 || k % 4 === 3, k % 4 >= 2];
        const { state: s, moves: n, illegal: bad } = playDeal(k, levels, { vul });
        moves += n; illegal += bad;
        if (!s.over) { stuck++; continue; }
        if (s.passedOut || s.redeal) { passed++; continue; }
        if (s.claimed) claims++;
        const aSide = flip ? 1 : 0;
        net[`${a}>${b}`] += sideScore(s, aSide, vul) / 2;
        const declA = (s.declarer & 1) === aSide;
        tricksDiff[`${a}>${b}`] += (declA ? 1 : -1) * declarerTricks(s) / 2;
      }
    }
    // Hard all round against double dummy, from the opening lead
    if (PAR && k < Math.min(DEALS, Number(process.env.PARDEALS ?? 40))) {
      const { state: s } = playDeal(k, ['hard', 'hard']);
      if (s.contract && !s.passedOut) {
        const dd = solve({ hands: s.deal, trump: s.contract.strain, leader: (s.declarer + 1) & 3, trick: [] }, { side: s.declarer & 1 });
        parN++; parDiff += declarerTricks(s) - dd; parAbs += Math.abs(declarerTricks(s) - dd);
      }
    }
  }
  const secs = (Date.now() - started) / 1000;
  console.log(`${DEALS} deals × ${pairs.length * 2} tables (${MODE}), ${(moves / (DEALS * pairs.length * 2)).toFixed(1)} moves a deal, ${stuck} stuck, ${illegal} illegal robot moves, ${passed} passed out/redealt, ${claims} claims, ${secs.toFixed(1)} s`);
  for (const p of pairs) console.log(`${p[0].padEnd(6)} vs ${p[1].padEnd(6)}: ${(net[p.join('>')] / DEALS).toFixed(0).padStart(5)} points a deal to ${p[0]}`);
  if (parN) console.log(`Hard all round vs double dummy: declarer ${(parDiff / parN >= 0 ? '+' : '')}${(parDiff / parN).toFixed(2)} tricks on average (mean miss ${(parAbs / parN).toFixed(2)}) over ${parN} deals`);
  const order = net['hard>normal'] > 0 && net['normal>easy'] > 0 && net['hard>easy'] > 0;
  const ok = stuck === 0 && illegal === 0 && order;
  console.log(ok ? 'ok: no stuck deals, no illegal moves, Hard > Normal > Easy' : 'PROBLEM: stuck deals, illegal moves or the difficulties out of order');
  if (!ok) process.exitCode = 1;
}
