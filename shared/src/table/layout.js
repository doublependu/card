// Where everything sits, in metres, with the table's centre at the origin and the carpet's surface at FELT_Y. You sit at visual place 0,
// on the near side (+z, towards the camera). Visual places go clockwise seen from above: place 1 is on your left.
//
// A game has 1-5 seats round a ring (a superellipse). Seat numbers are the rules' own (0 is always you, offline); `direction` says which
// way play goes round the table, so seat 1 sits on your left ('cw', as in bridge) or on your right ('ccw', as in the Chinese games).

/** The carpet's surface */
export const FELT_Y = 0.76;

// Card size: bridge size by default (57 × 89 mm), poker size (63.5 mm) for Solitaire. Live bindings: a game sets the size once at boot,
// before anything is built, and every module that imports these sees it.
export let CARD_W = 0.057;
export let CARD_H = 0.0889;
export const CARD_T = 0.0003;
export const CARD_SIZES = { bridge: 0.057, poker: 0.0635 };
export function setCardSize(kind = 'bridge') {
  CARD_W = CARD_SIZES[kind] ?? kind;
}

/**
 * Card ids: deck * 54 + face. A face is 0-51 for rank * 4 + suit (ranks 0-12 are 2 to A, suits 0-3 are ♣ ♦ ♥ ♠), 52 the black joker
 * and 53 the red joker. Instances in the deck view are physical cards, indexed by id.
 */
export const FACES = 54;
export const BLACK_JOKER = 52;
export const RED_JOKER = 53;
/** Texture layers: the 54 faces, then the two backs (deck 0 green, deck 1 red) */
export const BACK_LAYERS = [54, 55];
export const ATLAS_LAYERS = 56;
/** For code that only knows one back */
export const BACK_LAYER = BACK_LAYERS[0];
export const faceOf = (card) => card % FACES;
export const deckOf = (card) => Math.floor(card / FACES);
export const backLayerOf = (card) => BACK_LAYERS[deckOf(card) & 1];

/** The ring the seats sit round */
export const RING = { a: 0.6, b: 0.42, power: 2.4 };

/** A point on a ring's edge at parameter t (0-1, clockwise from place 0's spot), and the inward normal there */
export function edge(t, ring = RING) {
  const theta = t * Math.PI * 2;
  const s = Math.sin(theta), c = Math.cos(theta);
  const e = 2 / ring.power;
  const x = -ring.a * Math.sign(s) * Math.abs(s) ** e;
  const z = ring.b * Math.sign(c) * Math.abs(c) ** e;
  const p = ring.power;
  let nx = (Math.sign(x) * p * Math.abs(x / ring.a) ** (p - 1)) / ring.a;
  let nz = (Math.sign(z) * p * Math.abs(z / ring.b) ** (p - 1)) / ring.b;
  const len = Math.hypot(nx, nz) || 1;
  nx /= len; nz /= len;
  return { x, z, nx: -nx, nz: -nz };
}

// Places spaced evenly by length round a ring's edge
const SAMPLES = 720;
const tables = new WeakMap();
function lengthsFor(ring) {
  let lengths = tables.get(ring);
  if (lengths) return lengths;
  lengths = [0];
  let prev = edge(0, ring);
  for (let i = 1; i <= SAMPLES; i++) {
    const p = edge(i / SAMPLES, ring);
    lengths.push(lengths[i - 1] + Math.hypot(p.x - prev.x, p.z - prev.z));
    prev = p;
  }
  tables.set(ring, lengths);
  return lengths;
}
export const perimeter = (ring = RING) => lengthsFor(ring)[SAMPLES];

/** The ring parameter t at arc length l from place 0 */
export function tAtLength(l, ring = RING) {
  const lengths = lengthsFor(ring);
  const P = lengths[SAMPLES];
  const target = ((l % P) + P) % P;
  let lo = 0, hi = SAMPLES;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lengths[mid] < target) lo = mid; else hi = mid; }
  const f = (target - lengths[lo]) / Math.max(1e-9, lengths[hi] - lengths[lo]);
  return (lo + f) / SAMPLES;
}

/**
 * Where a visual place (0 = yours, then clockwise; may be fractional) of n sits. Three seats sit as a triangle, four at the compass points.
 * Returns the spot `inset` metres in from the edge, moved `side` metres along it (to the player's right is +), and the player's facing.
 */
export function placeSpot(place, n, inset = 0, side = 0, ring = RING) {
  // Spaced by angle rather than length, so four seats land on the compass points of a wide ring too
  const t = ((place / n) % 1 + 1) % 1;
  const e = edge(t, ring);
  const tx = -e.nz, tz = e.nx;
  return { x: e.x + e.nx * inset + tx * side, y: FELT_Y, z: e.z + e.nz * inset + tz * side, facing: Math.atan2(-e.nx, -e.nz), nx: e.nx, nz: e.nz };
}

/** Seats → visual places. `me` is the seat drawn nearest the camera (0 offline). */
export class Seating {
  /**
   * `at`: optional (seat, seating) → the seat's place round the ring as a ring parameter (0-1, 0 nearest the camera), for a game whose
   * seats aren't spaced evenly (Blackjack's arc at the near side, the dealer at the far end). Without it, places are evenly spaced.
   */
  constructor(n, { direction = 'cw', me = 0, ring = RING, at = null } = {}) {
    this.n = n;
    this.direction = direction;
    this.me = me;
    this.ring = ring;
    this.at = at;
  }

  /** The visual place of a seat: 0 nearest you, then clockwise seen from above */
  place(seat) {
    const d = (((seat - this.me) % this.n) + this.n) % this.n;
    return this.direction === 'cw' ? d : (this.n - d) % this.n;
  }

  /** A spot at a seat: see placeSpot */
  spot(seat, inset = 0, side = 0) {
    if (this.at) return placeSpot(this.at(seat, this), 1, inset, side, this.ring);
    return placeSpot(this.place(seat), this.n, inset, side, this.ring);
  }

  /** Each seat's place as a ring parameter, when the game places them (at); else null */
  ringPlaces() {
    return this.at ? Array.from({ length: this.n }, (_, s) => (((this.at(s, this) % 1) + 1) % 1)) : null;
  }

  /** Which way the seat sits from you on screen: 'bottom', 'left', 'top' or 'right' (for the name plates) */
  side(seat) {
    const s = this.spot(seat);
    if (this.place(seat) === 0) return 'bottom';
    if (Math.abs(s.x) > Math.abs(s.z) * 1.1) return s.x < 0 ? 'left' : 'right';
    return s.z < 0 ? 'top' : 'bottom';
  }
}

/** Height of the n-th card in a pile on the carpet */
export const pileY = (n) => FELT_Y + CARD_T * (n + 0.5) + 0.0002;
