// Card faces and the backs, drawn with Canvas2D, for reading rather than exact realism. Jumbo corner indices (the rank about a fifth of
// the card's height, the suit under it), the standard pip patterns moved inwards to make room, and original court cards: robot royalty
// with mirrored halves, like a traditional deck, drawn from shapes in code ("Man & Bot"). The jokers are robot jesters in the same style:
// the red one in full colour, the black one in black ink only, each with JOKER running down its index and a star under the word (large on
// the red, small on the black), so the two tell apart at index size by colour and by shape. A faint grey edge runs inside every face, so
// a white card doesn't melt into the cream carpet. The backs carry only the maize.live logo, drawn from its own path: deck 0's on a dark
// green field, deck 1's on a deep red one, as two-deck tables use two backs.
//
// Nothing is drawn when the module loads (the suit shapes are made at first use), so Node can import it.

import { RANKS } from './ids.js';

export const FONT = 'CardFont, "Overpass", system-ui, sans-serif';
/** The corner rank's height as a share of the card's height (jumbo index) */
export const INDEX_SHARE = 0.21;
/**
 * The big index (a small screen's faces, where the jumbo index would read under 12 px: Spider's ten columns on a phone): the rank at this
 * share of the card's height, with its suit beside it rather than under it, so both show in the strip a covered card leaves
 */
export const BIG_INDEX_SHARE = 0.3;

// Suit shapes in a 100 × 100 box, y down
const SUIT_PATHS = [
  // clubs: three lobes and a flared stem
  (p) => {
    p.moveTo(71, 28); p.arc(50, 28, 21, 0, Math.PI * 2);
    p.moveTo(48, 60); p.arc(27, 60, 21, 0, Math.PI * 2);
    p.moveTo(94, 60); p.arc(73, 60, 21, 0, Math.PI * 2);
    p.moveTo(50, 45); p.bezierCurveTo(52, 74, 57, 90, 68, 98); p.lineTo(32, 98); p.bezierCurveTo(43, 90, 48, 74, 50, 45); p.closePath();
  },
  // diamonds
  (p) => { p.moveTo(50, 2); p.quadraticCurveTo(68, 30, 90, 50); p.quadraticCurveTo(68, 70, 50, 98); p.quadraticCurveTo(32, 70, 10, 50); p.quadraticCurveTo(32, 30, 50, 2); p.closePath(); },
  // hearts
  (p) => {
    p.moveTo(50, 94); p.bezierCurveTo(22, 70, 3, 50, 3, 30); p.bezierCurveTo(3, 13, 15, 4, 29, 4); p.bezierCurveTo(40, 4, 47, 11, 50, 20);
    p.bezierCurveTo(53, 11, 60, 4, 71, 4); p.bezierCurveTo(85, 4, 97, 13, 97, 30); p.bezierCurveTo(97, 50, 78, 70, 50, 94); p.closePath();
  },
  // spades
  (p) => {
    p.moveTo(50, 3); p.bezierCurveTo(78, 32, 97, 47, 97, 64); p.bezierCurveTo(97, 78, 87, 87, 74, 87); p.bezierCurveTo(64, 87, 57, 82, 53, 74);
    p.bezierCurveTo(55, 86, 59, 93, 68, 98); p.lineTo(32, 98); p.bezierCurveTo(41, 93, 45, 86, 47, 74); p.bezierCurveTo(43, 82, 36, 87, 26, 87);
    p.bezierCurveTo(13, 87, 3, 78, 3, 64); p.bezierCurveTo(3, 47, 22, 32, 50, 3); p.closePath();
  }
];

let suitPaths = null;
const suitPath = (suit) => (suitPaths ??= SUIT_PATHS.map((make) => { const p = new Path2D(); make(p); return p; }))[suit];

export const COLORS = {
  two: ['#151515', '#c8202f', '#c8202f', '#151515'],
  four: ['#1f7a35', '#1f58b8', '#c8202f', '#151515']
};

/** One suit symbol centred at (x, y), `size` px tall, upside down if `flip` */
export function drawPip(ctx, suit, x, y, size, color, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.scale(size / 100, size / 100);
  ctx.translate(-50, -50);
  ctx.fillStyle = color;
  ctx.fill(suitPath(suit));
  ctx.restore();
}

// Pip layouts: [column (-1 left, 0 centre, 1 right), row 0-1 from the top]
const PIPS = {
  2: [[0, 0], [0, 1]],
  3: [[0, 0], [0, 0.5], [0, 1]],
  4: [[-1, 0], [1, 0], [-1, 1], [1, 1]],
  5: [[-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]],
  6: [[-1, 0], [1, 0], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  7: [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  8: [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [0, 0.75], [-1, 1], [1, 1]],
  9: [[-1, 0], [1, 0], [-1, 1 / 3], [1, 1 / 3], [0, 0.5], [-1, 2 / 3], [1, 2 / 3], [-1, 1], [1, 1]],
  10: [[-1, 0], [1, 0], [0, 1 / 6], [-1, 1 / 3], [1, 1 / 3], [-1, 2 / 3], [1, 2 / 3], [0, 5 / 6], [-1, 1], [1, 1]]
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The paper every face is printed on: warm white, a touch darker at the very edge, and the faint edge line */
function paper(ctx, w, h, white = false) {
  const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, h * 0.75);
  g.addColorStop(0, white ? '#ffffff' : '#fdfbf5');
  g.addColorStop(1, white ? '#f1efea' : '#efe9db');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  roundRect(ctx, w * 0.008, w * 0.008, w * 0.984, h - w * 0.016, w * 0.045);
  ctx.lineWidth = Math.max(1, w * 0.01);
  ctx.strokeStyle = 'rgba(95, 82, 60, .38)';
  ctx.stroke();
}

/** The face of `face` (0-51 rank * 4 + suit, 52 the black joker, 53 the red joker) on a w × h canvas */
export function drawFace(ctx, face, w, h, { fourColor = false, bigIndex = false } = {}) {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  if (face >= 52) {
    paper(ctx, w, h, face === 52);
    drawJoker(ctx, face === 53, w, h);
    ctx.restore();
    return;
  }
  paper(ctx, w, h);
  const rank = face >> 2, suit = face & 3;
  const color = (fourColor ? COLORS.four : COLORS.two)[suit];
  if (bigIndex) {
    drawBigIndex(ctx, rank, suit, w, h, color);
    ctx.restore();
    return;
  }
  // Jumbo corner indices: the rank at 21% of the card's height, the suit under it; the 10 condensed
  const label = rank === 8 ? '10' : RANKS[rank];
  const indexH = h * INDEX_SHARE;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    const cx = w * 0.135;
    const base = h * 0.19;
    ctx.font = `700 ${indexH}px ${FONT}`;
    ctx.save();
    ctx.translate(cx, base);
    ctx.scale(label === '10' ? 0.62 : label === 'Q' || label === 'K' ? 0.9 : 1, 1);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    drawPip(ctx, suit, cx, h * 0.265, w * 0.15, color);
    ctx.restore();
  }
  if (rank <= 8) drawPips(ctx, rank + 2, suit, w, h, color);
  else if (rank === 12) drawAce(ctx, suit, w, h, color);
  else drawCourt(ctx, rank, suit, w, h, color);
  ctx.restore();
}

/** The index only, large: the rank and its suit side by side across the top, again upside down at the bottom, one big suit between */
function drawBigIndex(ctx, rank, suit, w, h, color) {
  const label = rank === 8 ? '10' : RANKS[rank];
  const size = h * BIG_INDEX_SHARE;
  const squeeze = label === '10' ? 0.62 : label === 'Q' || label === 'K' ? 0.9 : 1;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${size}px ${FONT}`;
  const tw = ctx.measureText(label).width * squeeze;
  const pip = Math.min(size * 0.82, w - tw - w * 0.16);
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    const x = w * 0.05, base = h * 0.04 + size * 0.78;
    ctx.save();
    ctx.translate(x, base);
    ctx.scale(squeeze, 1);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    drawPip(ctx, suit, x + tw + w * 0.05 + pip / 2, base - size * 0.36, pip, color);
    ctx.restore();
  }
  drawPip(ctx, suit, w / 2, h / 2, w * 0.42, color);
}

function drawPips(ctx, n, suit, w, h, color) {
  const size = w * (n >= 9 ? 0.135 : 0.165);
  const top = h * (n >= 9 ? 0.18 : 0.2), bottom = h * (n >= 9 ? 0.82 : 0.8);
  for (const [col, row] of PIPS[n]) {
    const x = w / 2 + col * w * (n >= 9 ? 0.155 : 0.165);
    const y = top + row * (bottom - top);
    drawPip(ctx, suit, x, y, size, color, row > 0.5);
  }
}

function drawAce(ctx, suit, w, h, color) {
  const big = suit === 3 ? 0.5 : 0.36;
  if (suit === 3) {
    // The ace of spades gets a ring of fine lines, as decks traditionally decorate it
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 30, 30, .55)';
    ctx.lineWidth = Math.max(1, w * 0.006);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * (0.33 + i * 0.025), w * (0.33 + i * 0.025), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  drawPip(ctx, suit, w / 2, h / 2, w * big, color);
}

// Court cards: robot royalty. The top half is drawn, then turned round for the bottom, as a double-ended card is.
const GOLD = '#d8a521', GOLD_DARK = '#8f6a10', FACE = '#e9e1cd', LINE = '#2a2620';

function drawCourt(ctx, rank, suit, w, h, color) {
  const fx = w * 0.26, fy = h * 0.12, fw = w * 0.48, fh = h * 0.76;
  ctx.save();
  // Frame
  ctx.fillStyle = '#f6efde';
  ctx.fillRect(fx, fy, fw, fh);
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    ctx.beginPath();
    ctx.rect(fx, fy, fw, fh / 2);
    ctx.clip();
    drawRoyal(ctx, rank, suit, fx, fy, fw, fh / 2, color);
    ctx.restore();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, w * 0.012);
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = Math.max(1, w * 0.005);
  ctx.strokeRect(fx + w * 0.015, fy + w * 0.015, fw - w * 0.03, fh - w * 0.03);
  // The divide between the halves
  ctx.beginPath();
  ctx.moveTo(fx, h / 2);
  ctx.lineTo(fx + fw, h / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, w * 0.006);
  ctx.stroke();
  ctx.restore();
}

function drawRoyal(ctx, rank, suit, x, y, w, h, color) {
  const u = w / 100; // drawing units across the frame
  const cx = x + w / 2;
  const lw = Math.max(1, u * 0.9);
  ctx.lineJoin = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = LINE;
  // Background pattern: fine diagonal lattice in the suit colour
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = color;
  for (let i = -10; i < 20; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 9 * u, y);
    ctx.lineTo(x + i * 9 * u + h, y + h);
    ctx.stroke();
  }
  ctx.restore();
  // Shoulders and robe: a trapezoid in the suit colour with gold trim and rivets
  const sy = y + h * 0.66;
  ctx.beginPath();
  ctx.moveTo(cx - 40 * u, y + h + 2);
  ctx.lineTo(cx - 30 * u, sy);
  ctx.quadraticCurveTo(cx, sy - 10 * u, cx + 30 * u, sy);
  ctx.lineTo(cx + 40 * u, y + h + 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 30 * u, sy + 6 * u);
  ctx.quadraticCurveTo(cx, sy - 4 * u, cx + 30 * u, sy + 6 * u);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = lw * 2.2;
  ctx.stroke();
  ctx.lineWidth = lw;
  ctx.strokeStyle = LINE;
  ctx.fillStyle = GOLD;
  for (const k of [-20, -10, 0, 10, 20]) {
    ctx.beginPath();
    ctx.arc(cx + k * u, sy + 12 * u + Math.abs(k) * 0.05 * u, 1.8 * u, 0, Math.PI * 2);
    ctx.fill();
  }
  // Neck
  ctx.fillStyle = '#b8b2a2';
  ctx.fillRect(cx - 6 * u, sy - 12 * u, 12 * u, 8 * u);
  ctx.strokeRect(cx - 6 * u, sy - 12 * u, 12 * u, 8 * u);
  // Head: a rounded box
  const hw = 34 * u, hh = 26 * u, hx = cx - hw / 2, hy = sy - 12 * u - hh;
  roundRect(ctx, hx, hy, hw, hh, 5 * u);
  ctx.fillStyle = FACE;
  ctx.fill();
  ctx.stroke();
  // Eyes: two LEDs in the suit colour, with a highlight
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * 8 * u, hy + hh * 0.42, 4 * u, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + side * 8 * u - 1.3 * u, hy + hh * 0.42 - 1.3 * u, 1.2 * u, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
  // Mouth: a speaker grille
  ctx.beginPath();
  for (let i = -2; i <= 2; i++) {
    ctx.moveTo(cx + i * 3.2 * u, hy + hh * 0.7);
    ctx.lineTo(cx + i * 3.2 * u, hy + hh * 0.86);
  }
  ctx.stroke();
  // Headwear: a crown for the king, a tiara and antenna for the queen, a cap with a feather for the jack
  const top = hy;
  ctx.fillStyle = GOLD;
  if (rank === 11) {
    ctx.beginPath();
    ctx.moveTo(hx - 2 * u, top + 2 * u);
    const spikes = 5;
    for (let i = 0; i <= spikes; i++) {
      const px = hx - 2 * u + ((hw + 4 * u) * i) / spikes;
      ctx.lineTo(px, top - (i % 2 === 0 ? 16 : 8) * u);
      if (i < spikes) ctx.lineTo(px + ((hw + 4 * u) / spikes) / 2, top - 4 * u);
    }
    ctx.lineTo(hx + hw + 2 * u, top + 2 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.arc(cx + k * 11 * u, top - 3 * u, 2.2 * u, 0, Math.PI * 2); ctx.fill(); }
    // Sceptre on the right
    ctx.strokeStyle = GOLD_DARK;
    ctx.lineWidth = lw * 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + 26 * u, y + h);
    ctx.lineTo(cx + 34 * u, y + h * 0.18);
    ctx.stroke();
    ctx.lineWidth = lw;
    ctx.strokeStyle = LINE;
    drawPip(ctx, suit, cx + 34.5 * u, y + h * 0.14, 11 * u, color);
  } else if (rank === 10) {
    ctx.beginPath();
    ctx.moveTo(hx, top + 1 * u);
    ctx.quadraticCurveTo(cx, top - 12 * u, hx + hw, top + 1 * u);
    ctx.lineTo(hx + hw - 3 * u, top + 3 * u);
    ctx.quadraticCurveTo(cx, top - 6 * u, hx + 3 * u, top + 3 * u);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Antenna with a gem
    ctx.beginPath();
    ctx.moveTo(cx, top - 6 * u);
    ctx.lineTo(cx, top - 16 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, top - 18 * u, 3 * u, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    // A flower in the hand
    const fxp = cx - 28 * u, fyp = y + h * 0.42;
    ctx.strokeStyle = '#2f7d3b';
    ctx.lineWidth = lw * 1.6;
    ctx.beginPath();
    ctx.moveTo(fxp, fyp);
    ctx.lineTo(fxp + 4 * u, y + h);
    ctx.stroke();
    ctx.lineWidth = lw;
    ctx.strokeStyle = LINE;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(fxp + Math.cos(a) * 4 * u, fyp + Math.sin(a) * 4 * u, 3 * u, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(fxp, fyp, 2.4 * u, 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
  } else {
    // Jack: a flat cap with a feather
    ctx.beginPath();
    ctx.moveTo(hx - 4 * u, top + 3 * u);
    ctx.quadraticCurveTo(cx, top - 12 * u, hx + hw + 4 * u, top + 3 * u);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hx + hw - 2 * u, top - 2 * u);
    ctx.quadraticCurveTo(hx + hw + 14 * u, top - 18 * u, hx + hw + 4 * u, top - 26 * u);
    ctx.quadraticCurveTo(hx + hw + 2 * u, top - 12 * u, hx + hw - 2 * u, top - 2 * u);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.stroke();
    // A gear held up on the left
    const gx = cx - 30 * u, gy = y + h * 0.4, r = 7 * u;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 ? r : r * 1.3;
      ctx.lineTo(gx + Math.cos(a) * rr, gy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, gy, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#f6efde';
    ctx.fill();
    ctx.stroke();
  }
  // A small suit symbol in the frame's corner
  drawPip(ctx, suit, x + 10 * u, y + 10 * u, 11 * u, color);
}

// --- Jokers: robot jesters ---

// The red joker in full colour; the black joker in black ink only (its greys are tints of the same ink)
const JOKER_INKS = {
  red: { ink: '#c8202f', a: '#c8202f', b: '#1f6f78', c: GOLD, cDark: GOLD_DARK, face: FACE, metal: '#b8b2a2', line: LINE, eye: '#c8202f', cheek: 'rgba(200, 32, 47, .4)', ground: '#f6efde', rays: 'rgba(216, 165, 33, .16)', frame: '#c8202f', rule: GOLD },
  black: { ink: '#151515', a: '#151515', b: '#ffffff', c: '#8d8d8d', cDark: '#3a3a3a', face: '#ffffff', metal: '#cfcfcf', line: '#151515', eye: '#151515', cheek: 'rgba(21, 21, 21, .18)', ground: '#ffffff', rays: 'rgba(21, 21, 21, .07)', frame: '#151515', rule: '#151515' }
};

/** A five-pointed star centred at (x, y), `r` to its points */
export function starPath(ctx, x, y, r, inner = 0.45) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function drawJoker(ctx, red, w, h) {
  const c = red ? JOKER_INKS.red : JOKER_INKS.black;
  // The picture, between the two indices
  const fx = w * 0.235, fy = h * 0.055, fw = w * 0.53, fh = h * 0.89;
  ctx.save();
  roundRect(ctx, fx, fy, fw, fh, w * 0.03);
  ctx.fillStyle = c.ground;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const u = fw / 100;
  ctx.translate(fx, fy + (fh - 216 * u) / 2);
  ctx.scale(u, u);
  drawJester(ctx, c);
  ctx.restore();
  roundRect(ctx, fx, fy, fw, fh, w * 0.03);
  ctx.strokeStyle = c.frame;
  ctx.lineWidth = Math.max(1, w * 0.012);
  ctx.stroke();
  roundRect(ctx, fx + w * 0.016, fy + w * 0.016, fw - w * 0.032, fh - w * 0.032, w * 0.02);
  ctx.strokeStyle = c.rule;
  ctx.lineWidth = Math.max(1, w * 0.005);
  ctx.stroke();
  ctx.restore();
  // The indices: JOKER down the corner, a star under it, and the same turned round at the other end
  ctx.fillStyle = c.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    const cx = w * 0.118;
    ctx.font = `700 ${h * 0.108}px ${FONT}`;
    'JOKER'.split('').forEach((ch, k) => ctx.fillText(ch, cx, h * (0.105 + k * 0.087)));
    starPath(ctx, cx, h * 0.548, red ? w * 0.09 : w * 0.05);
    ctx.fill();
    ctx.restore();
  }
}

/** A limb: a thick line through points, outlined */
function limb(ctx, pts, width, fill, line) {
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineWidth = width + 2.4;
  ctx.strokeStyle = line;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = fill;
  ctx.stroke();
}

function dot(ctx, x, y, r, fill, line = null, lw = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (line) { ctx.lineWidth = lw; ctx.strokeStyle = line; ctx.stroke(); }
}

/** A jester's bell: a gold ball with a slit and a glint */
function bell(ctx, x, y, r, c) {
  dot(ctx, x, y, r, c.c, c.line, 1);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y + r * 0.35);
  ctx.lineTo(x + r * 0.55, y + r * 0.35);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = c.line;
  ctx.stroke();
  dot(ctx, x - r * 0.35, y - r * 0.35, r * 0.28, 'rgba(255, 255, 255, .85)');
}

/** The jester robot in a 100 × 216 box, y down: a three-pointed cap with bells, a boxy head, a ruff, a harlequin body, a marotte and juggled stars */
function drawJester(ctx, c) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Rays behind the figure, from the head
  ctx.fillStyle = c.rays;
  for (let i = 0; i < 18; i += 2) {
    const a0 = (i / 18) * Math.PI * 2, a1 = ((i + 1) / 18) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(50, 80);
    ctx.arc(50, 80, 240, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  // Confetti stars
  ctx.fillStyle = c.c;
  for (const [x, y, r] of [[12, 18, 3], [88, 22, 2.4], [8, 150, 2.6], [92, 160, 3], [20, 190, 2], [84, 196, 2.2]]) { starPath(ctx, x, y, r); ctx.fill(); }
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = c.line;
  // A shadow to stand on
  ctx.beginPath();
  ctx.ellipse(50, 208, 30, 3.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40, 30, 20, .14)';
  ctx.fill();
  // Legs, jointed, one in each colour, ending in curled shoes with bells
  for (const s of [-1, 1]) {
    limb(ctx, [[50 + s * 8, 158], [50 + s * 12, 180], [50 + s * 10, 199]], 7, s < 0 ? c.b : c.a, c.line);
    dot(ctx, 50 + s * 12, 180, 3.6, c.metal, c.line, 1.1);
    ctx.beginPath();
    ctx.moveTo(50 + s * 5, 197);
    ctx.lineTo(50 + s * 16, 197);
    ctx.quadraticCurveTo(50 + s * 28, 199, 50 + s * 32, 189);
    ctx.quadraticCurveTo(50 + s * 31, 206, 50 + s * 16, 206);
    ctx.lineTo(50 + s * 5, 206);
    ctx.closePath();
    ctx.fillStyle = s < 0 ? c.a : c.b;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.stroke();
    bell(ctx, 50 + s * 32, 186.5, 2.8, c);
  }
  // The marotte, held up on the left: a stick with a small jester's head
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = c.cDark;
  ctx.beginPath();
  ctx.moveTo(15, 128);
  ctx.lineTo(15, 88);
  ctx.stroke();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = c.line;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(15 + s * 2, 80);
    ctx.quadraticCurveTo(15 + s * 9, 72, 15 + s * 10, 66);
    ctx.quadraticCurveTo(15 + s * 6, 74, 15 + s * 6, 82);
    ctx.closePath();
    ctx.fillStyle = s < 0 ? c.a : c.b;
    ctx.fill();
    ctx.stroke();
    bell(ctx, 15 + s * 10, 64.5, 2.2, c);
  }
  dot(ctx, 15, 84, 6, c.face, c.line, 1.1);
  dot(ctx, 12.8, 83, 1.1, c.line);
  dot(ctx, 17.2, 83, 1.1, c.line);
  ctx.beginPath();
  ctx.arc(15, 85.5, 2.4, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // Juggled stars, over the right hand
  ctx.lineWidth = 1;
  for (const [x, y, r] of [[89, 100, 4.2], [94, 85, 3.8], [85, 72, 3.4]]) {
    starPath(ctx, x, y, r);
    ctx.fillStyle = c.c;
    ctx.fill();
    ctx.stroke();
  }
  // The body: a harlequin check in the two colours, with gold pompoms and a belt
  const torso = () => { ctx.beginPath(); ctx.moveTo(31, 112); ctx.lineTo(69, 112); ctx.lineTo(64, 160); ctx.lineTo(36, 160); ctx.closePath(); };
  torso();
  ctx.fillStyle = c.a;
  ctx.fill();
  ctx.save();
  torso();
  ctx.clip();
  ctx.fillStyle = c.b;
  for (let j = -1; j < 5; j++) {
    for (let i = -1; i < 7; i++) {
      const x = 26 + i * 12, y = 112 + j * 16;
      ctx.beginPath();
      ctx.moveTo(x, y - 8); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 8); ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  torso();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = c.line;
  ctx.stroke();
  ctx.fillStyle = c.c;
  ctx.fillRect(36, 152, 28, 6);
  ctx.strokeRect(36, 152, 28, 6);
  dot(ctx, 50, 155, 2, c.cDark);
  for (const y of [122, 133, 144]) dot(ctx, 50, y, 2.6, c.c, c.line, 1);
  // Arms: jointed, the left raised to the marotte, the right juggling
  limb(ctx, [[31, 118], [18, 134], [15, 118]], 6, c.metal, c.line);
  limb(ctx, [[69, 118], [84, 134], [88, 116]], 6, c.metal, c.line);
  for (const [x, y] of [[31, 118], [69, 118]]) dot(ctx, x, y, 5, c.c, c.line, 1.1);
  for (const [x, y] of [[18, 134], [84, 134]]) dot(ctx, x, y, 3.4, c.metal, c.line, 1.1);
  for (const [x, y] of [[15, 116], [88, 114]]) dot(ctx, x, y, 3.8, c.face, c.line, 1.1);
  // Neck and ruff
  ctx.fillStyle = c.metal;
  ctx.fillRect(45, 96, 10, 7);
  ctx.strokeRect(45, 96, 10, 7);
  ctx.beginPath();
  ctx.moveTo(37, 100);
  ctx.lineTo(63, 100);
  for (let k = 0; k <= 8; k++) ctx.lineTo(78 - k * 7, k % 2 ? 105 : 115);
  ctx.closePath();
  ctx.fillStyle = c.face;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = c.a;
  for (let k = 1; k < 8; k += 2) {
    ctx.beginPath();
    ctx.moveTo(78 - k * 7, 105);
    ctx.lineTo(78 - (k - 1) * 7, 115);
    ctx.lineTo(78 - (k + 1) * 7, 115);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Head: a rounded box with bolts for ears, diamond LED eyes, cheeks and a grinning grille
  roundRect(ctx, 32, 66, 36, 32, 6);
  ctx.fillStyle = c.face;
  ctx.fill();
  ctx.stroke();
  for (const s of [-1, 1]) {
    dot(ctx, 50 + s * 19.5, 82, 3, c.metal, c.line, 1.1);
    const ex = 50 + s * 8.5, ey = 78;
    ctx.beginPath();
    ctx.moveTo(ex, ey - 5.5); ctx.lineTo(ex + 4.2, ey); ctx.lineTo(ex, ey + 5.5); ctx.lineTo(ex - 4.2, ey);
    ctx.closePath();
    ctx.fillStyle = c.eye;
    ctx.fill();
    ctx.stroke();
    dot(ctx, ex - 1.2, ey - 1.8, 1.1, '#fff');
    dot(ctx, 50 + s * 13, 88.5, 2.8, c.cheek);
  }
  ctx.beginPath();
  ctx.moveTo(40, 87);
  ctx.quadraticCurveTo(50, 99, 60, 87);
  ctx.quadraticCurveTo(50, 92.5, 40, 87);
  ctx.closePath();
  ctx.fillStyle = c.line;
  ctx.fill();
  ctx.beginPath();
  for (const x of [45, 50, 55]) { ctx.moveTo(x, 90); ctx.lineTo(x, 93.5); }
  ctx.lineWidth = 1;
  ctx.strokeStyle = c.face;
  ctx.stroke();
  // The cap: three floppy points, red, teal and gold (ink, white and grey on the black joker), a bell on each, and a riveted band
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = c.line;
  const lobes = [
    { fill: c.a, path: () => { ctx.moveTo(32, 62); ctx.quadraticCurveTo(17, 28, 8.5, 51); ctx.quadraticCurveTo(21, 41, 45, 60); }, tip: [8.5, 53.5] },
    { fill: c.c, path: () => { ctx.moveTo(68, 62); ctx.quadraticCurveTo(83, 28, 91.5, 51); ctx.quadraticCurveTo(79, 41, 55, 60); }, tip: [91.5, 53.5] },
    { fill: c.b, path: () => { ctx.moveTo(39, 61); ctx.quadraticCurveTo(39, 22, 58, 9); ctx.quadraticCurveTo(50, 30, 61, 61); }, tip: [59.5, 8] }
  ];
  for (const l of lobes) {
    ctx.beginPath();
    l.path();
    ctx.closePath();
    ctx.fillStyle = l.fill;
    ctx.fill();
    ctx.stroke();
  }
  for (const l of lobes) bell(ctx, l.tip[0], l.tip[1], 3.6, c);
  roundRect(ctx, 29, 58, 42, 9, 3);
  ctx.fillStyle = c.c;
  ctx.fill();
  ctx.stroke();
  for (const x of [35, 43, 50, 57, 65]) dot(ctx, x, 62.5, 1.3, c.cDark);
}

// --- The backs ---

// The maize.live favicon: a rounded square, an M, a dot (viewBox 0 0 64 64)
let logoM = null;
const LOGO_INKS = {
  green: { plate: '#06190b', edge: 'rgba(92, 185, 71, .55)', m: '#5cb947', dot: '#ffd23f' },
  red: { plate: '#2a0407', edge: 'rgba(255, 210, 63, .55)', m: '#f1d9a2', dot: '#ffd23f' }
};

export function drawLogo(ctx, x, y, size, { plate = true, inks = 'green' } = {}) {
  const k = LOGO_INKS[inks] ?? LOGO_INKS.green;
  logoM ??= new Path2D('M4 60V4H22L32 18 42 4H60V60H48V16H36V36H28V16H16V60Z');
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 64, size / 64);
  if (plate) {
    roundRect(ctx, 0, 0, 64, 64, 10);
    ctx.fillStyle = k.plate;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = k.edge;
    ctx.stroke();
  }
  ctx.fillStyle = k.m;
  ctx.fill(logoM);
  ctx.beginPath();
  ctx.arc(40, 48, 7, 0, Math.PI * 2);
  ctx.fillStyle = k.dot;
  ctx.fill();
  ctx.restore();
}

// The two backs: the house green with gold and green kernels, and a deep red with gold and cream ones
const BACKS = [
  { field: '#06190b', glow: '6, 25, 11', kernels: ['rgba(255, 210, 63, .16)', 'rgba(92, 185, 71, .14)'], rule: 'rgba(255, 210, 63, .5)', logo: 'green' },
  { field: '#4d060c', glow: '58, 4, 9', kernels: ['rgba(255, 210, 63, .2)', 'rgba(255, 236, 205, .12)'], rule: 'rgba(255, 210, 63, .6)', logo: 'red' }
];

/** A back: a white border round a field of maize kernels, and the logo in the middle, 60% of the card's width. `variant` 0 green, 1 red. */
export function drawBack(ctx, w, h, variant = 0) {
  const b = BACKS[variant] ?? BACKS[0];
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#f4f0e4';
  ctx.fillRect(0, 0, w, h);
  const m = w * 0.05;
  roundRect(ctx, m, m, w - 2 * m, h - 2 * m, w * 0.035);
  ctx.fillStyle = b.field;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // A lattice of maize kernels
  const step = w * 0.072;
  for (let row = 0, y = m; y < h; row++, y += step * 0.86) {
    for (let x = m + (row % 2 ? step / 2 : 0); x < w; x += step) {
      ctx.beginPath();
      ctx.ellipse(x, y, step * 0.3, step * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = (row + Math.round(x / step)) % 3 === 0 ? b.kernels[0] : b.kernels[1];
      ctx.fill();
    }
  }
  // A soft glow behind the logo
  const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.55);
  glow.addColorStop(0, `rgba(${b.glow}, .95)`);
  glow.addColorStop(1, `rgba(${b.glow}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  // A thin gold rule inside the field
  roundRect(ctx, m * 1.7, m * 1.7, w - 3.4 * m, h - 3.4 * m, w * 0.025);
  ctx.lineWidth = Math.max(1, w * 0.006);
  ctx.strokeStyle = b.rule;
  ctx.stroke();
  drawLogo(ctx, w / 2, h / 2, w * 0.6, { inks: b.logo });
  ctx.restore();
}
