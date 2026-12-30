// Your hand: cards laid out in screen space (layout.js) and drawn in 3D, hanging from the camera as poker's hole cards do. A card's
// position is worked out in CSS pixels first, then unprojected to a point in front of the camera, so its visible strip and index are
// exactly what the layout asked for on any screen. Cards still fly in from the deal and out to the table through the deck view.
//
// Input comes through a transparent zone over the hand's band: a tap toggles a card (a selected card lifts), a swipe across cards toggles
// each one it crosses, a tap on the zone's empty part clears the selection, a double tap asks the game for the smallest play holding that
// card. With "By hand" sorting, press and hold a card to drag it to a new place. The keyboard: ← → move a cursor, Space selects, Enter
// asks the game to play.

import { Vector3, Quaternion } from 'three';
import { layoutHand, inCard, liftsFor } from './layout.js';
import { CARD_H, CARD_W } from '../table/layout.js';

const TILT = 0.22; // the face leans back a little to catch the key light
const BASE_DISTANCE = 0.34;
const DEPTH_STEP = 0.0007;
const SMOOTH = 16; // per second: how quickly cards glide to new places
const qTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2 - TILT);
const Z = new Vector3(0, 0, 1);
const tmpQ = new Quaternion();

export class Hand {
  /**
   * stage, deck: the stage and deck view. root: the element the input zone goes in (#ui). options: { columns: the game allows the
   * Columns layout, sortKeys: { rank(card), suit(card) } (ascending sort keys), columnKey(card) (the column a card goes in) }
   */
  constructor(stage, deck, root, { columns = false, sortKeys = null, columnKey = null } = {}) {
    this.stage = stage;
    this.deck = deck;
    this.columns = columns;
    this.sortKeys = sortKeys ?? { rank: (c) => c, suit: (c) => c };
    this.columnKey = columnKey ?? ((c) => this.sortKeys.rank(c));
    this.cards = [];
    this.selected = new Set();
    this.dim = new Set();
    this.glow = new Set();
    this.flying = new Set();
    this.state = new Map(); // card → { x, y, rot, lift, h } as drawn now
    this.mode = 'auto';
    this.sort = 'rank';
    this.groups = null;
    this.reserveCount = 0;
    this.enabled = false;
    this.cursor = -1;
    this.visible = true;
    this.onSelect = null;
    this.onDoubleTap = null;
    // Tap to play (Crazy Eights, the trick games): a tap calls onTap(card) instead of selecting, and there's no swipe
    this.tapToPlay = false;
    this.onTap = null;
    this.onEnter = null;
    this.onLayout = null;
    this.result = null;
    this.zone = document.createElement('div');
    this.zone.className = 'hand-zone';
    this.zone.setAttribute('data-hand', '');
    root.append(this.zone);
    this.attachInput();
    stage.onCamera.add(() => this.sync(true));
    stage.onResize.add(() => this.relayout());
    stage.beforeFrame.add((dt) => this.step(dt));
    this.relayout();
  }

  // --- what's in the hand ---

  /** Replaces the hand at once (no flight), e.g. after a reload or for a lesson */
  set(cards) {
    for (const c of this.cards) this.state.delete(c);
    this.cards = cards.slice();
    this.selected.clear();
    this.applySort();
    this.relayout(true);
  }

  /**
   * Adds cards flying from where they are now (the deck view's poses) into their places. Resolves when they've landed.
   * `stagger`: seconds between cards; `delays`: each card's own instead (the deal: each leaves the deck when its turn comes, so it never
   * leaves from under a card still there); `duration` each flight; `leave`: they come off the top of a pile (deck.move).
   */
  async add(cards, { stagger = 0.04, delays = null, duration = 0.32, sort = true, leave = false } = {}) {
    this.cards.push(...cards);
    // Flying before the relayout, so the new cards aren't snapped to their slots first: they fly in from where they are
    for (const c of cards) this.flying.add(c);
    if (sort) this.applySort();
    this.relayout();
    const flights = cards.map((c, k) => {
      const slot = this.slotOf(c);
      const pose = this.pose3d(slot, this.depthIndex(c));
      return this.deck.move(c, pose, { duration, delay: delays?.[k] ?? k * stagger, lift: 0.03, group: 'deal', leave }).then(() => {
        this.flying.delete(c);
        this.state.set(c, { ...slot });
        this.sync();
      });
    });
    await Promise.all(flights);
  }

  /** Two ids change places (a stand-in and the card it stood for, in a room): the slots stay as they are */
  swapIds(a, b) {
    const k = (c) => (c === a ? b : c === b ? a : c);
    if (!this.cards.includes(a) && !this.cards.includes(b)) return;
    this.cards = this.cards.map(k);
    for (const set of [this.selected, this.dim, this.glow, this.flying]) {
      const had = [...set];
      set.clear();
      for (const c of had) set.add(k(c));
    }
    const state = new Map([...this.state].map(([c, v]) => [k(c), v]));
    this.state = state;
  }

    /** Takes cards out of the hand; they stay where they are drawn, for the game to move them onto the table */
  remove(cards) {
    for (const c of cards) {
      const i = this.cards.indexOf(c);
      if (i >= 0) this.cards.splice(i, 1);
      this.selected.delete(c);
      this.dim.delete(c);
      this.glow.delete(c);
      this.state.delete(c);
      this.flying.delete(c);
      this.deck.set(c, { glow: 0, dim: 0 });
    }
    if (this.cursor >= this.cards.length) this.cursor = this.cards.length - 1;
    this.relayout();
    this.emitSelect();
  }

  /** Empties the hand without moving any card */
  clear() {
    this.remove(this.cards.slice());
  }

  /** Sizes the layout for up to n cards this hand, so the band (and the table's camera) doesn't jump as cards come and go */
  reserve(n) {
    this.reserveCount = n;
    this.relayout();
  }

  // --- sorting and layout options ---

  setSort(mode) {
    this.sort = mode;
    this.applySort();
    this.relayout();
  }

  setMode(mode) {
    this.mode = mode;
    this.relayout();
  }

  /** Group: the cards arranged as given (arrays of cards), with gaps between groups; null goes back to sorting */
  setGroups(groups) {
    if (!groups) { this.groups = null; this.applySort(); this.relayout(); return; }
    const order = groups.flat().filter((c) => this.cards.includes(c));
    const rest = this.cards.filter((c) => !order.includes(c));
    this.cards = [...order, ...rest];
    // By card, so playing cards out of the hand leaves the rest in their groups (cards added later form a group of their own)
    const index = new Map();
    groups.forEach((g, gi) => g.forEach((c) => index.set(c, gi)));
    this.groups = { index, extra: groups.length };
    this.relayout();
  }

  applySort() {
    this.groups = null;
    if (this.sort === 'none') return;
    const { rank, suit } = this.sortKeys;
    const primary = this.sort === 'suit' ? suit : rank;
    const secondary = this.sort === 'suit' ? rank : suit;
    this.cards.sort((a, b) => primary(a) - primary(b) || secondary(a) - secondary(b) || a - b);
  }

  // --- selection and marks ---

  select(cards) {
    this.selected = new Set(cards.filter((c) => this.cards.includes(c)));
    this.relayout();
    this.emitSelect();
  }

  toggle(card) {
    if (this.selected.has(card)) this.selected.delete(card); else this.selected.add(card);
    this.relayout();
    this.emitSelect();
  }

  clearSelection() {
    if (!this.selected.size) return;
    this.selected.clear();
    this.relayout();
    this.emitSelect();
  }

  emitSelect() {
    this.onSelect?.(this.selectedCards());
  }

  /** The selection, in hand order */
  selectedCards() {
    return this.cards.filter((c) => this.selected.has(c));
  }

  /** Dims these cards (unplayable); the rest are lit normally */
  setDim(cards) {
    this.dim = new Set(cards);
    this.sync();
  }

  /** Glows these cards (a hint); [] clears */
  setGlow(cards) {
    this.glow = new Set(cards);
    this.sync();
  }

  setEnabled(on) {
    this.enabled = on;
    this.zone.classList.toggle('on', on);
    if (!on) this.cursor = -1;
    this.sync();
  }

  setVisible(on) {
    this.visible = on;
    for (const c of this.cards) this.deck.set(c, { visible: on });
    this.zone.hidden = !on;
  }

  // --- layout ---

  /** Lays out again if the screen changed size since the last layout (the camera's fit asks before the resize handlers run) */
  ensureLayout() {
    if (!this.result || this.sizeKey !== `${this.stage.width}x${this.stage.height}`) this.relayout();
  }

  relayout(snap = false) {
    const stage = this.stage;
    this.sizeKey = `${stage.width}x${stage.height}`;
    const touch = matchMedia?.('(pointer: coarse)').matches ?? false;
    const cs = getComputedStyle(document.documentElement);
    const px = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
    this.result = layoutHand({
      count: this.cards.length, width: stage.width, height: stage.height, aspect: CARD_W / CARD_H, touch,
      mode: this.mode, columns: this.columns, keys: this.cards.map((c) => this.columnKey(c)), groups: this.groups ? this.cards.map((c) => this.groups.index.get(c) ?? this.groups.extra) : null,
      safe: { l: px('--safe-l'), r: px('--safe-r'), b: px('--safe-b') }, reserve: Math.max(this.reserveCount, this.cards.length)
    });
    this.zone.style.top = `${Math.max(0, this.result.top)}px`;
    this.targets = new Map();
    const order = [...this.cards.keys()].sort((a, b) => this.result.cards[a].depth - this.result.cards[b].depth);
    this.depthRank = new Map(order.map((idx, rank) => [this.cards[idx], rank]));
    const lifts = liftsFor(this.result, this.cards.map((c) => this.selected.has(c)));
    this.cards.forEach((c, i) => {
      const slot = this.result.cards[i];
      const target = { x: slot.x, y: slot.y, rot: slot.rot, lift: lifts[i], h: this.result.cardH };
      this.targets.set(c, target);
      if (snap || !this.state.has(c)) this.state.set(c, { ...target });
    });
    this.onLayout?.(this.result);
    this.moving = true;
    stage.request(1);
    this.sync();
  }

  /** Where card c goes in the current layout */
  slotOf(c) {
    return this.targets?.get(c) ?? { x: this.stage.width / 2, y: this.stage.height, rot: 0, lift: 0, h: 80 };
  }

  depthIndex(c) {
    return this.depthRank?.get(c) ?? 0;
  }

  /** The highest point of the hand's band (CSS px from the top): the action bar and the table's camera stay above it */
  bandTop() {
    if (!this.visible || (!this.cards.length && !this.reserveCount)) return this.stage.height - 8;
    return this.result?.top ?? this.stage.height * 0.7;
  }

  /** The world pose that shows a card at 2D state s, drawn above `depth` others */
  pose3d(s, depth) {
    const stage = this.stage;
    const cam = stage.camera;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    const ndcX = (s.x / stage.width) * 2 - 1;
    const ndcY = 1 - ((s.y - s.lift) / stage.height) * 2;
    // Cards lean back by TILT, so a card's lower edge is nearer than its top: where cards overlap, a card drawn lower (the row in front,
    // or a selected card's neighbour) would come nearer than the card it should lie under, and cover its index. Where the camera's ray
    // through a point of the screen meets a card's face, its depth is d·g(centre)/g(point), with g = 1 - tan(TILT)·t·(the ray's height
    // along the card's own up), the same g for every card the point is on. So a card at d = (BASE - depth·STEP)·g(top)/g(centre) lies at
    // (BASE - depth·STEP)·g(top)/g(point) at every point of the screen: the layout's order wins wherever cards overlap, whether lifted,
    // in rows or in columns. Position and scale both follow d, so nothing moves on screen.
    const lean = Math.tan(TILT) * t;
    const g = 1 - lean * (Math.sin(s.rot) * ndcX * stage.aspect + Math.cos(s.rot) * ndcY);
    const d = ((BASE_DISTANCE - depth * DEPTH_STEP) * (1 - lean)) / g;
    const pos = new Vector3(ndcX * d * t * stage.aspect, ndcY * d * t, -d).applyMatrix4(cam.matrixWorld);
    const quat = cam.quaternion.clone().multiply(tmpQ.setFromAxisAngle(Z, -s.rot)).multiply(qTilt);
    // The size that puts the card's top edge, where its index is, exactly where the layout says: the lean foreshortens a face less the
    // lower on the screen it is, so a fixed size would draw cards low on the screen taller than the layout, over the indices above
    const top = ndcY + (s.h / stage.height) * Math.cos(s.rot);
    const scale = ((s.h / stage.height) * 2 * d * t * Math.cos(s.rot)) / CARD_H / (Math.cos(TILT) * Math.cos(s.rot) - top * t * Math.sin(TILT));
    return { pos, quat, scale, bend: 0, peel: 0 };
  }

  /** Puts every card in the hand where its drawn state says */
  sync() {
    if (!this.cards.length) return;
    this.cards.forEach((c, i) => {
      if (this.flying.has(c)) return;
      const s = this.state.get(c);
      if (!s) return;
      const pose = this.pose3d(s, this.depthIndex(c));
      const glow = this.glow.has(c) ? 0.65 : this.enabled && i === this.cursor ? 0.35 : 0;
      this.deck.set(c, { ...pose, visible: this.visible, glow, dim: this.dim.has(c) ? 1 : 0, edge: 0 });
    });
  }

  step(dt) {
    if (!this.moving) return;
    const k = 1 - Math.exp(-SMOOTH * Math.max(dt, 1 / 120));
    let still = true;
    for (const c of this.cards) {
      const s = this.state.get(c), t = this.targets?.get(c);
      if (!s || !t) continue;
      for (const key of ['x', 'y', 'rot', 'lift', 'h']) {
        const diff = t[key] - s[key];
        if (Math.abs(diff) > (key === 'rot' ? 0.0005 : 0.05)) { s[key] += diff * k; still = false; } else s[key] = t[key];
      }
    }
    this.sync();
    if (still) this.moving = false;
    else this.stage.request(1);
  }

  // --- input ---

  /** The card under a point (CSS px), topmost first, or null */
  cardAt(x, y) {
    if (!this.result) return null;
    const { cardW: w, cardH: h } = this.result;
    const byDepth = [...this.cards].sort((a, b) => this.depthIndex(b) - this.depthIndex(a));
    for (const c of byDepth) {
      const s = this.state.get(c);
      if (s && inCard(x, y, s, w, h, s.lift)) return c;
    }
    return null;
  }

  /** On-screen rectangles of each card's visible part, for the play scripts and the viewport check */
  rects() {
    if (!this.result) return [];
    const { cardW: w, cardH: h, strip } = this.result;
    return this.cards.map((c) => {
      const s = this.targets.get(c);
      return { card: c, x: s.x, y: s.y - s.lift, w, h, rot: s.rot, strip: Math.min(strip, w), selected: this.selected.has(c), dim: this.dim.has(c) };
    });
  }

  /** A point inside card c's visible part, for clicking it (CSS px) */
  tapPoint(c) {
    const s = this.targets?.get(c);
    if (!s || !this.result) return null;
    const { cardW: w, cardH: h, strip } = this.result;
    const dx = -w / 2 + Math.min(strip, w) * 0.45, dy = -h / 2 + h * 0.18;
    const cos = Math.cos(s.rot), sin = Math.sin(s.rot);
    return { x: s.x + dx * cos - dy * sin, y: s.y - s.lift + dx * sin + dy * cos };
  }

  attachInput() {
    const zone = this.zone;
    let gesture = null;
    let lastTap = { card: null, at: 0 };
    const local = (e) => ({ x: e.clientX, y: e.clientY });
    zone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || !this.visible) return;
      e.preventDefault();
      zone.setPointerCapture?.(e.pointerId);
      const p = local(e);
      const card = this.cardAt(p.x, p.y);
      gesture = { id: e.pointerId, start: p, card, seen: new Set(card === null ? [] : [card]), on: card !== null && !this.selected.has(card), moved: false, dragging: false, at: performance.now() };
      if (card !== null && this.sort === 'none') {
        gesture.hold = setTimeout(() => { if (gesture && !gesture.moved) { gesture.dragging = true; zone.classList.add('dragging'); } }, 320);
      }
    });
    zone.addEventListener('pointermove', (e) => {
      if (!gesture || e.pointerId !== gesture.id) return;
      const p = local(e);
      if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) > 8) gesture.moved = true;
      if (gesture.dragging) { this.dragTo(gesture.card, p.x); return; }
      if (!gesture.moved || this.tapToPlay) return;
      clearTimeout(gesture.hold);
      // A swipe: every card crossed takes the state the first one took
      if (gesture.card !== null && !gesture.swiping) {
        gesture.swiping = true;
        this.setSelected(gesture.card, gesture.on);
      }
      const card = this.cardAt(p.x, p.y);
      if (card !== null && !gesture.seen.has(card)) {
        gesture.seen.add(card);
        if (gesture.card === null) { gesture.card = card; gesture.on = !this.selected.has(card); gesture.swiping = true; }
        this.setSelected(card, gesture.on);
      }
    });
    const end = (e) => {
      if (!gesture || e.pointerId !== gesture.id) return;
      clearTimeout(gesture.hold);
      const g = gesture;
      gesture = null;
      zone.classList.remove('dragging');
      if (g.dragging) { this.relayout(); return; }
      if (g.moved && !this.tapToPlay) return;
      if (this.tapToPlay) {
        const card = g.moved ? this.cardAt(e.clientX, e.clientY) : g.card;
        if (card !== null && card === g.card) this.onTap?.(card);
        return;
      }
      if (g.card === null) { this.clearSelection(); return; }
      const now = performance.now();
      if (lastTap.card === g.card && now - lastTap.at < 320 && this.onDoubleTap) {
        lastTap = { card: null, at: 0 };
        this.onDoubleTap(g.card);
        return;
      }
      lastTap = { card: g.card, at: now };
      this.toggle(g.card);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', (e) => { if (gesture?.id === e.pointerId) { clearTimeout(gesture.hold); gesture = null; } });
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || !this.visible || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, button')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const n = this.cards.length;
        if (!n) return;
        this.cursor = this.cursor < 0 ? (e.key === 'ArrowRight' ? 0 : n - 1) : (this.cursor + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
        this.sync();
      } else if (e.key === ' ' && this.cursor >= 0) {
        e.preventDefault();
        if (this.tapToPlay) this.onTap?.(this.cards[this.cursor]); else this.toggle(this.cards[this.cursor]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (this.tapToPlay && this.cursor >= 0) this.onTap?.(this.cards[this.cursor]); else this.onEnter?.();
      }
    });
  }

  setSelected(card, on) {
    if (on === this.selected.has(card)) return;
    if (on) this.selected.add(card); else this.selected.delete(card);
    this.relayout();
    this.emitSelect();
  }

  /** "By hand": moves a held card to the place nearest x */
  dragTo(card, x) {
    const from = this.cards.indexOf(card);
    if (from < 0) return;
    let best = from, bestD = Infinity;
    this.cards.forEach((c, i) => {
      const t = this.targets.get(c);
      const d = Math.abs(t.x - x);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best === from) return;
    this.cards.splice(from, 1);
    this.cards.splice(best, 0, card);
    this.relayout();
  }
}
