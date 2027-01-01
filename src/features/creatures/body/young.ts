import type { CreatureFile } from './creatureFile';

/**
 * The young are not small copies of the grown: a big head on a short, slight trunk, and legs that are
 * nearly as long as they will ever be. Their bodies are made from their mother's when her file is read:
 * every bone, and the skin that hangs on it, gets a size of its own. Same skeleton, same poses.
 */
export interface Growth {
  /** Size of a bone's skin, and of the way from it to the bones that hang on it: by the start of its name, the last that fits. `way`: how much of the way from its parent is left (1). */
  bones: readonly (readonly [name: string, size: number, way?: number])[];
  /** Length of its hair, of its mother's. */
  hair: number;
}

const STRIDE = 7;

export const madeYoung = (file: CreatureFile, growth: Growth): CreatureFile => {
  const { bones, arrays } = file, n = bones.length;
  const size = bones.map((b) => growth.bones.reduce((s, [name, by]) => (b.name.startsWith(name) ? by : s), 1));
  const way = bones.map((b) => growth.bones.reduce((s, [name, , left]) => (b.name.startsWith(name) ? left ?? 1 : s), 1));
  // Parents first, however they are numbered.
  const order: number[] = [], done = new Set<number>([-1]);
  while (order.length < n) for (let i = 0; i < n; i++) if (!done.has(i) && done.has(bones[i].parent)) { order.push(i); done.add(i); }
  /** Bone places of one pose, `STRIDE` numbers apart, drawn together from the root out. */
  const drawIn = (from: ArrayLike<number>, at: number, to: Float32Array, lift: number): void => {
    for (const i of order) {
      const p = bones[i].parent, k = at + i * STRIDE, q = at + p * STRIDE;
      for (let j = 0; j < 3; j++) to[k + j] = p < 0 ? from[k + j] + (j === 1 ? lift : 0) : to[q + j] + (from[k + j] - from[q + j]) * size[p] * way[i];
      for (let j = 3; j < STRIDE; j++) to[k + j] = from[k + j];
    }
  };
  const old = Float32Array.from(bones.flatMap((b) => b.rest)), rest = new Float32Array(old.length);
  const P = arrays.position.data, J = arrays.joint.data, W = arrays.weight.data;
  const skin = (): Float32Array => {
    const out = new Float32Array(P.length);
    for (let v = 0; v < P.length / 3; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = W[v * 4 + k], b = J[v * 4 + k];
        if (!w) continue;
        sum += w;
        for (let j = 0; j < 3; j++) out[v * 3 + j] += w * (rest[b * STRIDE + j] + (P[v * 3 + j] - old[b * STRIDE + j]) * size[b]);
      }
      for (let j = 0; j < 3; j++) out[v * 3 + j] /= sum || 1;
    }
    return out;
  };
  const lowest = (p: ArrayLike<number>): number => { let low = Infinity; for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]); return low; };
  // Once to see how far its soles have come off the ground, and once more standing on it.
  drawIn(old, 0, rest, 0);
  const lift = lowest(P) - lowest(skin());
  drawIn(old, 0, rest, lift);
  const position = skin(), poses = new Float32Array(arrays.poses.data.length);
  for (let at = 0; at < poses.length; at += n * STRIDE) drawIn(arrays.poses.data, at, poses, lift);
  const coat = Float32Array.from(arrays.coat.data);
  for (let i = 0; i < coat.length; i += arrays.coat.size) coat[i] *= growth.hair;
  return {
    clips: file.clips,
    bones: bones.map((b, i) => ({ ...b, rest: Array.from(rest.subarray(i * STRIDE, (i + 1) * STRIDE)) })),
    arrays: { ...arrays, position: { data: position, size: 3 }, poses: { data: poses, size: arrays.poses.size }, coat: { data: coat, size: arrays.coat.size } },
  };
};
