// The hand's layout, in CSS pixels. Pure: runs in Node, so the tests can check every hand size on every screen.
//
// Three layouts; Auto takes the first that fits, preferring bigger cards:
//   arc      one row in a gentle arc
//   rows     two or three rows; each row back sits higher by 45% of a card, so its indices show above the row in front
//   columns  one column per rank, that rank's cards stacked downwards (the climbing games only)
// A selected card rises by LIFT. In columns, the cards above it in its column rise with it, so the column opens at the selected card
// and the cards above keep their corners in view (liftsFor).
// "Fits" means every card shows a strip at least `minStrip` wide (28 CSS px on touch screens, 18 with a mouse) and a corner index at
// least 12 px tall. The index is INDEX_SHARE of the card's height, so the card is at least 12 / INDEX_SHARE tall.
//
// Cards hang off the bottom of the screen by a fifth of their height, as a real fan held low does: their indices are at the top.

export const INDEX_SHARE = 0.21;
export const MIN_INDEX_PX = 12;
export const MIN_CARD_H = Math.ceil(MIN_INDEX_PX / INDEX_SHARE);
export const ROW_STEP = 0.45; // how far up each row behind sits, in card heights
export const COLUMN_STEP = 0.3; // how far down each card in a column sits, in card heights
export const SINK = 0.2; // how much of a card hangs below the screen's bottom edge
export const LIFT = 0.22; // how far a selected card rises, in card heights

/**
 * opts: { count, width, height, aspect (card w/h), touch, mode ('auto'|'arc'|'rows'|'columns'), columns (allowed), keys (per card, for
 * columns: the rank key of each card in display order), groups (per card: group index, for Group's gaps), safe: { l, r, b },
 * maxShare (largest card height as a share of the screen's), reserve (cards to size for: the most the hand will hold this hand) }
 * Returns { mode, cardH, cardW, strip, rows, cards: [{ x, y, rot, depth, col?, row? }], top } where x, y is each card's centre
 * (unlifted), rot radians (clockwise), depth the draw order (higher on top), col and row a card's place in Columns (row 0 at the top),
 * and top the highest y any card reaches when lifted (for the band above).
 */
export function layoutHand(opts) {
  const {
    count, width, height, aspect = 0.641, touch = false, mode = 'auto', columns = false, keys = null, groups = null,
    safe = { l: 0, r: 0, b: 0 }, reserve = count
  } = opts;
  const portrait = height > width;
  const minStrip = touch ? 28 : 18;
  const margin = 10;
  const avail = Math.max(120, width - safe.l - safe.r - 2 * margin);
  const maxShare = opts.maxShare ?? (portrait ? 0.2 : 0.27);
  const hMax = Math.max(MIN_CARD_H, Math.min(portrait ? 150 : 180, height * maxShare));
  const n = Math.max(count, 1);
  const sizeFor = Math.max(n, reserve);
  const gapsOf = (list) => (groups ? countGaps(groups, list) : 0);

  const tries = mode === 'auto' ? ['arc', 'rows2', 'rows3', ...(columns ? ['columns'] : [])]
    : mode === 'rows' ? ['rows2', 'rows3'] : mode === 'columns' && columns ? ['columns', 'rows2', 'rows3'] : mode === 'columns' ? ['rows2', 'rows3'] : [mode];
  let chosen = null;
  for (const kind of tries) {
    for (let h = Math.floor(hMax); h >= MIN_CARD_H; h -= 2) {
      const fit = measure(kind, h, sizeFor);
      if (fit && fit.strip >= minStrip) { chosen = { kind, h }; break; }
    }
    if (chosen) break;
  }
  // Nothing fits: the last layout tried at the smallest readable size, with whatever strip that leaves (Columns that don't fit try the
  // rows first, as a choice of Columns is a wish rather than a must)
  if (!chosen) chosen = { kind: tries[tries.length - 1], h: MIN_CARD_H };
  return place(chosen.kind, chosen.h);

  function rowsOf(kind, total) {
    const r = kind === 'rows3' ? 3 : kind === 'rows2' ? 2 : 1;
    return Math.min(r, Math.max(1, total));
  }

  /** The strip each card shows at card height h, sized for `total` cards */
  function measure(kind, h, total) {
    const w = h * aspect;
    if (kind === 'columns') {
      const cols = keys ? new Set(keys).size : total;
      const tallest = keys ? Math.max(...[...countKeys(keys).values()]) : 1;
      if (h * (1 + COLUMN_STEP * (tallest - 1)) > height * (portrait ? 0.42 : 0.5)) return null;
      return { strip: cols > 1 ? Math.min(w, (avail - w) / (cols - 1)) : w };
    }
    const rows = rowsOf(kind, total);
    const per = Math.ceil(total / rows);
    if (h * (1 + ROW_STEP * (rows - 1)) > height * (portrait ? 0.4 : 0.48)) return null;
    const gapW = gapsOf(null) * h * 0.18;
    return { strip: per > 1 ? Math.min(w * 0.72, (avail - w - gapW) / (per - 1)) : w };
  }

  function place(kind, h) {
    const w = h * aspect;
    const bottom = height - safe.b;
    const cards = [];
    let strip = 0, rows = 1;
    if (kind === 'columns') {
      const order = keys ? [...new Set(keys)] : [];
      const cols = order.length || 1;
      strip = cols > 1 ? Math.min(w, (avail - w) / (cols - 1)) : w;
      const counts = new Map(order.map((k) => [k, 0]));
      const tallest = keys ? Math.max(...[...countKeys(keys).values()]) : 1;
      const left = safe.l + margin + (avail - (w + strip * (cols - 1))) / 2 + w / 2;
      const base = bottom + h * SINK - h / 2 - COLUMN_STEP * h * (tallest - 1);
      for (let i = 0; i < count; i++) {
        const k = keys[i];
        const col = order.indexOf(k);
        const row = counts.get(k);
        counts.set(k, row + 1);
        cards.push({ x: left + col * strip, y: base + row * COLUMN_STEP * h, rot: 0, depth: col * 100 + row, col, row });
      }
      rows = tallest;
    } else {
      rows = rowsOf(kind, count);
      const per = Math.ceil(count / rows);
      const gapUnit = h * 0.18;
      strip = per > 1 ? Math.min(w * 0.72, (avail - w - gapsOf(null) * gapUnit) / (per - 1)) : w;
      // The sort order splits across the rows: the first cards in the back row
      for (let r = 0; r < rows; r++) {
        const from = r * per, to = Math.min(count, from + per);
        const m = to - from;
        if (m <= 0) continue;
        const list = Array.from({ length: m }, (_, k) => from + k);
        const gaps = groups ? list.map((i, k) => (k > 0 && groups[i] !== groups[i - 1] ? 1 : 0)) : list.map(() => 0);
        const totalGap = gaps.reduce((a, b) => a + b, 0) * gapUnit;
        const span = w + strip * (m - 1) + totalGap;
        let x = safe.l + margin + (avail - span) / 2 + w / 2;
        const back = rows - 1 - r; // 0 for the front row
        const y = bottom + h * SINK - h / 2 - back * ROW_STEP * h;
        const arc = kind === 'arc' && m > 1;
        list.forEach((i, k) => {
          x += gaps[k] * gapUnit;
          const u = m > 1 ? k / (m - 1) - 0.5 : 0; // -0.5 to 0.5 along the row
          const rot = arc ? u * Math.min(0.32, 0.012 * m) : 0;
          const dy = arc ? (u * u) * Math.min(h * 0.35, m * 1.6) : 0;
          cards.push({ x, y: y + dy, rot, depth: r * 1000 + k });
          x += strip;
        });
      }
    }
    const top = Math.min(...cards.map((c) => c.y), bottom) - h / 2 - h * LIFT;
    return { mode: kind === 'rows2' || kind === 'rows3' ? 'rows' : kind, rows, cardH: h, cardW: w, strip, cards, top, minStrip };
  }
}

function countKeys(keys) {
  const m = new Map();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

function countGaps(groups) {
  let g = 0;
  for (let i = 1; i < groups.length; i++) if (groups[i] !== groups[i - 1]) g++;
  return g;
}

/**
 * How far each card rises (CSS px), for the layout `r` and `selected[i]` (is card i selected). A selected card rises by LIFT. In Columns,
 * each selected card also raises every card above it in its column by its own lift, so the column opens below each selected card and
 * nothing above is covered. A column's top card still rises at most one LIFT (the band above allows one): with k cards of a column
 * selected, each opens it by LIFT / k.
 */
export function liftsFor(r, selected) {
  const full = LIFT * r.cardH;
  if (r.mode !== 'columns') return r.cards.map((_, i) => (selected[i] ? full : 0));
  const count = new Map();
  r.cards.forEach((c, i) => { if (selected[i]) count.set(c.col, (count.get(c.col) ?? 0) + 1); });
  return r.cards.map((c, i) => {
    const k = count.get(c.col);
    if (!k) return 0;
    let n = 0; // selected cards at or below this one in its column
    r.cards.forEach((o, j) => { if (selected[j] && o.col === c.col && o.row >= c.row) n++; });
    return (full / k) * n;
  });
}

/** Is (px, py) inside a card laid out at { x, y, rot } of size w × h (with `lift` px raised)? */
export function inCard(px, py, c, w, h, lift = 0) {
  const dx = px - c.x, dy = py - (c.y - lift);
  const cos = Math.cos(-c.rot), sin = Math.sin(-c.rot);
  const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}
