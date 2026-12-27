import { WATER_LEVEL } from '@/constants';
import { hash01 } from '@core/math/noise';
import { BiomeManager } from './BiomeManager';
import { TerrainService } from './terrainService';
import { columnInfo } from './terrainShape';
import { rollTreeCell, TREE_CELL } from './treePlacement';

/**
 * Rings of standing stones: something to walk toward. They stand on open
 * hilltops the land already has, and never change it (no GEN_VERSION): where
 * they are is worked out from the same functions the land is made with.
 * Pure: a function of the world's seed and type alone.
 */
export const RING = {
  /** At most one ring in each square of this side (metres). */
  cell: 640,
  /** How far the search looks between its first guesses. */
  stride: 40,
  /** The top must stand this much above the land 90 m around it. */
  rise: 5,
  /** It must have fewer trees than this within 50 m, to be seen from afar. */
  trees: 45,
  /** Most the ground may differ across the ring. */
  level: 2.6,
  /** How many different stones there are (standingStone.ts makes them). */
  shapes: 7,
};

export interface Stone {
  /** Its number in the ring, whichever others are gone. */
  n: number;
  x: number;
  z: number;
  /** Height of the ground it stands on. */
  y: number;
  shape: number;
  /** Metres from foot to top, as it stands. */
  tall: number;
  yaw: number;
  /** How far it leans over (radians), and to which side. */
  lean: number;
  leanTo: number;
  /** Fallen: it lies in the grass, half sunk. */
  fallen: boolean;
}

export interface StoneRing {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  stones: Stone[];
}

export const stonesKey = (seed: number, worldType: string): string => `vc-stones-v1-${seed}:${worldType}`;

/** What there is to notice about a ring just now. `sun`: height of the sun, -1..1. */
export const ringMood = (sun: number, rain: number, inside: boolean): 'inside' | 'rain' | 'night' | 'low' | 'day' => (
  sun < -0.12 ? 'night' : rain > 0.4 ? 'rain' : sun < 0.28 ? 'low' : inside ? 'inside' : 'day');

const height = (x: number, z: number): number => columnInfo(x, z).height;

/** Metres this place stands above the land around it. */
const riseAt = (x: number, z: number, h: number): number => {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += height(x + Math.cos(i * 0.7854) * 90, z + Math.sin(i * 0.7854) * 90);
  return h - sum / 8;
};

/** Counts the trees within `reach`, up to `most`. Tree cells start two metres before each chunk, every TREE_CELL metres. */
export const treesRound = (x: number, z: number, reach: number, most: number): number => {
  const from = (v: number) => Math.floor((v + 2) / TREE_CELL) * TREE_CELL - 2;
  let trees = 0;
  for (let tz = from(z - reach); tz <= z + reach; tz += TREE_CELL) {
    for (let tx = from(x - reach); tx <= x + reach; tx += TREE_CELL) {
      const tree = rollTreeCell(tx, tz);
      if (tree && Math.hypot(tx + tree.offX - x, tz + tree.offZ - z) < reach && ++trees >= most) return trees;
    }
  }
  return trees;
};

/** Open, level, dry ground without a tree on it. */
const openGround = (x: number, z: number, radius: number): boolean => {
  if (BiomeManager.getSacredGroveInfo(x, z).inGrove) return false;
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 12; i++) for (const r of [radius * 0.5, radius + 1.5]) {
    const h = height(x + Math.cos(i * 0.5236) * r, z + Math.sin(i * 0.5236) * r);
    low = Math.min(low, h); high = Math.max(high, h);
  }
  if (low < WATER_LEVEL + 3 || high - low > RING.level) return false;
  return treesRound(x, z, radius + 3.5, 1) === 0;
};

const stonesOf = (x: number, z: number, radius: number): Stone[] => {
  const roll = (i: number, salt: number) => hash01(x, i, z, salt);
  const count = 8 + Math.floor(roll(0, 9101) * 4), turn = roll(0, 9102) * Math.PI * 2;
  const missing = Math.floor(roll(0, 9103) * count), fallen = Math.floor(roll(0, 9104) * count), great = Math.floor(roll(0, 9105) * count);
  const stones: Stone[] = [];
  for (let i = 0; i < count; i++) {
    if (i === missing && i !== great) continue; // carried off, long ago
    const a = turn + ((i + (roll(i, 9106) - 0.5) * 0.35) / count) * Math.PI * 2, r = radius * (0.95 + roll(i, 9107) * 0.1);
    const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r, down = i === fallen && i !== great;
    stones.push({
      n: i,
      x: sx, z: sz, y: TerrainService.getHeightAt(sx, sz),
      shape: Math.floor(roll(i, 9108) * RING.shapes),
      tall: i === great ? 3.6 + roll(i, 9109) * 0.6 : 1.3 + roll(i, 9109) ** 1.4 * 1.9,
      yaw: -a + Math.PI / 2 + (roll(i, 9110) - 0.5) * 0.7, // broad side to the middle
      lean: 0.04 + roll(i, 9111) ** 1.5 * 0.34, leanTo: roll(i, 9112) * Math.PI * 2,
      fallen: down,
    });
  }
  return stones;
};

/** The ring of one RING.cell square, if it has one. Takes tens of milliseconds: asked in a worker (`stoneRings.worker.ts`). */
export const findRing = (ix: number, iz: number): StoneRing | null => {
  const x0 = ix * RING.cell, z0 = iz * RING.cell;
  const guesses: { x: number; z: number; rise: number }[] = [];
  for (let dz = RING.stride; dz < RING.cell; dz += RING.stride) for (let dx = RING.stride; dx < RING.cell; dx += RING.stride) {
    const x = x0 + dx, z = z0 + dz, h = height(x, z);
    if (h < WATER_LEVEL + 6) continue;
    // Higher than its four neighbours: near a top.
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => height(x + a * RING.stride, z + b * RING.stride) > h)) continue;
    guesses.push({ x, z, rise: riseAt(x, z, h) });
  }
  guesses.sort((a, b) => b.rise - a.rise);
  // Of the tops that are high enough, the barest: a ring among trees is found by nobody.
  let best: { x: number; z: number; radius: number } | null = null, fewest = RING.trees;
  for (const g of guesses.slice(0, 8)) {
    if (g.rise < RING.rise * 0.6) break;
    let { x, z } = g, h = height(x, z);
    for (const step of [16, 8, 4, 2]) for (let moved = true, n = 0; moved && n < 8; n++) {
      moved = false;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const there = height(x + a * step, z + b * step);
        if (there > h) { x += a * step; z += b * step; h = there; moved = true; break; }
      }
    }
    // Over the border is another square's top.
    if (Math.floor(x / RING.cell) !== ix || Math.floor(z / RING.cell) !== iz || riseAt(x, z, h) < RING.rise) continue;
    const radius = 6.5 + hash01(x, 0, z, 9100) * 3;
    // The very top, or a little beside it where a tree has it.
    for (const [a, b] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [9, 9], [-9, 9], [9, -9], [-9, -9]]) {
      if (!openGround(x + a, z + b, radius)) continue;
      const trees = treesRound(x + a, z + b, 50, fewest);
      if (trees < fewest) { fewest = trees; best = { x: x + a, z: z + b, radius }; }
      break;
    }
  }
  if (!best) return null;
  const { x, z, radius } = best;
  return { id: `${ix},${iz}`, x, z, y: TerrainService.getHeightAt(x, z), radius, stones: stonesOf(x, z, radius) };
};
