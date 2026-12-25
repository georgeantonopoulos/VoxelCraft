import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { initializeNoise } from '@core/math/noise';
import { CHUNK_SIZE_XZ } from '@/constants';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { generateMesh } from '@features/terrain/logic/mesher';
import { oreAtWorldPoint, sampleMaterialAtWorldPoint } from '@features/terrain/logic/raycastUtils';
import { GREEN_BLOWS, Prospect } from '@features/building/logic/copperVeins';
import { MaterialType, type ChunkState } from '@/types';

/**
 * What looks like copper gives copper, whichever way the face looks. The blow used to be judged by one corner of the block it
 * struck: on ceilings and on walls facing north or west that corner is often air, and no blow there ever counted.
 */
describe('rock that wears copper\'s green', () => {
  const struck: { at: THREE.Vector3; n: THREE.Vector3; chunks: Map<string, ChunkState> }[] = [];
  beforeAll(() => {
    BiomeManager.reinitialize(1337); initializeNoise(1337); BiomeManager.setWorldType(WorldType.DEFAULT);
    for (const [cx, cz] of [[0, 0], [1, 0], [-1, 0], [1, -1], [3, 3]]) {
      const c = TerrainService.generateChunk(cx, cz);
      const m = generateMesh(c.density, c.material, c.metadata.wetness, c.metadata.mossiness, undefined, cx * CHUNK_SIZE_XZ, cz * CHUNK_SIZE_XZ);
      const chunks = new Map([[`${cx},${cz}`, { cx, cz, density: c.density, material: c.material } as unknown as ChunkState]]);
      for (let i = 0; i < m.positions.length / 3; i += 5) {
        const x = m.positions[i * 3], z = m.positions[i * 3 + 2];
        if (m.lightColors[i * 4 + 3] < 0.45 || Math.min(x, z) < 1.5 || Math.max(x, z) > CHUNK_SIZE_XZ - 1.5) continue;
        struck.push({ at: new THREE.Vector3(x + cx * CHUNK_SIZE_XZ, m.positions[i * 3 + 1], z + cz * CHUNK_SIZE_XZ), n: new THREE.Vector3().fromArray(m.normals, i * 3), chunks });
      }
    }
  }, 120_000);

  it('is there to be struck', () => { expect(struck.length).toBeGreaterThan(300); });

  it('is never taken for air', () => {
    const air = struck.filter((s) => sampleMaterialAtWorldPoint(s.chunks, s.at.clone().addScaledVector(s.n, -0.2)) === MaterialType.AIR);
    expect(air.length / struck.length).toBe(0);
  });

  it('is never on the bed of the world, which cannot be dug', () => {
    expect(struck.filter((s) => sampleMaterialAtWorldPoint(s.chunks, s.at.clone().addScaledVector(s.n, -0.2)) === MaterialType.BEDROCK).length).toBe(0);
  });

  it('gives a nugget by the third blow at the latest, on every face', () => {
    const nothing = struck.filter((s) => {
      const p = s.at.clone().addScaledVector(s.n, -0.2), miner = new Prospect(), land = TerrainService.landOver(p.x, p.z);
      for (let i = 0; i < GREEN_BLOWS; i++) if (miner.strike(p.x, p.y, p.z, oreAtWorldPoint(s.chunks, p), land, 0.999).find === 'nugget') return false;
      return true;
    });
    const facing = { up: 0, down: 0, side: 0 };
    for (const s of nothing) facing[s.n.y > 0.6 ? 'up' : s.n.y < -0.6 ? 'down' : 'side']++;
    expect({ share: nothing.length / struck.length, facing }).toEqual({ share: 0, facing: { up: 0, down: 0, side: 0 } });
  });
});
