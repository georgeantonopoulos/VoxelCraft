import { VISITOR } from './visitor';

/** `reach`: how far its crown goes to each side (m). */
export interface Tree { x: number; z: number; top: number; reach: number }
export interface Place { x: number; y: number; z: number; /** The land under it. */ ground: number; /** How many trees and hills stand before it. */ hidden: number }

/** With more than this before it nobody would see it come. */
export const HIDDEN = 2;
/** From its middle down to its point (m), and a little air. */
const POINT = VISITOR.size * 0.73 + 1.5;

/**
 * Where it comes to stand: ahead of whoever called, over the lowest treetops
 * thereabouts, where no nearer tree or hill hides it.
 */
export const placeFor = (eye: { x: number; y: number; z: number }, dx: number, dz: number, ground: (x: number, z: number) => number, trees: readonly Tree[]): Place => {
  const l = Math.hypot(dx, dz) || 1, facing = Math.atan2(dz / l, dx / l), { ahead, above, size } = VISITOR;
  let best: Place | null = null, least = Infinity;
  for (const aside of [0, 0.22, -0.22, 0.45, -0.45, 0.75, -0.75]) for (const far of [ahead, ahead * 1.3, ahead * 0.85]) {
    // It could not do better than what is found already: the land is slow to ask.
    const least0 = Math.abs(aside) * 9 + Math.abs(far - ahead) * 0.1;
    if (least0 >= least) continue;
    const a = facing + aside, cx = Math.cos(a), cz = Math.sin(a), x = eye.x + cx * far, z = eye.z + cz * far, under = ground(x, z);
    let foot = under;
    for (let k = 0; k < 8; k++) foot = Math.max(foot, ground(x + Math.cos(k * 0.785) * size, z + Math.sin(k * 0.785) * size));
    // Clear of what it stands over, and never lower than the eye looks a little up.
    let low = Math.max(foot + above, eye.y + above * 0.75);
    const between: { s: number; half: number; top: number }[] = [];
    for (const t of trees) {
      const dx1 = t.x - eye.x, dz1 = t.z - eye.z, s = dx1 * cx + dz1 * cz, off = Math.abs(dz1 * cx - dx1 * cz);
      if (Math.hypot(t.x - x, t.z - z) < size + t.reach) low = Math.max(low, t.top + POINT);
      else if (s > 0 && s < far && off < t.reach + (size * 0.7 * s) / far) between.push({ s: Math.max(1, s), half: t.reach, top: t.top });
    }
    const hills: number[] = [];
    for (let s = 3; s < far - size; s += 2) hills.push(ground(eye.x + cx * s, eye.z + cz * s));
    for (const up of [0, 5, 10, 16]) {
      const y = low + up;
      let hidden = 0;
      // Its lower point is what has to be seen over them.
      const line = (s: number): number => eye.y + ((y - POINT * 0.6 - eye.y) * s) / far;
      hills.forEach((h, i) => { if (h > line(3 + i * 2) - 0.5) hidden++; });
      for (const t of between) if (t.top > line(Math.max(1, t.s - t.half * 0.5))) hidden++;
      const cost = least0 + hidden * 5 + Math.max(0, y - eye.y - above) * 0.45;
      if (cost < least) { least = cost; best = { x, y, z, ground: under, hidden }; }
    }
  }
  return best!;
};
