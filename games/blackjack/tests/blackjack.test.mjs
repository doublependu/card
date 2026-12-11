// Blackjack's rules: totals, the deal, insurance and the peek, hit/stand/double/split/surrender, the dealer's play, settling, the shoe
// and the cut card, and random hands for the invariants (every card in exactly one place; a legal move is never refused; every hand
// ends).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, apply, legal, total, isBlackjack, handResult, inPlay, view, DEFAULT_OPTIONS } from '../src/rules/blackjack.js';
import { parseCards, packs } from '@card/shared/cards/ids.js';
import { seededRng, shuffle, randomInt } from '@card/shared/rules/deck.js';

const C = (s) => parseCards(s);
/** A shoe stacked from the top: each seat's first card, the dealer's up card, each seat's second, the hole card, then the rest */
function stacked(top, decks = 2) {
  const t = C(top);
  const rest = shuffle(packs(decks).filter((c) => !t.includes(c)), seededRng('rest'));
  return [...t, ...rest];
}

test('totals: soft and hard, aces counted down', () => {
  assert.deepEqual(total(C('As 6h')), { total: 17, soft: true });
  assert.deepEqual(total(C('As 6h 9c')), { total: 16, soft: false });
  assert.deepEqual(total(C('As Ad 9c')), { total: 21, soft: true });
  assert.deepEqual(total(C('Ks Qd 2c')), { total: 22, soft: false });
  assert.ok(isBlackjack({ cards: C('As Kd'), split: false }));
  assert.ok(!isBlackjack({ cards: C('As Kd'), split: true }));
});

test('the deal: two cards each, the dealer’s up card and hole card; a stand and a hit; the dealer draws to 17', () => {
  // You: 10 7; dealer up 6, hole 10; then the dealer draws 5 → 21
  let s = create({ players: 1 }, null, { shoe: stacked('Th 6c 7d Ts 5h 9c') });
  assert.equal(s.phase, 'play');
  assert.equal(s.turn, 0);
  assert.deepEqual(legal(s, 0).map((m) => m.type), ['stand', 'hit', 'double']);
  const r = apply(s, { type: 'stand', seat: 0 });
  s = r.state;
  assert.ok(s.over);
  assert.equal(s.dealer.cards.length, 3);
  assert.equal(total(s.dealer.cards).total, 21);
  assert.equal(s.results[0].total, -1);
  assert.ok(r.events.some((e) => e.type === 'reveal'));
});

test('blackjack pays 3:2; against a dealer blackjack it pushes', () => {
  let s = create({ players: 2 }, null, { shoe: stacked('As 9h 8c Kd 9d 7s') });
  // Seat 0 has a natural and is done; seat 1 plays
  assert.equal(s.turn, 1);
  s = apply(s, { type: 'stand', seat: 1 }).state;
  assert.equal(s.results[0].total, 1.5);
  // The dealer shows an ace: insurance, then the peek finds blackjack
  s = create({ players: 1 }, null, { shoe: stacked('As Ac Kd Kh') });
  assert.equal(s.phase, 'insurance');
  s = apply(s, { type: 'insurance', seat: 0, take: false }).state;
  assert.ok(s.over);
  assert.equal(s.results[0].total, 0, 'blackjack against blackjack pushes');
});

test('insurance: costs ½, pays 2:1 when the dealer has blackjack (even money for a natural)', () => {
  let s = create({ players: 1 }, null, { shoe: stacked('9s Ac 9d Kh') });
  s = apply(s, { type: 'insurance', seat: 0, take: true }).state;
  assert.ok(s.over);
  assert.equal(s.results[0].total, 0, 'lose the hand (-1), win the insurance (+1)');
  s = create({ players: 1 }, null, { shoe: stacked('9s Ac 9d 7h 2c') });
  s = apply(s, { type: 'insurance', seat: 0, take: true }).state;
  assert.equal(s.phase, 'play');
  s = apply(s, { type: 'stand', seat: 0 }).state;
  assert.ok(s.over);
  // 18 against soft 18 pushes; the insurance is lost
  assert.equal(s.results[0].total, -0.5);
});

test('double: one card for twice the points; split: two hands, aces one card each', () => {
  let s = create({ players: 1 }, null, { shoe: stacked('6h 5c 5d 9s Th 8c') });
  s = apply(s, { type: 'double', seat: 0 }).state;
  // 6+5+10 = 21 doubled; dealer 5+9+8 = 22
  assert.ok(s.over);
  assert.equal(s.results[0].total, 2);
  // Split 8s: each hand gets its second card in turn
  s = create({ players: 1 }, null, { shoe: stacked('8h 6c 8d Ts 3c 2h') });
  s = apply(s, { type: 'split', seat: 0 }).state;
  assert.equal(s.spots[0].hands.length, 2);
  assert.deepEqual(s.spots[0].hands[0].cards, C('8h 3c'));
  assert.equal(s.spots[0].hands[1].cards.length, 1);
  s = apply(s, { type: 'double', seat: 0 }).state; // double after split: 8 3 + next
  assert.equal(s.hand, 1);
  assert.equal(s.spots[0].hands[1].cards.length, 2);
  // Split aces: one card each, then the hand is over for you
  s = create({ players: 1 }, null, { shoe: stacked('Ah 6c Ad Ts Kc 9h 2c') });
  s = apply(s, { type: 'split', seat: 0 }).state;
  assert.ok(s.over || s.phase === 'dealer');
  assert.deepEqual(s.spots[0].hands.map((h) => h.cards.length), [2, 2]);
  assert.equal(s.results[0].hands[0], 1, 'A K after a split is 21, not a blackjack: it wins 1');
});

test('surrender, when it’s on: half a point back', () => {
  const s0 = create({ players: 1, surrender: true }, null, { shoe: stacked('Th Tc 6d 9s') });
  assert.ok(legal(s0, 0).some((m) => m.type === 'surrender'));
  const s = apply(s0, { type: 'surrender', seat: 0 }).state;
  assert.equal(s.results[0].total, -0.5);
  assert.ok(!legal(create({ players: 1 }, null, { shoe: stacked('Th Tc 6d 9s') }), 0).some((m) => m.type === 'surrender'));
});

test('the no-hole-card game: a surrender gets half back only if the dealer has no blackjack (late surrender)', () => {
  const play = (shoe) => {
    let s = create({ players: 1, peek: false, surrender: true }, null, { shoe: stacked(shoe) });
    s = apply(s, { type: 'insurance', seat: 0, take: false }).state;
    return apply(s, { type: 'surrender', seat: 0 }).state;
  };
  // 16 against an ace: the dealer's second card is a king (blackjack), then a 7 (18)
  assert.equal(play('Th Ac 6d Kh').results[0].total, -1);
  assert.equal(play('Th Ac 6d 7h').results[0].total, -0.5);
});

test('the no-hole-card game: the dealer’s second card comes last, and a blackjack takes doubles and splits too', () => {
  let s = create({ players: 1, peek: false }, null, { shoe: stacked('8h Ac 3d 9c Kh') });
  assert.equal(s.dealer.cards.length, 1);
  // 11 against an ace, insured no; double → 8 3 9 = 20; dealer A K = blackjack: lose 2
  s = apply(s, { type: 'insurance', seat: 0, take: false }).state;
  s = apply(s, { type: 'double', seat: 0 }).state;
  assert.ok(s.over);
  assert.equal(s.results[0].total, -2);
});

test('the dealer hits soft 17 when the rules say so', () => {
  // You 10 8; the dealer's up card is the 6 and the hole card the ace (no insurance, no peek)
  const shoe = stacked('Th 6s 8d Ac 4h');
  let s = apply(create({ players: 1 }, null, { shoe }), { type: 'stand', seat: 0 }).state;
  assert.equal(total(s.dealer.cards).total, 17, 'stands on soft 17');
  s = apply(create({ players: 1, h17: true }, null, { shoe }), { type: 'stand', seat: 0 }).state;
  assert.equal(total(s.dealer.cards).total, 21, 'hits soft 17: A 6 4');
});

test('the shoe carries over, and the cut card brings a fresh shuffle', () => {
  const rng = seededRng('shoe');
  let s = create({ players: 3 }, rng, {});
  let hands = 0, shuffles = 0;
  while (hands < 300) {
    while (!s.over) { const m = legal(s, s.turn); s = apply(s, m.find((x) => x.type === 'stand') ?? m[0]).state; }
    // Every card of the two packs is somewhere: the shoe, the discards, or on the table
    const all = [...s.shoe, ...s.discards, ...inPlay(s)].sort((a, b) => a - b);
    assert.deepEqual(all, packs(2).slice().sort((a, b) => a - b));
    if (s.reshuffle) shuffles++;
    s = create({ players: 3 }, rng, { shoe: s.shoe, discards: [...s.discards, ...inPlay(s)], reshuffle: s.reshuffle });
    hands++;
  }
  assert.ok(shuffles > 15 && shuffles < 40, `${shuffles} shuffles in 300 hands`);
});

test('random hands: legal moves are never refused, every hand ends, the view hides only the hole card and the shoe', () => {
  const rng = seededRng('random');
  for (let g = 0; g < 3000; g++) {
    const players = 1 + randomInt(rng, 5);
    const rules = { players, h17: randomInt(rng, 2) === 1, peek: randomInt(rng, 3) > 0, surrender: randomInt(rng, 2) === 1, decks: 1 + randomInt(rng, 2) };
    let s = create(rules, rng, {});
    let steps = 0;
    while (!s.over) {
      const v = view(s, s.turn);
      if (s.dealer.hole) assert.equal(v.dealer.length, 1);
      assert.ok(!('shoe' in v));
      const moves = legal(s, s.turn);
      assert.ok(moves.length, 'someone to move');
      const r = apply(s, moves[randomInt(rng, moves.length)]);
      assert.ok(!r.error, r.error);
      s = r.state;
      assert.ok(++steps < 200);
    }
    for (const spot of s.spots) assert.ok(spot.hands.length <= DEFAULT_OPTIONS.maxHands);
    assert.equal(s.results.length, players);
  }
});

test('a hand’s result, by the table', () => {
  const o = DEFAULT_OPTIONS;
  assert.equal(handResult({ cards: C('Th 9c'), bet: 1 }, C('Td 8c'), o), 1);
  assert.equal(handResult({ cards: C('Th 9c'), bet: 2 }, C('Td 9h'), o), 0);
  assert.equal(handResult({ cards: C('Th 6c 9d'), bet: 1 }, C('Td 6h Kc'), o), -1, 'the player busts first');
  assert.equal(handResult({ cards: C('Th 6c'), bet: 1 }, C('Td 6h Kc'), o), 1);
});
