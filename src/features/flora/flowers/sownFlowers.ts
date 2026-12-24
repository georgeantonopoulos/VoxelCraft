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

let list: Sown[] = [];
let save: (() => void) | null = null;
/** Grows with every change. */
let version = 0;

export const sownFlowers = {
  get all(): readonly Sown[] { return list; },
  get version(): number { return version; },
  /** Whether any has yet to open. */
  get growing(): boolean { return list.length > 0 && Date.now() - list[list.length - 1].born < SOWN.growth; },
  /** 0 a seed .. 1 grown. */
  age: (s: Sown, now = Date.now()): number => Math.min(1, Math.max(0, (now - s.born) / SOWN.growth)),
  sow(s: Sown): void {
    list = [...list.slice(Math.max(0, list.length + 1 - SOWN.most)), s];
    version++;
    save?.();
  },
  load(saved: unknown): void {
    list = !Array.isArray(saved) ? [] : saved.flatMap((s: Partial<Sown> | null) => (
      s && Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.born) && typeof s.kind === 'string' && Object.hasOwn(FLOWERS, s.kind) ? [s as Sown] : [])).slice(-SOWN.most);
    version++;
  },
  /** Reads a world's flowers and keeps them saved until the returned function is called. */
  bind(seed: number, worldType: string): () => void {
    const key = sownKey(seed, worldType);
    try { this.load(JSON.parse(window.localStorage.getItem(key) ?? 'null')); } catch { this.load(null); }
    const write = () => { try { window.localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage full or blocked */ } };
    let soon: ReturnType<typeof setTimeout> | null = null;
    save = () => { soon ??= setTimeout(() => { soon = null; write(); }, 2000); };
    const now = () => { if (soon) { clearTimeout(soon); soon = null; write(); } };
    window.addEventListener('beforeunload', now);
    return () => { now(); save = null; window.removeEventListener('beforeunload', now); this.load(null); };
  },
};
