/**
 * Fishing with a line and a feather: it is thrown, it floats, something plucks at it, then it goes under, and while it is
 * under the fish can be pulled out. Pure rules (`food.test.ts`); water, picture and hand are `FishingLine.tsx`.
 */
export const FISHING = {
  /** Seconds the feather flies. */
  flies: 0.75,
  /** Seconds until something bites: with no fish in sight, and with a school close by. */
  waits: [9, 20] as const, near: [3.5, 8] as const,
  /** Rain and half-light bring them up: this share of the wait. */
  keen: 0.6,
  /** A trout that hangs under it takes it within this. */
  taken: [1.6, 3.4] as const,
  /** Seconds the feather stays under. */
  under: 2.6,
  /** A fish plucks at it this long before it takes it. */
  plucks: 2.2,
  /** Water it wants to live in, how far the line goes and how far one may walk with it out (m). */
  deep: 0.55, reach: 11, least: 2.2, walk: 15,
  /** How far the feather goes under (m). */
  sinks: 0.19,
};

export type LineState = 'in' | 'flying' | 'floating' | 'under' | 'dry';
export interface Waters { /** A school close by. */ fish: boolean; /** Rain, dusk or dawn. */ keen: boolean }
/** What a pull brings: a fish, nothing yet, or only the line that lay on land. */
export type Pulled = 'fish' | 'early' | 'dry';

export class Line {
  state: LineState = 'in';
  /** Seconds in this state, and until the next bite. */
  time = 0;
  wait = 0;
  x = 0; y = 0; z = 0;
  constructor(private readonly rand: () => number = Math.random) {}

  /** Thrown to a place; `wet` when that is water deep enough. */
  cast(x: number, y: number, z: number, wet: boolean, w: Waters): void {
    Object.assign(this, { state: 'flying', time: 0, x, y, z });
    this.wet = wet; this.tempted = false;
    this.think(w);
  }
  private wet = true;

  private think(w: Waters): void {
    const [a, b] = w.fish ? FISHING.near : FISHING.waits;
    this.wait = (a + (b - a) * this.rand()) * (w.keen ? FISHING.keen : 1);
  }

  /** A fish hangs right under it. */
  tempt(): void {
    if (this.state !== 'floating' || this.tempted) return;
    this.tempted = true;
    const [a, b] = FISHING.taken; this.wait = Math.min(this.wait, this.time + a + (b - a) * this.rand());
  }
  private tempted = false;

  /** Says what happened just now. */
  step(dt: number, w: Waters): 'landed' | 'pluck' | 'bite' | 'gone' | null {
    if (this.state === 'in') return null;
    const was = this.time;
    this.time += dt;
    if (this.state === 'flying' && this.time >= FISHING.flies) { this.state = this.wet ? 'floating' : 'dry'; this.time = 0; return 'landed'; }
    if (this.state === 'floating') {
      if (this.time >= this.wait) { this.state = 'under'; this.time = 0; return 'bite'; }
      const left = this.wait - this.time, before = this.wait - was;
      if (PLUCKS.some((p) => before > p && left <= p)) return 'pluck';
    } else if (this.state === 'under' && this.time >= FISHING.under) { this.state = 'floating'; this.time = 0; this.tempted = false; this.think(w); return 'gone'; }
    return null;
  }

  /** How far below where it floats the feather is (m). */
  get dip(): number {
    if (this.state === 'under') return FISHING.sinks * Math.min(1, this.time / 0.12) + 0.025 * Math.sin(this.time * 19);
    if (this.state !== 'floating') return 0;
    const left = this.wait - this.time;
    return PLUCKS.reduce((d, p) => { const u = (p - left) / 0.34; return u > 0 && u < 1 ? Math.max(d, 0.05 * Math.sin(u * Math.PI)) : d; }, 0);
  }

  pull(): Pulled {
    const got: Pulled = this.state === 'under' ? 'fish' : this.state === 'dry' ? 'dry' : 'early';
    this.away();
    return got;
  }
  away(): void { this.state = 'in'; this.time = 0; }
}
/** Seconds before the bite at which it is plucked. */
const PLUCKS = [FISHING.plucks, FISHING.plucks * 0.62, FISHING.plucks * 0.24];
