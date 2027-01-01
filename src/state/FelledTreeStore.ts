import { create } from 'zustand';
import type { RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { GEN_VERSION } from '@/constants';

/**
 * Trees that were felled and not yet sawn up. They lie until they are sawn, or
 * until MOST later ones have come down; saved per world, so they are still there
 * after a reload.
 */
export interface FelledTree {
  id: string;
  /** Foot of the tree as it stood. */
  position: THREE.Vector3;
  type: number;
  /** treeSeed(localX, localZ) of the standing tree. */
  seed: number;
  /** Scale and geometry variant of the standing tree, so the felled one matches. */
  scale: number;
  variant: number;
  /** Level direction it goes over: away from whoever felled it. */
  push: THREE.Vector3;
  /** Where it already lies (its cut, and how it is turned): it does not fall again. */
  lies?: { p: [number, number, number]; q: [number, number, number, number]; /** On its branches; without it, on trunk and limbs alone, as all did once. */ crown?: true };
}

export const MOST_FELLED = 12;

interface FelledTreeState {
  trees: FelledTree[];
  fell: (tree: FelledTree) => void;
  remove: (id: string) => void;
}

export const useFelledTreeStore = create<FelledTreeState>((set) => ({
  trees: [],
  fell: (tree) => set((s) => ({ trees: [...s.trees, tree].slice(-MOST_FELLED) })),
  remove: (id) => set((s) => ({ trees: s.trees.filter((t) => t.id !== id) })),
}));

/** Live bodies by id, so a saw stroke can find the trunk it hit. The body's origin is the cut. */
export const fallenTreeBodies = new Map<string, { body: RapierRigidBody; type: number; scale: number; bark: string; landed: boolean }>();
if (typeof window !== 'undefined') (window as unknown as { __fallenTrees: typeof fallenTreeBodies }).__fallenTrees = fallenTreeBodies; // debug handle

/** Where each was last seen lying: on the way out of a world its body may be gone before the last save. */
const lastLay = new Map<string, NonNullable<FelledTree['lies']>>();

type Numbers = number[];
interface SavedTree { id: string; at: Numbers; type: number; seed: number; scale: number; variant: number; push: Numbers; p?: Numbers; q?: Numbers; crown?: 1 }

export const felledTreesKey = (type: string, seed: number) => `vc-felled-v1-${seed}:${type}`;
const round = (v: number) => Math.round(v * 1000) / 1000;
const numbers = (v: unknown, n: number): v is Numbers => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));

export function saveFelled(trees: readonly FelledTree[]): { gen: number; trees: SavedTree[] } {
  return {
    gen: GEN_VERSION,
    trees: trees.map((t) => {
      const live = fallenTreeBodies.get(t.id);
      let lies = lastLay.get(t.id) ?? t.lies;
      // Never touch a body that is not in the world (a Rapier panic poisons the whole world). One still falling falls again.
      if (live?.landed && live.body.isValid()) {
        const p = live.body.translation(), q = live.body.rotation();
        lies = { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w], ...((!t.lies || t.lies.crown) && { crown: true as const }) };
        lastLay.set(t.id, lies);
      }
      return {
        id: t.id, type: t.type, seed: t.seed, scale: t.scale, variant: t.variant, at: t.position.toArray(), push: t.push.toArray(),
        ...(lies && { p: lies.p.map(round), q: lies.q.map(round), ...(lies.crown && { crown: 1 as const }) }),
      };
    }),
  };
}

/** Trees of a save; none when the land under them has changed since, and none that make no sense. */
export function readFelled(saved: unknown): FelledTree[] {
  const s = saved as { gen?: number; trees?: Partial<SavedTree>[] } | null;
  if (!s || s.gen !== GEN_VERSION || !Array.isArray(s.trees)) return [];
  return s.trees.flatMap((t): FelledTree[] => {
    if (!t || typeof t.id !== 'string' || !numbers(t.at, 3) || !numbers(t.push, 3) || ![t.type, t.seed, t.scale, t.variant].every((v) => Number.isFinite(v))) return [];
    const q = numbers(t.q, 4) ? new THREE.Quaternion(...(t.q as [number, number, number, number])) : null;
    const lies = numbers(t.p, 3) && q && q.length() > 0.5 && t.p[1] > -50
      ? { p: t.p as [number, number, number], q: q.normalize().toArray() as [number, number, number, number], ...(t.crown && { crown: true as const }) } : undefined;
    return [{ id: t.id, position: new THREE.Vector3().fromArray(t.at), type: t.type!, seed: t.seed!, scale: t.scale!, variant: t.variant!, push: new THREE.Vector3().fromArray(t.push), lies }];
  }).slice(-MOST_FELLED);
}

/** Lays a world's felled trees out (once its ground is solid) and keeps them saved until the returned function is called. */
export function bindFelledTrees(type: string, seed: number): () => void {
  const key = felledTreesKey(type, seed);
  lastLay.clear();
  let last = '';
  try {
    last = window.localStorage.getItem(key) ?? '';
    useFelledTreeStore.setState({ trees: readFelled(last ? JSON.parse(last) : null) });
  } catch { useFelledTreeStore.setState({ trees: [] }); }
  const save = () => {
    const json = JSON.stringify(saveFelled(useFelledTreeStore.getState().trees));
    if (json === last) return;
    last = json;
    try { window.localStorage.setItem(key, json); } catch { /* storage full or blocked */ }
  };
  // They roll and settle without touching the store.
  const timer = window.setInterval(save, 8000), stop = useFelledTreeStore.subscribe(save);
  window.addEventListener('beforeunload', save);
  window.addEventListener('pagehide', save);
  return () => {
    save(); stop();
    window.clearInterval(timer);
    window.removeEventListener('beforeunload', save);
    window.removeEventListener('pagehide', save);
    useFelledTreeStore.setState({ trees: [] });
  };
}
