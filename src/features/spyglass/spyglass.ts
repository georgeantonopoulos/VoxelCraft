import { create } from 'zustand';
import { WATER_LEVEL } from '@/constants';

/**
 * The spyglass (`ItemType.SPYGLASS`): a right click puts it to the eye, another
 * takes it down. What is far off stands `power` times nearer, for the eye, for
 * the field notes (which reach that much further) and for the map: land one
 * rests the glass on is drawn as if one had been there. Pure rules and the one
 * glass; `SpyglassDirector` moves the lens, `GlassRim` is its dark rim.
 */
export const GLASS = {
  power: 5,
  /** Seconds to lift it to the eye; while it is dark behind the rim the lens changes. */
  lift: 0.34,
  /** Walking with one eye shut. */
  pace: 0.42,
  /** How far the map is drawn through it (m), how much round the place looked at, how long the glass has to rest there (s). */
  sees: 640, round: 44, rest: 0.9,
  /** What counts as resting: how far the look may wander (cosine of the angle). */
  still: Math.cos(0.012),
  /** How far one may walk meanwhile, and how deep under the land one may stand (m): from a cave nothing of it is seen. */
  steps: 3, under: 7,
} as const;

export const useGlass = create<{ up: boolean }>(() => ({ up: false }));
/** `raised`: 0 in the hand .. 1 at the eye. `power`: how much nearer things stand now (1 without it). */
export const glass = { raised: 0, power: 1 };

export const useSpyglass = (): void => useGlass.setState((s) => ({ up: !s.up }));
export const lower = (): void => { if (useGlass.getState().up) useGlass.setState({ up: false }); };

/** How far it is lifted after `dt` more seconds. */
export const lifted = (raised: number, up: boolean, dt: number): number => Math.min(1, Math.max(0, raised + (up ? 1 : -1) * Math.max(0, dt) / GLASS.lift));
/** How dark it is round the eye: shut half way, where the lens changes. */
export const shutAt = (raised: number): number => Math.max(0, 1 - Math.abs(raised - 0.5) / 0.32);
export const powerAt = (raised: number): number => (raised >= 0.5 ? GLASS.power : 1);
/** The angle of a lens `power` times as long (degrees). */
export const lensOf = (fov: number, power: number): number => (Math.atan(Math.tan((fov * Math.PI) / 360) / power) * 360) / Math.PI;

type V = { x: number; y: number; z: number };
/**
 * Where a look meets the land: one step per call, for asking the land its
 * height far off is slow. `done` once it met it, or went by over everything.
 */
export class Sightline<E extends V = V> {
  private t = 12;
  done = false;
  at: { x: number; z: number; far: number } | null = null;
  constructor(readonly eye: E, readonly dir: E) {}
  step(height: (x: number, z: number) => number): void {
    if (this.done) return;
    const { eye, dir } = this, x = eye.x + dir.x * this.t, z = eye.z + dir.z * this.t;
    if (eye.y + dir.y * this.t <= Math.max(WATER_LEVEL, height(x, z))) { this.at = { x, z, far: this.t }; this.done = true; return; }
    this.t += Math.max(5, this.t * 0.035);
    if (this.t > GLASS.sees) this.done = true;
  }
}
