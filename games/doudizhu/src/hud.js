// The strip at the top of the table: the stake as it doubles, the landlord's three cards once they're turned up, and the card counter
// (记牌器, as in Chinese apps): how many red and black jokers, 2s and aces are still out, that is, neither in your hand nor played. The
// counter is on by default on Easy and in lessons; a tap on it opens or closes it, and the choice is kept.

import { h } from '@card/shared/ui/dom.js';
import { loadSettings, saveSettings } from '@card/shared/save.js';
import { cardText, suitOf, isJoker } from '@card/shared/cards/ids.js';
import { rankKey, ACE, TWO, BLACK, RED } from './rules/doudizhu.js';

const COUNTED = [[RED, 'RJ', 1], [BLACK, 'BJ', 1], [TWO, '2', 4], [ACE, 'A', 4]];

/** Is the counter open? 'auto' (the default) opens it on Easy and in lessons */
export function counterOn(mode = 'play') {
  const s = loadSettings();
  if (s.counter === 'on') return true;
  if (s.counter === 'off') return false;
  return mode === 'lesson' || s.difficulty === 'easy';
}

const chip = (c) => h('span', { class: `card-chip${isJoker(c) ? (c % 54 === 53 ? ' red joker' : ' joker') : suitOf(c) === 1 || suitOf(c) === 2 ? ' red' : ''}` }, cardText(c));

export class Hud {
  constructor(app, mode) {
    this.app = app;
    this.mode = mode;
    this.stake = h('span', { class: 'stake' });
    this.kitty = h('span', { class: 'kitty', hidden: true });
    this.counter = h('button', { class: 'counter', 'data-counter': '', 'aria-label': 'Card counter: the jokers, 2s and aces still out', onclick: () => this.toggle() });
    this.el = h('div', { class: 'ddz-hud', hidden: true, 'data-hud': '' }, this.stake, this.kitty, this.counter);
    app.ui.append(this.el);
    this.open = counterOn(mode);
    this.seen = { hand: [], played: [] };
    // After the plates have moved for the new size
    this.place = () => requestAnimationFrame(() => this.position());
    app.stage.onResize.add(this.place);
  }

  dispose() {
    this.app.stage.onResize.delete(this.place);
    this.el.remove();
  }

  toggle() {
    this.open = !this.open;
    if (this.mode === 'play') saveSettings({ counter: this.open ? 'on' : 'off' });
    this.renderCounter();
  }

  show(on) {
    this.el.hidden = !on;
    if (on) this.position();
  }

  /** The stake now: the bid, and its doublings so far */
  setStake(bid, bombs, extra = 0) {
    const times = 2 ** (bombs + extra);
    this.stake.replaceChildren(...[
      bid ? h('b', {}, `Stake ${bid * times}`) : h('b', {}, 'Bidding'),
      bid && times > 1 ? h('small', {}, ` ${bid} × ${times}`) : null
    ].filter(Boolean));
    this.position();
  }

  /** The landlord's three cards, once turned up (null hides them) */
  setKitty(cards) {
    this.kitty.hidden = !cards;
    if (cards) this.kitty.replaceChildren(h('small', {}, 'Landlord’s cards '), ...cards.map(chip));
    this.position();
  }

  /** What the counter counts from: your hand and every card played */
  setSeen(hand, played) {
    this.seen = { hand, played };
    this.renderCounter();
  }

  /** How many of each counted rank are still out: neither in your hand nor played */
  outCounts() {
    const out = {};
    for (const [r, label, all] of COUNTED) {
      const mine = this.seen.hand.filter((c) => rankKey(c) === r).length;
      const gone = this.seen.played.filter((c) => rankKey(c) === r).length;
      out[label] = all - mine - gone;
    }
    return out;
  }

  renderCounter() {
    const out = this.outCounts();
    this.counter.classList.toggle('closed', !this.open);
    this.counter.setAttribute('aria-pressed', String(this.open));
    if (!this.open) this.counter.replaceChildren(h('small', {}, 'Counter'));
    else this.counter.replaceChildren(...COUNTED.map(([, label]) => h('span', { class: `count-item${out[label] ? '' : ' none'}${label === 'RJ' ? ' red' : ''}` }, h('small', {}, label), h('b', {}, String(out[label])))));
    this.position();
  }

  /** At the top in the middle: under the plates' band on an upright phone */
  position() {
    if (this.el.hidden) return;
    const app = this.app;
    const portrait = app.stage.height > app.stage.width * 1.05;
    const top = portrait ? (app.table.plates.band?.bottom ?? 0) + 2 : 10;
    this.el.style.top = `calc(${Math.round(top)}px + ${portrait ? '0px' : 'var(--safe-t)'})`;
    // Toasts go just under the strip (style.css)
    const r = this.el.getBoundingClientRect();
    this.app.ui.style.setProperty('--ddz-hud-bottom', `${Math.round(r.bottom)}px`);
  }

  rect() {
    if (this.el.hidden) return null;
    const r = this.el.getBoundingClientRect();
    return { left: r.left - 6, top: r.top - 6, right: r.right + 6, bottom: r.bottom + 6 };
  }
}
