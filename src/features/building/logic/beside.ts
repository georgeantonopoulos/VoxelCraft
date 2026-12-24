import * as THREE from 'three';
import type { LogData } from '@state/LogStore';

/** Metres across the ground from a point to the nearest part of a piece. */
export const besidePiece = (l: Pick<LogData, 'position' | 'rotation' | 'length'>, x: number, z: number): number => {
  const half = new THREE.Vector3(0, l.length / 2, 0).applyQuaternion(new THREE.Quaternion(...l.rotation));
  const long = half.x * half.x + half.z * half.z, dx = x - l.position[0], dz = z - l.position[2];
  const t = long > 1e-6 ? Math.max(-1, Math.min(1, (dx * half.x + dz * half.z) / long)) : 0;
  return Math.hypot(dx - half.x * t, dz - half.z * t);
};
