import { SavedList } from '@state/savedList';
import { FLOWERS, type FlowerId } from './flowerKinds';

/**
 * Flowers the butterflies have made: each grew from a seed set by pollination,
 * on top of what the land grows by itself. Saved per world.
 */
export interface Sown { x: number; z: number; kind: FlowerId; born: number }

export const SOWN = {
  /** From seed to open flower (ms of real time: they also grow while you are away). */
  growth: 4 * 60_000,
  /** A world keeps this many; the oldest make room. */
  most: 800,
};
export const sownKey = (seed: number, worldType: string): string => `vc-flowers-v1-${seed}:${worldType}`;

const kept = new SavedList<Sown>(sownKey, (s) => (
  Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.born) && typeof s.kind === 'string' && Object.hasOwn(FLOWERS, s.kind) ? s as Sown : null), SOWN.most);

export const sownFlowers = {
  get all(): readonly Sown[] { return kept.all; },
  get version(): number { return kept.version; },
  /** Whether any has yet to open. */
  get growing(): boolean { return kept.all.length > 0 && Date.now() - kept.all[kept.all.length - 1].born < SOWN.growth; },
  /** 0 a seed .. 1 grown. */
  age: (s: Sown, now = Date.now()): number => Math.min(1, Math.max(0, (now - s.born) / SOWN.growth)),
  sow(s: Sown): void { kept.set([...kept.all.slice(Math.max(0, kept.all.length + 1 - SOWN.most)), s]); },
  load(saved: unknown): void { kept.load(saved); },
  bind: (seed: number, worldType: string): (() => void) => kept.bind(seed, worldType),
};
