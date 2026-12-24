import { describe, expect, it } from 'vitest';
import { BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { LEAF_FALL_GLSL, onLeaves } from '@features/terrain/logic/fallenLeaves';
import type { GroundAtlas } from '@features/terrain/logic/groundAtlas';
import type { WoodShade } from '@features/terrain/logic/woodShade';

const shade = (v: number) => ({ at: () => v }) as unknown as WoodShade;
/** Level turf at 10 m. */
const ground = (biome: number, { known = true, cover = 1 } = {}) => ({ data: [10, cover, 0, 1], at: () => (known ? 0 : -1), biome: () => biome }) as unknown as GroundAtlas;

describe('fallen leaves', () => {
  it('are underfoot in a broadleaf wood, not in the open, among pines, or where the land is not known yet', () => {
    expect(onLeaves(0, 10, 0, shade(0.9), ground(BIOME_IDS.PLAINS))).toBe(true);
    expect(onLeaves(0, 10, 0, shade(0.1), ground(BIOME_IDS.PLAINS))).toBe(false);
    expect(onLeaves(0, 10, 0, shade(0.9), ground(BIOME_IDS.MOUNTAINS))).toBe(false);
    expect(onLeaves(0, 10, 0, shade(0.9), ground(BIOME_IDS.SNOW))).toBe(false);
    expect(onLeaves(0, 10, 0, shade(0.9), ground(BIOME_IDS.PLAINS, { known: false }))).toBe(false);
  });

  it('are not on a floor laid above them, on land below a wooded island, or where the turf is gone', () => {
    const wood = shade(0.9);
    expect(onLeaves(0, 10.3, 0, wood, ground(BIOME_IDS.PLAINS))).toBe(false);
    expect(onLeaves(0, -12, 0, wood, ground(BIOME_IDS.SKY_ISLANDS))).toBe(false);
    expect(onLeaves(0, 10, 0, wood, ground(BIOME_IDS.PLAINS, { cover: 0 }))).toBe(false);
  });

  it('gives the shader the same lands', () => {
    for (const id of [BIOME_IDS.PLAINS, BIOME_IDS.JUNGLE, BIOME_IDS.SAVANNA]) expect(LEAF_FALL_GLSL).toContain(`biome - ${id.toFixed(1)})`);
    expect(LEAF_FALL_GLSL).not.toContain(`biome - ${BIOME_IDS.DESERT.toFixed(1)})`);
  });
});
