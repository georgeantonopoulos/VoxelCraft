/**
 * Solid things are drawn nearest kind first, so what they hide is never shaded.
 * Left to itself three.js sorts by material, and ground and distance were lit in
 * full only to be covered by trunks and grass: 27 ms a frame in the forest
 * against 17 ms in this order, with the same picture.
 *
 * Anything not listed draws at 0. Check a change with `__vcTest.cost()`.
 */
export const DRAW_ORDER = {
  wood: -9,
  grassNear: -8,
  grassMiddle: -7,
  leaves: -6,
  grassFar: -5,
  terrain: -4,
  farTrees: 1,
  farLand: 2,
} as const;
