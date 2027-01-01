import { stirs, type Stirs } from './stirs';

/**
 * What is thrown up when something falls in: first the crown, a ring of fine drops that leaves outwards and up, then,
 * when the hollow closes, a few larger ones straight up out of its middle. Each comes down somewhere, and the larger
 * make a ring of their own where they land. Pure; the picture of it is in `Spray.tsx`.
 */
export const MOST_SPRAY = 6000;
export const FALL = 9.81;

export interface SprayDrop { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; at: number;
  /** Not a drop but a rag of froth, more air than water, `size` metres round. */
  froth?: boolean;
  /** The drop behind it on the same thread, which left the same place at the same time: its speed, and how thick the water between them is (m). */
  link?: { vx: number; vy: number; vz: number; thick: number } }

/** `strength` 0.3 (a pebble) to 3 (somebody jumping in); `way` is where to it was moving (m/s). */
export const splashOf = (x: number, y: number, z: number, strength: number, now: number, way: { x: number; z: number } = { x: 0, z: 0 }, random: () => number = Math.random): SprayDrop[] => {
  const s = Math.min(Math.max(strength, 0.1), 3), ring = 0.05 + 0.07 * s, out: SprayDrop[] = [], between = (a: number, b: number) => a + (b - a) * random();
  const crown = Math.round(40 + 130 * s), jet = Math.round(3 + 7 * s), arms = 7 + Math.floor(random() * 5), turned = random() * 6.28;
  for (let i = 0; i < crown; i++) {
    // The rim of a crown breaks into arms, and most drops leave from their tips.
    const a = turned + ((Math.floor(random() * arms) + (random() + random() + random() - 1.5) * 0.55) / arms) * Math.PI * 2;
    const steep = between(0.75, 1.3), fast = Math.sqrt(s) * between(0.9, 2.7), size = 0.0014 + 0.0038 * random() ** 4 * (0.6 + 0.4 * s);
    out.push({ x: x + Math.cos(a) * ring, y, z: z + Math.sin(a) * ring, vx: Math.cos(a) * Math.cos(steep) * fast + way.x * 0.25, vy: Math.sin(steep) * fast, vz: Math.sin(a) * Math.cos(steep) * fast + way.z * 0.25, size, at: now + random() * 0.06 });
  }
  for (let i = 0; i < jet; i++) {
    const a = random() * 6.28, side = between(0, 0.22);
    out.push({ x, y, z, vx: Math.cos(a) * side, vy: Math.sqrt(s) * between(1.1, 2.6), vz: Math.sin(a) * side, size: 0.004 + 0.006 * random() * (0.6 + 0.4 * s), at: now + 0.13 + 0.05 * s + random() * 0.07 });
  }
  return out;
};

/** Seconds a drop is in the air. */
export const aloft = (d: SprayDrop): number => (2 * d.vy) / FALL;

/** The heaviest of them mark the water where they come down. (Froth is large and weighs nothing.) */
export const landings = (drops: readonly SprayDrop[], now: number, into: Pick<Stirs, 'drop'> = stirs, most = 14): void => {
  for (const d of drops.filter((d) => !d.froth).sort((a, b) => b.size - a.size).slice(0, most)) {
    const t = aloft(d);
    into.drop(d.x + d.vx * t, d.z + d.vz * t, 0.085, 0.006 + d.size * 1.4, d.at - now + t);
  }
};

/** Which places of the drops' list are in the air: the lowest free one is given out, so only what is up there is drawn. */
export class Flying {
  private readonly until: Float64Array;
  private top = 0;
  private from = 0;
  private asked = -1;
  constructor(readonly most: number) { this.until = new Float64Array(most).fill(-1); }
  /** A place for a drop that is down at `until`; -1 when all are taken. */
  place(now: number, until: number): number {
    if (now !== this.asked) { this.asked = now; this.from = 0; }
    while (this.from < this.most && this.until[this.from] > now) this.from++;
    if (this.from >= this.most) return -1;
    this.until[this.from] = until;
    this.top = Math.max(this.top, this.from + 1);
    return this.from++;
  }
  /** How many places from the first hold all that is in the air. */
  upTo(now: number): number {
    while (this.top > 0 && this.until[this.top - 1] <= now) this.top--;
    return this.top;
  }
}
