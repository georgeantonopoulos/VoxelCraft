import * as THREE from 'three';
import { ISO_LEVEL } from '@/constants';
import type { Wish } from '@features/player/walker';
import type { Land } from './rope';

/**
 * A rope ladder: pure rules, no engine. It is pegged down a step behind an
 * edge and hangs from it by its own weight: straight down, and further out
 * wherever the rock comes further out. Whoever walks towards the rock on it
 * goes up, whoever walks away from the rock goes down, so nothing has to be
 * pressed to take hold: stepping off the edge above it is enough.
 */
export const LADDER = {
  /** Metres from the pegs to the last rung. */
  length: 12,
  /** Between two rungs, and from side to side. */
  rung: 0.32, wide: 0.36,
  /** The pegs stand so far behind the edge. */
  back: 0.5,
  /** Speeds on it (m/s). */
  up: 1.9, down: 2.3,
  /** How far before the feet an edge is looked for, and how deep it must fall away to be worth a ladder. */
  reach: 3.2, drop: 1.8,
} as const;

type Solid = Pick<Land, 'density'>;
/** From the middle of the body down to the soles, and how far it keeps before the rungs. */
const LEG = 0.8, BEFORE = 0.42;
const FINE = 0.1;

/** Where the ground is between `high` and `low` in this column (the uppermost), or null. */
export const groundUnder = (land: Solid, x: number, high: number, low: number, z: number): number | null => {
  let before = land.density(x, high, z);
  if (before > ISO_LEVEL) return null;
  for (let y = high - FINE; y >= low - 1e-6; y -= FINE) {
    const d = land.density(x, y, z);
    if (d > ISO_LEVEL) return y + FINE * ((d - ISO_LEVEL) / Math.max(1e-6, d - before));
    before = d;
  }
  return null;
};

export interface Edge { /** On the ground behind the edge, where it is pegged. */ peg: THREE.Vector3; /** Level, out over the drop. */ x: number; z: number; /** The last of the ground. */ lip: number }

/** The nearest edge ahead of these feet, along a level way of length 1. */
export const edgeAhead = (land: Solid, feet: THREE.Vector3, wayX: number, wayZ: number): Edge | null => {
  let y = feet.y, last = -1;
  const at = (s: number, high: number, low: number) => groundUnder(land, feet.x + wayX * s, high, low, feet.z + wayZ * s);
  for (let s = 0; s <= LADDER.reach; s += FINE) {
    const g = at(s, y + 0.7, y - 0.6);
    if (g !== null) { y = g; last = s; continue; }
    // A wall, not an edge.
    if (land.density(feet.x + wayX * s, y + 0.7, feet.z + wayZ * s) > ISO_LEVEL) return null;
    // Past the edge: is it deep there, and still a little further out?
    if (last < 0) return null;
    for (const on of [0.35, 0.8]) if (at(last + on, y + 0.7, y - LADDER.drop) !== null) return null;
    const back = last - LADDER.back, peg = at(back, y + 1, y - 0.8);
    if (peg === null) return null;
    return { peg: new THREE.Vector3(feet.x + wayX * back, peg, feet.z + wayZ * back), x: wayX, z: wayZ, lip: last - back };
  }
  return null;
};

/** One place on the ladder: how far out from the pegs, and how high. */
export interface Rung { out: number; y: number }

/** How it hangs from its pegs, a point every `FINE` metres of it. `grounded`: its foot reaches the ground. */
export const hangs = (land: Solid, edge: Edge): { line: Rung[]; grounded: boolean } => {
  const { peg } = edge, solid = (out: number, y: number) => land.density(peg.x + edge.x * out, y, peg.z + edge.z * out) > ISO_LEVEL;
  const line: Rung[] = [{ out: 0, y: peg.y + 0.03 }];
  let left: number = LADDER.length, out = 0, y = peg.y + 0.03;
  // Over the ground to the edge, following it.
  while (out < edge.lip) {
    out = Math.min(edge.lip, out + FINE);
    const g = groundUnder(land, peg.x + edge.x * out, y + 0.5, y - 0.7, peg.z + edge.z * out);
    if (g !== null) y = g + 0.03;
    line.push({ out, y });
    left -= FINE;
  }
  // Straight down, pushed out by whatever stands further out.
  while (left > 0) {
    y -= FINE;
    let push = 0;
    while (solid(out + push, y) && push < 0.45) push += 0.03;
    if (push >= 0.45) return { line, grounded: true };
    out += push;
    line.push({ out, y });
    left -= Math.hypot(FINE, push);
  }
  // A step out from the face: rock just below the last rung may be only the wall leaning out.
  return { line, grounded: groundUnder(land, peg.x + edge.x * (out + 0.35), y, y - 0.7, peg.z + edge.z * (out + 0.35)) !== null };
};

/** A ladder that hangs, for whoever climbs. */
export interface Hanging { edge: Edge; line: readonly Rung[] }

/** Where on a ladder a body is: its place in the line beside the middle of the body, how far before it, and how far to its side. */
export const beside = ({ edge, line }: Hanging, at: THREE.Vector3): { rung: Rung; before: number; side: number } | null => {
  const dx = at.x - edge.peg.x, dz = at.z - edge.peg.z, side = dx * -edge.z + dz * edge.x, out = dx * edge.x + dz * edge.z;
  const top = line[0].y + LEG + 0.35, foot = line[line.length - 1].y;
  if (at.y > top || at.y < foot - 0.3) return null;
  // The hanging part only: what lies on the ground above is walked over.
  let rung: Rung | null = null;
  for (const p of line) if (p.out >= edge.lip - 0.02 && (!rung || Math.abs(p.y - at.y) < Math.abs(rung.y - at.y))) rung = p;
  return rung && { rung, before: out - rung.out, side };
};

/** Somebody on a ladder. */
export class LadderClimber {
  on: Hanging | null = null;
  /** Metres gone since it was taken hold of: each rung is heard. */
  gone = 0;
  private aloft = 0;
  private refused = 0;

  letGo(): void { this.on = null; this.gone = 0; }

  /** The wish for this frame: `walk` is what it would be without a ladder. */
  wish(dt: number, at: THREE.Vector3, rising: boolean, grounded: boolean, leap: boolean, walk: Wish, near: readonly Hanging[]): Wish {
    this.aloft = grounded ? 0 : this.aloft + dt;
    this.refused = Math.max(0, this.refused - dt);
    const push = (h: Hanging) => -(walk.x * h.edge.x + walk.z * h.edge.z);
    if (!this.on && !this.refused && !rising) {
      for (const h of near) {
        const b = beside(h, at);
        if (!b || Math.abs(b.side) > 0.6 || b.before < -0.5 || b.before > 1.15) continue;
        // On the ground only by walking at it, where it goes further up; off the ground always.
        if (grounded ? push(h) > 0.4 && b.before < 0.75 && h.line[0].y > at.y + 0.5 : this.aloft > 0.03 && b.before > 0) { this.on = h; this.gone = 0; break; }
      }
    }
    const h = this.on;
    if (!h) return walk;
    const b = beside(h, at), { edge, line } = h, on = THREE.MathUtils.clamp(push(h), -1, 1);
    if (!b || Math.abs(b.side) > 1.2 || b.before > 1.8) { this.letGo(); return walk; }
    if (leap) {
      this.letGo();
      this.refused = 0.7;
      return { ...walk, jump: false, kick: { x: edge.x * 2.2, y: 2.6, z: edge.z * 2.2 } };
    }
    // Down on the ground again, and off.
    if (grounded && on < 0.1 && at.y < line[0].y - 0.5) { this.letGo(); return walk; }
    // Feet over the edge: a step on, and one stands.
    const lip = line.find((p) => p.out >= edge.lip - 0.02)!, over = at.y - LEG - lip.y;
    if (over > -0.4 && b.before < (grounded ? 0.1 : -0.4)) { this.letGo(); return walk; }
    if (on > 0.1 && over > 0.06) {
      return { x: -edge.x, z: -edge.z, speed: 2.2, jump: false, lift: over > 0.3 ? -0.4 : 0.15, steep: true };
    }
    const lift = on > 0.1 ? LADDER.up * on : on < -0.1 ? LADDER.down * on : 0;
    this.gone += Math.abs(lift) * dt;
    // The last rung: no further.
    const lowest = at.y - LEG < line[line.length - 1].y + 0.1 && lift < 0;
    // Before the rungs, and in the middle of them.
    const need = BEFORE - b.before, x = edge.x * need + edge.z * b.side, z = edge.z * need - edge.x * b.side, far = Math.hypot(x, z);
    return { x: far > 1e-4 ? x / far : 0, z: far > 1e-4 ? z / far : 0, speed: Math.min(2.4, far * 7), jump: false, lift: lowest ? 0 : lift, steep: true };
  }
}
