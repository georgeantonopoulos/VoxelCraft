import { GEN_VERSION } from '@/constants';
import { playerState } from '@core/player/PlayerState';

/** Where the player was when they left a land, so that Continue goes on from there. */
export interface SavedPlace { x: number; y: number; z: number; yaw: number; gen: number }

export const placeKey = (type: string, seed: number) => `vc-place-v1-${seed}:${type}`;

export const loadPlace = (type: string, seed: number): SavedPlace | null => {
  try {
    const p = JSON.parse(window.localStorage.getItem(placeKey(type, seed)) ?? 'null') as SavedPlace | null;
    return p && [p.x, p.y, p.z, p.yaw].every(Number.isFinite) ? p : null;
  } catch { return null; }
};

/** Keeps the place saved while playing; returns a cleanup that saves once more and stops. */
export const bindPlace = (type: string, seed: number): (() => void) => {
  // The last land's place is still in playerState until the player has walked in this one.
  const from = playerState.version;
  const save = () => {
    if (playerState.version - from < 60) return;
    const { x, y, z, rotation } = playerState;
    const r = (v: number) => Math.round(v * 100) / 100;
    try { window.localStorage.setItem(placeKey(type, seed), JSON.stringify({ x: r(x), y: r(y), z: r(z), yaw: r(rotation), gen: GEN_VERSION } satisfies SavedPlace)); } catch { /* storage full or blocked */ }
  };
  const id = window.setInterval(save, 5000);
  window.addEventListener('pagehide', save);
  return () => { window.clearInterval(id); window.removeEventListener('pagehide', save); save(); };
};
