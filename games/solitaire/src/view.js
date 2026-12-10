// The Klondike table on the shared patience view (shared/src/patience/view.js): seven columns, the stock and the waste over the first
// two, the foundations over the last four, and their outlines (an A on each foundation; on the stock, a turn-over arrow when the waste
// can go back, a dot when there are no passes left). One per app.

import { pileY } from '@card/shared/table/layout.js';
import { PatienceView, SLOT, RAISE, v3, jitter } from '@card/shared/patience/view.js';
import { computeLayout } from './layout.js';

export { RAISE };

export function solitaireView(app) {
  if (!app.solitaireView) app.solitaireView = new KlondikeView(app);
  return app.solitaireView;
}

export class KlondikeView extends PatienceView {
  constructor(app) {
    super(app, { faceOf: (c) => c });
  }

  layout(dims) { return computeLayout(dims); }

  /** Where column i's cards go: [{ card, pos, up }] */
  columnPoses(state, i, L = this.L) {
    return this.column(state.tab[i], state.down[i], i, L);
  }

  poses(state, L = this.L) {
    const out = new Map();
    for (let i = 0; i < 7; i++) for (const p of this.columnPoses(state, i, L)) this.put(out, p.card, p.pos, p.up);
    state.stock.forEach((c, k) => this.put(out, c, v3(L.stock.x, pileY(k), L.stock.z), false, jitter(c) * 0.02));
    const w = state.waste;
    const fan = state.options.draw === 3 ? Math.min(3, w.length) : 1;
    w.forEach((c, k) => {
      const f = Math.max(0, k - (w.length - fan));
      this.put(out, c, v3(L.waste.x + f * L.waste.dx, pileY(k), L.waste.z), true);
    });
    state.found.forEach((f, s) => f.forEach((c, k) => this.put(out, c, v3(L.found[s].x, pileY(k), L.found[s].z), true, jitter(c) * 0.025)));
    return out;
  }

  /** Where a card would land on pile `dst` ('t3', 'f1') in this state: its centre */
  landing(state, dst, L = this.L) {
    const i = Number(dst.slice(1));
    if (dst[0] === 'f') return v3(L.found[i].x, pileY(state.found[i].length), L.found[i].z);
    return this.columnLanding(state.tab[i], state.down[i], i, L);
  }

  spot(L, name) {
    return name === 'stock' ? L.stock : name === 'waste' ? L.waste : name[0] === 'f' ? L.found[Number(name.slice(1))] : L.cols[Number(name.slice(1))];
  }

  places(L, state) {
    const stockMark = !state || state.stock.length ? SLOT.plain : state.waste.length && (state.options.passes === 0 || state.pass < state.options.passes) ? SLOT.turn : SLOT.done;
    return [
      ...L.cols.map((p, i) => [p, SLOT.plain, `t${i}`]),
      ...L.found.map((p, i) => [p, SLOT.ace, `f${i}`]),
      [L.stock, stockMark, 'stock']
    ];
  }
}
