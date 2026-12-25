import { CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { MaterialType } from '@/types';
import { hash01, noise, noiseToUniform } from '@core/math/noise';
import type { CaveChunk, CaveSpot } from './caveSpots';

/**
 * What stands and hangs in the caves of one chunk, from the seed and the shape
 * of the cave alone: dripstone where water has seeped through the roof for
 * ages, glow-worms on damp roofs in the full dark, pale mushrooms on damp
 * floors and thickest on what falls from a bats' roost. Nothing of it changes
 * the land: each thing is set on the rock as it is.
 */

/** Numbers per thing in the lists below: place, the way out of the rock, size, slimness, own number, light there (`lightOf`). */
export const STRIDE = 10;
/** Daylight and the light of glowing plants in one number; LIGHT_OF in growthPicture takes it apart. */
export const lightOf = (day: number, glow = 0): number => Math.min(day, 1) + 2 * Math.round(Math.min(Math.max(glow, 0), 1) * 255);
/** Glow-worms carry one more: when they last went dark. */
export const WORM_STRIDE = STRIDE + 1;

export interface CaveGrowth {
  /** Hanging and standing dripstone (`size`: length; `slim`: width at the foot, metres). */
  hanging: number[]; standing: number[];
  worms: number[]; mushrooms: number[];
}

export const GROWTH = {
  /** Seeping water comes in patches of this many metres; from here on (0..1) stone grows, lights hang, mushrooms stand. */
  patch: 11, seeps: 0.76, damp: 0.80, moist: 0.55,
  /** Most daylight a glow-worm bears. */
  dark: 0.05,
  /** Room left to walk upright under anything that hangs (metres). */
  headroom: 2.15,
  /** How far droppings lie round the middle of a roost, and how many clusters a square metre of it has. */
  under: 3.2, fed: 0.8,
  /** A chunk has at most this many of each. */
  most: { hanging: 240, standing: 90, worms: 600, mushrooms: 300 },
};

export interface Settled { x: number; y: number; z: number; nx: number; ny: number; nz: number }

/** Density at a place in a chunk's own voxels (world height), blended as the mesh is. */
const densityIn = (c: CaveChunk, x: number, y: number, z: number): number => {
  const X = x - c.cx * CHUNK_SIZE_XZ + PAD, Y = y - MESH_Y_OFFSET + PAD, Z = z - c.cz * CHUNK_SIZE_XZ + PAD;
  const ix = Math.floor(X), iy = Math.floor(Y), iz = Math.floor(Z);
  if (ix < 0 || iz < 0 || iy < 0 || ix >= TOTAL_SIZE_XZ - 1 || iz >= TOTAL_SIZE_XZ - 1 || iy >= TOTAL_SIZE_Y - 1) return NaN;
  const fx = X - ix, fy = Y - iy, fz = Z - iz, i = ix + iy * TOTAL_SIZE_XZ + iz * TOTAL_SIZE_XZ * TOTAL_SIZE_Y, up = TOTAL_SIZE_XZ, on = TOTAL_SIZE_XZ * TOTAL_SIZE_Y, d = c.density;
  const near = (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + up] * (1 - fx) + d[i + up + 1] * fx) * fy;
  const far = (d[i + on] * (1 - fx) + d[i + on + 1] * fx) * (1 - fy) + (d[i + on + up] * (1 - fx) + d[i + on + up + 1] * fx) * fy;
  return near * (1 - fz) + far * fz;
};

/** The rock straight over (`way` 1) or under (-1) a point in the air, not more than `reach` off, and the way it faces. */
export function settle(c: CaveChunk, x: number, y: number, z: number, way: 1 | -1, reach = 1.8): Settled | null {
  let last = densityIn(c, x, y, z);
  if (!(last <= ISO_LEVEL)) return null;
  for (let s = 0.3; s <= reach; s += 0.3) {
    const here = densityIn(c, x, y + way * s, z);
    if (!(here === here)) return null;
    if (here > ISO_LEVEL) {
      const at = y + way * (s - 0.3 + 0.3 * (ISO_LEVEL - last) / (here - last)), e = 0.6;
      const nx = densityIn(c, x - e, at, z) - densityIn(c, x + e, at, z), ny = densityIn(c, x, at - e, z) - densityIn(c, x, at + e, z), nz = densityIn(c, x, at, z - e) - densityIn(c, x, at, z + e);
      const l = Math.hypot(nx, ny, nz);
      return l > 1e-6 ? { x, y: at, z, nx: nx / l, ny: ny / l, nz: nz / l } : null;
    }
    last = here;
  }
  return null;
}

/** How wet the rock is here, 0..1, in patches; `of` tells one kind of wet from another. */
export const seep = (x: number, y: number, z: number, of: number): number =>
  noiseToUniform(noise(x / GROWTH.patch + of * 31.7, y / GROWTH.patch * 1.4 - of * 17.3, z / GROWTH.patch + of * 53.9));

/** Ground a mushroom can live on. */
const SOFT = new Set<number>([MaterialType.DIRT, MaterialType.GRASS, MaterialType.JUNGLE_GRASS, MaterialType.CLAY, MaterialType.MOSSY_STONE]);
const softAt = (c: CaveChunk, x: number, y: number, z: number): boolean => !c.material || SOFT.has(c.material[Math.floor(x) - c.cx * CHUNK_SIZE_XZ + PAD + (Math.floor(y - MESH_Y_OFFSET) + PAD) * TOTAL_SIZE_XZ + (Math.floor(z) - c.cz * CHUNK_SIZE_XZ + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y]);

const put = (list: number[], s: Settled, size: number, slim: number, seed: number, day: number): void => { list.push(s.x, s.y, s.z, s.nx, s.ny, s.nz, size, slim, seed, day); };

/** Too many: some are left out here and there, never all of one side. */
const thin = (list: number[], stride: number, most: number): number[] => {
  const n = list.length / stride;
  if (n <= most) return list;
  const kept: number[] = [];
  for (let i = 0; i < n; i++) if (Math.floor(((i + 1) * most) / n) > Math.floor((i * most) / n)) for (let k = 0; k < stride; k++) kept.push(list[i * stride + k]);
  return kept;
};

/**
 * `natural` says whether a hollow was there before anybody dug: nothing grows in
 * a cellar. `roosts`: the middle of each bats' roost near, for what lives off it.
 * Yields every few places, so that it can be spread over frames.
 */
export function* growing(c: CaveChunk, spots: readonly CaveSpot[], natural: (x: number, y: number, z: number) => boolean, roosts: readonly { x: number; y: number; z: number }[] = []): Generator<void, CaveGrowth> {
  const g: CaveGrowth = { hanging: [], standing: [], worms: [], mushrooms: [] }, { most } = GROWTH;
  let looked = 0;
  for (const s of spots) {
    if (++looked % 120 === 0) yield;
    const high = s.roof - s.floor, own = Math.round(s.floor);
    const h = (n: number): number => hash01(s.x, own, s.z, 900 + n);
    const wild = (() => { let known: boolean | null = null; return () => (known ??= natural(s.x, (s.roof + s.floor) / 2, s.z)); })();

    // Water comes through the roof in patches, and most of it at their middle.
    const wet = seep(s.x, s.roof, s.z, 1);
    if (wet > GROWTH.seeps && high > 2) {
      const heart = (wet - GROWTH.seeps) / (1 - GROWTH.seeps), many = h(0) < 0.12 + 0.7 * heart ? 1 + Math.floor(h(1) * 4 * heart) : 0;
      for (let k = 0; k < many && wild(); k++) {
        const at = settle(c, s.x + h(10 + k) - 0.5, s.roof - 0.7, s.z + h(20 + k) - 0.5, 1);
        if (!at || at.ny > -0.55) continue;
        // Mostly small, a few that took a hundred thousand years.
        const grown = 0.1 + 0.28 * h(30 + k) + (1.5 * heart + 0.25) * h(40 + k) ** 5, room = at.y - s.floor - GROWTH.headroom;
        const length = Math.min(grown, Math.max(0.14, room)), straw = h(50 + k) < 0.3;
        put(g.hanging, at, length, straw ? 0.012 + 0.006 * h(60) : length * (0.07 + 0.07 * h(60 + k)) + 0.03, h(70 + k), lightOf(s.dayUp, s.glowUp));
        // What drips from a big one builds another under it.
        if (straw || length < 0.34 || h(80 + k) > 0.75) continue;
        const foot = settle(c, at.x, s.floor + 0.7, at.z, -1);
        if (foot && foot.ny > 0.72) { const tall = Math.min(length * (0.45 + 0.9 * h(90 + k)), 1.7, room > 0 ? high * 0.4 : 0.25); put(g.standing, foot, tall, tall * (0.13 + 0.11 * h(100 + k)) + 0.06, h(110 + k), lightOf(s.dayDown, s.glowDown)); }
      }
    }

    const drip = seep(s.x, s.roof, s.z, 2);
    if (drip > GROWTH.damp && s.dayUp < GROWTH.dark && high > 2 && high < 11) {
      const heart = (drip - GROWTH.damp) / (1 - GROWTH.damp), many = Math.floor(15 * Math.sqrt(heart) * Math.max(0, noiseToUniform(noise(s.x / 2.3, s.roof / 1.2, s.z / 2.3)) - 0.45) * (0.5 + h(2)) + h(3) * 0.7);
      for (let k = 0; k < many && wild(); k++) {
        const at = settle(c, s.x + h(200 + k) - 0.5, s.roof - 0.7, s.z + h(210 + k) - 0.5, 1);
        if (at && at.ny < -0.45) { put(g.worms, at, 0.05 + 0.2 * h(220 + k) ** 2 * (0.4 + heart), 0.5 + 0.5 * h(230 + k), h(240 + k), s.dayUp); g.worms.push(-1000); }
      }
    }

    const roost = roosts.some((r) => Math.hypot(r.x - s.x, r.z - s.z) < GROWTH.under * (0.55 + 0.45 * h(4)) && r.y > s.floor && r.y < s.roof + 1.5);
    const moist = seep(s.x, s.floor, s.z, 3), chance = roost ? GROWTH.fed : moist > GROWTH.moist && softAt(c, s.x, s.floor - 0.5, s.z) ? 0.5 * (moist - GROWTH.moist) / (1 - GROWTH.moist) : 0;
    if (h(5) < chance && s.dayDown < 0.35 && wild()) {
      const n = 5 + Math.floor(h(6) * (roost ? 12 : 9)), mx = s.x + (h(7) - 0.5) * 0.7, mz = s.z + (h(8) - 0.5) * 0.7;
      for (let k = 0; k < n; k++) {
        const a = h(300 + k) * 6.283, r = 0.008 + 0.045 * h(310 + k), at = settle(c, mx + Math.cos(a) * r, s.floor + 0.7, mz + Math.sin(a) * r, -1);
        if (at && at.ny > 0.7) put(g.mushrooms, { ...at, nx: Math.cos(a) * r * 14, nz: Math.sin(a) * r * 14 }, (0.08 + 0.11 * h(320 + k)) * (1 - 0.4 * r / 0.053), 0.8 + 0.5 * h(330 + k), h(340 + k), lightOf(s.dayDown, s.glowDown));
      }
    }
  }
  return { hanging: thin(g.hanging, STRIDE, most.hanging), standing: thin(g.standing, STRIDE, most.standing), worms: thin(g.worms, WORM_STRIDE, most.worms), mushrooms: thin(g.mushrooms, STRIDE, most.mushrooms) };
}

/** The same in one go. */
export function growCaves(...of: Parameters<typeof growing>): CaveGrowth {
  const work = growing(...of);
  for (;;) { const step = work.next(); if (step.done) return step.value; }
}
