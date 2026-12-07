// The cards' material: three's standard material (physical with a thin clearcoat on High), extended through onBeforeCompile so it
// reads each card's face and its own back from the texture array (layer per instance: iLayer for the front, iExtra.x for the back, so
// two packs show two backs), bends the card in the vertex shader, cuts the corners round, and adds a glow (highlighted cards), a dim
// (cards you can't play), a gold light on falling edges and a glint that sweeps across the backs. The bend either bows a card about its
// middle or, for a squeeze, peels it up from one end.
//
// Two marks are drawn here from a per-instance flag (iExtra.y), with no texture of their own: 1, the wild badge, a gold star with a dark
// outline near the face's top-right corner, clear of the index (Guandan's wild hearts); 2, the trump tint, a warm band down the face's
// left edge, where the index shows in a fanned hand, over a faint warm wash of the whole face (Shengji's trumps).
//
// The faces are read sharply: four reads a pixel, each from the mip level twice as detailed as the GPU would pick for one read, and
// averaged. One read from the level that matches the screen blurs every edge over two or three pixels; four from the finer level keep
// edges about a pixel wide without the shimmer of simply reading finer. A card larger on screen than its texture gets one plain read, and
// so does every card on a software renderer, which can't afford four.

import { MeshStandardMaterial, MeshPhysicalMaterial, DataTexture, RepeatWrapping, Vector2, Vector3, LinearMipmapLinearFilter, LinearFilter, NoColorSpace } from 'three';
import { CARD_W, CARD_H, FACES } from '../table/layout.js';
import { CORNER } from './geometry.js';

/** The marks' bits, for DeckView's `mark` */
export const MARK = { wild: 1, trump: 2 };

/** Embossed linen, the "air cushion" finish of real cards: a fine weave as a normal map, made in code */
export function linenNormalMap(size = 64) {
  const hgt = new Float32Array(size * size);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = Math.sin((x / size) * Math.PI * 2 * 16) * 0.5 + Math.sin((y / size) * Math.PI * 2 * 16) * 0.5;
      hgt[y * size + x] = weave * 0.6 + rand() * 0.4;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = (i, j) => hgt[((j + size) % size) * size + ((i + size) % size)];
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const n = new Vector3(-dx, -dy, 2.2).normalize();
      const o = (y * size + x) * 4;
      data[o] = (n.x * 0.5 + 0.5) * 255;
      data[o + 1] = (n.y * 0.5 + 0.5) * 255;
      data[o + 2] = (n.z * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  }
  const t = new DataTexture(data, size, size);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(5, 7);
  t.colorSpace = NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createCardMaterial({ quality, atlas }) {
  const uniforms = {
    uFaces: { value: atlas.texture },
    uCard: { value: new Vector3(CARD_W / 2, CARD_H / 2, CORNER) },
    uBendOn: { value: quality.bend ? 1 : 0 },
    uGlint: { value: new Vector2(-1, 0) }
  };
  const params = { color: 0xffffff, roughness: 0.46, metalness: 0 };
  if (quality.normalMap) Object.assign(params, { normalMap: linenNormalMap(), normalScale: new Vector2(0.22, 0.22) });
  const material = quality.physical
    ? new MeshPhysicalMaterial({ ...params, clearcoat: 0.32, clearcoatRoughness: 0.22, roughness: 0.5 })
    : new MeshStandardMaterial(params);
  material.defines = { ...(material.defines ?? {}), CARD: '', CARD_READS: quality.sharpReads ?? 4 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float side;
        attribute float iLayer;
        attribute vec3 iBend;
        attribute vec4 iFx;
        attribute vec2 iExtra;
        uniform vec3 uCard;
        uniform float uBendOn;
        varying vec2 vCardUv;
        varying float vSide;
        varying float vLayer;
        varying vec4 vFx;
        varying vec2 vExtra;
        varying vec2 vLocal;
        float cardCoord() { return iBend.y < 0.5 ? clamp(position.z / uCard.y, -1.0, 1.0) : clamp(position.x / uCard.x, -1.0, 1.0); }
        float cardHalf() { return iBend.y < 0.5 ? uCard.y : uCard.x; }
        // The bend's height (in half-lengths) and its slope at c: a bow about the middle, or a peel lifting the end at sign(iBend.z)
        vec2 bendShape(float c, float k) {
          if (abs(iBend.z) < 0.001) return vec2(k * (1.0 - c * c), -2.0 * k * c);
          float sgn = sign(iBend.z);
          float span = 2.0 * abs(iBend.z);
          float c0 = sgn * (1.0 - span);
          float s = max(0.0, (c - c0) * sgn) / span;
          return vec2(k * s * s, k * 2.0 * s * sgn / span);
        }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        {
          float c = cardCoord();
          float slope = -bendShape(c, iBend.x * uBendOn).y;
          vec3 tilt = iBend.y < 0.5 ? vec3(0.0, 0.0, slope) : vec3(slope, 0.0, 0.0);
          if (abs(side) > 0.5) objectNormal = normalize(objectNormal + tilt * side);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float c = cardCoord();
          transformed.y += bendShape(c, iBend.x * uBendOn).x * cardHalf();
          vCardUv = uv;
          vSide = side;
          vLayer = iLayer;
          vFx = iFx;
          vExtra = iExtra;
          vLocal = position.xz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform highp sampler2DArray uFaces;
        uniform vec3 uCard;
        uniform vec2 uGlint;
        varying vec2 vCardUv;
        varying float vSide;
        varying float vLayer;
        varying vec4 vFx;
        varying vec2 vExtra;
        varying vec2 vLocal;
        // A five-pointed star's signed distance (Inigo Quilez's), pointing up +y; r to the points, rf the inner radius's share
        float starDist(vec2 p, float r, float rf) {
          const vec2 k1 = vec2(0.809016994375, -0.587785252292);
          const vec2 k2 = vec2(-k1.x, k1.y);
          p.x = abs(p.x);
          p -= 2.0 * max(dot(k1, p), 0.0) * k1;
          p -= 2.0 * max(dot(k2, p), 0.0) * k2;
          p.x = abs(p.x);
          p.y -= r;
          vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
          float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
          return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
        }
        // gx, gy: how far the face's uv moves across one pixel, sideways and down the screen
        vec4 faceTex(highp sampler2DArray s, vec3 p, vec2 gx, vec2 gy) {
          #if CARD_READS == 1
            return textureGrad(s, p, gx, gy);
          #endif
          vec2 size = vec2(textureSize(s, 0).xy);
          if (max(length(gx * size), length(gy * size)) <= 1.0) return textureGrad(s, p, gx, gy);
          // A rotated grid of four points inside the pixel, each read with half the pixel's footprint
          vec2 hx = gx * 0.5, hy = gy * 0.5;
          return 0.25 * (textureGrad(s, vec3(p.xy + gx * 0.125 + gy * 0.375, p.z), hx, hy)
            + textureGrad(s, vec3(p.xy + gx * 0.375 - gy * 0.125, p.z), hx, hy)
            + textureGrad(s, vec3(p.xy - gx * 0.125 - gy * 0.375, p.z), hx, hy)
            + textureGrad(s, vec3(p.xy - gx * 0.375 + gy * 0.125, p.z), hx, hy));
        }`)
      .replace('#include <map_fragment>', `
        // Taken before any branch or discard: derivatives need every pixel of the 2 × 2 block
        vec2 gx = dFdx(vCardUv), gy = dFdy(vCardUv);
        vec2 q = abs(vLocal) - (uCard.xy - uCard.z);
        float cornerDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCard.z;
        // The wild badge's star: near the top-right corner (the face's top is at -z), its points 13% of the card's width out
        vec2 badgeAt = vec2(uCard.x * 0.67, -uCard.y * 0.8);
        float badgeR = uCard.x * 0.26;
        float badge = starDist(vec2(vLocal.x - badgeAt.x, badgeAt.y - vLocal.y), badgeR, 0.5);
        float badgeAa = fwidth(badge) * 0.8 + 1e-6;
        if (abs(vSide) > 0.5 && cornerDist > 0.0) discard;
        int mark = int(vExtra.y + 0.5);
        bool showsFace = vSide > 0.5 && vLayer < ${FACES}.0 - 0.5;
        vec4 cardTex;
        if (vSide > 0.5) {
          cardTex = faceTex(uFaces, vec3(vCardUv, vLayer), gx, gy);
        } else if (vSide < -0.5) {
          cardTex = faceTex(uFaces, vec3(vCardUv, vExtra.x), gx, gy);
        } else {
          cardTex = vec4(0.86, 0.84, 0.78, 1.0);
        }
        float badgeMask = 0.0;
        // The faces are lit bright (white paper sits high on the tone curve), so the marks are saturated enough to survive it
        if (showsFace && (mark & 2) != 0) {
          // Trumps: a warm amber band down the left edge, fading out over 40% of the width, on a faint warm wash
          float band = smoothstep(0.4, 0.0, vCardUv.x);
          cardTex.rgb *= mix(vec3(1.0), vec3(1.0, 0.5, 0.16), 0.2 + 0.8 * band);
        }
        if (showsFace && (mark & 1) != 0) {
          // Wild: a gold star, lighter towards its top, inside a dark outline
          float star = 1.0 - smoothstep(-badgeAa, badgeAa, badge);
          float fill = 1.0 - smoothstep(-badgeAa, badgeAa, badge + badgeR * 0.17);
          float shade = clamp((badgeAt.y - vLocal.y) / badgeR * 0.5 + 0.5, 0.0, 1.0);
          vec3 gold = mix(vec3(0.6, 0.27, 0.0), vec3(0.95, 0.62, 0.06), shade);
          cardTex.rgb = mix(cardTex.rgb, mix(vec3(0.16, 0.08, 0.0), gold, fill), star);
          badgeMask = fill;
        }
        diffuseColor.rgb *= cardTex.rgb * (1.0 - 0.42 * vFx.w);`)
      // Card stock reflects little: at full strength, the bright key's reflection laid a warm veil over the ink of cards that face you
      // (your hand: ink measured at 84/255, now about 30) and turned a deck tilted towards you at the shows' stage tan. The backs
      // are a matte linen, rougher and with less clearcoat.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (vSide < -0.5) roughnessFactor = max(roughnessFactor, 0.78);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        float cardSpec = vSide < -0.5 ? 0.5 : 0.15;
        material.specularColor *= cardSpec;
        material.specularColorBlended *= cardSpec;
        material.specularF90 *= cardSpec;
        #ifdef USE_CLEARCOAT
          // Thin on the faces too, and not too smooth: seen from nearly straight above (a tableau), the key light's mirror image in a
          // full coat bleached a patch of faces to blank white
          material.clearcoat *= vSide < -0.5 ? 0.3 : 0.4;
          material.clearcoatRoughness = max(material.clearcoatRoughness, 0.34);
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // The highlight: a warm border that fades inwards, so the face stays readable, and a faint warmth over the card
        float inner = smoothstep(0.0055, 0.0, -cornerDist);
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.18) * vFx.x * (inner * 1.4 + 0.05);
        // The edge light: a deep, saturated gold, so it still shows against cream
        float rim = abs(vSide) < 0.5 ? 1.0 : smoothstep(-0.0025, 0.0, cornerDist + 0.0006);
        totalEmissiveRadiance += vec3(0.95, 0.5, 0.0) * vFx.y * rim * 2.6;
        // The wild badge glints a little, so it reads in the shade of a fanned hand
        totalEmissiveRadiance += vec3(0.9, 0.55, 0.05) * badgeMask * 0.12;
        if (vSide < -0.5 && uGlint.y > 0.0) {
          float band = exp(-pow((vCardUv.y + vCardUv.x * 0.35 - uGlint.x) * 9.0, 2.0));
          totalEmissiveRadiance += vec3(1.0, 0.95, 0.8) * band * uGlint.y * 0.55;
        }`);
  };
  material.customProgramCacheKey = () => `card2-${quality.physical}-${quality.normalMap}-${quality.sharpReads ?? 4}`;
  return { material, uniforms };
}
