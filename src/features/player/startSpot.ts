import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';

/**
 * Where a new land begins: open, level, dry ground near the wanted spot, turned
 * to the widest view. (The fixed spot could be inside a crown, facing a slope.)
 */

type HeightAt = (x: number, z: number) => number;
export interface StartSpot { x: number; z: number; yaw: number }

/** Room to a trunk that keeps the head out of its leaves (metres). */
const TREE_ROOM = 8;
const SEARCH = 18;
/** Clear of the water by this much counts as dry. */
const DRY = WATER_LEVEL + 0.8;

/**
 * The nearest dry, walkable ground to a wanted spot (itself, when it is dry).
 * With `room`, a build this far across from its middle must fit there: dry at
 * its corners, and level enough to stand on.
 */
export const dryGround = (x0: number, z0: number, heightAt: HeightAt, room = 0, reach = 1200): { x: number; z: number } => {
  const fits = (x: number, z: number, h: number, here: boolean): boolean => !room || [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => {
    const c = heightAt(x + a * room, z + b * room);
    // Where it stands already, only water sends it away.
    return c >= DRY && (here || Math.abs(c - h) < 1.2);
  });
  for (let r = 0; r <= reach; r += r < 60 ? 6 : 16) {
    const around = Math.max(1, Math.round(r * 0.5));
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h < DRY) continue;
      if (r > 0 && Math.hypot(heightAt(x + 2, z) - h, heightAt(x, z + 2) - h) > 0.8) continue;
      if (!fits(x, z, h, r === 0)) continue;
      return { x, z };
    }
  }
  return room ? dryGround(x0, z0, heightAt, 0, reach) : { x: x0, z: z0 };
};

/** Trunks of the loaded chunks in world metres; `treePositions` holds x, y, z, type, scale per tree within its chunk. */
export const trunksOf = (chunks: Iterable<{ cx: number; cz: number; treePositions?: Float32Array } | undefined>): [number, number][] => {
  const out: [number, number][] = [];
  for (const c of chunks) {
    if (!c?.treePositions) continue;
    for (let i = 0; i < c.treePositions.length; i += 5) out.push([c.cx * CHUNK_SIZE_XZ + c.treePositions[i], c.cz * CHUNK_SIZE_XZ + c.treePositions[i + 2]]);
  }
  return out;
};

/** How far and how open the land lies in a direction: higher is better. */
const viewScore = (x: number, z: number, yaw: number, eye: number, trunks: [number, number][], heightAt: HeightAt): number => {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let score = 0, highest = -Infinity;
  for (let d = 6; d <= 90; d *= 1.35) {
    const rise = (heightAt(x + fx * d, z + fz * d) - eye) / d;
    // Ground that shows over what lies before it counts; a wall close by hides the rest.
    if (rise > highest) { score += Math.log(d) * 0.5; highest = rise; }
  }
  score -= Math.max(0, highest - 0.12) * 14;
  for (const [tx, tz] of trunks) {
    const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
    if (d < 16 && (dx * fx + dz * fz) / (d || 1) > 0.8) score -= (16 - d) * 0.12;
  }
  return score;
};

export const findStart = (x0: number, z0: number, trunks: [number, number][], heightAt: HeightAt): StartSpot => {
  let best = { x: x0, z: z0 }, bestCost = Infinity;
  for (let r = 0; r <= SEARCH; r += 3) {
    const around = Math.max(1, Math.round(r * 1.6));
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
      const h = heightAt(x, z);
      const slope = Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
      let room = Infinity;
      for (const [tx, tz] of trunks) room = Math.min(room, Math.hypot(tx - x, tz - z));
      const cost = Math.max(0, TREE_ROOM - room) * 2 + Math.max(0, slope - 0.12) * 14 + Math.max(0, DRY - h) * 8 + r * 0.05;
      if (cost < bestCost) { bestCost = cost; best = { x, z }; }
    }
  }
  const eye = heightAt(best.x, best.z) + 1.7;
  let yaw = 0, top = -Infinity;
  for (let k = 0; k < 24; k++) {
    const y = (k / 24) * Math.PI * 2 - Math.PI, s = viewScore(best.x, best.z, y, eye, trunks, heightAt);
    if (s > top) { top = s; yaw = y; }
  }
  return { ...best, yaw };
};
