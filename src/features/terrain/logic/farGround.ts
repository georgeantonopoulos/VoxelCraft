import type { RigidBody } from '@dimforge/rapier3d-compat';
import { ISO_LEVEL } from '@/constants';

/** How dense the land is at a place (solid over ISO_LEVEL; nothing there: 0). */
export type Density = (x: number, y: number, z: number) => number;

/** A place on a body that can touch the ground: its middle in the body, how thick it is, and its share of the mass. */
export interface Touch { x: number; y: number; z: number; size: number; share: number }

/** How fast rolling and sliding die on it (1/s). */
const DRAG = 1.6;
/** How much of a hard landing comes back up. */
const BOUNCE = 0.18;
/** Deeper than this it did not fall in from above: it met a wall or a roof (m). */
const IN_ROCK = 1;
/** Grip, as a share of the push. */
const GRIP = 0.8;

interface Contact { x: number; y: number; z: number; nx: number; ny: number; nz: number; into: number }

/** Where the ground holds a ball of `size` at a place, and how deep it is in; null in the air. */
const contact = (x: number, y: number, z: number, size: number, density: Density): (Contact & { depth: number }) | null => {
  const foot = density(x, y - size, z);
  if (foot <= ISO_LEVEL) return null;
  // Up to where the land ends (a fast thing is some way in already).
  let top = y - size, below = foot;
  let open = false;
  for (let i = 0; i < 4 * IN_ROCK; i++) {
    const above = density(x, top + 0.25, z);
    if (above <= ISO_LEVEL) { top += 0.25 * (below - ISO_LEVEL) / Math.max(1e-4, below - above); open = true; break; }
    top += 0.25; below = above;
  }
  if (!open) top = y;
  let nx = density(x - 0.6, top, z) - density(x + 0.6, top, z), ny = density(x, top - 0.6, z) - density(x, top + 0.6, z), nz = density(x, top, z - 0.6) - density(x, top, z + 0.6);
  const n = Math.hypot(nx, ny, nz);
  // In rock: no lifting out of it, only no further in.
  if (!open) return n > 1e-5 ? { x, y, z, nx: nx / n, ny: ny / n, nz: nz / n, into: 0, depth: 0 } : { x, y, z, nx: 0, ny: 1, nz: 0, into: 0, depth: 0 };
  if (n > 1e-5 && ny > 0) { nx /= n; ny /= n; nz /= n; } else { nx = nz = 0; ny = 1; }
  return { x, y: top, z, nx, ny, nz, into: 0, depth: top - (y - size) };
};

/**
 * Land is solid to the physics only close to the player; a good throw lands beyond that, and
 * what it hit there used to fall through the world. Out there a loose thing is held up by the
 * land's own densities instead, at each of its `touches`: it lands, tips over, rolls and
 * comes to rest lying down. True while it touches the ground.
 */
export function farGroundStep(body: RigidBody, touches: Touch[], dt: number, density: Density): boolean {
  const t = body.translation(), q = body.rotation(), held: Contact[] = [];
  let deepest = 0, turn = 0;
  for (const p of touches) {
    const tx = 2 * (q.y * p.z - q.z * p.y), ty = 2 * (q.z * p.x - q.x * p.z), tz = 2 * (q.x * p.y - q.y * p.x);
    const x = t.x + p.x + q.w * tx + q.y * tz - q.z * ty, y = t.y + p.y + q.w * ty + q.z * tx - q.x * tz, z = t.z + p.z + q.w * tz + q.x * ty - q.y * tx;
    // How hard it is to turn, as if its mass sat at the touches.
    turn += p.share * (p.x * p.x + p.y * p.y + p.z * p.z + 0.5 * p.size * p.size);
    const c = contact(x, y, z, p.size, density);
    if (!c) continue;
    held.push(c);
    deepest = Math.max(deepest, c.depth);
  }
  if (!held.length) return false;
  const mass = body.mass();
  if (!(mass > 0) || !(turn > 0)) return true;

  const v = body.linvel(), w = body.angvel();
  const cx = t.x, cy = t.y + deepest, cz = t.z;
  // Pushes at the touches, a few rounds, so that they agree with each other. Per unit of mass.
  const push = (rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, j: number) => {
    v.x += nx * j; v.y += ny * j; v.z += nz * j;
    w.x += (ry * nz - rz * ny) * j / turn; w.y += (rz * nx - rx * nz) * j / turn; w.z += (rx * ny - ry * nx) * j / turn;
  };
  const give = (rx: number, ry: number, rz: number, nx: number, ny: number, nz: number) =>
    1 / (1 + ((ry * nz - rz * ny) ** 2 + (rz * nx - rx * nz) ** 2 + (rx * ny - ry * nx) ** 2) / turn);
  const total = held.map(() => 0);
  for (const c of held) {
    const rx = c.x - cx, ry = c.y - cy, rz = c.z - cz;
    const into = (v.x + w.y * rz - w.z * ry) * c.nx + (v.y + w.z * rx - w.x * rz) * c.ny + (v.z + w.x * ry - w.y * rx) * c.nz;
    c.into = into < -2 ? -into * BOUNCE : 0;
  }
  for (let round = 0; round < 5; round++) {
    held.forEach((c, i) => {
      const rx = c.x - cx, ry = c.y - cy, rz = c.z - cz;
      let px = v.x + w.y * rz - w.z * ry, py = v.y + w.z * rx - w.x * rz, pz = v.z + w.x * ry - w.y * rx;
      const along = px * c.nx + py * c.ny + pz * c.nz;
      const before = total[i];
      total[i] = Math.max(0, before + (c.into - along) * give(rx, ry, rz, c.nx, c.ny, c.nz));
      push(rx, ry, rz, c.nx, c.ny, c.nz, total[i] - before);
      // Grip, against what still slides.
      px = v.x + w.y * rz - w.z * ry; py = v.y + w.z * rx - w.x * rz; pz = v.z + w.x * ry - w.y * rx;
      const n = px * c.nx + py * c.ny + pz * c.nz;
      px -= n * c.nx; py -= n * c.ny; pz -= n * c.nz;
      const slide = Math.hypot(px, py, pz);
      if (slide < 1e-5) return;
      px /= slide; py /= slide; pz /= slide;
      push(rx, ry, rz, px, py, pz, -Math.min(GRIP * Math.max(0, total[i] - before), slide * give(rx, ry, rz, px, py, pz)));
    });
  }
  const keep = Math.exp(-DRAG * dt);
  body.setTranslation({ x: cx, y: cy, z: cz }, true);
  body.setLinvel({ x: v.x * keep, y: v.y * keep, z: v.z * keep }, true);
  body.setAngvel({ x: w.x * keep, y: w.y * keep, z: w.z * keep }, true);
  return true;
}
