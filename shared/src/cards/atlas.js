// The card faces as one texture array of 56 layers: the 54 faces (0-51 rank * 4 + suit, 52 the black joker, 53 the red joker), then the
// two backs (54 green for deck 0, 55 red for deck 1). Each layer is drawn with Canvas2D on demand, when a card first shows it, and the
// rest in idle time, the backs first; a few are drawn and uploaded at a time, so the first frame never waits for 56 drawings.
//
// One array for every card means the whole deck, two packs included, stays one draw call, and a face is drawn once however many copies
// of it are on the table. Cards in your hand read the same layers (the material's four sharp reads keep them crisp).

import { DataArrayTexture, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType, ClampToEdgeWrapping } from 'three';
import { drawFace, drawBack } from './faces.js';
import { BACK_LAYERS, ATLAS_LAYERS, FACES } from '../table/layout.js';

export { BACK_LAYERS, ATLAS_LAYERS };

function makeArray(width, layers, anisotropy) {
  const height = Math.round(width * 1.4);
  const data = new Uint8Array(width * height * 4 * layers);
  const texture = new DataArrayTexture(data, width, height, layers);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return { texture, data, width, height };
}

export class CardAtlas {
  /** size: a layer's width in px (height × 1.4); request(): asks the stage for a frame once new layers are uploaded */
  constructor({ size, anisotropy = 4, fourColor = false, request = () => {} }) {
    this.array = makeArray(size, ATLAS_LAYERS, anisotropy);
    this.fourColor = fourColor;
    this.bigIndex = false;
    this.request = request;
    /** 1 for each layer drawn */
    this.drawn = new Uint8Array(ATLAS_LAYERS);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.array.width;
    this.canvas.height = this.array.height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.idle = null;
  }

  get texture() { return this.array.texture; }

  draw(layer) {
    const { width, height, data, texture } = this.array;
    if (layer >= FACES) drawBack(this.ctx, width, height, layer - FACES);
    else drawFace(this.ctx, layer, width, height, { fourColor: this.fourColor, bigIndex: this.bigIndex });
    data.set(this.ctx.getImageData(0, 0, width, height).data, layer * width * height * 4);
    texture.addLayerUpdate(layer);
    texture.needsUpdate = true;
  }

  /** Draws these layers now if they aren't yet (faces 0-53, backs 54 and 55) */
  ensure(layers) {
    let changed = false;
    for (const layer of layers) {
      if (!(layer >= 0 && layer < ATLAS_LAYERS) || this.drawn[layer]) continue;
      this.draw(layer);
      this.drawn[layer] = 1;
      changed = true;
    }
    if (changed) this.request();
  }

  /** Draws the rest a few at a time when the page is idle: the backs first, then the faces in order */
  fillIdle() {
    if (this.idle) return;
    const order = [...BACK_LAYERS, ...Array.from({ length: FACES }, (_, f) => f)];
    const next = () => {
      this.idle = null;
      const todo = order.filter((layer) => !this.drawn[layer]).slice(0, 4);
      if (!todo.length) return;
      this.ensure(todo);
      this.idle = idle(next);
    };
    this.idle = idle(next);
  }

  /**
   * Redraws the faces in four colours or two. `showing`: the faces on screen now (DeckView.facesShown()), redrawn at once; without it,
   * the first dozen drawn. The rest follow in idle time; the backs stay.
   */
  setFourColor(on, showing = null) {
    if (this.fourColor === !!on) return;
    this.fourColor = !!on;
    this.redrawFaces(showing);
  }

  /** The big-index faces (faces.js: BIG_INDEX_SHARE) on or off: a game turns them on where its cards are too small to read otherwise */
  setBigIndex(on, showing = null) {
    if (this.bigIndex === !!on) return;
    this.bigIndex = !!on;
    this.redrawFaces(showing);
  }

  redrawFaces(showing) {
    const was = this.drawn;
    this.drawn = new Uint8Array(ATLAS_LAYERS);
    for (const layer of BACK_LAYERS) this.drawn[layer] = was[layer];
    const now = showing ?? [...was.keys()].filter((layer) => was[layer] && layer < FACES).slice(0, 12);
    this.ensure(now.filter((layer) => layer < FACES));
    this.fillIdle();
  }
}

const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 30));
