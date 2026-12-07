// The hand's layouts on every screen the viewport check uses, for every hand size the games deal: the corner index at least 12 CSS px,
// each card's strip at least 28 px on touch screens (18 with a mouse), and the hand inside the screen. Part 2's "done when" for the 27-
// and 33-card hands, checked here without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutHand, MIN_INDEX_PX, INDEX_SHARE } from '../src/hand/layout.js';

const SCREENS = [
  ['small-phone', 360, 640, true], ['small-landscape', 640, 360, true], ['phone', 390, 844, true], ['phone-landscape', 844, 390, true],
  ['tablet', 820, 1180, true], ['tablet-landscape', 1180, 820, true], ['laptop', 1280, 720, false], ['desktop', 1920, 1080, false], ['ultrawide', 2560, 1080, false]
];
const SIZES = [5, 7, 8, 13, 17, 20, 25, 27, 33];

for (const [name, width, height, touch] of SCREENS) {
  test(`hand layout on ${name}`, () => {
    for (const count of SIZES) {
      for (const aspect of [57 / 88.9, 63.5 / 88.9]) {
        const r = layoutHand({ count, width, height, aspect, touch });
        assert.ok(r.cardH * INDEX_SHARE >= MIN_INDEX_PX - 1e-9, `${count} cards: index ${r.cardH * INDEX_SHARE}`);
        if (count > 1) assert.ok(r.strip >= r.minStrip - 1e-9, `${count} cards: strip ${r.strip.toFixed(1)} < ${r.minStrip} (${r.mode})`);
        for (const c of r.cards) {
          assert.ok(c.x - r.cardW / 2 >= -1 && c.x + r.cardW / 2 <= width + 1, `${count} cards: off the side (${r.mode})`);
          assert.ok(c.y - r.cardH / 2 >= 0, `${count} cards: off the top`);
        }
        assert.ok(r.top > height * 0.35, `${count} cards: the hand takes too much of the screen (${r.mode}, top ${r.top})`);
      }
    }
  });
}

test('columns: one column per rank key', () => {
  const keys = [1, 1, 2, 3, 3, 3, 7];
  const r = layoutHand({ count: keys.length, width: 1280, height: 720, mode: 'columns', columns: true, keys });
  assert.equal(r.mode, 'columns');
  assert.equal(new Set(r.cards.map((c) => c.x)).size, 4);
});
