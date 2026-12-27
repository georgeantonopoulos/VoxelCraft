import { create } from 'zustand';
import {
  applyStat,
  computeVitality,
  initialProgression,
  withTheHeart,
  GroveNotice,
  GroveStatKey,
  ProgressionState,
} from '@features/grove/questLine';
import { HOLLOWS_FOR_HEART, offeringFor, verseFor, WAKING } from '@features/grove/story';
import { giftFor, hasGift, type GiftId } from '@features/grove/gifts';

/**
 * GroveStore — Keeper progression for the current world.
 *
 * Owns the quest line position, essence, lifetime stats, restored Root Hollows
 * and discovered biomes. Rules live in `questLine.ts`; this store only applies
 * them and persists the result to localStorage, keyed by world seed so every
 * world has its own story.
 */

export interface GroveToast extends Readonly<{ id: number }> {
  notice: GroveNotice;
}

export type CompassTargetKind = 'hollow' | 'grove' | 'heart';

/** The great dead tree: which of its seven roots have been given light, and when it woke (0: not yet). */
export interface HeartState { lit: number[]; woken: number }
const ASLEEP: HeartState = { lit: [], woken: 0 };

export interface CompassTarget {
  kind: CompassTargetKind;
  x: number;
  z: number;
  distance: number;
  /** Bearing in radians relative to world -Z (forward), clockwise positive. */
  bearing: number;
}

interface PersistedGrove {
  version: 1;
  progression: ProgressionState;
  restoredHollows: string[];
  /** When each woke (Date.now()); missing for those woken before this was kept. */
  wokenAt?: Record<string, number>;
  foundHollows: string[];
  discoveredBiomes: string[];
  /** Flora given so far to hollows that still sleep. */
  offerings?: Record<string, number>;
  heart?: HeartState;
}

interface GroveState {
  seed: number | null;
  progression: ProgressionState;
  restoredHollows: Record<string, true>;
  wokenAt: Record<string, number>;
  foundHollows: Record<string, true>;
  offerings: Record<string, number>;
  heart: HeartState;
  discoveredBiomes: string[];
  vitality: number;
  toasts: GroveToast[];
  compass: CompassTarget | null;
  /** performance.now() of the last restoration, drives the world pulse effect. */
  lastRestoreAt: number;

  bindWorld: (seed: number) => void;
  record: (stat: GroveStatKey, amount?: number) => void;
  markHollowFound: (id: string) => void;
  /** Give one flora to a sleeping hollow; true when it has all it asked for. */
  offerTo: (id: string) => boolean;
  markHollowRestored: (id: string) => void;
  /** Gives light to one root of the Heart (0..6); true when it was the last. */
  lightRoot: (voice: number) => boolean;
  wakeHeart: () => void;
  discoverBiome: (biome: string) => void;
  setCompass: (target: CompassTarget | null) => void;
  announce: (notice: GroveNotice) => void;
  dismissToast: (id: number) => void;
  resetWorld: () => void;
}

const STORAGE_PREFIX = 'vc-grove-v1-';
let toastSeq = 1;

const loadPersisted = (seed: number): PersistedGrove | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + seed);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedGrove;
    if (parsed?.version !== 1 || !parsed.progression) return null;
    return parsed;
  } catch {
    return null;
  }
};

/** Saved progress for a world, read without binding the store (title screen). */
export const peekGroveProgress = (seed: number): { essence: number; hollowsRestored: number } | null => {
  const saved = loadPersisted(seed);
  if (!saved) return null;
  return { essence: saved.progression.essence, hollowsRestored: saved.progression.stats.hollowsRestored };
};

let saveHandle: ReturnType<typeof setTimeout> | null = null;
/** Writes down what is waiting to be saved, if anything is. */
const persistNow = (get: () => GroveState) => {
  if (!saveHandle) return;
  clearTimeout(saveHandle);
  saveHandle = null;
  const s = get();
  if (s.seed == null) return;
  const payload: PersistedGrove = {
    version: 1,
    progression: s.progression,
    restoredHollows: Object.keys(s.restoredHollows),
    wokenAt: s.wokenAt,
    foundHollows: Object.keys(s.foundHollows),
    discoveredBiomes: s.discoveredBiomes,
    offerings: s.offerings,
    heart: s.heart,
  };
  try {
    window.localStorage.setItem(STORAGE_PREFIX + s.seed, JSON.stringify(payload));
  } catch {
    // Storage full or blocked (private mode) - progression stays in memory.
  }
};
const schedulePersist = (get: () => GroveState) => {
  if (typeof window === 'undefined') return;
  if (saveHandle) clearTimeout(saveHandle);
  saveHandle = setTimeout(() => persistNow(get), 500);
};

const toSet = (ids: string[]): Record<string, true> => {
  const out: Record<string, true> = {};
  for (const id of ids) out[id] = true;
  return out;
};

const MAX_TOASTS = 9;

export const useGroveStore = create<GroveState>((set, get) => {
  const pushNotices = (notices: GroveNotice[]): GroveToast[] => {
    const current = get().toasts;
    if (notices.length === 0) return current;
    const next = [...current, ...notices.map((notice) => ({ id: toastSeq++, notice }))];
    return next.slice(-MAX_TOASTS);
  };

  const apply = (stat: GroveStatKey, amount: number) => {
    const { state, notices } = applyStat(get().progression, stat, amount);
    set({
      progression: state,
      vitality: computeVitality(state.stats),
      toasts: pushNotices(notices),
    });
    schedulePersist(get);
  };

  return {
    seed: null,
    progression: initialProgression(),
    restoredHollows: {},
    wokenAt: {},
    foundHollows: {},
    offerings: {},
    heart: ASLEEP,
    discoveredBiomes: [],
    vitality: computeVitality(initialProgression().stats),
    toasts: [],
    compass: null,
    lastRestoreAt: -Infinity,

    bindWorld: (seed) => {
      if (get().seed === seed) return;
      const saved = typeof window !== 'undefined' ? loadPersisted(seed) : null;
      // Merge saved stats over defaults: stats added in later versions start at 0.
      const base = initialProgression();
      const progression = saved?.progression
        ? withTheHeart({ ...saved.progression, stats: { ...base.stats, ...saved.progression.stats } })
        : base;
      set({
        seed,
        progression,
        restoredHollows: toSet(saved?.restoredHollows ?? []),
        wokenAt: saved?.wokenAt ?? {},
        foundHollows: toSet(saved?.foundHollows ?? []),
        offerings: saved?.offerings ?? {},
        heart: saved?.heart ?? ASLEEP,
        discoveredBiomes: saved?.discoveredBiomes ?? [],
        vitality: computeVitality(progression.stats),
        toasts: [],
        compass: null,
        lastRestoreAt: -Infinity,
      });
      // Left in the seconds between the last plant given and the waking: it woke while nobody was there.
      for (const [id, given] of Object.entries(get().offerings)) if (given >= offeringFor(get().progression.stats.hollowsRestored)) get().markHollowRestored(id);
      if (get().heart.lit.length >= HOLLOWS_FOR_HEART) get().wakeHeart();
    },

    record: (stat, amount = 1) => apply(stat, amount),

    markHollowFound: (id) => {
      if (get().foundHollows[id]) return;
      set({ foundHollows: { ...get().foundHollows, [id]: true } });
      apply('hollowsFound', 1);
    },

    offerTo: (id) => {
      const s = get();
      const given = (s.offerings[id] ?? 0) + 1;
      const left = offeringFor(s.progression.stats.hollowsRestored) - given;
      set({ offerings: { ...s.offerings, [id]: given }, ...(left > 0 ? { toasts: pushNotices([{ kind: 'offering', left }]) } : {}) });
      schedulePersist(get);
      return left <= 0;
    },

    markHollowRestored: (id) => {
      if (get().restoredHollows[id]) return;
      const { [id]: _given, ...offerings } = get().offerings;
      set({
        offerings,
        restoredHollows: { ...get().restoredHollows, [id]: true },
        wokenAt: { ...get().wokenAt, [id]: Date.now() },
        foundHollows: { ...get().foundHollows, [id]: true },
        lastRestoreAt: typeof performance !== 'undefined' ? performance.now() : 0,
      });
      // The gift and the verse come first, then whatever it completes.
      const verse = verseFor(get().progression.stats.hollowsRestored + 1);
      const gift = giftFor(get().progression.stats.hollowsRestored + 1);
      set({ toasts: pushNotices([...(gift ? [{ kind: 'gift' as const, title: gift.title, does: gift.does }] : []), ...(verse ? [{ kind: 'verse' as const, title: verse.title }] : [])]) });
      apply('hollowsRestored', 1);
    },

    lightRoot: (voice) => {
      const { heart } = get();
      if (heart.woken || heart.lit.includes(voice)) return false;
      const lit = [...heart.lit, voice];
      set({ heart: { ...heart, lit }, toasts: pushNotices([{ kind: 'voice', lit: lit.length }]) });
      schedulePersist(get);
      return lit.length >= HOLLOWS_FOR_HEART;
    },

    wakeHeart: () => {
      if (get().heart.woken) return;
      set({
        heart: { ...get().heart, woken: Date.now() },
        lastRestoreAt: typeof performance !== 'undefined' ? performance.now() : 0,
        toasts: pushNotices([{ kind: 'discovery', title: 'The Heart wakes', detail: 'Every root in the land has heard it' }, { kind: 'verse', title: WAKING.title }]),
      });
      apply('heartWoken', 1);
    },

    discoverBiome: (biome) => {
      if (get().discoveredBiomes.includes(biome)) return;
      const pretty = biome
        .toLowerCase()
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      set({
        discoveredBiomes: [...get().discoveredBiomes, biome],
        toasts: pushNotices([{ kind: 'discovery', title: pretty, detail: 'New land discovered' }]),
      });
      apply('biomesDiscovered', 1);
    },

    setCompass: (target) => set({ compass: target }),

    announce: (notice) => set({ toasts: pushNotices([notice]) }),

    dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

    resetWorld: () => {
      persistNow(get);
      const progression = initialProgression();
      set({
        seed: null,
        progression,
        restoredHollows: {},
        wokenAt: {},
        foundHollows: {},
        offerings: {},
        heart: ASLEEP,
        discoveredBiomes: [],
        vitality: computeVitality(progression.stats),
        toasts: [],
        compass: null,
        lastRestoreAt: -Infinity,
      });
    },
  };
});

// Console access for debugging progression: window.__groveStore.getState()
if (typeof window !== 'undefined') {
  (window as unknown as { __groveStore?: typeof useGroveStore }).__groveStore = useGroveStore;
}

/** Whether the Keeper has this gift in the present world. */
export const gifted = (id: GiftId): boolean => hasGift(id, useGroveStore.getState().progression.stats.hollowsRestored);
