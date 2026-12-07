// The baked list of winnable deals: its size, how it's read, and how a deal is picked to suit the settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { codes, winnable, isWinnable, needFor, pickDeal, BAKED_COUNT } from '../src/bots/deals.js';
import { BAKED } from '../src/bots/seeds.js';
import { encode } from '../tools/bake-seeds.mjs';
import { seededRng } from '@card/shared/rules/deck.js';

test('about 2,000 winnable deals per draw mode, in a few KB', () => {
  assert.ok(winnable(1, 0).length >= 2000, `draw 1: ${winnable(1, 0).length}`);
  assert.ok(winnable(3, 0).length >= 2000, `draw 3: ${winnable(3, 0).length}`);
  assert.ok(winnable(1, 3).length > 1000 && winnable(3, 3).length > 1000);
  assert.ok(winnable(1, 1).length > 100 && winnable(3, 1).length > 20);
  const bytes = readFileSync(new URL('../src/bots/seeds.js', import.meta.url)).length;
  assert.ok(bytes < 9000, `${bytes} bytes`);
});

test('codes: fewer passes is a stricter class, so the lists nest', () => {
  for (const draw of [1, 3]) {
    const c = codes(draw);
    assert.equal(c.length, draw === 3 ? BAKED.count3 : BAKED.count1);
    const one = new Set(winnable(draw, 1)), three = new Set(winnable(draw, 3)), all = new Set(winnable(draw, 0));
    for (const s of one) assert.ok(three.has(s));
    for (const s of three) assert.ok(all.has(s));
  }
  assert.equal(needFor(0), 1);
  assert.equal(needFor(3), 2);
  assert.equal(needFor(1), 3);
});

test('the encoding round-trips: two bits a deal, three a character', () => {
  const sample = [0, 1, 2, 3, 3, 2, 1, 0, 1, 1];
  const text = encode(sample);
  assert.equal(text.length, 4);
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const back = [];
  for (const ch of text) { const v = ALPHABET.indexOf(ch); back.push(v & 3, (v >> 2) & 3, (v >> 4) & 3); }
  assert.deepEqual(back.slice(0, sample.length), sample);
});

test('picking: a winnable deal for the settings, not one played lately; a random deal is past the checked range', () => {
  const rng = seededRng('pick');
  for (const [draw, passes] of [[1, 0], [3, 3], [1, 1], [3, 1]]) {
    const d = pickDeal({ draw, passes, rng });
    assert.ok(d.winnable);
    assert.ok(isWinnable(d.seed, draw, passes));
  }
  const list = winnable(3, 1);
  const recent = list.slice(0, list.length - 1);
  assert.equal(pickDeal({ draw: 3, passes: 1, recent, rng }).seed, list[list.length - 1]);
  // Every one played lately: any of them again
  assert.ok(isWinnable(pickDeal({ draw: 3, passes: 1, recent: list, rng }).seed, 3, 1));
  const r = pickDeal({ draw: 1, random: true, rng });
  assert.ok(!r.winnable && r.seed > BAKED_COUNT);
  assert.ok(!isWinnable(r.seed, 1, 0));
});
