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
import { stageFrame, Layers, footprintsOverlap } from '../cards/choreo.js';
import { Trails } from '../cards/trails.js';
import { Sparks } from '../cards/sparks.js';
import { buildCarpet } from './carpet.js';
import { Pillows } from './pillows.js';
import { Blobs } from './blobs.js';
import { addLights } from '../render/lights.js';
import { FELT_Y, CARD_W, CARD_H, CARD_T, Seating, pileY, RING, backLayerOf } from './layout.js';
import { finish, resume, ease, tween } from '../render/anim.js';
import { Hand } from '../hand/hand.js';
import { Plates } from '../ui/plates.js';
import { loadSettings } from '../save.js';

const v3 = (x, y, z) => new Vector3(x, y, z);
const tmp = new Vector3();
const UP_V = new Vector3(0, 1, 0);
const LEN = new Vector3();
/** A card's turn about the vertical (its length's direction on the carpet) */
const yawOf = (q) => { const z = LEN.set(0, 0, 1).applyQuaternion(q); return Math.atan2(z.x, z.z); };
/** Each pose's place in the order cards land in it: the lowest first (ties: as given) */
const landingRanks = (list) => {
  const order = list.map((_, k) => k).sort((a, b) => list[a].pos.y - list[b].pos.y || a - b);
  const rank = new Array(list.length);
  order.forEach((k, r) => { rank[k] = r; });
  return rank;
};
const span01 = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const smoothstep = (t) => t * t * (3 - 2 * t);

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
    // Called when the table shows something new (a deal, a play, a turn-over or a glow done): Pip looks for his spot again
    this.cardsChanged = new Set();
    this.pillows = new Pillows(stage, quality, { places: options.seats ?? 4, palette: options.palette ?? 'poker', ring: this.ring, closed: options.closed ?? false, at: options.seatAt ? atPlaces(options.seats ?? 4, options.seatAt) : null });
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
    this.seating = new Seating(Math.max(1, options.seats ?? 4), { direction: options.direction ?? 'cw', ring: this.ring, at: options.seatAt ?? null });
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
    this.handSeat = 0; // the seat whose cards go to your hand (-1: none, watching a room)
    this.handCount = 0;
    this.shuffling = false;
    this.pitch = options.pitch ?? ((aspect) => MathUtils.degToRad(MathUtils.lerp(54, 66, MathUtils.clamp((1.25 - aspect) / 0.75, 0, 1))));
    this.applyLayout();
    this.reset();
  }

  /**
   * A different number of seats (Crazy Eights' 2-5 players), or another seat at the bottom (in a room, yours): the plates, the pillows and
   * the camera follow. `hand`: the seat whose cards go to your hand (-1 for a page watching a room, whose seats all hold fans).
   */
  setSeats(n, { direction = this.seating.direction, me = this.seating.me, hand = me } = {}) {
    this.plates.hideAll();
    this.seating.n = n;
    this.seating.direction = direction;
    this.seating.me = me;
    this.handSeat = hand;
    this.plates.els.forEach((el) => el.remove());
    this.plates = new Plates(this.options.labelsRoot, this.stage, this.seating, { hand: this.hand, ui: this.options.uiRoot });
    if (this.pillows.places !== n || (this.seating.at && JSON.stringify(this.pillows.at) !== JSON.stringify(this.seating.ringPlaces()))) this.rebuildPillows(n);
    this.applyLayout();
  }

  /** The pillow ring for n places (its arrangement is fixed when it's built) */
  rebuildPillows(n) {
    const old = this.pillows;
    this.stage.scene.remove(old.group);
    old.group.traverse((o) => { o.geometry?.dispose(); });
    old.meshes?.[0]?.material?.dispose?.();
    this.pillows = new Pillows(this.stage, this.quality, { places: n, palette: this.options.palette ?? 'poker', ring: this.ring, closed: old.closed && n === 0, at: this.seating.ringPlaces() });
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
      if (s === this.seating.me && s === this.handSeat) { const p = this.playSpot(s); pts.push(v3(p.x, FELT_Y, p.z + CARD_H * 0.6)); continue; }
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
    this.changed();
  }

  /**
   * Two cards change places, unseen: a stand-in (a hidden card a page knows by another card's id) and the card now named. Both lie face
   * down where this page can't tell one card from another, so each instance takes the other's pose, and the fans and your hand swap ids.
   */
  swapCards(a, b) {
    if (a === b) return;
    const deck = this.deck;
    const grab = (i) => {
      const p = deck.pose(i);
      const out = { pos: p.pos.clone(), quat: p.quat.clone() };
      for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'mark', 'glow', 'edge', 'dim']) out[k] = p[k];
      // Each keeps its own back (stand-ins come from the same pack, so it looks the same)
      if (out.layer >= 54) delete out.layer;
      return out;
    };
    const pa = grab(a), pb = grab(b);
    deck.stop(a);
    deck.stop(b);
    deck.set(a, pb);
    deck.set(b, pa);
    for (const fan of this.fans.values()) for (let k = 0; k < fan.length; k++) fan[k] = fan[k] === a ? b : fan[k] === b ? a : fan[k];
    this.hand.swapIds?.(a, b);
  }

  /** The table shows something new */
  changed() {
    this.cardsChanged?.forEach((fn) => fn());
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
   * Deals cards to seats: `order` is [[seat, card], …] in dealing order, off the top of the deck. Your cards fly into your hand (face
   * shown), the others' to their fans. Low over the carpet, about `gap` seconds apart, each leaving the deck in its turn and staying
   * above it until it's clear (deck.move's `leave`), with a whole turn of spin. faces: card → face for your cards (offline, all known).
   */
  async deal(order, { gap = 0.05, mine = null } = {}) {
    const me = this.handSeat;
    const myCards = order.filter(([s]) => s === me).map(([, c]) => c);
    const myDelays = [];
    order.forEach(([s], k) => { if (s === me) myDelays.push(k * gap); });
    const flights = [];
    let k = 0;
    this.trails?.set(true, { width: 0.005 });
    const counts = new Map(), before = new Map();
    for (const [seat] of order) { counts.set(seat, (counts.get(seat) ?? 0) + 1); before.set(seat, this.fans.get(seat)?.length ?? 0); }
    const placed = new Map();
    for (const [seat, card] of order) {
      const delay = k++ * gap;
      if (seat === me) continue;
      const n = placed.get(seat) ?? before.get(seat);
      placed.set(seat, n + 1);
      // Where it lies once the whole deal is in, so the fan needn't move when it's done
      const total = before.get(seat) + counts.get(seat);
      if (!this.fans.has(seat)) this.fans.set(seat, []);
      this.fans.get(seat).push(card);
      flights.push(this.deck.move(card, this.fanPose(seat, n, total), { duration: 0.32, delay, lift: 0.015, easing: ease.out, group: 'deal', spin: 1, leave: true }));
    }
    if (myCards.length) {
      for (const c of myCards) this.deck.setFace(c, mine ? mine(c) : c % 54);
      flights.push(this.hand.add(myCards, { delays: myDelays, duration: 0.36, leave: true }));
    }
    // Your hand has its new shape now (the cards are on their way to it): Pip moves off it before they land
    this.changed();
    await Promise.all(flights);
    this.trails?.set(false);
    for (const seat of this.fans.keys()) this.layFan(seat, { snap: true });
    this.changed();
  }

  /**
   * Lays a seat's fan again for the cards it holds now (after cards leave or arrive). They slide flat, each at its height in the fan, so
   * none rises through the cards above it (`lift` raises them all alike when nothing lies on the fan).
   */
  layFan(seat, { snap = false, lift = 0 } = {}) {
    const cards = this.fans.get(seat) ?? [];
    return Promise.all(cards.map((c, k) => (snap ? Promise.resolve(this.deck.set(c, this.fanPose(seat, k, cards.length)))
      : this.deck.move(c, this.fanPose(seat, k, cards.length), { duration: 0.22, lift, group: 'cards' }))));
  }

  /** Gives a seat cards into its fan (drawn from the stock) or your hand, flying from where they are */
  async give(seat, cards, { face = (c) => c % 54, stagger = 0.08 } = {}) {
    if (seat === this.handSeat) {
      for (const c of cards) this.deck.setFace(c, face(c));
      const flight = this.hand.add(cards, { stagger });
      this.changed();
      await flight;
      this.changed();
      return;
    }
    const fan = this.fans.get(seat) ?? [];
    this.fans.set(seat, fan);
    const before = fan.length;
    fan.push(...cards);
    await Promise.all(cards.map((c, k) => this.deck.move(c, this.fanPose(seat, before + k, fan.length), { duration: 0.32, delay: k * stagger, lift: 0.02, group: 'cards' })));
    await this.layFan(seat);
    this.changed();
  }

  /**
   * Plays cards from a seat (your hand or their fan) to poses: an array, one per card, or a function (k, count) → pose. Faces are shown
   * on the way. Each card ends exactly in its pose, and they land in the order the poses' heights say (the lowest first), so a row's
   * corners all show; none passes through another on the way. Resolves on arrival.
   */
  async play(seat, cards, poses, { face = (c) => c % 54, duration = 0.34, stagger = 0.04, lift = 0.05 } = {}) {
    const list = typeof poses === 'function' ? cards.map((_, k) => poses(k, cards.length)) : poses;
    const fan = seat === this.handSeat ? null : this.fans.get(seat) ?? [];
    const fromFan = fan ? cards.filter((c) => fan.includes(c)) : [];
    const loose = cards.filter((c) => !fromFan.includes(c));
    if (seat === this.handSeat) this.hand.remove(cards);
    this.sound('play');
    const moves = [];
    if (fromFan.length) moves.push(this.playFromFan(seat, fromFan, fromFan.map((c) => list[cards.indexOf(c)]), { face, duration, lift }));
    // From your hand (or anywhere but a fan): one at a time, each landing on the ones below it
    if (loose.length) {
      for (const c of loose) this.deck.setFace(c, face(c));
      const rank = landingRanks(loose.map((c) => list[cards.indexOf(c)]));
      moves.push(...loose.map((c, k) => this.deck.move(c, list[cards.indexOf(c)], { duration, delay: rank[k] * stagger, lift, easing: ease.out, group: 'cards', leave: !!fan, clear: 0.012 })));
    }
    await Promise.all(moves);
    this.stage.shadowsDirty = true;
    this.changed();
  }

  /**
   * Cards from a seat's fan (face down, each lying on the one before) to poses. One card comes off the fan's top and stays above it
   * until it's clear. Several leave as one packet, as a real hand puts them down: it lifts off, turns over in the air as one block, so
   * the card on top of it lands lowest, and spreads into the poses (playPacket). So the packet holds them in the order they land, the
   * first on top.
   *
   * A card can change places unseen only with one that shows the same back. With one pack, every back is the same: before the packet
   * lifts off the fan's top, the leaving cards change places with the top cards, the first to land on top. Two packs (Guandan, Tractor)
   * show two backs, so a leaving card may lie under one that stays: then they're pulled out, the first to land first, each sliding out
   * from under the fan and rising to just under the ones pulled out before, which wait above. A single card that a card of the other back
   * lies on slides out the same way, then flies.
   */
  async playFromFan(seat, cards, list, { face, duration, lift }) {
    const deck = this.deck;
    const fan = this.fans.get(seat);
    const landing = landingRanks(list).map((r, k) => [r, k]).sort((a, b) => a[0] - b[0]).map(([, k]) => cards[k]);
    const poseOf = new Map(cards.map((c, k) => [c, list[k]]));
    const oneBack = new Set(fan.map((c) => deck.pose(c).layer)).size <= 1;
    const leaving = new Set(cards);
    let pull = false;
    if (cards.length === 1) {
      this.fromTop(fan, cards);
      pull = this.covered(fan, cards[0]);
    } else if (oneBack) {
      this.placeInFan(fan, new Map(landing.map((c, k) => [c, fan.length - 1 - k])));
    } else pull = true;
    this.fans.set(seat, fan.filter((c) => !leaving.has(c)));
    if (pull) {
      const spot = this.pullPose(seat, cards);
      const top = pileY(0) + 0.02 + landing.length * CARD_T;
      let rest = fan.slice();
      for (const [k, c] of landing.entries()) {
        const slide = Math.max(0.03, duration * (cards.length > 1 ? 0.22 : 0.45));
        await this.slideOut(rest, [c], spot, { duration: slide });
        rest = rest.filter((o) => o !== c);
        // Up to just under the ones pulled out before, done before the next one has slid in under it
        if (cards.length > 1) {
          const up = deck.move(c, { ...spot, pos: v3(spot.pos.x, top - k * CARD_T, spot.pos.z) }, { duration: slide * 0.85, lift: 0, easing: ease.out, group: 'cards' });
          if (k === landing.length - 1) await up;
        }
      }
    }
    for (const c of cards) deck.setFace(c, face(c));
    const moves = [this.layFan(seat)];
    if (cards.length === 1) moves.push(deck.move(cards[0], list[0], { duration, lift, easing: ease.out, group: 'cards', leave: true, clear: 0.012 }));
    else moves.push(this.playPacket(landing, landing.map((c) => poseOf.get(c)), { duration, lift }));
    await Promise.all(moves);
    // Exactly in their poses (the spread ends there to within rounding)
    for (const c of cards) deck.set(c, poseOf.get(c));
  }

  /**
   * Cards from the top of a fan (or pulled out of it) to poses, as a real hand plays them: the packet lifts off (all alike) and heads
   * that way, turns over in the air as one block, and spreads into the poses, each card staying above the ones it lay on while they
   * overlap (spreadFlat). Each card that left higher lands lower, as a packet turned over does: `cards` top first, in the order they
   * land.
   */
  async playPacket(cards, list, { duration = 0.34, lift = 0.05, group = 'cards' } = {}) {
    const deck = this.deck;
    const start = cards.map((c) => deck.pose(c).pos.clone());
    const mean = (ps) => ps.reduce((m, p) => m.add(p), v3(0, 0, 0)).multiplyScalar(1 / ps.length);
    const c0 = mean(start), c1 = mean(list.map((p) => p.pos));
    const step = v3((c1.x - c0.x) * 0.35, lift, (c1.z - c0.z) * 0.35);
    for (const c of cards) deck.set(c, { bend: 0, peel: 0 });
    await tween(duration * 0.35, (k) => cards.forEach((c, j) => deck.set(c, { pos: tmp.copy(start[j]).addScaledVector(step, k) })), { easing: ease.out, group });
    const axis = v3(c1.z - c0.z, 0, -(c1.x - c0.x));
    if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
    await this.turnBlock(cards, { pivot: mean(cards.map((c) => deck.pose(c).pos.clone())), axis: axis.normalize(), duration: duration * 0.4, group });
    await this.spreadFlat(cards.map((c, j) => ({ i: c, to: list[j] })), { duration: duration * 0.7, group });
  }

  /** Is card c, in a fan, under a card above it there? */
  covered(fan, c) {
    const k = fan.indexOf(c);
    const a = this.deck.pose(c);
    return fan.slice(k + 1).some((o) => {
      const b = this.deck.pose(o);
      return footprintsOverlap(a.pos.x, a.pos.z, yawOf(a.quat), a.scale ?? 1, b.pos.x, b.pos.z, yawOf(b.quat), b.scale ?? 1);
    });
  }

  /**
   * Puts cards at places in a fan (`wanted`: card → index), unseen: each card goes only to a place that shows the same back as it, and
   * the other cards fill the places left, each back's in their order. `fan` changes in place.
   */
  placeInFan(fan, wanted) {
    const deck = this.deck;
    const poses = fan.map((c) => { const p = deck.pose(c); return { pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale }; });
    const layerAt = fan.map((c) => deck.pose(c).layer);
    const next = fan.map(() => null);
    for (const [c, k] of wanted) next[k] = c;
    for (const layer of new Set(layerAt)) {
      const free = [...fan.keys()].filter((k) => layerAt[k] === layer && next[k] === null);
      fan.filter((c) => !wanted.has(c) && deck.pose(c).layer === layer).forEach((c, j) => { next[free[j]] = c; });
    }
    const moved = [];
    next.forEach((c, k) => { if (fan[k] !== c) { deck.set(c, poses[k]); moved.push(c); } });
    fan.splice(0, fan.length, ...next);
    if (moved.length) deck.onSwap?.(...moved); // (for the tests' crossing checker: the cards jumped, they didn't pass)
  }

  /**
   * Where cards pulled out of a seat's fan lie, squared: in front of it towards the middle, just clear of it, face down and sideways, so
   * they stay clear of the seat's play spot too
   */
  pullPose(seat, cards) {
    const s = this.seating.spot(seat, 0.04);
    const tx = -s.nz, tz = s.nx;
    const along = cards.reduce((sum, c) => { const p = this.deck.pose(c).pos; return sum + (p.x - s.x) * tx + (p.z - s.z) * tz; }, 0) / cards.length;
    // Clear of the fan's cards (scale 0.86, turned up to a quarter radian) by 6 mm
    const reach = 0.86 * (CARD_H / 2 + (CARD_W / 2) * 0.25) + 0.86 * (CARD_W / 2) + 0.006;
    return { pos: v3(s.x + tx * along + s.nx * reach, pileY(0), s.z + tz * along + s.nz * reach), quat: faceDown(s.facing + Math.PI / 2), scale: 0.86 };
  }

  /**
   * Slides `cards` from a fan out from under it, flat, to `to`, each staying under the cards it lay under (and on those it lay on) while
   * they overlap, the fan's other cards standing still (choreo.js's Layers)
   */
  slideOut(fan, cards, to, { duration = 0.16, group = 'cards' } = {}) {
    const deck = this.deck;
    const moving = new Set(cards);
    const still = fan.filter((c) => !moving.has(c)).map((c) => { const p = deck.pose(c); return { i: c, x: p.pos.x, z: p.pos.z, yaw: yawOf(p.quat), scale: p.scale ?? 1, y: p.pos.y }; });
    const from = cards.map((c) => { const p = deck.pose(c); return { i: c, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale ?? 1 }; });
    const ids = [...still.map((c) => [c.i, c.y]), ...from.map((c) => [c.i, c.pos.y])].sort((a, b) => a[1] - b[1]).map(([i]) => i);
    const rank = new Map(ids.map((i, k) => [i, k]));
    const layers = new Layers(ids);
    const now = new Map();
    for (const c of from) deck.set(c.i, { bend: 0, peel: 0 });
    return tween(duration, (k) => {
      for (const c of still) now.set(c.i, { ...c, rank: rank.get(c.i) });
      for (const c of from) {
        const q = (now.get(c.i)?.quat ?? new Quaternion()).slerpQuaternions(c.quat, to.quat, k);
        const scale = c.scale + ((to.scale ?? c.scale) - c.scale) * k;
        now.set(c.i, { x: c.pos.x + (to.pos.x - c.pos.x) * k, z: c.pos.z + (to.pos.z - c.pos.z) * k, yaw: yawOf(q), scale, y: c.pos.y + (to.pos.y - c.pos.y) * k, rank: rank.get(c.i), quat: q });
      }
      layers.resolve(now);
      for (const c of from) { const n = now.get(c.i); deck.set(c.i, { pos: tmp.set(n.x, n.y, n.z), quat: n.quat, scale: n.scale }); }
    }, { easing: ease.inOut, group });
  }

  /**
   * Moves cards lying on the table into a pile somewhere else as one block, so none passes through another (a trick to its winner,
   * plays cleared away, the discards turned into a new stock): each rises straight up to a height of its own, above every card lying
   * near where they are and where they go (in the order they lay); they slide together into a squared block over where they're going;
   * the block turns over as one when `flip` is 'down' and they're face up; and they settle into `poses` (an array, or (k, count) →
   * pose), lowest first in the block's order. If they all show the same back, cards[k] then ends in the k-th pose (they look alike);
   * otherwise which card ends where is the block's business, so use it for piles of backs.
   */
  async collect(cards, poses, { duration = 0.4, flip = null, group = 'cards' } = {}) {
    if (!cards.length) return;
    const list = typeof poses === 'function' ? cards.map((_, k) => poses(k, cards.length)) : poses;
    const deck = this.deck;
    const moving = new Set(cards);
    for (const c of cards) deck.set(c, { bend: 0, peel: 0, glow: 0 });
    const at = cards.map((c) => { const p = deck.pose(c); return { c, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale ?? 1, up: UP_V.clone().applyQuaternion(p.quat).y > 0 }; });
    const targets = list.slice().sort((a, b) => a.pos.y - b.pos.y);
    const cx = targets.reduce((s, t) => s + t.pos.x, 0) / targets.length, cz = targets.reduce((s, t) => s + t.pos.z, 0) / targets.length;
    // Clear of every other card on the carpet near the way (a box round where they are and where they go)
    const xs = [...at.map((a) => a.pos.x), cx], zs = [...at.map((a) => a.pos.z), cz];
    const box = { x0: Math.min(...xs) - CARD_H, x1: Math.max(...xs) + CARD_H, z0: Math.min(...zs) - CARD_H, z1: Math.max(...zs) + CARD_H };
    let high = Math.max(...at.map((a) => a.pos.y), targets[0].pos.y);
    for (let i = 0; i < deck.count; i++) {
      const p = deck.pose(i);
      if (moving.has(i) || !p.visible || p.pos.y > FELT_Y + 0.12) continue;
      if (p.pos.x >= box.x0 && p.pos.x <= box.x1 && p.pos.z >= box.z0 && p.pos.z <= box.z1) high = Math.max(high, p.pos.y);
    }
    const up = at.filter((a) => a.up).length * 2 > at.length;
    const block = at.slice().sort((a, b) => a.pos.y - b.pos.y);
    const base = high + 0.003;
    const q = new Quaternion(), flat = up ? faceUp(0) : faceDown(0);
    // 1. Up to their heights, then across into a block over the pile
    await tween(duration * 0.6, (k, t) => {
      const rise = smoothstep(span01(t, 0, 0.35)), across = smoothstep(span01(t, 0.25, 1));
      block.forEach((a, j) => {
        const y = MathUtils.lerp(a.pos.y, base + j * CARD_T, rise);
        q.slerpQuaternions(a.quat, flat, across);
        deck.set(a.c, { pos: tmp.set(MathUtils.lerp(a.pos.x, cx, across), y, MathUtils.lerp(a.pos.z, cz, across)), quat: q, scale: MathUtils.lerp(a.scale, 1, across) });
      });
    }, { easing: ease.linear, group });
    // 2. Over as one block (the bottom card ends on top), then showing backs
    let order = block.map((a) => a.c);
    if (flip === 'down' && up) {
      await this.turnBlock(order, { pivot: v3(cx, base + (order.length * CARD_T) / 2, cz), axis: v3(0, 0, 1), duration: duration * 0.4, lift: 0.004, group });
      order = order.slice().reverse();
    }
    if (flip === 'down') for (const c of cards) deck.setFace(c, null);
    // 3. Down into the poses: the k-th card of the block from the bottom into the k-th lowest pose
    const from = order.map((c) => { const p = deck.pose(c); return { c, pos: p.pos.clone(), quat: p.quat.clone() }; });
    await tween(duration * 0.5, (k) => {
      from.forEach((f, j) => {
        const to = targets[j];
        q.slerpQuaternions(f.quat, to.quat ?? f.quat, k);
        deck.set(f.c, { pos: tmp.lerpVectors(f.pos, to.pos, k), quat: q, scale: MathUtils.lerp(1, to.scale ?? 1, k) });
      });
    }, { easing: ease.inOut, group });
    // Cards that show the same back look the same: each then takes its own pose (cards[k] into the k-th pose given), so a game drawing
    // from the pile moves the card it means from where it lies
    if (new Set(cards.map((c) => deck.pose(c).layer)).size === 1) {
      cards.forEach((c, k) => deck.set(c, list[k]));
      deck.onSwap?.(...cards);
    }
    this.stage.shadowsDirty = true;
    this.changed();
  }

  /**
   * Turns cards over as one rigid block: half a turn about the line through `pivot` along `axis` (the right-hand rule picks the way),
   * raised `lift` at the middle and never lower than it started, unbent. A block can't pass through itself, so its cards stay apart.
   */
  turnBlock(ids, { pivot, axis, angle = Math.PI, duration = 0.3, lift = 0, group = 'cards' }) {
    const start = ids.map((i) => { const p = this.deck.pose(i); return { i, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale }; });
    const lowest = (list) => Math.min(...list.map((c) => c.pos.y - this.deck.drop(c.quat, c.scale, 0, 0, 0)));
    const low0 = lowest(start);
    const turn = new Quaternion();
    const now = start.map((c) => ({ ...c, pos: new Vector3(), quat: new Quaternion() }));
    for (const c of start) this.deck.set(c.i, { bend: 0, peel: 0 });
    return tween(duration, (k, t) => {
      turn.setFromAxisAngle(axis, angle * k);
      now.forEach((c, n) => {
        c.pos.copy(start[n].pos).sub(pivot).applyQuaternion(turn).add(pivot);
        c.quat.copy(start[n].quat).premultiply(turn);
      });
      const raise = Math.max(0, low0 - lowest(now)) + Math.sin(Math.PI * t) * lift;
      for (const c of now) this.deck.set(c.i, { pos: tmp.copy(c.pos).setY(c.pos.y + raise), quat: c.quat });
    }, { group });
  }

  /**
   * Slides lying cards to where they lie next (`items`: { i, to: { pos, quat, scale } }, every pose flat), each staying above the ones
   * it started above for as long as they overlap (choreo.js's Layers), so none slides through another; they settle to their heights as
   * they come clear, and change places, where their poses ask, only while they don't overlap.
   */
  spreadFlat(items, { duration = 0.28, group = 'cards' } = {}) {
    const from = items.map(({ i, to }) => { const p = this.deck.pose(i); return { i, to, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale }; });
    const layers = new Layers([...from].sort((a, b) => a.pos.y - b.pos.y).map((c) => c.i));
    // Heading for the order their poses' heights say (the order they start in, when the packet was put in order before it lifted)
    const rank = new Map([...from].sort((a, b) => a.to.pos.y - b.to.pos.y).map((c, k) => [c.i, k]));
    const cards = new Map();
    return tween(duration, (k) => {
      for (const c of from) {
        const toScale = c.to.scale ?? c.scale;
        const q = (cards.get(c.i)?.quat ?? new Quaternion()).slerpQuaternions(c.quat, c.to.quat, k);
        cards.set(c.i, { x: c.pos.x + (c.to.pos.x - c.pos.x) * k, z: c.pos.z + (c.to.pos.z - c.pos.z) * k, yaw: yawOf(q), scale: c.scale + (toScale - c.scale) * k, y: c.pos.y + (c.to.pos.y - c.pos.y) * k, rank: rank.get(c.i), quat: q });
      }
      layers.resolve(cards);
      for (const [i, c] of cards) this.deck.set(i, { pos: tmp.set(c.x, c.y, c.z), quat: c.quat, scale: c.scale });
    }, { easing: ease.out, group });
  }

  /**
   * Cards about to leave a fan (face down, each lying on the one before) come off its top: a card lower down changes places with the
   * topmost card still staying that shows the same thing (the same back), which looks the same, so it never comes out through the cards
   * above it.
   * `fan`: the seat's cards, bottom first (changed in place).
   */
  fromTop(fan, leaving) {
    const going = new Set(leaving);
    for (const c of leaving) {
      const k = fan.indexOf(c);
      if (k < 0) continue;
      const layer = this.deck.pose(c).layer;
      let top = -1;
      for (let j = fan.length - 1; j > k; j--) if (!going.has(fan[j]) && this.deck.pose(fan[j]).layer === layer) { top = j; break; }
      if (top < 0) continue;
      const other = fan[top];
      const a = this.deck.pose(c), b = this.deck.pose(other);
      const pa = { pos: a.pos.clone(), quat: a.quat.clone(), scale: a.scale }, pb = { pos: b.pos.clone(), quat: b.quat.clone(), scale: b.scale };
      this.deck.set(c, pb);
      this.deck.set(other, pa);
      this.deck.onSwap?.(c, other); // (a hook for the tests' crossing checker: the cards jumped, they didn't pass)
      fan[k] = other;
      fan[top] = c;
    }
  }

  /** Moves cards (already on the table) to poses: e.g. a trick sliding to its winner */
  async move(cards, poses, { duration = 0.4, stagger = 0.02, lift = 0.02, flip = null } = {}) {
    const list = typeof poses === 'function' ? cards.map((_, k) => poses(k, cards.length)) : poses;
    if (flip === 'down') for (const c of cards) this.deck.setFace(c, null);
    await Promise.all(cards.map((c, k) => this.deck.move(c, list[k], { duration, delay: k * stagger, lift, group: 'cards' })));
    this.stage.shadowsDirty = true;
    this.changed();
  }

  /** Glows table cards (hint, the play to beat); [] clears those given before */
  glow(cards, amount = 0.6) {
    for (const c of this.glowing ?? []) if (!this.hand.cards.includes(c)) this.deck.set(c, { glow: 0 });
    this.glowing = cards.slice();
    for (const c of cards) this.deck.set(c, { glow: amount });
    this.changed();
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

/** The ring places of n seats placed by a game's seatAt (before the table's Seating exists) */
function atPlaces(n, at) {
  const seating = { n, me: 0, direction: 'cw' };
  return Array.from({ length: n }, (_, s) => (((at(s, seating) % 1) + 1) % 1));
}

export { v3, faceUp, faceDown, pileY, Quaternion };
