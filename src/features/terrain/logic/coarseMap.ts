import * as THREE from 'three';
import { getNoiseSeed } from '@core/math/noise';
import { BiomeManager } from './BiomeManager';

/**
 * Something about the land that changes over hundreds of metres, kept round the
 * player as a map that wraps (like the ground atlas, only coarse), for shaders.
 * Four numbers of 0..1 per texel. Never saved; worked out as the player moves.
 */
const ROWS_A_FRAME = 4;

export class CoarseMap {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  readonly texture: THREE.DataTexture;
  /** Which square of the world each texel was worked out for. */
  private readonly of: Float64Array;
  private world = '';
  private at = { i: NaN, j: NaN, row: 0 };

  /** `step`: metres per texel, `side`: texels across (a whole power of two). */
  constructor(private readonly step: number, private readonly side: number, private readonly ask: (x: number, z: number) => [number, number, number, number]) {
    this.bytes = new Uint8Array(side * side * 4);
    this.of = new Float64Array(side * side * 2).fill(NaN);
    this.texture = new THREE.DataTexture(this.bytes, side, side, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Once a frame. At first, and after a jump, all of it at once (a few ms): nothing of it may change under the eyes. */
  follow(x: number, z: number): void {
    const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}:${getNoiseSeed()}`, i = Math.round(x / this.step), j = Math.round(z / this.step);
    if (world !== this.world) { this.world = world; this.of.fill(NaN); this.at.i = NaN; }
    if (i !== this.at.i || j !== this.at.j) {
      const jumped = !(Math.abs(i - this.at.i) + Math.abs(j - this.at.j) < 8);
      this.at = { i, j, row: 0 };
      if (jumped) { this.rows(this.side); return; }
    }
    if (this.at.row < this.side) this.rows(ROWS_A_FRAME);
  }

  private wrap(v: number): number { return ((v % this.side) + this.side) % this.side; }

  private rows(count: number): void {
    let any = false;
    for (let n = 0; n < count && this.at.row < this.side; n++, this.at.row++) {
      const j = this.at.j - this.side / 2 + this.at.row;
      for (let k = 0; k < this.side; k++) {
        const i = this.at.i - this.side / 2 + k, o = this.wrap(j) * this.side + this.wrap(i);
        if (this.of[o * 2] === i && this.of[o * 2 + 1] === j) continue;
        this.of[o * 2] = i; this.of[o * 2 + 1] = j;
        this.bytes.set(this.ask((i + 0.5) * this.step, (j + 0.5) * this.step).map((v) => Math.round(v * 255)), o * 4);
        any = true;
      }
    }
    if (any) this.texture.needsUpdate = true;
  }

  /** Asks everywhere again, a few rows a frame: what it tells of has changed. */
  again(): void { this.of.fill(NaN); this.at.row = 0; }

  /** The texel of a place. For tests and tools. */
  read(x: number, z: number): number[] {
    const o = (this.wrap(Math.floor(z / this.step)) * this.side + this.wrap(Math.floor(x / this.step))) * 4;
    return Array.from(this.bytes.subarray(o, o + 4), (v) => v / 255);
  }
}
