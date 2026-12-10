// The Spider table on the shared patience view (shared/src/patience/view.js): ten columns, the stock over the first, the eight runs'
// places over the last eight (each run goes off as a squared pile with its king on top), and their outlines (a K on each run's place; on
// the stock, a dot once it's empty). The faces follow the suit mode (in one suit every card is a spade), and on a phone too narrow for
// the jumbo index they switch to the big index. One per app.

import { pileY } from '@card/shared/table/layout.js';
import { PatienceView, SLOT, RAISE, v3, jitter } from '@card/shared/patience/view.js';
import { computeLayout } from './layout.js';
import { faceFor, COLS } from './rules/spider.js';

export { RAISE };

export function spiderView(app) {
  if (!app.spiderView) app.spiderView = new SpiderView(app);
  return app.spiderView;
}

export class SpiderView extends PatienceView {
  constructor(app) {
    const mode = { suits: 1 };
    super(app, { faceOf: (c) => faceFor(c, mode.suits) });
    this.mode = mode;
  }

  /** The suit mode the faces show */
  setSuits(suits) { this.mode.suits = suits; }

  layout(dims) { return computeLayout(dims); }

  /** The faces' style for this screen: the big index where the jumbo one would read under 12 px (redrawn when that changes) */
  applyFaces(on = this.L.bigIndex) {
    const atlas = this.table.atlas;
    if (atlas.bigIndex !== on) atlas.setBigIndex(on, this.table.deck.facesShown?.());
  }

  /** Where column i's cards go: [{ card, pos, up }] */
  columnPoses(state, i, L = this.L) {
    return this.column(state.tab[i], state.down[i], i, L);
  }

  poses(state, L = this.L) {
    const out = new Map();
    for (let i = 0; i < COLS; i++) for (const p of this.columnPoses(state, i, L)) this.put(out, p.card, p.pos, p.up);
    state.stock.forEach((c, k) => this.put(out, c, v3(L.stock.x, pileY(k), L.stock.z), false, jitter(c) * 0.02));
    // A run goes off king first (the bottom of the column): squared, with its king on top
    state.found.forEach((run, r) => run.slice().reverse().forEach((c, k) => this.put(out, c, v3(L.found[r].x, pileY(k), L.found[r].z), true, jitter(c) * 0.025)));
    return out;
  }

  /** Where a card would land on column `dst` ('t3') in this state: its centre */
  landing(state, dst, L = this.L) {
    const i = Number(dst.slice(1));
    return this.columnLanding(state.tab[i], state.down[i], i, L);
  }

  spot(L, name) {
    return name === 'stock' ? L.stock : name[0] === 'f' ? L.found[Number(name.slice(1))] : L.cols[Number(name.slice(1))];
  }

  places(L, state) {
    return [
      ...L.cols.map((p, i) => [p, SLOT.plain, `t${i}`]),
      ...L.found.map((p, i) => [p, SLOT.king, `f${i}`]),
      [L.stock, !state || state.stock.length ? SLOT.plain : SLOT.done, 'stock']
    ];
  }
}
