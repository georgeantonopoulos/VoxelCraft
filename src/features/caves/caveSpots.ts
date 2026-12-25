import { ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, CHUNK_SIZE_XZ } from '@/constants';

/**
 * Where the caves are: the hollows in the voxels of one chunk, column by
 * column, each with its roof, its floor and how much daylight finds its way in
 * (the baked light grid knows). What lives in caves asks this and nothing else.
 */
export interface CaveSpot {
  x: number; z: number;
  roof: number; floor: number;
  /** Rock and earth over the roof (metres). */
  cover: number;
  /** Daylight at the roof and at the floor: 0 none .. 1 open sky. */
  dayUp: number; dayDown: number;
  /** Light of glowing plants there, beyond what the sky gives (0..1). */
  glowUp?: number; glowDown?: number;
}

export interface CaveChunk { cx: number; cz: number; density: Float32Array; material?: Uint8Array; lightGrid?: Uint8Array }

/** Least height of a hollow worth living in, and least rock over it (metres). */
const HIGH = 1.6, ROOFED = 1.5;

/** Only the sky is red as well as blue: plants that glow have hardly any. */
const daylight = (grid: Uint8Array | undefined, x: number, y: number, z: number): number => {
  if (!grid?.length) return 0;
  const gy = Math.max(0, Math.min(31, Math.floor((y - MESH_Y_OFFSET) / 4)));
  return grid[((x >> 2) + gy * 8 + (z >> 2) * 8 * 32) * 4] / 255;
};

const glow = (grid: Uint8Array | undefined, x: number, y: number, z: number): number => {
  if (!grid?.length) return 0;
  const gy = Math.max(0, Math.min(31, Math.floor((y - MESH_Y_OFFSET) / 4))), i = ((x >> 2) + gy * 8 + (z >> 2) * 8 * 32) * 4;
  return (Math.max(grid[i], grid[i + 1], grid[i + 2]) - Math.min(grid[i], grid[i + 1], grid[i + 2])) / 255;
};

/** Every hollow under some rows of a chunk (all of it: 0 to 32), one entry per metre of ground, added to `out`. */
export function scanRows(c: CaveChunk, from: number, to: number, out: CaveSpot[] = []): CaveSpot[] {
  const d = c.density, up = TOTAL_SIZE_XZ;
  for (let z = from; z < Math.min(to, CHUNK_SIZE_XZ); z++) for (let x = 0; x < CHUNK_SIZE_XZ; x++) {
    const at = x + PAD + (z + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
    let y = TOTAL_SIZE_Y - 2, top = NaN, roof = NaN;
    for (; y > PAD; y--) {
      const here = d[at + y * up] > ISO_LEVEL, above = d[at + (y + 1) * up] > ISO_LEVEL;
      if (here === above) continue;
      const lo = d[at + y * up], hi = d[at + (y + 1) * up], line = y - PAD + MESH_Y_OFFSET + (ISO_LEVEL - lo) / (hi - lo);
      if (here) {
        if (roof === roof && roof - line >= HIGH && top - roof >= ROOFED) {
          out.push({ x: c.cx * CHUNK_SIZE_XZ + x, z: c.cz * CHUNK_SIZE_XZ + z, roof, floor: line, cover: top - roof, dayUp: daylight(c.lightGrid, x, roof - 0.5, z), dayDown: daylight(c.lightGrid, x, line + 0.5, z), glowUp: glow(c.lightGrid, x, roof - 0.5, z), glowDown: glow(c.lightGrid, x, line + 0.5, z) });
        }
        if (top !== top) top = line;
        roof = NaN;
      } else if (top === top) roof = line;
    }
  }
  return out;
}
