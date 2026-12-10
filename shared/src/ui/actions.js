// The action bar: the buttons for your turn (Play, Pass, Hint, Sort, Group… as each game asks), above your hand. The Play button can
// carry a label naming what's selected ("Full house, 8s over 4s") or why it can't be played. Keys are given per button.

import { h } from './dom.js';

export class ActionBar {
  constructor(root, hand = null, stage = null) {
    this.el = h('div', { class: 'actions', hidden: true, role: 'group', 'aria-label': 'Your turn' });
    this.info = h('div', { class: 'act-info', 'aria-live': 'polite' });
    this.row = h('div', { class: 'act-row' });
    this.el.append(this.info, this.row);
    // A room's status line: what the table waits for, above the bar (on an upright phone it hides on your turn)
    this.statusEl = h('div', { class: 'status-line', hidden: true, role: 'status', 'data-status': '' });
    root.append(this.el, this.statusEl);
    this.hand = hand;
    this.stage = stage;
    this.buttons = new Map();
    // What the bar keeps above, besides your hand: functions returning a screen y (or Infinity). The shell's own rule is avoidBelow
    // (above your plate on an upright phone); a game adds its own here and deletes it on leaving.
    this.avoid = new Set();
    this.resolve = null;
    this.mode = null;
    window.addEventListener('keydown', (e) => this.key(e));
    if (stage) stage.onResize.add(() => this.place());
  }

  /**
   * Shows buttons: [{ id, label, sub, kind ('primary'|'pass'|'ghost'), disabled, key }] and resolves with the id pressed (or null when
   * hidden). `info` is a line above them. Buttons with `onClick` call it instead of resolving (Hint, Sort).
   */
  ask(buttons, { info = '', mode = 'turn' } = {}) {
    this.cancel();
    this.mode = mode;
    this.buttons.clear();
    this.row.replaceChildren(...buttons.map((b) => {
      const el = h('button', {
        class: `act-btn ${b.kind ?? 'ghost'}`, 'data-act': b.id, disabled: !!b.disabled, title: b.key ? `${b.label} (${b.key})` : b.label,
        onclick: () => (b.onClick ? b.onClick() : this.choose(b.id))
      }, h('span', { class: 'lbl' }, b.label), b.sub ? h('small', {}, b.sub) : null);
      this.buttons.set(b.id, { ...b, el });
      return el;
    }));
    this.setInfo(info);
    this.el.hidden = false;
    this.place();
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  /** Changes a button: { label, sub, disabled } */
  update(id, patch) {
    const b = this.buttons.get(id);
    if (!b) return;
    Object.assign(b, patch);
    if (patch.label !== undefined) b.el.querySelector('.lbl').textContent = patch.label;
    if (patch.sub !== undefined) {
      let s = b.el.querySelector('small');
      if (!s && patch.sub) { s = h('small'); b.el.append(s); }
      if (s) s.textContent = patch.sub ?? '';
    }
    if (patch.disabled !== undefined) b.el.disabled = !!patch.disabled;
  }

  /** The room's status line; null hides it. `screen`: this page is the table screen, read from across the room */
  setStatus(text, { screen = false } = {}) {
    this.statusEl.hidden = !text;
    if (text && this.statusEl.textContent !== text) this.statusEl.textContent = text;
    this.statusEl.classList.toggle('table-screen', !!text && screen);
    this.placeStatus();
  }

  setInfo(text) {
    this.info.textContent = text ?? '';
    this.info.hidden = !text;
  }

  choose(id) {
    const b = this.buttons.get(id);
    if (!b || b.disabled) return;
    const r = this.resolve;
    this.resolve = null;
    this.hide();
    r?.(id);
  }

  /** Resolves a pending ask with null */
  cancel() {
    const r = this.resolve;
    this.resolve = null;
    r?.(null);
  }

  hide() {
    this.cancel();
    this.el.hidden = true;
    this.mode = null;
    this.row.replaceChildren();
    this.buttons.clear();
    this.placeStatus();
  }

  key(e) {
    if (this.el.hidden || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea')) return;
    for (const b of this.buttons.values()) {
      if (!b.key || b.disabled) continue;
      const keys = Array.isArray(b.key) ? b.key : [b.key];
      if (keys.some((k) => k.toLowerCase() === e.key.toLowerCase())) {
        e.preventDefault();
        if (b.onClick) b.onClick(); else this.choose(b.id);
        return;
      }
    }
  }

  /** Sits just above the hand's band */
  place() {
    if (this.el.hidden || !this.stage) { this.placeStatus(); return; }
    let top = Math.min(this.hand ? this.hand.bandTop() : this.stage.height - 20, this.avoidBelow?.() ?? Infinity);
    for (const f of this.avoid) top = Math.min(top, f() ?? Infinity);
    this.el.style.bottom = `${Math.max(8, this.stage.height - top + 4)}px`;
    this.placeStatus();
  }

  /** The status line sits above the bar, or where the bar would be */
  placeStatus() {
    const el = this.statusEl;
    if (!el || el.hidden || !this.stage) return;
    const portrait = this.stage.height > this.stage.width * 1.05;
    el.classList.toggle('quiet', portrait && this.mode === 'turn' && !this.el.hidden);
    let bottom;
    if (!this.el.hidden) bottom = this.stage.height - this.el.getBoundingClientRect().top + 6;
    else {
      let top = Math.min(this.hand ? this.hand.bandTop() : this.stage.height - 20, this.avoidBelow?.() ?? Infinity);
      for (const f of this.avoid) top = Math.min(top, f() ?? Infinity);
      bottom = this.stage.height - top + 4;
    }
    el.style.bottom = `${Math.max(8, Math.round(bottom))}px`;
  }
}
