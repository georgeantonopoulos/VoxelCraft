import { CHUNK_SIZE_XZ } from '@/constants';
import { TREE_STRIDE, treeRotationY, treeVariant } from './treeInstance';

/**
 * Where leaves hang, thickly or not, at any place in the world: each kind of tree has
 * a coarse map of its own crown (made from the very cards that are drawn), and a place
 * is looked up in the trees that reach it.
 */

/** Size of a map cell (m, in the tree). */
const CELL = 0.5;
/** This many leaf cards through a cell make it as thick as it gets. */
const THICK = 4;

const cellKey = (x: number, y: number, z: number): number => (Math.floor(x / CELL) + 64) * 65536 + (Math.floor(y / CELL) + 64) * 256 + Math.floor(z / CELL) + 64;

export class CrownMap {
  private readonly cells = new Map<number, number>();
  /** How far the leaves reach from the trunk, and between which heights (m). */
  reach = 0; low = Infinity; high = -Infinity;

  /** `cards`: the corners of the leaf cards, four each. */
  constructor(cards: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }) {
    for (let i = 0; i + 3 < cards.count; i += 4) {
      const touched = new Set<number>();
      let mx = 0, my = 0, mz = 0;
      for (let k = i; k < i + 4; k++) { mx += cards.getX(k) / 4; my += cards.getY(k) / 4; mz += cards.getZ(k) / 4; }
      // The middle, and halfway to each corner: what a card fills.
      for (let k = i; k < i + 5; k++) {
        const s = k < i + 4 ? 0.5 : 0;
        const at = (v: number, m: number) => m + (v - m) * s, j = Math.min(k, i + 3);
        const x = at(cards.getX(j), mx), y = at(cards.getY(j), my), z = at(cards.getZ(j), mz);
        touched.add(cellKey(x, y, z));
        this.reach = Math.max(this.reach, Math.hypot(x, z)); this.low = Math.min(this.low, y); this.high = Math.max(this.high, y);
      }
      touched.forEach((c) => this.cells.set(c, (this.cells.get(c) ?? 0) + 1));
    }
  }

  /** 0 (no leaf) .. 1 (thick), at a place in the tree. */
  at(x: number, y: number, z: number): number { return Math.min(1, (this.cells.get(cellKey(x, y, z)) ?? 0) / THICK); }
}

export type CrownOf = (type: number, variant: number) => CrownMap | null;
type TreesOf = (cx: number, cz: number) => ArrayLike<number> | null | undefined;

/** How thick the leaves are round a standing body: the thickest of a few heights between `foot` and `head`. */
export function leavesRound(x: number, foot: number, head: number, z: number, treesOf: TreesOf, crownOf: CrownOf): number {
  const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
  let most = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const trees = treesOf(cx + dx, cz + dz);
    if (!trees) continue;
    const ox = (cx + dx) * CHUNK_SIZE_XZ, oz = (cz + dz) * CHUNK_SIZE_XZ;
    for (let i = 0; i + 4 < trees.length; i += TREE_STRIDE) {
      const rx = x - ox - trees[i], rz = z - oz - trees[i + 2], scale = trees[i + 4] || 1;
      if (rx * rx + rz * rz > 196 * scale * scale) continue; // no crown is wider than 14 m
      const crown = crownOf(trees[i + 3], treeVariant(trees[i + 3], trees[i], trees[i + 2]));
      if (!crown || Math.hypot(rx, rz) > (crown.reach + CELL) * scale) continue;
      const lowest = (foot - trees[i + 1]) / scale, highest = (head - trees[i + 1]) / scale;
      if (highest < crown.low || lowest > crown.high) continue;
      const turn = treeRotationY(trees[i], trees[i + 2]), c = Math.cos(turn), s = Math.sin(turn);
      const lx = (c * rx - s * rz) / scale, lz = (s * rx + c * rz) / scale;
      for (let k = 0; k < 4; k++) most = Math.max(most, crown.at(lx, lowest + (highest - lowest) * (k / 3), lz));
    }
  }
  return most;
}

/** The body among the leaves, for whoever moves it (written by BrushDirector). `thick` 0..1. */
export const amongLeaves = { thick: 0 };
/** Share of the pace left in the thickest leaves: felt, never a wall. */
export const paceThroughLeaves = (thick: number): number => 1 - 0.28 * thick;
