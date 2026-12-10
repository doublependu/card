// The race (shared/src/net/race.js) with Spider's rules: the moves' text round-trips, a win replays, an undo costs a point on the board,
// and a result its moves don't reach comes off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RACE, encode, decode } from '../src/room.js';
import { checkResult } from '@card/shared/net/race.js';
import { UNDO } from '@card/shared/patience/history.js';
import { solve } from '../src/bots/solver.js';
import { seededRng } from '@card/shared/rules/deck.js';

test('the modes are the suit modes; each picks a deal (winnable for one suit and two)', () => {
  assert.deepEqual(RACE.modes.map((m) => m.id), ['1', '2', '4']);
  const rng = seededRng('race');
  for (const mode of ['1', '2']) {
    const seed = RACE.pickSeed(mode, rng, []);
    assert.ok(RACE.winnable(mode, seed));
    assert.ok(RACE.seedOk(mode, seed));
  }
  assert.ok(!RACE.winnable('4', RACE.pickSeed('4', rng, [])));
  assert.equal(RACE.start('2', 5).options.suits, 2);
});

test('moves as text: about four characters a move, round-tripping', () => {
  const trail = [{ type: 'deal' }, { type: 'move', src: 't3', at: 12, dst: 't7' }, UNDO, { type: 'move', src: 't0', at: 0, dst: 't9' }];
  const text = encode(trail);
  assert.equal(text, 'd,3127,u,009');
  assert.deepEqual(decode(text), trail);
  assert.throws(() => decode('t3t4'));
});

test('a solved race replays to a win; undos cost a point each; a false claim comes off', () => {
  const seed = RACE.pickSeed('1', seededRng('solve'), []);
  const s = RACE.start('1', seed);
  const sol = solve(s, { budget: 100000 });
  assert.ok(sol.won);
  const trail = sol.moves.map(({ type, src, at, dst }) => (type === 'deal' ? { type } : { type, src, at, dst }));
  const race = { mode: '1', seed };
  const good = checkResult(RACE, race, { won: true, score: 0, moves: encode(trail) }, 200);
  assert.equal(good.why, null);
  assert.ok(good.won);
  assert.equal(good.score, 500 + 800 - trail.length);
  // The same win with a move and its undo first: two points less
  const withUndo = [trail[0], UNDO, ...trail];
  const r2 = checkResult(RACE, race, { won: true, score: 0, moves: encode(withUndo) }, 200);
  assert.equal(r2.why, null);
  assert.equal(r2.score, good.score - 2);
  // Claiming a win with half the moves
  const half = checkResult(RACE, race, { won: true, score: 1000, moves: encode(trail.slice(0, 20)) }, 200);
  assert.ok(half.why);
});
