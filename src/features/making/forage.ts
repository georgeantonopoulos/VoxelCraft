import { WATER_LEVEL } from '@/constants';
import { SavedList } from '@/state/savedList';
import { hash01 } from '@core/math/noise';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { ItemType } from '@/types';
import { isSeed, seedOf, type SeedItem } from '@features/garden/garden';
import type { ForageKind } from './makings';

/**
 * Where finds lie, and why: feathers under the boughs birds sit on, mussel
 * shells at the water's edge, shed antlers under the trees where deer rest.
 * Mushrooms come up beside the trunks.
 * (Resin is not here: a pine gives it where it is cut, `wounds.ts`.)
 * Pure rules, one chunk at a time: the same seed always lays them in the same
 * places. A place that was emptied gets something new after a while, somewhere
 * else nearby.
 */
/** What lies about: finds for the pouch, and the great shell and the seeds of trees, which go into the pack. */
export type LyingKind = ForageKind | ItemType.CONCH | SeedItem;
export interface ForagePlace { key: string; kind: LyingKind; x: number; z: number; turn: number; /** Fell on its back. */ over: boolean }

export interface ForageLand {
  /** x, y, z, kind, size of every tree of the chunk, x and z from its corner. */
  trees: Float32Array | undefined;
  height: (x: number, z: number) => number;
  /** 0..1: how well birds and deer like it there. */
  birds: (x: number, z: number) => number;
  deer: (x: number, z: number) => number;
  /** 0..1: how much of the open sea reaches this shore. */
  sea: (x: number, z: number) => number;
  /** Places at the edges of brooks in this chunk, just in the water. */
  shallows?: readonly { x: number; z: number }[];
}

const CHUNK = 32;
export const FORAGE_TUNING = {
  /** Emptied, a place stays bare this long (ms of real time). */
  bare: 15 * 60 * 1000,
  feathers: 2, featherChance: 0.42,
  shells: 3, shellChance: 0.85,
  /** Metres above the water where it leaves shells, and how near the water has to be. */
  shore: [0.05, 0.75] as [number, number], reach: 4,
  /** A great shell on so many of the pieces of sea shore a chunk holds; above the water it lies a little higher than the small ones. */
  conchChance: 0.16, conchShore: [0.2, 1.3] as [number, number],
  /** Mushrooms stand two or three together by the foot of a tree. */
  mushroomChance: 0.34, mushrooms: 3,
  /** Acorns, cones, pods and gum nuts under their own trees: so many places in a chunk, each with this chance. */
  seeds: 3, seedChance: 0.55,
  /** Heavy tinstones, left at the edge of the water where a brook runs, and now and then at the edge of a river (never where the sea comes in). */
  tin: 2, tinChance: 0.6, tinByRiver: 0.3, tinShore: [-0.05, 0.4] as [number, number],
  /** One antler in a block of this many chunks a side. */
  antlerBlock: 3,
};

/** The tree of a chunk that comes first for this place and turn; felling another does not change it. */
const pickTree = (trees: Float32Array, cx: number, cz: number, salt: number, fits: (type: number, size: number) => boolean): { x: number; z: number; size: number; type: number } | null => {
  let best: { x: number; z: number; size: number; type: number } | null = null, most = -1;
  for (let o = 0; o + 4 < trees.length; o += 5) {
    if (!fits(trees[o + 3], trees[o + 4])) continue;
    const x = cx * CHUNK + trees[o], z = cz * CHUNK + trees[o + 2], like = hash01(x, salt, z, 9301);
    if (like > most) { most = like; best = { x, z, size: trees[o + 4], type: trees[o + 3] }; }
  }
  return best;
};

/** What lies in this chunk; `times`: how often a place has been emptied. */
export const placesIn = (cx: number, cz: number, land: ForageLand, times: (key: string) => number): ForagePlace[] => {
  const T = FORAGE_TUNING, out: ForagePlace[] = [];
  const lay = (kind: LyingKind, key: string, x: number, z: number, n: number): void => {
    out.push({ key, kind, x, z, turn: hash01(x, n, z, 9310) * Math.PI * 2, over: kind !== 'mushroom' && kind !== 'tinstone' && kind !== ItemType.CONCH && !isSeed(kind) && hash01(x, n, z, 9311) < 0.45 });
  };

  if (land.trees) {
    for (let i = 0; i < T.feathers; i++) {
      const key = `feather:${cx},${cz}:${i}`, n = times(key), salt = n * 8 + i;
      const tree = pickTree(land.trees, cx, cz, salt, (type, size) => type !== TreeType.CACTUS && size >= 0.7);
      if (!tree || hash01(cx, salt, cz, 9302) > T.featherChance * land.birds(tree.x, tree.z)) continue;
      const a = hash01(tree.x, salt, tree.z, 9303) * Math.PI * 2, r = 1 + hash01(tree.x, salt, tree.z, 9304) * 1.5;
      const x = tree.x + Math.cos(a) * r, z = tree.z + Math.sin(a) * r;
      if (land.height(x, z) > WATER_LEVEL + 0.1) lay('feather', key, x, z, n);
    }
    const ring = `mushroom:${cx},${cz}`, by = pickTree(land.trees, cx, cz, 77, (type, size) => type !== TreeType.CACTUS && type !== TreeType.PALM && size >= 0.8);
    if (by && hash01(cx, 77, cz, 9314) < T.mushroomChance) for (let i = 0; i < T.mushrooms; i++) {
      // Close together on one side of the trunk, clear of its roots.
      const key = `${ring}:${i}`, n = times(key), a = hash01(by.x, 77, by.z, 9315) * Math.PI * 2 + n * 2.4 + (i - 1) * 0.16, r = 1.35 + hash01(by.x, n * 8 + i, by.z, 9316) * 0.5;
      const x = by.x + Math.cos(a) * r, z = by.z + Math.sin(a) * r;
      if (land.height(x, z) > WATER_LEVEL + 0.4) lay('mushroom', key, x, z, n);
    }
    for (let i = 0; i < T.seeds; i++) {
      const key = `seed:${cx},${cz}:${i}`, n = times(key), salt = 200 + n * 8 + i, tree = pickTree(land.trees, cx, cz, salt, (type, size) => seedOf(type) !== null && size >= 0.7);
      if (!tree || hash01(cx, salt, cz, 9320) > T.seedChance) continue;
      const a = hash01(tree.x, salt, tree.z, 9321) * Math.PI * 2, r = 1.3 + hash01(tree.x, salt, tree.z, 9322) * 1.8, x = tree.x + Math.cos(a) * r, z = tree.z + Math.sin(a) * r;
      if (land.height(x, z) > WATER_LEVEL + 0.2) lay(seedOf(tree.type)!, key, x, z, n);
    }
    const B = T.antlerBlock, bx = Math.floor(cx / B), bz = Math.floor(cz / B), key = `antler:${bx},${bz}`, n = times(key);
    const here = Math.floor(hash01(bx, n, bz, 9305) * B * B);
    if (cx - bx * B === here % B && cz - bz * B === Math.floor(here / B)) {
      const tree = pickTree(land.trees, cx, cz, n * 8 + 5, (type, size) => type !== TreeType.CACTUS && type !== TreeType.PALM && size >= 0.8);
      if (tree && land.deer(tree.x, tree.z) >= 0.3) {
        const a = hash01(tree.x, n, tree.z, 9306) * Math.PI * 2, x = tree.x + Math.cos(a) * 1.7, z = tree.z + Math.sin(a) * 1.7;
        if (land.height(x, z) > WATER_LEVEL + 0.1) lay('antler', key, x, z, n);
      }
    }
  }

  // The water leaves its shells together.
  const group = `shell:${cx},${cz}`, n = 0;
  const wet = (x: number, z: number): boolean => {
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (land.height(x + Math.cos(a) * T.reach, z + Math.sin(a) * T.reach) < WATER_LEVEL - 0.15) return true; }
    return false;
  };
  if (hash01(cx, n, cz, 9307) < T.shellChance) {
    const onShore = (x: number, z: number): boolean => {
      const h = land.height(x, z) - WATER_LEVEL;
      return h >= T.shore[0] && h <= T.shore[1];
    };
    for (let k = 0; k < 28; k++) {
      const x = (cx + hash01(cx * 31 + k, n, cz, 9308)) * CHUNK, z = (cz + hash01(cx, n, cz * 31 + k, 9309)) * CHUNK;
      if (!onShore(x, z) || !wet(x, z)) continue;
      for (let i = 0; i < T.shells; i++) {
        const key = `${group}:${i}`, m = times(key), a = hash01(x, m * 8 + i, z, 9312) * Math.PI * 2, r = i + m === 0 ? 0 : 0.35 + hash01(x, m * 8 + i, z, 9313) * 0.8;
        const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r;
        if (i + m === 0 || onShore(sx, sz)) lay('shell', key, sx, sz, m);
      }
      break;
    }
  }

  const beds = land.shallows ?? [];
  if (beds.length) for (let i = 0; i < T.tin; i++) {
    const key = `tin:${cx},${cz}:${i}`, n = times(key), salt = 400 + n * 8 + i;
    if (hash01(cx, salt, cz, 9330) > T.tinChance) continue;
    const by = beds[Math.floor(hash01(cx, salt, cz, 9331) * beds.length)];
    lay('tinstone', key, by.x, by.z, n);
  } else if (hash01(cx, 1, cz, 9333) < T.tinByRiver) {
    const key = `tin:${cx},${cz}:river`, n = times(key);
    for (let k = 0; k < 28; k++) {
      const x = (cx + hash01(cx * 31 + k, n, cz, 9334)) * CHUNK, z = (cz + hash01(cx, n, cz * 31 + k, 9335)) * CHUNK, h = land.height(x, z) - WATER_LEVEL;
      if (h < T.tinShore[0] || h > T.tinShore[1] || !wet(x, z) || land.sea(x, z) > 0.2) continue;
      lay('tinstone', key, x, z, n);
      break;
    }
  }

  // Now and then the sea gives up a great one.
  const great = `conch:${cx},${cz}`, m = times(great);
  if (hash01(cx, 0, cz, 9317) < T.conchChance) for (let k = 0; k < 28; k++) {
    const x = (cx + hash01(cx * 31 + k, m, cz, 9318)) * CHUNK, z = (cz + hash01(cx, m, cz * 31 + k, 9319)) * CHUNK, h = land.height(x, z) - WATER_LEVEL;
    if (h < T.conchShore[0] || h > T.conchShore[1] || !wet(x, z) || land.sea(x, z) < 0.5) continue;
    lay(ItemType.CONCH, great, x, z, m);
    break;
  }
  return out;
};

interface Emptied { key: string; n: number; at: number }
export const forageKey = (seed: number, worldType: string): string => `vc-forage-v1-${seed}:${worldType}`;

/** Places the player has emptied, per world. */
class Taken {
  readonly kept = new SavedList<Emptied>(forageKey, (s) => (typeof s.key === 'string' && Number.isFinite(s.n) && Number.isFinite(s.at) ? { key: s.key, n: s.n!, at: s.at! } : null), 600);
  private by = new Map<string, Emptied>();
  private seen = -1;
  private get(key: string): Emptied | undefined {
    if (this.seen !== this.kept.version) { this.by = new Map(this.kept.all.map((e) => [e.key, e])); this.seen = this.kept.version; }
    return this.by.get(key);
  }
  times(key: string): number { return this.get(key)?.n ?? 0; }
  bare(key: string, now: number): boolean { const e = this.get(key); return !!e && now - e.at < FORAGE_TUNING.bare; }
  take(key: string, now: number): void {
    const n = this.times(key) + 1;
    this.kept.set([...this.kept.all.filter((e) => e.key !== key), { key, n, at: now }].slice(-this.kept.most));
  }
}
export const taken = new Taken();
