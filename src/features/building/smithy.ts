import * as THREE from 'three';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { useSettingsStore } from '@state/SettingsStore';
import { emitSpark } from '@features/interaction/components/SparkSystem';
import { SMITHING, Smithing } from './logic/smithing';

/** Copper on its way to being hinges: the one piece of work there is, and where it lies in the world. */
export const smithing = new Smithing();
export const smithingAt = new THREE.Vector3();

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
const touch = () => useSettingsStore.getState().inputMode === 'touch';

/** Near a fire with copper in the pouch: what to do with it. */
export const tellOfSmithing = (): void => note(`${touch() ? 'Look at the fire and tap Use' : 'Right click the fire'} to lay your copper in it`);
export const tellItGlows = (): void => note('It glows. Strike it with a stone');

/** Right click on a fire. Returns whether the click was for the copper. */
export const layCopper = (fire: string, side: number, emptyHand: boolean): boolean => {
  const { copper } = useMaterialsStore.getState();
  const was = smithing.lay(fire, copper, side);
  if (was === 'laid') {
    note('The copper lies in the coals. Wait until it glows');
    window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'rock_hit', options: { pitch: 1.9, volume: 0.35 } } }));
    return true;
  }
  if (was === 'already') { note(smithing.soft ? 'It glows. Strike it with a stone' : 'Not hot yet. Wait until it glows'); return true; }
  if (was === 'few' && copper > 0 && emptyHand) { note('One more nugget makes a pair of hinges'); return true; }
  return false;
};

/** A blow at the fire the copper lies in. */
export const beatCopper = (hammer: boolean): void => {
  if (!hammer) { note(smithing.soft ? 'Take a stone in hand to hammer it' : 'Not hot yet. Wait until it glows'); return; }
  const what = smithing.strike();
  if (what === 'cold') { note('Not hot yet. Wait until it glows'); return; }
  emitSpark(smithingAt.clone());
  window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'copper', loudness: 0.8 + 0.2 * (smithing.blows / SMITHING.blows) } }));
  if (what !== 'done') return;
  const mats = useMaterialsStore.getState();
  if (!mats.spend('copper', SMITHING.copper)) return;
  mats.add('hinges', 1);
  note('A pair of hinges, in your pouch. A long log on the bench makes the door');
};
