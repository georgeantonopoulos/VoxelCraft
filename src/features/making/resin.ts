import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { SavedList } from '@state/savedList';
import { FORAGE } from './makings';
import { gain } from './atHand';

/** A cut pine bleeds resin: so many lumps, then it has to gather more (ms of real time). */
export const WOUND = { lumps: 2, closes: 10 * 60 * 1000 };

/** One cut tree: how many lumps it has left, and when it was cut. */
interface Wound { tree: string; left: number; at: number }

export const resinKey = (seed: number, worldType: string): string => `vc-resin-v1-${seed}:${worldType}`;

/** Kept with the world: a new start of the game does not close a wound. */
export class Wounds {
  readonly kept = new SavedList<Wound>(resinKey, (s) => (
    typeof s.tree === 'string' && Number.isFinite(s.left) && Number.isFinite(s.at) ? { tree: s.tree, left: s.left!, at: s.at! } : null), 60);
  /** A blow lands on this tree: does resin come? */
  bleeds(tree: string, now: number): boolean {
    const open = this.kept.all.filter((w) => now - w.at <= WOUND.closes), was = open.find((w) => w.tree === tree);
    if (was && was.left <= 0) return false;
    this.kept.set([...open.filter((w) => w !== was), { tree, left: (was?.left ?? WOUND.lumps) - 1, at: was?.at ?? now }]);
    return true;
  }
}
export const wounds = new Wounds();

/** An edge comes down on a tree at this place. True if it gave resin. */
export const bleed = (type: number, x: number, z: number, at: THREE.Vector3): boolean => {
  if (type !== TreeType.PINE || !wounds.bleeds(`${x.toFixed(1)} ${z.toFixed(1)}`, Date.now())) return false;
  emitImpact({ position: at, direction: new THREE.Vector3(0, 1, 0), kind: 'wood', color: '#b8741f', strength: 0.45, dust: false });
  window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name: FORAGE.resin.name, color: FORAGE.resin.color, amount: 1 } }));
  gain('resin');
  return true;
};
