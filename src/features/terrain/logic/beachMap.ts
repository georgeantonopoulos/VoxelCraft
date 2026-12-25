import * as THREE from 'three';
import { getNoiseSeed } from '@core/math/noise';
import { BiomeManager } from './BiomeManager';
import { beachAt } from './beaches';

/**
 * The beaches round the player as a map that wraps (like the ground atlas, only
 * coarse: their kind changes over hundreds of metres). Ground, water and stones
 * read the same numbers from it. Never saved; worked out as the player moves.
 */
const STEP = 16, SIDE = 64, METERS = STEP * SIDE, ROWS_A_FRAME = 4;
const wrap = (v: number): number => ((v % SIDE) + SIDE) % SIDE;

export class BeachMap {
  private readonly bytes = new Uint8Array(SIDE * SIDE * 4);
  readonly texture = new THREE.DataTexture(this.bytes, SIDE, SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  /** Which square of the world each texel was worked out for. */
  private readonly of = new Float64Array(SIDE * SIDE * 2).fill(NaN);
  private world = '';
  private at = { i: NaN, j: NaN, row: 0 };

  constructor() {
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Once a frame. At first, and after a jump, all of it at once (a few ms): a beach must not change under the eyes. */
  follow(x: number, z: number): void {
    const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}:${getNoiseSeed()}`, i = Math.round(x / STEP), j = Math.round(z / STEP);
    if (world !== this.world) { this.world = world; this.of.fill(NaN); this.at.i = NaN; }
    if (i !== this.at.i || j !== this.at.j) {
      const jumped = !(Math.abs(i - this.at.i) + Math.abs(j - this.at.j) < 8);
      this.at = { i, j, row: 0 };
      if (jumped) { this.rows(SIDE); return; }
    }
    if (this.at.row < SIDE) this.rows(ROWS_A_FRAME);
  }

  private rows(count: number): void {
    let any = false;
    for (let n = 0; n < count && this.at.row < SIDE; n++, this.at.row++) {
      const j = this.at.j - SIDE / 2 + this.at.row;
      for (let k = 0; k < SIDE; k++) {
        const i = this.at.i - SIDE / 2 + k, o = wrap(j) * SIDE + wrap(i);
        if (this.of[o * 2] === i && this.of[o * 2 + 1] === j) continue;
        const b = beachAt((i + 0.5) * STEP, (j + 0.5) * STEP);
        this.of[o * 2] = i; this.of[o * 2 + 1] = j;
        this.bytes.set([b.pebble * 255, b.tone * 255, b.coarse * 255, b.sea * 255].map(Math.round), o * 4);
        any = true;
      }
    }
    if (any) this.texture.needsUpdate = true;
  }

  /** The texel of a place: pebble, tone, coarse, sea (0..1). For tests and tools; rules ask `beachAt`. */
  read(x: number, z: number): number[] {
    const o = (wrap(Math.floor(z / STEP)) * SIDE + wrap(Math.floor(x / STEP))) * 4;
    return Array.from(this.bytes.subarray(o, o + 4), (v) => v / 255);
  }
}

export const beachMap = new BeachMap();
if (typeof window !== 'undefined') (window as unknown as { __beach?: unknown }).__beach = { at: beachAt, map: beachMap };

export const BEACH_MAP_GLSL = /* glsl */ `
  uniform sampler2D uBeach;
  // x pebbles, y tone (0 grey, 0.5 golden, 1 pale), z coarse, w open sea
  vec4 beachAt(vec2 xz) { return textureLod(uBeach, xz / ${METERS.toFixed(1)}, 0.0); }
`;
