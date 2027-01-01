import type { CreatureFile } from './creatureFile';

/**
 * A creature's skeleton in motion: clips fade into each other, gaits keep step
 * with the ground, and joints can be turned on top (a head that follows you, an
 * ear that flicks). Pure arithmetic on arrays; `creatureBody` draws the result.
 *
 * Poses hold every bone's place and turn in the animal's own space (x y z, then
 * a quaternion), so fading never needs the skeleton's tree.
 */

const STRIDE = 7;

/** One clip playing: `at` is how far through it is (0..1). */
interface Playing { name: string; at: number; weight: number; back?: boolean; between?: readonly [number, number] }

export class Pose {
  /** Bones in animal space, `STRIDE` numbers each. */
  readonly now: Float32Array;
  /** Lid closure and nostril flare, then the previous frame for motion vectors. */
  face?: Float32Array;
  /** Breath: this bone's skin swells about the point (animal space, at rest), by a share of its size. */
  swell?: { bone: number; by: number; x: number; y: number; z: number };
  private readonly playing: Playing[] = [];
  private readonly below = new Map<number, number[]>();
  private readonly indexOf: Map<string, number>;
  private readonly all: number[];

  constructor(readonly file: CreatureFile) {
    this.now = new Float32Array(file.bones.length * STRIDE);
    this.indexOf = new Map(file.bones.map((b, i) => [b.name, i]));
    this.all = file.bones.map((_, i) => i);
    file.bones.forEach((b, i) => this.now.set(b.rest, i * STRIDE));
  }

  /** The number of a bone, -1 if there is none of this name. */
  bone(name: string): number { return this.indexOf.get(name) ?? -1; }

  /**
   * Move time on. `want` is the clip to be in; `metres` is the ground covered
   * this frame, which drives gaits so feet stay where they land. `between` keeps it
   * in one stretch of the clip (shares of it), to and fro.
   */
  play(want: string, dt: number, options: { metres?: number; fade?: number; rate?: number; start?: number; between?: readonly [number, number] } = {}): void {
    const { metres = 0, fade = 0.3, rate = 1, start = 0, between } = options;
    const { clips } = this.file;
    if (!clips[want]) return;
    let target = this.playing.find((p) => p.name === want);
    if (!target) {
      // One gait takes over from another in step.
      const gait = clips[want].stride > 0 ? this.playing.find((p) => clips[p.name].stride > 0) : undefined;
      target = { name: want, at: gait ? gait.at : start % 1, weight: this.playing.length ? 0 : 1 };
      this.playing.push(target);
    }
    target.between = between;
    const step = fade > 0 ? dt / fade : 1;
    for (let i = this.playing.length - 1; i >= 0; i--) {
      const p = this.playing[i], c = clips[p.name];
      p.weight = p === target ? Math.min(1, p.weight + step) : p.weight - step;
      if (p.weight <= 0) { this.playing.splice(i, 1); continue; }
      const move = c.stride > 0 ? metres / c.stride : (dt / c.seconds) * rate;
      // Also while it fades: left to run on, it went through the very frames it was kept from.
      if (!p.between) { p.at = (p.at + move) % 1; continue; }
      p.at += p.back ? -move : move;
      const [least, most] = p.between;
      if (p.at > most) { p.at = most; p.back = true; } else if (p.at < least) { p.at = least; p.back = false; }
    }
    this.blend();
  }

  /** How far through a clip the creature is, or null when it is not in it. */
  progress(name: string): number | null { return this.playing.find((p) => p.name === name)?.at ?? null; }

  private blend(): void {
    const { now } = this, data = this.file.arrays.poses.data, bones = this.file.bones.length, row = bones * STRIDE;
    now.fill(0);
    // It gathers way and comes to rest as it goes from one clip into the next.
    const soft = (w: number) => w * w * (3 - 2 * w);
    let total = 0;
    for (const p of this.playing) total += soft(p.weight);
    for (const p of this.playing) {
      const c = this.file.clips[p.name];
      const f = p.at * c.count, i = Math.floor(f) % c.count, t = f - Math.floor(f);
      const a = (c.first + i) * row, b = (c.first + ((i + 1) % c.count)) * row;
      const w = soft(p.weight) / total;
      for (let k = 0; k < row; k += STRIDE) {
        for (let j = 0; j < 3; j++) now[k + j] += w * (data[a + k + j] * (1 - t) + data[b + k + j] * t);
        const same = data[a + k + 3] * data[b + k + 3] + data[a + k + 4] * data[b + k + 4] + data[a + k + 5] * data[b + k + 5] + data[a + k + 6] * data[b + k + 6];
        const u = same < 0 ? -t : t;
        const x = data[a + k + 3] * (1 - t) + data[b + k + 3] * u, y = data[a + k + 4] * (1 - t) + data[b + k + 4] * u;
        const z = data[a + k + 5] * (1 - t) + data[b + k + 5] * u, q = data[a + k + 6] * (1 - t) + data[b + k + 6] * u;
        const s = now[k + 3] * x + now[k + 4] * y + now[k + 5] * z + now[k + 6] * q < 0 ? -w : w;
        now[k + 3] += x * s; now[k + 4] += y * s; now[k + 5] += z * s; now[k + 6] += q * s;
      }
    }
    for (let k = 3; k < row; k += STRIDE) {
      const l = 1 / Math.max(1e-6, Math.hypot(now[k], now[k + 1], now[k + 2], now[k + 3]));
      now[k] *= l; now[k + 1] *= l; now[k + 2] *= l; now[k + 3] *= l;
    }
  }

  /** The bone and everything hanging from it. */
  private branch(bone: number): number[] {
    let list = this.below.get(bone);
    if (!list) {
      list = this.file.bones.map((_, i) => i).filter((i) => { for (let b = i; b >= 0; b = this.file.bones[b].parent) if (b === bone) return true; return false; });
      this.below.set(bone, list);
    }
    return list;
  }

  /** Turn a joint, and all that hangs from it, about an axis of the animal's space (radians). */
  turn(name: string, ax: number, ay: number, az: number, angle: number): void {
    const bone = this.indexOf.get(name);
    if (bone === undefined || Math.abs(angle) < 1e-4) return;
    const o = bone * STRIDE;
    this.spin(this.branch(bone), ax, ay, az, angle, this.now[o], this.now[o + 1], this.now[o + 2]);
  }

  /** Turn the whole animal about an axis through a point of its own space. */
  turnAll(ax: number, ay: number, az: number, angle: number, ox: number, oy: number, oz: number): void {
    if (Math.abs(angle) >= 1e-4) this.spin(this.all, ax, ay, az, angle, ox, oy, oz);
  }

  /** Move the whole animal in its own space. */
  moveAll(x: number, y: number, z: number): void {
    const { now } = this;
    for (let k = 0; k < now.length; k += STRIDE) { now[k] += x; now[k + 1] += y; now[k + 2] += z; }
  }

  private spin(which: number[], ax: number, ay: number, az: number, angle: number, ox: number, oy: number, oz: number): void {
    const { now } = this;
    const s = Math.sin(angle / 2), qx = ax * s, qy = ay * s, qz = az * s, qw = Math.cos(angle / 2);
    for (let i = 0; i < which.length; i++) {
      const k = which[i] * STRIDE;
      const x = now[k] - ox, y = now[k + 1] - oy, z = now[k + 2] - oz;
      const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      now[k] = ox + x + qw * tx + qy * tz - qz * ty;
      now[k + 1] = oy + y + qw * ty + qz * tx - qx * tz;
      now[k + 2] = oz + z + qw * tz + qx * ty - qy * tx;
      const bx = now[k + 3], by = now[k + 4], bz = now[k + 5], bw = now[k + 6];
      now[k + 3] = qw * bx + qx * bw + qy * bz - qz * by;
      now[k + 4] = qw * by - qx * bz + qy * bw + qz * bx;
      now[k + 5] = qw * bz + qx * by - qy * bx + qz * bw;
      now[k + 6] = qw * bw - qx * bx - qy * by - qz * bz;
    }
  }

  /** Where a bone is now, in the animal's space. */
  place(name: string): [number, number, number] | null {
    const i = this.indexOf.get(name);
    return i === undefined ? null : [this.now[i * STRIDE], this.now[i * STRIDE + 1], this.now[i * STRIDE + 2]];
  }
}

/** How the animal stands in the world. The rise and lean shear it to the slope: for those without legs of their own (`walker.ts`). */
export interface Stand { /** 0 grass round its feet .. 1 none (snow, sand, rock): there nothing shades them. */ bare?: number; x: number; y: number; z: number; yaw: number; size: number; /** Rise per metre forwards and to its left. */ rise?: number; lean?: number; /** Nose up (radians), for swimmers and flyers. */ pitch?: number; roll?: number; /** In the air or in the water: no grass around its feet. */ afloat?: boolean }

/** Write each bone's skin matrix in world space: three rows of four numbers per bone. */
export const writeBones = (file: CreatureFile, now: Float32Array, stand: Stand, out: Float32Array, offset: number, swell?: Pose['swell']): void => {
  const { x, y, z, yaw, size, rise = 0, lean = 0, pitch = 0, roll = 0 } = stand;
  // Body to world: size, roll, pitch, yaw, then the shear that follows the ground.
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(-pitch), sp = Math.sin(-pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const w00 = (cy * cr + sy * sp * sr) * size, w01 = (-cy * sr + sy * sp * cr) * size, w02 = sy * cp * size;
  const w10 = cp * sr * size + lean * size, w11 = cp * cr * size, w12 = -sp * size + rise * size;
  const w20 = (-sy * cr + cy * sp * sr) * size, w21 = (sy * sr + cy * sp * cr) * size, w22 = cy * cp * size;
  for (let b = 0; b < file.bones.length; b++) {
    const k = b * STRIDE, r = file.bones[b].rest;
    // turn = now * inverse(rest)
    const ax = now[k + 3], ay = now[k + 4], az = now[k + 5], aw = now[k + 6], bx = -r[3], by = -r[4], bz = -r[5], bw = r[6];
    const qx = aw * bx + ax * bw + ay * bz - az * by, qy = aw * by - ax * bz + ay * bw + az * bx;
    const qz = aw * bz + ax * by - ay * bx + az * bw, qw = aw * bw - ax * bx - ay * by - az * bz;
    let m00 = 1 - 2 * (qy * qy + qz * qz), m01 = 2 * (qx * qy - qz * qw), m02 = 2 * (qx * qz + qy * qw);
    let m10 = 2 * (qx * qy + qz * qw), m11 = 1 - 2 * (qx * qx + qz * qz), m12 = 2 * (qy * qz - qx * qw);
    let m20 = 2 * (qx * qz - qy * qw), m21 = 2 * (qy * qz + qx * qw), m22 = 1 - 2 * (qx * qx + qy * qy);
    let tx = now[k] - (m00 * r[0] + m01 * r[1] + m02 * r[2]);
    let ty = now[k + 1] - (m10 * r[0] + m11 * r[1] + m12 * r[2]);
    let tz = now[k + 2] - (m20 * r[0] + m21 * r[1] + m22 * r[2]);
    if (swell && swell.bone === b) {
      // Ribs open sideways and down, not along the back.
      const g = 1 + swell.by, x0 = swell.x * swell.by, y0 = swell.y * swell.by;
      tx -= m00 * x0 + m01 * y0; ty -= m10 * x0 + m11 * y0; tz -= m20 * x0 + m21 * y0;
      m00 *= g; m01 *= g; m10 *= g; m11 *= g; m20 *= g; m21 *= g;
    }
    const o = offset + b * 12;
    out[o] = w00 * m00 + w01 * m10 + w02 * m20; out[o + 1] = w00 * m01 + w01 * m11 + w02 * m21; out[o + 2] = w00 * m02 + w01 * m12 + w02 * m22;
    out[o + 3] = w00 * tx + w01 * ty + w02 * tz + x;
    out[o + 4] = w10 * m00 + w11 * m10 + w12 * m20; out[o + 5] = w10 * m01 + w11 * m11 + w12 * m21; out[o + 6] = w10 * m02 + w11 * m12 + w12 * m22;
    out[o + 7] = w10 * tx + w11 * ty + w12 * tz + y;
    out[o + 8] = w20 * m00 + w21 * m10 + w22 * m20; out[o + 9] = w20 * m01 + w21 * m11 + w22 * m21; out[o + 10] = w20 * m02 + w21 * m12 + w22 * m22;
    out[o + 11] = w20 * tx + w21 * ty + w22 * tz + z;
  }
};
