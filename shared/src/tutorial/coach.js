// Pip the coach: a speech bubble for the lessons, and the ? hint in play. Pip never covers a card if he can help it: the bubble takes the
// spot that covers the fewest (your hand, the cards on the table, glowing cards, the game's own areas), the way poker's Pip scores it.
// Plates count a little against a spot; the action bar is never covered. When every spot covers a card the bubble goes compact (two
// lines, More in its header, its buttons), and when even that covers one it folds to a Pip tab until a spot comes clear. It's placed
// again when the screen or the camera changes, when the table shows something new (Table.cardsChanged), and every 700 ms.
//
// ‹ and › page back through the last 200 things Pip said in this lesson: a picture comes back with its words, a quiz with its right
// answer and yours; the table isn't rewound. ← → do the same while the lesson waits on his Next (otherwise they move your hand's cursor).
// His buttons go once pressed: his words stay while the lesson moves on.

import { h } from '../ui/dom.js';
import { loadSettings } from '../save.js';

// How much a covered thing counts against a spot, per share of it covered: cards most (`CARD` and above count as cards), cards lying
// face down less, plates and corner buttons a little. The action bar is never covered.
const WEIGHT = { mine: 1, shown: 1, lit: 1, area: 1, back: 0.35, corner: 0.3, plate: 0.12 };
const CARD = 1;
const NEVER = 1e6;
/** A compact bubble may cover this share of a card (a corner's edge) before it folds to the tab */
const COMPACT_OK = 0.1;
const HISTORY = 200;

/** The share of `b` that `a` covers ({ x, y, w, h } both) */
function covered(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const hh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && hh > 0 ? (w * hh) / Math.max(1, b.w * b.h) : 0;
}

/**
 * How a box at `r` scores against `things` ([{ kind, rect, weight? }]): `cards`, the most of any one card it covers (0-1); `total`, the
 * weighted sum of everything it covers; NEVER for both when it covers the action bar. The lessons check scores Pip the same way.
 */
export function coverage(r, things) {
  let cards = 0, total = 0;
  for (const t of things) {
    const share = covered(r, t.rect);
    if (!share) continue;
    if (t.kind === 'bar') return { cards: NEVER, total: NEVER };
    const weight = t.weight ?? WEIGHT[t.kind] ?? 0.2;
    total += share * weight;
    if (weight >= CARD) cards = Math.max(cards, share);
  }
  return { cards, total };
}

const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height });

export class Coach {
  constructor(app) {
    this.app = app;
    this.el = h('aside', { class: 'coach', hidden: true, 'aria-live': 'polite', 'data-coach': '' });
    this.tab = h('button', { class: 'coach-tab', hidden: true, 'aria-label': 'Open Pip’s note', 'data-coach-tab': '', onclick: () => this.restore() }, h('i'), 'Pip');
    this.hintBtn = h('button', { class: 'corner-btn hint-btn', hidden: true, 'aria-label': 'Hint', 'data-hint': '', onclick: () => this.hint() }, '?');
    app.ui.append(this.el, this.tab, this.hintBtn);
    this.pending = null;
    this.always = false; // lessons: the hint button stays whatever the setting
    this.override = null; // a lesson's own hint
    // What Pip has said in this lesson, oldest first; `index` is the entry on show (the newest unless paging back)
    this.history = [];
    this.index = -1;
    // minimised: by the – (stays until the tab is pressed); folded: by Pip himself, when even compact would cover a card
    this.minimised = false;
    this.folded = false;
    this.expanded = false;
    this.spot = null;
    let soon = 0;
    const again = (ms) => { clearTimeout(soon); soon = setTimeout(() => this.place(), ms); };
    app.stage.onResize.add(() => again(120));
    app.stage.onCamera?.add(() => again(120));
    app.table?.cardsChanged?.add(() => again(30));
    setInterval(() => { if (this.showing()) this.place(); }, 700);
    // Before the hand's own keys (capture), so ← → page Pip only while the lesson waits on his Next
    window.addEventListener('keydown', (e) => this.key(e), { capture: true });
  }

  /** Pip's bubble is up, or folded only by him (so it's still his to place) */
  showing() {
    return this.history.length > 0 && !this.minimised && (!this.el.hidden || this.folded);
  }

  /** A new lesson: its history starts empty */
  startLesson() {
    this.history = [];
    this.index = -1;
    this.minimised = false;
  }

  /** Pip says something. buttons: [[label, primary]]; resolves with the index pressed (-1 if replaced). extra: a picture under his words */
  say(text, { buttons = [['Next', true]], extra = null } = {}) {
    this.pending?.(-1);
    const paras = Array.isArray(text) ? text : [text];
    return new Promise((resolve) => {
      this.pending = resolve;
      const entry = { kind: 'say', paras, extra, buttons, answered: false };
      // Once pressed, the buttons go: his words stay while the lesson moves on, with nothing to press that does nothing
      entry.done = (i) => {
        if (this.pending === resolve) this.pending = null;
        if (entry.answered) return;
        entry.answered = true;
        resolve(i);
        if (this.history[this.history.length - 1] === entry && this.index === this.history.length - 1 && !this.el.hidden) this.show(this.index, { keep: true });
      };
      this.push(entry);
      if (!buttons.length) entry.done(0);
    });
  }

  /** A question with several answers: resolves with the index chosen. `right`: the right answer, shown when paging back to it */
  ask(text, options, { right = null } = {}) {
    this.pending?.(-1);
    const paras = Array.isArray(text) ? text : [text];
    return new Promise((resolve) => {
      this.pending = resolve;
      const entry = { kind: 'ask', paras, options, right, chosen: null };
      entry.choose = (i) => {
        if (this.pending === resolve) this.pending = null;
        if (entry.chosen !== null) return;
        entry.chosen = i;
        this.hideBubble();
        resolve(i);
      };
      this.push(entry);
    });
  }

  push(entry) {
    this.history.push(entry);
    if (this.history.length > HISTORY) this.history.shift();
    if (this.minimised) this.tab.classList.add('news');
    this.show(this.history.length - 1);
  }

  /** The newest entry's parts, live: its words, its picture, its buttons (until pressed) or its answers */
  live(e) {
    const words = e.paras.map((t) => h('p', {}, t));
    if (e.kind === 'ask') {
      return { body: [...words, h('div', { class: 'quiz' }, e.options.map((o, i) => h('button', { class: 'chip-btn', 'data-answer': i, onclick: () => e.choose(i) }, o)))], buttons: [] };
    }
    const buttons = e.answered ? [] : e.buttons.map(([label, primary], i) => h('button', { class: primary ? 'btn' : 'chip-btn', 'data-coach-btn': i, onclick: () => e.done(i) }, label));
    return { body: [...words, e.extra ? h('div', { class: 'extra' }, e.extra) : null], buttons };
  }

  /** An earlier entry as it was: its words and picture; a quiz with the right answer marked and the one you chose */
  past(e) {
    const body = [...e.paras.map((t) => h('p', {}, t)), e.extra ? h('div', { class: 'extra' }, e.extra) : null];
    if (e.kind === 'ask') {
      body.push(h('ul', { class: 'answers' }, e.options.map((o, i) => h('li', { class: i === e.right ? 'right' : i === e.chosen ? 'chosen' : '' },
        o, i === e.right ? ' ✓' : '', i === e.chosen && i !== e.right ? ' (your answer)' : i === e.chosen ? ' (yours)' : ''))));
    }
    return { body, buttons: [] };
  }

  /**
   * Shows history entry k: the newest with its live buttons, an earlier one as it was, headed "Earlier · 3 of 9". `keep`: the same entry
   * again (its buttons pressed), so it stays where it is and as open as it was.
   */
  show(k, { keep = false } = {}) {
    const n = this.history.length;
    const e = this.history[k];
    if (!e) return;
    this.index = k;
    const isLive = k === n - 1;
    const { body, buttons } = isLive ? this.live(e) : this.past(e);
    const back = k > 0 ? h('button', { class: 'chip-btn nav', 'data-coach-prev': '', 'aria-label': 'Earlier', onclick: () => this.page(-1) }, '‹') : null;
    const fwd = !isLive ? h('button', { class: 'chip-btn nav', 'data-coach-next': '', 'aria-label': 'Later', onclick: () => this.page(1) }, '›') : null;
    // Compact: More sits in the header, and a row holding only ‹ folds away (More brings it back), so the bubble is as short as it can be
    this.el.replaceChildren(...[
      h('div', { class: 'who' }, h('i'), 'Pip', isLive ? null : h('span', { class: 'earlier' }, `Earlier · ${k + 1} of ${n}`),
        h('button', { class: 'more', 'data-coach-more': '', onclick: () => { this.el.classList.remove('compact'); this.expanded = true; this.place(true); } }, 'More'),
        h('button', { class: 'min', 'data-coach-min': '', 'aria-label': 'Make Pip small', onclick: () => this.minimise() }, '–')),
      ...body,
      back || fwd || buttons.length ? h('div', { class: fwd || buttons.length ? 'row end' : 'row end nav-only' }, back, h('span', { class: 'gap' }), fwd, ...buttons) : null
    ].filter(Boolean));
    this.el.classList.toggle('past', !isLive);
    if (!keep) this.expanded = false;
    this.el.hidden = this.minimised;
    this.tab.hidden = !this.minimised;
    if (!this.minimised) this.place(!keep);
  }

  /** ‹ and ›: back through what Pip said in this lesson, and forward to now */
  page(dir) {
    const k = Math.max(0, Math.min(this.history.length - 1, this.index + dir));
    if (k !== this.index) this.show(k);
  }

  /** The lesson is waiting on Pip's Next (or another of his buttons) */
  waiting() {
    const e = this.history[this.history.length - 1];
    return !!this.pending && e?.kind === 'say' && !e.answered && e.buttons.length > 0;
  }

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea')) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (this.el.hidden || !this.waiting()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.page(e.key === 'ArrowLeft' ? -1 : 1);
  }

  minimise() {
    this.minimised = true;
    this.folded = false;
    this.el.hidden = true;
    this.tab.hidden = false;
    this.placeTab();
  }

  /** The tab pressed: the bubble opens where it covers least, even over a card (you asked for it) */
  restore() {
    this.minimised = false;
    this.folded = false;
    this.tab.hidden = true;
    this.tab.classList.remove('news');
    this.expanded = true;
    if (this.history.length) {
      this.show(this.index >= 0 ? this.index : this.history.length - 1, { keep: true });
      this.place(true, { open: true });
    }
  }

  hide() {
    this.el.hidden = true;
    this.tab.hidden = true;
    this.hintBtn.hidden = true;
    this.folded = false;
    this.pending?.(-1);
    this.pending = null;
    // Off the table (the lesson or the game over): what he said goes with it
    this.history = [];
    this.index = -1;
  }

  hideBubble() {
    this.el.hidden = true;
    this.tab.hidden = true;
    this.folded = false;
  }

  /** Shows or hides the ? button for your turn */
  showHint(on) {
    this.hintBtn.hidden = !(on && (this.always || loadSettings().hints));
  }

  async hint() {
    // You asked: the bubble opens even if you'd made Pip small
    this.minimised = false;
    const a = this.override ?? this.app.adviceFor?.();
    if (!a) {
      await this.say('I’ll have a hint when it’s your turn.', { buttons: [['OK', true]] });
      this.hideBubble();
      return;
    }
    a.show?.();
    await this.say(a.text, { buttons: [['Got it', true]] });
    a.hide?.();
    this.hideBubble();
  }

  /**
   * The cards on screen Pip shouldn't cover, in CSS px: [{ kind, rect: { x, y, w, h } }]. Your hand ('mine'); the table's cards, glowing
   * ('lit'), face up ('shown') or face down ('back'), one entry for a squared pile; and the game's own areas (app.avoidRects(): the
   * play area, dummy, the stock), as cards unless they say otherwise.
   */
  seenCards() {
    const app = this.app, table = app.table;
    const out = [];
    if (!table) return out;
    const W = app.stage.width, H = app.stage.height;
    const hand = table.hand;
    const inHand = new Set(hand.visible === false ? [] : hand.cards);
    if (hand.visible !== false) {
      for (const c of hand.rects()) {
        const cos = Math.abs(Math.cos(c.rot ?? 0)), sin = Math.abs(Math.sin(c.rot ?? 0));
        const hw = (c.w * cos + c.h * sin) / 2, hh = (c.w * sin + c.h * cos) / 2;
        out.push({ kind: 'mine', rect: { x: c.x - hw, y: c.y - hh, w: hw * 2, h: hh * 2 } });
      }
    }
    const deck = table.deck, seen = new Set();
    for (let i = 0; i < deck.count; i++) {
      const p = deck.pose(i);
      if (!p.visible || inHand.has(i)) continue;
      const r = table.cardRect(i);
      const rect = { x: r.x - r.w / 2, y: r.y - r.h / 2, w: r.w, h: r.h };
      if (rect.x + rect.w < 0 || rect.y + rect.h < 0 || rect.x > W || rect.y > H || !(rect.w > 0)) continue;
      const kind = p.glow > 0.05 ? 'lit' : p.layer < 54 ? 'shown' : 'back';
      const key = `${kind}:${Math.round(rect.x / 3)},${Math.round(rect.y / 3)},${Math.round(rect.w / 3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind, rect });
    }
    for (const r of app.avoidRects?.() ?? []) out.push({ kind: 'area', weight: r.weight ?? 1, rect: { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top } });
    return out;
  }

  /** Everything the bubble keeps clear of: the cards, the plates, the corner buttons and the action bar */
  obstacles() {
    const list = this.seenCards();
    for (const r of this.app.table?.plates.rects() ?? []) list.push({ kind: 'plate', rect: box(r) });
    for (const el of this.app.ui.querySelectorAll('.corner-btn:not([hidden])')) {
      const r = el.getBoundingClientRect();
      if (r.width) list.push({ kind: 'corner', rect: box(r) });
    }
    const bar = this.app.actions?.el;
    if (bar && !bar.hidden) {
      const r = bar.getBoundingClientRect();
      if (r.width) list.push({ kind: 'bar', rect: box(r) });
    }
    return list;
  }

  /**
   * The spots for this screen's shape, in order of preference: { name, x, w, and y, bottom or middle (the gap between two lines) }. The
   * lowest sit above your hand: above its band, and above the corner of a card turned at the end of the fan, which reaches higher.
   */
  spots(things = []) {
    const app = this.app;
    const W = app.stage.width, H = app.stage.height;
    let handTop = app.table?.hand.bandTop() ?? H;
    for (const t of things) if (t.kind === 'mine') handTop = Math.min(handTop, t.rect.y);
    const bar = app.actions?.el && !app.actions.el.hidden ? app.actions.el.getBoundingClientRect() : null;
    const floor = Math.min(handTop, bar?.height ? bar.top : H) - 8;
    const plateBand = app.table?.plates.band?.bottom ?? 0;
    const m = 8;
    let out, cols, top;
    if (H > W * 1.05) {
      const w = W - 2 * m, narrow = Math.min(300, W * 0.78);
      top = Math.max(m, plateBand + m);
      cols = [['full', m, w], ['left', m, narrow], ['right', W - m - narrow, narrow]];
      out = [
        { name: 'top', x: m, y: top, w },
        { name: 'above', x: m, bottom: floor, w },
        { name: 'middle', x: m, middle: [top, floor], w },
        { name: 'middle-left', x: m, middle: [top, floor], w: narrow },
        { name: 'middle-right', x: W - m - narrow, middle: [top, floor], w: narrow }
      ];
    } else {
      const w = Math.min(H <= 480 ? 300 : 330, W * (H <= 480 ? 0.42 : 0.6), W - 2 * m);
      top = m;
      cols = [['left', m, w], ['right', W - w - m, w], ['centre', (W - w) / 2, w]];
      out = [];
      for (const [row, place] of [['top', { y: 64 }], ['high', { y: m }], ['mid', { middle: [64, floor] }], ['low', { bottom: floor }]]) {
        for (const [col, x] of cols) out.push({ name: `${row}-${col}`, x, w, ...place });
      }
    }
    // Then right above your hand in each column, and every 12 px down each column, for the gap the named spots miss (between a score
    // panel and the cards in play, say)
    for (const [col, x, w] of cols) {
      out.push({ name: `${col}-above`, x, bottom: floor, w });
      for (let y = top; y < floor - 40; y += 12) out.push({ name: `${col}@${Math.round(y)}`, x, y, w });
    }
    return out;
  }

  /** The bubble's box at `spot`, `hgt` tall */
  boxAt(spot, hgt) {
    const H = this.app.stage.height;
    const y = spot.y ?? (spot.bottom !== undefined ? spot.bottom - hgt : (spot.middle[0] + spot.middle[1] - hgt) / 2);
    return { x: spot.x, y: Math.max(8, Math.min(y, H - 8 - hgt)), w: spot.w, h: hgt };
  }

  /** The bubble's height at each width, measured once a look (`compact` or not) */
  heights(compact) {
    const el = this.el, H = this.app.stage.height, cache = new Map();
    el.classList.toggle('compact', compact);
    return (w) => {
      const key = Math.round(w);
      if (!cache.has(key)) { el.style.width = `${key}px`; cache.set(key, Math.min(el.offsetHeight || 140, H - 16)); }
      return cache.get(key);
    };
  }

  /**
   * Puts the bubble where it covers the least: cards most of all. It goes compact (two lines, and More) only when every spot would cover
   * a card, and folds to the Pip tab when even compact would cover more than the edge of one. `fresh`: a new message or a new screen
   * shape, so it may move anywhere; otherwise it moves only off a card. `open`: you pressed the tab, so it shows wherever is least bad.
   */
  place(fresh = false, { open = false } = {}) {
    if (this.minimised || !this.history.length) return;
    if (this.el.hidden && !this.folded) return;
    const el = this.el, style = el.style;
    const things = this.obstacles();
    // Measured where it is, out of sight if it's folded
    const wasHidden = el.hidden;
    if (wasHidden) { style.visibility = 'hidden'; el.hidden = false; }
    const spots = this.spots(things);
    // Least of any one card first (none at all, best), then least in all, then the earlier spot
    const worse = (c) => (c > 0.005 ? c : 0);
    const choose = (compact) => {
      const height = this.heights(compact);
      return spots.map((spot, order) => { const r = this.boxAt(spot, height(spot.w)); return { spot, r, ...coverage(r, things), order }; })
        .sort((a, b) => worse(a.cards) - worse(b.cards) || a.total - b.total || a.order - b.order);
    };
    // Over the edge of a card: a few px up or down, between the 12 px of the scan, may clear it
    const nudge = (b) => {
      if (b.cards <= 0.005 || b.cards >= NEVER) return b;
      const hgt = b.r.h;
      let best = b;
      for (let dy = -12; dy <= 12; dy += 2) {
        if (!dy) continue;
        const spot = { ...b.spot, y: b.r.y + dy, bottom: undefined, middle: undefined };
        const r = this.boxAt(spot, hgt);
        const c = coverage(r, things);
        if (worse(c.cards) < worse(best.cards) || (worse(c.cards) === worse(best.cards) && c.total < best.total - 1e-6)) best = { ...b, r, ...c, spot: { ...spot, name: b.spot.name } };
      }
      return best;
    };
    const best = choose(false);
    // The spot it's in still covers no card: it stays, unless this is a fresh look
    const current = !fresh && this.spot ? best.find((b) => b.spot.name === this.spot) : null;
    let pick = current && current.cards <= 0.005 ? current : nudge(best[0]);
    let compact = false;
    if (pick.cards > 0.005 && !this.expanded) {
      const small = nudge(choose(true)[0]);
      if (small.cards < pick.cards || (small.cards === pick.cards && small.total < pick.total)) { pick = small; compact = true; }
    }
    el.classList.toggle('compact', compact);
    style.width = `${Math.round(pick.spot.w)}px`;
    const r = pick.r;
    style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
    this.spot = pick.spot.name;
    el.dataset.spot = pick.spot.name;
    this.rect = r;
    // Even compact covers a card: fold to the tab until a spot comes clear (not when you opened it, or while it's paged back)
    const fold = !open && !this.expanded && pick.cards > COMPACT_OK && pick.cards < NEVER;
    style.visibility = '';
    if (fold) {
      el.hidden = true;
      this.folded = true;
      this.tab.hidden = false;
      this.placeTab();
    } else {
      el.hidden = false;
      if (this.folded) { this.folded = false; this.tab.hidden = true; }
    }
  }

  /** The tab: by the top left unless something's there, then the next clear spot */
  placeTab() {
    const app = this.app;
    const H = app.stage.height;
    const handTop = app.table?.hand.bandTop() ?? H;
    const plateBand = app.table?.plates.band?.bottom ?? 0;
    const things = this.obstacles();
    const w = this.tab.offsetWidth || 80, hgt = this.tab.offsetHeight || 44;
    const spots = [[8, 40], [8, Math.max(40, plateBand + 8)], [8, 96], [8, handTop - hgt - 60], [8, H * 0.42]];
    let best = null;
    for (const [x, y] of spots) {
      const s = coverage({ x, y, w, h: hgt }, things);
      if (!best || s.cards < best.cards - 0.01 || (Math.abs(s.cards - best.cards) <= 0.01 && s.total < best.total - 0.01)) best = { x, y, ...s };
    }
    this.tab.style.left = `calc(${Math.round(best.x)}px + var(--safe-l))`;
    this.tab.style.top = `calc(${Math.round(best.y)}px + var(--safe-t))`;
  }

  /** For the play scripts, when Pip folds: each spot (compact), what it covers most and how much */
  explain() {
    const el = this.el, things = this.obstacles();
    const was = { hidden: el.hidden, compact: el.classList.contains('compact'), width: el.style.width };
    el.style.visibility = 'hidden';
    el.hidden = false;
    const height = this.heights(true);
    const out = this.spots(things).filter((spot) => !spot.name.includes('@')).map((spot) => {
      const r = this.boxAt(spot, height(spot.w));
      const worst = things.map((t) => ({ kind: t.kind, weight: t.weight, rect: Object.values(t.rect).map(Math.round), share: +covered(r, t.rect).toFixed(3) }))
        .filter((t) => t.share > 0.005 && (t.weight ?? WEIGHT[t.kind] ?? 0) >= CARD).sort((a, b) => b.share - a.share).slice(0, 3);
      return { spot: spot.name, rect: Object.values(r).map(Math.round), ...coverage(r, things), worst };
    });
    el.hidden = was.hidden;
    el.classList.toggle('compact', was.compact);
    el.style.width = was.width;
    el.style.visibility = '';
    return out;
  }

  /** For the play scripts: the bubble's box, whether it's compact, the boxes of the cards on screen (never their faces) */
  boxes() {
    const r = this.el.hidden ? null : this.el.getBoundingClientRect();
    return {
      coachRect: r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null,
      compact: this.el.classList.contains('compact'),
      folded: this.folded,
      page: this.index,
      history: this.history.length,
      cardsOnScreen: this.seenCards()
    };
  }
}
