// The table every game draws on: the carpet and its ring of pillows, the lights, one deck view for all the cards (up to 108), blob shadows
// on Low, trails and sparks for the shows, your hand, the seats' name plates, and the poses and moves for each play area. The games tell
// it what happened; it never decides anything.
//
// Play areas, as poses (all face the camera, so you can read them):
//   stack     a squared pile at a spot (the deck, the stock, a foundation)
//   fan       an opponent's hand: a small fan of backs at their seat
//   play      a seat's play, in a row in front of them (the climbing games' pile)
//   trick     a seat's card in the middle, towards them (the trick games)
//   centre    a row across the middle (a kitty, landlord cards)

import { Vector3, Quaternion, MathUtils } from 'three';
import { CardAtlas } from '../cards/atlas.js';
import { DeckView, faceDown, faceUp } from '../cards/deck-view.js';
import { shuffleShow, SHUFFLE_GROUP, SHOWS } from '../cards/shuffle.js';
import { stageFrame } from '../cards/choreo.js';
import { Trails } from '../cards/trails.js';
import { Sparks } from '../cards/sparks.js';
import { buildCarpet } from './carpet.js';
import { Pillows } from './pillows.js';
import { Blobs } from './blobs.js';
import { addLights } from '../render/lights.js';
import { FELT_Y, CARD_W, CARD_H, Seating, pileY, RING, backLayerOf } from './layout.js';
import { finish, resume, ease } from '../render/anim.js';
import { Hand } from '../hand/hand.js';
import { Plates } from '../ui/plates.js';
import { loadSettings } from '../save.js';

const v3 = (x, y, z) => new Vector3(x, y, z);
const tmp = new Vector3();

export class Table {
  /**
   * options: { count (instances: 52, 54 or 108), seats (1-5; 0 for none), reserve (the cards a hand usually holds, so the camera
   * leaves room for it from the start), direction ('cw'|'ccw'), palette, ring, deckSpot {x,z},
   * sortKeys, columns, columnKey, pitch(aspect) → radians, fitPoints(table) → [Vector3] (what the camera frames), labelsRoot, uiRoot,
   * sound(name, at) }
   */
  constructor(stage, quality, options) {
    this.stage = stage;
    this.quality = quality;
    this.options = options;
    const settings = loadSettings();
    this.count = options.count ?? 52;
    const maxAniso = stage.renderer.capabilities.getMaxAnisotropy?.() ?? 4;
    this.atlas = new CardAtlas({ size: quality.cardSize, fourColor: settings.fourColor, anisotropy: Math.min(8, maxAniso), request: () => stage.request(1) });
    this.atlas.ensure([54, 55]);
    this.deck = new DeckView(stage, this.atlas, quality, this.count);
    this.carpet = buildCarpet(quality);
    this.ring = options.ring ?? RING;
    this.bandFn = options.band ?? null;
    this.pillows = new Pillows(stage, quality, { places: options.seats ?? 4, palette: options.palette ?? 'poker', ring: this.ring, closed: options.closed ?? false });
    this.lights = addLights(stage, quality);
    stage.scene.add(this.carpet.mesh, this.pillows.group, this.deck.mesh);
    if (quality.shadows === 0) {
      this.blobs = new Blobs(stage, { deck: this.deck, pillows: this.pillows });
      stage.scene.add(this.blobs.mesh);
    }
    if (quality.trails > 0) {
      this.trails = new Trails(stage, this.deck, quality.trails);
      stage.scene.add(this.trails.mesh);
    }
    if (quality.sparks) {
      this.sparks = new Sparks(stage);
      stage.scene.add(this.sparks.mesh);
    }
    this.sound = options.sound ?? (() => {});
    this.deckSpot = options.deckSpot ?? { x: 0, z: 0 };
    this.seating = new Seating(Math.max(1, options.seats ?? 4), { direction: options.direction ?? 'cw', ring: this.ring });
    this.hand = new Hand(stage, this.deck, options.uiRoot, { columns: options.columns, sortKeys: options.sortKeys, columnKey: options.columnKey });
    this.plates = new Plates(options.labelsRoot, stage, this.seating, { hand: this.hand, ui: options.uiRoot });
    // The camera frames the table above your hand: size the band for a typical hand from the start, and refit if it moves (a hand
    // that grows to a second row), gliding rather than jumping
    if (options.reserve) this.hand.reserveCount = options.reserve;
    this.lastBand = null;
    this.hand.onLayout = () => {
      this.plates.place();
      this.onBand?.();
      const top = this.hand.bandTop();
      if (this.lastBand !== null && Math.abs(top - this.lastBand) > 12 && this.stage.frames > 0) this.stage.setLayout(this.stage.layout, 0.6);
      this.lastBand = top;
    };
    this.fans = new Map(); // seat → cards held face down there
    this.handCount = 0;
    this.shuffling = false;
    this.pitch = options.pitch ?? ((aspect) => MathUtils.degToRad(MathUtils.lerp(54, 66, MathUtils.clamp((1.25 - aspect) / 0.75, 0, 1))));
    this.applyLayout();
    this.reset();
  }

  /** A different number of seats (Crazy Eights' 2-5 players): the plates, the pillows and the camera follow */
  setSeats(n, { direction = this.seating.direction } = {}) {
    this.plates.hideAll();
    this.seating.n = n;
    this.seating.direction = direction;
    this.plates.els.forEach((el) => el.remove());
    this.plates = new Plates(this.options.labelsRoot, this.stage, this.seating, { hand: this.hand, ui: this.options.uiRoot });
    if (this.pillows.places !== n) this.rebuildPillows(n);
    this.applyLayout();
  }

  /** The pillow ring for n places (its arrangement is fixed when it's built) */
  rebuildPillows(n) {
    const old = this.pillows;
    this.stage.scene.remove(old.group);
    old.group.traverse((o) => { o.geometry?.dispose(); });
    old.meshes?.[0]?.material?.dispose?.();
    this.pillows = new Pillows(this.stage, this.quality, { places: n, palette: this.options.palette ?? 'poker', ring: this.ring, closed: old.closed && n === 0 });
    this.stage.scene.add(this.pillows.group);
    if (this.blobs) {
      this.blobs.pillows = this.pillows;
      this.blobs.pillowsDirty = true;
      this.pillows.onChange = () => { this.blobs.pillowsDirty = true; };
    }
    this.stage.shadowsDirty = true;
    this.stage.request(2);
  }

  /** The camera's fit: every seat's fan and play spot and the middle, inside the screen above your hand (and below the plates' band) */
  applyLayout() {
    const table = this;
    this.stage.setLayout({
      points: () => table.fitPoints(),
      pitch: (aspect) => table.pitch(aspect),
      fov: (aspect) => MathUtils.lerp(40, 50, MathUtils.clamp((1.25 - aspect) / 0.75, 0, 1)),
      band: () => table.band(),
      target: { x: 0, y: FELT_Y, z: 0 },
      ring: this.ring
    });
  }

  /** A game's own band for the camera ((stage) → { xMax, yMin, yMax } in NDC), for a table with no hand or plates; null for the usual */
  setBand(fn) {
    this.bandFn = fn;
    this.applyLayout();
  }

  /** Room (px) the camera leaves under the plates' band on an upright phone, for a game's own label there (a score badge); 0 for none */
  setReserveTop(px) {
    if ((this.reserveTop ?? 0) === px) return;
    this.reserveTop = px;
    this.applyLayout();
  }

  /** A new ring for the seats and pillows (Solitaire hugs its cards); rebuilt only when it changes by more than `threshold` */
  setRing(ring, { threshold = 0.03 } = {}) {
    const was = this.ring;
    if (was && Math.abs(was.a - ring.a) < threshold && Math.abs(was.b - ring.b) < threshold && (was.power ?? 0) === (ring.power ?? 0)) return false;
    this.ring = ring;
    this.seating.ring = ring;
    this.rebuildPillows(this.pillows.places);
    return true;
  }

  band() {
    if (this.bandFn) return this.bandFn(this.stage);
    const stage = this.stage;
    this.hand.ensureLayout();
    const top = this.hand.bandTop();
    const yMin = Math.min(0.2, 1 - (2 * (top - 12)) / stage.height);
    const portrait = stage.height > stage.width * 1.05;
    // Upright phones: below the plates' band across the top
    const yMax = portrait ? Math.min(0.8, 1 - (2 * (this.plates.band.bottom + 10 + (this.reserveTop ?? 0))) / stage.height) : 0.86;
    return { xMax: portrait ? 0.94 : 0.9, yMin, yMax };
  }

  fitPoints() {
    if (this.options.fitPoints) return this.options.fitPoints(this);
    return this.defaultFitPoints();
  }

  /** Every seat's fan and play spot and the middle (on an upright phone, the play spots only); a game's fitPoints may start from it */
  defaultFitPoints() {
    const pts = [v3(0, FELT_Y, 0)];
    // On an upright phone the other seats' plates are in the band across the top, so their fans may run off the sides: the play area
    // fills the width instead
    const portrait = this.stage.height > this.stage.width * 1.05;
    const spot = this.options.deckSpot;
    if (spot) pts.push(v3(spot.x - CARD_W, FELT_Y, spot.z), v3(-spot.x + CARD_W, FELT_Y, spot.z));
    for (let s = 0; s < this.seating.n; s++) {
      if (s === this.seating.me) { const p = this.playSpot(s); pts.push(v3(p.x, FELT_Y, p.z + CARD_H * 0.6)); continue; }
      if (portrait) {
        const p = this.playSpot(s);
        pts.push(v3(p.x, FELT_Y, p.z));
        continue;
      }
      // The fan's outer edge (it lies at inset 0.06, half a card deep either way)
      const f = this.seating.spot(s, 0.06 - CARD_H * 0.5);
      const side = 0.09;
      const tx = -f.nz, tz = f.nx;
      pts.push(v3(f.x + tx * side, FELT_Y, f.z + tz * side), v3(f.x - tx * side, FELT_Y, f.z - tz * side));
      const p = this.playSpot(s);
      pts.push(v3(p.x, FELT_Y, p.z));
    }
    return pts;
  }

  // --- poses ---

  /** The n-th card of a squared pile at `spot` ({ x, z }), face down unless `up` */
  stackPose(n, { spot = this.deckSpot, up = false, yaw = 0 } = {}) {
    return { pos: v3(spot.x, pileY(n), spot.z), quat: up ? faceUp(yaw) : faceDown(yaw), scale: 1, bend: 0, peel: 0 };
  }

  /** An opponent's k-th card of `count`, face down in a small fan at their seat */
  fanPose(seat, k, count, { up = false } = {}) {
    const s = this.seating.spot(seat, 0.04);
    const spread = Math.min(0.16, count * 0.0075);
    const u = count > 1 ? k / (count - 1) - 0.5 : 0;
    const tx = -s.nz, tz = s.nx;
    const yaw = s.facing + u * 0.5;
    const along = u * spread;
    const out = Math.abs(u) * Math.abs(u) * 0.02;
    return {
      pos: v3(s.x + tx * along - s.nx * out, pileY(k), s.z + tz * along - s.nz * out),
      quat: up ? faceUp(yaw + Math.PI) : faceDown(yaw), scale: 0.86, bend: 0, peel: 0
    };
  }

  /** Where a seat's plays land: in front of them, towards the middle */
  playSpot(seat) {
    // On an upright phone the plays gather round the middle, so the camera can come in close enough to read them
    if (this.stage.height > this.stage.width * 1.05) {
      const e = this.seating.spot(seat, 0);
      const k = this.options.portraitPlayShare ?? 0.36;
      return { ...e, x: e.x * k, z: e.z * k * (seat === this.seating.me ? 0.85 : 1) };
    }
    const inset = this.options.playInset ?? 0.2;
    const s = this.seating.spot(seat, seat === this.seating.me ? inset * 0.85 : inset);
    return s;
  }

  /** The k-th card of a play of `count` in front of a seat: a row across, facing you, overlapped so each index shows */
  playPose(seat, k, count, { raise = 0, gap = 0.024, scale = 1 } = {}) {
    const s = this.playSpot(seat);
    const x = s.x + (k - (count - 1) / 2) * gap * scale;
    return { pos: v3(x, pileY(k) + raise, s.z), quat: faceUp(0), scale, bend: 0, peel: 0 };
  }

  /** A seat's card in a trick: a little towards them from the middle */
  trickPose(seat, k = 0, count = 1, { inset = null } = {}) {
    const s = this.seating.spot(seat, inset ?? (this.options.trickInset ?? 0.27));
    const x = s.x + (k - (count - 1) / 2) * 0.022;
    return { pos: v3(x, pileY(k + 1), s.z), quat: faceUp(0), scale: 1, bend: 0, peel: 0 };
  }

  /** A row across the middle (the kitty, the landlord's cards) */
  centrePose(k, count, { z = 0, up = true, gap = CARD_W * 1.08 } = {}) {
    const x = (k - (count - 1) / 2) * gap;
    return { pos: v3(x, pileY(k), z), quat: up ? faceUp(0) : faceDown(0), scale: 1, bend: 0, peel: 0 };
  }

  // --- moves ---

  /** Every card squared face down on the deck spot; cards past `cards` hidden */
  reset(cards = null) {
    const use = new Set(cards ?? Array.from({ length: this.count }, (_, i) => i));
    this.hand.set([]);
    this.fans.clear();
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const on = use.has(i);
      this.deck.set(i, { ...this.stackPose(on ? n++ : 0), layer: backLayerOf(i), glow: 0, edge: 0, dim: 0, mark: 0, visible: on });
    }
    this.stage.shadowsDirty = true;
  }

  /** Shows a card's face (0-53) on its instance, or its back for null */
  setFace(card, face) {
    this.deck.setFace(card, face);
  }

  /** The shuffle show before a hand, as the Shuffle setting says. Tap to skip (skipShuffle). */
  async shuffle(cards, rng, { show: force = null } = {}) {
    const settings = loadSettings();
    let mode = settings.shuffle;
    if (this.quality.shuffle === 'quick' && mode === 'full') mode = 'quick';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && mode === 'full') mode = 'quick';
    this.handCount++;
    const forced = new URLSearchParams(location.search).get('shuffle');
    const show = SHOWS.includes(force) ? force : SHOWS.includes(forced) ? forced : this.handCount === 1 ? 'pack'
      : this.handCount % 3 === 0 ? ['wash', 'strip', 'helix'][(this.handCount / 3 - 1) % 3] : 'riffle';
    this.hand.set([]);
    this.fans.clear();
    for (const c of cards) this.deck.set(c, { layer: backLayerOf(c), glow: 0, dim: 0, mark: 0, visible: true });
    this.shuffling = true;
    if (mode === 'quick') this.sound('riffle', 0.4);
    const home = this.stage.homePose?.();
    const fx = {
      trails: (on) => this.trails?.set(on),
      snap: (at, strength = 1) => {
        if (this.quality.ripple) this.carpet.ripple?.(at.x, at.z, strength);
        this.sparks?.burst(at, Math.round(40 * strength));
        this.sound('snap');
      },
      sound: (name, at = 0) => this.sound(name, at),
      glint: (x, strength) => this.deck.uniforms.uGlint?.value.set(x, strength)
    };
    try {
      return await shuffleShow(this.deck, cards, { mode, show, rng, quality: this.quality, stage: home ? stageFrame(home) : null, fx, spot: this.deckSpot });
    } finally {
      this.shuffling = false;
      resume(SHUFFLE_GROUP);
    }
  }

  skipShuffle() {
    if (this.shuffling) finish(SHUFFLE_GROUP);
    finish('deal');
    setTimeout(() => resume('deal'), 0);
  }

  /**
   * Deals cards to seats: `order` is [[seat, card], …] in dealing order. Your cards fly into your hand (face shown), the others' to
   * their fans. Low over the carpet, about `gap` seconds apart. faces: card → face for your cards (offline, all known).
   */
  async deal(order, { gap = 0.05, mine = null } = {}) {
    const me = this.seating.me;
    const myCards = order.filter(([s]) => s === me).map(([, c]) => c);
    const flights = [];
    let k = 0;
    this.trails?.set(true, { width: 0.005 });
    const counts = new Map();
    for (const [seat] of order) counts.set(seat, (counts.get(seat) ?? 0) + 1);
    const placed = new Map();
    for (const [seat, card] of order) {
      const delay = k++ * gap;
      if (seat === me) continue;
      const n = placed.get(seat) ?? (this.fans.get(seat)?.length ?? 0);
      placed.set(seat, n + 1);
      const total = (this.fans.get(seat)?.length ?? 0) + counts.get(seat);
      if (!this.fans.has(seat)) this.fans.set(seat, []);
      this.fans.get(seat).push(card);
      flights.push(this.deck.move(card, this.fanPose(seat, n, total), { duration: 0.32, delay, lift: 0.015, easing: ease.out, group: 'deal', spin: 0.6 }));
    }
    if (myCards.length) {
      for (const c of myCards) this.deck.setFace(c, mine ? mine(c) : c % 54);
      const myGap = (order.length * gap) / Math.max(1, myCards.length);
      flights.push(this.hand.add(myCards, { stagger: myGap, duration: 0.36 }));
    }
    let n = 0;
    for (const seat of this.fans.keys()) for (const _ of this.fans.get(seat)) n++;
    await Promise.all(flights);
    this.trails?.set(false);
    for (const seat of this.fans.keys()) this.layFan(seat, { snap: true });
  }

  /** Lays a seat's fan again for the cards it holds now (after cards leave or arrive) */
  layFan(seat, { snap = false } = {}) {
    const cards = this.fans.get(seat) ?? [];
    return Promise.all(cards.map((c, k) => (snap ? Promise.resolve(this.deck.set(c, this.fanPose(seat, k, cards.length)))
      : this.deck.move(c, this.fanPose(seat, k, cards.length), { duration: 0.22, lift: 0.005, group: 'cards' }))));
  }

  /** Gives a seat cards into its fan (drawn from the stock) or your hand, flying from where they are */
  async give(seat, cards, { face = (c) => c % 54, stagger = 0.08 } = {}) {
    if (seat === this.seating.me) {
      for (const c of cards) this.deck.setFace(c, face(c));
      await this.hand.add(cards, { stagger });
      return;
    }
    const fan = this.fans.get(seat) ?? [];
    this.fans.set(seat, fan);
    const before = fan.length;
    fan.push(...cards);
    await Promise.all(cards.map((c, k) => this.deck.move(c, this.fanPose(seat, before + k, fan.length), { duration: 0.32, delay: k * stagger, lift: 0.02, group: 'cards' })));
    await this.layFan(seat);
  }

  /**
   * Plays cards from a seat (your hand or their fan) to poses: an array, one per card, or a function (k, count) → pose. Faces are shown
   * on the way. Resolves on arrival.
   */
  async play(seat, cards, poses, { face = (c) => c % 54, duration = 0.34, stagger = 0.04, lift = 0.05 } = {}) {
    const me = seat === this.seating.me;
    if (me) this.hand.remove(cards);
    else {
      const fan = this.fans.get(seat) ?? [];
      this.fans.set(seat, fan.filter((c) => !cards.includes(c)));
    }
    for (const c of cards) this.deck.setFace(c, face(c));
    const list = typeof poses === 'function' ? cards.map((_, k) => poses(k, cards.length)) : poses;
    this.sound('play');
    const moves = cards.map((c, k) => this.deck.move(c, list[k], { duration, delay: k * stagger, lift, easing: ease.out, group: 'cards' }));
    if (!me) moves.push(this.layFan(seat));
    await Promise.all(moves);
    this.stage.shadowsDirty = true;
  }

  /** Moves cards (already on the table) to poses: e.g. a trick sliding to its winner */
  async move(cards, poses, { duration = 0.4, stagger = 0.02, lift = 0.02, flip = null } = {}) {
    const list = typeof poses === 'function' ? cards.map((_, k) => poses(k, cards.length)) : poses;
    if (flip === 'down') for (const c of cards) this.deck.setFace(c, null);
    await Promise.all(cards.map((c, k) => this.deck.move(c, list[k], { duration, delay: k * stagger, lift, group: 'cards' })));
    this.stage.shadowsDirty = true;
  }

  /** Glows table cards (hint, the play to beat); [] clears those given before */
  glow(cards, amount = 0.6) {
    for (const c of this.glowing ?? []) if (!this.hand.cards.includes(c)) this.deck.set(c, { glow: 0 });
    this.glowing = cards.slice();
    for (const c of cards) this.deck.set(c, { glow: amount });
  }

  // --- the screen ---

  /** A world point on the screen, in CSS px */
  project(p) {
    tmp.set(p.x, p.y ?? FELT_Y, p.z).project(this.stage.camera);
    return { x: (tmp.x * 0.5 + 0.5) * this.stage.width, y: (-tmp.y * 0.5 + 0.5) * this.stage.height, behind: tmp.z > 1 };
  }

  /** A card on the table as a screen rectangle (its corners' bounding box), for taps and the play scripts */
  cardRect(card) {
    const p = this.deck.pose(card);
    const hw = (CARD_W / 2) * p.scale, hh = (CARD_H / 2) * p.scale;
    const q = p.quat;
    const xs = [], ys = [];
    for (const [a, b] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
      tmp.set(a, 0, b).applyQuaternion(q).add(p.pos).project(this.stage.camera);
      xs.push((tmp.x * 0.5 + 0.5) * this.stage.width);
      ys.push((-tmp.y * 0.5 + 0.5) * this.stage.height);
    }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }

  /** The topmost of `cards` under a screen point (CSS px), or null: for tapping cards on the table (dummy, the stock) */
  cardAt(x, y, cards) {
    let best = null, bestY = -Infinity;
    for (const c of cards) {
      const r = this.cardRect(c);
      if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2) {
        const top = this.deck.pose(c).pos.y;
        if (top > bestY) { bestY = top; best = c; }
      }
    }
    return best;
  }
}

export { v3, faceUp, faceDown, pileY, Quaternion };
