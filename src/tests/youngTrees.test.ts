import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { GEN_VERSION } from '@/constants';
import { buildTreeBatches, treeVariant } from '@features/flora/logic/treeInstance';
import { growTree, YOUNG_HEIGHT, type YoungStage } from '@features/flora/trees/treeGrowth';
import { growth, heightOf, shapeOf, treeSize, YOUNG, YoungTrees, youngKey, type TreeGround, type YoungTree } from '@features/flora/trees/youngTrees';
import { makeAgent, updateBirds, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { mulberry32 } from './random';

const MIN = 60_000, NOW = 1e12;
const open = (over: Partial<TreeGround> = {}): TreeGround => ({ ground: () => ({ y: 10, cover: 1, slope: 0 }), suits: () => true, trees: () => [], built: () => false, ...over });
const tree = (over: Partial<YoungTree> = {}): YoungTree => ({ x: 0, y: 10, z: 0, type: TreeType.OAK, born: NOW, gen: GEN_VERSION, ...over });

describe('young trees', () => {
  it('grow without a jump in height, then become a tree that keeps growing', () => {
    let last = 0;
    for (let m = 0; m <= 60; m++) {
      const t = tree({ born: NOW - m * MIN }), { stage, scale } = shapeOf(t, NOW), tall = scale * YOUNG_HEIGHT[stage];
      expect(tall).toBeGreaterThan(last);
      expect(tall - last).toBeLessThan(0.2);
      last = tall;
      expect(m < 60 ? treeSize(t, NOW) : 0).toBe(0);
    }
    const first = treeSize(tree({ born: NOW - 61 * MIN }), NOW), full = treeSize(tree({ born: NOW - 9999 * MIN }), NOW);
    expect(first).toBeGreaterThan(0.3);
    expect(full).toBeGreaterThan(first * 2);
    expect(full).toBeLessThan(1.25);
  });

  it('have a shape of about the stated height, with leaves on it, at every stage', () => {
    for (const type of [TreeType.OAK, TreeType.PINE, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]) for (let v = 0; v < 3; v++) for (const stage of [0, 1, 2] as YoungStage[]) {
      const g = growTree(type, v, 'high', stage);
      let top = 0;
      for (let i = 1; i < g.leaves.positions.length; i += 3) top = Math.max(top, g.leaves.positions[i]);
      expect(top).toBeGreaterThan(YOUNG_HEIGHT[stage] * 0.5);
      expect(top).toBeLessThan(YOUNG_HEIGHT[stage] * 1.35);
      expect(g.leaves.indices.length / 6).toBeGreaterThanOrEqual(4);
      for (const n of [...g.wood.positions, ...g.leaves.positions]) expect(Number.isFinite(n)).toBe(true);
    }
  });

  it('take only where the kind lives, on open ground with room', () => {
    const sows = (w: Partial<TreeGround>, type = TreeType.OAK) => new YoungTrees(open(w)).sow(type, 0, 0, 'bird', NOW);
    expect(sows({})).toBe(true);
    expect(sows({ ground: () => null })).toBe(false);
    expect(sows({ ground: () => ({ y: 10, cover: 0, slope: 0 }) })).toBe(false);
    expect(sows({ ground: () => ({ y: 10, cover: 0, slope: 0 }) }, TreeType.PINE)).toBe(true);
    expect(sows({ suits: () => false })).toBe(false);
    expect(sows({ trees: () => [2] })).toBe(false);
    expect(sows({ trees: () => [4, 5, 6, 7, 8] })).toBe(false);
    expect(sows({}, TreeType.CACTUS)).toBe(false);
    expect(sows({ ground: () => ({ y: 2, cover: 0, slope: 0 }) }, TreeType.PINE)).toBe(false); // a river bed
    expect(sows({ built: () => true })).toBe(false);
  });

  it('do not turn a meadow into a wood, however many seeds fall', () => {
    const w = new YoungTrees(open()), rand = mulberry32(4);
    // A day and a half of seeds, so that whole generations grow up.
    for (let i = 0; i < 4000; i++) w.sow(TreeType.OAK, rand() * 40, rand() * 40, i % 2 ? 'bird' : 'wind', NOW + i * 0.5 * MIN);
    expect(w.all.length).toBeGreaterThan(3);
    expect(w.all.length).toBeLessThan(25);
  });

  it('keep their distance from one that is grown but not yet among the trees', () => {
    const w = new YoungTrees(open());
    w.kept.set([tree({ born: NOW - 70 * MIN })]);
    expect(w.sow(TreeType.OAK, 2.5, 0, 'fall', NOW)).toBe(false);
    expect(w.sow(TreeType.OAK, 3.5, 0, 'fall', NOW)).toBe(true);
  });

  it('make way for what the player builds, but a grown tree stays', () => {
    const w = new YoungTrees(open({ built: () => true })); // its chunk has only just come in and does not know it yet
    w.kept.set([tree(), tree({ x: 9, born: NOW - 300 * MIN })]);
    w.tend(NOW);
    expect(w.all.map((t) => t.x)).toEqual([9]);
  });

  it('are set down on new land, stumps and grown ones too, or go where it is water now', () => {
    const w = new YoungTrees(open({ ground: (x) => (x === 99 ? null : { y: x === 50 ? 1 : 22, cover: 1, slope: 0 }) }));
    const old = { gen: GEN_VERSION - 1 };
    w.kept.set([tree(old), tree({ ...old, x: 9, born: NOW - 300 * MIN }), tree({ ...old, x: 20, felled: 0.5 }), tree({ ...old, x: 50 }), tree({ ...old, x: 99 })]);
    w.tend(NOW);
    expect(w.all.map((t) => [t.x, t.y, t.gen - GEN_VERSION])).toEqual([[0, 22, 0], [9, 22, 0], [20, 22, 0], [99, 10, -1]]);
  });

  it('come up around a felled tree; one that was sown leaves its stump on record', () => {
    const w = new YoungTrees(open());
    w.kept.set([tree({ born: NOW - 999 * MIN })]);
    w.felled(TreeType.OAK, 0, 0, mulberry32(1), NOW);
    expect(w.all[0].felled).toBeCloseTo(treeSize(tree({ born: NOW - 999 * MIN }), NOW)); // the stump stays this size
    const young = w.all.slice(1);
    expect(young).toHaveLength(2);
    for (const t of young) { expect(Math.hypot(t.x, t.z)).toBeLessThan(9.2); expect(growth(t, NOW)).toBe(0); }
  });

  it('are bitten back by deer: a seedling is gone, a tall sapling is out of reach', () => {
    const after = (minutes: number, seconds: number) => {
      const w = new YoungTrees(open());
      w.kept.set([tree({ born: NOW - minutes * MIN })]);
      const before = heightOf(w.all[0], NOW);
      for (let i = 0; i < seconds; i++) w.browse(0.3, 0.3, 1, NOW);
      return w.all.length ? heightOf(w.all[0], NOW) / before : 0;
    };
    expect(after(0.2, 1)).toBe(0);
    expect(after(12, 30)).toBeLessThan(0.95);
    expect(after(12, 30)).toBeGreaterThan(0.7);
    expect(after(55, 30)).toBe(1);
  });

  it('go with the ground they stand in, and wait where it is not loaded', () => {
    let y: number | null = 10;
    const w = new YoungTrees(open({ ground: () => (y === null ? null : { y, cover: 1, slope: 0 }) }));
    w.kept.set([tree()]);
    y = null; w.tend(NOW); expect(w.all).toHaveLength(1);
    y = 8; w.tend(NOW); expect(w.all).toHaveLength(0);
  });

  describe('saved per world', () => {
    const kept = new Map<string, string>();
    beforeEach(() => {
      kept.clear();
      vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }, addEventListener: () => {}, removeEventListener: () => {} });
    });
    it('comes back, and nonsense does not', () => {
      const w = new YoungTrees(open()), leave = w.kept.bind(1, 'LUSH');
      w.sow(TreeType.OAK, 5, 5, 'wind', NOW);
      leave();
      expect(w.all).toHaveLength(0);
      kept.set(youngKey(1, 'LUSH'), JSON.stringify([...JSON.parse(kept.get(youngKey(1, 'LUSH'))!), null, 3, { x: 1 }, tree({ type: 99 as TreeType })]));
      const again = w.kept.bind(1, 'LUSH');
      expect(w.all).toEqual([tree({ x: 5, z: 5 })]);
      again();
    });
    it('a full world gives up an old stump, never a living tree', () => {
      const w = new YoungTrees(open());
      w.kept.set(Array.from({ length: YOUNG.most }, (_, i) => tree({ x: 100 + i * 50, ...(i === 7 ? { felled: 1 } : {}) })));
      expect(w.sow(TreeType.OAK, 0, 0, 'fall', NOW)).toBe(true);
      expect(w.all.some((t) => t.felled)).toBe(false);
      expect(w.sow(TreeType.OAK, 0, 50, 'fall', NOW)).toBe(false);
    });
  });
});

describe('birds', () => {
  it('carry seeds from the trees they sat in to where they feed on the ground', () => {
    const rand = mulberry32(3), planted: number[] = [];
    const world: WildlifeWorld = {
      groundAt: () => 10, waterAt: () => null, habitat: () => 1,
      perches: (x, z, n) => Array.from({ length: n }, (_, i) => ({ x: x + i, y: 15, z, tree: TreeType.PINE })),
      plantSeed: (type) => { planted.push(type); },
    };
    const g: Group = { kind: 'bird', state: 'fly', timer: 1, tx: 0, ty: 20, tz: 0, members: Array.from({ length: 6 }, () => makeAgent(30, 20, 0, 0, rand)) };
    for (let i = 0; i < 30 * 900; i++) updateBirds(g, 1 / 30, { x: 0, y: 10, z: 0 } as Parameters<typeof updateBirds>[2], world, rand);
    expect(planted.length).toBeGreaterThan(1);
    expect(planted.length).toBeLessThan(60);
    expect(new Set(planted)).toEqual(new Set([TreeType.PINE]));
  });
});

describe('a wood that loses one tree', () => {
  it('keeps every other tree the same individual', () => {
    const rand = mulberry32(9), rows = Array.from({ length: 24 }, (_, i) => [Math.fround(rand() * 32), 10, Math.fround(rand() * 32), i % 5, 1]);
    const seen = (list: number[][]) => {
      const data = new Float32Array(list.flat()), out = new Map<string, number>();
      for (const b of Object.values(buildTreeBatches(data))) b.originalIndices.forEach((o) => out.set(`${data[o]},${data[o + 2]}`, b.variant));
      return out;
    };
    const before = seen(rows), after = seen(rows.slice(1));
    expect(after.size).toBe(23);
    for (const [at, variant] of after) expect(variant).toBe(before.get(at));
    expect(new Set(rows.filter((r) => r[3] === TreeType.OAK).map((r) => treeVariant(TreeType.OAK, r[0], r[2]))).size).toBeGreaterThan(1);
  });
});
