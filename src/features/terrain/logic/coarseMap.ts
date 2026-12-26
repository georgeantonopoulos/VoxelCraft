import * as THREE from 'three';
import { getNoiseSeed } from '@core/math/noise';
import { BiomeManager } from './BiomeManager';

/**
 * Something about the land that changes over hundreds of metres, kept round the
 * player as a map that wraps (like the ground atlas, only coarse), for shaders.
 * Four numbers of 0..1 per texel. Never saved; worked out as the player moves.
 */
/** Texels nearest the middle that are there at once after a jump, and the time a frame gives to the others (ms). */
const AT_ONCE = 800, A_FRAME = 1.5;

export class CoarseMap {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  readonly texture: THREE.DataTexture;
  /** Which square of the world each texel was worked out for. */
  private readonly of: Float64Array;
  private world = '';
  private at = { i: NaN, j: NaN, next: 0 };
  /** Every texel as steps from the middle, the nearest first. */
  private readonly order: Int16Array;

  /** `step`: metres per texel, `side`: texels across (a whole power of two). */
  constructor(private readonly step: number, private readonly side: number, private readonly ask: (x: number, z: number) => [number, number, number, number]) {
    this.bytes = new Uint8Array(side * side * 4);
    this.of = new Float64Array(side * side * 2).fill(NaN);
    const steps = Array.from({ length: side * side }, (_, n) => [(n % side) - side / 2, Math.floor(n / side) - side / 2]);
    this.order = Int16Array.from(steps.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]).flat());
    this.texture = new THREE.DataTexture(this.bytes, side, side, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Once a frame. At first, and after a jump, what is near at once and the rest within a few seconds: some lands are slow to ask. */
  follow(x: number, z: number): void {
    const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}:${getNoiseSeed()}`, i = Math.round(x / this.step), j = Math.round(z / this.step);
    if (world !== this.world) { this.world = world; this.of.fill(NaN); this.bytes.fill(0); this.at.i = NaN; }
    let atOnce = 0;
    if (i !== this.at.i || j !== this.at.j) {
      if (!(Math.abs(i - this.at.i) + Math.abs(j - this.at.j) < 8)) atOnce = AT_ONCE;
      this.at = { i, j, next: 0 };
    }
    if (this.at.next < this.order.length / 2) this.fill(atOnce);
  }

  private wrap(v: number): number { return ((v % this.side) + this.side) % this.side; }

  private fill(atOnce: number): void {
    const from = performance.now();
    let any = false;
    for (; this.at.next < this.order.length / 2; this.at.next++) {
      const n = this.at.next, i = this.at.i + this.order[n * 2], j = this.at.j + this.order[n * 2 + 1], o = this.wrap(j) * this.side + this.wrap(i);
      if (this.of[o * 2] === i && this.of[o * 2 + 1] === j) continue;
      if (n >= atOnce && performance.now() - from > A_FRAME) break;
      this.of[o * 2] = i; this.of[o * 2 + 1] = j;
      this.bytes.set(this.ask((i + 0.5) * this.step, (j + 0.5) * this.step).map((v) => Math.round(v * 255)), o * 4);
      any = true;
    }
    if (any) this.texture.needsUpdate = true;
  }

  /** Asks again, a little every frame, everywhere or within `reach` of a place: what it tells of has changed. */
  again(x = 0, z = 0, reach = Infinity): void {
    for (let o = 0; o < this.of.length; o += 2) {
      if (reach === Infinity || Math.hypot((this.of[o] + 0.5) * this.step - x, (this.of[o + 1] + 0.5) * this.step - z) < reach) this.of[o] = NaN;
    }
    this.at.next = 0;
  }

  /** The texel of a place. For tests and tools. */
  read(x: number, z: number): number[] {
    const o = (this.wrap(Math.floor(z / this.step)) * this.side + this.wrap(Math.floor(x / this.step))) * 4;
    return Array.from(this.bytes.subarray(o, o + 4), (v) => v / 255);
  }
}
