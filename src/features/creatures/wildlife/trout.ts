import { turnTo } from './hunting';
import { wariness } from './needs';
import type { Agent, Group, PlayerInfo, WildlifeWorld } from './wildlifeSim';

/**
 * The trout. It has a place of its own in the river and keeps it: head to the
 * current, a little beside the fast water, with weed or a bank by it. What
 * drifts past it takes with a slip to the side; what lies on the water it
 * comes up for, and leaves a ring. Frightened, it shoots off to hide, and
 * after a while it is back where it was.
 */

export const TROUT = {
  /** Current it likes to stand in (m/s), water it needs over the bed, and how high over the bed it stands (m). */
  current: [0.08, 0.55] as const, depth: [0.9, 4.2] as const, over: 0.35,
  /** Seconds between two bites off the current, how far aside it goes for one (m), and how long that takes (s). */
  bites: [4, 12] as const, slip: [0.12, 0.42] as const, takes: 1.1,
  /** Seconds between two rises by day, and in the half-light or rain; how long one takes. */
  rises: [22, 50] as const, keen: [6, 14] as const, rise: 1.5,
  /** From how near it sees somebody (m), how fast it is gone (m/s), how long it hides (s). */
  shy: 4.2, dart: 5, hides: [14, 30] as const,
  cruise: 0.9,
  /** How far it sees a feather on the water, and how near one may come down without frightening it (m). */
  sees: 4.5, splash: 0.9,
};

/** A line on the water: where its feather lies, and what the fish that has taken notice is to do. */
export interface Lure { x: number; z: number; /** Lies on the water now, has just come down, or is under with a fish on it. */ state: 'lies' | 'falls' | 'under'; /** Whoever is after it. */ by?: Agent }

type Rand = () => number;
const between = ([a, b]: readonly [number, number], rand: Rand): number => a + (b - a) * rand();
const depthAt = (x: number, z: number, world: WildlifeWorld): number => { const s = world.waterAt(x, z); return s === null ? 0 : Math.max(0, s - world.groundAt(x, z)); };
/** All the way there is water enough. */
const clear = (x0: number, z0: number, x1: number, z1: number, world: WildlifeWorld): boolean => {
  const d = Math.hypot(x1 - x0, z1 - z0);
  for (let r = 0.8; r < d; r += 0.8) if (depthAt(x0 + (x1 - x0) * r / d, z0 + (z1 - z0) * r / d, world) < 0.6) return false;
  return true;
};

/** How good a place is to stand in, 0 = not at all. */
export const standing = (x: number, z: number, world: WildlifeWorld): number => {
  const d = depthAt(x, z, world);
  if (d < TROUT.depth[0] || d > TROUT.depth[1]) return 0;
  const c = world.current?.(x, z), v = c ? Math.hypot(c.x, c.z) : 0;
  if (v < TROUT.current[0] || v > TROUT.current[1]) return 0;
  // Seen from the bank, best of all: neither in the deep nor in the shallows.
  return 1 / (0.7 + Math.abs(d - 1.5)) + 1.2 * (1 - Math.min(1, Math.abs(v - 0.3) / 0.3)) + (world.weed?.(x, z) ?? 0) * 0.8;
};

/** A place to stand near (x, z) that nobody has. */
export const placeNear = (x: number, z: number, reach: number, world: WildlifeWorld, rand: Rand, others: readonly Agent[] = [], swims = true): { x: number; z: number } | null => {
  let best: { x: number; z: number } | null = null, most = 0;
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * reach, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, worth = standing(px, pz, world);
    if (worth <= most || others.some((o) => Math.hypot((o.home?.x ?? o.x) - px, (o.home?.z ?? o.z) - pz) < 2.2) || swims && !clear(x, z, px, pz, world)) continue;
    most = worth; best = { x: px, z: pz };
  }
  return best;
};

/** Where it hides: the thickest weed or the deepest water, away from what frightened it. */
const cover = (a: Agent, from: { x: number; z: number }, world: WildlifeWorld): { x: number; z: number } => {
  const away = Math.atan2(a.x - from.x, a.z - from.z);
  let best = { x: a.x + Math.sin(away) * 2, z: a.z + Math.cos(away) * 2 }, most = -9;
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) for (const r of [4, 7]) {
    const x = a.x + Math.sin(away + turn) * r, z = a.z + Math.cos(away + turn) * r, d = depthAt(x, z, world);
    if (d < TROUT.depth[0] || !clear(a.x, a.z, x, z, world)) continue;
    const worth = (world.weed?.(x, z) ?? 0) * 2 + Math.min(d, 3) * 0.5 - Math.abs(turn) * 0.35 + r * 0.05;
    if (worth > most) { most = worth; best = { x, z }; }
  }
  return best;
};

/** Where it is to be, how fast at most, and how hard it pushes. Goes no further than there is water. */
const swim = (a: Agent, x: number, y: number, z: number, most: number, push: number, dt: number, world: WildlifeWorld): void => {
  const dx = x - a.x, dz = z - a.z, far = Math.hypot(dx, dz), want = Math.min(most, far * push), k = Math.min(1, dt * push * 2.2);
  const wx = far > 1e-4 ? dx / far * want : 0, wz = far > 1e-4 ? dz / far * want : 0;
  const ax = (wx - a.vx) * k, az = (wz - a.vz) * k, hard = Math.min(1, (most > 2 ? 34 : 7) * dt / Math.max(1e-6, Math.hypot(ax, az)));
  a.vx += ax * hard; a.vz += az * hard;
  const nx = a.x + a.vx * dt, nz = a.z + a.vz * dt, on = depthAt(nx, nz, world);
  if (on > 0.45 || on > depthAt(a.x, a.z, world)) { a.x = nx; a.z = nz; } else a.vx = a.vz = 0;
  const surface = world.waterAt(a.x, a.z) ?? a.y, bed = world.groundAt(a.x, a.z), to = Math.min(surface - 0.05, Math.max(bed + 0.14, y)), rise = (to - a.y) * Math.min(1, dt * (most > 2 ? 5 : 3.2));
  a.y += rise; a.vy = 0;
  a.pitch += (Math.atan2(rise / Math.max(dt, 1e-3), Math.max(0.55, Math.hypot(a.vx, a.vz))) * 0.8 - a.pitch) * Math.min(1, dt * 7);
};

export function updateTrout(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const lure = world.lure?.() ?? null, light = world.conditions?.daylight ?? 1, keen = (world.conditions?.rain ?? 0) > 0.2 || light > 0.02 && light < 0.6;
  const others = g.members;
  for (const a of others) {
    a.home ??= { x: a.x, z: a.z };
    a.t -= dt; a.wait = (a.wait ?? between(keen ? TROUT.keen : TROUT.rises, rand)) - dt;
    if (keen) a.wait = Math.min(a.wait, TROUT.keen[1]);
    const c = world.current?.(a.home.x, a.home.z), v = c ? Math.hypot(c.x, c.z) : 0, up = c && v > 0.02 ? Math.atan2(-c.x, -c.z) : a.yaw;
    const surface = world.waterAt(a.x, a.z) ?? a.y, floor = world.groundAt(a.home.x, a.home.z), stands = Math.min(surface - 0.3, floor + TROUT.over + a.seed * 0.3);
    const near = Math.hypot(a.x - player.x, a.z - player.z), shy = TROUT.shy * wariness(a.x, a.z, player, world);

    // Somebody on the bank, a pike, or a feather on its head.
    const splash = lure?.state === 'falls' && Math.hypot(lure.x - a.x, lure.z - a.z) < TROUT.splash;
    // (Found where it hides, it is off again.)
    const hid = a.acts === 'flee' && Math.hypot(a.hide!.x - a.x, a.hide!.z - a.z) < 1;
    if ((a.acts !== 'flee' || hid) && (near < shy * (hid ? 0.6 : 1) && Math.abs(player.y - a.y) < 5 && !(lure?.by === a && lure.state === 'under') || splash)) {
      a.acts = 'flee'; a.t = between(TROUT.hides, rand); a.cut = 0; a.rose = undefined; a.lured = undefined;
      const to = cover(a, splash ? lure! : player, world); a.hide = to;
      if (lure?.by === a) lure.by = undefined;
    }
    if (a.acts === 'flee') {
      const to = a.hide!, far = Math.hypot(to.x - a.x, to.z - a.z);
      if (far > 0.5) turnTo(a, to.x, to.z, dt * 9);
      swim(a, to.x, world.groundAt(a.x, a.z) + 0.2, to.z, TROUT.dart, 2.6, dt, world);
      if (a.t <= 0 && Math.hypot(player.x - a.home.x, player.z - a.home.z) > shy + 0.8) { a.acts = undefined; a.t = between(TROUT.bites, rand); a.wait = Math.max(a.wait, 6); }
      else if (far < 1 && a.t < -40) { // somebody has moved in there: it looks for another place
        const other = placeNear(a.x, a.z, 14, world, rand, others); a.t = 5;
        if (other && Math.hypot(player.x - other.x, player.z - other.z) > shy + 1) a.home = other;
      }
      gaits(a, dt); continue;
    }

    // The feather: it sees it come down the stream, follows it up, hangs under it, takes it.
    if (lure && lure.state !== 'falls' && (!lure.by || lure.by === a) && (a.lured || Math.hypot(lure.x - a.x, lure.z - a.z) < TROUT.sees && clear(a.x, a.z, lure.x, lure.z, world))) {
      lure.by = a; a.lured = true; a.rose = undefined;
      const far = Math.hypot(lure.x - a.x, lure.z - a.z), under = lure.state === 'under', back = under ? 0.1 : 0.42;
      const way = under ? a.yaw : up, x = lure.x - Math.sin(way) * back, z = lure.z - Math.cos(way) * back;
      if (far > 0.8) turnTo(a, lure.x, lure.z, dt * 4); else if (!under) turnTo(a, a.x + Math.sin(up), a.z + Math.cos(up), dt * 3);
      else a.yaw += Math.sin(a.phase * 1.7) * dt * 5;
      swim(a, x, under ? surface - 0.34 : far > 1.4 ? stands + 0.2 : surface - 0.42, z, under ? 3.4 : TROUT.cruise * 1.3, under ? 5 : 1.9, dt, world);
      gaits(a, dt); continue;
    }
    if (a.lured) { a.lured = undefined; a.t = between(TROUT.bites, rand); a.wait = Math.max(a.wait, 5); }

    let { x, z } = a.home, y = stands;
    if (a.rose !== undefined) {
      // Up, a sip, a ring, and down again. It lets the current carry it back a little meanwhile.
      const was = a.rose; a.rose += dt / (TROUT.rise * Math.max(1, (surface - stands) / 1.3)); // from the deep it takes longer
      const u = a.rose, lift = Math.sin(Math.min(1, u) * Math.PI);
      y = stands + (surface + 0.12 - stands) * Math.min(1, lift * 1.25);
      x += Math.sin(up) * (0.3 - 0.5 * u); z += Math.cos(up) * (0.3 - 0.5 * u);
      if (was < 0.5 && u >= 0.5) world.ring?.(a.x + Math.sin(a.yaw) * 0.16, a.z + Math.cos(a.yaw) * 0.16);
      if (u >= 1) a.rose = undefined;
      swim(a, x, y, z, 1.6, 4.5, dt, world);
    } else {
      const far = Math.hypot(x - a.x, z - a.z);
      // Driven round a bend, or its place filled in: with land between, it settles where it has come to.
      a.cut = far > 1.2 && Math.hypot(a.vx, a.vz) < 0.15 ? (a.cut ?? 0) + dt : 0;
      if (a.cut > 2) { a.home = placeNear(a.x, a.z, 9, world, rand, others.filter((o) => o !== a)) ?? { x: a.x, z: a.z }; a.cut = 0; }
      if (far < 0.7) {
        if (a.wait <= 0 && light > 0.02) { a.rose = 0; a.wait = between(keen ? TROUT.keen : TROUT.rises, rand); }
        else if (a.t <= 0) { a.t = between(TROUT.bites, rand); a.aside = between(TROUT.slip, rand) * (rand() < 0.5 ? -1 : 1); a.took = 0; }
      }
      if (a.aside !== undefined) {
        a.took = (a.took ?? 0) + dt / TROUT.takes;
        const s = Math.sin(Math.min(1, a.took) * Math.PI) * a.aside; x += Math.cos(up) * s; z -= Math.sin(up) * s; y += Math.abs(s) * 0.4;
        if (a.took >= 1) a.aside = undefined;
      }
      // It is never quite still: the water leans on it, and it leans back.
      const sway = 0.05 * Math.sin(a.phase * 0.21 + a.seed * 9); x += Math.cos(up) * sway; z -= Math.sin(up) * sway;
      swim(a, x, y, z, TROUT.cruise, a.aside !== undefined ? 5 : 1.6, dt, world);
      if (far > 1.2) { turnTo(a, x, z, dt * 3); gaits(a, dt); continue; }
    }
    const lean = a.aside !== undefined ? a.aside * 1.1 * Math.cos(Math.min(1, a.took ?? 0) * Math.PI) : 0;
    turnTo(a, a.x + Math.sin(up + lean), a.z + Math.cos(up + lean), dt * 2.6);
    gaits(a, dt, v);
  }
  g.state = others.some((a) => a.acts === 'flee') ? 'flee' : 'swim';
}
/** Its tail goes by the water it swims through, not by the ground it covers. */
const gaits = (a: Agent, dt: number, current = 0): void => { const v = Math.hypot(a.vx, a.vz) + current; a.phase += dt * (3 + v * 5); a.amp = Math.min(1, 0.25 + v / 3); };
