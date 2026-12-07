// Guandan: the card order at each level, every kind of play (wilds included) and how they compare, the bombs' order, every play in a
// hand (checked against brute force), tribute and its return, jiefeng, the end of a hand and its finish, the levels and the A rules,
// the reducer's invariants over many random hands, the view, robots that never make an illegal move (and play with their partner), the
// browser strategies' policies, and the explanations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL, isWild, levelKey, sortCards, interpret, beats, options, describe, allPlays, create, apply, legal, check, view, legalFromView,
  tributeOptions, returnOptions, tributePlan, handResult, readSelection, whyNotACombo, engine, partnerOf, arrange, BJ, RJ
} from '../src/rules/guandan.js';
import { newMatch, addResult, handLevel, ACE_LEVEL, SHORT_START } from '../src/rules/levels.js';
import { decide, scoreMoves, groupHand, COACH_LEVEL } from '../src/bots/decide.js';
import { makePlanner, unseenFor, planGroups } from '../src/bots/plan.js';
import { search } from '../src/bots/search.js';
import { explainBeat, explainHand } from '../src/explain.js';
import { POLICIES } from '../tools/policies.mjs';
import { seededRng, deckForHands, randomInt } from '@card/shared/rules/deck.js';
import { parseCard as C, parseCards as P, faceOf } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS, COACH } from '@card/shared/bots/robots.js';

const LV = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8, J: 9, Q: 10, K: 11, A: 12 };
/** Every reading of some cards at a level, as ids: 'pair:7', 'bomb5:13', 'straight:3' */
const K = (s, level = 0) => interpret(P(s), LV[level] ?? level).map((c) => c.id);
const I = (s, level = 0) => interpret(P(s), LV[level] ?? level)[0];
const PERFECT = { mistakes: 0, memory: 1, search: 0 };

/** A deal where seat i gets hands[i] first (the rest at random, 27 each) */
function stacked(hands, { level = 0, previous = null, leader = 0, dealer = 3, options: o = {} } = {}) {
  const deck = deckForHands(hands.map((h) => P(h)), ALL, seededRng(2), { first: (dealer + 1) % 4 });
  return create(o, seededRng(1), { deck, dealer, level, previous, leader: previous ? null : leader });
}
/** A hand already under way: each seat holds only these cards, the rest played; `turn` moves first; `out` are out already */
function midway(hands, { level = 0, turn = 0, out = [] } = {}) {
  const s = stacked(hands, { level });
  s.hands = s.hands.map((x, i) => x.slice(0, P(hands[i]).length));
  const held = new Set(s.hands.flat());
  s.played = ALL.filter((c) => !held.has(c));
  engine.start(s, turn);
  s.leads = 1;
  s.out = out.slice();
  return s;
}
const go = (s, move) => {
  const r = apply(s, move);
  assert.ok(!r.error, r.error);
  return r;
};
const play = (s, seat, cards, as) => go(s, { type: 'play', seat, cards: P(cards), as });
const pass = (s, seat) => go(s, { type: 'pass', seat });
const subsets = (arr, max) => {
  const out = [];
  const n = arr.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const pick = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) pick.push(arr[i]);
    if (pick.length <= max) out.push(pick);
  }
  return out;
};

// --- the cards ---

test('two decks with four jokers: 108 distinct cards', () => {
  assert.equal(ALL.length, 108);
  assert.equal(new Set(ALL).size, 108);
  assert.equal(ALL.filter((c) => faceOf(c) === BJ || faceOf(c) === RJ).length, 4);
});

test('the order at a level: 2 … A, then the level’s rank, then black and red jokers; the level’s two hearts are wild', () => {
  const level = LV[7];
  assert.ok(levelKey(C('7c'), level) > levelKey(C('Ac'), level));
  assert.ok(levelKey(C('BJ'), level) > levelKey(C('7s'), level));
  assert.ok(levelKey(C('RJ'), level) > levelKey(C('BJ'), level));
  assert.ok(levelKey(C('8c'), level) > levelKey(C('6c'), level));
  assert.ok(isWild(C('7h'), level) && isWild(C('7h#1'), level));
  assert.ok(!isWild(C('7s'), level) && !isWild(C('8h'), level) && !isWild(C('7h'), LV[8]));
  assert.deepEqual(sortCards(P('RJ 7h 7c Ac 2d BJ'), level), P('2d Ac 7c 7h BJ RJ'));
});

// --- the plays ---

test('singles, pairs and triples (joker pairs one colour only)', () => {
  assert.deepEqual(K('9c'), ['single:7']);
  assert.deepEqual(K('9c 9s#1'), ['pair:7']);
  assert.deepEqual(K('9c 9s 9d'), ['triple:7']);
  assert.deepEqual(K('BJ BJ#1'), ['pair:14']);
  assert.deepEqual(K('RJ RJ#1'), ['pair:15']);
  assert.deepEqual(K('BJ RJ'), []);
  assert.deepEqual(K('9c 10c'), []);
  assert.match(whyNotACombo(P('BJ RJ'), 0), /same colour/);
  assert.match(whyNotACombo(P('9c 10c'), 0), /same rank/);
});

test('full houses: a triple and any pair (jokers too), ranked by the triple', () => {
  assert.deepEqual(K('3c 3d 3s 9c 9d'), ['fullhouse:1']);
  assert.deepEqual(K('5c 5d 5s BJ BJ#1'), ['fullhouse:3']);
  assert.deepEqual(K('5c 5d 5s BJ RJ'), []);
  assert.ok(beats(I('9c 9d 9s 3c 3d'), I('8c 8d 8s Ac Ad')));
  assert.ok(!beats(I('8c 8d 8s Ac Ad'), I('9c 9d 9s 3c 3d')));
  // Five of one rank is a bomb, not a full house
  assert.deepEqual(K('5c 5d 5s 5h 5c#1'), ['bomb5:3']);
});

test('straights: exactly five in a row, A low or high, never round the corner; the level card in its own place', () => {
  assert.deepEqual(K('Ac 2d 3s 4c 5d'), ['straight:0']);
  assert.deepEqual(K('10c Jd Qs Kc Ad'), ['straight:9']);
  assert.deepEqual(K('Jc Qd Ks Ac 2d'), []);
  assert.deepEqual(K('3c 4d 5s 6c'), []);
  assert.deepEqual(K('3c 4d 5s 6c 7d 8s'), []);
  // At level 7 the 7 still sits between 6 and 8 in a run
  assert.deepEqual(K('5c 6d 7s 8c 9d', 7), ['straight:4']);
  assert.ok(beats(I('4c 5d 6s 7c 8d'), I('3c 4d 5s 6c 7d')));
  assert.ok(!beats(I('Ac 2d 3s 4c 5d'), I('2c 3d 4s 5c 6d')));
  assert.ok(beats(I('10c Jd Qs Kc Ad'), I('9c 10d Js Qc Kd')));
});

test('tubes (three pairs in a row) and plates (two triples in a row)', () => {
  assert.deepEqual(K('3c 3d 4c 4d 5c 5d'), ['tube:2']);
  assert.deepEqual(K('Ac Ad 2c 2d 3c 3d'), ['tube:0']);
  assert.deepEqual(K('Qc Qd Kc Kd Ac Ad'), ['tube:11']);
  assert.deepEqual(K('Kc Kd Ac Ad 2c 2d'), []);
  assert.deepEqual(K('7c 7d 7s 8c 8d 8s'), ['plate:6']);
  assert.deepEqual(K('Ac Ad As 2c 2d 2s'), ['plate:0']);
  assert.deepEqual(K('3c 3d 4c 4d 6c 6d'), []);
  assert.ok(beats(I('4c 4d 5c 5d 6c 6d'), I('3c 3d 4c 4d 5c 5d')));
  assert.ok(!beats(I('7c 7d 7s 8c 8d 8s'), I('3c 3d 4c 4d 5c 5d')));
});

test('wilds stand for any card but a joker, and can make several plays', () => {
  // Level 7: the 7♥ fills in
  assert.deepEqual(K('9c 7h', 7), ['pair:7']);
  assert.deepEqual(K('9c 9d 7h', 7), ['triple:7']);
  assert.deepEqual(K('3c 3d 7h 9c 9d', 7), ['fullhouse:7', 'fullhouse:1']);
  assert.deepEqual(K('4c 4d 5c 5d 7h 7h#1', 7), ['plate:3', 'tube:3', 'tube:2']);
  assert.deepEqual(K('4c 5d 7h 6c 8d', 7), ['straight:3']);
  assert.deepEqual(K('BJ 7h', 7), []);
  // Two wilds alone: a pair of the level's rank
  assert.deepEqual(K('7h 7h#1', 7), ['pair:13']);
  // A wild with four naturals of one suit in a row: a straight flush (the straight it could also be is never worth choosing)
  assert.deepEqual(options(P('3s 4s 5s 6s 7h'), LV[7]).map((c) => c.id), ['sflush:2']);
  // A tube or a plate: both are worth choosing
  assert.deepEqual(options(P('4c 4d 5c 5d 7h 7h#1'), LV[7]).map((c) => c.id), ['plate:3', 'tube:3']);
});

test('bombs: four < five < straight flush < six … ten of a kind < four jokers; same size by rank, the level’s rank highest', () => {
  const four = I('9c 9d 9s 9h'), fourA = I('Ac Ad As Ah'), five2 = I('2c 2d 2s 2h 2c#1');
  const sf = I('5s 6s 7s 8s 9s'), sfHigh = I('6s 7s 8s 9s 10s'), six3 = I('3c 3d 3s 3h 3c#1 3d#1'), jokers = I('BJ BJ#1 RJ RJ#1');
  const ten = I('4c 4d 4s 4h 4c#1 4d#1 4s#1 4h#1 2h 2h#1');
  assert.ok([four, fourA, five2, sf, six3, jokers, ten].every((c) => c.bomb));
  assert.equal(ten.id, 'bomb10:2');
  const order = [four, fourA, five2, sf, sfHigh, six3, ten, jokers];
  for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++) assert.equal(beats(order[i], order[j]), i > j, `${order[i].id} v ${order[j].id}`);
  // At level 9, four 9s beat four aces
  assert.ok(beats(I('9c 9d 9s 9h', 9), I('Ac Ad As Ah', 9)));
  // Any bomb beats any ordinary play; nothing ordinary beats a bomb
  assert.ok(beats(four, I('10c Jd Qs Kc Ad')) && beats(four, I('RJ')));
  assert.ok(!beats(I('RJ RJ#1'), four));
  // Different kinds don't beat each other
  assert.ok(!beats(I('9c 9d'), I('3c')) && !beats(I('3c 3d 4c 4d 5c 5d'), I('Ac Ad As 2c 2d 2s')));
});

test('describe names each play, with the wilds it uses (not when a wild is simply a level card)', () => {
  const d = (s, level = 0) => describe(I(s, level), LV[level] ?? level, P(s));
  assert.equal(d('9c'), '9♣');
  assert.equal(d('RJ'), 'Red joker');
  assert.equal(d('9c 9d'), 'Pair of 9s');
  assert.equal(d('9c 9d 7h', 7), 'Three 9s, using 7♥');
  assert.equal(d('3c 3d 3s 9c 9d'), 'Full house, three 3s');
  assert.equal(d('Ac 2d 3s 4c 5d'), 'Straight, A to 5');
  assert.equal(d('3c 3d 4c 4d 5c 5d'), 'Tube, 3s to 5s');
  assert.equal(d('7c 7d 7s 8c 8d 8s'), 'Plate, 7s and 8s');
  assert.equal(d('9c 9d 9s 9h 9c#1 9d#1'), 'Bomb: six 9s');
  assert.match(d('5s 6s 7s 8s 9s'), /^Straight flush, ♠ 5 to 9$/);
  assert.equal(d('BJ BJ#1 RJ RJ#1'), 'Four jokers');
  assert.equal(d('7c 7d 7s 7h', 7), 'Bomb: four 7s');
  assert.equal(d('7c 7h', 7), 'Pair of 7s');
});

test('a play lies on the table in order: runs in run order (wilds in their places), a full house’s three first', () => {
  const show = (s, level = 0) => arrange(P(s), I(s, level), LV[level] ?? level);
  assert.deepEqual(show('3h 4d 6h 7h 5d', 5), P('3h 4d 5d 6h 7h'));
  assert.deepEqual(show('Ac 2d 3s 4c 5d'), P('Ac 2d 3s 4c 5d'));
  assert.deepEqual(show('Kc 10d Ad Qs Jc'), P('10d Jc Qs Kc Ad'));
  assert.deepEqual(show('4c 4d 5c 5d 7h 7h#1', 7), P('4c 4d 7h 5c 5d 7h#1'));
  assert.deepEqual(show('3c 3d 9c 9d 7h', 7), P('9c 9d 7h 3c 3d'));
  assert.deepEqual(show('Ac Ad 3c 3d 3s'), P('3c 3d 3s Ac Ad'));
});

test('allPlays finds every play a hand can make, and only real ones (brute force over every subset)', () => {
  const rng = seededRng('brute');
  for (let k = 0; k < 14; k++) {
    const level = randomInt(rng, 13);
    // 12 cards, with both wilds in some hands, and some low ranks for runs
    const pool = ALL.slice().sort(() => rng() / 4294967296 - 0.5);
    const hand = pool.slice(0, 12);
    if (k % 2 === 0) for (const c of [level * 4 + 2, 54 + level * 4 + 2]) if (!hand.includes(c)) hand[hand.length - 1 - (c >= 54 ? 1 : 0)] = c;
    if (k % 3 === 0) hand.splice(0, 6, ...P('3c 3d 4c 4s 5s 6s'));
    const uniq = [...new Set(hand)];
    const tops = [null, I('4c'), I('5c 5d'), I('3c 3d 4c 4d 5c 5d'), I('2c 3d 4s 5c 6d'), I('9c 9d 9s 9h')];
    for (const top of tops) {
      const want = new Set();
      for (const sub of subsets(uniq, 10)) for (const c of options(sub, level, top)) want.add(c.id);
      const got = allPlays(uniq, level, top);
      for (const p of got) {
        assert.ok(p.cards.every((c) => uniq.includes(c)), 'cards from the hand');
        assert.ok(interpret(p.cards, level).some((c) => c.id === p.combo.id), `${p.combo.id} is what the cards make`);
        if (top) assert.ok(beats(p.combo, top));
      }
      assert.deepEqual([...new Set(got.map((p) => p.combo.id))].sort(), [...want].sort(), `level ${level}, top ${top?.id}: ${uniq.join(',')}`);
    }
  }
});

test('legal moves: plays weakest first with their reading (`as`); pass only when following', () => {
  const s = midway(['3c 3d 4c 4d 5c 5d 9s', '6c 6d', 'Kd', 'Qc'], { turn: 0 });
  const moves = legal(s, 0);
  assert.ok(moves.every((m) => m.type === 'play' && m.as));
  assert.ok(!moves.some((m) => m.type === 'pass'));
  assert.ok(moves.some((m) => m.as === 'tube:2'));
  const r = play(s, 0, '3c 3d', 'pair:1');
  const follow = legal(r.state, 1);
  assert.deepEqual(follow.map((m) => m.as ?? m.type), ['pair:4', 'pass']);
  assert.equal(legal(r.state, 0).length, 0);
});

test('a move must say what it plays when the wilds allow more than one reading; a wrong reading is refused', () => {
  const s = midway(['4c 4d 5c 5d 7h 7h#1 9s', '6c 6d 6s 7c 7d 7s', 'Kd', 'Qc'], { level: LV[7], turn: 0 });
  assert.match(check(s, { type: 'play', seat: 0, cards: P('4c 4d 5c 5d 7h 7h#1'), as: 'straight:2' }), /can’t make that play/);
  const r = play(s, 0, '4c 4d 5c 5d 7h 7h#1', 'tube:2');
  assert.equal(r.state.top.combo.id, 'tube:2');
  // Seat 1's plate can't beat a tube
  assert.ok(!legal(r.state, 1).some((m) => m.as?.startsWith('plate')));
  const r2 = play(s, 0, '4c 4d 5c 5d 7h 7h#1', 'plate:3');
  assert.ok(legal(r2.state, 1).some((m) => m.as === 'plate:5'));
});

test('readSelection: the options a selection can be now, or why not', () => {
  const s = midway(['4c 4d 5c 5d 7h 7h#1 9s 9d', '6c 6d', 'Kd', 'Qc'], { level: LV[7], turn: 0 });
  assert.deepEqual(readSelection(s, 0, P('4c 4d 5c 5d 7h 7h#1')).options.map((c) => c.id), ['plate:3', 'tube:3']);
  assert.match(readSelection(s, 0, P('9s 4c')).why, /same rank/);
  const r = play(s, 0, '9s 9d', 'pair:7');
  assert.equal(readSelection(r.state, 1, P('6c 6d')).options.length, 0);
  assert.match(readSelection(r.state, 1, P('6c 6d')).why, /doesn’t beat/);
});

// --- the hand ---

test('the deal: 27 each; in the first hand a turned-up card’s holder leads', () => {
  const s = create({}, seededRng(5), { dealer: 3, level: 0 });
  assert.deepEqual(s.hands.map((h) => h.length), [27, 27, 27, 27]);
  assert.equal(new Set(s.hands.flat()).size, 108);
  assert.ok(s.turnUp !== null);
  assert.ok(s.hands[s.turn].includes(s.turnUp));
  assert.equal(s.phase, 'play');
});

test('play goes anticlockwise (seat order); a round ends when the others all pass, and the winner leads', () => {
  const s = midway(['3c 9s', '5c Js', 'Kd Qd', '7c 8c'], { turn: 0 });
  let r = play(s, 0, '3c');
  assert.equal(r.state.turn, 1);
  r = play(r.state, 1, '5c');
  r = pass(r.state, 2);
  r = pass(r.state, 3);
  r = pass(r.state, 0);
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 1));
  assert.equal(r.state.turn, 1);
  assert.equal(r.state.top, null);
});

test('jiefeng: when a player goes out and nobody beats it, the lead passes to their partner', () => {
  const s = midway(['3c 3d 8s', '6c 7d 10s', 'Ks Kd', '4c 9c Jd'], { turn: 0 });
  let r = play(s, 0, '3c 3d');
  r = pass(r.state, 1);
  r = play(r.state, 2, 'Ks Kd');
  assert.ok(r.events.some((e) => e.type === 'out' && e.seat === 2 && e.place === 1));
  r = pass(r.state, 3);
  r = pass(r.state, 0);
  r = pass(r.state, 1);
  const round = r.events.find((e) => e.type === 'round');
  assert.equal(round.winner, 2);
  assert.equal(round.leader, 0);
  assert.ok(round.jiefeng);
  assert.equal(r.state.turn, 0);
});

test('the hand ends when both players of a team are out; the finish and the levels it’s worth', () => {
  const s = midway(['Qc Qd', '3c 5d', '', '4c 7d'], { turn: 0, out: [2] });
  const r = play(s, 0, 'Qc Qd');
  assert.ok(r.state.over);
  assert.deepEqual(r.state.order.slice(0, 2), [2, 0]);
  assert.deepEqual(r.state.result, { team: 0, first: 2, finish: 2, gain: 3 });
  assert.equal(handResult([1, 3, 0, 2], { jump: 4 }).gain, 4);
  assert.deepEqual(handResult([1, 0, 3, 2], {}), { team: 1, first: 1, finish: 3, gain: 2 });
  assert.deepEqual(handResult([1, 0, 2, 3], {}), { team: 1, first: 1, finish: 4, gain: 1 });
  // One player of each team out: play goes on
  const t = midway(['Qc Qd', '3c', '9c 9d', '4c 7d'], { turn: 0, out: [] });
  let x = play(t, 0, 'Qc Qd');
  assert.ok(!x.state.over);
  x = pass(x.state, 1);
  x = pass(x.state, 2);
  x = pass(x.state, 3);
  // Seat 0 is out: its partner leads
  assert.equal(x.state.turn, 2);
  x = play(x.state, 2, '9c 9d');
  assert.ok(x.state.over);
  assert.equal(x.state.result.finish, 2);
});

test('illegal moves are refused with a reason, and the state is untouched', () => {
  const s = midway(['3c 3d 8s', '6c 7d 10s', 'Ks Kd', '4c 9c Jd'], { turn: 0 });
  const before = JSON.stringify(s);
  assert.ok(apply(s, { type: 'pass', seat: 0 }).error);
  assert.ok(apply(s, { type: 'play', seat: 1, cards: P('6c') }).error);
  assert.ok(apply(s, { type: 'play', seat: 0, cards: P('3c 8s') }).error);
  assert.ok(apply(s, { type: 'play', seat: 0, cards: P('Ks') }).error);
  const r = play(s, 0, '8s');
  assert.match(apply(r.state, { type: 'play', seat: 1, cards: P('6c') }).error, /doesn’t beat/);
  assert.equal(JSON.stringify(s), before);
});

// --- tribute ---

test('tributePlan: after a 1-2 both losers pay; otherwise the last pays the first (in a 1-4, their own partner)', () => {
  assert.deepEqual(tributePlan([0, 2, 1, 3]), { kind: 'double', payers: [1, 3], receivers: [0, 2] });
  assert.deepEqual(tributePlan([3, 1, 0, 2]), { kind: 'double', payers: [0, 2], receivers: [3, 1] });
  assert.deepEqual(tributePlan([0, 1, 2, 3]), { kind: 'single', payers: [3], receivers: [0] });
  assert.deepEqual(tributePlan([0, 1, 3, 2]), { kind: 'single', payers: [2], receivers: [0] });
  assert.equal(partnerOf(2), 0);
  assert.equal(tributePlan(null), null);
});

test('tribute: the highest card, never a wild; the card back is any other (or a 10 or lower)', () => {
  const level = LV[5];
  assert.deepEqual(tributeOptions(P('5h Ks 9c Kd 5s'), level), P('5s'));
  assert.deepEqual(tributeOptions(P('5h Ks 9c Kd'), level), P('Kd Ks'));
  assert.deepEqual(tributeOptions(P('RJ BJ 5s'), level), P('RJ'));
  assert.ok(!returnOptions(P('Ks Ks#1 9c 3d'), level, C('Ks'), 'any').some((c) => faceOf(c) === faceOf(C('Ks'))));
  assert.deepEqual(returnOptions(P('Ks Qd 9c 3d 5c'), level, C('RJ'), 'ten'), P('3d 9c'));
});

test('a single tribute: the last player pays the first, gets a card back, and leads', () => {
  const s = stacked(['Ad 3c', 'As 4d', 'Kc', 'Qd'], { previous: [1, 2, 3, 0], level: LV[3] });
  assert.equal(s.phase, 'tribute');
  assert.equal(s.turn, 0);
  const moves = legal(s, 0);
  assert.ok(moves.every((m) => m.type === 'tribute'));
  const top = moves[0].card;
  let r = go(s, { type: 'tribute', seat: 0, card: top });
  assert.ok(r.events.some((e) => e.type === 'assign' && e.given[0].to === 1 && e.given[0].card === top));
  assert.ok(r.state.hands[1].includes(top));
  assert.equal(r.state.turn, 1);
  assert.ok(apply(r.state, { type: 'return', seat: 1, card: top }).error, 'not the card received');
  r = go(r.state, { type: 'return', seat: 1, card: C('4d') });
  assert.ok(r.state.hands[0].includes(C('4d')));
  assert.equal(r.state.phase, 'play');
  assert.equal(r.state.turn, 0);
  assert.ok(r.events.some((e) => e.type === 'lead' && e.seat === 0));
  assert.equal(r.state.hands.flat().length, 108);
});

test('a double tribute: the higher card goes to first place, each receiver gives one back, the higher payer leads', () => {
  // Seat 0 then 2 went out; seats 1 and 3 pay. Seat 3's red joker beats seat 1's black joker
  const s = stacked(['3c RJ#1', 'BJ', '3d', 'RJ'], { previous: [0, 2, 1, 3] });
  assert.equal(s.phase, 'tribute');
  assert.deepEqual(s.tribute.payers, [1, 3]);
  let r = go(s, { type: 'tribute', seat: 1, card: legal(s, 1)[0].card });
  assert.ok(!r.events.some((e) => e.type === 'assign'));
  r = go(r.state, { type: 'tribute', seat: 3, card: legal(r.state, 3)[0].card });
  const assign = r.events.find((e) => e.type === 'assign');
  assert.deepEqual(assign.given.map((g) => [g.from, g.to]), [[3, 0], [1, 2]]);
  assert.equal(faceOf(assign.given[0].card), RJ);
  assert.equal(r.state.turn, 0);
  r = go(r.state, legal(r.state, 0)[0]);
  assert.equal(r.state.turn, 2);
  r = go(r.state, legal(r.state, 2)[0]);
  assert.equal(r.state.phase, 'play');
  assert.equal(r.state.turn, 3);
});

test('anti-tribute: payers holding both red jokers cancel it, and last hand’s winner leads', () => {
  const s = stacked(['3c', 'RJ', '3d', 'RJ#1'], { previous: [0, 2, 1, 3] });
  assert.ok(s.tribute.anti);
  assert.equal(s.phase, 'play');
  assert.equal(s.turn, 0);
  const one = stacked(['3c', 'RJ', '3d', 'RJ#1 4c'], { previous: [0, 1, 2, 3] });
  assert.ok(one.tribute.anti === false, 'one payer with one red joker pays');
  const both = stacked(['3c', '4c', '3d', 'RJ RJ#1'], { previous: [0, 1, 2, 3] });
  assert.ok(both.tribute.anti);
});

// --- levels and the match ---

test('levels: +3 (or +4) for a 1-2, +2 for a 1-3, +1 for a 1-4; winners become declarers; nobody passes A', () => {
  const m = newMatch({});
  assert.deepEqual(m.levels, [0, 0]);
  assert.equal(handLevel(m), 0);
  let e = addResult(m, [0, 2, 1, 3], {});
  assert.equal(e.gain, 3);
  assert.deepEqual(m.levels, [3, 0]);
  assert.equal(m.declarers, 0);
  assert.equal(handLevel(m), 3);
  e = addResult(m, [1, 0, 3, 2], {});
  assert.deepEqual(m.levels, [3, 2]);
  assert.equal(handLevel(m), 2);
  addResult(m, [3, 0, 2, 1], {});
  assert.deepEqual(m.levels, [3, 3]);
  addResult(m, [0, 2, 1, 3], { jump: 4 });
  assert.deepEqual(m.levels, [7, 3]);
  m.levels[0] = 11;
  e = addResult(m, [0, 2, 1, 3], {});
  assert.equal(m.levels[0], ACE_LEVEL);
  assert.ok(!e.won && !m.over);
  assert.deepEqual(m.previous, [0, 2, 1, 3]);
});

test('the A level: declarers win at their own A with a 1-2 or 1-3; a 1-4 or a loss is a failure; three failures drop to 2', () => {
  const at = () => Object.assign(newMatch({}), { levels: [ACE_LEVEL, 5], declarers: 0 });
  let m = at();
  let e = addResult(m, [0, 1, 2, 3], {});
  assert.ok(e.won && m.over && m.winner === 0);
  m = at();
  e = addResult(m, [2, 0, 1, 3], {});
  assert.ok(e.won);
  m = at();
  e = addResult(m, [0, 1, 3, 2], {});
  assert.ok(!e.won && e.failed === 0 && e.tries === 1);
  assert.equal(m.levels[0], ACE_LEVEL);
  assert.equal(m.declarers, 0);
  e = addResult(m, [1, 3, 0, 2], {});
  assert.equal(e.failed, 0);
  assert.deepEqual(m.levels, [ACE_LEVEL, 8]);
  // Now the hand is at their level (8): not a try at A
  e = addResult(m, [0, 2, 1, 3], {});
  assert.equal(e.failed, null);
  assert.equal(m.failures[0], 2);
  // Back at their A: a third failure drops them to 2
  e = addResult(m, [3, 1, 0, 2], {});
  assert.equal(e.dropped, 0);
  assert.equal(m.levels[0], 0);
  assert.equal(m.failures[0], 0);
  assert.ok(!m.over);
  // A team at A that wins a hand played at the other team's level just becomes declarers
  m = Object.assign(newMatch({}), { levels: [ACE_LEVEL, 5], declarers: 1 });
  e = addResult(m, [0, 2, 1, 3], {});
  assert.ok(!e.won && m.declarers === 0 && m.levels[0] === ACE_LEVEL);
});

test('simple A: the first team to go past A wins; a short match starts at 10', () => {
  const m = Object.assign(newMatch({ simpleA: true }), { levels: [10, 5], declarers: 0 });
  let e = addResult(m, [0, 1, 3, 2], { simpleA: true });
  assert.ok(!e.won && m.levels[0] === 11);
  e = addResult(m, [0, 2, 1, 3], { simpleA: true });
  assert.ok(e.won && m.over);
  const s = newMatch({ short: true });
  assert.deepEqual(s.levels, [SHORT_START, SHORT_START]);
  assert.equal(SHORT_START, LV[10]);
});

// --- invariants ---

test('random play: every hand ends, cards are conserved, and tribute flows from one hand to the next', () => {
  const rng = seededRng('random');
  const m = newMatch({});
  let hands = 0;
  for (let k = 0; k < 40; k++) {
    let s = create({}, rng, { dealer: k % 4, level: handLevel(m), previous: m.previous });
    let n = 0;
    while (!s.over) {
      // (a tribute already paid is out of hand until every payer has paid)
      const inFlight = s.phase === 'tribute' && s.tribute.step !== 'return' ? Object.values(s.tribute.paid) : [];
      const total = s.hands.flat().concat(s.played, inFlight);
      assert.equal(total.length, 108);
      assert.equal(new Set(total).size, 108);
      const moves = legal(s, s.turn);
      assert.ok(moves.length > 0, 'someone can always move');
      const r = apply(s, moves[randomInt(rng, moves.length)]);
      assert.ok(!r.error, r.error);
      s = r.state;
      assert.ok(++n < 2000, 'the hand ends');
    }
    assert.equal(new Set(s.order).size, 4);
    // One team is out; the first player's team wins (with its partner second, third or last)
    assert.ok([0, 1].some((t) => s.out.includes(t) && s.out.includes(t + 2)));
    assert.equal(s.result.first, s.out[0]);
    assert.ok(s.out.length === 2 || s.out.length === 3);
    addResult(m, s.order, {});
    hands++;
    if (m.over) break;
  }
  assert.ok(hands > 5);
});

test('legal moves from a view match the rules’ legal moves (play and tribute)', () => {
  const rng = seededRng('views');
  for (let k = 0; k < 6; k++) {
    let s = create({}, rng, { dealer: 0, level: k * 2, previous: k % 2 ? [0, 1, 2, 3] : null });
    for (let n = 0; n < 40 && !s.over; n++) {
      const a = legal(s, s.turn).map((m) => JSON.stringify(m));
      const b = legalFromView(view(s, s.turn)).map((m) => JSON.stringify(m));
      assert.deepEqual(b, a);
      s = apply(s, legal(s, s.turn)[0]).state;
    }
  }
});

test('a view shows only your own hand: the others are counts; a tribute card is public once handed over', () => {
  const s = stacked(['3c RJ#1', 'BJ', '3d', 'RJ'], { previous: [0, 2, 1, 3] });
  const v = view(s, 0);
  assert.equal(v.hand.length, 27);
  assert.ok(!('hands' in v));
  const others = new Set([...s.hands[1], ...s.hands[2], ...s.hands[3]]);
  const text = JSON.stringify({ ...v, played: [] });
  for (const c of others) assert.ok(!new RegExp(`[\\[,]${c}[\\],]`).test(JSON.stringify(v.hand)), `seat 0 sees ${c}`);
  assert.deepEqual(v.counts, [27, 27, 27, 27]);
  const r = go(s, { type: 'tribute', seat: 1, card: legal(s, 1)[0].card });
  assert.deepEqual(view(r.state, 3).tribute.paid, {}, 'seat 3 doesn’t see seat 1’s tribute before the hand-over');
  assert.equal(Object.keys(view(r.state, 1).tribute.paid).length, 1);
  void text;
});

// --- robots ---

test('robots at every level and personality never make an illegal move, and every hand ends', () => {
  const m = newMatch({});
  for (let k = 0; k < 12; k++) {
    let s = create({}, seededRng(`bots-${k}`), { dealer: k % 4, level: handLevel(m), previous: m.previous });
    const levels = ['easy', 'normal', 'hard', 'easy'].map((d, i) => DIFFICULTIES[['easy', 'normal', 'hard'][(i + k) % 3]] ?? DIFFICULTIES[d]);
    let n = 0;
    while (!s.over) {
      const seat = s.turn;
      const move = decide(view(s, seat), { level: levels[seat], persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
      const r = apply(s, move);
      assert.ok(!r.error, `${r.error}: ${JSON.stringify(move)}`);
      s = r.state;
      assert.ok(++n < 1500);
    }
    addResult(m, s.order, {});
    if (m.over) break;
  }
});

test('the browser strategies’ policies (novice, solid, learner) never make an illegal move', () => {
  for (const [name, policy] of Object.entries(POLICIES)) {
    const m = newMatch({});
    for (let k = 0; k < 3; k++) {
      let s = create({}, seededRng(`pol-${name}-${k}`), { dealer: k, level: handLevel(m), previous: m.previous });
      let n = 0;
      while (!s.over) {
        const seat = s.turn;
        const v = view(s, seat);
        const move = seat === 0 ? policy(v) : decide(v, { level: DIFFICULTIES.normal, persona: ROBOTS[seat], seed: `${k}-${n}` });
        const r = apply(s, move);
        assert.ok(!r.error, `${name}: ${r.error}: ${JSON.stringify(move)}`);
        s = r.state;
        assert.ok(++n < 1500);
      }
      addResult(m, s.order, {});
    }
  }
});

test('robots go out when they can, and let their partner’s winning play stand', () => {
  let s = midway(['Qc Qd', '3c 5d 6s 8h 9c Jd', '4s 4d 9d 10c', '4c 7d 7s 10h Kc 2d'], { turn: 0 });
  assert.deepEqual(decide(view(s, 0), { level: PERFECT }).cards, P('Qc Qd'));
  // Partner (seat 2) leads a pair of kings; seat 0 holds aces and plenty of cards; everyone has plenty
  s = midway(['Ac Ad 3c 5h 6c 8d 9s Js', '3d 4d 6d 7c 8c 9c 10s Qh', 'Ks Kd 4c 5c 6h 7d 8s 9h', '3h 4h 5s 6s 7s 8h 10h Jh'], { turn: 2 });
  let r = play(s, 2, 'Ks Kd');
  r = pass(r.state, 3);
  for (const persona of ROBOTS) assert.equal(decide(view(r.state, 0), { level: PERFECT, persona }).type, 'pass', persona.name);
});

test('robots bomb an opponent about to go out, and feed a partner who is nearly out', () => {
  // Seat 3 (just before seat 0) leads its second-last card... down to one card; seat 0 can only stop it with a bomb
  const s = midway(['9c 9d 9s 9h 3c 4d 6s 8h Jd Qs', '3d 5d 6d 7c 8c 10s Kh Ac', '4c 5c 6h 7d 8s 9h#1 10h Jh', 'As 2c'], { turn: 3, level: 0 });
  const r = play(s, 3, 'As');
  r.state.turn = 0;
  // (seat 0 follows straight on in this test)
  const v = view(r.state, 0);
  const m = decide(v, { level: PERFECT });
  assert.equal(m.type, 'play');
  assert.match(m.as, /^bomb4/);
  // Partner on one card, opponents with plenty: lead low
  const t = midway(['3c 8d 10s Qs Kc Ac', '3d 5d 6d 7c 8c 10d Kh Ad', '7s', '4c 5c 6h 7d 8s 9h Jh Jd'], { turn: 0 });
  const lead = decide(view(t, 0), { level: PERFECT });
  assert.deepEqual(lead.cards, P('3c'));
});

test('tribute: robots give the card they must, and give back the card their hand misses least', () => {
  const s = stacked(['Ad 3c', 'As 4d', 'Kc', 'Qd'], { previous: [1, 2, 3, 0], level: LV[3] });
  const pay = decide(view(s, 0), { level: PERFECT });
  assert.equal(pay.type, 'tribute');
  assert.ok(tributeOptions(s.hands[0], s.level).includes(pay.card));
  const r = go(s, pay);
  const back = decide(view(r.state, 1), { level: PERFECT });
  assert.equal(back.type, 'return');
  assert.ok(!isWild(back.card, r.state.level));
  // It gives back a low card, never a joker or a level card
  assert.ok(levelKey(back.card, r.state.level) <= 8, `gave back ${back.card}`);
});

test('Pip’s hints (the coach level) never slip; Hard’s search picks one of its candidates', () => {
  const rng = seededRng('coach');
  for (let k = 0; k < 4; k++) {
    let s = create({}, rng, { dealer: 0, level: k });
    for (let n = 0; n < 30 && !s.over; n++) {
      const v = view(s, s.turn);
      const a = decide(v, { level: COACH_LEVEL, persona: COACH, seed: 'x' });
      const b = decide(v, { level: COACH_LEVEL, persona: COACH, seed: 'y' });
      if (v.hand.length > 9 && Math.min(...v.counts.filter((c, i) => i % 2 !== v.seat % 2)) > 6) assert.deepEqual(a, b, 'no randomness before the search');
      assert.ok(a.reason);
      s = apply(s, a).state;
    }
  }
  const s = midway(['3c 3d 8s 9d Jc', '6c 7d 10s', 'Ks Kd', '4c 9c Jd'], { turn: 0 });
  const v = view(s, 0);
  const { scored } = scoreMoves(v, legal(s, 0));
  scored.sort((x, y) => y.score - x.score);
  const pick = search(v, scored, 200, seededRng(3));
  assert.ok(scored.includes(pick));
});

test('the planner splits a hand into few, strong plays; Group lays out every card once', () => {
  const hand = P('3c 4d 5s 6c 7d 9c 9d 9s Jc Jd Qs Qh Ks Kd As 2c 2d 2s 2h');
  const level = LV[2];
  const planner = makePlanner(level, { unseen: unseenFor(hand, []) });
  const plan = planner.plan(hand);
  assert.ok(plan.plays.length <= 8, plan.plays.map((p) => p.id).join(' '));
  assert.ok(plan.plays.some((p) => p.id === 'straight:2'));
  assert.ok(plan.plays.some((p) => p.type === 'bomb'));
  const groups = planGroups(hand, level, planner);
  assert.deepEqual(groups.flat().sort((a, b) => a - b), hand.slice().sort((a, b) => a - b));
  const g2 = groupHand(hand, level);
  assert.deepEqual(g2.flat().length, hand.length);
});

// --- explanations ---

test('explainBeat says why one play beats another', () => {
  assert.match(explainBeat(I('9c 9d 9s 9h'), I('10c Jd Qs Kc Ad'), 0), /any bomb beats any ordinary play/);
  assert.match(explainBeat(I('4c 4d 4s 4h 4c#1'), I('Ac Ad As Ah'), 0), /bigger bomb/);
  assert.match(explainBeat(I('7c 7d', 7), I('Ac Ad', 7), LV[7]), /higher rank/);
  assert.match(explainBeat(I('9c 9d 9s 3c 3d'), I('8c 8d 8s Ac Ad'), 0), /the pair doesn’t count/);
  assert.match(explainBeat(I('5s 6s 7s 8s 9s'), I('6c 7c 8c 9c 10c'), 0), /top card/);
});

test('explainHand: the finishing order, the levels, the A rules and next hand’s tribute', () => {
  const names = ['You', 'Rivet', 'Sprocket', 'Dial-Up'];
  const m = newMatch({});
  const e = addResult(m, [0, 2, 1, 3], {});
  const lines = explainHand(null, e, names, {});
  assert.match(lines[0], /1st You, 2nd Sprocket/);
  assert.match(lines.join(' '), /1-2 finish, worth 3 levels/);
  assert.match(lines.join(' '), /from 2 to 5/);
  assert.match(lines.join(' '), /both Rivet and Dial-Up give/);
  const a = Object.assign(newMatch({}), { levels: [ACE_LEVEL, 5], declarers: 0 });
  const f = addResult(a, [1, 0, 3, 2], {});
  assert.match(explainHand(null, f, names, {}).join(' '), /failed try \(1 of 3\)/);
  const w = addResult(Object.assign(newMatch({}), { levels: [ACE_LEVEL, 5], declarers: 0 }), [0, 1, 2, 3], {});
  assert.match(explainHand(null, w, names, {}).join(' '), /wins the match/);
});
