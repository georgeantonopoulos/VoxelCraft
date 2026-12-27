import { describe, expect, it } from 'vitest';
import { footBottom, footRadius } from '@features/flora/trees/trunkFoot';
import { speciesFoot } from '@features/flora/trees/treeGrowth';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

describe('the foot of a tree', () => {
  // The steepest ground a broadleaf tree roots on has a normal of 0.75: it falls 0.88 m a metre.
  for (const type of [TreeType.OAK, TreeType.PINE, TreeType.PALM, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]) {
    it(`every root ends in the ground, on the steepest slope too: ${TreeType[type]}`, () => {
      const foot = speciesFoot(type), deep = footBottom(foot);
      for (let a = 0; a < Math.PI * 2; a += 0.05) expect(deep).toBeLessThan(-0.88 * footRadius(foot, a, deep));
    });
  }

  it('has no step where the roots go into the ground', () => {
    const foot = speciesFoot(TreeType.JUNGLE);
    for (let a = 0; a < Math.PI * 2; a += 0.1) expect(Math.abs(footRadius(foot, a, 0.001) - footRadius(foot, a, -0.001))).toBeLessThan(0.02);
  });
});
