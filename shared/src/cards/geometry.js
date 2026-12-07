// One card: a subdivided front and back (so the vertex shader can bend it) and an edge strip round the rounded outline. The corners of
// the faces are cut round in the fragment shader. Local axes: x across the card, z along it (top of the face at -z), front facing +y.
// Attribute `side`: 1 front, -1 back, 0 edge.

import { BufferGeometry, Float32BufferAttribute } from 'three';
import { CARD_W, CARD_H, CARD_T } from '../table/layout.js';

export const CORNER = 0.003;
/** The faces' grid where the cards bend: squares across, and along */
export const GRID = { nx: 6, nz: 9 };

export function cardGeometry({ nx = GRID.nx, nz = GRID.nz } = {}) {
  const pos = [], nor = [], uv = [], side = [], index = [];
  const hw = CARD_W / 2, hh = CARD_H / 2, ht = CARD_T / 2;
  // Faces
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / nz;
        const x = -hw + u * CARD_W, z = -hh + v * CARD_H;
        pos.push(x, s * ht, z);
        nor.push(0, s, 0);
        // Seen from behind, left and right swap: mirror u so the back's text reads correctly once the card is turned over
        uv.push(s > 0 ? u : 1 - u, v);
        side.push(s);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        if (s > 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  // Edge strip round the rounded rectangle
  const outline = [];
  const corner = (cx, cz, a0) => { for (let k = 0; k <= 4; k++) { const a = a0 + (k / 4) * (Math.PI / 2); outline.push([cx + Math.cos(a) * CORNER, cz + Math.sin(a) * CORNER, Math.cos(a), Math.sin(a)]); } };
  const straight = (x0, z0, x1, z1, nxo, nzo, n) => { for (let k = 1; k < n; k++) outline.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n, nxo, nzo]); };
  const ix = hw - CORNER, iz = hh - CORNER;
  corner(ix, iz, 0); straight(ix, hh, -ix, hh, 0, 1, nx);
  corner(-ix, iz, Math.PI / 2); straight(-hw, iz, -hw, -iz, -1, 0, nz);
  corner(-ix, -iz, Math.PI); straight(-ix, -hh, ix, -hh, 0, -1, nx);
  corner(ix, -iz, Math.PI * 1.5); straight(hw, -iz, hw, iz, 1, 0, nz);
  const base = pos.length / 3;
  for (const [x, z, ex, ez] of outline) {
    pos.push(x, ht, z, x, -ht, z);
    nor.push(ex, 0, ez, ex, 0, ez);
    uv.push((x + hw) / CARD_W, (z + hh) / CARD_H, (x + hw) / CARD_W, (z + hh) / CARD_H);
    side.push(0, 0);
  }
  const n = outline.length;
  for (let k = 0; k < n; k++) {
    const a = base + k * 2, b = base + ((k + 1) % n) * 2;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('side', new Float32BufferAttribute(side, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
