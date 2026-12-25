import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A copper nugget: a ball with a few dents, one unit across the half. In the fire and out of the rock alike. */
export const nuggetGeometry = (seed: number): THREE.BufferGeometry => {
  const g = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const ball = mergeVertices(g), p = ball.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.16 * Math.sin(v.x * 3.1 + seed) * Math.cos(v.z * 2.7 - seed) + 0.09 * Math.sin(v.y * 6.3 + v.x * 4.1 + seed * 2);
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  ball.computeVertexNormals();
  return ball;
};
