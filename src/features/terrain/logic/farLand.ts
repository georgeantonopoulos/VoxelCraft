import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { MaterialType } from '@/types';
import { TREE_VARIANTS, treeRotationY, treeVariant } from '@features/flora/logic/treeInstance';
import { BiomeManager, type BiomeType } from './BiomeManager';
import { TerrainService } from './terrainService';
import { columnInfo } from './terrainShape';
import { MAX_TREES_PER_CHUNK, TREE_CELL, rollTreeCell, treeRank, treeScale, treeSink, treeSlopeLimit, treeVariety } from './treePlacement';
import { TreeType } from './VegetationConfig';

/**
 * The land beyond the loaded chunks: a coarse height field and the trees on it,
 * from the same world functions the chunks are built with. Pure; runs in
 * `farLand.worker.ts`.
 */
export const FAR_TILE = 256;

/** Average linear albedo of each ground (measured from public/textures/ground). */
const TINT: Partial<Record<MaterialType, readonly [number, number, number]>> = {
  [MaterialType.STONE]: [0.13, 0.121, 0.106],
  [MaterialType.DIRT]: [0.115, 0.078, 0.05],
  [MaterialType.GRASS]: [0.09, 0.11, 0.035],
  [MaterialType.SAND]: [0.399, 0.325, 0.223],
  [MaterialType.SNOW]: [0.803, 0.819, 0.849],
  [MaterialType.RED_SAND]: [0.4, 0.166, 0.085],
  [MaterialType.ICE]: [0.52, 0.66, 0.74],
  [MaterialType.JUNGLE_GRASS]: [0.081, 0.081, 0.027],
};
/** Bedded rock (beddedRock in TriplanarShader darkens the scan). */
const ROCK = TINT[MaterialType.STONE]!;

/** Same numbers as the ground atlas (chunkPipeline's biome texture). */
export const BIOME_IDS: Record<BiomeType, number> = {
  PLAINS: 0, THE_GROVE: 1, DESERT: 2, RED_DESERT: 3, JUNGLE: 4, SNOW: 5, ICE_SPIKES: 6, MOUNTAINS: 7, BEACH: 8, SAVANNA: 9, SKY_ISLANDS: 10,
};

/** Which picture of a tree stands for (type, variant): a row of the far-tree sheet. */
export const FAR_TREE_ROWS: ReadonlyArray<{ type: TreeType; variant: number }> = Object.entries(TREE_VARIANTS)
  .flatMap(([type, count]) => Array.from({ length: count }, (_, variant) => ({ type: Number(type) as TreeType, variant })));
export const farTreeRow = (type: number, variant: number): number => {
  const i = FAR_TREE_ROWS.findIndex((r) => r.type === type && r.variant === variant);
  return i < 0 ? 0 : i;
};

export interface FarTile {
  /** World positions, normals; xyz tint + w turf share; biome id. */
  positions: Float32Array;
  normals: Float32Array;
  tint: Float32Array;
  biome: Float32Array;
  /** 1 where the ground is drained by a Root Hollow. */
  drained: Uint8Array;
  indices: Uint32Array;
  /** x, y, z, scale, sheet row, yaw. Stride FAR_TREE_STRIDE. */
  trees: Float32Array;
  minY: number;
  maxY: number;
}
export const FAR_TREE_STRIDE = 6;

/** Trees of one chunk as the generator would place them (ground read analytically). */
export function farTreesOfChunk(cx: number, cz: number, out: number[]): void {
  const ox = cx * CHUNK_SIZE_XZ, oz = cz * CHUNK_SIZE_XZ;
  const found: { rank: number; tree: number[] }[] = [];
  // The generator's cells start two metres before the chunk (its padding).
  for (let z = -2; z < CHUNK_SIZE_XZ - 2; z += TREE_CELL) {
    for (let x = -2; x < CHUNK_SIZE_XZ - 2; x += TREE_CELL) {
      const cell = rollTreeCell(ox + x, oz + z);
      if (!cell) continue;
      const lx = x + cell.offX, lz = z + cell.offZ;
      const wx = ox + lx, wz = oz + lz;
      const gx = Math.floor(wx), gz = Math.floor(wz);
      const y = TerrainService.getHeightAt(gx, gz);
      if (y <= WATER_LEVEL + 0.5) continue;
      if (BiomeManager.getSacredGroveInfo(wx, wz).inGrove) continue;
      const sx = columnInfo(gx + 1, gz).height - columnInfo(gx - 1, gz).height;
      const sz = columnInfo(gx, gz + 1).height - columnInfo(gx, gz - 1).height;
      const normalY = 2 / Math.hypot(sx, sz, 2);
      if (normalY < treeSlopeLimit(cell.biome)) continue;
      const variety = treeVariety(wx, y, wz);
      const type = cell.kind;
      found.push({
        rank: treeRank(wx, wz),
        tree: [wx, y - treeSink(normalY), wz, treeScale(cell.biome, variety) * cell.size, farTreeRow(type, treeVariant(type, lx, lz)), treeRotationY(lx, lz)],
      });
    }
  }
  if (found.length > MAX_TREES_PER_CHUNK) {
    found.sort((a, b) => a.rank - b.rank);
    found.length = MAX_TREES_PER_CHUNK;
  }
  for (const f of found) out.push(...f.tree);
}

/** Greens the drained ground of a tile where woken hollows gave it life (`lifeAt`). True when it holds any such ground. */
export function healTile(tile: Pick<FarTile, 'positions' | 'tint' | 'drained'>, lifeAt: (x: number, z: number) => number): boolean {
  const dirt = TINT[MaterialType.DIRT]!, grass = TINT[MaterialType.GRASS]!;
  let any = false;
  for (let v = 0; v < tile.drained.length; v++) {
    if (!tile.drained[v]) continue;
    any = true;
    const life = lifeAt(tile.positions[v * 3], tile.positions[v * 3 + 2]);
    for (let k = 0; k < 3; k++) tile.tint[v * 4 + k] = dirt[k] + (grass[k] - dirt[k]) * life;
    tile.tint[v * 4 + 3] = life;
  }
  return any;
}

/** One FAR_TILE square of land with vertices every `step` metres, plus a skirt that hides cracks between steps. */
export function buildFarTile(tx: number, tz: number, step: number, withTrees: boolean): FarTile {
  const n = FAR_TILE / step;
  const side = n + 1;
  const ox = tx * FAR_TILE, oz = tz * FAR_TILE;
  const count = side * side + side * 4;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const tint = new Float32Array(count * 4);
  const biome = new Float32Array(count);
  const drained = new Uint8Array(count);

  // One more column all round, so tiles agree on the normals of their edge.
  const wide = side + 2;
  const heights = new Float32Array(wide * wide);
  const climates: ReturnType<typeof columnInfo>['climate'][] = [];
  const barren: number[] = [];
  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) {
      const wx = ox + (i - 1) * step, wz = oz + (j - 1) * step;
      const c = columnInfo(wx, wz);
      // The true surface sits up to 6 m off the column height (overhangs). Its bumps are
      // ~16 m across, so only the finer steps can carry them.
      heights[i + j * wide] = step <= 8 ? TerrainService.getHeightAt(wx, wz) : c.height - 0.5;
      climates.push(c.climate);
      barren.push(c.groveMod.useBarrenMaterial ? 1 : 0);
    }
  }
  let minY = Infinity, maxY = -Infinity;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const v = i + j * side, w = i + 1 + (j + 1) * wide;
      const h = heights[w];
      const dx = (heights[w + 1] - heights[w - 1]) / (2 * step), dz = (heights[w + wide] - heights[w - wide]) / (2 * step);
      const len = Math.hypot(dx, 1, dz);
      positions[v * 3] = ox + i * step; positions[v * 3 + 1] = h; positions[v * 3 + 2] = oz + j * step;
      normals[v * 3] = -dx / len; normals[v * 3 + 1] = 1 / len; normals[v * 3 + 2] = -dz / len;
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;

      const c = climates[w];
      const land = BiomeManager.getBiomeFromMetrics(c.temp, c.humid, c.continent, c.erosion, h + 0.5); // the column height, as the generator reads it
      const material = barren[w] ? MaterialType.DIRT : BiomeManager.getGroundCover(land, c.temp, Math.hypot(dx, dz) * (1 + step * 0.02), 0);
      const base = TINT[material] ?? ROCK;
      // Coarse steps flatten cliffs, so rock starts earlier than up close.
      const rock = Math.min(1, Math.max(0, (Math.hypot(dx, dz) - 0.7) / 0.45));
      const turf = material === MaterialType.GRASS || material === MaterialType.JUNGLE_GRASS ? 1 - rock : 0;
      for (let k = 0; k < 3; k++) tint[v * 4 + k] = base[k] + (ROCK[k] - base[k]) * rock;
      tint[v * 4 + 3] = turf;
      biome[v] = BIOME_IDS[land];
      drained[v] = barren[w];
    }
  }

  const indices: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = i + j * side, b = a + 1, c = a + side, d = c + 1;
      // Split along the flatter diagonal: ridges stay sharp.
      if (Math.abs(positions[a * 3 + 1] - positions[d * 3 + 1]) < Math.abs(positions[b * 3 + 1] - positions[c * 3 + 1])) indices.push(a, c, d, a, d, b);
      else indices.push(a, c, b, b, c, d);
    }
  }
  // Skirt: the edge again, lower down.
  const edges: ((k: number) => number)[] = [(k) => k, (k) => k + n * side, (k) => k * side, (k) => n + k * side];
  edges.forEach((edge, e) => {
    const first = side * side + e * side;
    for (let k = 0; k < side; k++) {
      const from = edge(k), to = first + k;
      positions.copyWithin(to * 3, from * 3, from * 3 + 3);
      positions[to * 3 + 1] -= step * 1.5;
      normals.copyWithin(to * 3, from * 3, from * 3 + 3);
      tint.copyWithin(to * 4, from * 4, from * 4 + 4);
      biome[to] = biome[from];
      drained[to] = drained[from];
      if (k === 0) continue;
      const a = edge(k - 1), b = from, c = to - 1, d = to;
      if (e === 0 || e === 3) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  });

  const trees: number[] = [];
  if (withTrees) {
    const per = FAR_TILE / CHUNK_SIZE_XZ;
    for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) farTreesOfChunk(tx * per + i, tz * per + j, trees);
  }
  return { positions, normals, tint, biome, drained, indices: new Uint32Array(indices), trees: new Float32Array(trees), minY: minY - step * 1.5, maxY };
}
