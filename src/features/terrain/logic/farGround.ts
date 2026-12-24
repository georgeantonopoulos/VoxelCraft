import type { RigidBody } from '@dimforge/rapier3d-compat';
import { ISO_LEVEL } from '@/constants';

/** How dense the land is at a place (null: not known, its chunk is not loaded). */
export type Density = (x: number, y: number, z: number) => number | null;

/** How fast rolling and sliding die on it (1/s). */
const DRAG = 1.6;
/** How much of a hard landing comes back up. */
const BOUNCE = 0.18;

const rest = (body: RigidBody) => {
  body.setLinvel({ x: 0, y: 0, z: 0 }, false);
  body.setAngvel({ x: 0, y: 0, z: 0 }, false);
  body.sleep();
};

/**
 * Land is solid to the physics only close to the player; a good throw lands beyond that, and
 * what it hit there used to fall through the world. Out there a loose thing is held up by the
 * land's own densities instead, as a ball of `size` round its middle: it lands, rolls and
 * comes to rest. Where the land is not known, it waits.
 */
export function farGroundStep(body: RigidBody, size: number, dt: number, density: Density): 'waits' | 'air' | 'ground' {
  const t = body.translation(), foot = density(t.x, t.y - size, t.z);
  if (foot === null) { rest(body); return 'waits'; }
  if (foot <= ISO_LEVEL) return 'air';
  // Up to where the land ends (a fast thing is some way in already).
  let y = t.y - size, below = foot;
  for (let i = 0; i < 48; i++) {
    const above = density(t.x, y + 0.25, t.z) ?? 0;
    if (above <= ISO_LEVEL) { y += 0.25 * (below - ISO_LEVEL) / Math.max(1e-4, below - above); break; }
    y += 0.25; below = above;
  }
  const at = (dx: number, dy: number, dz: number) => density(t.x + dx, y + dy, t.z + dz) ?? foot;
  let nx = at(-0.6, 0, 0) - at(0.6, 0, 0), ny = at(0, -0.6, 0) - at(0, 0.6, 0), nz = at(0, 0, -0.6) - at(0, 0, 0.6);
  const n = Math.hypot(nx, ny, nz);
  if (n > 1e-5 && ny > 0) { nx /= n; ny /= n; nz /= n; } else { nx = nz = 0; ny = 1; }
  body.setTranslation({ x: t.x, y: y + size, z: t.z }, true);
  const v = body.linvel(), into = v.x * nx + v.y * ny + v.z * nz, keep = Math.exp(-DRAG * dt);
  const back = into < 0 ? into * (into < -2 ? 1 + BOUNCE : 1) : 0;
  const vx = (v.x - back * nx) * keep, vy = (v.y - back * ny) * keep, vz = (v.z - back * nz) * keep;
  if (Math.hypot(vx, vy, vz) < 0.35 && ny > 0.75) { rest(body); return 'ground'; }
  const w = body.angvel();
  body.setLinvel({ x: vx, y: vy, z: vz }, true);
  body.setAngvel({ x: w.x * keep, y: w.y * keep, z: w.z * keep }, true);
  return 'ground';
}
