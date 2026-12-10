// Name plates, one per seat, in the DOM over the canvas. Each shows the name, the number of cards left (in a warning colour at 1 or 2 in
// the shedding games), a role (landlord, declarer, team), a note (the last bid or "Pass") and a thinking state. Placed by projecting a
// spot outside each seat to the screen; on an upright phone the other seats move into a band across the top, leaving the middle for play.
// Your own plate sits at the left, above your hand.

import { Vector3 } from 'three';
import { h } from './dom.js';
import { FELT_Y, CARD_H } from '../table/layout.js';

// On an upright phone: the band starts below the version tag, and leaves the corner buttons' column (44 px and margins) free
const BAND_TOP = 24;
const BUTTON_COLUMN = 62;

const v = new Vector3();

export class Plates {
  /** seating: a layout.js Seating; hand: the Hand, for the band your plate sits above; ui: the layer with the corner buttons and toasts */
  constructor(root, stage, seating, { hand = null, inset = -0.06, ui = null } = {}) {
    this.root = root;
    this.ui = ui ?? root;
    this.stage = stage;
    this.seating = seating;
    this.hand = hand;
    this.inset = inset;
    this.els = [];
    this.info = [];
    this.hidden = new Set();
    this.band = { top: 0, bottom: 0 };
    // Called after every place(), for a game's own labels that sit by the plates or under their band
    this.onPlace = new Set();
    for (let s = 0; s < seating.n; s++) {
      const el = h('div', { class: 'plate', 'data-seat': s, hidden: true },
        h('div', { class: 'who' }, h('span', { class: 'name' }), h('span', { class: 'role' })),
        h('div', { class: 'line' }, h('span', { class: 'count' }), h('span', { class: 'tag' })),
        h('div', { class: 'act' }));
      root.append(el);
      this.els.push(el);
      this.info.push(null);
    }
    stage.onCamera.add(() => this.place());
    stage.onResize.add(() => this.place());
  }

  /**
   * Sets what a seat's plate shows; null hides it. info: { name, color, count, warnAt, role, tag, note, thinking, acting, out, winner }
   * Only the keys given change.
   */
  set(seat, info) {
    const el = this.els[seat];
    if (!el) return;
    // Hidden with null, a plate stays hidden through partial updates (a thinking state, a note) until it's given a name again
    if (info === null) { this.info[seat] = null; this.hidden.add(seat); el.hidden = true; return; }
    const i = { ...(this.info[seat] ?? {}), ...info };
    this.info[seat] = i;
    if (this.hidden.has(seat)) {
      if (info.name === undefined) return;
      this.hidden.delete(seat);
    }
    el.hidden = false;
    el.style.setProperty('--seat', i.color ?? '#cbbd9f');
    el.querySelector('.name').textContent = i.name ?? '';
    el.querySelector('.role').textContent = i.role ?? '';
    const count = el.querySelector('.count');
    count.textContent = i.count === undefined || i.count === null ? '' : `${i.count} card${i.count === 1 ? '' : 's'}`;
    const warn = i.count !== undefined && i.count !== null && i.count > 0 && i.count <= (i.warnAt ?? 0);
    count.classList.toggle('warn', warn);
    el.classList.toggle('warn', warn);
    el.querySelector('.tag').textContent = i.tag ?? '';
    el.querySelector('.act').textContent = i.note ?? '';
    el.classList.toggle('thinking', !!i.thinking);
    el.classList.toggle('acting', !!i.acting);
    el.classList.toggle('out', !!i.out);
    el.classList.toggle('winner', !!i.winner);
    el.classList.toggle('mine', seat === this.seating.me);
    this.place();
  }

  /** Every seat's note cleared (a new round) */
  clearNotes() {
    this.info.forEach((i, s) => { if (i) this.set(s, { note: '' }); });
  }

  /** The seat whose turn it is glows; -1 for none */
  setActing(seat) {
    this.info.forEach((i, s) => { if (i) this.set(s, { acting: s === seat }); });
  }

  hideAll() {
    for (let s = 0; s < this.els.length; s++) this.set(s, null);
  }

  /** Where the plates are on screen, for the coach to keep clear of */
  /** Where your plate's top is, when it sits over your hand on an upright phone (the action bar goes above it); else Infinity */
  mineTop() {
    const el = this.els[this.seating.me];
    if (!el || el.hidden || this.stage.height <= this.stage.width * 1.05) return Infinity;
    return el.getBoundingClientRect().top - 4;
  }

  rects() {
    return this.els.filter((el) => !el.hidden).map((el) => el.getBoundingClientRect());
  }

  place() {
    this.placePlates();
    // Toasts go under the band of plates on an upright phone (a game may push them further down with its own rule)
    if (this.band.bottom) this.ui.style.setProperty('--toast-top', `calc(${Math.round(this.band.bottom)}px + var(--safe-t))`);
    else this.ui.style.removeProperty('--toast-top');
    for (const f of this.onPlace) f(this);
  }

  /**
   * Where the corner buttons are (pause, zoom, score sheet, hint), hidden ones included: a plate keeps clear of them all, so it
   * needn't move when the hint button comes and goes. Read from their styles, since a hidden element has no box.
   */
  cornerRects() {
    const W = this.stage.width;
    const out = [];
    for (const el of this.ui.querySelectorAll(':scope > .corner-btn')) {
      const cs = getComputedStyle(el);
      const top = parseFloat(cs.top), right = parseFloat(cs.right), w = parseFloat(cs.width), hgt = parseFloat(cs.height);
      if (![top, right, w, hgt].every(Number.isFinite)) continue;
      out.push({ left: W - right - w, right: W - right, top, bottom: top + hgt });
    }
    return out;
  }

  placePlates() {
    const stage = this.stage;
    const portrait = stage.height > stage.width * 1.05;
    const others = [];
    for (let s = 0; s < this.els.length; s++) {
      const el = this.els[s];
      if (el.hidden) continue;
      if (s === this.seating.me) {
        const top = this.hand ? this.hand.bandTop() : stage.height * 0.7;
        el.style.transform = '';
        el.style.left = '';
        el.style.top = '';
        el.style.bottom = `${Math.max(8, stage.height - top + 6)}px`;
        continue;
      }
      el.style.bottom = '';
      others.push(s);
    }
    if (portrait) {
      // A band across the top: seats in their order round the table, left to right
      // Between the version tag's line (top left) and the column of corner buttons (right)
      const sorted = others.sort((a, b) => this.seating.place(a) - this.seating.place(b));
      const n = sorted.length;
      const left = 8, right = stage.width - BUTTON_COLUMN;
      const gap = 4;
      const ws = sorted.map((s) => this.els[s].offsetWidth);
      const hs = sorted.map((s) => this.els[s].offsetHeight);
      // Too many to fit in a row (five others on a phone): two staggered rows, still left to right in seat order
      const rows = n > 2 && ws.reduce((a, w) => a + w, 0) + gap * (n - 1) > right - left ? 2 : 1;
      // Evenly spaced, then pushed apart where a wide plate ("Dial-Up · Starter") would touch its neighbour in its row
      const xs = sorted.map((s, k) => Math.min(Math.max(left + ((right - left) * (k + 0.5)) / n, left + ws[k] / 2), right - ws[k] / 2));
      for (let r = 0; r < rows; r++) {
        const ks = sorted.map((_, k) => k).filter((k) => k % rows === r);
        for (let i = 1; i < ks.length; i++) xs[ks[i]] = Math.max(xs[ks[i]], xs[ks[i - 1]] + (ws[ks[i - 1]] + ws[ks[i]]) / 2 + gap);
        const last = ks[ks.length - 1];
        if (ks.length) xs[last] = Math.min(xs[last], right - ws[last] / 2);
        for (let i = ks.length - 2; i >= 0; i--) xs[ks[i]] = Math.min(xs[ks[i]], xs[ks[i + 1]] - (ws[ks[i + 1]] + ws[ks[i]]) / 2 - gap);
        for (const k of ks) xs[k] = Math.max(xs[k], left + ws[k] / 2);
      }
      const rowH = [0, 1].map((r) => Math.max(0, ...hs.filter((_, k) => k % rows === r)));
      sorted.forEach((s, k) => {
        const el = this.els[s];
        const dy = k % rows === 1 ? rowH[0] + gap : 0;
        el.style.left = '0';
        el.style.top = '0';
        el.style.transform = `translate(${Math.round(xs[k] - ws[k] / 2)}px, calc(${BAND_TOP + dy}px + var(--safe-t)))`;
      });
      const bottom = BAND_TOP + rowH[0] + (rows === 2 ? rowH[1] + gap : 0) + 10;
      this.band = { top: 0, bottom, rows };
      return;
    }
    this.band = { top: 0, bottom: 0 };
    const toScreen = (x, z) => {
      v.set(x, FELT_Y + 0.02, z).project(stage.camera);
      return { x: (v.x * 0.5 + 0.5) * stage.width, y: (-v.y * 0.5 + 0.5) * stage.height };
    };
    const floor = (this.hand ? this.hand.bandTop() : stage.height);
    const corners = this.cornerRects();
    for (const s of others) {
      const el = this.els[s];
      // Beside the seat's fan of cards rather than over it: above it, or below it when there's no room above (the far seat)
      const fan = this.seating.spot(s, 0.06);
      const far = toScreen(fan.x - fan.nx * CARD_H * 0.55, fan.z - fan.nz * CARD_H * 0.55);
      const near = toScreen(fan.x + fan.nx * CARD_H * 0.55, fan.z + fan.nz * CARD_H * 0.55);
      const mid = toScreen(fan.x, fan.z);
      const w = el.offsetWidth, hgt = el.offsetHeight;
      const top = Math.min(far.y, near.y), bottom = Math.max(far.y, near.y);
      let x = mid.x;
      let y = top - hgt / 2 - 4;
      if (y < hgt / 2 + 8) y = bottom + hgt / 2 + 4;
      x = Math.min(Math.max(x, w / 2 + 8), stage.width - w / 2 - 8);
      y = Math.min(Math.max(y, hgt / 2 + 8), floor - hgt / 2 - 8);
      // Clear of the corner buttons at top right: to their left, or below them when there's no room to the left
      for (let pass = 0; pass < 3; pass++) {
        const hit = corners.find((c) => x + w / 2 + 4 > c.left && x - w / 2 - 4 < c.right && y + hgt / 2 + 4 > c.top && y - hgt / 2 - 4 < c.bottom);
        if (!hit) break;
        const left = Math.min(...corners.filter((c) => c.top < y + hgt / 2 + 4 && c.bottom > y - hgt / 2 - 4).map((c) => c.left));
        if (left - 6 - w >= 8) x = left - 6 - w / 2;
        else y = Math.max(...corners.map((c) => c.bottom)) + hgt / 2 + 6;
      }
      el.style.left = '0';
      el.style.top = '0';
      el.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - hgt / 2)}px)`;
    }
  }
}
