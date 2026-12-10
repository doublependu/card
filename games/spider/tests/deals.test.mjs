// The baked lists of winnable deals: their size, how they're read, and how a deal is picked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bits, winnable, isWinnable, pickDeal, BAKED_COUNT } from '../src/bots/deals.js';
import { encode } from '../tools/bake-seeds.mjs';
import { seededRng } from '@card/shared/rules/deck.js';

test('thousands of winnable deals for one suit and two, in a few KB; none for four', () => {
  assert.ok(winnable(1).length >= 2500, `one suit: ${winnable(1).length}`);
  assert.ok(winnable(2).length >= 2000, `two suits: ${winnable(2).length}`);
  assert.equal(winnable(4).length, 0);
  assert.equal(bits(1).length, BAKED_COUNT);
  const bytes = readFileSync(new URL('../src/bots/seeds.js', import.meta.url)).length;
  assert.ok(bytes < 3000, `${bytes} bytes`);
});

test('the encoding round-trips: one bit a deal, six a character', () => {
  const sample = [1, 0, 1, 1, 0, 0, 1, 1, 1];
  const text = encode(sample);
  assert.equal(text.length, 2);
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const back = [];
  for (const ch of text) { const v = ALPHABET.indexOf(ch); for (let k = 0; k < 6; k++) back.push((v >> k) & 1); }
  assert.deepEqual(back.slice(0, sample.length), sample);
});

test('picking: a winnable deal, not one played lately; a random deal is past the checked range; four suits always random', () => {
  const rng = seededRng('pick');
  for (const suits of [1, 2]) {
    const d = pickDeal({ suits, rng });
    assert.ok(d.winnable && isWinnable(d.seed, suits));
  }
  const list = winnable(2);
  const recent = list.slice(0, list.length - 1);
  assert.equal(pickDeal({ suits: 2, recent, rng }).seed, list[list.length - 1]);
  const r = pickDeal({ suits: 1, random: true, rng });
  assert.ok(!r.winnable && r.seed > BAKED_COUNT);
  const four = pickDeal({ suits: 4, rng });
  assert.ok(!four.winnable && four.seed > BAKED_COUNT);
});
