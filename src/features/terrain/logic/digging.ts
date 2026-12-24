/**
 * How much one blow takes and where rock may be set down. Pure rules; the cut itself is `TerrainService.scoop`.
 */

/** Metres of soft ground a plain pickaxe takes in one blow. */
const BITE = 0.7;
/** Rock thinner than this behind the blow goes with it: a crust that thin is neither ground nor hole. */
const CRUST = 0.6;

/** Depth of a blow (in soft ground). `openAt` says whether there is air that many metres behind the face. */
export const biteOf = (power: number, hardness: number, openAt: (depth: number) => boolean): number => {
  if (power <= 0 || hardness <= 0) return 0;
  const bite = BITE * Math.min(1.4, Math.sqrt(power)), soft = Math.sqrt(hardness), deep = bite * soft;
  for (let d = deep; d < deep + CRUST; d += 0.1) if (openAt(d)) return Math.min(1.6, (d + 0.2) / soft);
  return bite;
};

/** The body's room, seen from the eye: how far a place is outside it (m), so that rock set down never closes on the player. */
export const clearOfBody = (eye: { x: number; y: number; z: number }) => (x: number, y: number, z: number): number => {
  const top = eye.y - 0.1, foot = eye.y - 1.4;
  return Math.hypot(x - eye.x, y - Math.max(foot, Math.min(top, y)), z - eye.z) - 0.95;
};
