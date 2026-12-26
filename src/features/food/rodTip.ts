import * as THREE from 'three';

/** The tip of the rod in the hand, as the eye has it (the camera's own space): written by its mesh, read by the line. */
export const rodTip = { at: new THREE.Vector3(0.1, 0.25, -1.2), seen: 0, out: false };
