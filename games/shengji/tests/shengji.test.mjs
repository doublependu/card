// Shengji: the trump order, every kind of play and how plays compare, following, the throw's check and its penalty, declaring in the
// deal, the kitty, scoring and the level table (with the house rules), the reducer's invariants over many random hands, robots and the
// play strategies that never make an illegal move, what a seat may see, and the explanations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCard } from '@card/shared/cards/ids.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS, COACH } from '@card/shared/bots/robots.js';
import { keyOf, isTrump, pointsOf, pointsIn, sortKey, cardsText, TRUMP } from '../src/rules/cards.js';
import {
  classify, describe, followError, followable, winningPlay, beats, throwCheck, followChoices, simpleLeads, tractorsIn, pairsOf
} from '../src/rules/combos.js';
import { ALL, create, apply, check, legal, view, setup, declareOptions, KITTY, playChoices, teamOf } from '../src/rules/shengji.js';
import { newMatch, band, settle, rise, compulsory, levelFor, bandText } from '../src/rules/levels.js';
import { decide, chooseBury, chooseDeclare } from '../src/bots/decide.js';
import { explainHand, trickWords } from '../src/explain.js';
import { playHand, playMatch } from '../tools/headless.mjs';
import { POLICIES } from '../tools/policies.mjs';

/** Card ids from names; the second copy when a name repeats: P('As As Kh') */
function P(text, used = new Set()) {
  return text.trim().split(/\s+/).map((t) => {
    let c = parseCard(t);
    if (used.has(c)) c += 54;
    used.add(c);
    return c;
  });
}
const L = (rank) => '23456789TJQKA'.indexOf(rank); // a level by its rank letter
const ctx = (level, trump) => ({ level: L(level), trump });
const C = (cards, c) => classify(P(cards), c);
const S = 3, H = 2, D = 1, CL = 0, NT = -1;

test('the trump order: red joker, black joker, the trump level card, the other level cards (equal), then the trump suit', () => {
  const c = ctx('7', S);
  const k = (t) => keyOf(parseCard(t), c);
  assert.ok(k('RJ') > k('BJ'));
  assert.ok(k('BJ') > k('7s'));
  assert.ok(k('7s') > k('7h'));
  assert.equal(k('7h'), k('7d'));
  assert.equal(k('7d'), k('7c'));
  assert.ok(k('7c') > k('As'));
  assert.ok(k('As') > k('Ks'));
  // The level comes out of each suit: 6 and 8 are adjacent
  assert.equal(k('8h') - k('6h'), 1);
  for (const t of ['RJ', 'BJ', '7c', '7d', '2s', 'As']) assert.ok(isTrump(parseCard(t), c), t);
  for (const t of ['Ah', '2h', 'Kc']) assert.ok(!isTrump(parseCard(t), c), t);
});

test('no trumps: only the jokers and the level cards are trumps, and the level cards are all equal', () => {
  const c = ctx('5', NT);
  assert.ok(isTrump(parseCard('5h'), c) && isTrump(parseCard('BJ'), c));
  assert.ok(!isTrump(parseCard('As'), c));
  assert.equal(keyOf(parseCard('5h'), c), keyOf(parseCard('5s'), c));
  assert.ok(keyOf(parseCard('RJ'), c) > keyOf(parseCard('BJ'), c));
});

test('points: 5s 5, 10s and kings 10, 200 in the two packs; sorting puts trumps last', () => {
  assert.equal(pointsOf(parseCard('5c')), 5);
  assert.equal(pointsOf(parseCard('10d')), 10);
  assert.equal(pointsOf(parseCard('Kh')), 10);
  assert.equal(pointsOf(parseCard('Qh')), 0);
  assert.equal(pointsIn(ALL), 200);
  assert.equal(ALL.length, 108);
  const c = ctx('2', H);
  assert.ok(sortKey(parseCard('3h'), c) > sortKey(parseCard('As'), c));
  assert.ok(sortKey(parseCard('2c'), c) > sortKey(parseCard('Ah'), c));
});

test('every kind of play: single, pair, tractor (across the missing level, and in trumps), throw, mixed', () => {
  const c = ctx('5', H);
  assert.equal(C('9s', c).kind, 'single');
  assert.equal(C('9s 9s', c).kind, 'pair');
  assert.equal(C('9s 9d', c).kind, 'mixed');
  assert.equal(C('9s 10s', c).kind, 'throw');
  const t = C('7s 7s 8s 8s', c);
  assert.equal(t.kind, 'tractor');
  assert.equal(t.length, 2);
  // 4 and 6 are adjacent with 5 as the level
  assert.equal(C('4s 4s 6s 6s', c).kind, 'tractor');
  // In trumps: A♥ A♥, then the off-suit level pair, then the trump level pair, then the jokers
  assert.equal(C('Ah Ah 5c 5c 5h 5h', c).kind, 'tractor');
  assert.equal(C('Ah Ah 5c 5c 5h 5h', c).length, 3);
  assert.equal(C('5h 5h BJ BJ RJ RJ', c).kind, 'tractor');
  // Two off-suit level pairs are equal, not consecutive: a throw
  assert.equal(C('5c 5c 5d 5d', c).kind, 'throw');
  assert.equal(C('As As Ks', c).kind, 'throw');
  assert.equal(C('As As Ks', c).pairs, 1);
  assert.equal(describe(P('7s 7s 8s 8s'), c), 'Tractor, ♠ 7-7-8-8');
});

test('comparing plays: higher in suit or any trump beats a single; equal cards, the first wins', () => {
  const c = ctx('2', H);
  const trick = (...plays) => { const used = new Set(); return plays.map(([seat, cards]) => ({ seat, cards: P(cards, used) })); };
  assert.equal(winningPlay(trick([0, 'Ks'], [1, 'As'], [2, '3h'], [3, '9s']), c).seat, 2);
  assert.equal(winningPlay(trick([0, 'Ks'], [1, 'Ks'], [2, '4s'], [3, '9d']), c).seat, 0);
  assert.equal(winningPlay(trick([0, 'Ks'], [1, '2c'], [2, '2s'], [3, '3h']), c).seat, 1); // level cards equal: the first
  assert.equal(winningPlay(trick([0, 'Ks'], [1, '2c'], [2, '2h'], [3, 'BJ']), c).seat, 3);
});

test('comparing plays: a pair only by a higher pair, a tractor only by a longer-equal tractor, a throw only by trumps', () => {
  const c = ctx('2', H);
  const used = new Set();
  const T = (...plays) => plays.map(([seat, cards]) => ({ seat, cards: P(cards, used) }));
  assert.equal(winningPlay(T([0, '9s 9s'], [1, 'As Ks'], [2, 'Js Js'], [3, '4s 5s']), c).seat, 2);
  used.clear();
  assert.equal(winningPlay(T([0, '9s 9s'], [1, '3h 4h'], [2, 'Qs Qs'], [3, '5h 5h']), c).seat, 3); // a trump pair over the queens
  used.clear();
  assert.equal(winningPlay(T([0, '7s 7s 8s 8s'], [1, 'As As Ks Ks'], [2, 'Js Js 9s 9s'], [3, '3h 3h 4h 4h']), c).seat, 3);
  used.clear();
  // A throw: a higher plain card doesn't beat it; trumps with as many pairs do
  assert.equal(winningPlay(T([0, 'As Ks'], [1, 'Qs Js'], [2, '3h 9h'], [3, '4d 5d']), c).seat, 2);
  used.clear();
  assert.equal(winningPlay(T([0, 'As As Ks'], [1, 'Qs Js 10s'], [2, '3h 4h 9h'], [3, '6h 6h 7h']), c).seat, 3);
});

test('following: as many of the suit led as you have, pairs as owed; trumps count as one suit', () => {
  const c = ctx('2', H);
  const lead = C('9s 9s', c);
  const hand = P('Js Js 4s 7d 8c');
  assert.equal(followError(hand, lead, P('Js Js'), c), null);
  assert.match(followError(hand, lead, [hand[0], hand[2]], c), /pair/);
  assert.match(followError(hand, lead, [hand[2], hand[3]], c), /Follow suit/);
  assert.match(followError(hand, lead, P('7d 8c'), c), /Follow suit|pair/);
  assert.deepEqual(followable(hand, lead, c).sort(), P('Js Js').sort());
  // Short of the suit: all of it, then anything
  const short = P('4s 7d 8c');
  assert.equal(followError(short, lead, [short[0], short[1]], c), null);
  assert.match(followError(short, lead, [short[1], short[2]], c), /all your spades/);
  // A level card led is a trump: follow with a trump
  const tlead = C('2c', c);
  const th = P('5h 8c Kd');
  assert.ok(followError(th, tlead, P('8c'), c));
  assert.equal(followError(th, tlead, [th[0]], c), null);
  // A tractor needs pairs, not necessarily in a row
  const tr = C('7s 7s 8s 8s', c);
  const h2 = P('3s 3s Js Js 4s 9d');
  assert.equal(followError(h2, tr, P('3s 3s Js Js'), c), null);
  assert.match(followError(h2, tr, [h2[0], h2[1], h2[2], h2[4]], c), /2 pairs/);
});

test('the throw’s check: anyone (even a partner) holding a higher card fails it; the smallest part they could beat is played', () => {
  const c = ctx('2', H);
  const used = new Set();
  const cards = P('As As Ks', used);
  assert.equal(throwCheck(cards, c, [{ seat: 1, hand: P('Ks 4s', used) }, { seat: 2, hand: P('Qs', used) }]), null);
  const used2 = new Set();
  const t2 = P('Ah Qh', used2);
  const fail = throwCheck(t2.map((x) => x), ctx('2', S), [{ seat: 1, hand: P('6h', used2) }, { seat: 2, hand: P('Kh', used2) }]);
  assert.equal(fail.by, 2);
  assert.deepEqual(fail.part.cards, [t2[1]]);
  // A pair part beaten by a higher pair
  const used3 = new Set();
  const t3 = P('Qs Qs As', used3);
  const f3 = throwCheck(t3, c, [{ seat: 3, hand: P('Ks Ks', used3) }]);
  assert.equal(f3.part.cards.length, 2);
});

test('a failed throw: the beatable part is played, and 10 points a card taken back go to the other side', () => {
  const used = new Set();
  const spec = (starter) => ({ hands: [P('Kh 5h 8c', used), P('6h 7h 10c', used), P('Jh 9h Qc', used), P('Ah Qh 3c', used)], level: 0, trump: S, starter, leader: 3 });
  // West (a declarer) throws: the defenders' tally goes up
  let s = setup({}, spec(3));
  let r = apply(s, { type: 'play', seat: 3, cards: s.hands[3].slice(0, 2) });
  assert.ok(!r.error, r.error);
  const ev = r.events.find((e) => e.type === 'throw-failed');
  assert.equal(ev.penalty, 10);
  assert.equal(r.state.points, 10);
  assert.equal(r.state.trick[0].cards.length, 1);
  assert.equal(r.state.hands[3].length, 2);
  // A defender throws: it comes off the defenders' tally
  used.clear();
  s = setup({}, spec(0));
  r = apply(s, { type: 'play', seat: 3, cards: s.hands[3].slice(0, 2) });
  assert.equal(r.state.points, -10);
});

test('declaring: a level card, a pair overrules a single, jokers overrule a pair (red over black), a single never a single', () => {
  const used = new Set();
  const mine = P('2s 2s BJ BJ RJ RJ 2h', used);
  let s = setup({}, { hands: [mine, [], [], []], level: 0, trump: NT, starter: 0 });
  s = { ...s, phase: 'deal', dealt: 50, trump: null, declarations: [], starter: -1, firstHand: true, hands: [mine, P('2d 2c', used), [], []] };
  assert.equal(check(s, { type: 'declare', seat: 0, cards: [mine[0]] }), null);
  let r = apply(s, { type: 'declare', seat: 0, cards: [mine[0]] });
  assert.equal(r.state.trump, S);
  assert.ok(r.events[0].first);
  // Another single can't overrule
  assert.match(check(r.state, { type: 'declare', seat: 1, cards: [s.hands[1][0]] }), /single/);
  // The pair can (here, the same player strengthening)
  r = apply(r.state, { type: 'declare', seat: 0, cards: [mine[0], mine[1]] });
  assert.ok(!r.error);
  assert.equal(r.events[0].overruled.seat, 0);
  // A pair of 2♥ can't overrule a pair; black jokers can; red over black
  assert.ok(check(r.state, { type: 'declare', seat: 0, cards: [mine[6], mine[6]] }));
  r = apply(r.state, { type: 'declare', seat: 0, cards: [mine[2], mine[3]] });
  assert.equal(r.state.trump, -1);
  assert.ok(check(r.state, { type: 'declare', seat: 0, cards: [mine[2], mine[3]] }));
  assert.equal(declareOptions(r.state, 0).length, 1);
  r = apply(r.state, { type: 'declare', seat: 0, cards: [mine[4], mine[5]] });
  assert.ok(!r.error);
  assert.equal(declareOptions(r.state, 0).length, 0);
  // Not a level card
  assert.ok(check(s, { type: 'declare', seat: 1, cards: P('3s') }));
});

test('the deal: 25 each and 8 in the kitty; nobody declares in the first hand → dealt again; later the kitty names trumps', () => {
  let s = create({}, seededRng(5), { first: 2, level: 0, starter: -1 });
  for (let k = 0; k < 100; k++) s = apply(s, { type: 'deal' }).state;
  assert.deepEqual(s.hands.map((h) => h.length), [25, 25, 25, 25]);
  assert.equal(s.kitty.length, KITTY);
  assert.equal(s.hands[2][0], s.deck[0]); // the first card to `first`
  const r = apply(s, { type: 'close' });
  assert.ok(r.state.redeal && r.state.over);
  // A later hand: the kitty is turned up
  let t = create({}, seededRng(5), { first: 1, level: 0, starter: 1 });
  for (let k = 0; k < 100; k++) t = apply(t, { type: 'deal' }).state;
  const r2 = apply(t, { type: 'close' });
  const flip = r2.events.find((e) => e.type === 'flip');
  assert.ok(flip);
  assert.ok(r2.state.trump >= 0 && r2.state.trump <= 3);
  assert.equal(r2.state.starter, 1);
  assert.equal(r2.state.hands[1].length, 33);
  assert.equal(r2.state.phase, 'bury');
});

test('the kitty: the starter buries 8; the kitty’s points count × 2 × cards led if the defenders win the last trick', () => {
  const used = new Set();
  const kitty = P('5c 10d Kc 3s 4d 6s 7c 8d', used);
  const s = setup({}, { hands: [P('RJ RJ', used), P('Ks 4s', used), P('6d 7d', used), P('8c 9c', used)], kitty, level: 0, trump: H, starter: 1, leader: 0, points: 50 });
  let r = apply(s, { type: 'play', seat: 0, cards: s.hands[0] });
  for (const seat of [1, 2, 3]) r = apply(r.state, { type: 'play', seat, cards: r.state.hands[seat] });
  const over = r.events.find((e) => e.type === 'over');
  assert.equal(over.kittyPoints, 25);
  assert.equal(over.multiplier, 4);
  assert.equal(over.bonus, 100);
  assert.equal(r.state.points, 160);
  // The declarers taking the last trick: no bonus
  used.clear();
  const k2 = P('5c 10d Kc 3s 4d 6s 7c 8d', used);
  const s2 = setup({}, { hands: [P('3d', used), P('As', used), P('4d', used), P('5d', used)], kitty: k2, level: 0, trump: S, starter: 1, leader: 0 });
  let q = apply(s2, { type: 'play', seat: 0, cards: s2.hands[0] });
  for (const seat of [1, 2, 3]) q = apply(q.state, { type: 'play', seat, cards: q.state.hands[seat] });
  assert.equal(q.state.kittyBonus, 0);
  // Burying: 8 cards from the hand
  const b = setup({}, { phase: 'bury', hands: [P('As Ks Qs Js 10s 9s 8s 7s 6s 5s', new Set()), [], [], []], kitty: P('2h 3h 4h 5h 6h 7h 8h 9h', new Set()), level: 0, trump: S, starter: 0 });
  assert.equal(b.hands[0].length, 18);
  assert.ok(check(b, { type: 'bury', seat: 0, cards: b.hands[0].slice(0, 7) }));
  const br = apply(b, { type: 'bury', seat: 0, cards: b.hands[0].slice(0, 8) });
  assert.equal(br.state.hands[0].length, 10);
  assert.equal(br.state.phase, 'play');
});

test('the level table and the next starter', () => {
  assert.deepEqual([0, 5, 35, 40, 75].map((p) => band(p).rise), [3, 2, 2, 1, 1]);
  assert.ok([0, 75].every((p) => !band(p).defendersWin));
  assert.deepEqual([80, 115, 120, 160, 200, 240].map((p) => band(p).rise), [0, 0, 1, 2, 3, 4]);
  assert.ok(band(80).defendersWin);
  assert.equal(band(-20).rise, 3);
  const m = newMatch();
  let row = settle(m, { starter: 1, level: 0, points: 30 });
  assert.equal(row.team, 1);
  assert.deepEqual(m.levels, [0, 2]);
  assert.equal(m.starter, 3);
  assert.equal(levelFor(m), 2);
  row = settle(m, { starter: 3, level: 2, points: 130 });
  assert.equal(row.team, 0);
  assert.deepEqual(m.levels, [1, 2]);
  assert.equal(m.starter, 0);
  assert.match(bandText(85), /become the declarers/);
  assert.equal(newMatch({ short: true }).levels[0], 8);
});

test('house rules: A must be won as declarers unless Simple A; must-play levels; skip no levels', () => {
  // At K, up 3: stops at A (must be played)
  assert.deepEqual(rise(11, 3, {}), { level: 12, won: false, stopped: true });
  assert.equal(rise(11, 3, { options: { simpleA: true } }).won, true);
  // Winning at A as declarers wins the match
  assert.equal(rise(12, 1, { declaredAt: 12 }).won, true);
  assert.equal(rise(12, 2, { declaredAt: -1 }).won, false);
  // Must play 5, 10, K: a rise of 3 from 3 stops at 5
  assert.equal(rise(1, 3, { options: { levels: 'must' } }).level, 3);
  assert.equal(rise(1, 3, { options: { levels: 'free' } }).level, 4);
  assert.ok(compulsory(8, { levels: 'must' }) && !compulsory(7, { levels: 'must' }));
  // Skip no levels: every level must be won as declarers, so at most one a hand (and none for defenders taking over)
  assert.equal(rise(0, 3, { declaredAt: 0, options: { levels: 'every' } }).level, 1);
  assert.equal(rise(0, 3, { declaredAt: -1, options: { levels: 'every' } }).level, 0);
  const m = newMatch();
  m.levels = [12, 5];
  const row = settle(m, { starter: 0, level: 12, points: 20 });
  assert.ok(row.won && m.over && m.winner === 0);
});

test('what a seat sees: its own hand, never the others’ (the starter sees the kitty it buried)', () => {
  let s = create({}, seededRng(9), { first: 0, level: 0, starter: 2 });
  for (let k = 0; k < 100; k++) s = apply(s, { type: 'deal' }).state;
  s = apply(s, { type: 'close' }).state;
  s = apply(s, { type: 'bury', seat: 2, cards: s.hands[2].slice(0, 8) }).state;
  const v = view(s, 0);
  assert.deepEqual(v.hand, s.hands[0]);
  assert.equal(v.kitty, null);
  assert.equal(v.buried, null);
  assert.ok(!('hands' in v));
  assert.deepEqual(view(s, 2).buried, s.buried);
});

test('robots of every difficulty, the coach and the play strategies never make an illegal move, over many random hands', () => {
  const seats = [DIFFICULTIES.easy, DIFFICULTIES.normal, DIFFICULTIES.hard, { mistakes: 0, memory: 1, search: 0 }];
  for (let k = 0; k < 6; k++) {
    let calls = 0;
    const chooser = (seat, v) => decide(v, { level: seats[(seat + k) % 4], persona: ROBOTS[(seat + k) % 6], seed: `t-${k}-${calls++}` });
    const s0 = create({}, seededRng(`inv-${k}`), { first: k % 4, level: k % 13, starter: k % 2 ? -1 : k % 4 });
    const r = playHand(s0, chooser);
    assert.equal(r.illegal, 0);
    assert.ok(r.state.over);
  }
  for (const [name, policy] of Object.entries(POLICIES)) {
    for (let k = 0; k < 3; k++) {
      let illegal = 0;
      const chooser = (seat, v, s) => {
        if (seat !== 0) return decide(v, { level: DIFFICULTIES.normal, persona: ROBOTS[seat], seed: `p-${name}-${k}-${s.dealt}-${s.tricks.length}-${s.trick.length}` });
        const m = policy(v);
        if (m && check(s, m)) illegal++;
        return m;
      };
      const r = playHand(create({}, seededRng(`pol-${name}-${k}`), { first: k, level: 3, starter: k }), chooser);
      assert.equal(illegal, 0, `${name} made an illegal move`);
      assert.ok(r.state.over);
    }
  }
});

test('the reducer’s invariants over random hands: every card once, points add up, the hand ends', () => {
  for (let k = 0; k < 12; k++) {
    let calls = 0;
    const chooser = (seat, v) => decide(v, { level: DIFFICULTIES.normal, persona: ROBOTS[seat], seed: `i-${k}-${calls++}` });
    let s = create({ levels: 'must' }, seededRng(`r-${k}`), { first: k % 4, level: (k * 5) % 13, starter: k % 4 });
    const { state } = playHand(s, chooser);
    s = state;
    const seen = [...s.tricks.flatMap((t) => t.plays.flatMap((p) => p.cards)), ...s.buried];
    assert.equal(seen.length, 108);
    assert.equal(new Set(seen).size, 108);
    assert.equal(s.tricks.length >= 1, true);
    const trickPts = s.tricks.filter((t) => t.defenders).reduce((a, t) => a + t.points, 0);
    const pen = s.penalties.reduce((a, p) => a + (p.defender ? -p.penalty : p.penalty), 0);
    assert.equal(s.points, trickPts + pen + s.kittyBonus);
    assert.equal(s.tricks.reduce((a, t) => a + t.points, 0) + pointsIn(s.buried), 200);
    for (const t of s.tricks) assert.equal(new Set(t.plays.map((p) => p.cards.length)).size, 1);
    assert.ok(s.hands.every((h) => !h.length));
  }
});

test('a few whole matches headless: no stuck hands, the match ends with a winner', () => {
  for (let k = 0; k < 2; k++) {
    let calls = 0;
    const r = playMatch(`m-${k}`, (seat, v) => decide(v, { level: DIFFICULTIES.normal, persona: ROBOTS[seat], seed: `m-${k}-${calls++}` }), { options: { short: true } });
    assert.equal(r.stuck, 0);
    assert.equal(r.illegal, 0);
    assert.ok(r.match.over);
    assert.ok(r.match.winner === 0 || r.match.winner === 1);
  }
});

test('legal lists: leads cover singles, pairs and tractors; follows are all legal; burials are 8 cards', () => {
  const c = ctx('2', H);
  const hand = P('7s 7s 8s 8s 9s Ac Ac 3h');
  const leads = simpleLeads(hand, c);
  assert.ok(leads.some((l) => l.length === 4 && classify(l, c).kind === 'tractor'));
  assert.ok(leads.some((l) => l.length === 2 && classify(l, c).kind === 'pair'));
  assert.equal(tractorsIn(P('7s 7s 8s 8s 9s 9s'), c).length, 3);
  const lead = C('Js Js', c);
  for (const f of followChoices(hand, lead, c)) assert.equal(followError(hand, lead, f, c), null);
  const s = setup({}, { phase: 'bury', hands: [hand, [], [], []], kitty: P('2d 3d 4d 5d 6d 7d 8d 9d', new Set(hand.map((x) => x))), level: 0, trump: H, starter: 0 });
  for (const m of legal(s, 0)) assert.equal(m.cards.length, 8);
  assert.equal(chooseBury(view(s, 0), COACH).cards.length, 8);
  assert.equal(pairsOf(P('Ks Ks Kh')).length, 1);
});

test('robots declare a long suit and keep quiet with a short one', () => {
  const long = P('2s As Ks Qs Js 9s 8s 3h 4d 5c');
  const v = { seat: 1, level: 0, hand: long, declarations: [], firstHand: true };
  const m = chooseDeclare(v, { bidder: 0.5 }, null);
  assert.equal(m?.type, 'declare');
  const short = P('2s 3h 4h 5h 6d 7d 8c 9c Jd Qc');
  assert.equal(chooseDeclare({ seat: 1, level: 0, hand: short, declarations: [], firstHand: false }, { bidder: 0.2 }, null), null);
});

test('explanations: Why? names the declaration, the points, the kitty and the levels; a trick in words', () => {
  let calls = 0;
  const chooser = (seat, v) => decide(v, { level: DIFFICULTIES.normal, persona: ROBOTS[seat], seed: `x-${calls++}` });
  let r = playHand(create({}, seededRng('explain'), { first: 0, level: 0, starter: -1 }), chooser);
  let tries = 0;
  while (r.state.redeal && tries++ < 5) r = playHand(create({}, seededRng(`explain-${tries}`), { first: 0, level: 0, starter: -1 }), chooser);
  const s = r.state;
  const m = newMatch();
  const row = settle(m, { starter: s.starter, level: s.level, points: s.points, trump: s.trump });
  const names = ['You', 'East', 'North', 'West'];
  const lines = explainHand(s, row, names);
  assert.ok(lines.length >= 4);
  assert.ok(lines.some((l) => /Trumps|turned up/.test(l)));
  assert.ok(lines.some((l) => /buried/.test(l)));
  assert.ok(lines.some((l) => /for the defenders/.test(l)));
  const t = s.tricks[0];
  assert.match(trickWords(t.plays, { level: s.level, trump: s.trump }, names), /led/);
  assert.match(cardsText(P('7s 7s 8s 8s'), ctx('2', H)), /♠/);
  assert.equal(teamOf(2), 0);
  assert.equal(TRUMP, 4);
  assert.ok(playChoices(setup({}, { hands: [P('3s'), P('4s'), P('5s'), P('6s')], level: 0, trump: H, starter: 0 }), 0).length === 1);
});
