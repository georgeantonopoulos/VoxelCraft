import { create } from 'zustand';
import type { World } from '@dimforge/rapier3d-compat';
import type { LogData } from '@/state/LogStore';
import { furnitureOf } from '@features/building/logic/pieces';
import { isSheltered } from '@features/environment/logic/shelter';
import { isTired } from './night';

/**
 * Sleeping the night away in a bed (piece kind 'bed'). A right click asks
 * here whether one can; SleepDirector then moves the eye and the sky, and
 * EyeLids closes over the picture.
 */
interface SleepState {
  /** The bed slept in, or null when up and about. */
  bed: LogData | null;
  shut: boolean;
}
export const useSleepStore = create<SleepState>(() => ({ bed: null, shut: false }));
export const isAsleep = (): boolean => useSleepStore.getState().bed !== null;

/** The sky's time and pace, as SleepDirector knows them. */
export const sky: { now: (() => { t: number; speed: number }) | null } = { now: null };

const say = (text: string) => window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));

export const lieDown = (bed: LogData, world: World, rapier: Parameters<typeof isSheltered>[1]): void => {
  if (isAsleep() || !sky.now) return;
  const { t, speed } = sky.now();
  if (!isTired(t, speed)) { say('You are not tired yet. Come back when the sun is low'); return; }
  const over = bed.position[1] + (furnitureOf(bed.kind)?.height ?? 0) / 2;
  if (!isSheltered(world, rapier, bed.position[0], over, bed.position[2])) { say('Nobody sleeps under the open sky here. The bed needs a roof over it'); return; }
  window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'leaves' } }));
  useSleepStore.setState({ bed, shut: false });
};
