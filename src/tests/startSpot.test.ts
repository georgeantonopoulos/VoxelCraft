import { describe, expect, it } from 'vitest';
import { findStart, trunksOf } from '@features/player/startSpot';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';

const flat = () => WATER_LEVEL + 6;

describe('where a new land begins', () => {
  it('stays where it is on open level ground', () => {
    const s = findStart(16, 16, [], flat);
    expect([s.x, s.z]).toEqual([16, 16]);
  });

  it('steps out from under a tree', () => {
    const s = findStart(16, 16, [[17, 16], [12, 20]], flat);
    for (const [x, z] of [[17, 16], [12, 20]]) expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThanOrEqual(7.5);
  });

  it('leaves water and steep ground', () => {
    const shore = (x: number) => (x < 20 ? WATER_LEVEL - 2 : WATER_LEVEL + 3);
    expect(findStart(16, 16, [], shore).x).toBeGreaterThan(20);
    const cliff = (x: number) => WATER_LEVEL + 5 + Math.max(0, 22 - x) * 2;
    expect(findStart(16, 16, [], cliff).x).toBeGreaterThan(20);
  });

  it('looks away from a wall', () => {
    // High ground to the north (-z), open land to the south.
    const s = findStart(16, 16, [], (_x, z) => WATER_LEVEL + 6 + Math.max(0, 4 - z) * 1.5);
    expect(-Math.cos(s.yaw)).toBeGreaterThan(0);
  });

  it('reads trunks in world metres', () => {
    const trunks = trunksOf([undefined, { cx: 1, cz: -1, treePositions: new Float32Array([2, 9, 3, 0, 1]) }]);
    expect(trunks).toEqual([[CHUNK_SIZE_XZ + 2, 3 - CHUNK_SIZE_XZ]]);
  });
});
