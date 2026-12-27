import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getFelledTrunk } from '@features/flora/trees/felledTrunk';
import { felledCut } from '@features/flora/trees/felledStump';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

describe('a felled trunk', () => {
  for (const type of [TreeType.OAK, TreeType.PINE, TreeType.PALM, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]) {
    it(`leaves its roots with the stump: ${TreeType[type]}`, () => {
      const { wood, face, pieces, cut } = getFelledTrunk(type, 1);
      const { topAt } = felledCut(type);
      const pos = wood.getAttribute('position'), depth = wood.getAttribute('aBranchDepth');
      let lowest = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        if (depth.getX(i) > 0.01) continue;
        lowest = Math.min(lowest, pos.getY(i) - topAt(Math.atan2(z, x)));
      }
      expect(lowest).toBeGreaterThan(-0.03);
      expect(lowest).toBeLessThan(0.03); // and it goes all the way down to the cut
      expect(face!.getAttribute('normal').getY(0)).toBeLessThan(-0.9);
      expect(pieces.length).toBeGreaterThan(0);
      for (const p of pieces) if (Math.hypot(p.position.x, p.position.z) < 0.5) expect(p.position.y).toBeGreaterThan(cut.height);
    });
  }

  it('is closed: the cut face ends on the very edge of the bark', () => {
    for (const type of [TreeType.OAK, TreeType.JUNGLE]) {
      const { wood, face } = getFelledTrunk(type, 1), { topAt } = felledCut(type);
      const corners = (g: THREE.BufferGeometry) => {
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
      };
      const edge = corners(wood).filter((v) => Math.abs(v.y - topAt(Math.atan2(v.z, v.x))) < 0.001), rim = corners(face!);
      expect(edge.length).toBeGreaterThan(20);
      for (const e of edge) expect(Math.min(...rim.map((r) => r.distanceTo(e)))).toBeLessThan(0.004);
    }
  });

  it('keeps the attributes the bark shader reads, so no new shader is needed', () => {
    const shape = (g: THREE.BufferGeometry) => Object.keys(g.attributes).sort().map((n) => `${n}:${g.getAttribute(n).itemSize}`);
    expect(shape(getFelledTrunk(TreeType.OAK, 1).wood)).toEqual(shape(TreeGeometryFactory.getTreeGeometry(TreeType.OAK, 1).wood));
  });

  it('a cactus breaks off at the ground', () => {
    expect(getFelledTrunk(TreeType.CACTUS, 0).face).toBeNull();
  });
});
