import { heartHere } from '@features/heart/heart';
import { CHUNK_SIZE_XZ, GEN_VERSION, WATER_LEVEL } from '@/constants';
import { bareAt, burntAt } from '@core/graphics/burns';
import { hash01 } from '@core/math/noise';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { useLogStore } from '@state/LogStore';
import { SavedList } from '@state/savedList';
import { besidePiece } from '@features/building/logic/beside';
import { groundUnder } from '@features/flora/flowers/meadowFlowers';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { brooks } from '@features/terrain/logic/brooks';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { swardWear } from '@features/terrain/logic/swardWear';
import { TreeType, getTreeForBiome } from '@features/terrain/logic/VegetationConfig';
import { YOUNG_HEIGHT, type YoungStage } from './treeGrowth';
import { GARDEN, type Refusal } from '@features/garden/garden';

/**
 * Trees that came from seed: carried by birds, blown from a crown, or shaken out
 * of a tree as it fell. Deer bite them back, a trodden path stays bare, and what
 * gets through becomes a tree like any other (`YoungTreeField` hands it to its
 * chunk). They grow in real time, also while the player is away. Saved per world.
 */
export interface YoungTree {
  x: number; y: number; z: number;
  type: TreeType;
  /** When its seed fell (ms); a deer's bite moves it on. */
  born: number;
  /** It was grown, and has been cut down at this size: only its stump is left. */
  felled?: number;
  /** The version of the land its height belongs to. */
  gen: number;
  /** When somebody pressed its seed in (ms): it may stand near a house, and feet and deer never end it. */
  hand?: number;
}

const MINUTE = 60_000;
export const YOUNG = {
  /** From seed to a sapling as tall as a young tree gets. */
  sapling: 60 * MINUTE,
  /** From there to full size. */
  grown: 180 * MINUTE,
  /** A new tree's share of its full size. */
  first: 0.4,
  /** A world keeps this many; birds and wind leave the last ones to felled trees. */
  most: 1200, spread: 800,
  /** Room a seed needs from a standing tree, and from another young one (m). */
  fromTree: 3, fromYoung: 1.6,
  /** Trees of any age within `around` metres at which it is a wood already. */
  crowd: 5, around: 10,
  /** Birds and wind stop at this many sown ones, grown or not, within `patch` metres: a meadow stays one. */
  enough: 10, patch: 40,
  /** None grow this near to anything built (m). */
  fromBuild: 2.5,
  /** Deer reach this high (m); below `tender` a bite is the end of it. */
  bite: 1.5, tender: 0.14,
};
export type SeedWay = 'bird' | 'wind' | 'fall' | 'hand';

export const youngKey = (seed: number, worldType: string): string => `vc-trees-v1-${seed}:${worldType}`;

/** Kinds that spread by themselves. */
const SPREADS: ReadonlySet<number> = new Set([TreeType.OAK, TreeType.PINE, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]);

/** Finest place a tree can have: exact in a chunk's list, so its record and its stump find it again. */
const snap = (v: number): number => Math.round(v * 16) / 16;

/** Share of the way to a sapling, 0..1. */
export const growth = (t: YoungTree, now = Date.now()): number => Math.min(1, Math.max(0, (now - t.born) / YOUNG.sapling));
export const heightOf = (t: YoungTree, now = Date.now()): number => 0.05 + (YOUNG_HEIGHT[2] - 0.05) * growth(t, now) ** 0.7; // quick at first: out of the grass in a few minutes

/** Which shape it has now, and that shape's scale. */
export function shapeOf(t: YoungTree, now = Date.now()): { stage: YoungStage; scale: number } {
  const tall = heightOf(t, now), stage: YoungStage = tall < YOUNG_HEIGHT[0] ? 0 : tall < YOUNG_HEIGHT[1] ? 1 : 2;
  return { stage, scale: tall / YOUNG_HEIGHT[stage] };
}

/** Its size as a grown tree; 0 while it is still a sapling. */
export function treeSize(t: YoungTree, now = Date.now()): number {
  const since = now - t.born - YOUNG.sapling;
  if (since < 0) return 0;
  const full = 0.85 + 0.35 * hash01(t.x, 5, t.z, 9001);
  return full * (YOUNG.first + (1 - YOUNG.first) * Math.min(1, since / YOUNG.grown));
}

/** What the rules ask of the world. */
export interface TreeGround {
  /** Null where nothing is known or can stand. */
  ground(x: number, z: number): { y: number; cover: number; slope: number } | null;
  /** Whether this kind lives in this climate. */
  suits(type: TreeType, x: number, z: number): boolean;
  /** How far the standing trees within `reach` are. */
  trees(x: number, z: number, reach: number): number[];
  /** Whether something the player built stands over or beside this place (within `reach` metres). */
  built(x: number, z: number, reach?: number): boolean;
  /** Whether a brook runs here. */
  wet?(x: number, z: number): boolean;
}

const real: TreeGround = {
  wet: (x, z) => brooks.at(x, z) > 0.35,
  built: (x, z, reach = YOUNG.fromBuild) => (!!heartHere.at && Math.hypot(heartHere.at.x - x, heartHere.at.z - z) < 11) || Object.values(useLogStore.getState().logs).some((l) => l.state === 'placed' && Math.abs(l.position[0] - x) < 6 && Math.abs(l.position[2] - z) < 6 && besidePiece(l, x, z) < reach),
  ground: (x, z) => groundUnder(groundAtlas, x, z),
  suits: (type, x, z) => {
    const biome = BiomeManager.getBiomeAt(x, z), { climate } = BiomeManager.getGround(x, z);
    if (BiomeManager.getTreeCover(climate.temp, climate.humid, climate.erosion, biome) < 0.04) return false;
    if (type === TreeType.PINE && climate.temp < -0.02) return true;
    if (type === TreeType.GUM && climate.temp < 0) return false;
    const as = type === TreeType.GUM ? TreeType.OAK : type; // it grows where oaks do
    for (let i = 0; i < 8; i++) if (getTreeForBiome(biome, i / 8) === as) return true;
    return false;
  },
  trees: (x, z, reach) => {
    const out: number[] = [], c = (v: number) => Math.floor(v / CHUNK_SIZE_XZ);
    for (let cx = c(x - reach); cx <= c(x + reach); cx++) for (let cz = c(z - reach); cz <= c(z + reach); cz++) {
      const trees = chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
      for (let o = 0; trees && o < trees.length; o += 5) {
        const d = Math.hypot(cx * CHUNK_SIZE_XZ + trees[o] - x, cz * CHUNK_SIZE_XZ + trees[o + 2] - z);
        if (d < reach) out.push(d);
      }
    }
    return out;
  },
};

export class YoungTrees {
  readonly kept = new SavedList<YoungTree>(youngKey, (s) => (
    [s.x, s.y, s.z, s.born, s.gen].every(Number.isFinite) && SPREADS.has(s.type as number) ? s as YoungTree : null), YOUNG.most);
  constructor(private readonly world: TreeGround = real) {}

  get all(): readonly YoungTree[] { return this.kept.all; }

  /** Those not yet grown. A grown one is a tree, also before its chunk has it: nothing here may take it away. */
  private young(now: number): YoungTree[] { return this.kept.all.filter((t) => !t.felled && growth(t, now) < 1); }

  /** Dry ground a tree can stand on. Pines root in thin soil, the rest want ground that carries grass. */
  private holds(type: TreeType, g: { y: number; cover: number; slope: number }): boolean {
    return g.y > WATER_LEVEL + 0.3 && g.slope <= 0.8 && (type === TreeType.PINE || g.cover >= 0.25);
  }

  /** Why a seed pressed in by hand would not grow here: it asks for room, but not for how many there are already. What the ground is made of the hand has seen (`soilRefuses`): bare earth carries no grass. */
  refuses(type: number, x: number, z: number, now = Date.now()): Refusal | null {
    x = snap(x); z = snap(z);
    const g = this.world.ground(x, z);
    if (!g || !SPREADS.has(type)) return 'hard';
    if (g.y <= WATER_LEVEL + 0.3 || this.world.wet?.(x, z)) return 'wet';
    if (g.slope > 0.8) return 'steep';
    if (bareAt(x, g.y, z)) return 'burnt';
    if (this.world.built(x, z, GARDEN.fromWall)) return 'built';
    if (this.world.trees(x, z, YOUNG.fromTree).length) return 'tree';
    for (const t of this.kept.all) {
      if (t.felled) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < YOUNG.fromYoung) return 'young';
      if (d < YOUNG.fromTree && growth(t, now) >= 1) return 'tree';
    }
    return this.kept.all.length < YOUNG.most || this.gives(now) ? null : 'full';
  }

  /** What makes room when the world is full: an old stump, or for a hand also a seedling nobody planted. A tree never does. */
  private gives(now: number, forHand = true): YoungTree | undefined {
    return this.kept.all.find((t) => t.felled) ?? (forHand ? this.kept.all.find((t) => !t.hand && growth(t, now) < 1) : undefined);
  }

  /** Somebody presses a seed into the ground. */
  plant(type: number, x: number, z: number, now = Date.now()): Refusal | null {
    const why = this.refuses(type, x, z, now);
    if (why) return why;
    x = snap(x); z = snap(z);
    this.add({ x, y: Math.round(this.world.ground(x, z)!.y * 100) / 100, z, type, born: now, gen: GEN_VERSION, hand: now }, now);
    return null;
  }

  private add(t: YoungTree, now: number): boolean {
    let list = [...this.kept.all];
    if (list.length >= YOUNG.most) {
      const old = this.gives(now, !!t.hand);
      if (!old) return false;
      list = list.filter((o) => o !== old);
    }
    this.kept.set([...list, t]);
    return true;
  }

  /** Rain on what still grows: it gets this much older at once (ms). */
  water(ms: number, now = Date.now()): void {
    if (ms <= 0 || !this.kept.all.some((t) => !t.felled && growth(t, now) < 1)) return;
    this.kept.set(this.kept.all.map((t) => (t.felled || growth(t, now) >= 1 ? t : { ...t, born: t.born - ms })));
  }

  /** A seed falls. Most find no room; true when one took. */
  sow(type: number, x: number, z: number, way: SeedWay, now = Date.now()): boolean {
    if (way === 'hand') return !this.plant(type, x, z, now);
    if (!SPREADS.has(type)) return false;
    x = snap(x); z = snap(z);
    const g = this.world.ground(x, z);
    if (!g || !this.holds(type, g) || !this.world.suits(type, x, z) || bareAt(x, g.y, z) || this.world.built(x, z) || this.world.wet?.(x, z)) return false;
    const near = this.world.trees(x, z, YOUNG.around);
    const sown = this.kept.all.filter((t) => !t.felled && Math.abs(t.x - x) < YOUNG.patch && Math.abs(t.z - z) < YOUNG.patch).map((t) => ({ d: Math.hypot(t.x - x, t.z - z), grown: growth(t, now) >= 1 }));
    if (near.some((d) => d < YOUNG.fromTree) || sown.some(({ d, grown }) => d < (grown ? YOUNG.fromTree : YOUNG.fromYoung))) return false;
    // A grown one may be among the chunk's trees already: count it once.
    const crowd = sown.filter(({ d }) => d < YOUNG.around && !near.some((n) => Math.abs(n - d) < 0.01)).length + near.length;
    if (crowd >= YOUNG.crowd) return false;
    if (way !== 'fall' && (sown.filter(({ d }) => d < YOUNG.patch).length >= YOUNG.enough || this.kept.all.length >= YOUNG.spread)) return false;
    return this.add({ x, y: Math.round(g.y * 100) / 100, z, type, born: now, gen: GEN_VERSION }, now);
  }

  /** A tree has come down: if it was one of these its stump is remembered, and its crown throws seed. */
  felled(type: number, x: number, z: number, rand: () => number = Math.random, now = Date.now(), size?: number): void {
    const mine = this.kept.all.find((t) => !t.felled && Math.hypot(t.x - x, t.z - z) < 0.1);
    if (mine) this.kept.set(this.kept.all.map((t) => (t === mine ? { ...t, felled: size ?? (treeSize(t, now) || YOUNG.first) } : t)));
    let took = 0;
    for (let i = 0; i < 8 && took < 2; i++) {
      const a = rand() * Math.PI * 2, r = 3 + rand() * 6;
      if (this.sow(type, x + Math.cos(a) * r, z + Math.sin(a) * r, 'fall', now)) took++;
    }
  }

  /** A deer feeds here: it takes the tender tips of what stands by its mouth. */
  browse(x: number, z: number, dt: number, now = Date.now()): void {
    const t = this.kept.all.find((o) => !o.felled && Math.abs(o.x - x) < 0.7 && Math.abs(o.z - z) < 0.7 && growth(o, now) < 1);
    if (!t) return;
    const tall = heightOf(t, now);
    if (tall > YOUNG.bite) return;
    if (tall < YOUNG.tender) { if (!t.hand) this.remove([t]); return; }
    // A minute of feeding undoes a third of its life so far.
    this.kept.set(this.kept.all.map((o) => (o === t ? { ...o, born: Math.min(now, o.born + (now - o.born) * 0.33 * (dt / 60)) } : o)));
  }

  private remove(gone: readonly YoungTree[]): void { if (gone.length) this.kept.set(this.kept.all.filter((t) => !gone.includes(t))); }

  /** Now and then: those whose ground was dug away, burnt or built on, and seedlings on a path, are gone. */
  tend(now = Date.now()): void {
    // Saved on another version of the land: set down on this one, or lost with their ground.
    if (this.kept.all.some((t) => t.gen !== GEN_VERSION && this.world.ground(t.x, t.z))) {
      this.kept.set(this.kept.all.flatMap((t) => {
        const g = t.gen === GEN_VERSION ? null : this.world.ground(t.x, t.z);
        return !g ? [t] : this.holds(t.type, t.hand ? { ...g, cover: 1 } : g) ? [{ ...t, y: Math.round(g.y * 100) / 100, gen: GEN_VERSION }] : [];
      }));
    }
    this.remove(this.young(now).filter((t) => {
      const g = this.world.ground(t.x, t.z);
      if (!g || t.gen !== GEN_VERSION) return false; // not loaded
      return (t.hand ? this.world.built(t.x, t.z, GARDEN.under) : this.world.built(t.x, t.z)) || Math.abs(g.y - t.y) > 0.6 || burntAt(t.x, t.y, t.z) || (!t.hand && heightOf(t, now) < 0.3 && swardWear.at(t.x, t.z).trodden > 0.6);
    }));
  }
}

export const youngTrees = new YoungTrees();
if (typeof window !== 'undefined') (window as unknown as { __youngTrees?: unknown }).__youngTrees = {
  trees: youngTrees,
  /** Lets this many minutes pass for them. */
  pass: (minutes: number) => youngTrees.kept.set(youngTrees.all.map((t) => ({ ...t, born: t.born - minutes * MINUTE }))),
};
