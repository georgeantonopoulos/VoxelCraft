import { create } from 'zustand';
import type { LogData } from '@/state/LogStore';

/**
 * Sitting down on a stool (piece kind 'stool'): the eye goes to where a
 * sitter's would be and looks about freely; the first step gets up again.
 * SitDirector moves the eye. The body itself stays where it stood.
 */
interface SitState { seat: LogData | null }
export const useSitStore = create<SitState>(() => ({ seat: null }));

export const isSeatedOn = (id: string): boolean => useSitStore.getState().seat?.id === id;

export const sitDown = (seat: LogData): void => {
  window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.75, volume: 0.18 } } }));
  useSitStore.setState({ seat });
};
export const getUp = (): void => { if (useSitStore.getState().seat) useSitStore.setState({ seat: null }); };

/** How far down on the seat one is after `dt` seconds more: 0 standing .. 1 sitting. */
export const SITS_IN = 0.7;
export const settle = (down: number, seated: boolean, dt: number): number =>
  Math.min(1, Math.max(0, down + (seated ? dt : -dt * 1.6) / SITS_IN));
