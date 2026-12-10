// Where everything lies, from the screen's size: ten columns with a row above them, the stock over the first column and the eight runs'
// places over the last eight. The shared patience layout (shared/src/patience/layout.js) does the work; this names Spider's top row and
// sets the columns closer together than Klondike's (ten of them on a 360 px phone) and the table deeper (Spider's columns grow long).

import { tableau, INDEX_SHARE } from '@card/shared/patience/layout.js';

export { GAP, ROW_GAP, DOWN_GAP, UP_GAP, MIN_DOWN, MIN_UP, reserves, spacing, framePoints, ringFor } from '@card/shared/patience/layout.js';

/** Between columns, as a share of a card's width */
export const SPIDER_GAP = 0.06;
/** The least depth the table shows, in card heights */
export const SPIDER_DEPTH = 7;

/** The shared layout for ten columns, with stock and found[8] named, and whether the faces must use the big index to read */
export function computeLayout(dims) {
  const L = tableau({ ...dims, columns: 10, minDepth: SPIDER_DEPTH, gap: SPIDER_GAP });
  return { ...L, stock: L.top[0], found: L.top.slice(2), bigIndex: L.cardPx * INDEX_SHARE < 12 };
}
