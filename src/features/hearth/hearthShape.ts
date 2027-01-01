import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, hash3 } from '@core/math/shapeNoise';
import { BODY, HEARTH } from './hearth';

/**
 * A hearth stone by stone, as the chimneys of old log cabins were laid: flat
 * field stones in courses of uneven height, long ones bound round the corners
 * by turns, one great stone over the mouth, a shelf of slabs, shoulders drawn
 * in step by step, and a stack with a crown of thin stones. Between them, a
 * hand further in, dark clay.
 */

/** What the shader is told at every point: which stone, soot, how far inside the mouth, how deep in a joint. */
type Look = [number, number, number, number];
interface Stone { x: number; y: number; z: number; w: number; h: number; d: number; turn: number; tip: number; shape: number; own: number }

const SHAPES = 14;
const shapes = new Map<number, { p: Float32Array; n: Float32Array; i: Uint16Array }>();
/** One stone in a box of one metre: corners worn round, a face or two split off, nothing quite flat. */
const stoneShape = (k: number, plain: boolean) => { const at = plain ? k + SHAPES : k; let s = shapes.get(at); if (!s) shapes.set(at, s = newStone(k, plain)); return s; };
/** `plain`: with an eighth of the points, for one seen from afar. */
const newStone = (k: number, plain: boolean) => {
  const box = plain ? new THREE.BoxGeometry(2, 2, 2, 2, 2, 2) : new THREE.BoxGeometry(2, 2, 2, 7, 5, 5);
  box.deleteAttribute('uv'); box.deleteAttribute('normal');
  const g = mergeVertices(box), p = g.attributes.position as THREE.BufferAttribute, s = 5.1 + k * 7.7, roll = (n: number) => hash3(k + 1, n, 3, 4.4);
  // Splits: planes that take a corner off.
  const cuts = [0, 1, 2].map((c) => ({ n: new THREE.Vector3(roll(c * 3) - 0.5, (roll(c * 3 + 1) - 0.5) * 1.3, 0.25 + roll(c * 3 + 2) * 0.5).normalize(), at: 1.02 + roll(c + 20) * 0.35 }));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // More points near the edges, where the shape turns.
    for (const a of ['x', 'y', 'z'] as const) v[a] = Math.sign(v[a]) * Math.abs(v[a]) ** 0.55;
    const e = 7, k0 = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) / (Math.abs(v.x) ** e + Math.abs(v.y) ** e + Math.abs(v.z) ** e) ** (1 / e);
    v.multiplyScalar(k0);
    for (const c of cuts) { const over = v.dot(c.n) - c.at; if (over > 0) v.addScaledVector(c.n, -over); }
    const lump = (fbm3(v.x * 1.3 + 4, v.y * 1.1, v.z * 1.3, s, 3) - 0.5) * 0.42, tall = (fbm3(v.x * 1.7, 3, v.z * 1.4, s + 3, 2) - 0.5) * 0.34;
    v.set(v.x * (1 + lump * 0.35), v.y * (1 + tall), v.z * (1 + lump * 0.55));
    p.setXYZ(i, v.x / 2, v.y / 2, v.z / 2);
  }
  g.computeVertexNormals();
  return { p: p.array as Float32Array, n: g.attributes.normal.array as Float32Array, i: Uint16Array.from(g.index!.array) };
};

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** 0..1: soot over the mouth in a fan, all over behind it, and on the crown. */
const sootAt = (x: number, y: number, z: number, top: number): number => {
  const over = y - BODY.lintel, fan = z > BODY.front - 0.12 && over > -0.1 ? Math.exp(-((x / (0.3 + 0.35 * Math.max(0, over))) ** 2)) * (1 - smooth(0, 0.5, over)) : 0;
  return Math.max(fan * 0.85, top > 0 ? smooth(top - 0.35, top, y) * 0.55 : 0);
};
/** 0..1: how far in the glow of the fire one is. */
const insideAt = (x: number, y: number, z: number): number =>
  (1 - smooth(BODY.mouth + 0.05, BODY.mouth + 0.12, Math.abs(x))) * (1 - smooth(BODY.lintel, BODY.lintel + 0.05, y)) * smooth(BODY.inner - 0.14, BODY.inner - 0.09, z) * (1 - smooth(BODY.front - 0.12, BODY.front + 0.02, z));

class Heap {
  place: number[] = []; normal: number[] = []; laid: number[] = []; index: number[] = [];
  constructor(private readonly top: number, private readonly plain: boolean) {}
  private point(x: number, y: number, z: number, nx: number, ny: number, nz: number, own: number, deep: number): void {
    this.place.push(x, y, z); this.normal.push(nx, ny, nz);
    const look: Look = [own, sootAt(x, y, z, this.top), insideAt(x, y, z), deep];
    this.laid.push(...look);
  }
  stone({ x, y, z, w, h, d, turn, tip, shape, own }: Stone): void {
    const { p, n, i } = stoneShape(shape % SHAPES, this.plain), first = this.place.length / 3;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tip * 0.4, turn, tip)), v = new THREE.Vector3(), m = new THREE.Vector3();
    for (let k = 0; k < p.length; k += 3) {
      v.set(p[k] * w, p[k + 1] * h, p[k + 2] * d).applyQuaternion(q);
      m.set(n[k] / w, n[k + 1] / h, n[k + 2] / d).normalize().applyQuaternion(q);
      // Its flanks run into the joints.
      this.point(x + v.x, y + v.y, z + v.z, m.x, m.y, m.z, own, clamp((Math.max(Math.abs(p[k]) * 2 - (1 - 0.05 / w), Math.abs(p[k + 1]) * 2 - (1 - 0.05 / h)) * Math.min(w, h)) / 0.03) * 0.55);
    }
    for (const k of i) this.index.push(first + k);
  }
  /** Clay behind the stones: a plain block from `lo` to `hi`. */
  clay(lo: [number, number, number], hi: [number, number, number]): void {
    const box = new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]).translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
    const { position: p, normal: n } = box.attributes, first = this.place.length / 3;
    for (let i = 0; i < p.count; i++) this.point(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), -1, 1);
    for (let i = 0; i < box.index!.count; i++) this.index.push(first + box.index!.getX(i));
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.place, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aLaid', new THREE.Float32BufferAttribute(this.laid, 4));
    g.setIndex(this.index);
    return g;
  }
}

/** The outline at a height: half the width, back and front. */
const outline = (y: number): { half: number; back: number; front: number } => {
  if (y < BODY.shelf) return { half: BODY.half - 0.03 * (y / BODY.shelf), back: BODY.back, front: BODY.front };
  const t = Math.min(1, (y - BODY.shelf) / (BODY.shoulder - BODY.shelf)), stack = BODY.stack - 0.03 * clamp((y - BODY.shoulder) / 4);
  return { half: (BODY.half - 0.1) * (1 - t) + stack * t, back: BODY.back, front: (BODY.front - 0.08) * (1 - t) + (BODY.back + BODY.deep) * t };
};

export const hearthGeometry = (rounds: number, top: number, plain = false): THREE.BufferGeometry => {
  const end = rounds === 1 ? BODY.lintel : rounds === 2 ? BODY.shelf : top, heap = new Heap(rounds === HEARTH.rounds ? top : 0, plain);
  let n = 0;
  const roll = () => hash3(++n, 17, 5, 1.7);
  /** Stones side by side from `a` to `b` along x or z, their outer face at `face`. */
  const row = (along: 'x' | 'z', a: number, b: number, face: number, out: number, deep: number, y: number, h: number) => {
    const long = b - a, many = Math.max(1, Math.round(long / (0.19 + h * 0.9 + roll() * 0.12))), wide = Array.from({ length: many }, () => 0.6 + roll() * 0.9), sum = wide.reduce((s, w) => s + w, 0);
    let at = a;
    for (const w0 of wide) {
      const w = (w0 / sum) * long, mid = at + w / 2, off = face - out * (deep / 2 - (roll() - 0.45) * 0.03);
      at += w;
      const turn = (along === 'z' ? Math.PI / 2 : 0) + (out < 0 ? Math.PI : 0) + (roll() - 0.5) * 0.07;
      heap.stone({ x: along === 'x' ? mid : off, z: along === 'x' ? off : mid, y: y + h / 2, w: w - 0.012, h: h * (0.93 + roll() * 0.07), d: deep, turn, tip: (roll() - 0.5) * 0.05, shape: Math.floor(roll() * SHAPES), own: roll() });
    }
  };
  /** One course round the outline. By turns the stones of the front and those of the sides reach round the corner. */
  const course = (y: number, h: number, turnNo: number, grow = 0) => {
    const { half, back, front } = outline(y + h / 2), H = half + grow, B = back - grow, F = front + grow, open = y < BODY.lintel - 0.02;
    const deep = open ? BODY.half - BODY.mouth : Math.min(0.24, H * 0.8), behind = open ? BODY.inner - BODY.back : Math.min(0.24, H * 0.8);
    const long = turnNo % 2 === 0;
    if (open) for (const s of [-1, 1]) {
      // The cheeks: the wall is one stone thick there, seen from the front, the side and the fire.
      row('z', B + (long ? 0 : behind), F, s * H, s, deep + (H - BODY.half), y, h);
      if (!long) row('x', s < 0 ? -H : H - 0.3, s < 0 ? -H + 0.3 : H, B, -1, behind, y, h);
    } else {
      for (const s of [-1, 1]) row('z', B + (long ? 0 : deep * 0.9), F - (long ? 0 : deep * 0.9), s * H, s, deep, y, h);
      row('x', -H + (long ? deep * 0.9 : 0), H - (long ? deep * 0.9 : 0), F, 1, deep, y, h);
    }
    row('x', -H + (long || open ? 0.24 : 0), H - (long || open ? 0.24 : 0), B, -1, behind, y, h);
  };
  /** Courses from `from` to `to`, each as high as its stones happen to be. */
  const courses = (from: number, to: number, high: number) => {
    const count = Math.max(1, Math.round((to - from) / high)), tall = Array.from({ length: count }, () => 0.7 + roll() * 0.6), sum = tall.reduce((s, h) => s + h, 0);
    let y = from;
    tall.forEach((t, i) => { const h = (t / sum) * (to - from); course(y, h, i); y += h; });
  };
  const IN = 0.035;
  // Slabs before the fire, sunk in the ground.
  for (const [x, w] of [[-0.46, 0.44], [0.02, 0.5], [0.49, 0.42]]) heap.stone({ x, y: -0.005, z: BODY.front + 0.16, w, h: 0.11, d: 0.36, turn: (roll() - 0.5) * 0.12, tip: 0, shape: Math.floor(roll() * SHAPES), own: roll() });
  // The foot, in the ground where that is level.
  courses(-BODY.foot, 0, 0.15);
  courses(0, BODY.lintel, 0.135);
  for (const s of [-1, 1]) heap.clay(s < 0 ? [-BODY.half + 0.05, -BODY.foot + 0.05, BODY.back + IN] : [BODY.mouth + 0.05, -BODY.foot + 0.05, BODY.back + IN], s < 0 ? [-BODY.mouth - 0.05, BODY.lintel - 0.03, BODY.front - 0.05] : [BODY.half - 0.05, BODY.lintel - 0.03, BODY.front - 0.05]);
  heap.clay([-BODY.mouth - 0.05, -BODY.foot + 0.05, BODY.back + IN], [BODY.mouth + 0.05, BODY.lintel - 0.03, BODY.inner - IN]);
  if (rounds > 1) {
    // The great stone over the mouth, what lies beside and behind it, and the slabs of the shelf.
    const high = 0.21;
    heap.stone({ x: 0.015, y: BODY.lintel + high / 2 - 0.005, z: BODY.front - 0.12, w: 1.14, h: high, d: 0.28, turn: 0.008, tip: 0.012, shape: 3, own: 0.62 });
    for (const s of [-1, 1]) { row('x', s < 0 ? -BODY.half + 0.02 : 0.59, s < 0 ? -0.56 : BODY.half - 0.02, BODY.front, 1, 0.24, BODY.lintel, high); row('z', BODY.back, BODY.front - 0.22, s * (BODY.half - 0.02), s, 0.24, BODY.lintel, high); }
    row('x', -BODY.half + 0.24, BODY.half - 0.24, BODY.back, -1, 0.24, BODY.lintel, high);
    const under = BODY.shelf - 0.08;
    courses(BODY.lintel + high, under, 0.13);
    heap.clay([-BODY.half + 0.06, BODY.lintel + 0.02, BODY.back + IN], [BODY.half - 0.06, under, BODY.front - 0.05]);
    for (const [x, w] of [[-0.53, 0.62], [0.06, 0.6], [0.6, 0.5]]) heap.stone({ x, y: under + 0.042, z: (BODY.back + BODY.front) / 2 + 0.035, w: w + 0.01, h: 0.085, d: BODY.front - BODY.back + 0.1, turn: (roll() - 0.5) * 0.02, tip: 0, shape: Math.floor(roll() * SHAPES), own: roll() });
  }
  if (rounds > 2) {
    courses(BODY.shelf, BODY.shoulder, 0.115);
    for (let y = BODY.shelf; y < BODY.shoulder - 0.01; y += 0.1) { const o = outline(y + 0.1); heap.clay([-o.half + IN, y - 0.03, o.back + IN], [o.half - IN, y + 0.07, o.front - IN]); }
    courses(BODY.shoulder, end - 0.07, 0.125);
    const o = outline(end);
    heap.clay([-o.half + IN, BODY.shoulder - 0.05, o.back + IN], [o.half - IN, end - 0.16, o.front - IN]);
    // The crown: thin stones that stand out a little, round a dark hole.
    course(end - 0.07, 0.075, 0, 0.045);
  }
  return heap.done();
};

const made = new Map<string, THREE.BufferGeometry>();
/** The same for all hearths of one height. */
export const hearthShape = (rounds: number, top: number, plain = false): THREE.BufferGeometry => {
  const key = `${rounds < 3 ? rounds : `3-${top.toFixed(2)}`}${plain ? ' plain' : ''}`;
  let g = made.get(key);
  if (!g) made.set(key, g = hearthGeometry(rounds, top, plain));
  return g;
};
