// A tiny element builder for the interface, the icons, the links every loading and pause screen carries, and toasts.
// h('button', { class: 'big', onclick }, 'text', child)

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const LOGO_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="10" fill="#06190b" stroke="#5cb947" stroke-opacity=".35"/><path d="M4 60V4H22L32 18 42 4H60V60H48V16H36V36H28V16H16V60Z" fill="#5cb947"/><circle cx="40" cy="48" r="7" fill="#ffd23f"/></svg>';
export const PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
export const ZOOM_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
export const FIT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const SHEET_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** The game being run (from the Vite config): { id, title, pinyin, chinese, singleName, repo } */
export const GAME = typeof __GAME__ !== 'undefined' ? __GAME__ : { id: 'card', title: 'Cards', pinyin: '', chinese: '', singleName: 'card.html', repo: 'https://github.com/doublependu/card' };
export const MAIZE_URL = 'https://maize.live';
/** Opened from disk, or the single-file build: no download link, no worker */
export const SINGLE = (typeof __SINGLE__ !== 'undefined' && __SINGLE__) || (typeof location !== 'undefined' && location.protocol === 'file:');

/** The links every loading and pause screen carries */
export function linkRow() {
  return h('nav', { class: 'links-row' },
    h('a', { href: GAME.repo, target: '_blank', rel: 'noopener', 'data-link': 'fork' }, 'Fork me on GitHub'),
    h('a', { href: MAIZE_URL, target: '_blank', rel: 'noopener', 'data-link': 'maize' }, 'More games on Maize.Live'),
    SINGLE ? null : h('a', { href: `./${GAME.singleName}`, download: GAME.singleName, 'data-link': 'download' }, 'Download the offline version'));
}

let toastTimer = 0;
export function toast(text, seconds = 2.6) {
  let el = document.querySelector('.toast');
  if (!el) { el = h('div', { class: 'toast gone', role: 'status' }); document.getElementById('ui').append(el); }
  el.textContent = text;
  el.classList.remove('gone');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('gone'), seconds * 1000);
}

/** For screen readers: "Rivet plays a pair of sevens" */
export function announce(text) {
  const el = document.getElementById('announce');
  if (el) el.textContent = text;
}

/** A suit symbol coloured for the page: '<span class="suit s2">♥</span>' */
export const suitHtml = (suit) => `<span class="suit s${suit}">${'♣♦♥♠'[suit]}</span>`;
