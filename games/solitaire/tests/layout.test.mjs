// The table's layout at every screen the viewports check uses: seven columns side by side on screen, readable cards (a 12 px index at
// least), columns that close up rather than run off the bottom, and the pillows outside the cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setCardSize, CARD_W, CARD_H } from '@card/shared/table/layout.js';

setCardSize('poker');
const { computeLayout, spacing, ringFor, framePoints, reserves, MIN_UP, MIN_DOWN } = await import('../src/layout.js');

const SCREENS = [[360, 640], [390, 844], [844, 390], [640, 360], [820, 1180], [1180, 820], [1280, 720], [1920, 1080], [2560, 1080]];

test('poker-size cards', () => {
  assert.equal(CARD_W, 0.0635);
});

test('every screen: seven columns side by side inside the framed region, the top row above them', () => {
  for (const [width, height] of SCREENS) {
    const L = computeLayout({ width, height });
    const label = `${width}×${height}`;
    assert.equal(L.cols.length, 7);
    for (let i = 1; i < 7; i++) assert.ok(L.cols[i].x - L.cols[i - 1].x >= CARD_W, `${label}: columns overlap`);
    assert.ok(L.cols[0].x - CARD_W / 2 >= L.region.x0 - 1e-9 && L.cols[6].x + CARD_W / 2 <= L.region.x1 + 1e-9, label);
    assert.ok(L.stock.z + CARD_H / 2 < L.colTop - CARD_H / 2, `${label}: the top row overlaps the columns`);
    assert.ok(L.stock.z - CARD_H / 2 >= L.region.z0 - 1e-9, label);
    assert.ok(L.found[3].x === L.cols[6].x && L.stock.x === L.cols[0].x);
    assert.ok(L.bottom - L.colTop >= 3 * CARD_H, `${label}: room for the columns`);
  }
});

test('cards are big enough to read: the corner index (21% of the card) is at least 12 px', () => {
  for (const [width, height] of SCREENS) {
    const L = computeLayout({ width, height });
    assert.ok(L.cardPx * 0.21 >= 12, `${width}×${height}: ${(L.cardPx * 0.21).toFixed(1)} px`);
  }
});

test('a 390 px phone: about 50 px a column', () => {
  const L = computeLayout({ width: 390, height: 844 });
  const colPx = L.scale * (L.cols[1].x - L.cols[0].x);
  assert.ok(colPx >= 48 && colPx <= 56, `${colPx.toFixed(1)} px`);
  assert.ok(L.portrait && L.reserves.upright);
});

test('the bands: buttons across the top and bottom of an upright phone, down the sides otherwise', () => {
  assert.ok(reserves({ width: 390, height: 844 }).top > 40);
  assert.ok(reserves({ width: 390, height: 844 }).bottom > 60);
  assert.ok(reserves({ width: 844, height: 390 }).side > 80);
  assert.ok(reserves({ width: 820, height: 1180 }).side > 80, 'a tablet held upright has the buttons at the sides');
  assert.equal(reserves({ width: 390, height: 844, safe: { t: 40 } }).top, reserves({ width: 390, height: 844 }).top + 40);
});

test('spacing: full gaps for a short column, closing up so even the longest column ends above the bottom', () => {
  const top = 0, bottom = 6 * CARD_H;
  const short = spacing(2, 3, top, bottom);
  assert.ok(short.up > short.down);
  for (const [down, up] of [[6, 13], [6, 1], [0, 13], [3, 10]]) {
    const g = spacing(down, up, top, bottom);
    const last = top + down * g.down + Math.max(0, up - 1) * g.up;
    assert.ok(last + CARD_H / 2 <= bottom + 1e-9, `${down}+${up} runs off`);
  }
  // A screen short enough to squeeze: the face-down cards close up first, the face-up keep their rank and suit showing
  const g = spacing(6, 8, 0, 2.6 * CARD_H);
  assert.ok(g.down <= MIN_DOWN * CARD_H + 1e-9);
  assert.ok(g.up >= MIN_UP * CARD_H - 1e-9);
});

test('the frame and the ring: the camera frames the region, the pillows sit outside it', () => {
  const L = computeLayout({ width: 1280, height: 720 });
  const pts = framePoints(L);
  assert.equal(pts.length, 4);
  const ring = ringFor(L);
  assert.ok(ring.a > L.region.x1 && ring.b > L.region.z1);
});
