// npm run balance: a play strategy (tools/policies.mjs) in your seat, South, with a robot partner (one notch better on Easy and Normal, as
// in the game) against two robots of each difficulty, over whole Chicagos (MiniBridge matches with MODE=mini), headless. The plan's
// targets: Solid with its robot partner ahead on the Chicago sheet against Easy, about level against Normal. It also estimates how long a
// deal takes at the table, from the moves made (the target: 3-6 minutes a deal, MiniBridge 3-5).
//   CHICAGOS=40 npm run balance [-- solid]
//   MODE=mini npm run balance
import { create, apply, view, legal, declarerTricks, controllerOf } from '../src/rules/bridge.js';
import { newChicago, scoreChicago, chicagoDealer, CHICAGO_VUL, newMiniMatch, scoreMini } from '../src/rules/scoring.js';
import { decide } from '../src/bots/decide.js';
import { solve } from '../src/bots/dds.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS, partnerLevel } from '@card/shared/bots/robots.js';
import { POLICIES } from './policies.mjs';

const CHICAGOS = Number(process.env.CHICAGOS ?? 30);
const MODE = process.env.MODE ?? 'bridge';
const only = process.argv[2];
const LEVELS = ['easy', 'normal', 'hard'];
// Average N-S score a match: Solid should be ahead of Easy (more than +100 a Chicago) and about level with Normal (within ±250)
const TARGETS = { solid: { easy: [100, Infinity], normal: [-250, 250] }, novice: {}, learner: { easy: [100, Infinity] } };

// Seconds at the table, for the estimate: your decisions (a call ~6 s, a card ~4 s), a robot's thinking and its card's flight, a trick
// being gathered, and the shuffle, deal and result card
const PACE = { call: 6, card: 4, robotCall: 0.9, robotCard: 1.1, trick: 1, deal: 25 };

const same = (a, b) => a.type === b.type && (a.call ?? null) === (b.call ?? null) && (a.cards?.[0] ?? null) === (b.cards?.[0] ?? null)
  && (a.points ?? null) === (b.points ?? null) && (a.strain ?? null) === (b.strain ?? null) && (a.game ?? null) === (b.game ?? null);

function playDeal(policy, level, seed, { dealer, vul }) {
  let s = create({ mode: MODE }, seededRng(seed), { dealer, vul });
  let n = 0, illegal = 0, seconds = PACE.deal;
  while (!s.over && n < 400) {
    const seat = s.phase === 'play' ? controllerOf(s, s.turn) : s.phase === 'choose' ? s.declarer : s.turn;
    const v = view(s, seat);
    let m = seat === 0 ? policy(v) : decide(v, { level: DIFFICULTIES[seat === 2 ? partnerLevel(level) : level], persona: ROBOTS[seat], seed: `${seed}-${n}` });
    if (m?.type === 'claim') {
      // The table checks a robot's claim against the real cards
      const left = 13 - s.tricks.length;
      const real = solve({ hands: s.hands, trump: s.contract.strain, leader: s.turn, trick: [] }, { side: s.declarer & 1 });
      if (!(real >= m.tricks && m.tricks === left)) m = m.fallback;
    }
    const moves = legal(s, seat);
    if (!m || (m.type !== 'claim' && !moves.some((x) => same(x, m)))) { illegal++; m = moves[0]; }
    const card = s.phase === 'play';
    seconds += seat === 0 ? (card ? PACE.card : PACE.call) : (card ? PACE.robotCard : PACE.robotCall);
    const r = apply(s, m);
    if (r.error) throw new Error(`${seed}: ${r.error} ${JSON.stringify(m)}`);
    if (r.events.some((e) => e.type === 'trick')) seconds += PACE.trick;
    s = r.state;
    n++;
  }
  return { state: s, illegal, seconds };
}

function playMatch(policy, level, seed) {
  const m = MODE === 'mini' ? newMiniMatch(4) : newChicago();
  let dealt = 0, illegal = 0, seconds = 0, declared = 0, made = 0, defended = 0, beaten = 0, deals = 0;
  while (!m.over && dealt < 16) {
    const k = m.played;
    const dealer = MODE === 'mini' ? (2 + dealt) % 4 : chicagoDealer(k);
    const vul = MODE === 'mini' ? [false, false] : CHICAGO_VUL[k];
    const r = playDeal(policy, level, `${seed}-${dealt}`, { dealer, vul });
    dealt++;
    illegal += r.illegal;
    seconds += r.seconds;
    const s = r.state;
    if (s.passedOut || s.redeal || !s.contract) continue;
    deals++;
    const tricks = declarerTricks(s);
    const row = MODE === 'mini' ? scoreMini(m, s.contract, tricks) : scoreChicago(m, s.contract, tricks, { deal: s.deal, useHonours: true });
    if (MODE === 'mini' && m.played >= m.deals) m.over = true;
    if ((s.declarer & 1) === 0) { declared++; if (row.made) made++; } else { defended++; if (!row.made) beaten++; }
  }
  return { net: m.totals[0] - m.totals[1], illegal, seconds, dealt, deals, declared, made, defended, beaten };
}

const policies = only ? [only] : ['solid', 'novice', 'learner'];
let ok = true;
const started = Date.now();
console.log(`${CHICAGOS} ${MODE === 'mini' ? 'MiniBridge matches' : 'Chicagos'} (4 deals each) per row; your partner is a notch better on Easy and Normal`);
console.log('strategy  robots  won%   N-S net a match   declared (made)   defended (beat)   min a deal   target');
for (const name of policies) {
  for (const level of LEVELS) {
    let won = 0, net = 0, illegal = 0, seconds = 0, dealt = 0, deals = 0, declared = 0, made = 0, defended = 0, beaten = 0;
    for (let i = 0; i < CHICAGOS; i++) {
      const r = playMatch(POLICIES[name], level, `bal-${MODE}-${i}`);
      if (r.net > 0) won++;
      net += r.net; illegal += r.illegal; seconds += r.seconds; dealt += r.dealt; deals += r.deals;
      declared += r.declared; made += r.made; defended += r.defended; beaten += r.beaten;
    }
    const avg = net / CHICAGOS;
    const target = TARGETS[name]?.[level];
    const hit = !target || (avg >= target[0] && avg <= target[1]);
    if (!hit || illegal) ok = false;
    const t = target ? `${target[0] === -Infinity ? '' : target[0]}..${target[1] === Infinity ? '' : target[1]} ${hit ? 'ok' : 'MISSED'}` : '';
    console.log(`${name.padEnd(9)} ${level.padEnd(7)} ${String(Math.round((100 * won) / CHICAGOS)).padStart(4)}   ${avg.toFixed(0).padStart(15)}   ${`${declared} (${made})`.padStart(15)}   ${`${defended} (${beaten})`.padStart(15)}   ${(seconds / dealt / 60).toFixed(1).padStart(10)}   ${t}${illegal ? `  ${illegal} illegal` : ''}`);
  }
}
console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
console.log(ok ? 'ok: targets met' : 'PROBLEM: a target missed (or an illegal move)');
if (!ok) process.exitCode = 1;
