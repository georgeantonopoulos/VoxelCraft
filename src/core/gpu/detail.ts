import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Nd } from './glsl';

/**
 * While the scene is drawn with fewer pixels than the picture has (`core/render/drawn.ts`),
 * pictures on surfaces are read as finely as if it were drawn whole: built up over many frames,
 * the finer detail arrives. x: the share of pixels per side, y: the step between sizes of a picture.
 * Everywhere else (sky, glow, the hand-work stage) it is 1 and 0.
 */
const values = new THREE.Vector2(1, 0);
const detail: Nd = TSL.uniform(values).setGroup(TSL.renderGroup);

export const setDetail = (share: number): void => { values.set(share, Math.log2(share)); };
export const drawnShare: Nd = detail.x;
export const finer: Nd = detail.y;

/** Is there a finer size to read, and can it be asked for? (A map without sizes, or of plain numbers, is read as it is.) */
export const hasSizes = (t: { value?: THREE.Texture | null }): boolean => {
  const map = t.value;
  return !!map && map.type !== THREE.FloatType && map.minFilter !== THREE.LinearFilter && map.minFilter !== THREE.NearestFilter;
};
