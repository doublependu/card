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
  /** seating: a layout.js Seating; hand: the Hand, for the band your plate sits above */
  constructor(root, stage, seating, { hand = null, inset = -0.06 } = {}) {
    this.root = root;
    this.stage = stage;
    this.seating = seating;
    this.hand = hand;
    this.inset = inset;
    this.els = [];
    this.info = [];
    this.hidden = new Set();
    this.band = { top: 0, bottom: 0 };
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
      sorted.forEach((s, k) => {
        const el = this.els[s];
        const w = el.offsetWidth;
        let x = left + ((right - left) * (k + 0.5)) / n;
        x = Math.min(Math.max(x, left + w / 2), right - w / 2);
        el.style.left = '0';
        el.style.top = '0';
        el.style.transform = `translate(${Math.round(x - w / 2)}px, calc(${BAND_TOP}px + var(--safe-t)))`;
      });
      const bottom = BAND_TOP + Math.max(0, ...sorted.map((s) => this.els[s].offsetHeight)) + 10;
      this.band = { top: 0, bottom };
      return;
    }
    this.band = { top: 0, bottom: 0 };
    const toScreen = (x, z) => {
      v.set(x, FELT_Y + 0.02, z).project(stage.camera);
      return { x: (v.x * 0.5 + 0.5) * stage.width, y: (-v.y * 0.5 + 0.5) * stage.height };
    };
    const floor = (this.hand ? this.hand.bandTop() : stage.height);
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
      // Clear of the corner buttons at top right
      if (y < 64 && x > stage.width - 130) x = stage.width - 130 - w / 2;
      el.style.left = '0';
      el.style.top = '0';
      el.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - hgt / 2)}px)`;
    }
  }
}
