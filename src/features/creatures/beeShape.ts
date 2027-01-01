import * as THREE from 'three';

/**
 * The body of a lumabee, in metres, its head to +Z: a round furry bumblebee whose
 * tail has taken the light of the woken oak. The fur is real hairs, one thin
 * triangle each.
 *
 * aPart: what it is (0 skin, 1 hair, 2 eye, 3 leg or feeler, 4 wing), how far along
 * it (hair: root to tip), where on the body from tail 0 to head 1, a number of its own.
 * aHinge (wings only): where it hangs, and its side; a wing lies flat in x (out) and z.
 */
let made: THREE.BufferGeometry | null = null;

interface Bulge { at: [number, number, number]; r: [number, number, number]; hairs: number; long: number }
const TAIL = -0.150, HEAD = 0.150;
const BODY: Bulge[] = [
  { at: [0, 0.000, -0.062], r: [0.064, 0.060, 0.088], hairs: 2600, long: 0.022 },
  { at: [0, 0.012, 0.048], r: [0.060, 0.058, 0.056], hairs: 2300, long: 0.026 },
  { at: [0, -0.002, 0.112], r: [0.041, 0.040, 0.032], hairs: 700, long: 0.013 },
];

export const beeShape = (): THREE.BufferGeometry => {
  if (made) return made;
  const pos: number[] = [], nor: number[] = [], part: number[] = [], hinge: number[] = [], index: number[] = [];
  let s = 7;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const put = (p: THREE.Vector3, n: THREE.Vector3, a: [number, number, number, number], h: [number, number, number, number] = [0, 0, 0, 0]) => {
    pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); part.push(...a); hinge.push(...h);
    return pos.length / 3 - 1;
  };
  const along = (z: number) => (z - TAIL) / (HEAD - TAIL);
  /** A ball, drawn out; its rows run from tail to head. */
  const ball = (b: Pick<Bulge, 'at' | 'r'>, kind: number, rows: number, sides: number) => {
    const first = pos.length / 3;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= sides; j++) {
      const v = (i / rows) * Math.PI, u = (j / sides) * Math.PI * 2;
      const d = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.sin(v) * Math.sin(u), -Math.cos(v));
      const p = new THREE.Vector3(b.at[0] + d.x * b.r[0], b.at[1] + d.y * b.r[1], b.at[2] + d.z * b.r[2]);
      put(p, new THREE.Vector3(d.x / b.r[0], d.y / b.r[1], d.z / b.r[2]).normalize(), [kind, 0, along(p.z), 0.5]);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < sides; j++) {
      const a = first + i * (sides + 1) + j, c = a + sides + 1;
      index.push(a, a + 1, c, c, a + 1, c + 1);
    }
  };
  /** A thin limb through some points. */
  const limb = (points: [number, number, number][], thick: number, thin: number) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps = 7, sides = 5, first = pos.length / 3;
    const frames = curve.computeFrenetFrames(steps, false);
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= sides; j++) {
      const u = (j / sides) * Math.PI * 2, w = THREE.MathUtils.lerp(thick, thin, i / steps);
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(u)).addScaledVector(frames.binormals[i], Math.sin(u));
      const p = curve.getPointAt(i / steps);
      put(p.clone().addScaledVector(n, w), n, [3, i / steps, along(p.z), 0.5]);
    }
    for (let i = 0; i < steps; i++) for (let j = 0; j < sides; j++) {
      const a = first + i * (sides + 1) + j, c = a + sides + 1;
      index.push(a, a + 1, c, c, a + 1, c + 1);
    }
  };

  for (const b of BODY) ball(b, 0, 14, 20);
  // Fur: leans back, thinner on the belly.
  for (const b of BODY) for (let i = 0; i < b.hairs; i++) {
    const v = Math.acos(1 - 2 * rand()), u = rand() * Math.PI * 2;
    const d = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.sin(v) * Math.sin(u), Math.cos(v));
    const n = new THREE.Vector3(d.x / b.r[0], d.y / b.r[1], d.z / b.r[2]).normalize();
    const root = new THREE.Vector3(b.at[0] + d.x * b.r[0], b.at[1] + d.y * b.r[1], b.at[2] + d.z * b.r[2]);
    const long = b.long * (0.65 + 0.6 * rand()) * (d.y < -0.4 ? 0.6 : 1);
    const way = n.clone().add(new THREE.Vector3((rand() - 0.5) * 0.5, (rand() - 0.5) * 0.5, -0.55 + (rand() - 0.5) * 0.4)).normalize();
    const side = new THREE.Vector3().crossVectors(way, new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5)).normalize().multiplyScalar(0.0013);
    const own = rand(), z = along(root.z);
    // Lit as the coat is, not as each hair: else it glitters.
    const a = put(root.clone().sub(side), n, [1, 0, z, own]), c = put(root.clone().add(side), n, [1, 0, z, own]);
    const tip = put(root.clone().addScaledVector(way, long), n.clone().lerp(way, 0.4).normalize(), [1, 1, z, own]);
    index.push(a, c, tip);
  }
  for (const x of [-1, 1]) {
    ball({ at: [x * 0.030, 0.004, 0.124], r: [0.014, 0.022, 0.017] }, 2, 8, 10);
    limb([[x * 0.012, 0.026, 0.134], [x * 0.020, 0.052, 0.152], [x * 0.034, 0.050, 0.184]], 0.0028, 0.0022);
    // Legs hang in flight, the last pair broad with baskets.
    for (const [z, back, thick] of [[0.070, 0.02, 0.0036], [0.042, -0.01, 0.0038], [0.012, -0.045, 0.0062]] as const)
      limb([[x * 0.030, -0.034, z], [x * 0.062, -0.058, z + back * 0.4], [x * 0.052, -0.092, z + back], [x * 0.046, -0.108, z + back * 1.5]], thick, 0.0014);
    // Wings: the fore wing long, the hind one small behind it.
    for (const [long, wide, z, hind] of [[0.165, 0.060, 0.050, 0], [0.105, 0.042, 0.022, 1]] as const) {
      const first = pos.length / 3, steps = 10, across = 4;
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= across; j++) {
        const t = i / steps, w = wide * Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.62) ** 2 * (t < 0.62 ? 1 : (0.62 / 0.40) ** 2))) + 0.004;
        put(new THREE.Vector3(t * long, 0, 0.3 * wide * t + (0.35 - j / across) * w), new THREE.Vector3(0, 1, 0), [4, t, j / across, hind], [x * 0.030, 0.056, z, x]);
      }
      for (let i = 0; i < steps; i++) for (let j = 0; j < across; j++) {
        const a = first + i * (across + 1) + j, c = a + across + 1;
        index.push(a, a + 1, c, c, a + 1, c + 1);
      }
    }
  }
  made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  made.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  made.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 4));
  made.setAttribute('aHinge', new THREE.Float32BufferAttribute(hinge, 4));
  made.setIndex(index);
  made.computeBoundingSphere();
  return made;
};
