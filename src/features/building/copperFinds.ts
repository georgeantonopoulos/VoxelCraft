import * as THREE from 'three';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { useGroveStore } from '@/state/GroveStore';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { COPPER_COLOR, COPPER_TRACE_COLOR, Prospect, type CopperFind } from './logic/copperVeins';
import type { MaterialType } from '@/types';
import { note } from '@core/log/gameLog';
import { veinStrengthInDig } from './logic/copperVeins';
import { WORKS } from './logic/smithing';
import { showNugget } from './components/NuggetFlight';
import { useHudPresence } from '@/state/HudPresenceStore';

let prospect = new Prospect();
/** Another world: what was dug in the last one does not count. */
export const freshProspect = (): void => { prospect = new Prospect(); };
const HINTS = { near: 'Green in the chips: copper is close. Keep striking here', look: 'No copper just here. Green streaks on a cave wall or a cliff show where it runs' };

/** A blow that strikes the ground at `hit` (the rock itself, not the ball that cuts it, which stands before the face): what comes out of it, and a word on where to look. */
export const digForCopper = (hit: THREE.Vector3, material: MaterialType, surfaceY: number, at: THREE.Vector3, dir: THREE.Vector3): void => {
  const { find, hint } = prospect.strike(hit.x, hit.y, hit.z, material, surfaceY, Math.random());
  const r = (v: number) => Math.round(v * 10) / 10;
  revealCopper(find, at, dir);
  note('dig', { rock: material, under: r(surfaceY - hit.y), green: r(veinStrengthInDig(hit.x, hit.y, hit.z)), find, copper: useMaterialsStore.getState().copper, at: [hit.x, hit.y, hit.z].map(r) });
  if (hint && useMaterialsStore.getState().copper < 2) window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: HINTS[hint] } }));
};

/**
 * A dig turned up copper (copperVeins.copperFind): flecks of green in the
 * chips near a vein; a nugget knocked out of vein rock goes into the pouch.
 * The first nugget in a world is announced with what it is for.
 */
export const revealCopper = (find: CopperFind, at: THREE.Vector3, dir: THREE.Vector3): void => {
  if (find === 'none') return;
  if (find === 'trace') {
    emitImpact({ position: at, direction: dir, kind: 'stone', color: COPPER_TRACE_COLOR, strength: 0.7, floorY: at.y - 0.6 });
    return;
  }
  emitImpact({ position: at, direction: dir, kind: 'stone', color: COPPER_COLOR, strength: 1.3, floorY: at.y - 0.6 });
  window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'rock_hit', options: { pitch: 1.7, volume: 0.7 } } }));
  showNugget({ at: at.clone(), dir: dir.clone() });
  useHudPresence.getState().wake();
  const mats = useMaterialsStore.getState();
  const first = mats.mined === 0;
  mats.add('copper', 1);
  mats.add('mined', 1);
  if (first) {
    useGroveStore.getState().announce({ kind: 'discovery', title: 'Copper', detail: 'Soft metal in the rock, for hinges, blades and bells' });
  }
  window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: useMaterialsStore.getState().copper === WORKS.hinges.copper ? 'Two copper nuggets: heat them in a campfire to make hinges. Three make a blade, four a bell' : `A copper nugget, ${useMaterialsStore.getState().copper} in your pouch` } }));
};
