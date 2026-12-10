// The table's layout at every screen the viewports check uses: ten columns side by side, readable cards (a 12 px index, with the big
// index where the jumbo one would be smaller), columns that close up rather than run off the bottom, and the top row above them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_W, CARD_H } from '@card/shared/table/layout.js';
import { computeLayout, spacing } from '../src/layout.js';

const SCREENS = [[360, 640], [390, 844], [844, 390], [640, 360], [820, 1180], [1180, 820], [1280, 720], [1920, 1080], [2560, 1080]];

test('bridge-size cards', () => {
  assert.equal(CARD_W, 0.057);
});

test('every screen: ten columns side by side inside the framed region, the stock over the first, eight places over the last eight', () => {
  for (const [width, height] of SCREENS) {
    const L = computeLayout({ width, height });
    const label = `${width}×${height}`;
    assert.equal(L.cols.length, 10);
    for (let i = 1; i < 10; i++) assert.ok(L.cols[i].x - L.cols[i - 1].x >= CARD_W, `${label}: columns overlap`);
    assert.ok(L.cols[0].x - CARD_W / 2 >= L.region.x0 - 1e-9 && L.cols[9].x + CARD_W / 2 <= L.region.x1 + 1e-9, label);
    assert.ok(L.stock.z + CARD_H / 2 < L.colTop - CARD_H / 2, `${label}: the top row overlaps the columns`);
    assert.equal(L.found.length, 8);
    assert.ok(L.found[7].x === L.cols[9].x && L.found[0].x === L.cols[2].x && L.stock.x === L.cols[0].x);
    assert.ok(L.bottom - L.colTop >= 4 * CARD_H, `${label}: room for the columns`);
  }
});

test('cards are big enough to read: a 12 px index everywhere, the big index only where the jumbo one is smaller', () => {
  for (const [width, height] of SCREENS) {
    const L = computeLayout({ width, height });
    const index = L.cardPx * (L.bigIndex ? 0.3 : 0.21);
    assert.ok(index >= 12, `${width}×${height}: ${index.toFixed(1)} px`);
    assert.equal(L.bigIndex, L.cardPx * 0.21 < 12, `${width}×${height}`);
  }
  assert.ok(computeLayout({ width: 360, height: 640 }).bigIndex);
  assert.ok(!computeLayout({ width: 1920, height: 1080 }).bigIndex);
});

test('a 360 px phone: about 34 px a column', () => {
  const L = computeLayout({ width: 360, height: 640 });
  const colPx = L.scale * (L.cols[1].x - L.cols[0].x);
  assert.ok(colPx >= 32 && colPx <= 37, `${colPx.toFixed(1)} px`);
});

test('a long column closes up to stay on the table', () => {
  for (const [width, height] of SCREENS) {
    const L = computeLayout({ width, height });
    const g = spacing(5, 20, L.colTop, L.bottom);
    assert.ok(L.colTop + 5 * g.down + 19 * g.up + CARD_H / 2 <= L.bottom + 1e-9, `${width}×${height}`);
  }
});
