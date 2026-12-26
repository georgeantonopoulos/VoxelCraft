import type { World } from '@dimforge/rapier3d-compat';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';

/** The `rapier` namespace from useRapier (only its Ray constructor is used). */
type RapierApi = { Ray: typeof import('@dimforge/rapier3d-compat').Ray };

/** Where it is looked up from: the middle, and a hand's breadth to each side. One line alone slips through the gap between two boards. */
const LOOKS: readonly (readonly [number, number])[] = [[0, 0], [0.28, 0.1], [-0.28, -0.1], [0.1, -0.28], [-0.1, 0.28]];
/** So many of them have to meet a roof. */
const ENOUGH = 3;

/** Rock overhead, asked of the land itself: it is solid to the physics only near the player, and a fire in a cave must not go out behind their back. */
const rockAbove = (x: number, y: number, z: number, reach: number): boolean => {
  for (let up = 1; up <= reach; up += 0.5) if (terrainRuntime.isSolidAtWorld(x, y + up, z)) return true;
  return false;
};

/**
 * Is there cover above this point? A roof of placed logs or planks, or rock
 * overhead (cave, overhang), within `reach` metres straight up. Tree crowns
 * do not count (they have no colliders and let rain through).
 */
export const isSheltered = (world: World, rapier: RapierApi, x: number, y: number, z: number, reach = 12): boolean => {
  let covered = 0;
  for (const [dx, dz] of LOOKS) {
    const ray = new rapier.Ray({ x: x + dx, y: y + 0.25, z: z + dz }, { x: 0, y: 1, z: 0 });
    const hit = world.castRay(ray, reach, true, undefined, undefined, undefined, undefined,
      (c: { parent: () => { userData?: unknown } | null }) => {
        const t = (c.parent()?.userData as { type?: string } | undefined)?.type;
        return t === 'terrain' || t === 'log';
      });
    if ((hit || rockAbove(x + dx, y, z + dz, reach)) && ++covered >= ENOUGH) return true;
  }
  return false;
};
