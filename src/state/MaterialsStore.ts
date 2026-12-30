import { create } from 'zustand';
import { FORAGE_KINDS, type ForageKind } from '@features/making/makings';

/**
 * The builder's pouch: small things that are never held in the hand, only
 * used up in making. Copper nuggets come out of veins in the rock when
 * digging; what is made of them on the stump is in makings.ts. Saved per world seed (`vc-materials-v1-<seed>`), bound by
 * LogsLayer alongside the logs.
 */
export interface Materials extends Record<ForageKind, number> {
  copper: number;
  hinges: number;
  /** Handfuls of long grass and bark, to twist rope from. */
  fibre: number;
  /** Scoops in the bag, and lumps out of the kiln (features/kiln). */
  sand: number;
  earth: number;
  glass: number;
  /** Bars of it: copper and tinstone, melted together. */
  bronze: number;
  /** Broken out of geodes. */
  crystal: number;
  /** Caught, and not yet over the fire. */
  fish: number;
  /** Nuggets ever dug up in this world: the first is news. */
  mined: number;
}

export type MaterialId = keyof Materials;

interface MaterialsState extends Materials {
  add: (id: MaterialId, amount?: number) => void;
  /** Takes `amount` if there is enough; returns whether it did. */
  spend: (id: MaterialId, amount?: number) => boolean;
  load: (saved: Partial<Materials> | null) => void;
}

/** Every name in the pouch: what is saved, and what a new world begins without. */
export const MATERIAL_IDS: readonly MaterialId[] = ['copper', 'hinges', 'fibre', 'sand', 'earth', 'glass', 'bronze', 'crystal', 'fish', 'mined', ...FORAGE_KINDS];
const EMPTY = Object.fromEntries(MATERIAL_IDS.map((k) => [k, 0])) as unknown as Materials;
/** What of the store belongs in a save. */
export const savedMaterials = (s: Materials): Materials => Object.fromEntries(MATERIAL_IDS.map((k) => [k, s[k]])) as unknown as Materials;

export const MATERIALS_PREFIX = 'vc-materials-v1-';

export const useMaterialsStore = create<MaterialsState>((set, get) => ({
  ...EMPTY,
  add: (id, amount = 1) => set({ [id]: get()[id] + Math.max(0, Math.floor(amount)) } as Pick<Materials, MaterialId>),
  spend: (id, amount = 1) => {
    if (get()[id] < amount) return false;
    set({ [id]: get()[id] - amount } as Pick<Materials, MaterialId>);
    return true;
  },
  load: (saved) => set({
    ...(Object.fromEntries(MATERIAL_IDS.map((k) => [k, Math.max(0, Math.floor(saved?.[k] ?? 0))])) as unknown as Materials),
    mined: Math.max(0, Math.floor(saved?.mined ?? (saved?.copper || saved?.hinges ? 1 : 0))),
  }),
}));

if (typeof window !== 'undefined') {
  (window as unknown as { __materials?: typeof useMaterialsStore }).__materials = useMaterialsStore;
}
