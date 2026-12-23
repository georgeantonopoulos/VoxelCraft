import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { TerrainRuntime } from '@features/terrain/logic/TerrainRuntime';

/** A hillside rising one metre per metre toward -x, meeting the chunk at (3, 0). */
const hill = (wx: number) => 20 - (wx - 100);
const build = () => {
  const density = new Float32Array(TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ);
  for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < TOTAL_SIZE_Y; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) {
    density[x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y] = ISO_LEVEL + hill(x - PAD + 3 * CHUNK_SIZE_XZ) - (y - PAD + MESH_Y_OFFSET);
  }
  const runtime = new TerrainRuntime();
  runtime.registerChunk('3,0', 3, 0, density, new Uint8Array(density.length));
  return runtime;
};

describe('solid ground at a point', () => {
  it('follows the slope that is drawn, wherever between the grid corners the point lies', () => {
    const runtime = build();
    for (let x = 97; x < 126; x += 0.13) for (const z of [0.2, 14.6, 31.9]) {
      expect(runtime.isSolidAtWorld(x, hill(x) + 0.05, z)).toBe(false);
      expect(runtime.isSolidAtWorld(x, hill(x) - 0.05, z)).toBe(true);
    }
  });

  it('says nothing about land that is not loaded', () => {
    expect(build().isSolidAtWorld(-10, 20, 0)).toBeNull();
  });
});
