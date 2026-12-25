import { flames, type Flame } from '@features/making/fires';

export type Lamp = Flame;
export { flameInHand as torchInHand } from '@features/making/fires';

/** Fires and torches that burn within `reach` of a place, the one in the player's hand too. */
export const lampsNear = (x: number, y: number, z: number, reach: number): Lamp[] => flames().filter((l) => Math.hypot(l.x - x, l.y - y, l.z - z) < reach);
