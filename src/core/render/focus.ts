import * as THREE from 'three';

/**
 * From where nearness is measured: what is loaded, and what is drawn how finely.
 * Always the camera, except in `scripts/check-pops.mjs`: there the camera stands
 * still while this walks on, so that whatever changes in the picture is a change
 * of detail and nothing else.
 */
const held: { at: THREE.Vector3 | null } = { at: null };
export const focusOf = (camera: THREE.Camera): THREE.Vector3 => held.at ?? camera.position;

// In the built game too: the release checks use it.
(globalThis as unknown as { __focus?: unknown }).__focus = { hold: (x: number, y: number, z: number) => { (held.at ??= new THREE.Vector3()).set(x, y, z); }, free: () => { held.at = null; } };
