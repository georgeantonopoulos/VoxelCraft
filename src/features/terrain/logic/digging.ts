import { MaterialType } from '@/types';

/**
 * How much one blow takes and where rock may be set down. Pure rules; the cut itself is `TerrainService.scoop`.
 */

/** Metres a tool of power 1 takes in one blow of the ground it is made for (`powerIn`). */
const BITE = 0.7;
/** Rock thinner than this behind the blow goes with it: a crust that thin is neither ground nor hole. */
const CRUST = 0.6;

/** What a shovel goes into. All else is rock, or as hard (ice). */
const SOFT: ReadonlySet<MaterialType> = new Set([MaterialType.DIRT, MaterialType.GRASS, MaterialType.JUNGLE_GRASS, MaterialType.SAND, MaterialType.RED_SAND, MaterialType.CLAY, MaterialType.SNOW]);
export const isSoft = (material: MaterialType): boolean => SOFT.has(material);

/** Strength of a blow in this ground: a shovel is for the soft and does nothing to rock; a pick is for rock and goes half as deep in the soft. */
export const powerIn = (digs: 'soft' | 'rock', power: number, material: MaterialType): number => {
  if (digs === 'soft') return isSoft(material) ? power * 1.96 : 0;
  return isSoft(material) ? Math.min(1.96, power) / 4 : power;
};

/** The ball `scoop` cuts with (m). */
export const SCOOP_RADIUS = 1.05;

/** Depth of a blow (in soft ground). `openAt` says whether there is air that many metres behind the face. */
export const biteOf = (power: number, hardness: number, openAt: (depth: number) => boolean): number => {
  if (power <= 0 || hardness <= 0) return 0;
  const bite = BITE * Math.min(1.8, Math.sqrt(power)), soft = Math.sqrt(hardness), deep = bite * soft;
  // Hard rock shrinks the ball: pushed in deeper than this it would no longer reach the face, and hollow out a pocket behind it.
  const most = Math.min(1.6, 0.9 * 2 * SCOOP_RADIUS / (2 - soft));
  for (let d = deep; d < deep + CRUST; d += 0.1) if (openAt(d)) return Math.max(bite, Math.min(most, (d + 0.2) / soft));
  return Math.min(bite, most);
};

/** The body's room, seen from the eye: how far a place is outside it (m), so that rock set down never closes on the player. */
export const clearOfBody = (eye: { x: number; y: number; z: number }) => (x: number, y: number, z: number): number => {
  const top = eye.y - 0.1, foot = eye.y - 1.4;
  return Math.hypot(x - eye.x, y - Math.max(foot, Math.min(top, y)), z - eye.z) - 0.95;
};
