// Where everything lies, from the screen's size: seven columns with the stock, the waste and four foundations in a row above them, seen
// almost straight down. Pure (no DOM, no camera): the view (view.js) turns it into the camera's framing and the cards' poses, and the
// tests check it at every viewport.
//
// The screen first: bands are kept clear for the corner buttons and the score at the top (an upright phone) or the sides (landscape,
// where the buttons stack down the right), and for the buttons at the bottom of an upright phone. The table fills the rest. When the
// width is what limits (an upright phone), the table reaches further down, so long columns have room; when the height limits, a column
// that grows too long closes up its spacing instead (spacing(), below), so no card ever runs off the screen.

import { CARD_W, CARD_H } from '@card/shared/table/layout.js';

/** Between columns, as a share of a card's width */
export const GAP = 0.12;
/** Between the top row and the columns, as a share of a card's height */
export const ROW_GAP = 0.22;
/** How far down each card in a column sits from the one under it, as a share of a card's height: face down, face up (the rank and suit
 * show), and the least each may close up to */
export const DOWN_GAP = 0.13, UP_GAP = 0.3, MIN_DOWN = 0.05, MIN_UP = 0.19;
/** Draw 3: the waste's top three cards fan out to the right by this share of a card's width */
export const FAN = 0.3;
/** The least depth the table shows, in card heights: the top row and enough column for an ordinary game at full spacing */
export const MIN_DEPTH = 5;

/** The bands kept clear of cards, in CSS px */
export function reserves({ width, height, safe = {} }) {
  const portrait = height > width * 1.05;
  // As style.css arranges the buttons: an upright phone has them across the top and bottom, anything else down the sides
  const upright = height >= width && width <= 600;
  const t = safe.t ?? 0, b = safe.b ?? 0, side = Math.max(safe.l ?? 0, safe.r ?? 0);
  return upright
    ? { portrait, upright, top: 62 + t, bottom: 80 + b, side: 6 + side }
    : { portrait, upright, top: 10 + t, bottom: 10 + b, side: 92 + side };
}

/**
 * The layout for a screen: { portrait, pitch (radians), fov (degrees), band (clip space, for the camera's fit), region (world x0..x1,
 * z0..z1, the area the camera frames), stock, waste, found[4], cols[7] (the centre of each pile's first card), colTop (z of each
 * column's first card), bottom (the lowest z a card's edge may reach), scale (estimated CSS px per metre), cardPx (a card's height on
 * screen) }.
 */
export function computeLayout({ width, height, safe = {} }) {
  const W = CARD_W, H = CARD_H;
  const r = reserves({ width, height, safe });
  const pitchDeg = r.portrait ? 87 : 84;
  const pitch = (pitchDeg * Math.PI) / 180;
  const sin = Math.sin(pitch);
  const bw = Math.max(50, width - 2 * r.side), bh = Math.max(50, height - r.top - r.bottom);
  const P = W * (1 + GAP);
  const RW = 6 * P + W;
  const minD = MIN_DEPTH * H;
  // CSS px per metre, near enough (the camera is close to straight down, so the table is close to a flat map)
  const byWidth = bw / RW, byHeight = bh / (minD * sin);
  const scale = Math.min(byWidth, byHeight);
  const D = byWidth < byHeight ? bh / (scale * sin) : minD;
  const x0 = -RW / 2, z0 = -D / 2;
  const colX = (i) => x0 + W / 2 + i * P;
  const topZ = z0 + H / 2;
  const tabZ = z0 + H * (1 + ROW_GAP) + H / 2;
  const band = {
    xMax: 1 - (2 * r.side) / width,
    yMax: 1 - (2 * r.top) / height,
    yMin: -1 + (2 * r.bottom) / height
  };
  return {
    portrait: r.portrait, reserves: r, pitch, fov: 30, band, scale, cardPx: scale * H,
    region: { x0, x1: -x0, z0, z1: -z0 },
    stock: { x: colX(0), z: topZ },
    waste: { x: colX(1), z: topZ, dx: FAN * W },
    found: [3, 4, 5, 6].map((i) => ({ x: colX(i), z: topZ })),
    cols: Array.from({ length: 7 }, (_, i) => ({ x: colX(i), z: tabZ })),
    colTop: tabZ,
    bottom: -z0
  };
}

/**
 * The spacing for a column of `down` face-down cards under `up` face-up ones, starting at z `top`, that keeps its last card's edge above
 * `bottom`: { down, up } in metres. Face-down cards close up first, then face-up ones down to the least that shows the rank and suit, then
 * both further if it must.
 */
export function spacing(down, up, top, bottom) {
  const H = CARD_H;
  const room = bottom - top - H / 2;
  const need = (d, u) => down * d + Math.max(0, up - 1) * u;
  let d = DOWN_GAP * H, u = UP_GAP * H;
  if (need(d, u) <= room) return { down: d, up: u };
  d = Math.max(MIN_DOWN * H, down ? (room - Math.max(0, up - 1) * u) / down : d);
  if (need(d, u) <= room) return { down: d, up: u };
  d = MIN_DOWN * H;
  u = up > 1 ? Math.max(MIN_UP * H, (room - down * d) / (up - 1)) : u;
  if (need(d, u) <= room) return { down: d, up: u };
  // Squeezed past the least: both shrink alike (an extreme column on a very short screen)
  const k = Math.max(0.05, room / need(d, u));
  return { down: d * k, up: u * k };
}

/** The world points the camera must frame: the region's corners */
export const framePoints = (L) => [[L.region.x0, L.region.z0], [L.region.x1, L.region.z0], [L.region.x0, L.region.z1], [L.region.x1, L.region.z1]];

/** The pillows' ring: just outside the region, so they frame the cards without lying under them */
export const ringFor = (L) => ({ a: L.region.x1 + 0.03, b: L.region.z1 + 0.03, power: 4 });
