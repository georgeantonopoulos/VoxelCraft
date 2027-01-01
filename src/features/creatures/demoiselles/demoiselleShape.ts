import * as THREE from 'three';

/**
 * A banded demoiselle, metres: nose along +z, its feet on y = 0. The wings are
 * kept flat, each from its own hinge, and laid by the shader.
 * `aPart`: 0 body, 1 eye, 2 leg, 3 wing; how far along (0..1); across (-1..1); hind pair 1.
 * `aHinge`: where a wing hangs, w: its side (0 for all that is no wing). A wing's
 * `position` is x along it, z across it (front positive), y how far it bows.
 */
const RINGS: readonly (readonly [number, number, number])[] = [
  // z, height of the middle, half the width: from the tip of the tail to the face.
  [-0.0375, 0.0108, 0.0003], [-0.0370, 0.0108, 0.0009], [-0.0340, 0.0108, 0.0011], [-0.0300, 0.0108, 0.00085], [-0.0210, 0.0109, 0.0008], [-0.0110, 0.0110, 0.0008], [-0.0030, 0.0112, 0.0009],
  [0.0000, 0.0114, 0.0012], [0.0022, 0.0117, 0.0020], [0.0050, 0.0119, 0.0024], [0.0074, 0.0117, 0.0019], [0.0086, 0.0113, 0.0008], [0.0093, 0.0113, 0.0009], [0.0102, 0.0113, 0.0017], [0.0115, 0.0112, 0.0016], [0.0123, 0.0110, 0.0003],
];
export const WING = { long: 0.031, wide: 0.0100 } as const;

export const demoiselleShape = (): THREE.BufferGeometry => {
  const at: number[] = [], part: number[] = [], hinge: number[] = [], faces: number[] = [];
  const put = (p: readonly [number, number, number], q: readonly [number, number, number, number], h: readonly [number, number, number, number] = [0, 0, 0, 0]): void => { at.push(...p); part.push(...q); hinge.push(...h); };
  const tube = (line: readonly THREE.Vector3[], thick: readonly number[], round: number, kind: number, from: number, to: number): void => {
    const first = at.length / 3, way = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
    line.forEach((p, i) => {
      way.subVectors(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]).normalize();
      up.set(0, 1, 0).addScaledVector(way, -way.y); if (up.lengthSq() < 0.02) up.set(0, 0, 1).addScaledVector(way, -way.z);
      up.normalize(); out.crossVectors(up, way);
      for (let j = 0; j < round; j++) { const a = (j / round) * Math.PI * 2, c = Math.cos(a) * thick[i], s = Math.sin(a) * thick[i]; put([p.x + up.x * c + out.x * s, p.y + up.y * c + out.y * s, p.z + up.z * c + out.z * s], [kind, from + ((to - from) * i) / (line.length - 1), Math.cos(a), 0]); }
    });
    for (let i = 0; i < line.length - 1; i++) for (let j = 0; j < round; j++) { const a = first + i * round + j, b = first + i * round + ((j + 1) % round), c = a + round, d = b + round; faces.push(a, c, b, b, c, d); }
  };
  tube(RINGS.map(([z, y]) => new THREE.Vector3(0, y, z)), RINGS.map((r) => r[2]), 9, 0, 0, 1);
  // Great round eyes, far apart.
  for (const side of [-1, 1]) {
    const first = at.length / 3, r = 0.00135, R = 6, S = 8;
    for (let i = 0; i <= R; i++) for (let j = 0; j < S; j++) { const a = (i / R) * Math.PI, b = (j / S) * Math.PI * 2; put([side * 0.0021 + Math.sin(a) * Math.cos(b) * r, 0.0116 + Math.cos(a) * r, 0.0106 + Math.sin(a) * Math.sin(b) * r], [1, 0.5, Math.cos(a), 0]); }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = first + i * S + j, b = first + i * S + ((j + 1) % S), c = a + S, d = b + S; faces.push(a, b, c, b, d, c); }
    // Three legs a side, all under the breast, long and bristly.
    for (const [z, reach, fore] of [[0.0066, 0.0058, 0.0062], [0.0050, 0.0072, 0.0020], [0.0034, 0.0076, -0.0040]] as const) {
      tube([new THREE.Vector3(side * 0.0010, 0.0102, z), new THREE.Vector3(side * reach * 0.72, 0.0085, z + fore * 0.45), new THREE.Vector3(side * reach * 0.86, 0.0030, z + fore * 0.85), new THREE.Vector3(side * reach * 0.62, 0, z + fore)], [0.00036, 0.00030, 0.00023, 0.00014], 5, 2, 0, 1);
    }
  }
  const LONG = 12, WIDE = 4;
  for (const side of [-1, 1]) for (const hind of [0, 1]) {
    const first = at.length / 3, h = [side * 0.0009, 0.0136, hind ? 0.0016 : 0.0040, side] as const, long = WING.long * (hind ? 0.96 : 1);
    for (let i = 0; i <= LONG; i++) for (let j = 0; j <= WIDE; j++) {
      const u = i / LONG, v = j / WIDE;
      // Narrow at the root, widest past the middle, round at the end: the front edge nearly straight, the back edge full.
      const wide = WING.wide * (0.10 + 0.90 * Math.sin(Math.min(1, u * 1.22) * Math.PI * 0.5) ** 1.5) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.72) / 0.28) ** 2.4));
      const front = wide * 0.30, z = front - v * wide;
      put([u * long, 0.0009 * Math.sin(v * Math.PI) * Math.sin(u * Math.PI), z], [3, u, v * 2 - 1, hind], h);
    }
    for (let i = 0; i < LONG; i++) for (let j = 0; j < WIDE; j++) { const a = first + i * (WIDE + 1) + j, b = a + 1, c = a + WIDE + 1, d = c + 1; faces.push(a, c, b, b, c, d); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(faces); g.computeVertexNormals();
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 4)); g.setAttribute('aHinge', new THREE.Float32BufferAttribute(hinge, 4));
  return g;
};
