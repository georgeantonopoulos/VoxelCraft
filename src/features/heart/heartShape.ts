import * as THREE from 'three';

/**
 * The body of the Heart, after very old live oaks: a short bole that is seven
 * trunks grown into one, each running from its own root up and out into a limb as
 * thick as a common tree, sinuous, with elbows, some of it broken off. One strand
 * for each hollow, so that light given to one root climbs to one limb.
 *
 * The bole is a distance to all strands at once, skinned, so roots, columns and
 * limbs run into each other; what goes on beyond it is tubes. Pure; made in a
 * worker (`heart.worker.ts`). Middle of the bole at x = z = 0, its ground at y = 0.
 */

export const VOICES = 7;
/** Height of the whole tree, about, and how far its limbs reach (m). */
export const HEART_SIZE = { tall: 34, wide: 26 } as const;

export interface Wood { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array; depth: Float32Array; /** voice, open (0 in a crevice), 0, metres of wood from the root */ born: Float32Array }
export interface Leaves { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array; rand: Float32Array; ao: Float32Array; /** where it leaves the twig, and how far from the root */ born: Float32Array }
/** A length of limb one can stand on: from a to b, its thickness. */
export type Limb = [ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number];
export interface HeartShape {
  near: Wood; far: Wood; leaves: Leaves;
  /** The bole for feet and hands. */
  bole: { positions: Float32Array; indices: Uint32Array };
  limbs: Limb[];
  /** The tips of the seven roots, x y z each. */
  roots: Float32Array;
  /** The farthest twig from the ground along the wood (m). */
  reach: number;
}

interface Node { p: THREE.Vector3; r: number; s: number }
interface Branch { nodes: Node[]; depth: number; voice: number }

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
/** Metres the picture of the bark covers. */
const TILE = 1.3;
/** Which way each root and its limb go. */
export const strandAngle = (voice: number): number => (voice / VOICES) * TAU + Math.sin(voice * 2.3 + 0.7) * 0.2;
/** How steeply each limb leaves the bole (radians above level): low, wide ones between high ones. */
const RISE = [0.3, 1.05, 0.5, 1.22, 0.24, 0.85, 0.62];
const FORK = [5.0, 7.4, 5.8, 8.2, 4.7, 6.9, 6.2];

const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
const smooth = (lo: number, hi: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, y: number, z: number): number => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h), mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const face = (n: number) => mix(mix(hash(i, j, n), hash(i + 1, j, n), u), mix(hash(i, j + 1, n), hash(i + 1, j + 1, n), u), v);
  return mix(face(k), face(k + 1), w);
};
const roundMin = (a: number, b: number, k: number): number => { const h = Math.max(0, 1 - Math.abs(a - b) / k); return Math.min(a, b) - h * h * k * 0.25; };

/** A smooth line through a few points, `step` metres between its nodes. */
const through = (points: { p: THREE.Vector3; r: number }[], step: number, from: number): Node[] => {
  const curve = new THREE.CatmullRomCurve3(points.map((q) => q.p), false, 'centripetal'), long = curve.getLength(), n = Math.max(2, Math.round(long / step));
  const out: Node[] = [];
  // Radius follows the same share of the way between the points.
  const at = points.map((_, i) => i / (points.length - 1));
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = curve.getPoint(t);
    let k = 1;
    while (k < at.length - 1 && at[k] < t) k++;
    const f = (t - at[k - 1]) / (at[k] - at[k - 1]);
    out.push({ p, r: points[k - 1].r + (points[k].r - points[k - 1].r) * f, s: 0 });
  }
  out.forEach((q, i) => { q.s = i ? out[i - 1].s + q.p.distanceTo(out[i - 1].p) : from; });
  return out;
};

/** The skeleton: seven strands from root tip to limb tip, and all that branches from them. */
const grow = (rand: () => number, ground: (x: number, z: number) => number): { strands: Branch[]; branches: Branch[] } => {
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const strands: Branch[] = [], branches: Branch[] = [];

  /** A limb: it wanders, bends sharply here and there, and turns up again at its end toward the light. */
  const wander = (start: Node, dir: THREE.Vector3, long: number, r: number, thin: number, climb: number, step: number): Node[] => {
    const nodes: Node[] = [{ p: start.p.clone(), r, s: start.s }], d = dir.clone().normalize(), p = start.p.clone(), n = Math.max(2, Math.round(long / step)), each = long / n;
    let aim = d.clone(), next = rr(1.5, 3.2);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      next -= each;
      if (next <= 0) {
        next = rr(1.5, 3.4) * Math.min(1, long / 8);
        // An elbow.
        aim = d.clone().add(new THREE.Vector3(rr(-1, 1), rr(-0.9, 0.8), rr(-1, 1)).multiplyScalar(1.05)).normalize();
        aim.lerp(dir, 0.42).normalize();
        // Crooked, but it never turns back on itself.
        for (let k = 0; k < 6 && aim.dot(dir) < 0.55; k++) aim.lerp(dir, 0.25).normalize();
      }
      d.lerp(aim, Math.min(1, each * 1.0)).addScaledVector(UP, (climb + 0.16 * smooth(0.45, 1, t)) * each).normalize();
      p.addScaledVector(d, each);
      // Never into the ground.
      const floor = ground(p.x, p.z) + 1.5;
      if (p.y < floor) { p.y = floor; d.y = Math.max(d.y, 0.15); }
      nodes.push({ p: p.clone(), r: r * (1 - (1 - thin) * Math.pow(t, 0.85)), s: start.s + each * i });
    }
    // Wood bends; it has no corners.
    if (step >= 0.5) for (let pass = 0; pass < 3; pass++) for (let i = 1; i < nodes.length - 1; i++) nodes[i].p.lerp(nodes[i - 1].p.clone().add(nodes[i + 1].p).multiplyScalar(0.5), 0.5);
    return nodes;
  };

  const branch = (parent: Branch, at: number, side: number, depth: number, first: boolean): void => {
    const nodes = parent.nodes, node = nodes[at], before = nodes[Math.max(0, at - 1)].p;
    const along = node.p.clone().sub(before).normalize(), t = at / (nodes.length - 1);
    const across = along.clone().cross(UP).normalize(), over = across.clone().cross(along).normalize();
    // To either side in turn, a little up; now and then hanging.
    const out = along.clone().multiplyScalar(rr(0.5, 1.0)).addScaledVector(across, side * rr(0.7, 1.1)).addScaledVector(over, rr(-0.25, 0.75)).normalize();
    const left = nodes[nodes.length - 1].s - node.s, whole = nodes[nodes.length - 1].s - nodes[0].s;
    let long = depth === 2 ? Math.min(9.5, 2.6 + left * 0.55 * rr(0.7, 1.15)) : depth === 3 ? Math.min(3.8, 0.9 + (left + whole * 0.25) * 0.42 * rr(0.7, 1.2)) : rr(0.7, 1.7);
    // Long dead: storms have had their share.
    const broken = depth < 4 && depth > 1 && !first && rand() < 0.15;
    if (broken) long *= rr(0.18, 0.4);
    const r = Math.min(node.r * (depth === 2 ? 0.56 : 0.6), node.r * 0.9, depth === 2 ? 0.34 : depth === 3 ? 0.11 : 0.032);
    const child: Branch = { voice: parent.voice, depth, nodes: wander({ ...node, p: node.p.clone().addScaledVector(out, -node.r * 0.15) }, out, long, Math.max(0.012, r), broken ? 0.75 : depth === 4 ? 0.35 : 0.22, depth === 2 ? 0.01 : 0.03, depth === 2 ? 0.75 : depth === 3 ? 0.5 : 0.45) };
    branches.push(child);
    if (!broken && t <= 1) children(child, depth + 1);
  };
  const children = (parent: Branch, depth: number): void => {
    if (depth > 4) return;
    const nodes = parent.nodes, whole = nodes[nodes.length - 1].s - nodes[0].s;
    const every = depth === 2 ? 1.45 : depth === 3 ? 0.85 : 0.6, start = depth === 2 ? 0.2 : 0.22;
    let side = rand() < 0.5 ? -1 : 1, due = nodes[0].s + whole * start;
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i].s < due) continue;
      due = nodes[i].s + every * rr(0.7, 1.35);
      side = -side;
      branch(parent, i, side, depth, false);
    }
    // It goes on at its tip.
    if (depth > 2) for (const s of [-0.5, 0.5]) branch(parent, nodes.length - 1, s, depth, true);
  };

  for (let v = 0; v < VOICES; v++) {
    const a = strandAngle(v), out = rr(8.5, 12.5), bend = rr(-0.5, 0.5), turn = 0.28;
    const at = (r: number, y: number, off: number, onGround = false) => { const x = Math.cos(a + off) * r, z = Math.sin(a + off) * r; return new THREE.Vector3(x, onGround ? ground(x, z) + y : y, z); };
    const fork = FORK[v] + rr(-0.3, 0.3), thick = rr(0.92, 1.14);
    // Out of the earth, over it like a ridge, up into the bole.
    const low = through([
      { p: at(out, -1.3, bend, true), r: 0.12 }, { p: at(out * 0.8, -0.12, bend * 0.75, true), r: 0.26 }, { p: at(out * 0.6, -0.02, bend * 0.35 + 0.08, true), r: 0.36 },
      { p: at(Math.max(4, out * 0.4), 0.08, bend * 0.1, true), r: 0.5 }, { p: at(2.7, 0.5, 0, true), r: 0.78 }, { p: at(1.95, 1.8, turn * 0.3), r: 0.98 * thick },
      { p: at(1.5, 3.6, turn * 0.7), r: 1.0 * thick }, { p: at(1.42, fork, turn), r: 1.02 * thick },
    ], 0.55, 0);
    const base = low[low.length - 1], dir = new THREE.Vector3(Math.cos(a + turn) * Math.cos(RISE[v]), Math.sin(RISE[v]), Math.sin(a + turn) * Math.cos(RISE[v]));
    const long = rr(18, 22);
    const limb = wander(base, dir, long, base.r, 0.1, RISE[v] > 0.8 ? -0.012 : -0.004, 0.7);
    const strand: Branch = { nodes: [...low, ...limb.slice(1)], depth: 1, voice: v };
    strands.push(strand);
    children({ nodes: limb, depth: 1, voice: v }, 2);
  }
  return { strands, branches };
};

/** Where a strand leaves the bole and goes on as a tube: metres from the middle, out along the root and up along the limb. */
const ROOT_LEAVES = 4.3, LIMB_LEAVES = 4.4, HANDOVER = 1.5;
const handover = (nodes: Node[]): { root: number; limb: number } => {
  const flat = (n: Node) => Math.hypot(n.p.x, n.p.z);
  const inside = nodes.findIndex((n) => flat(n) < ROOT_LEAVES);
  let limb = nodes.length - 1;
  for (let i = inside; i < nodes.length; i++) if (Math.hypot(flat(nodes[i]), Math.max(0, nodes[i].p.y - 6.5)) > LIMB_LEAVES && nodes[i].p.y > 3) { limb = i; break; }
  return { root: inside, limb };
};

interface Segment { ax: number; ay: number; az: number; dx: number; dy: number; dz: number; ll: number; r0: number; r1: number; s0: number; s1: number; voice: number }

class Mesh {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; idx: number[] = []; depth: number[] = []; born: number[] = [];
  get count() { return this.pos.length / 3; }
  add(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, depth: number, voice: number, open: number, s: number): number {
    this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(u, v); this.depth.push(depth); this.born.push(voice, open, 0, s);
    return this.count - 1;
  }
  done(): Wood { return { positions: new Float32Array(this.pos), normals: new Float32Array(this.nrm), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.idx), depth: new Float32Array(this.depth), born: new Float32Array(this.born) }; }
}

/** One length of round wood. */
/** Across a strand, away from the middle of the tree (a root, a level limb: its ridge). The bark is laid from here. */
const outwardOf = (x: number, z: number, axis: THREE.Vector3): THREE.Vector3 => {
  const l = Math.hypot(x, z) || 1, out = new THREE.Vector3(x / l, 0, z / l).lerp(UP, smooth(0.5, 0.9, Math.abs((axis.x * x + axis.z * z) / l)));
  return out.addScaledVector(axis, -out.dot(axis)).normalize();
};
/** `goesOn`: 1 or -1 when it takes over from the bole, up or down the strand: its bark goes on where that of the bole ends. */
const tube = (m: Mesh, nodes: Node[], voice: number, depth: number, sides: number, goesOn = 0): void => {
  if (nodes.length < 2) return;
  const first = m.count, ring = sides + 1, give = Math.max(0, (depth - 1) / 3);
  let dir = nodes[1].p.clone().sub(nodes[0].p).normalize();
  const a = goesOn ? outwardOf(nodes[0].p.x, nodes[0].p.z, dir) : (Math.abs(dir.y) < 0.95 ? UP : new THREE.Vector3(1, 0, 0)).clone().cross(dir).normalize(), b = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
  const around = Math.max(1, Math.round((TAU * nodes[0].r) / TILE));
  const sense = goesOn || 1;
  let v = goesOn ? nodes[0].s / TILE : voice * 0.37 + depth * 0.21;
  nodes.forEach((q, i) => {
    // A bough begins thin in the middle of the wood it grows from, or the rim of its first ring stands out of that like a sawn pipe.
    const r = q.r * (!goesOn && i === 0 && nodes.length > 2 ? 0.45 : 1);
    if (i) {
      const nd = (i < nodes.length - 1 ? nodes[i + 1].p.clone().sub(nodes[i - 1].p) : q.p.clone().sub(nodes[i - 1].p)).normalize();
      a.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(dir, nd));
      dir = nd;
      v += sense * (q.p.distanceTo(nodes[i - 1].p) * around) / (Math.PI * Math.max(0.04, q.r + nodes[i - 1].r));
    }
    b.copy(dir).cross(a).normalize();
    for (let s = 0; s <= sides; s++) {
      const w = ((s % sides) / sides) * TAU;
      n.copy(a).multiplyScalar(Math.cos(w)).addScaledVector(b, Math.sin(w));
      // Thick wood is not turned on a lathe.
      const at = (f: number, g: number, o: number) => noise(q.p.x * f + n.x * g + o, q.p.y * f + n.y * g + o, q.p.z * f + n.z * g + o) - 0.5;
      const uneven = q.r > 0.1 ? 1 + (0.55 * at(0.75, 0.8, 5) + 0.3 * at(1.9, 1.3, 31)) * smooth(0.1, 0.35, q.r) : 1;
      m.add(p.copy(q.p).addScaledVector(n, r * uneven), n, sense * (s / sides) * around, v, give, voice, 1, q.s);
    }
  });
  for (let i = 0; i < nodes.length - 1; i++) for (let s = 0; s < sides; s++) { const c = first + i * ring + s; m.idx.push(c, c + 1, c + ring, c + 1, c + ring + 1, c + ring); }
  // Its end: a short cone, or the splintered stump of what broke off.
  const last = nodes[nodes.length - 1], tip = m.add(p.copy(last.p).addScaledVector(dir, last.r * 0.9), dir, 0, v, give, voice, 1, last.s), end = first + (nodes.length - 1) * ring;
  for (let s = 0; s < sides; s++) m.idx.push(end + s, end + s + 1, tip);
};

/** Skins the bole. `step`: size of a cell (m); `lines`: the strands a little farther than they are skinned, for the run of the bark. */
const bole = (m: Mesh, segments: Segment[], lines: Segment[], step: number, hollowAt: number): void => {
  const LOW = [-5.6, -2.6, -5.6], HIGH = [5.6, 12.4, 5.6], BLOCK = 4;
  const n = LOW.map((l, i) => Math.ceil((HIGH[i] - l) / step) + 1), [nx, ny, nz] = n, at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const hx = Math.cos(hollowAt) * 2.35, hz = Math.sin(hollowAt) * 2.35;
  const to = { voice: 0, s: 0, ang: 0 };
  /** Distance to the wood; `to` is told whose it is. */
  const wood = (x: number, y: number, z: number, fine: boolean): number => {
    // The core they have grown round.
    const cy = Math.min(5.4, Math.max(-1, y));
    let d = Math.hypot(x, y - cy, z) - 1.35, nearest = Infinity;
    for (const g of segments) {
      const px = x - g.ax, py = y - g.ay, pz = z - g.az, t = Math.min(1, Math.max(0, (px * g.dx + py * g.dy + pz * g.dz) / g.ll));
      const e = Math.hypot(px - g.dx * t, py - g.dy * t, pz - g.dz * t) - (g.r0 + (g.r1 - g.r0) * t);
      if (e < nearest) { nearest = e; to.voice = g.voice; to.s = g.s0 + (g.s1 - g.s0) * t; }
      // Deep furrows stay between the columns.
      if (e < d + 0.45) d = roundMin(d, e, 0.45);
    }
    if (!fine) return d;
    // Burls, and ribs that run up it with furrows between them.
    const rib = Math.abs(noise(x * 1.7 + 40, y * 0.28, z * 1.7) - 0.5) * 2;
    d += (noise(x * 0.9 + 7, y * 0.6, z * 0.9) - 0.5) * 0.4 + (noise(x * 2.6, y * 0.9 + 3, z * 2.6) - 0.5) * 0.16 + Math.max(0, 0.3 - rib) * 0.75 * smooth(0.4, 1.6, Math.hypot(x, z));
    // A hollow at the foot, between two roots, as high as a child.
    const q = (Math.hypot((x - hx) / 1.0, (y - 0.75) / 1.45, (z - hz) / 1.0) - 1) * 0.85;
    return -roundMin(-d, q, 0.25);
  };
  const d = new Float32Array(nx * ny * nz), ask = (i: number, j: number, k: number) => wood(LOW[0] + i * step, LOW[1] + j * step, LOW[2] + k * step, true);
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const half = (BLOCK - 1) / 2, mid = ask(i0 + half, j0 + half, k0 + half), far = Math.abs(mid) > BLOCK * step * 1.3;
    for (let k = k0; k < Math.min(nz, k0 + BLOCK); k++) for (let j = j0; j < Math.min(ny, j0 + BLOCK); j++) for (let i = i0; i < Math.min(nx, i0 + BLOCK); i++) d[at(i, j, k)] = far ? mid : ask(i, j, k);
  }
  const near = (x: number, y: number, z: number) => {
    const c = [x, y, z].map((v, a) => Math.max(0, Math.min(n[a] - 1.001, (v - LOW[a]) / step))), [i, j, k] = c.map(Math.floor), [u, v, w] = [c[0] - i, c[1] - j, c[2] - k];
    const row = (q: number, r: number) => d[at(i, q, r)] * (1 - u) + d[at(i + 1, q, r)] * u;
    return (row(j, k) * (1 - v) + row(j + 1, k) * v) * (1 - w) + (row(j, k + 1) * (1 - v) + row(j + 1, k + 1) * v) * w;
  };
  interface Point { p: THREE.Vector3; n: THREE.Vector3; open: number; voice: number; s: number }
  const cell = new Int32Array(d.length).fill(-1), points: Point[] = [], e = step * 0.8;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, cuts = 0;
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue;
      const a = d[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], o = c | bit, b = d[at(i + (o & 1), j + ((o >> 1) & 1), k + (o >> 2))];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (bit === 1 ? t : 0); sy += ((c >> 1) & 1) + (bit === 2 ? t : 0); sz += (c >> 2) + (bit === 4 ? t : 0); cuts++;
    }
    if (!cuts) continue;
    const p = new THREE.Vector3(LOW[0] + (i + sx / cuts) * step, LOW[1] + (j + sy / cuts) * step, LOW[2] + (k + sz / cuts) * step);
    const nrm = new THREE.Vector3(near(p.x + e, p.y, p.z) - near(p.x - e, p.y, p.z), near(p.x, p.y + e, p.z) - near(p.x, p.y - e, p.z), near(p.x, p.y, p.z + e) - near(p.x, p.y, p.z - e)).normalize();
    let open = 0;
    for (const far of [0.2, 0.5, 1.0]) open += Math.min(1, Math.max(0, near(p.x + nrm.x * far, p.y + nrm.y * far, p.z + nrm.z * far) / far)) / 3;
    wood(p.x, p.y, p.z, false);
    cell[at(i, j, k)] = points.length;
    points.push({ p, n: nrm, open, voice: to.voice, s: to.s });
  }
  // The bark of a strand runs along it and is cut open on the side of the others, where nobody sees.
  const strands = Array.from({ length: VOICES }, (_, v) => lines.filter((g) => g.voice === v));
  const made = new Map<number, number>(), ax = new THREE.Vector3(), rel = new THREE.Vector3();
  interface Lie { s: number; turned: number }
  /** Where a point lies on a strand: metres along it and the angle round it. `by`: only within a step of there. */
  const lie = (id: number, voice: number, by?: number): Lie => {
    const q = points[id];
    let best = strands[voice][0], least = Infinity, along = 0;
    for (const g of strands[voice]) {
      if (by !== undefined && (g.s1 < by - 0.3 || g.s0 > by + 0.3)) continue;
      const px = q.p.x - g.ax, py = q.p.y - g.ay, pz = q.p.z - g.az, t = Math.min(1, Math.max(0, (px * g.dx + py * g.dy + pz * g.dz) / g.ll)), l = Math.hypot(px - g.dx * t, py - g.dy * t, pz - g.dz * t);
      if (l < least) { least = l; best = g; along = t; rel.set(px - g.dx * t, py - g.dy * t, pz - g.dz * t); }
    }
    ax.set(best.dx, best.dy, best.dz).normalize();
    // Angle round the strand, 0 on the side away from the middle of the tree (a root: its ridge).
    const outward = outwardOf(best.ax + best.dx * along, best.az + best.dz * along, ax);
    const side = ax.clone().cross(outward);
    return { s: best.s0 + (best.s1 - best.s0) * along, turned: Math.atan2(rel.dot(side), rel.dot(outward)) };
  };
  const lies = new Map<number, Lie>();
  const lieOf = (id: number, voice: number): Lie => {
    const key = id * VOICES + voice;
    let l = lies.get(key);
    if (!l) lies.set(key, l = lie(id, voice));
    return l;
  };
  const put = (id: number, voice: number, l: Lie, s: number): number => m.add(points[id].p, points[id].n, l.turned / TILE, l.s / TILE, 0, voice, points[id].open, s);
  const face = (a: number, b: number, c: number) => {
    if (a < 0 || b < 0 || c < 0) return;
    const va = points[a].voice, vb = points[b].voice, vc = points[c].voice, voice = vb === vc ? vb : va, ids = [a, b, c], own = ids.map((id) => lieOf(id, voice));
    // Where a limb bends away, or the bark has come all the way round, two ends of it meet in a ridge: one picture is never drawn out from one end to the other.
    const spread = Math.max(...own.map((l) => l.s)) - Math.min(...own.map((l) => l.s)), wide = Math.max(...own.map((l) => l.turned)) - Math.min(...own.map((l) => l.turned));
    if (spread < step * 3 && wide < 1.2) {
      for (let i = 0; i < 3; i++) {
        const key = ids[i] * VOICES + voice;
        let at = made.get(key);
        if (at === undefined) made.set(key, at = put(ids[i], voice, own[i], own[i].s));
        m.idx.push(at);
      }
      return;
    }
    const by = own[0];
    for (let i = 0; i < 3; i++) {
      const l = spread < step * 3 || i === 0 ? { ...own[i] } : lie(ids[i], voice, by.s);
      while (l.turned - by.turned > Math.PI) l.turned -= TAU;
      while (l.turned - by.turned < -Math.PI) l.turned += TAU;
      m.idx.push(put(ids[i], voice, l, own[i].s));
    }
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = d[at(i, j, k)] < 0;
    const square = (p: number, q: number, r: number, s: number, turned: boolean) => { if (turned) { face(p, q, r); face(p, r, s); } else { face(p, r, q); face(p, s, r); } };
    if (a !== d[at(i + 1, j, k)] < 0) square(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], a);
    if (a !== d[at(i, j + 1, k)] < 0) square(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], a);
    if (a !== d[at(i, j, k + 1)] < 0) square(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], a);
  }
};

/** Leaves for the day it wakes: sprays along every twig. */
const leaf = (branches: Branch[], rand: () => number): Leaves => {
  const rr = (a: number, b: number) => a + (b - a) * rand(), pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [], rnd: number[] = [], ao: number[] = [], born: number[] = [];
  const middle = new THREE.Vector3(0, 11, 0), size = 1.25;
  const card = (c: THREE.Vector3, normal: THREE.Vector3, tangent: THREE.Vector3, big: number, from: THREE.Vector3, s: number) => {
    const n = normal.clone().normalize(), t = tangent.clone().addScaledVector(n, -tangent.dot(n)).normalize(), b = n.clone().cross(t), out = c.clone().sub(middle), far = Math.min(1, Math.hypot(out.x / 20, out.y / 17, out.z / 20));
    out.normalize();
    const shade = n.clone().multiplyScalar(n.dot(out) < 0 ? -0.45 : 0.45).addScaledVector(out, 0.7).normalize(), first = pos.length / 3, r = rand(), qu = r < 0.5 ? 0 : 0.5, qv = (r * 2) % 1 < 0.5 ? 0 : 0.5, open = 0.34 + 0.66 * far ** 1.3;
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) {
      const p = c.clone().addScaledVector(t, (j - 0.5) * big).addScaledVector(b, (i - 0.5) * big);
      pos.push(p.x, p.y, p.z); nrm.push(shade.x, shade.y, shade.z); uv.push(qu + i * 0.5, qv + j * 0.5); rnd.push(r); ao.push(open); born.push(from.x, from.y, from.z, s);
    }
    idx.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
  };
  for (const b of branches) {
    if (b.depth < 3) continue;
    let due = rand() * 0.4;
    for (let i = 1; i < b.nodes.length; i++) {
      const from = b.nodes[i - 1], way = b.nodes[i].p.clone().sub(from.p), long = way.length(), dir = way.clone().normalize();
      if (b.depth === 3 && i < b.nodes.length * 0.4) continue;
      while (due < long) {
        const at = from.p.clone().addScaledVector(dir, due), out = at.clone().sub(middle).normalize();
        const tangent = new THREE.Vector3(rr(-1, 1), rr(-0.7, 0.9), rr(-1, 1)).multiplyScalar(0.8).addScaledVector(dir, 0.7).addScaledVector(out, 0.6).normalize();
        const normal = new THREE.Vector3(rr(-1, 1), rr(-0.3, 1), rr(-1, 1)).normalize().lerp(out, 0.35).lerp(UP, 0.35).normalize(), big = size * rr(0.8, 1.2);
        card(at.clone().addScaledVector(tangent, big * 0.44), normal, tangent, big, at, from.s + due);
        if (rand() < 0.4) card(at.clone().addScaledVector(tangent, big * 0.4), tangent.clone().cross(normal), tangent, big * 0.9, at, from.s + due);
        due += rr(0.26, 0.5);
      }
      due -= long;
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(idx), rand: new Float32Array(rnd), ao: new Float32Array(ao), born: new Float32Array(born) };
};

/** It is drawn at one size and stands at another (m per m). */
const SCALE = 1.3;
const larger = (s: HeartShape): HeartShape => {
  const by = (a: Float32Array) => { for (let i = 0; i < a.length; i++) a[i] *= SCALE; };
  for (const w of [s.near, s.far]) { by(w.positions); for (let i = 3; i < w.born.length; i += 4) w.born[i] *= SCALE; for (let i = 0; i < w.uvs.length; i++) w.uvs[i] *= 1.15; }
  by(s.leaves.positions); by(s.leaves.born); by(s.bole.positions); by(s.roots);
  return { ...s, limbs: s.limbs.map((l) => l.map((v) => v * SCALE) as Limb), reach: s.reach * SCALE };
};

/** The Heart as it stands on its own ground: `ground` is the height of the land there, measured from the middle of the bole. */
export const shapeHeart = (seed: number, land: (x: number, z: number) => number): HeartShape => {
  const ground = (x: number, z: number) => land(x * SCALE, z * SCALE) / SCALE;
  const rand = mulberry32(0x4ea27 + Math.round(seed)), { strands, branches } = grow(rand, ground);
  const segments: Segment[] = [], lines: Segment[] = [], limbs: Limb[] = [], roots: number[] = [], outer: { branch: Branch; root: Node[]; limb: Node[] }[] = [];
  for (const b of strands) {
    const { nodes, voice } = b, { root, limb } = handover(nodes);
    for (let i = Math.max(0, root - 7); i < Math.min(nodes.length - 1, limb + 7); i++) {
      const p = nodes[i], q = nodes[i + 1], dx = q.p.x - p.p.x, dy = q.p.y - p.p.y, dz = q.p.z - p.p.z;
      // Where the tube takes over, the skinned wood draws in under it.
      const r0 = i < root ? p.r * 0.3 : p.r, r1 = i + 1 > limb ? q.r * 0.3 : q.r;
      const piece = { ax: p.p.x, ay: p.p.y, az: p.p.z, dx, dy, dz, ll: dx * dx + dy * dy + dz * dz, r0, r1, s0: p.s, s1: q.s, voice };
      lines.push(piece);
      if (i >= root - 1 && i <= limb) segments.push(piece);
    }
    // Each tube begins a little inside the bole.
    let back = limb;
    while (back > 0 && nodes[limb].s - nodes[back].s < HANDOVER) back--;
    let on = root;
    while (on < nodes.length && nodes[on].s - nodes[root].s < HANDOVER) on++;
    // It comes out of the wood of the bole little by little, not with an edge.
    const wider = (list: Node[], from: number) => list.map((n) => ({ ...n, r: n.r * (0.45 + 0.61 * smooth(0, HANDOVER, Math.abs(n.s - from))) }));
    outer.push({ branch: b, root: wider(nodes.slice(0, on + 1), nodes[Math.min(on, nodes.length - 1)].s).reverse(), limb: wider(nodes.slice(back), nodes[back].s) });
    const tip = nodes[2].p;
    roots.push(tip.x, ground(tip.x, tip.z), tip.z);
  }
  const between = (strandAngle(6) + strandAngle(0) + TAU) / 2;
  const build = (detail: 'near' | 'far'): Wood => {
    const m = new Mesh(), close = detail === 'near';
    bole(m, segments, lines, close ? 0.17 : 0.42, between);
    for (const o of outer) { tube(m, o.root, o.branch.voice, 1, close ? 18 : 5, -1); tube(m, o.limb, o.branch.voice, 1, close ? 18 : 7, 1); }
    for (const b of branches) {
      if (!close && b.depth > 3) continue;
      const r = b.nodes[0].r;
      tube(m, close || b.nodes.length < 5 ? b.nodes : b.nodes.filter((_, i) => i % 2 === 0 || i === b.nodes.length - 1), b.voice, b.depth, close ? (r > 0.2 ? 9 : r > 0.07 ? 6 : r > 0.03 ? 4 : 3) : r > 0.12 ? 4 : 3);
    }
    return m.done();
  };
  const near = build('near'), far = build('far');
  const body = new Mesh();
  bole(body, segments, lines, 0.36, between);
  for (const b of [...outer.map((o) => ({ nodes: o.limb })), ...outer.map((o) => ({ nodes: o.root })), ...branches]) {
    for (let i = 0; i < b.nodes.length - 1; i += 2) {
      const p = b.nodes[i], q = b.nodes[Math.min(b.nodes.length - 1, i + 2)], r = (p.r + q.r) / 2;
      if (r < 0.09) break;
      limbs.push([p.p.x, p.p.y, p.p.z, q.p.x, q.p.y, q.p.z, r]);
    }
  }
  let reach = 0;
  for (const b of branches) reach = Math.max(reach, b.nodes[b.nodes.length - 1].s);
  return larger({ near, far, leaves: leaf(branches, rand), bole: { positions: new Float32Array(body.pos), indices: new Uint32Array(body.idx) }, limbs, roots: new Float32Array(roots), reach });
};
