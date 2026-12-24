import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { FORAGE } from './makings';
import { gain } from './atHand';

/** A cut pine bleeds resin: so many lumps, then it has to gather more (ms of real time). */
export const WOUND = { lumps: 2, closes: 10 * 60 * 1000 };

export class Wounds {
  private readonly cut = new Map<string, { left: number; at: number }>();
  /** A blow lands on this tree: does resin come? */
  bleeds(tree: string, now: number): boolean {
    let w = this.cut.get(tree);
    if (!w || now - w.at > WOUND.closes) this.cut.set(tree, w = { left: WOUND.lumps, at: now });
    if (w.left <= 0) return false;
    w.left--;
    return true;
  }
}
const wounds = new Wounds();

/** An edge comes down on a tree at this place. True if it gave resin. */
export const bleed = (type: number, x: number, z: number, at: THREE.Vector3): boolean => {
  if (type !== TreeType.PINE || !wounds.bleeds(`${x.toFixed(1)} ${z.toFixed(1)}`, Date.now())) return false;
  emitImpact({ position: at, direction: new THREE.Vector3(0, 1, 0), kind: 'wood', color: '#b8741f', strength: 0.45, dust: false });
  window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name: FORAGE.resin.name, color: FORAGE.resin.color, amount: 1 } }));
  gain('resin');
  return true;
};
