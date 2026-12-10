// Pillows in a loose ring round the play area, outside the seats' ring (layout.js). A floor cushion at each seat takes that player's
// colour (the same as their name plate), so the cushions show who sits where; throw pillows, lumbar pillows and round poufs sit between
// them. The ring opens at your seat, so nothing comes between you and the cards; it closes (setClosed) when a view sees every seat, and
// a game with no seats (Solitaire) gets a closed ring of pillows only. Any count of seats from 1 to 5: three sit as a triangle, four at
// the compass points, and the gaps between them fill with clusters (a pouf behind a throw pillow at the far corners, a throw pillow
// leaning out behind a lumbar along the sides), about one per 60° of ring. The arrangement comes from a fixed seed: casual, but the same
// every time.
//
// Each game has its palette, drawn in code: 'poker' (poker's warm mix, plain weave), 'brocade' (red, gold and jade with a gold damask
// for the Chinese games), 'club' (club-room greens and browns in a herringbone tweed with flecks, for Bridge), 'knit' (soft naturals in
// a chunky knit, for Solitaire). The fabric is one small tile (shade and an accent mask) and a per-instance base and accent colour, so
// each kind stays one instanced mesh: four draw calls that never move.

import {
  BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, LatheGeometry, InstancedMesh, MeshStandardMaterial,
  MeshPhysicalMaterial, Matrix4, Vector2, Vector3, Quaternion, Euler, Color, Group, DataTexture, RepeatWrapping, LinearFilter,
  LinearMipmapLinearFilter, NoColorSpace
} from 'three';
import { FELT_Y, RING, placeSpot } from './layout.js';
import { linenNormalMap } from '../cards/material.js';

export const OATMEAL = '#cbbd9f';

/** Each palette: the fabric's pattern, the pillows' [base, accent] colours, and an empty seat's cushion */
export const PALETTES = {
  poker: {
    pattern: 'plain', cushion: [OATMEAL, OATMEAL],
    colors: [['#c25a32'], ['#d99a14'], ['#6f8f5a'], ['#1f6f78'], ['#c97f78'], ['#283a63'], ['#2f8f4e']]
  },
  brocade: {
    pattern: 'brocade', cushion: ['#9a7536', '#e8c46a'],
    colors: [['#a3161d', '#e2b24a'], ['#2f7a63', '#e2b24a'], ['#c9962a', '#8c1c14'], ['#7e1018', '#d9a441'], ['#1f5c4b', '#efd28a'], ['#b8462a', '#f0cf7a']]
  },
  club: {
    pattern: 'tweed', cushion: ['#8c7d5f', '#e4dbc2'],
    colors: [['#2f5a3a', '#cdbf8e'], ['#6b5a3a', '#d9c9a0'], ['#4b6b3c', '#e0d4ae'], ['#7a2e2a', '#d8b98a'], ['#3d4a3a', '#b9b08a'], ['#8a7a5a', '#efe6cc']]
  },
  knit: {
    pattern: 'knit', cushion: ['#ddd1bc', '#ddd1bc'],
    colors: [['#e8dcc8'], ['#c7a99a'], ['#9fb3a8'], ['#d9b77e'], ['#a7b4c9'], ['#b9a5c7'], ['#e3cfc0']]
  }
};

/**
 * A pillow: two sheets sewn at the edge, puffed in the middle, the corners pinched in. Half sizes hx, hz; thickness t; `tuft` dips the
 * middle of the top for a button; `flat` (0-1) makes the top boxier, as a floor cushion is. Lies on y = 0. `fuv`: the fabric's
 * coordinates in tiles of FABRIC_M metres, so the weave is the same size on every kind.
 */
function pillowGeometry({ hx, hz, t, n, tuft = 0, flat = 0, pinch = 0.06 }) {
  const pos = [], uv = [], fuv = [], index = [], ao = [];
  const seam = t * 0.36;
  const power = 0.42 - flat * 0.27;
  for (const top of [true, false]) {
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
        const puff = ((1 - u * u) * (1 - v * v)) ** power;
        // The square's corners rounded (a superellipse), the sides pulled in a little by the stuffing
        const m = Math.max(Math.abs(u), Math.abs(v));
        const round = m > 0 ? m / (Math.abs(u / m) ** 5 + Math.abs(v / m) ** 5) ** 0.2 / m : 1;
        const x = u * round * hx * (1 - pinch * v * v), z = v * round * hz * (1 - pinch * u * u);
        let y;
        if (top) {
          const r2 = (u * u + v * v) / 0.05;
          y = seam + (t - seam) * puff * (1 - tuft * Math.exp(-r2));
        } else {
          y = seam * (1 - puff ** 0.5);
        }
        pos.push(x, y, z);
        uv.push(i / n, j / n);
        fuv.push((u * hx) / FABRIC_M, (v * hz) / FABRIC_M);
        // Baked shade: darker towards the seam and underneath, so the shape reads under flat light
        const shade = top ? 0.62 + 0.38 * puff ** 0.6 : 0.5 + 0.12 * (1 - puff);
        ao.push(shade, shade, shade);
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        if (top) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('fuv', new Float32BufferAttribute(fuv, 2));
  g.setAttribute('color', new Float32BufferAttribute(ao, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A round pouf: a short drum with a bulging side and a domed top */
function poufGeometry({ r, t, n }) {
  const pts = [new Vector2(0, 0)];
  const steps = Math.max(4, Math.round(n / 2));
  for (let k = 0; k <= steps; k++) {
    const a = k / steps;
    pts.push(new Vector2(r * (0.92 + Math.sin(a * Math.PI) * 0.08), a * t * 0.82));
  }
  for (let k = 1; k <= steps; k++) {
    const a = k / steps;
    pts.push(new Vector2(r * Math.cos((a * Math.PI) / 2) * 0.98, t * 0.82 + Math.sin((a * Math.PI) / 2) * t * 0.18));
  }
  const g = new LatheGeometry(pts, n * 2);
  const y = g.attributes.position;
  const uv = g.attributes.uv;
  const ao = [], fuv = [];
  // Round the drum the weave wraps a whole number of times, about as large as on the pillows
  const around = Math.max(1, Math.round((2 * Math.PI * r) / FABRIC_M));
  for (let i = 0; i < y.count; i++) {
    const h = y.getY(i) / t;
    const shade = 0.55 + 0.45 * Math.min(1, h * 1.3);
    ao.push(shade, shade, shade);
    fuv.push(uv.getX(i) * around, (uv.getY(i) * (r + t)) / FABRIC_M);
  }
  g.setAttribute('color', new Float32BufferAttribute(ao, 3));
  g.setAttribute('fuv', new Float32BufferAttribute(fuv, 2));
  return g;
}

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- The fabrics: a tile of shade (red) and accent mask (green), FABRIC_M metres across ---

const FABRIC_M = 0.14;
const TILE = 128;

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = (d) => d - Math.round(d);

/** Brocade: a damask of medallions (a ring of petals round a disc) and small four-petal flowers in a half-drop, on a fine twill */
function brocadeAt(x, y) {
  const u = x / TILE, v = y / TILE;
  let mask = 0;
  for (const [cx, cy] of [[0.25, 0.25], [0.75, 0.75]]) {
    const dx = wrap(u - cx), dy = wrap(v - cy);
    const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const petals = 0.13 + 0.035 * Math.cos(a * 8);
    const ring = smoothstep(0.012, 0.0, Math.abs(r - 0.185)) * 0.9;
    mask = Math.max(mask, smoothstep(petals + 0.01, petals - 0.01, r) * (r > 0.055 ? 1 : 0), smoothstep(0.035, 0.025, r), ring);
  }
  for (const [cx, cy] of [[0.75, 0.25], [0.25, 0.75]]) {
    const dx = wrap(u - cx), dy = wrap(v - cy);
    const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const petals = 0.045 + 0.03 * Math.abs(Math.cos(a * 2));
    mask = Math.max(mask, smoothstep(petals + 0.008, petals - 0.008, r) * 0.85);
  }
  const twill = 0.93 + 0.07 * Math.sin(((x + y) / TILE) * Math.PI * 2 * 24);
  return [twill * (1 - 0.06 * mask), mask];
}

/** Tweed: a herringbone (twill that turns every few rows' worth of columns) with noise, and sparse light flecks */
function tweedAt(x, y, rand) {
  const band = Math.floor(x / 8) % 2;
  const diag = band ? x + y : x - y;
  const twill = 0.86 + 0.1 * (((diag % 4) + 4) % 4 < 2 ? 1 : 0);
  const fleck = rand() < 0.045 ? 0.5 + rand() * 0.45 : 0;
  return [twill + (rand() - 0.5) * 0.12, fleck];
}

/** Knit: stockinette, rows of V stitches, each leg a soft slanted ridge, with a purl rib every eight stitches */
function knitAt(x, y) {
  const sw = 8, sh = 7;
  const col = Math.floor(x / sw);
  const cx = (x % sw) / sw, cy = (y % sh) / sh;
  if (col % 8 === 7) return [0.66 + 0.18 * Math.abs(Math.sin(cy * Math.PI * 2)), 0];
  const leg = (ox, slant) => {
    const dx = cx - ox - (cy - 0.5) * slant, dy = cy - 0.5;
    return Math.max(0, 1 - (dx * dx) / 0.02 - (dy * dy) / 0.3);
  };
  const ridge = Math.max(leg(0.28, -0.35), leg(0.72, 0.35));
  return [0.62 + 0.38 * Math.sqrt(ridge), 0];
}

function fabricTexture(pattern) {
  const n = pattern === 'plain' ? 4 : TILE;
  const data = new Uint8Array(n * n * 4);
  const rand = rng(91);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [shade, accent] = pattern === 'brocade' ? brocadeAt(x, y) : pattern === 'tweed' ? tweedAt(x, y, rand) : pattern === 'knit' ? knitAt(x, y) : [1, 0];
      const o = (y * n + x) * 4;
      data[o] = Math.round(Math.min(1, Math.max(0, shade)) * 255);
      data[o + 1] = Math.round(Math.min(1, Math.max(0, accent)) * 255);
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
  const t = new DataTexture(data, n, n);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** The pillows' material: three's standard one (physical with sheen on High), the fabric mixed in from the tile and the instance's colours */
function pillowMaterial(quality, pattern) {
  const params = { color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true };
  if (quality.normalMap) {
    const weave = linenNormalMap(64);
    weave.repeat.set(9, 9);
    Object.assign(params, { normalMap: weave, normalScale: new Vector2(0.35, 0.35) });
  }
  const material = quality.sheen
    ? new MeshPhysicalMaterial({ ...params, sheen: 0.45, sheenRoughness: 0.55, sheenColor: new Color('#ffffff') })
    : new MeshStandardMaterial(params);
  const uniforms = { uFabric: { value: fabricTexture(pattern) } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 fuv;
        attribute vec3 iAccent;
        varying vec2 vFabric;
        varying vec3 vInst;
        varying vec3 vAccent;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        vFabric = fuv;
        vAccent = iAccent;
        vInst = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vInst = instanceColor.rgb;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFabric;
        varying vec2 vFabric;
        varying vec3 vInst;
        varying vec3 vAccent;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // vColor is the baked shade times the instance's colour: the shade alone lights the accent the same way
          vec2 fab = texture2D(uFabric, vFabric).rg;
          vec3 shade = vColor.rgb / max(vInst, vec3(1e-3));
          diffuseColor.rgb = mix(diffuseColor.rgb * fab.r, vAccent * shade, fab.g);
        }`);
  };
  material.customProgramCacheKey = () => `pillow-${quality.sheen}-${quality.normalMap}`;
  return material;
}

// --- The arrangement ---

const OPEN = 70; // degrees either side of your seat kept clear while the ring is open
const SIZES = [
  { hx: 0.23, hz: 0.23, t: 0.12, tuft: 0.3, flat: 0.8 },
  { hx: 0.17, hz: 0.17, t: 0.12 },
  { hx: 0.2, hz: 0.115, t: 0.1 },
  { r: 0.17, t: 0.17 }
];

/**
 * The arrangement for `places` seats (0-5) round `ring`, from a fixed seed. Kinds: 0 floor cushion, 1 throw pillow, 2 lumbar, 3 pouf.
 * `seat`: the visual place a floor cushion marks. `closedOnly`: shown only when the ring closes. Angles are ring parameters (0-1,
 * clockwise from your seat), as placeSpot takes them.
 */
export function arrangement({ places = 4, ring = RING, low = false, palette = 'poker', seatTs = null } = {}) {
  const rand = rng(1717 + places);
  const jitter = (k) => (rand() - 0.5) * 2 * k;
  const at = (t, out) => placeSpot(((t % 1) + 1) % 1, 1, -out, 0, ring);
  const items = [];
  for (let place = 0; place < places; place++) {
    // Seats a game places itself (seatTs, by seat): the cushion nearest the camera is left out unless the ring closes
    const t = seatTs ? seatTs[place] : place / places;
    const near = seatTs ? Math.min(t, 1 - t) < 0.06 : place === 0;
    const s = at(t + jitter(0.005), 0.29 + jitter(0.02));
    items.push({ kind: 0, seat: place, closedOnly: near, ...s, yaw: s.facing + jitter(0.12), scale: 1 + jitter(0.05), lean: 0 });
  }
  // Clusters in the gaps between seats, about one per 60° (a closed ring with no seats: eight, at the compass and corner points)
  const clusters = [];
  if (places === 0) {
    for (let k = 0; k < 8; k++) clusters.push({ t: k / 8, type: k % 2 ? 'corner' : 'side' });
  } else if (seatTs) {
    // In each gap between seats placed by the game, one cluster per 60° of it
    const ts = seatTs.slice().sort((a, b) => a - b);
    ts.forEach((t, k) => {
      const next = k + 1 < ts.length ? ts[k + 1] : ts[0] + 1;
      const per = Math.max(0, Math.round(((next - t) * 360) / 60) - 1);
      for (let j = 0; j < per; j++) clusters.push({ t: (t + ((next - t) * (j + 1)) / (per + 1)) % 1 });
    });
  } else {
    const per = Math.max(1, Math.round(360 / places / 60));
    for (let place = 0; place < places; place++) {
      for (let j = 0; j < per; j++) clusters.push({ t: (place + (j + 1) / (per + 1)) / places });
    }
    // Near your seat: a lone throw pillow, only when the ring closes. Elsewhere one pouf at each far corner (the cluster nearest 135°
    // each side), and a leaning throw pillow behind a lumbar along the sides and the far end.
    const deg = (c) => { const d = (c.t * 360) % 360; return d > 180 ? 360 - d : d; };
    for (const c of clusters) c.type = deg(c) < OPEN ? 'open' : 'side';
    for (const half of [(c) => c.t <= 0.5, (c) => c.t > 0.5]) {
      const best = clusters.filter((c) => half(c) && c.type !== 'open' && Math.abs(deg(c) - 135) < 30)
        .sort((a, b) => Math.abs(deg(a) - 135) - Math.abs(deg(b) - 135))[0];
      if (best) best.type = 'corner';
    }
  }
  clusters.forEach((c, k) => {
    const t = c.t + jitter(0.006);
    if (c.type === 'open') {
      const s = at(t, 0.22 + jitter(0.02));
      items.push({ kind: 1, ...s, yaw: s.facing + jitter(0.5), scale: 0.95 + jitter(0.07), lean: 0, closedOnly: true });
      return;
    }
    const corner = c.type === 'corner';
    const back = at(t + jitter(0.008), (corner ? 0.42 : 0.38) + jitter(0.03));
    if (corner) items.push({ kind: 3, ...back, yaw: rand() * Math.PI, scale: 1 + jitter(0.08), lean: 0, closedOnly: false });
    else items.push({ kind: 1, ...back, yaw: back.facing + jitter(0.2), scale: 1 + jitter(0.1), lean: 0.6 + jitter(0.15), closedOnly: false });
    if (low && k % 2) return;
    const front = at(t + jitter(0.012), 0.2 + jitter(0.02));
    items.push({ kind: corner ? 1 : 2, ...front, yaw: front.facing + (corner ? jitter(0.6) : Math.PI / 2 + jitter(0.3)), scale: 0.95 + jitter(0.1), lean: 0, closedOnly: false });
  });
  // Colours for everything that isn't a floor cushion, round the palette from a seeded start
  const colors = (PALETTES[palette] ?? PALETTES.poker).colors;
  let c = Math.floor(rand() * colors.length);
  for (const it of items) if (it.kind !== 0) it.color = colors[c++ % colors.length];
  return items;
}

const m4 = new Matrix4();
const q = new Quaternion();
const scale = new Vector3();
const posv = new Vector3();
const color = new Color();
const tint = new Color();
const WHITE = new Color('#ffffff');

export class Pillows {
  /**
   * places: seats round the ring, 0-5 (visual places, 0 = yours); palette: a name in PALETTES; ring: the seats' ring (layout.js);
   * closed: start closed (with places 0, a closed ring and no seats); seating: a Seating, if colour() is given seats rather than places
   */
  constructor(stage, quality, { places = 4, palette = 'poker', ring = RING, closed = false, seating = null, at = null } = {}) {
    this.stage = stage;
    this.quality = quality;
    this.places = places;
    this.palette = PALETTES[palette] ? palette : 'poker';
    this.seating = seating;
    const low = quality.pillows !== 'full';
    const n = low ? 7 : 13;
    this.at = at;
    this.items = arrangement({ places, ring, low, palette: this.palette, seatTs: at });
    this.closed = !!closed || places === 0;
    this.colors = {};
    const geos = [
      pillowGeometry({ ...SIZES[0], n }),
      pillowGeometry({ ...SIZES[1], n }),
      pillowGeometry({ ...SIZES[2], n }),
      poufGeometry({ ...SIZES[3], n })
    ];
    const material = pillowMaterial(quality, PALETTES[this.palette].pattern);
    this.group = new Group();
    this.group.name = 'pillows';
    this.meshes = geos.map((g, kind) => {
      const count = Math.max(1, this.items.filter((it) => it.kind === kind).length);
      const accent = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
      g.setAttribute('iAccent', accent);
      const mesh = new InstancedMesh(g, material, count);
      mesh.castShadow = quality.shadows > 0;
      mesh.receiveShadow = quality.shadows > 0;
      mesh.name = `pillows-${kind}`;
      // Every instance gets a colour, so three makes the instance colour attribute now
      mesh.setColorAt(0, color.set('#ffffff'));
      this.group.add(mesh);
      return mesh;
    });
    this.layout();
  }

  /** Recolours the floor cushions: { place (or seat, with a seating): colour } for the seats taken; the rest take the palette's cushion */
  colour(bySeat = {}) {
    this.colors = {};
    for (const [key, value] of Object.entries(bySeat)) {
      if (!value) continue;
      const place = this.seating ? this.seating.place(Number(key)) : Number(key);
      this.colors[place] = value;
    }
    this.layout();
  }

  /** A view that sees every seat closes the ring (a closed ring with no seats stays closed) */
  setClosed(on) {
    const next = !!on || this.places === 0;
    if (this.closed === next) return;
    this.closed = next;
    this.layout();
  }

  /** The pillows as the blob shadows see them: { x, z, r, kind, yaw } */
  footprints() {
    return this.visible().map((it) => ({ x: it.x, z: it.z, r: (it.kind === 3 ? SIZES[3].r : Math.max(SIZES[it.kind].hx, SIZES[it.kind].hz)) * it.scale, kind: it.kind, yaw: it.yaw }));
  }

  visible() {
    return this.items.filter((it) => !it.closedOnly || this.closed);
  }

  layout() {
    const counts = [0, 0, 0, 0];
    const pal = PALETTES[this.palette];
    for (const it of this.visible()) {
      const mesh = this.meshes[it.kind];
      const k = counts[it.kind]++;
      // Leaning pillows tip outwards about the ring's tangent, raised so they rest on the carpet
      const size = SIZES[it.kind];
      const half = size.hz ?? size.r;
      q.setFromEuler(new Euler(0, it.yaw, 0));
      if (it.lean) {
        const tilt = new Quaternion().setFromAxisAngle(new Vector3(-it.nz, 0, it.nx).normalize(), it.lean);
        q.premultiply(tilt);
      }
      posv.set(it.x, FELT_Y + (it.lean ? Math.sin(it.lean) * half * it.scale * 0.85 : 0) - 0.002, it.z);
      scale.setScalar(it.scale);
      m4.compose(posv, q, scale);
      mesh.setMatrixAt(k, m4);
      let base, accent;
      if (it.kind === 0) {
        const seatColor = this.colors[it.seat];
        base = seatColor ?? pal.cushion[0];
        // A player's cushion: its accent a lighter shade of their colour
        accent = seatColor ? tint.set(seatColor).lerp(WHITE, 0.45) : tint.set(pal.cushion[1]);
      } else {
        base = it.color[0];
        accent = tint.set(it.color[1] ?? base);
      }
      accent.toArray(mesh.geometry.attributes.iAccent.array, k * 3);
      mesh.setColorAt(k, color.set(base));
    }
    this.meshes.forEach((mesh, kind) => {
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.iAccent.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
    this.stage.shadowsDirty = true;
    this.stage.request(1);
    this.onChange?.();
  }
}
