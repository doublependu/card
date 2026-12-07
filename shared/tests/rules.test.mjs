// The rules kit: dealing, combination search, the climbing round and the trick loop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seededRng, shuffle, deal, deckForHands, stackedDeck, shuffledPacks } from '../src/rules/deck.js';
import { sameRank, runs, without, holds, choose } from '../src/rules/combos.js';
import { climbing } from '../src/rules/climbing.js';
import { trickTaking, followSuit, trickWinner } from '../src/rules/tricks.js';
import { newMatch, addHand } from '../src/rules/match.js';
import { packs, parseCards, parseCard, cardText, rankOf, suitOf, faceOf, deckOf, isRed } from '../src/cards/ids.js';

test('card ids: parse and print, two decks, jokers', () => {
  assert.equal(cardText(parseCard('As')), 'A♠');
  assert.equal(cardText(parseCard('10h')), '10♥');
  assert.equal(parseCard('Th'), parseCard('10h'));
  assert.equal(faceOf(parseCard('RJ#1')), 53);
  assert.equal(deckOf(parseCard('2c#1')), 1);
  assert.equal(rankOf(parseCard('BJ')), -1);
  assert.ok(isRed(parseCard('RJ')) && !isRed(parseCard('BJ')) && isRed(parseCard('Qd')));
  assert.equal(packs(2, { jokers: true }).length, 108);
  assert.equal(new Set(packs(2, { jokers: true })).size, 108);
});

test('shuffles are seeded and keep every card', () => {
  const a = shuffledPacks(seededRng(1), 2, { jokers: true });
  const b = shuffledPacks(seededRng(1), 2, { jokers: true });
  assert.deepEqual(a, b);
  assert.deepEqual(a.slice().sort((x, y) => x - y), packs(2, { jokers: true }));
});

test('deal and stacked deals', () => {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  const { hands, rest } = deal(deck, 4, 13, 1);
  assert.equal(hands[1][0], 0);
  assert.equal(hands[2][0], 1);
  assert.equal(rest.length, 0);
  const want = [parseCards('As Ks'), parseCards('2c 3c'), parseCards('4d 5d')];
  const stacked = deckForHands(want, packs(1), seededRng(2), { first: 0 });
  const dealt = deal(stacked, 3, 2, 0).hands;
  assert.deepEqual(dealt, want);
  const s = stackedDeck([5, null, 7], packs(1), seededRng(3));
  assert.equal(s[0], 5);
  assert.equal(s[2], 7);
  assert.equal(new Set(s).size, 52);
});

test('combination search: same rank with wilds, runs with gaps', () => {
  const key = (c) => rankOf(c);
  const hand = parseCards('3c 3d 5h 6h 6s 7c');
  const pairs = sameRank(hand, 2, { key });
  assert.deepEqual(pairs.map((p) => p.key), [1, 4]);
  const wild = parseCard('Qh');
  const withWild = sameRank(hand, 3, { key, wilds: [wild] });
  assert.ok(withWild.some((p) => p.key === 1 && p.wilds === 1));
  const all = sameRank(parseCards('9c 9d 9h'), 2, { key, all: true });
  assert.equal(all.length, 3);
  const straight = runs(parseCards('3c 4d 6h 7s'), { key, length: 5, ranks: [1, 2, 3, 4, 5, 6], wilds: [wild] });
  assert.ok(straight.some((r) => r.wilds === 1 && r.cards.length === 5));
  assert.deepEqual(without([1, 2, 2, 3], [2]), [1, 2, 3]);
  assert.ok(holds([1, 2, 2], [2, 2]) && !holds([1, 2], [2, 2]));
  assert.equal([...choose([1, 2, 3, 4], 2)].length, 6);
});

// A toy climbing game: singles and pairs by rank, to test the round
const toy = climbing({
  classify: (cards) => {
    if (cards.length === 1) return { type: 'single', rank: rankOf(cards[0]) };
    if (cards.length === 2 && rankOf(cards[0]) === rankOf(cards[1])) return { type: 'pair', rank: rankOf(cards[0]) };
    return null;
  },
  beats: (a, b) => a.type === b.type && a.rank > b.rank,
  plays: (hand, top) => {
    const out = hand.map((c) => [c]);
    for (const p of sameRank(hand, 2, { key: rankOf })) out.push(p.cards);
    return out.filter((cards) => !top || toy.beats(toy.classify(cards), top));
  },
  handOver: (s) => s.out.length >= 1
});

test('climbing: a round ends when everyone else passes; the winner leads', () => {
  const s0 = toy.start({ hands: [parseCards('3c 9d'), parseCards('5c Kd'), parseCards('4c 4d Ah')] }, 0);
  let r = toy.apply(s0, { type: 'play', seat: 0, cards: [parseCard('3c')] });
  assert.ok(!r.error);
  assert.equal(r.state.turn, 1);
  r = toy.apply(r.state, { type: 'play', seat: 1, cards: [parseCard('Kd')] });
  r = toy.apply(r.state, { type: 'pass', seat: 2 });
  assert.equal(toy.apply(r.state, { type: 'play', seat: 0, cards: [parseCard('9d')] }).error, 'That doesn’t beat the play on the table.');
  r = toy.apply(r.state, { type: 'pass', seat: 0 });
  assert.ok(r.events.some((e) => e.type === 'round' && e.leader === 1));
  assert.equal(r.state.turn, 1);
  assert.equal(r.state.top, null);
  assert.equal(toy.apply(r.state, { type: 'pass', seat: 1 }).error, 'You lead this round: you can’t pass.');
  r = toy.apply(r.state, { type: 'play', seat: 1, cards: [parseCard('5c')] });
  assert.ok(r.state.over);
  assert.deepEqual(r.state.out, [1]);
});

test('climbing: legal moves include pass only when following', () => {
  const s0 = toy.start({ hands: [parseCards('3c 3d'), parseCards('5c'), parseCards('4c')] }, 0);
  const moves = toy.legal(s0, 0);
  assert.ok(moves.every((m) => m.type === 'play'));
  assert.equal(moves.length, 3);
});

test('tricks: follow suit, the highest of the led suit wins, trumps beat it', () => {
  const suit = suitOf, rank = rankOf;
  const rules = trickTaking({
    plays: (s, seat) => followSuit(s, seat, suit),
    winner: (trick) => trickWinner(trick, { suit, rank, trump: 3 })
  });
  const s0 = rules.start({ hands: [parseCards('Ah 2c'), parseCards('Kh 3s'), parseCards('5d 2s Jh'), parseCards('Qh 9h')] }, 0);
  let r = rules.apply(s0, { type: 'play', seat: 0, cards: [parseCard('2c')] });
  assert.equal(rules.legal(r.state, 1).length, 2); // void in clubs: anything
  r = rules.apply(r.state, { type: 'play', seat: 1, cards: [parseCard('3s')] });
  r = rules.apply(r.state, { type: 'play', seat: 2, cards: [parseCard('5d')] });
  assert.ok(rules.apply(r.state, { type: 'play', seat: 3, cards: [parseCard('Qh')] }).state);
  r = rules.apply(r.state, { type: 'play', seat: 3, cards: [parseCard('Qh')] });
  assert.equal(r.events.find((e) => e.type === 'trick').winner, 1);
  assert.equal(r.state.turn, 1);
  // Must follow hearts when you have one
  r = rules.apply(r.state, { type: 'play', seat: 1, cards: [parseCard('Kh')] });
  assert.match(rules.apply(r.state, { type: 'play', seat: 2, cards: [parseCard('2s')] }).error ?? '', /follow/);
});

test('match: totals, dealer, target', () => {
  const m = newMatch({ players: 3, target: 100 });
  addHand(m, { scores: [40, 0, 0] });
  assert.equal(m.dealer, 1);
  addHand(m, { scores: [70, 0, 0] });
  assert.ok(m.over);
  assert.equal(m.winner, 0);
});

test('climbing: with passing final, the round ends once everyone who passed is skipped', () => {
  const final = climbing({
    classify: (cards) => (cards.length === 1 ? { type: 'single', rank: rankOf(cards[0]) } : null),
    beats: (a, b) => a.rank > b.rank,
    plays: (hand, top) => hand.map((c) => [c]).filter(([c]) => !top || rankOf(c) > top.rank),
    passFinal: () => true,
    handOver: (s) => s.out.length >= 1
  });
  // seat 1 passes, 2 plays, 3 plays, 0 passes, 2 plays, 3 passes: everyone but 2 has passed, so 2 wins the round and leads
  let s = final.start({ hands: [parseCards('3c 9c'), parseCards('4c 9d'), parseCards('6c Kc Ac'), parseCards('8c Qc 9h')] }, 0);
  let r = final.apply(s, { type: 'play', seat: 0, cards: [parseCard('3c')] });
  r = final.apply(r.state, { type: 'pass', seat: 1 });
  r = final.apply(r.state, { type: 'play', seat: 2, cards: [parseCard('6c')] });
  r = final.apply(r.state, { type: 'play', seat: 3, cards: [parseCard('8c')] });
  r = final.apply(r.state, { type: 'pass', seat: 0 });
  assert.equal(r.state.turn, 2);
  r = final.apply(r.state, { type: 'play', seat: 2, cards: [parseCard('Kc')] });
  r = final.apply(r.state, { type: 'pass', seat: 3 });
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 2 && e.leader === 2));
  assert.equal(r.state.top, null);
  assert.equal(r.state.turn, 2);
});

test('runs: all gives every suit choice', () => {
  const key = (c) => rankOf(c);
  const r = runs(parseCards('3c 3d 4h 5s 5c 6d 7h'), { key, length: 5, ranks: [1, 2, 3, 4, 5], all: true });
  assert.equal(r.length, 4);
  assert.equal(new Set(r.map((x) => x.cards.join())).size, 4);
});

test('tricks: a claim takes the tricks claimed and gives the rest to the other side', () => {
  const rules = trickTaking({ plays: (s, seat) => followSuit(s, seat, suitOf), winner: (trick) => trickWinner(trick, { suit: suitOf, rank: rankOf }) });
  let s = rules.start({ hands: [parseCards('Ah Kh'), parseCards('2h 3h'), parseCards('4h 5h'), parseCards('6h 7h')] }, 0);
  s = rules.apply(s, { type: 'play', seat: 0, cards: [parseCard('Ah')] }).state;
  const r = rules.claim(s, { seat: 0, tricks: 2 });
  assert.ok(r.state.over);
  assert.equal(r.state.won[0], 2);
  assert.equal(r.state.won[1], 0);
  assert.ok(r.events.some((e) => e.type === 'over'));
});

test('tricks: valid() checks a play directly and replace() plays part of it', () => {
  // A toy game: any cards of one suit; a multi-card lead (a "throw") plays only its lowest card
  const sameSuit = (cards) => cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const rules = trickTaking({
    plays: (s, seat) => s.hands[seat].map((c) => [c]),
    valid: (s, move) => (sameSuit(move.cards) ? null : 'One suit at a time.'),
    replace: (s, move, events) => {
      if (move.cards.length < 2) return null;
      const low = move.cards.reduce((a, b) => (rankOf(a) < rankOf(b) ? a : b));
      events.push({ type: 'withdrawn', seat: move.seat, cards: move.cards.filter((c) => c !== low) });
      return [low];
    },
    winner: (trick) => trickWinner(trick, { suit: suitOf, rank: rankOf })
  });
  const s0 = rules.start({ hands: [parseCards('Ah Kh 2h'), parseCards('3h 4s')] }, 0);
  assert.match(rules.apply(s0, { type: 'play', seat: 0, cards: parseCards('Ah 4s') }).error ?? '', /in your hand|One suit/);
  const r = rules.apply(s0, { type: 'play', seat: 0, cards: parseCards('Ah Kh 2h') });
  assert.ok(r.state);
  assert.deepEqual(r.state.trick[0].cards, [parseCard('2h')]);
  assert.deepEqual(r.state.hands[0].slice().sort(), parseCards('Ah Kh').sort());
  assert.equal(r.events[0].type, 'withdrawn');
  assert.deepEqual(r.events.find((e) => e.type === 'play').cards, [parseCard('2h')]);
});
