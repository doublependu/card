// Dou Dizhu: the card order, every combination and how they compare, every play a hand holds (checked against brute force), the auction
// and redeals, the landlord's cards, the stake with bombs, springs and anti-springs, the reducer's invariants over many random hands,
// the view that hides the others' hands, robots that never make an illegal move, the policies, and the explanations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL, value, rankKey, classify, beats, compareCombos, describe, shortName, shapeWords, whyNotACombo, allPlays, plays, create, apply, legal,
  check, view, legalFromView, score, multiplier, playFor, whyNot, sortCards, skipAuction, partnerOf, TYPES, HAND
} from '../src/rules/doudizhu.js';
import { decide, scoreMoves, chooseBid, handStrength, COACH_LEVEL } from '../src/bots/decide.js';
import { makePlanner, groupHand, unseenCounts } from '../src/bots/plan.js';
import { explainBeat, explainHand, stakeText, controlWords } from '../src/explain.js';
import { POLICIES } from '../tools/policies.mjs';
import { seededRng, deckForHands, shuffle, randomInt } from '@card/shared/rules/deck.js';
import { parseCard as C, parseCards as P } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS, COACH } from '@card/shared/bots/robots.js';

const K = (s) => classify(P(s));
/** A deal where seat i gets hands[i] (filled to 17 at random) and the kitty, dealt from seat 0; `first` bids first */
const stacked = (hands, kitty = '', first = 0) => {
  const full = hands.map((h) => P(h).concat(Array(17 - P(h).length).fill(null)));
  return create({}, seededRng(1), { deck: deckForHands(full, ALL, seededRng(2), { first: 0, extra: P(kitty) }), dealer: 2, first });
};
/** A hand part played: exactly these cards held, the rest played, `landlord` for `bid`, `turn` to move */
const midHand = (hands, { landlord = 0, bid = 1, turn = landlord, playCount = [1, 1, 1] } = {}) => {
  const s = skipAuction(create({}, seededRng(3), { dealer: 2, first: 0 }), landlord, bid);
  s.hands = hands.map((h) => P(h));
  const held = new Set(s.hands.flat());
  s.played = ALL.filter((c) => !held.has(c));
  Object.assign(s, { turn, top: null, passes: 0, passed: [false, false, false], out: [], leads: 1, playCount: playCount.slice() });
  return s;
};
const ok = (r) => { assert.ok(!r.error, r.error); return r; };
const play = (s, seat, cards) => ok(apply(s, { type: 'play', seat, cards: P(cards) })).state;
const pass = (s, seat) => ok(apply(s, { type: 'pass', seat })).state;
const bid = (s, seat, b) => ok(apply(s, { type: 'bid', seat, bid: b }));
const rankBag = (cards) => cards.map(rankKey).sort((a, b) => a - b).join(',');

// --- the order of the cards ---

test('card order: 3 lowest, then up to A, 2, black joker, red joker', () => {
  assert.equal(rankKey(C('3c')), 0);
  assert.equal(rankKey(C('Ad')), 11);
  assert.equal(rankKey(C('2s')), 12);
  assert.equal(rankKey(C('BJ')), 13);
  assert.equal(rankKey(C('RJ')), 14);
  assert.ok(value(C('2c')) > value(C('As')));
  assert.ok(value(C('BJ')) > value(C('2s')));
  assert.ok(value(C('RJ')) > value(C('BJ')));
  assert.equal(ALL.length, 54);
  assert.equal(new Set(ALL.map(value)).size, 54, 'every card sorts to its own place');
  assert.deepEqual(sortCards(P('RJ 2c 3d BJ As')), P('3d As 2c BJ RJ'));
});

// --- what a set of cards is ---

test('singles, pairs, triples and the rocket', () => {
  assert.equal(K('7h').type, 'single');
  assert.equal(K('BJ').type, 'single');
  assert.equal(K('7h 7s').type, 'pair');
  assert.equal(K('2h 2s').type, 'pair');
  assert.equal(K('7h 7s 7d').type, 'triple');
  assert.equal(K('BJ RJ').type, 'rocket');
  assert.equal(K('BJ 7s'), null);
  assert.equal(K('7h 8s'), null);
  assert.equal(classify([]), null);
});

test('triples with a single or a pair', () => {
  assert.deepEqual([K('7h 7s 7d 3c').type, K('7h 7s 7d 3c').rank], ['triple1', 4]);
  assert.equal(K('7h 7s 7d BJ').type, 'triple1', 'a joker can be the single');
  assert.equal(K('7h 7s 7d 3c 3d').type, 'triple2');
  assert.equal(K('7h 7s 7d 3c 4d'), null, 'five cards with a triple need a pair');
  assert.equal(K('7h 7s 7d BJ RJ'), null, 'the jokers aren’t a pair');
  assert.equal(K('2h 2s 2d 3c 3d').type, 'triple2');
});

test('straights: five or more in a row, 3 up to A, no 2s or jokers', () => {
  assert.deepEqual([K('3c 4c 5d 6h 7s').type, K('3c 4c 5d 6h 7s').len], ['straight', 5]);
  assert.equal(K('3c 4c 5d 6h 7s 8h 9h 10h Jc Qc Kc Ac').len, 12);
  assert.equal(K('10c Jc Qd Kh As').rank, 11);
  assert.equal(K('Jc Qd Kh As 2s'), null);
  assert.equal(K('3c 4c 5d 6h'), null, 'four in a row is too short');
  assert.equal(K('3c 4c 5d 6h 8s'), null);
  assert.equal(K('Kc Ac 2d BJ RJ'), null);
});

test('pairs in a row: three or more, 3 up to A', () => {
  assert.deepEqual([K('3c 3d 4c 4d 5c 5d').type, K('3c 3d 4c 4d 5c 5d').len], ['pairs', 3]);
  assert.equal(K('Qc Qd Kc Kd Ac Ad').rank, 11);
  assert.equal(K('3c 3d 4c 4d'), null, 'two pairs in a row aren’t enough');
  assert.equal(K('Kc Kd Ac Ad 2c 2d'), null, '2s can’t be in a run');
  assert.equal(K('3c 3d 4c 4d 6c 6d'), null);
  assert.equal(K('3c 3d 4c 4d 5c 5d 6c 6d 7c 7d 8c 8d 9c 9d 10c 10d Jc Jd Qc Qd').len, 10);
});

test('airplanes: triples in a row, alone or with wings', () => {
  assert.deepEqual([K('3c 3d 3h 4c 4d 4h').type, K('3c 3d 3h 4c 4d 4h').len], ['plane', 2]);
  const w = K('3c 3d 3h 4c 4d 4h 9c Jd');
  assert.deepEqual([w.type, w.rank, w.kick], ['plane1', 1, [6, 8]]);
  assert.equal(K('3c 3d 3h 4c 4d 4h 9c 9d').type, 'plane1', 'two single wings may pair');
  assert.equal(K('3c 3d 3h 4c 4d 4h BJ RJ'), null, 'not both jokers as wings');
  assert.equal(K('3c 3d 3h 4c 4d 4h 9c 9d Jc Jd').type, 'plane2');
  assert.equal(K('3c 3d 3h 4c 4d 4h 5c 5d 5h 6c 7d 8h').type, 'plane1');
  assert.equal(K('3c 3d 3h 4c 4d 4h 5c 5d 5h 6c 6d 6h').type, 'plane', 'four triples read as a plain airplane');
  assert.equal(K('2c 2d 2h Ac Ad Ah'), null, '2s can’t be in an airplane');
  assert.equal(K('3c 3d 3h 5c 5d 5h'), null, 'the triples must be in a row');
  assert.equal(K('Kc Kd Kh Ac Ad Ah 3c 4d').rank, 11);
});

test('four with two, and bombs', () => {
  assert.equal(K('5c 5d 5h 5s 7c 9d').type, 'four2');
  assert.equal(K('5c 5d 5h 5s 7c 7d 9c 9d').type, 'four4');
  assert.equal(K('5c 5d 5h 5s').type, 'bomb');
  assert.equal(K('5c 5d 5h 5s BJ RJ'), null, 'not both jokers with a four');
  assert.equal(K('3c 3d 3h 3s 4c 4d 4h 4s'), null);
});

test('every combination type is reachable', () => {
  const seen = new Set(['7h', '7h 7s', '7h 7s 7d', '7h 7s 7d 3c', '7h 7s 7d 3c 3d', '3c 4c 5d 6h 7s', '3c 3d 4c 4d 5c 5d', '3c 3d 3h 4c 4d 4h',
    '3c 3d 3h 4c 4d 4h 9c Jd', '3c 3d 3h 4c 4d 4h 9c 9d Jc Jd', '5c 5d 5h 5s 7c 9d', '5c 5d 5h 5s 7c 7d 9c 9d', '5c 5d 5h 5s', 'BJ RJ'].map((s) => K(s).type));
  assert.deepEqual([...seen].sort(), TYPES.slice().sort());
});

// --- comparing ---

test('the same type and size, higher, beats', () => {
  assert.ok(beats(K('2d'), K('As')));
  assert.ok(beats(K('BJ'), K('2s')));
  assert.ok(beats(K('RJ'), K('BJ')));
  assert.ok(!beats(K('Ks'), K('Kh')), 'suits never break a tie');
  assert.ok(beats(K('9c 9d'), K('8h 8s')));
  assert.ok(beats(K('8c 8d 8h 3c'), K('7h 7s 7d Ac')), 'the single doesn’t count');
  assert.ok(!beats(K('8c 8d 8h 3c'), K('7h 7s 7d 3d 3h')), 'a triple with a single doesn’t beat one with a pair');
  assert.ok(beats(K('4c 5c 6d 7h 8s'), K('3c 4d 5d 6h 7s')));
  assert.ok(!beats(K('4c 5c 6d 7h 8s 9s'), K('3c 4d 5d 6h 7s')), 'a longer straight doesn’t beat a shorter one');
  assert.ok(beats(K('4c 4d 4h 5c 5d 5h 3c 3d'), K('3s 3h 3c 4s 4d 4h 9d 9h')), 'airplanes go by their triples');
  assert.ok(beats(K('6c 6d 6h 6s 3c 4d'), K('5c 5d 5h 5s 7c 9d')));
  assert.ok(!beats(K('7h'), K('7h 7s')));
});

test('bombs and the rocket', () => {
  const bomb = K('3c 3d 3h 3s');
  assert.ok(beats(bomb, K('2c 2d')));
  assert.ok(beats(bomb, K('3c 4c 5d 6h 7s 8h 9h 10h Jc Qc Kc Ac')));
  assert.ok(beats(bomb, K('Ac Ad Ah As 3c 4d')), 'a bomb beats four with two');
  assert.ok(beats(K('4c 4d 4h 4s'), bomb));
  assert.ok(!beats(bomb, K('4c 4d 4h 4s')));
  assert.ok(beats(K('BJ RJ'), K('2c 2d 2h 2s')));
  assert.ok(!beats(K('2c 2d 2h 2s'), K('BJ RJ')));
  assert.ok(!beats(K('Ac Ad'), bomb));
  const sorted = [K('BJ RJ'), K('4c 4d 4h 4s'), K('7h'), bomb].sort(compareCombos).map((c) => c.type);
  assert.deepEqual(sorted, ['single', 'bomb', 'bomb', 'rocket']);
});

test('words for plays', () => {
  assert.equal(describe(K('9c 9d')), 'Pair of 9s');
  assert.equal(describe(K('Kc Kd Kh 4c')), 'Three kings and a 4');
  assert.equal(describe(K('3c 4c 5d 6h 7s')), 'Straight, 3 to 7');
  assert.equal(describe(K('3c 3d 4c 4d 5c 5d')), 'Three pairs in a row, 3s to 5s');
  assert.equal(describe(K('3c 3d 3h 4c 4d 4h 9c 10d')), 'Airplane, 3s and 4s, with a 9 and a 10');
  assert.equal(describe(K('7c 7d 7h 7s 3c 9d')), 'Four 7s with a 3 and a 9');
  assert.equal(describe(K('5c 5d 5h 5s')), 'Bomb, four 5s');
  assert.equal(describe(K('BJ RJ')), 'Rocket');
  assert.equal(describe(K('RJ')), 'Red joker');
  assert.equal(shortName(K('5c 5d 5h 5s')), 'Bomb!');
  assert.equal(shapeWords(K('3c 3d 4c 4d 5c 5d')), 'three pairs in a row');
  assert.match(whyNotACombo(P('7h 8s')), /pair/);
  assert.match(whyNotACombo(P('Jc Qd Kh As 2s')), /2 or a joker/);
});

// --- every play in a hand ---

/** All subsets that are plays, as rank bags */
function bruteForce(hand) {
  const out = new Set();
  const n = hand.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const cards = hand.filter((_, i) => mask & (1 << i));
    if (classify(cards)) out.add(rankBag(cards));
  }
  return out;
}

test('allPlays finds every play a hand holds, once per shape (against brute force)', () => {
  const rng = seededRng('brute');
  for (let k = 0; k < 120; k++) {
    // Hands rich in pairs and triples, so airplanes, four-with-two and wings turn up
    const pool = shuffle(ALL.slice(), rng);
    const ranks = shuffle([...Array(13).keys()], rng).slice(0, 4 + randomInt(rng, 3));
    let hand = pool.filter((c) => c >= 52 || ranks.includes(rankKey(c))).slice(0, 10 + randomInt(rng, 3));
    if (k % 3 === 0) hand = pool.slice(0, 11);
    const list = allPlays(hand);
    const keys = list.map((p) => rankBag(p.cards));
    assert.equal(new Set(keys).size, keys.length, `duplicates in ${hand}`);
    for (const p of list) assert.deepEqual(classify(p.cards), p.combo);
    assert.deepEqual(new Set(keys), bruteForce(hand), `hand ${sortCards(hand)}`);
  }
});

test('plays(hand, top) are exactly the plays that beat it, bombs included, weakest first', () => {
  const hand = P('3c 4d 5h 6s 7c 8d 9c 9d 9h 9s Kc Kd BJ RJ 2c');
  const top = K('4c 5d 6h 7s 8c');
  const list = plays(hand, top);
  for (const cards of list) assert.ok(beats(classify(cards), top));
  const types = list.map((c) => classify(c).type);
  assert.ok(types.includes('straight') && types.includes('bomb') && types.includes('rocket'));
  assert.equal(types[types.length - 1], 'rocket');
  const all = allPlays(hand).filter((p) => beats(p.combo, top));
  assert.equal(list.length, all.length);
});

// --- the auction ---

test('the auction: higher bids only, a 3 ends it, and the landlord takes the three cards and leads', () => {
  let s = stacked(['', '', ''], '2h As 8c', 1);
  assert.equal(s.phase, 'bid');
  assert.equal(s.turn, 1);
  assert.equal(s.kitty.length, 3);
  assert.deepEqual(legal(s, 1).map((m) => m.bid), [0, 1, 2, 3]);
  assert.match(check(s, { type: 'bid', seat: 2, bid: 1 }), /turn/);
  s = bid(s, 1, 1).state;
  assert.match(check(s, { type: 'bid', seat: 2, bid: 1 }), /higher/);
  assert.deepEqual(legal(s, 2).map((m) => m.bid), [0, 2, 3]);
  const r = bid(s, 2, 3);
  const e = r.events.find((x) => x.type === 'landlord');
  assert.deepEqual([e.seat, e.bid], [2, 3]);
  s = r.state;
  assert.equal(s.phase, 'play');
  assert.equal(s.landlord, 2);
  assert.equal(s.hands[2].length, 20);
  assert.ok(P('2h As 8c').every((c) => s.hands[2].includes(c)));
  assert.equal(s.turn, 2);
  assert.equal(s.top, null);
  assert.equal(legal(s, 2).some((m) => m.type === 'pass'), false, 'the leader can’t pass');
});

test('the auction: two passes in a row after a bid end it', () => {
  let s = stacked(['', '', ''], '', 0);
  s = bid(s, 0, 0).state;
  s = bid(s, 1, 2).state;
  s = bid(s, 2, 0).state;
  assert.equal(s.phase, 'bid', 'one pass after the bid isn’t enough');
  const r = bid(s, 0, 0);
  assert.equal(r.state.landlord, 1);
  assert.equal(r.state.bid, 2);
});

test('the auction: everyone passing throws the cards in', () => {
  let s = stacked(['', '', ''], '', 0);
  s = bid(s, 0, 0).state;
  s = bid(s, 1, 0).state;
  const r = bid(s, 2, 0);
  assert.ok(r.state.over && r.state.redeal);
  assert.ok(r.events.some((e) => e.type === 'redeal'));
  assert.equal(score(r.state), null);
});

test('the face-up card picks the first bidder', () => {
  for (let k = 0; k < 20; k++) {
    const s = create({}, seededRng(`m${k}`), { dealer: k % 3 });
    assert.ok(s.hands[s.first].includes(s.marker));
    assert.equal(s.turn, s.first);
    assert.deepEqual(s.hands.map((h) => h.length), [HAND, HAND, HAND]);
  }
});

// --- the play and the stake ---

test('passing: two passes in a row end the round; a pass doesn’t stop you playing later', () => {
  let s = midHand(['3c 9d', '5c Kd', '7h 2s'], { landlord: 0 });
  s = play(s, 0, '3c');
  s = pass(s, 1);
  s = play(s, 2, '7h');
  s = play(s, 0, '9d');
  assert.ok(s.over, 'the landlord went out');
  s = midHand(['3c 9d', '5c Kd', '7h 2s'], { landlord: 0 });
  s = play(s, 0, '3c');
  s = pass(s, 1);
  s = play(s, 2, '7h');
  s = pass(s, 0);
  s = play(s, 1, 'Kd');
  const r = apply(pass(s, 2), { type: 'pass', seat: 0 });
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 1));
  assert.equal(r.state.turn, 1);
  assert.equal(r.state.top, null);
});

test('the stake: the bid, doubled for each bomb and for a spring', () => {
  let s = midHand(['5c 5d 5h 5s 3c', 'Kd Qs', '7h 2s'], { landlord: 0, bid: 2, playCount: [2, 0, 0] });
  s = play(s, 0, '3c');
  s = pass(s, 1);
  s = pass(s, 2);
  const r = ok(apply(s, { type: 'play', seat: 0, cards: P('5c 5d 5h 5s') }));
  s = r.state;
  assert.ok(s.over && s.spring && !s.antiSpring);
  assert.equal(s.bombs, 1);
  assert.equal(multiplier(s), 4);
  assert.equal(s.stake, 8);
  assert.deepEqual(score(s), [16, -8, -8]);
  assert.equal(r.events.find((e) => e.type === 'over').stake, 8);
  assert.equal(stakeText(s), 'Bid 2 × 2 (a bomb) × 2 (the spring) = 8');
});

test('the anti-spring: the peasants win after the landlord’s first lead only', () => {
  let s = midHand(['3c 4d 9h', 'Kd', '7h 2s'], { landlord: 0, bid: 1, playCount: [0, 0, 0] });
  s = play(s, 0, '3c');
  s = play(s, 1, 'Kd');
  assert.ok(s.over && s.antiSpring && !s.spring);
  assert.equal(s.winner, 1);
  assert.equal(s.stake, 2);
  assert.deepEqual(score(s), [-4, 2, 2]);
});

test('no spring when a peasant played; peasants share the win', () => {
  let s = midHand(['3c 9d', '5c Kd', '7h 2s'], { landlord: 2, bid: 3, turn: 0, playCount: [2, 2, 2] });
  s = play(s, 0, '9d');
  s = pass(s, 1);
  s = pass(s, 2);
  s = play(s, 0, '3c');
  assert.ok(s.over && !s.spring && !s.antiSpring);
  assert.deepEqual(score(s), [3, 3, -6]);
  assert.equal(partnerOf(s, 0), 1);
  assert.equal(partnerOf(s, 2), -1);
});

test('playFor and whyNot: any suits of a legal shape; reasons for the rest', () => {
  const s = midHand(['3c 3d 9h 9s Kc', '5c 5d Kd', '7h 7s 2s'], { landlord: 2, turn: 0 });
  const t = { ...s, top: { seat: 2, cards: P('7h 7s'), combo: K('7h 7s') }, turn: 0 };
  assert.deepEqual(playFor(t, 0, P('9s 9h')), { type: 'play', seat: 0, cards: P('9h 9s') });
  assert.equal(playFor(t, 0, P('3c 3d')), null);
  assert.match(whyNot(t, 0, P('3c 3d')), /doesn’t beat/);
  assert.match(whyNot(t, 0, P('Kc')), /pair/);
  assert.match(whyNot(t, 0, P('9h Kc')), /pair/);
  assert.match(whyNot(t, 0, P('2s')), /aren’t all in your hand/);
});

// --- the reducer over many hands ---

/** Plays a hand with random legal moves (or robots), checking the invariants after every move */
function playThrough(seed, chooser) {
  const rng = seededRng(seed);
  let s = create({}, rng, { dealer: randomInt(rng, 3) });
  let n = 0;
  while (!s.over) {
    const moves = legal(s, s.turn);
    assert.ok(moves.length, `no moves for ${s.turn}`);
    const m = chooser(s, moves, rng, n);
    const r = apply(s, m);
    assert.ok(!r.error, `${r.error} for ${JSON.stringify(m)}`);
    s = r.state;
    if (s.phase === 'play' || (s.over && !s.redeal)) {
      const all = [...s.hands.flat(), ...s.played];
      assert.equal(all.length, 54, 'cards conserved');
      assert.equal(new Set(all).size, 54, 'no card twice');
    }
    assert.ok(++n < 400, 'the hand ends');
  }
  return s;
}

test('the reducer’s invariants over 400 random hands', () => {
  let redeals = 0;
  for (let k = 0; k < 400; k++) {
    const s = playThrough(`inv-${k}`, (st, moves, rng) => moves[randomInt(rng, moves.length)]);
    if (s.redeal) { redeals++; continue; }
    assert.equal(s.hands[s.winner].length, 0);
    const sc = score(s);
    assert.equal(sc[0] + sc[1] + sc[2], 0, 'points always balance');
    assert.equal(Math.abs(sc[s.landlord]), 2 * s.stake);
    assert.equal(s.stake, s.bid * 2 ** s.bombs * (s.spring || s.antiSpring ? 2 : 1));
  }
  assert.ok(redeals < 200);
});

test('the view never shows another seat’s cards, and its legal moves match the rules', () => {
  for (let k = 0; k < 60; k++) {
    playThrough(`view-${k}`, (st, moves, rng) => {
      for (let seat = 0; seat < 3; seat++) {
        const v = view(st, seat);
        assert.ok(!('hands' in v));
        // No card the view lists is in another seat's hand, but the landlord's three cards once turned up
        const shown = [...v.hand, ...(v.top?.cards ?? []), ...v.played, ...v.log.flatMap((e) => e.cards ?? []), ...v.last.flat().filter((x) => typeof x === 'number')];
        for (let o = 0; o < 3; o++) {
          if (o === seat) continue;
          for (const c of shown) assert.ok(!st.hands[o].includes(c) || (v.kitty ?? []).includes(c), `seat ${seat} sees ${c} in seat ${o}'s hand`);
        }
        if (st.phase === 'bid') assert.equal(v.kitty, null, 'the landlord’s cards are hidden during the auction');
        assert.deepEqual(v.hand, sortCards(st.hands[seat]));
        if (seat === st.turn) {
          const a = legalFromView(v).map((m) => JSON.stringify(m)).sort();
          const b = legal(st, seat).map((m) => JSON.stringify({ ...m, cards: m.cards && sortCards(m.cards) })).sort();
          assert.deepEqual(a, b);
        }
      }
      return moves[randomInt(rng, moves.length)];
    });
  }
});

test('with the cards hidden (a house rule), only the landlord sees them', () => {
  const s = skipAuction(create({ reveal: false }, seededRng(5), { dealer: 2, first: 0 }), 1, 2);
  assert.equal(view(s, 0).kitty, null);
  assert.deepEqual(view(s, 1).kitty, s.kitty);
});

// --- the robots ---

test('robots never make an illegal move, at every level, and every hand ends', () => {
  const levels = ['easy', 'normal', 'hard'];
  for (let k = 0; k < 45; k++) {
    playThrough(`bots-${k}`, (st, moves, rng, n) => {
      const seat = st.turn;
      const m = decide(view(st, seat), { level: DIFFICULTIES[levels[(seat + k) % 3]], persona: ROBOTS[(seat + k) % 6], seed: `${k}-${n}` });
      assert.ok(m && typeof m.reason === 'string' && m.reason.length > 3, 'a move with a reason');
      assert.equal(check(st, m), null, `illegal: ${JSON.stringify(m)}`);
      return m;
    });
  }
});

test('the coach and the policies make legal moves', () => {
  for (let k = 0; k < 20; k++) {
    playThrough(`pol-${k}`, (st, moves, rng, n) => {
      const v = view(st, st.turn);
      const name = ['novice', 'solid', 'learner'][(st.turn + k) % 3];
      const m = POLICIES[name](v);
      assert.equal(check(st, { ...m, seat: st.turn }), null, `${name}: ${JSON.stringify(m)}`);
      if (n % 5 === 0) assert.equal(check(st, decide(v, { level: COACH_LEVEL, persona: COACH, seed: `c-${n}` })), null);
      return { ...m, seat: st.turn };
    });
  }
});

test('robots bid strong hands and pass weak ones', () => {
  const strong = stacked(['BJ RJ 2c 2d 2h Ac Kd Qd Jh 10s 9c 3c 4d 5s 6h 7c 8d', '', ''], '', 0);
  // The weakest of 300 random hands
  let weak = null, low = Infinity;
  for (let k = 0; k < 300; k++) {
    const s = create({}, seededRng(`weak-${k}`), { dealer: 2, first: 0 });
    const x = handStrength(s.hands[0]).value;
    if (x < low) { low = x; weak = s; }
  }
  assert.ok(handStrength(strong.hands[0]).value > low);
  assert.equal(chooseBid(view(strong, 0), ROBOTS[0]).bid, 3);
  assert.equal(chooseBid(view(weak, 0), ROBOTS[0]).bid, 0);
});

test('peasants don’t beat a partner who is winning, and block a landlord on one card', () => {
  // Seat 1 (a peasant) is winning with a 10; seat 0, its partner, has an ace
  const s = midHand(['3c 5d Ac 8h 8s', '10d 4c 6h', '7h 9s 2s'], { landlord: 2, turn: 0 });
  const t = { ...s, top: { seat: 1, cards: P('10d'), combo: K('10d') }, passes: 0 };
  t.hands[1] = P('4c 6h');
  const m = decide(view(t, 0), { level: DIFFICULTIES.normal, persona: ROBOTS[0], seed: 'p' });
  assert.equal(m.type, 'pass');
  // The landlord has one card left: lead a pair, not a single
  const u = midHand(['3c 5d 8h 8s', '10d 4c 6h', '2s'], { landlord: 2, turn: 0 });
  const lead = decide(view(u, 0), { level: DIFFICULTIES.normal, persona: ROBOTS[0], seed: 'q' });
  assert.ok(lead.cards.length > 1 || rankKey(lead.cards[0]) >= rankKey(C('2s')), `led ${lead.cards}`);
});

// --- the planner and Group ---

test('a plan covers the hand exactly, and Group arranges the whole hand', () => {
  const rng = seededRng('plan');
  for (let k = 0; k < 40; k++) {
    const hand = shuffle(ALL.slice(), rng).slice(0, 17 + (k % 4));
    const { plays: list } = makePlanner(hand).plan();
    assert.deepEqual(sortCards(list.flatMap((p) => p.cards)), sortCards(hand));
    for (const p of list) assert.ok(classify(p.cards));
    const groups = groupHand(hand);
    assert.deepEqual(sortCards(groups.flat()), sortCards(hand));
  }
  const order = groupHand(P('5c 5d 5h 5s 3c 4d 9h 10s Jc Qd Kc Kd'));
  assert.equal(classify(order[0]).type, 'bomb', 'bombs first');
  assert.deepEqual(unseenCounts(P('BJ RJ'))[13], 0);
});

test('scoreMoves gives every legal move a score and a reason', () => {
  const s = midHand(['3c 3d 9h 9s Kc', '5c 5d Kd', '7h 7s 2s'], { landlord: 0 });
  const v = view(s, 0);
  const moves = legalFromView(v);
  const scored = scoreMoves(v, moves, { persona: COACH });
  assert.equal(scored.length, moves.length);
  for (const x of scored) assert.ok(Number.isFinite(x.score) && x.reason);
});

// --- explanations ---

test('explainBeat says why a play beats another', () => {
  assert.match(explainBeat(K('9c 9d'), K('8c 8d')), /pairs go by rank/);
  assert.match(explainBeat(K('8c 8d 8h 3c'), K('7h 7s 7d Ac')), /goes by the three/);
  assert.match(explainBeat(K('5c 5d 5h 5s'), K('Ac Ad')), /bomb beats any play/);
  assert.match(explainBeat(K('BJ RJ'), K('5c 5d 5h 5s')), /rocket beats everything/);
  assert.match(explainBeat(K('6c 6d 6h 6s'), K('5c 5d 5h 5s')), /bombs go by rank/);
  assert.match(explainBeat(K('9c 9d'), K('8c')), /Only a single/);
  assert.equal(explainBeat(K('7c'), K('8c')), '');
  assert.match(explainBeat(K('4c 4d 4h 5c 5d 5h 9c 10d'), K('3c 3d 3h 4s 4d 4h 7c 8d')), /airplanes go by their triples/);
  assert.equal(controlWords(P('RJ 2c 2d 5h')), 'the red joker and two 2s');
});

test('explainHand: who went out, the stake, the doublings and what was left', () => {
  let s = midHand(['5c 5d 5h 5s 3c', 'Kd Qs', '7h 2s'], { landlord: 0, bid: 2, playCount: [2, 0, 0] });
  s = play(s, 0, '3c');
  s = pass(s, 1);
  s = pass(s, 2);
  s = play(s, 0, '5c 5d 5h 5s');
  const names = ['You', 'Rivet', 'Volt'];
  const lines = explainHand(s, names);
  assert.match(lines[0], /You went out with bomb, four 5s, a win for the landlord/);
  assert.match(lines.join(' '), /Bid 2 × 2 \(a bomb\) × 2 \(the spring\) = 8/);
  assert.match(lines.join(' '), /spring/);
  assert.match(lines.join(' '), /Volt had 2 cards left \(7♥ 2♠\), still holding a 2/);
  assert.match(lines.join(' '), /Rivet played|You played bomb/);
});
