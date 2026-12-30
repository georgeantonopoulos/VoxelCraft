import { SavedList } from '@/state/savedList';
import { SeenLand } from './seen';
import { EMPTY, fitted, loadSketch, saveSketch, type SavedSketch, type Sketch } from './sketch';

/**
 * The map the player carries: which land they have been near, the old stones
 * they came upon, and what they drew over it. The land itself is never saved:
 * it is drawn again from the world (`land.ts`), always the same.
 */

type Spot = [number, number];
/** One world's map as it is saved. */
export interface SavedMap { from: Spot | null; seen: Record<string, string>; stones: Spot[]; sketch: SavedSketch }

export const mapKey = (seed: number, worldType: string) => `vc-map-v1-${seed}:${worldType}`;
const isSpot = (p: unknown): p is Spot => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/** How far one looks about while walking (m). */
export const REACH = 58;
/** How many changes to the sketch can be taken back. */
const BACK = 60;

export class DrawnMap {
  readonly kept = new SavedList<SavedMap>(mapKey, (s) => ({
    from: isSpot(s.from) ? s.from : null,
    seen: s.seen && typeof s.seen === 'object' ? s.seen : {},
    stones: Array.isArray(s.stones) ? s.stones.filter(isSpot) : [],
    sketch: s.sketch ?? { s: [], w: [] },
  }), 1);
  seen = new SeenLand();
  from: Spot | null = null;
  stones: Spot[] = [];
  sketch: Sketch = EMPTY;
  /** Squares seen since the map was last looked at, in the order they were seen. */
  news: number[] = [];
  private back: Sketch[] = [];

  /** Takes up the map of a world; without a saved one it is a blank sheet. */
  bind(seed: number, worldType: string): () => void {
    const release = this.kept.bind(seed, worldType), saved = this.kept.all[0];
    this.seen = SeenLand.load(saved?.seen);
    this.from = saved?.from ?? null;
    this.stones = saved?.stones ?? [];
    this.sketch = loadSketch(saved?.sketch);
    this.news = [];
    this.back = [];
    return release;
  }

  private save(): void { this.kept.set([{ from: this.from, seen: this.seen.save(), stones: this.stones, sketch: saveSketch(this.sketch) }]); }

  /** The player stands here; `rings` are the stone rings known to be about. */
  walk(x: number, z: number, rings: readonly { x: number; z: number }[] = []): void {
    const news = this.seen.look(x, z, REACH);
    let changed = news.length > 0;
    this.news.push(...news);
    if (!this.from) { this.from = [Math.round(x), Math.round(z)]; changed = true; }
    for (const r of rings) {
      if (!this.seen.at(r.x, r.z) || this.stones.some(([a, b]) => Math.hypot(a - r.x, b - r.z) < 20)) continue;
      this.stones = [...this.stones, [Math.round(r.x), Math.round(r.z)]];
      changed = true;
    }
    if (changed) this.save();
  }

  /** Land seen from far off, through a spyglass; says whether any of it is new. */
  glimpse(x: number, z: number, round: number): boolean {
    const news = this.seen.look(x, z, round);
    if (!news.length) return false;
    this.news.push(...news);
    this.save();
    return true;
  }

  /** `sketch` replaces what is drawn; `again` keeps it one step with the change before (a long rub). */
  draw(sketch: Sketch, again = false): void {
    if (sketch === this.sketch) return;
    if (!again) this.back = [...this.back, this.sketch].slice(-BACK);
    this.sketch = fitted(sketch);
    this.save();
  }

  get canTakeBack(): boolean { return this.back.length > 0; }
  takeBack(): void {
    const was = this.back[this.back.length - 1];
    if (!was) return;
    this.back = this.back.slice(0, -1);
    this.sketch = was;
    this.save();
  }
}

export const drawnMap = new DrawnMap();
