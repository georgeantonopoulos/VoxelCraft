import * as THREE from 'three';

/** Where a line of light is thrown back in a cut stone: `dot(n, p) = w`, girdle at y = 0 with radius 1. */
export type Facet = readonly [x: number, y: number, z: number, w: number];

/**
 * A brilliant, cut for the eye and not for the scales: a broad table, a low
 * crown, a point below. Seen from under it, it is a disc.
 */
export const FACETS: readonly Facet[] = (() => {
  const out: Facet[] = [], rad = Math.PI / 180, turn = Math.PI / 8;
  /** A facet leaning `lean` degrees from level, whose middle meets the height `y` at `r` from the axis. */
  const add = (count: number, first: number, lean: number, r: number, y: number, down = false): void => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + first, s = Math.sin(lean * rad), c = Math.cos(lean * rad) * (down ? -1 : 1);
      out.push([Math.cos(a) * s, c, Math.sin(a) * s, s * r + c * y]);
    }
  };
  const table = 0.27, main = 32, rim = Math.cos(turn / 2), open = 1 - table / Math.tan(main * rad);
  out.push([0, 1, 0, table]);
  add(8, turn, 20, open * Math.cos(turn), table); // stars
  add(8, 0, main, 1, 0);
  add(16, turn / 2, 40, rim, 0);
  add(16, turn / 2, 39.5, rim, 0, true);
  add(8, 0, 36, 1, 0, true);
  return out;
})();

/** The stone as it stands: every facet a flat polygon, cut out of its plane by all the others. */
export const stoneShape = (): THREE.BufferGeometry => {
  const at: number[] = [], normals: number[] = [];
  FACETS.forEach(([x, y, z, w], i) => {
    const n = new THREE.Vector3(x, y, z), u = new THREE.Vector3(Math.abs(y) > 0.9 ? 1 : 0, Math.abs(y) > 0.9 ? 0 : 1, 0).cross(n).normalize(), v = n.clone().cross(u);
    let polygon = [[-3, -3], [3, -3], [3, 3], [-3, 3]].map(([a, b]) => n.clone().multiplyScalar(w).addScaledVector(u, a).addScaledVector(v, b));
    FACETS.forEach((f, j) => {
      if (i === j) return;
      const over = (p: THREE.Vector3) => p.x * f[0] + p.y * f[1] + p.z * f[2] - f[3], next: THREE.Vector3[] = [];
      polygon.forEach((p, k) => {
        const q = polygon[(k + 1) % polygon.length], a = over(p), b = over(q);
        if (a <= 1e-6) next.push(p);
        if ((a < -1e-6 && b > 1e-6) || (a > 1e-6 && b < -1e-6)) next.push(p.clone().lerp(q, a / (a - b)));
      });
      polygon = next;
    });
    for (let k = 1; k + 1 < polygon.length; k++) for (const p of [polygon[0], polygon[k], polygon[k + 1]]) { at.push(p.x, p.y, p.z); normals.push(x, y, z); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return g;
};
