import * as THREE from 'three';

/** Size of one repeat of the meadow map in metres. */
export const MEADOW_MAP_METERS = 256;
const SIZE = 512;

/**
 * Four soft tiling noises in one texture (0..1, uniform-ish): R broad drifts
 * (~100 m), G patches (~20 m), B tussocks (~2.5 m), A gusts (~30 m). One lookup
 * per blade instead of several into the 3D noise.
 */
let texture: THREE.DataTexture | null = null;

export function getMeadowMap(): THREE.DataTexture {
  if (texture) return texture;
  const data = new Uint8Array(SIZE * SIZE * 4);
  // [channel, cells per repeat, octaves]
  const layers: [number, number, number][] = [[0, 3, 4], [1, 13, 4], [2, 100, 2], [3, 9, 3]];
  for (const [channel, cells, octaves] of layers) {
    const field = tilingNoise(cells, octaves, 101 + channel * 37);
    let mean = 0;
    for (const v of field) mean += v;
    mean /= field.length;
    let dev = 0;
    for (const v of field) dev += (v - mean) ** 2;
    dev = Math.sqrt(dev / field.length);
    for (let i = 0; i < field.length; i++) {
      // Logistic curve of the normal score: spreads values evenly over 0..1.
      data[i * 4 + channel] = Math.round(255 / (1 + Math.exp(-1.7 * (field[i] - mean) / dev)));
    }
  }
  texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The gust passing over a place (0..1), as the shaders of the grass and flowers read it. */
export function gustAt(x: number, z: number, time: number): number {
  const data = getMeadowMap().image.data as Uint8Array, k = SIZE / MEADOW_MAP_METERS, m = SIZE - 1;
  const u = (x - 0.92 * time * 7) * k - 0.5, v = (z - 0.38 * time * 7) * k - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const at = (a: number, b: number) => data[((b & m) * SIZE + (a & m)) * 4 + 3] / 255;
  const g = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  const t = Math.min(1, Math.max(0, (g - 0.35) / 0.6));
  return t * t * (3 - 2 * t);
}

/** Height of the sward at a place (metres): `meadowAt(...).height` of shaders/meadowTint.ts, for things that stand in it. */
export function swardHeight(x: number, z: number, biome: number): number {
  const data = getMeadowMap().image.data as Uint8Array, m = SIZE - 1, k = SIZE / MEADOW_MAP_METERS;
  const o = ((Math.floor(z * k) & m) * SIZE + (Math.floor(x * k) & m)) * 4;
  const r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
  const ease = (lo: number, hi: number, v: number) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  const height = (0.27 + 0.25 * ease(0.15, 0.85, b * 0.6 + g * 0.4)) * (0.8 + 0.4 * ease(0.2, 0.8, r * 0.6 + g * 0.4));
  return height * (biome === 9 ? 1.8 : biome === 7 ? 0.6 : biome === 4 ? 1.15 : 1);
}

function tilingNoise(cells: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 1;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    if (n > SIZE / 2) break;
    const grid = new Float32Array(n * n);
    let s = seed + o * 977;
    for (let i = 0; i < grid.length; i++) { s = (s * 16807) % 2147483647; grid[i] = s / 2147483647; }
    for (let y = 0; y < SIZE; y++) {
      const gy = (y / SIZE) * n, iy = Math.floor(gy), fy = fade(gy - iy);
      const r0 = (iy % n) * n, r1 = ((iy + 1) % n) * n;
      for (let x = 0; x < SIZE; x++) {
        const gx = (x / SIZE) * n, ix = Math.floor(gx), fx = fade(gx - ix);
        const c0 = ix % n, c1 = (ix + 1) % n;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * fx;
        const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * fx;
        out[y * SIZE + x] += (a + (b - a) * fy) * amp;
      }
    }
    amp *= 0.5;
  }
  return out;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
