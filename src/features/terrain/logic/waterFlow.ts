import { CHUNK_SIZE_XZ } from '@/constants';
import { BiomeManager } from './BiomeManager';
import { columnInfo } from './terrainShape';

/**
 * River current for one chunk's water: a coarse grid (every 4 m, 9 x 9 over
 * the chunk) of flow direction and strength, sampled by the water shader.
 *
 * Every column knows its signed distance from the middle of its river, so the
 * flow runs along the perpendicular of that field's gradient: continuous along a river and identical on
 * both sides of a chunk border (pure function of world position). Strength is
 * 1 in the channel and fades toward the valley rim; open sea has none.
 */
export const FLOW_GRID = 9;
export const FLOW_STEP = CHUNK_SIZE_XZ / (FLOW_GRID - 1);

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 1 in the channel, fading toward the valley's rim (`across`: distance from the middle, in half widths). */
const share = (across: number): number => 1 - smoothstep(0.5, 1.0, Math.abs(across) / 1.8);

/** The silt it carries, from bank to bank, thinning out in the sea beyond its mouth. */
const siltAt = (across: number): number => 1 - smoothstep(2.5, 6, Math.abs(across));

/** How silty the water at a place is: 0 the clear sea .. 1 a river. */
export const riverSilt = (x: number, z: number): number => { const c = columnInfo(x, z); return siltAt(c.river / c.riverHalf); };

/** Per grid point: flow direction x, z (unit) and strength 0..1; length FLOW_GRID^2 * 3. `silt` (FLOW_GRID^2) is filled in too when given. */
export function computeRiverFlow(cx: number, cz: number, silt?: Float32Array): Float32Array {
  const N = FLOW_GRID + 2; // one extra ring for the gradient
  const n = new Float32Array(N * N);
  const x0 = cx * CHUNK_SIZE_XZ, z0 = cz * CHUNK_SIZE_XZ;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const wx = x0 + (i - 1) * FLOW_STEP, wz = z0 + (j - 1) * FLOW_STEP;
      const c = columnInfo(wx, wz);
      n[i + j * N] = c.river / c.riverHalf;
    }
  }
  const out = new Float32Array(FLOW_GRID * FLOW_GRID * 3);
  for (let j = 0; j < FLOW_GRID; j++) {
    for (let i = 0; i < FLOW_GRID; i++) {
      const c = (i + 1) + (j + 1) * N;
      const gx = n[c + 1] - n[c - 1];
      const gz = n[c + N] - n[c - N];
      if (silt) silt[i + j * FLOW_GRID] = siltAt(n[c]);
      const len = Math.hypot(gx, gz);
      const o = (i + j * FLOW_GRID) * 3;
      if (len < 1e-9) continue;
      out[o] = -gz / len;
      out[o + 1] = gx / len;
      out[o + 2] = share(n[c]);
    }
  }
  return out;
}

/** Speed of the water in mid-river (m/s): how fast its ripples run (`currentSlope` in waterShader). */
export const RIVER_SPEED = 0.8;

/** The current where things float: the same field the water's picture is drawn from, kept per chunk. */
export class RiverCurrent {
  private readonly fields = new Map<string, Float32Array>();
  private world = '';
  clear(): void { this.fields.clear(); }
  at(x: number, z: number, out: { vx: number; vz: number }): void {
    const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ), key = `${cx},${cz}`;
    const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}`;
    if (world !== this.world) { this.fields.clear(); this.world = world; } // other land, other rivers
    let f = this.fields.get(key);
    if (!f) {
      if (this.fields.size > 80) this.fields.clear();
      this.fields.set(key, f = computeRiverFlow(cx, cz));
    }
    const u = (x - cx * CHUNK_SIZE_XZ) / FLOW_STEP, v = (z - cz * CHUNK_SIZE_XZ) / FLOW_STEP;
    const i = Math.min(FLOW_GRID - 2, Math.floor(u)), j = Math.min(FLOW_GRID - 2, Math.floor(v)), fu = u - i, fv = v - j;
    let vx = 0, vz = 0;
    for (const [a, b, w] of [[0, 0, (1 - fu) * (1 - fv)], [1, 0, fu * (1 - fv)], [0, 1, (1 - fu) * fv], [1, 1, fu * fv]]) {
      const o = (i + a + (j + b) * FLOW_GRID) * 3;
      vx += f[o] * f[o + 2] * w; vz += f[o + 1] * f[o + 2] * w;
    }
    out.vx = vx * RIVER_SPEED; out.vz = vz * RIVER_SPEED;
  }
}
