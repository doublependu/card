// The result card after each hand: who went out, the scores, the team levels, then Next hand (Enter, Space or N), with Why? when hints
// are on. And the score sheet, opened from the HUD: rows per hand and totals.

import { h } from './dom.js';

/**
 * Shows the result card in the action bar's place and resolves with 'next' (or 'why' first, which shows the explanation and waits again).
 * r: { title, sub, rows: [[label, value, cls?]], why: [paragraphs] | null, next: 'Next hand', extra: Node }
 */
export function showResult(app, r) {
  return new Promise((resolve) => {
    const whyBox = h('div', { class: 'why', hidden: true });
    const done = (what) => {
      window.removeEventListener('keydown', key);
      card.remove();
      if (app.closeResult === close) app.closeResult = null;
      resolve(what);
    };
    // A room takes the card away when the next hand starts
    const close = () => done('hidden');
    app.closeResult = close;
    const key = (e) => {
      if (e.target?.closest?.('input, textarea')) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key.toLowerCase() === 'n') { e.preventDefault(); done('next'); }
    };
    const card = h('div', { class: 'result-card', role: 'dialog', 'aria-label': r.title, 'data-result': '' },
      h('h3', {}, r.title),
      r.sub ? h('p', { class: 'sub' }, r.sub) : null,
      r.rows?.length ? h('div', { class: 'rows' }, ...r.rows.flatMap(([k, v, cls]) => [h('span', {}, k), h('b', { class: cls ?? '' }, v)])) : null,
      r.extra ?? null,
      whyBox,
      h('div', { class: 'row end' },
        r.why?.length ? h('button', { class: 'chip-btn', 'data-why': '', onclick: () => {
          whyBox.replaceChildren(...r.why.map((t) => h('p', {}, t)));
          whyBox.hidden = !whyBox.hidden;
        } }, 'Why?') : null,
        r.sheet ? h('button', { class: 'chip-btn', 'data-sheet': '', onclick: () => r.sheet() }, 'Score sheet') : null,
        h('button', { class: 'btn', 'data-next': '', onclick: () => done('next') }, r.next ?? 'Next hand')));
    app.ui.append(card);
    window.addEventListener('keydown', key);
    app.onHide = () => done('hidden');
    card.querySelector('[data-next]').focus({ preventScroll: true });
  });
}

/** The score sheet: columns are names, rows are [label, ...values], with totals at the foot */
export function sheetBox({ title = 'Score sheet', columns, rows, totals = null, note = '' }) {
  return h('div', { class: 'sheet-table' },
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, ''), ...columns.map((c) => h('th', {}, c)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((cell, i) => (i === 0 ? h('th', {}, cell) : h('td', {}, cell)))))),
      totals ? h('tfoot', {}, h('tr', {}, h('th', {}, 'Total'), ...totals.map((t) => h('td', {}, t)))) : null),
    note ? h('p', { class: 'note' }, note) : null,
    title ? null : null);
}
