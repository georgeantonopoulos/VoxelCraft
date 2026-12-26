import type { CreatureFile } from './creatureFile';

/**
 * A leg that reaches for a place: its joints fold together, as the tendons of a deer's
 * or a dog's leg make them do, until the foot is as near the hip as asked; then the
 * whole leg is turned toward the place. Pure arithmetic in the animal's own space.
 */

const STRIDE = 7;

export interface LegBones {
  /** From the hip or shoulder down; the last one is the foot, which keeps the turn it is given. */
  chain: readonly string[];
  /** How the bones above the foot share a fold, standing and swinging (+ swings its lower end back). */
  stands: readonly number[]; swings: readonly number[];
  fore?: boolean;
}

export interface Leg {
  bones: number[]; foot: number[]; parent: number; fore: boolean;
  /** -1 or 1: which side of the body. */
  side: number;
  /** Each bone above the foot, from its joint to the next, as the animal stands (x y z ...). */
  along: Float32Array;
  stands: readonly number[]; swings: readonly number[];
  /** Least and greatest fold, standing and swinging. */
  least: [number, number]; most: [number, number];
  /** As far as it can reach, and how far the foot joint is from the hip as it stands. */
  longest: number; rest: number;
  /** Where the sole meets the ground as it stands, and the foot joint above it. */
  sole: [number, number, number]; /** The sole's end before and behind that place. */ toe: number; back: number; ankle: [number, number, number]; hip: [number, number, number];
}

const lengthAt = (leg: Leg, f: number, swing: number): number => {
  let x = 0, y = 0, z = 0;
  const { along, stands, swings } = leg;
  for (let i = 0, k = 0; i < stands.length; i++, k += 3) {
    const a = f * (stands[i] + (swings[i] - stands[i]) * swing), c = Math.cos(a), s = Math.sin(a);
    x += along[k]; y += along[k + 1] * c - along[k + 2] * s; z += along[k + 1] * s + along[k + 2] * c;
  }
  return Math.sqrt(x * x + y * y + z * z);
};

/** The fold at which the foot is `far` from the hip (`swing` 0..1: how a standing leg folds, or one in the air). */
export const foldFor = (leg: Leg, far: number, swing: number): number => {
  let a = leg.least[0] + (leg.least[1] - leg.least[0]) * swing, b = leg.most[0] + (leg.most[1] - leg.most[0]) * swing;
  for (let i = 0; i < 15; i++) { const m = (a + b) / 2; if (lengthAt(leg, m, swing) > far) a = m; else b = m; }
  return (a + b) / 2;
};

/** Reads a leg off the skeleton as it stands (`stand`: every bone's place and turn) and off the skin of its foot. */
export const readLeg = (file: CreatureFile, stand: Float32Array, spec: LegBones): Leg => {
  const of = new Map(file.bones.map((b, i) => [b.name, i]));
  const ids = spec.chain.map((n) => { const i = of.get(n); if (i === undefined) throw new Error(`no bone ${n}`); return i; });
  const last = ids[ids.length - 1], foot = file.bones.map((_, i) => i).filter((i) => { for (let b = i; b >= 0; b = file.bones[b].parent) if (b === last) return true; return false; });
  const at = (b: number): [number, number, number] => [stand[b * STRIDE], stand[b * STRIDE + 1], stand[b * STRIDE + 2]];
  const n = ids.length - 1, along = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = at(ids[i]), b = at(ids[i + 1]); for (let k = 0; k < 3; k++) along[i * 3 + k] = b[k] - a[k]; }
  const ankle = at(last), hip = at(ids[0]);
  // The sole: the lowest skin that belongs to the foot.
  const { joint, weight, position } = file.arrays, P = position.data;
  let low = Infinity;
  const mine = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (foot.includes(joint.data[v * 4 + k])) w += weight.data[v * 4 + k]; return w > 200; };
  const own: number[][] = [];
  for (let v = 0; v < P.length / 3; v++) if (mine(v)) {
    // Skin is drawn at rest; carried to where the foot bone stands.
    const p = carry(file.bones[last].rest, stand, last, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    own.push(p); low = Math.min(low, p[1]);
  }
  const touch = own.filter((p) => p[1] < low + 0.05 * Math.max(0.1, hip[1] - low));
  const mid = (k: number) => { let a = Infinity, b = -Infinity; for (const p of touch) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } return (a + b) / 2; };
  const soleZ = touch.length ? mid(2) : ankle[2], half = touch.reduce((m, p) => Math.max(m, p[2] - soleZ), 0);
  const leg: Leg = {
    toe: half, back: half,
    bones: ids.slice(0, n), foot, parent: file.bones[ids[0]].parent, fore: !!spec.fore, side: Math.sign(hip[0]) || 1, along,
    stands: spec.stands, swings: spec.swings, least: [0, 0], most: [0, 0], longest: 0, rest: Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1], ankle[2] - hip[2]),
    sole: touch.length ? [mid(0), low, mid(2)] : [ankle[0], 0, ankle[2]], ankle, hip,
  };
  for (const s of [0, 1] as const) {
    let best = 0, f0 = 0;
    for (let f = 0; f > -0.9; f -= 0.02) { const l = lengthAt(leg, f, s); if (l > best) { best = l; f0 = f; } else break; }
    leg.least[s] = f0;
    let f1 = f0, least = best;
    for (let f = f0; f < 2.6; f += 0.02) { const l = lengthAt(leg, f, s); if (l < least) { least = l; f1 = f; } else if (l > least + 0.01) break; }
    leg.most[s] = f1;
    leg.longest = s ? Math.min(leg.longest, best) : best;
  }
  return leg;
};

const carry = (rest: number[], stand: Float32Array, b: number, x: number, y: number, z: number): number[] => {
  const k = b * STRIDE;
  conj(rest, 3, Q0); mul(stand, k + 3, Q0, 0, Q1);
  V[0] = x - rest[0]; V[1] = y - rest[1]; V[2] = z - rest[2];
  spin(Q1, V, 0, V);
  return [V[0] + stand[k], V[1] + stand[k + 1], V[2] + stand[k + 2]];
};

type Nums = Float32Array | Float64Array | number[];
const Q0 = new Float64Array(4), Q1 = new Float64Array(4), V = new Float64Array(3);
const HIP = new Float64Array(4), FOLD = new Float64Array(4), TURN = new Float64Array(4), ALL = new Float64Array(4), S = new Float64Array(3), D = new Float64Array(3);
const conj = (q: Nums, at: number, out: Float64Array) => { out[0] = -q[at]; out[1] = -q[at + 1]; out[2] = -q[at + 2]; out[3] = q[at + 3]; };
const mul = (a: Nums, i: number, b: Nums, j: number, out: Nums, o = 0) => {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by; out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw; out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
};
const spin = (q: Nums, v: Nums, at: number, out: Float64Array) => {
  const x = v[at], y = v[at + 1], z = v[at + 2], qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[0] = x + qw * tx + qy * tz - qz * ty; out[1] = y + qw * ty + qz * tx - qx * tz; out[2] = z + qw * tz + qx * ty - qy * tx;
};

/** Where a foot is wanted: the sole, how far its heel is up (radians), and its turn against the body. */
export interface Reach { x: number; y: number; z: number; heel: number; turn: number; /** 0 a leg that stands .. 1 one that swings. */ swing: number; /** Nothing holds it there: it comes no further than the leg is long. */ free: boolean }

/**
 * Lay a leg's bones so that its sole is at the place asked for. `now` holds the pose, whose hip is
 * already where it belongs; `share` 0..1 lays the leg only part of the way from how it was.
 */
export const layLeg = (leg: Leg, stand: Float32Array, now: Float32Array, to: Reach, share = 1): void => {
  if (share <= 0) return;
  const { bones, foot, along } = leg, hip = bones[0] * STRIDE;
  // Knees point where the hips do.
  if (leg.parent >= 0) { conj(stand, leg.parent * STRIDE + 3, Q0); mul(now, leg.parent * STRIDE + 3, Q0, 0, HIP); } else { HIP[0] = HIP[1] = HIP[2] = 0; HIP[3] = 1; }
  let x = now[hip], y = now[hip + 1], z = now[hip + 2], gx = 0, gy = 0, gz = 0;
  // The heel rises as asked, and further when the leg has run out.
  const cy = Math.cos(to.turn / 2), sy = Math.sin(to.turn / 2);
  let heel = to.heel, far = 0, by = 0.14;
  for (let i = 0; i < 14; i++) {
    const ch = Math.cos(heel / 2), sh = Math.sin(heel / 2);
    TURN[0] = cy * sh; TURN[1] = sy * ch; TURN[2] = -sy * sh; TURN[3] = cy * ch;
    D[0] = leg.ankle[0] - leg.sole[0]; D[1] = leg.ankle[1] - leg.sole[1]; D[2] = leg.ankle[2] - leg.sole[2];
    spin(TURN, D, 0, D);
    // It rolls over its toe, or on its heel: turned about its middle, one end would go into the ground.
    const end = heel > 0 ? leg.toe : -leg.back, roll = end * (1 - Math.cos(heel));
    gx = to.x + Math.sin(to.turn) * roll; gy = to.y + end * Math.sin(heel); gz = to.z + Math.cos(to.turn) * roll;
    D[0] += gx - x; D[1] += gy - y; D[2] += gz - z;
    far = Math.hypot(D[0], D[1], D[2]);
    if (i === 13 || (by > 0 && (heel > 1 || D[2] > 0))) break;
    // Up in strides until the leg reaches, then back by halves: in strides alone the foot would twitch.
    if (far < leg.longest * 0.995) { if (i === 0 || (by = -Math.abs(by) / 2) > -0.004) break; } else if (by < 0.14) by = Math.abs(by) / 2;
    heel += by;
  }
  if (to.free && far > leg.longest * 0.985) {
    const k = (leg.longest * 0.985) / far - 1;
    gx += D[0] * k; gy += D[1] * k; gz += D[2] * k; D[0] *= 1 + k; D[1] *= 1 + k; D[2] *= 1 + k; far = leg.longest * 0.985;
  }
  const f = foldFor(leg, Math.min(far, leg.longest), to.swing);
  // The folded leg, as it hangs from these hips, and the turn that brings its end to the place.
  let sx = 0, sy_ = 0, sz = 0;
  for (let i = 0, k = 0; i < bones.length; i++, k += 3) {
    const a = f * (leg.stands[i] + (leg.swings[i] - leg.stands[i]) * to.swing), c = Math.cos(a), s = Math.sin(a);
    sx += along[k]; sy_ += along[k + 1] * c - along[k + 2] * s; sz += along[k + 1] * s + along[k + 2] * c;
  }
  S[0] = sx; S[1] = sy_; S[2] = sz; spin(HIP, S, 0, S);
  const l = 1 / (Math.hypot(S[0], S[1], S[2]) * Math.max(1e-6, far)), w = 1 + (S[0] * D[0] + S[1] * D[1] + S[2] * D[2]) * l;
  Q1[0] = (S[1] * D[2] - S[2] * D[1]) * l; Q1[1] = (S[2] * D[0] - S[0] * D[2]) * l; Q1[2] = (S[0] * D[1] - S[1] * D[0]) * l; Q1[3] = Math.max(1e-4, w);
  const n = 1 / Math.hypot(Q1[0], Q1[1], Q1[2], Q1[3]); Q1[0] *= n; Q1[1] *= n; Q1[2] *= n; Q1[3] *= n;
  mul(Q1, 0, HIP, 0, ALL);
  const short = far > leg.longest ? (far / leg.longest) : 1; // a hair too far: the skin gives
  for (let i = 0, k = 0; i < bones.length; i++, k += 3) {
    const a = f * (leg.stands[i] + (leg.swings[i] - leg.stands[i]) * to.swing);
    FOLD[0] = Math.sin(a / 2); FOLD[3] = Math.cos(a / 2);
    mul(ALL, 0, FOLD, 0, Q0);
    put(now, bones[i] * STRIDE, x, y, z, Q0, stand, share);
    spin(Q0, along, k, V);
    x += V[0] * short; y += V[1] * short; z += V[2] * short;
  }
  for (let i = 0; i < foot.length; i++) {
    const o = foot[i] * STRIDE;
    V[0] = stand[o] - leg.sole[0]; V[1] = stand[o + 1] - leg.sole[1]; V[2] = stand[o + 2] - leg.sole[2];
    spin(TURN, V, 0, V);
    put(now, o, V[0] + gx, V[1] + gy, V[2] + gz, TURN, stand, share);
  }
};

/** One bone: turned by `turn` from how it stands, at a place; or only `share` of the way there. */
const put = (now: Float32Array, o: number, x: number, y: number, z: number, turn: Float64Array, stand: Float32Array, share: number): void => {
  if (share >= 1) { now[o] = x; now[o + 1] = y; now[o + 2] = z; mul(turn, 0, stand, o + 3, now, o + 3); return; }
  mul(turn, 0, stand, o + 3, FROM, 0);
  now[o] += (x - now[o]) * share; now[o + 1] += (y - now[o + 1]) * share; now[o + 2] += (z - now[o + 2]) * share;
  const same = now[o + 3] * FROM[0] + now[o + 4] * FROM[1] + now[o + 5] * FROM[2] + now[o + 6] * FROM[3], s = same < 0 ? -share : share;
  let l = 0;
  for (let k = 0; k < 4; k++) { now[o + 3 + k] = now[o + 3 + k] * (1 - share) + FROM[k] * s; l += now[o + 3 + k] ** 2; }
  l = 1 / Math.sqrt(l);
  for (let k = 3; k < 7; k++) now[o + k] *= l;
};
const FROM = new Float64Array(4);
