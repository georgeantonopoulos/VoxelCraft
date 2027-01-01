import * as THREE from 'three';
import { CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, WATER_LEVEL } from '@/constants';
import { TINT } from '@features/terrain/logic/tint';
import { MaterialType } from '@/types';
import { NET } from '@core/render/bounce';

/**
 * A coarse model of what stands round the player, for the light that bounces (`core/render/bounce.ts`): each cell says
 * how full it is and of what colour. Land from the voxels, crowns and builds as plain shapes (`Shape`). It wraps round
 * like a tile, and is brought up to date a few columns a frame, only where something changed.
 */

type Rgb = readonly [number, number, number];
/** Turf with its flowers, earth and litter, seen as a whole; open water, which gives little back. */
export const TURF: Rgb = [0.13, 0.125, 0.07], WATER: Rgb = [0.045, 0.06, 0.065];
const ROCK: Rgb = [0.13, 0.121, 0.106];
/** Colour of each kind of ground as light sees it. */
const colourOf = (m: number): Rgb => (m === MaterialType.GRASS || m === MaterialType.JUNGLE_GRASS ? TURF : m === MaterialType.WATER ? WATER
  : m === MaterialType.TERRACOTTA ? [0.27, 0.12, 0.07] : m === MaterialType.CLAY ? [0.2, 0.15, 0.11] : m === MaterialType.OBSIDIAN ? [0.02, 0.02, 0.025] : TINT[m as MaterialType] ?? ROCK);
const COLOURS = Array.from({ length: 32 }, (_, m) => colourOf(m));

/** Something that is not land. `full`: how much of a cell of this size round a place it fills (0..1). */
export interface Shape {
  min: Rgb; max: Rgb; colour: Rgb;
  full(x: number, y: number, z: number, cell: number): number;
}

/** A crown: light goes through it in part, `thick` of it lost in each metre. */
export const crownShape = (x: number, y: number, z: number, wide: number, high: number, thick: number, colour: Rgb): Shape => ({
  min: [x - wide, y - high, z - wide], max: [x + wide, y + high, z + wide], colour,
  full: (px, py, pz, cell) => {
    const a = (px - x) / wide, b = (py - y) / high, c = (pz - z) / wide, r = Math.sqrt(a * a + b * b + c * c);
    return r >= 1 ? 0 : (1 - Math.exp(-thick * cell)) * Math.min(1, (1 - r) * 3);
  },
});

const turned = new THREE.Vector3();
/** A board, log or wall. Thin things still stop the light: they count a little thicker than they are. */
export const boxShape = (centre: THREE.Vector3, turn: THREE.Quaternion, half: THREE.Vector3, colour: Rgb): Shape => {
  const back = turn.clone().invert(), m = new THREE.Matrix4().makeRotationFromQuaternion(turn).elements;
  const reach = [0, 1, 2].map((i) => Math.abs(m[i]) * half.x + Math.abs(m[i + 4]) * half.y + Math.abs(m[i + 8]) * half.z + EXTRA);
  return {
    min: [centre.x - reach[0], centre.y - reach[1], centre.z - reach[2]], max: [centre.x + reach[0], centre.y + reach[1], centre.z + reach[2]], colour,
    full: (x, y, z, cell) => {
      let inside = 0;
      for (let k = 0; k < 27; k++) {
        turned.set(x + ((k % 3) - 1) * cell / 3 - centre.x, y + ((Math.floor(k / 3) % 3) - 1) * cell / 3 - centre.y, z + (Math.floor(k / 9) - 1) * cell / 3 - centre.z).applyQuaternion(back);
        if (Math.abs(turned.x) <= half.x + EXTRA && Math.abs(turned.y) <= half.y && Math.abs(turned.z) <= half.z + EXTRA) inside++;
      }
      return Math.min(1, (inside / 27) * 2);
    },
  };
};
const EXTRA = 0.15;

export interface Land { density: Float32Array; material: Uint8Array; /** Another number whenever it, or what stands on it, changed. */ stamp: number; shapes: readonly Shape[] }
export type LandOf = (cx: number, cz: number) => Land | null;

const { wide: N, high: H } = NET;
/** The cell of the world that lies at place `i` of a tile of `size` round `middle`. Repeated in the shader (TRACE_FRAGMENT). */
export const cellAt = (i: number, middle: number, size: number): number => i + size * Math.floor((middle - i) / size + 0.5);

export class Matter {
  readonly data = new Uint8Array(N * H * N * 4);
  readonly texture = new THREE.Data3DTexture(this.data, N, H, N);
  /** Middle cell. */
  readonly middle = new THREE.Vector3(1e6, 0, 0);
  /** What each column holds: cell x, cell z, middle height, stamp of its land. */
  private readonly holds = new Float64Array(N * N * 4).fill(NaN);
  private cursor = 0;
  private stale = true;
  private unsent = 0;

  constructor(readonly cell: number) {
    this.texture.format = THREE.RGBAFormat;
    this.texture.wrapS = this.texture.wrapT = this.texture.wrapR = THREE.RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /** Something in the world changed: look at every column again. */
  look(): void { this.stale = true; }
  get settled(): boolean { return !this.stale && this.unsent === 0; }

  /** Follow the player. True when he is somewhere else altogether. */
  follow(x: number, y: number, z: number): boolean {
    const m = this.middle, cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    // Up and down in steps: each one is a new layer in every column.
    const cy = Math.abs(y / this.cell - m.y) > 3 ? Math.round(y / this.cell) : m.y;
    const far = Math.abs(cx - m.x) > N / 4 || Math.abs(cz - m.z) > N / 4 || Math.abs(cy - m.y) > H / 3;
    if (cx !== m.x || cz !== m.z || cy !== m.y) { m.set(cx, cy, cz); this.stale = true; }
    return far;
  }

  /** Bring columns up to date for about `ms` milliseconds. */
  work(land: LandOf, ms: number, now: () => number = () => performance.now()): void {
    if (this.stale) {
      const until = now() + ms, { middle, holds, cell } = this;
      let looked = 0, done = 0, key = NaN, here: Land | null = null;
      for (; looked < N * N; looked++) {
        const c = this.cursor, i = c % N, k = Math.floor(c / N), o = c * 4;
        const x = cellAt(i, middle.x, N), z = cellAt(k, middle.z, N), cx = Math.floor((x + 0.5) * cell / CHUNK_SIZE_XZ), cz = Math.floor((z + 0.5) * cell / CHUNK_SIZE_XZ);
        if (key !== cx * 65536 + cz) { key = cx * 65536 + cz; here = land(cx, cz); }
        const stamp = here?.stamp ?? -1;
        if (holds[o] !== x || holds[o + 1] !== z || holds[o + 2] !== middle.y || holds[o + 3] !== stamp) {
          if (done > 0 && done % 8 === 0 && now() > until) break;
          this.fill(i, k, x, z, cx, cz, here);
          holds[o] = x; holds[o + 1] = z; holds[o + 2] = middle.y; holds[o + 3] = stamp;
          done++;
        }
        this.cursor = (c + 1) % (N * N);
      }
      if (looked === N * N && done === 0) this.stale = false;
      if (done > 0) this.unsent++;
    }
    // The whole map goes over at once, so not for every few columns.
    if (this.unsent > 0 && (!this.stale || this.unsent >= 6)) { this.texture.needsUpdate = true; this.unsent = 0; }
  }

  private fill(i: number, k: number, x: number, z: number, cx: number, cz: number, land: Land | null): void {
    const { data, cell, middle } = this, wx = (x + 0.5) * cell, wz = (z + 0.5) * cell;
    const near = land ? land.shapes.filter((s) => wx + cell > s.min[0] && wx - cell < s.max[0] && wz + cell > s.min[2] && wz - cell < s.max[2]) : [];
    const row = TOTAL_SIZE_XZ, sheet = TOTAL_SIZE_XZ * TOTAL_SIZE_Y, spread = cell > 1 ? 1 : 0;
    const gx = wx - cx * CHUNK_SIZE_XZ + PAD - 0.5, gz = wz - cz * CHUNK_SIZE_XZ + PAD - 0.5; // the corner below
    for (let j = 0; j < H; j++) {
      const wy = (cellAt(j, middle.y, H) + 0.5) * cell, o = (i + j * N + k * N * H) * 4;
      let r = 0, g = 0, b = 0, full = 0;
      if (land) {
        const gy = wy - MESH_Y_OFFSET + PAD - 0.5;
        if (gy < 1) { full = 1; r = ROCK[0]; g = ROCK[1]; b = ROCK[2]; } else if (gy < TOTAL_SIZE_Y - 3) {
          // Eight corners round the middle of the cell; the topmost solid one gives the colour.
          let sum = 0, top = -1, at = 0;
          for (let n = 0; n < 8; n++) {
            const vx = Math.floor(gx) + (n & 1 ? 1 + spread : -spread), vy = Math.floor(gy) + (n & 4 ? 1 + spread : -spread), vz = Math.floor(gz) + (n & 2 ? 1 + spread : -spread);
            const v = Math.min(row - 1, Math.max(0, vx)) + vy * row + Math.min(row - 1, Math.max(0, vz)) * sheet, d = land.density[v];
            sum += Math.min(1, Math.max(0, (d - ISO_LEVEL) * 1.6 + 0.5));
            if (d > ISO_LEVEL && vy > top) { top = vy; at = v; }
          }
          full = sum / 8;
          if (full > 0.02) {
            const c = top >= 0 && wy > WATER_LEVEL - 1 ? COLOURS[land.material[at] & 31] : top >= 0 ? WATER : ROCK;
            r = c[0] * full; g = c[1] * full; b = c[2] * full;
          }
        }
      }
      if (full < 0.98) for (const s of near) {
        if (wy + cell < s.min[1] || wy - cell > s.max[1]) continue;
        const more = s.full(wx, wy, wz, cell) * (1 - full);
        full += more; r += s.colour[0] * more; g += s.colour[1] * more; b += s.colour[2] * more;
      }
      data[o] = Math.min(255, r * 255 + 0.5); data[o + 1] = Math.min(255, g * 255 + 0.5); data[o + 2] = Math.min(255, b * 255 + 0.5); data[o + 3] = Math.min(255, full * 255 + 0.5);
    }
  }

  dispose(): void { this.texture.dispose(); }
}
