// Pip the coach: a speech bubble for the lessons, and the ? hint in play. Pip never covers cards: the bubble picks its spot from the
// screen's free places, away from your hand, the play area, the name plates and any glowing card (the rectangles the game reports through
// app.avoidRects()). On an upright phone it docks to the top band under the plates. When no spot is clear enough it collapses to a small
// Pip button, and a tap opens it.

import { h } from '../ui/dom.js';
import { loadSettings } from '../save.js';

const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

export class Coach {
  constructor(app) {
    this.app = app;
    this.el = h('aside', { class: 'coach', hidden: true, 'aria-live': 'polite', 'data-coach': '' });
    this.mini = h('button', { class: 'coach-mini', hidden: true, 'aria-label': 'Open Pip’s note', 'data-coach-mini': '', onclick: () => this.expand() }, h('i'), 'Pip');
    this.hintBtn = h('button', { class: 'corner-btn hint-btn', hidden: true, 'aria-label': 'Hint', 'data-hint': '', onclick: () => this.hint() }, '?');
    app.ui.append(this.el, this.mini, this.hintBtn);
    this.pending = null;
    this.always = false; // lessons: the hint button stays whatever the setting
    this.override = null; // a lesson's own hint
    app.stage.onResize.add(() => { this.place(); if (!this.mini.hidden) this.placeMini(); });
  }

  /** Pip says something. buttons: [[label, primary]]; resolves with the index pressed (-1 if replaced). */
  say(text, { buttons = [['Next', true]], extra = null } = {}) {
    this.pending?.(-1);
    const paras = (Array.isArray(text) ? text : [text]).map((t) => h('p', {}, t));
    return new Promise((resolve) => {
      this.pending = resolve;
      const done = (i) => { if (this.pending === resolve) this.pending = null; resolve(i); };
      this.el.replaceChildren(...[
        h('div', { class: 'who' }, h('i'), 'Pip', h('button', { class: 'coach-x', 'aria-label': 'Make Pip small', onclick: () => this.collapse() }, '–')),
        ...paras,
        extra,
        buttons.length ? h('div', { class: 'row end' }, buttons.map(([label, primary], i) => h('button', {
          class: primary ? 'btn' : 'chip-btn', 'data-coach-btn': i, onclick: () => done(i)
        }, label))) : null
      ].filter(Boolean));
      this.collapsed = false;
      this.el.hidden = false;
      this.mini.hidden = true;
      this.place();
      if (!buttons.length) done(0);
    });
  }

  /** A question with several answers: resolves with the index chosen */
  ask(text, options) {
    this.pending?.(-1);
    return new Promise((resolve) => {
      this.pending = resolve;
      this.el.replaceChildren(...[
        h('div', { class: 'who' }, h('i'), 'Pip'),
        ...(Array.isArray(text) ? text : [text]).map((t) => h('p', {}, t)),
        h('div', { class: 'quiz' }, options.map((o, i) => h('button', { class: 'chip-btn', 'data-answer': i, onclick: () => { this.pending = null; this.hideBubble(); resolve(i); } }, o)))
      ]);
      this.collapsed = false;
      this.el.hidden = false;
      this.mini.hidden = true;
      this.place();
    });
  }

  hide() {
    this.el.hidden = true;
    this.mini.hidden = true;
    this.hintBtn.hidden = true;
    this.pending?.(-1);
    this.pending = null;
  }

  hideBubble() {
    this.el.hidden = true;
    this.mini.hidden = true;
  }

  collapse() {
    this.collapsed = true;
    this.el.hidden = true;
    this.mini.hidden = false;
    this.placeMini();
  }

  expand() {
    this.collapsed = false;
    this.el.hidden = false;
    this.mini.hidden = true;
    this.place(true);
  }

  /** Shows or hides the ? button for your turn */
  showHint(on) {
    this.hintBtn.hidden = !(on && (this.always || loadSettings().hints));
  }

  async hint() {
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
   * Finds the spot that covers the least of what matters. Candidates: the screen's corners and sides above your hand, and the top band
   * under the plates on an upright phone. If even the best covers more than a little, the bubble becomes the small Pip button.
   */
  /** What Pip keeps clear of: your hand, the plates, the action bar (the buttons it may be asking you to press) and the game's rects */
  avoidList(handTop) {
    const app = this.app;
    const W = app.stage.width, H = app.stage.height;
    const actions = app.actions?.el;
    const bar = actions && !actions.hidden ? actions.getBoundingClientRect() : null;
    return [
      { left: 0, top: handTop, right: W, bottom: H, weight: 3 },
      ...(app.table?.plates.rects() ?? []).map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 1 })),
      ...(bar && bar.width ? [{ left: bar.left, top: bar.top, right: bar.right, bottom: bar.bottom, weight: 3 }] : []),
      ...(app.avoidRects?.() ?? []).map((r) => ({ ...r, weight: r.weight ?? 2 }))
    ];
  }

  /** The small Pip button: top left unless something of the game's is there (a badge), then the next free spot */
  placeMini() {
    const app = this.app;
    const W = app.stage.width, H = app.stage.height;
    const handTop = app.table?.hand.bandTop() ?? H;
    const avoid = this.avoidList(handTop);
    const plateBand = app.table?.plates.band?.bottom ?? 0;
    const w = this.mini.offsetWidth || 80, hgt = this.mini.offsetHeight || 40;
    const spots = [[10, 40], [10, Math.max(40, plateBand + 8)], [10, 96], [10, handTop - hgt - 60], [(W - w) / 2, Math.max(40, plateBand + 8)]];
    let best = null;
    for (const [x, y] of spots) {
      const r = { left: x, top: y, right: x + w, bottom: y + hgt };
      let cost = 0;
      for (const a of avoid) cost += overlap(r, a) * a.weight;
      if (!best || cost < best.cost - 1) best = { x, y, cost };
    }
    this.mini.style.left = `calc(${Math.round(best.x)}px + var(--safe-l))`;
    this.mini.style.top = `calc(${Math.round(best.y)}px + var(--safe-t))`;
  }

  place(force = false) {
    if (this.el.hidden && !force) return;
    const app = this.app;
    const W = app.stage.width, H = app.stage.height;
    const el = this.el;
    const portrait = H > W * 1.05;
    const width = Math.min(portrait ? W - 16 : 330, W - 16);
    el.style.width = `${width}px`;
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.transform = 'translate(-9999px, 0)';
    const height = el.offsetHeight || 140;
    const handTop = app.table?.hand.bandTop() ?? H;
    const avoid = this.avoidList(handTop);
    const plateBand = app.table?.plates.band?.bottom ?? 0;
    const m = 8;
    const candidates = [];
    const ys = portrait ? [plateBand + m, handTop - height - m, (plateBand + handTop - height) / 2] : [64, (handTop - height) / 2, handTop - height - m];
    const xs = portrait ? [(W - width) / 2] : [m, W - width - m, (W - width) / 2];
    for (const y of ys) for (const x of xs) candidates.push({ x, y: Math.max(m, y) });
    let best = null;
    for (const c of candidates) {
      const r = { left: c.x, top: c.y, right: c.x + width, bottom: c.y + height };
      let cost = 0;
      for (const a of avoid) cost += overlap(r, a) * a.weight;
      if (r.bottom > handTop) cost += (r.bottom - handTop) * width * 3;
      if (!best || cost < best.cost) best = { ...c, cost };
    }
    el.style.transform = `translate(${Math.round(best.x)}px, ${Math.round(best.y)}px)`;
    this.rect = { left: best.x, top: best.y, right: best.x + width, bottom: best.y + height };
    if (!force && best.cost > width * height * 0.12) {
      this.collapse();
    }
  }
}
