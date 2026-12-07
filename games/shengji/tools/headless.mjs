// A whole hand headless, for the tests, the sim and the balance runs: the deal card by card (each seat asked whether to declare when it
// gets a card, and everyone once more when the deal is done), the close, the burial and the 25 tricks. `chooser(seat, view, state)`
// returns a move (a declaration, or null to wait, in the deal). Illegal moves are counted and replaced by the first legal one.
import { create, apply, view, legal, check, setup } from '../src/rules/shengji.js';
import { newMatch, levelFor, settle } from '../src/rules/levels.js';
import { seededRng, randomInt } from '@card/shared/rules/deck.js';

export function playHand(state0, chooser, { maxMoves = 2000 } = {}) {
  let s = state0;
  let illegal = 0, moves = 0;
  const step = (m) => {
    const r = apply(s, m);
    if (r.error) throw new Error(`${r.error}: ${JSON.stringify(m)}`);
    s = r.state;
    moves++;
    return r.events;
  };
  const ask = (seat) => {
    const m = chooser(seat, view(s, seat), s);
    if (!m) return;
    if (check(s, m)) { illegal++; return; }
    step(m);
  };
  while (s.phase === 'deal' && s.dealt < 100) {
    const [e] = step({ type: 'deal' });
    ask(e.seat);
  }
  if (s.phase === 'deal') {
    for (let k = 0; k < 4; k++) ask((s.first + k) % 4);
    step({ type: 'close' });
  }
  if (s.over) return { state: s, illegal, moves };
  while (!s.over && moves < maxMoves) {
    const seat = s.turn;
    let m = chooser(seat, view(s, seat), s);
    if (!m || check(s, m)) { illegal++; m = legal(s, seat)[0]; }
    step(m);
  }
  return { state: s, illegal, moves, stuck: !s.over };
}

/**
 * A whole match headless: hands until a team passes A (or `maxHands`). chooser as above. Returns { match, hands, illegal, stuck }.
 */
export function playMatch(seed, chooser, { options = {}, maxHands = 80 } = {}) {
  const m = newMatch(options);
  const rng = seededRng(`match-${seed}`);
  m.first = randomInt(rng, 4);
  let hands = 0, illegal = 0, stuck = 0, redeals = 0, points = [];
  while (!m.over && hands < maxHands) {
    const level = levelFor(m);
    const first = m.starter < 0 ? (m.first + hands + redeals) % 4 : m.starter;
    const s0 = create(options, seededRng(`${seed}-${hands}-${redeals}`), { first, level, starter: m.starter });
    const r = playHand(s0, chooser);
    illegal += r.illegal;
    if (r.stuck) { stuck++; hands++; continue; }
    if (r.state.redeal) { redeals++; continue; }
    const row = settle(m, { starter: r.state.starter, level: r.state.level, points: r.state.points, trump: r.state.trump }, options);
    points.push({ points: r.state.points, starterTeam: r.state.starter & 1 });
    hands++;
  }
  return { match: m, hands, illegal, stuck, redeals, points };
}

export { setup };
