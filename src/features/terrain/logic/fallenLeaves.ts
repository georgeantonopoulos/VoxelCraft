import { burntAt } from '@core/graphics/burns';
import { BIOME_IDS } from './biomeIds';
import { groundAtlas, type GroundAtlas } from './groundAtlas';
import { woodShade } from './woodShade';

/** How much of a wood's floor broad leaves cover, by land: few under pines and thorn trees, none in the rest. */
export const LEAF_FALL: Partial<Record<keyof typeof BIOME_IDS, number>> = { PLAINS: 1, THE_GROVE: 1, JUNGLE: 1, SKY_ISLANDS: 1, MOUNTAINS: 0.3, SAVANNA: 0.3 };

const byId = new Map(Object.entries(LEAF_FALL).map(([name, share]) => [BIOME_IDS[name as keyof typeof BIOME_IDS], share]));

export const LEAF_FALL_GLSL = /* glsl */ `
  float leafFall(float biome) {
    return ${[...byId].map(([id, share]) => `${share.toFixed(2)} * step(abs(biome - ${id.toFixed(1)}), 0.5)`).join(' + ')};
  }
`;

/** The ground between the texels, as the leaves lie on it. */
function heightAt(ground: GroundAtlas, x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, of = (i: number, j: number) => { const o = ground.at(ix + i, iz + j); return o < 0 ? NaN : ground.data[o]; };
  return (of(0, 0) * (1 - fx) + of(1, 0) * fx) * (1 - fz) + (of(0, 1) * (1 - fx) + of(1, 1) * fx) * fz;
}

/** Whether a foot set down here comes down on dry leaves, and not on a floor above them or land below. (Turf only: ask when the ground underfoot is grass.) */
export function onLeaves(x: number, y: number, z: number, shade = woodShade, ground = groundAtlas): boolean {
  const o = ground.at(x, z);
  return o >= 0 && Math.abs(y - heightAt(ground, x, z)) < 0.2 && ground.data[o + 1] > 0.45 && !burntAt(x, y, z) && (byId.get(ground.biome(o)) ?? 0) > 0.5 && shade.at(x, z) > 0.45;
}
