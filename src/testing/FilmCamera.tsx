import React from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

export interface FilmEye { at: [number, number, number]; look: [number, number, number]; fov?: number; roll?: number }
const from = new THREE.Vector3(), to = new THREE.Vector3(), up = new THREE.Vector3(), turn = new THREE.Matrix4();

/**
 * Test mode only: a camera on rails, for films (scripts/film.mjs). While `window.__film.eye`
 * is a function of the seconds since the take began, the view is where it says and not
 * in the player's head. Mounted after everything that moves the eye.
 */
export const FilmCamera: React.FC = () => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => {
    const film = (window as unknown as { __film?: { t: number; eye?: (t: number) => FilmEye | null } }).__film;
    if (!film?.eye) return;
    const e = film.eye(film.t);
    if (!e) return; // through the player's own eyes
    const roll = e.roll ?? 0;
    camera.position.copy(from.set(...e.at));
    camera.quaternion.setFromRotationMatrix(turn.lookAt(from, to.set(...e.look), up.set(Math.sin(roll), Math.cos(roll), 0)));
    if (e.fov && e.fov !== camera.fov) { camera.fov = e.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  });
  return null;
};
