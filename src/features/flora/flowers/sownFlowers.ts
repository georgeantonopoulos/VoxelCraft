import { SavedList } from '@state/savedList';
import { GARDEN } from '@features/garden/garden';
import { FLOWERS, type FlowerId, type FlowerKind } from './flowerKinds';

/**
 * Flowers the butterflies have made: each grew from a seed set by pollination,
 * on top of what the land grows by itself, and those somebody set there by hand.
 * Saved per world.
 */
export interface Sown {
  x: number; z: number; kind: FlowerId; born: number;
  /** Set by hand, when (ms), and the height and version of the land it was set on: it asks for neither turf nor sun. */
  hand?: number; y?: number; gen?: number;
}

export const SOWN = {
  /** From seed to open flower (ms of real time: they also grow while you are away). */
  growth: 4 * 60_000,
  /** A world keeps this many; the oldest make room. */
  most: 800,
};
export const sownKey = (seed: number, worldType: string): string => `vc-flowers-v1-${seed}:${worldType}`;

const kept = new SavedList<Sown>(sownKey, (s) => (
  Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.born) && typeof s.kind === 'string' && Object.hasOwn(FLOWERS, s.kind) ? s as Sown : null), SOWN.most);

/** From seed to grown (ms): a bush takes longer than a flower. */
const growthOf = (kind: FlowerId): number => ((FLOWERS[kind] as FlowerKind).fruit ? GARDEN.bush : SOWN.growth);
/** When the last of them will be grown, as of one version of the list. */
const ripe = { version: -1, at: 0 };

/** Wild ones that were taken up with their root: nothing stands there any more. */
export interface Lifted { x: number; z: number }
export const liftedKey = (seed: number, worldType: string): string => `vc-lifted-v1-${seed}:${worldType}`;
const spot = (x: number, z: number): string => `${Math.round(x * 100)},${Math.round(z * 100)}`;
const lifted = new SavedList<Lifted>(liftedKey, (s) => (Number.isFinite(s.x) && Number.isFinite(s.z) ? { x: s.x!, z: s.z! } : null), 1500);
let bare = new Set<string>(), bareVersion = -1;
export const liftedFlowers = {
  get all(): readonly Lifted[] { return lifted.all; },
  get version(): number { return lifted.version; },
  has(x: number, z: number): boolean {
    if (bareVersion !== lifted.version) { bare = new Set(lifted.all.map((s) => spot(s.x, s.z))); bareVersion = lifted.version; }
    return bare.size > 0 && bare.has(spot(x, z));
  },
  add(x: number, z: number): void { lifted.set([...lifted.all.slice(Math.max(0, lifted.all.length + 1 - lifted.most)), { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 }]); },
};

export const sownFlowers = {
  get all(): readonly Sown[] { return kept.all; },
  get version(): number { return kept.version; },
  /** Whether any has yet to open. */
  get growing(): boolean {
    if (ripe.version !== kept.version) { ripe.version = kept.version; ripe.at = kept.all.reduce((at, s) => Math.max(at, s.born + growthOf(s.kind)), 0); }
    return Date.now() < ripe.at;
  },
  /** 0 a seed .. 1 grown. */
  age: (s: Sown, now = Date.now()): number => Math.min(1, Math.max(0, (now - s.born) / growthOf(s.kind))),
  sow(s: Sown): void {
    let list = kept.all;
    if (list.length >= SOWN.most) { const old = Math.max(0, list.findIndex((o) => !o.hand)); list = list.filter((_o, i) => i !== old); } // what a hand set goes last
    kept.set([...list, s]);
  },
  /** Set by hand: a flower with its root is grown already, a berry has all of its way before it. */
  set(kind: FlowerId, x: number, z: number, y: number, gen: number, grown: boolean, now = Date.now()): void {
    sownFlowers.sow({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, kind, born: grown ? now - growthOf(kind) : now, hand: now, y: Math.round(y * 100) / 100, gen });
  },
  /** The one that stands there, taken away; false when none does. */
  remove(x: number, z: number): boolean {
    const left = kept.all.filter((s) => spot(s.x, s.z) !== spot(x, z));
    if (left.length === kept.all.length) return false;
    kept.set(left);
    return true;
  },
  /** Rain on what still grows: it gets this much older at once (ms). */
  water(ms: number, now = Date.now()): void {
    if (ms > 0 && sownFlowers.growing) kept.set(kept.all.map((s) => (now - s.born < growthOf(s.kind) ? { ...s, born: s.born - ms } : s)));
  },
  load(saved: unknown): void { kept.load(saved); },
  bind: (seed: number, worldType: string): (() => void) => { const off = [kept.bind(seed, worldType), lifted.bind(seed, worldType)]; return () => off.forEach((o) => o()); },
};
