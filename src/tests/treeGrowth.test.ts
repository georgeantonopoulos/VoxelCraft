import { describe, it, expect } from 'vitest';
import { growTree } from '@features/flora/trees/treeGrowth';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

const HEIGHTS: Record<number, [number, number]> = {
  [TreeType.OAK]: [5, 14],
  [TreeType.PINE]: [9, 18],
  [TreeType.PALM]: [5, 11],
  [TreeType.JUNGLE]: [12, 26],
  [TreeType.ACACIA]: [3.5, 10],
  [TreeType.CACTUS]: [2.5, 6],
  [TreeType.GUM]: [8, 18],
};

describe('tree growth', () => {
  for (const [typeStr, [lo, hi]] of Object.entries(HEIGHTS)) {
    const type = Number(typeStr) as TreeType;
    it(`type ${TreeType[type]} builds valid, plausible geometry`, () => {
      for (const lod of ['high', 'low'] as const) {
        const t = growTree(type, 1, lod);
        expect(t.height).toBeGreaterThan(lo);
        expect(t.height).toBeLessThan(hi);
        const { wood, leaves } = t;
        const woodVerts = wood.positions.length / 3;
        expect(woodVerts).toBeGreaterThan(20);
        for (const v of wood.positions) expect(Number.isFinite(v)).toBe(true);
        for (const i of wood.indices) expect(i).toBeLessThan(woodVerts);
        expect(wood.depth.length).toBe(woodVerts);
        expect(wood.axis.length).toBe(woodVerts * 3);
        const leafVerts = leaves.positions.length / 3;
        for (const i of leaves.indices) expect(i).toBeLessThan(leafVerts);
        expect(leaves.uvs.length).toBe(leafVerts * 2);
        if (type !== TreeType.CACTUS) expect(leafVerts).toBeGreaterThan(8);
        // The trunk always gets a collider.
        expect(t.collision.length).toBeGreaterThan(0);
        // Budget per template (triangles).
        expect((wood.indices.length + leaves.indices.length) / 3).toBeLessThan(lod === 'high' ? type === TreeType.CACTUS ? 12000 : 9000 : 4000);
      }
    });
  }

  it('is deterministic per variant and differs across variants', () => {
    const a = growTree(TreeType.OAK, 2), b = growTree(TreeType.OAK, 2), c = growTree(TreeType.OAK, 3);
    expect(Array.from(a.wood.positions.slice(0, 30))).toEqual(Array.from(b.wood.positions.slice(0, 30)));
    expect(a.wood.positions.length === c.wood.positions.length && a.height === c.height).toBe(false);
  });

  it('keeps the same shape and leaves across LODs (no popping at LOD switches)', () => {
    for (const type of [TreeType.OAK, TreeType.PINE, TreeType.PALM, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]) {
      const high = growTree(type, 1, 'high');
      const low = growTree(type, 1, 'low');
      expect(low.height).toBeCloseTo(high.height, 5);
      expect(Array.from(low.leaves.positions)).toEqual(Array.from(high.leaves.positions));
      expect(low.collision.length).toBe(high.collision.length);
      expect(low.wood.positions.length).toBeLessThan(high.wood.positions.length);
    }
  });
});

describe('the oak of a woken hollow', () => {
  it('knows of every point how far along the wood it is from the root, so it grows without gaps', () => {
    for (let variant = 0; variant < 4; variant++) {
      const { wood, leaves } = growTree(TreeType.OAK, variant, 'high');
      const born = wood.born!, reach = Math.max(...Array.from({ length: born.length / 4 }, (_, i) => born[i * 4 + 3]));
      expect(born.length / 4).toBe(wood.positions.length / 3);
      expect(leaves.born!.length / 4).toBe(leaves.positions.length / 3);
      for (let i = 0; i < born.length; i += 4) {
        const [x, y, z, s] = born.subarray(i, i + 4);
        if (y < 0) continue; // the roots are there from the start
        // Along the wood is never shorter than straight through the air.
        expect(s).toBeGreaterThanOrEqual(Math.hypot(x, y + 0.4, z) - 0.5);
      }
      for (let i = 3; i < leaves.born!.length; i += 4) expect(leaves.born![i]).toBeLessThanOrEqual(reach + 1e-3);
    }
  });
});
