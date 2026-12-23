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
