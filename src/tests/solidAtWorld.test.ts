import { describe, expect, it } from 'vitest';
import { MaterialType } from '@/types';
import { WATER_LEVEL, CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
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

/** A lake 6 m deep; under half of it a dry cave, 3 m of rock between; and a hole dug in its bed, where the voxels hold air. */
const lake = () => {
  const density = new Float32Array(TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ), material = new Uint8Array(density.length).fill(MaterialType.STONE);
  const bed = WATER_LEVEL - 6;
  for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < TOTAL_SIZE_Y; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) {
    const wx = x - PAD, wy = y - PAD + MESH_Y_OFFSET, i = x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
    const cave = wx < 12 && wy < bed - 3 && wy > bed - 9, hole = wx > 20 && wx < 26 && wy > bed - 2 && wy < bed + 1.5;
    density[i] = ISO_LEVEL + (cave || hole || wy > bed ? -1 : 1);
    if (density[i] < ISO_LEVEL) material[i] = wy > bed && wy <= WATER_LEVEL && !hole ? MaterialType.WATER : MaterialType.AIR;
  }
  const runtime = new TerrainRuntime();
  runtime.registerChunk('0,0', 0, 0, density, material);
  return { runtime, bed };
};

describe('whether an eye is under water', () => {
  const { runtime, bed } = lake();
  it('just below the surface and down to the bed, but not above it', () => {
    for (let y = bed + 0.4; y < WATER_LEVEL; y += 0.1) expect(runtime.depthOfEye(16.5, y, 9.5), `${y}`).toBeCloseTo(WATER_LEVEL - y);
    expect(runtime.depthOfEye(16.5, WATER_LEVEL + 0.1, 9.5)).toBeLessThan(0);
  });
  it('in a hole dug in the bed too: water fills it', () => {
    for (let y = bed - 1; y < WATER_LEVEL; y += 0.1) expect(runtime.depthOfEye(23.5, y, 9.5), `${y}`).toBeGreaterThan(0);
  });
  it('never in a dry cave under the lake', () => {
    for (let y = bed - 8; y < bed - 4; y += 0.1) expect(runtime.depthOfEye(5.5, y, 9.5), `${y}`).toBeLessThan(0);
  });
});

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
