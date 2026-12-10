// The carpet: a plush cream pile that fills the view, one plane at FELT_Y, where every spot in layout.js sits. It is 14 m across, so it
// fills the screen from any of the layouts' cameras, from a low seated angle on a wide screen to nearly straight down on a phone held
// upright, and zoomed out. The tile is drawn in code: tufts of pile as a colour map and, on Medium and High, a normal map. High adds
// three's sheen, so the pile catches the light at low angles. The ripple (Medium and High) runs in the carpet's own shader: a ring that spreads from a point and
// presses the pile flat as it passes, at no extra draw call.

import {
  Mesh, PlaneGeometry, MeshStandardMaterial, MeshPhysicalMaterial, CanvasTexture, DataTexture, SRGBColorSpace, NoColorSpace,
  RepeatWrapping, LinearMipmapLinearFilter, LinearFilter, Vector2, Vector4, Color
} from 'three';
import { FELT_Y } from './layout.js';
import { tween, ease } from '../render/anim.js';

export const CARPET_COLOR = '#ece2cd';
const SIZE_M = 14;
const TILE_M = 0.5;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The pile's height field, wrapping at the edges: soft tufts on a jittered grid, and fine fibre noise */
function pileHeights(n) {
  const h = new Float32Array(n * n);
  const rand = rng(23);
  const cells = Math.round(n / 3.2);
  const r = (n / cells) * 0.85;
  const r2 = r * r;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const px = ((cx + 0.5 + (rand() - 0.5) * 0.7) * n) / cells;
      const py = ((cy + 0.5 + (rand() - 0.5) * 0.7) * n) / cells;
      const top = 0.7 + rand() * 0.3;
      const x0 = Math.floor(px - r), x1 = Math.ceil(px + r), y0 = Math.floor(py - r), y1 = Math.ceil(py + r);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const d2 = (x - px) ** 2 + (y - py) ** 2;
          if (d2 >= r2) continue;
          const v = top * (1 - d2 / r2) ** 2;
          const i = (((y % n) + n) % n) * n + (((x % n) + n) % n);
          if (v > h[i]) h[i] = v;
        }
      }
    }
  }
  for (let i = 0; i < h.length; i++) h[i] = h[i] * 0.85 + rand() * 0.15;
  return h;
}

function tileTextures(n, withNormals) {
  const h = pileHeights(n);
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  const base = new Color(CARPET_COLOR);
  // In sRGB bytes: the cream, a shade darker between tufts and a touch warmer in the shadows
  const br = base.r * 255, bg = base.g * 255, bb = base.b * 255;
  const rand = rng(5);
  for (let i = 0; i < n * n; i++) {
    const k = 0.9 + h[i] * 0.12 + (rand() - 0.5) * 0.02;
    const o = i * 4;
    img.data[o] = Math.min(255, br * k);
    img.data[o + 1] = Math.min(255, bg * (k - (1 - k) * 0.08));
    img.data[o + 2] = Math.min(255, bb * (k - (1 - k) * 0.25));
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 4;
  let normalMap = null;
  if (withNormals) {
    const data = new Uint8Array(n * n * 4);
    const at = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = at(x + 1, y) - at(x - 1, y), dy = at(x, y + 1) - at(x, y - 1);
        const len = Math.hypot(dx, dy, 0.9);
        const o = (y * n + x) * 4;
        data[o] = (-dx / len * 0.5 + 0.5) * 255;
        data[o + 1] = (-dy / len * 0.5 + 0.5) * 255;
        data[o + 2] = (0.9 / len * 0.5 + 0.5) * 255;
        data[o + 3] = 255;
      }
    }
    normalMap = new DataTexture(data, n, n);
    normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
    normalMap.colorSpace = NoColorSpace;
    normalMap.generateMipmaps = true;
    normalMap.minFilter = LinearMipmapLinearFilter;
    normalMap.magFilter = LinearFilter;
    normalMap.needsUpdate = true;
  }
  return { map, normalMap };
}

export function buildCarpet(quality) {
  const n = quality.cardSize >= 256 ? 512 : 256;
  const { map, normalMap } = tileTextures(n, quality.normalMap);
  const repeat = SIZE_M / TILE_M;
  map.repeat.set(repeat, repeat);
  const params = { map, roughness: 0.96, metalness: 0 };
  if (normalMap) {
    normalMap.repeat.set(repeat, repeat);
    Object.assign(params, { normalMap, normalScale: new Vector2(0.55, 0.55) });
  }
  const material = quality.sheen
    ? new MeshPhysicalMaterial({ ...params, sheen: 0.6, sheenRoughness: 0.55, sheenColor: new Color('#fff4de') })
    : new MeshStandardMaterial(params);
  // uRipple: centre x, centre z, age 0-1, strength; uFloor: the soft variation in tone across the carpet (Medium and High)
  const uniforms = { uRipple: { value: new Vector4(0, 0, 1, 0) } };
  if (quality.ripple) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec4 uRipple;
          varying vec2 vFloor;
          float rippleRing(vec2 p) {
            if (uRipple.w <= 0.0 || uRipple.z >= 1.0) return 0.0;
            float d = distance(p, uRipple.xy);
            float radius = 0.03 + uRipple.z * 0.9;
            float width = 0.035 + uRipple.z * 0.05;
            return exp(-pow((d - radius) / width, 2.0)) * (1.0 - uRipple.z) * (1.0 - uRipple.z) * uRipple.w;
          }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          // Low, slow variation in tone, so the tile never reads as a grid
          float wash = sin(vFloor.x * 1.7 + sin(vFloor.y * 1.3) * 1.5) * sin(vFloor.y * 2.1 + sin(vFloor.x * 0.9)) * 0.5 + 0.5;
          diffuseColor.rgb *= 0.975 + wash * 0.04;
          float ring = rippleRing(vFloor);
          diffuseColor.rgb *= 1.0 - ring * 0.1;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            // The ring's slope bends the normal outwards on its leading edge and inwards behind
            float e = 0.004;
            float gx = rippleRing(vFloor + vec2(e, 0.0)) - rippleRing(vFloor - vec2(e, 0.0));
            float gz = rippleRing(vFloor + vec2(0.0, e)) - rippleRing(vFloor - vec2(0.0, e));
            vec3 tilt = (viewMatrix * vec4(-gx, 0.0, -gz, 0.0)).xyz * 2.5;
            normal = normalize(normal + tilt);
          }`);
    };
    material.customProgramCacheKey = () => `carpet-${quality.sheen}`;
  }
  const geometry = new PlaneGeometry(SIZE_M, SIZE_M, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new Mesh(geometry, material);
  mesh.position.y = FELT_Y;
  mesh.receiveShadow = quality.shadows > 0;
  // On Low, first of all, so the blobs (render order -1) draw on it and everything else on them. Elsewhere the carpet keeps its place,
  // drawn after what stands on it so its costlier shading is skipped where it's hidden.
  if (!quality.shadows) mesh.renderOrder = -2;
  mesh.name = 'carpet';
  return {
    mesh,
    /** A wave through the pile from (x, z), `strength` 0-1. Medium and High only. */
    ripple(x, z, strength = 1) {
      if (!quality.ripple) return Promise.resolve();
      uniforms.uRipple.value.set(x, z, 0, strength);
      return tween(1.1, (k) => { uniforms.uRipple.value.z = k; }, { easing: ease.out, scaled: false }).then(() => { uniforms.uRipple.value.w = 0; });
    }
  };
}
