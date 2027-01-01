import type { RigidBody, World } from '@dimforge/rapier3d-compat';
import { AGAINST_WATER, cutUp, floatStep, type Piece, type Water } from './buoyancy';
import { farGroundStep, type Density, type Touch } from './farGround';
import { canSkim, skim, SKIM } from '@features/water/skim';
import type { TerrainRuntime } from './TerrainRuntime';
import { CHUNK_SIZE_Y, ISO_LEVEL, MESH_Y_OFFSET } from '@/constants';

/** What the loose things need to know of the world. */
export interface Surroundings {
  /** The land there is solid to the physics: its body stands, complete. */
  solid: (x: number, z: number) => boolean;
  /** The land there is loaded, so its densities can be asked for. */
  known: (x: number, z: number) => boolean;
  density: Density;
  /** Trees and boulders are still being made solid: what lay on one must not be let go before it is there. */
  building?: () => boolean;
  water: (x: number, z: number) => Water;
  waterLevel: number;
  /** Near enough to the player for water to move things. */
  near: (x: number, z: number) => boolean;
  splash?: (at: { x: number; y: number; z: number }, fall: number, reach: number) => void;
  ripple?: (x: number, z: number) => void;
  /** It skipped off the water there, for the so-manieth time, moving so as it came in. */
  skipped?: (at: { x: number; y: number; z: number }, times: number, came: { x: number; y: number; z: number }) => void;
  /** It has skipped its last: so many times. 0: a stone that could have went straight in. */
  skimmed?: (times: number, speed: number) => void;
  /** Each step while it is in the water: how much of it (0..1), and half its size along its own sides. */
  stir?: (body: RigidBody, under: number, size: readonly [number, number, number]) => void;
  /** It fell out of the world. */
  lost?: (body: RigidBody) => void;
}

const ZERO = { x: 0, y: 0, z: 0 };

/** What the loaded land says. `known` and `density` must come from the same place: asked of two, a log was called known and stood over nothing. */
export const landOf = (runtime: Pick<TerrainRuntime, 'knows' | 'densityAtWorld'>, heightAt: (x: number, z: number) => number): Pick<Surroundings, 'known' | 'density'> => ({
  known: (x, z) => runtime.knows(x, z),
  // Over and under the grid there is only air; past the edge of what is loaded, the land as it will be made.
  density: (x, y, z) => runtime.densityAtWorld(x, y, z) ?? (runtime.knows(x, z) ? 0 : ISO_LEVEL + Math.max(-1, Math.min(1, (heightAt(x, z) - y) * 0.4))),
});

/** Puts a thing back on top of the land as it is now, digs and builds included; `made` is the height it was made with, for land that is not loaded. */
export const backOnTop = (body: RigidBody, runtime: Pick<TerrainRuntime, 'densityAtWorld'>, made: (x: number, z: number) => number): void => {
  const { x, z } = body.translation();
  let y = MESH_Y_OFFSET + CHUNK_SIZE_Y;
  while (y > MESH_Y_OFFSET && (runtime.densityAtWorld(x, y, z) ?? 0) <= ISO_LEVEL) y -= 0.5;
  body.setTranslation({ x, y: (y > MESH_Y_OFFSET ? y : made(x, z)) + 1, z }, true);
  body.setLinvel(ZERO, true); body.setAngvel(ZERO, true);
};

/** Nothing is under this (m). */
const BELOW_ALL = -60;

/**
 * Why a thing is held where it is:
 * `waits`  the land there is not loaded; until it is
 * `rests`  it lay still when its solid ground went (the player walked away), or was so when loaded; until the ground is back
 * `far`    it is in water too far off to be moved; until the player is nearer
 */
type Hold = 'waits' | 'rests' | 'far';

interface Loose {
  body: RigidBody;
  pieces: Piece[]; touches: Touch[]; reach: number;
  /** Half its size along its own three sides. */
  size: [number, number, number];
  under: number; stir: number;
  /** How long it has hardly moved (s). */
  still: number;
  /** How long it has been rolling slowly about its own length (s). */
  rolls: number;
  rested: boolean;
  /** How often it has skipped off the water in this throw, and how long ago the last was (s); -1: it has gone in. */
  skips: number; since: number;
  hold: Hold | null;
  /** How long it has been inside the ground (s). */
  buried: number;
  pose: { t: { x: number; y: number; z: number }; q: { x: number; y: number; z: number; w: number } } | null;
}

type Place = { x: number; y: number; z: number };

/** Under the surface by more than a thing lying on it can be. */
const isSunk = (t: Place, density: Density): boolean => [0, 0.15, 0.3].every((h) => density(t.x, t.y + h, t.z) > ISO_LEVEL);

/** The nearest open place round a sunken thing: the pit it was lost in, not the meadow above. */
const nearestOpen = (t: Place, density: Density): Place | null => {
  for (let r = 0.4; r <= 6; r += 0.2) for (let i = 0, n = Math.ceil(12 * r) + 6; i < n; i++) {
    const up = 1 - (i + 0.5) * 2 / n, out = Math.sqrt(1 - up * up), a = i * 2.399963;
    const p = { x: t.x + Math.cos(a) * out * r, y: t.y + up * r, z: t.z + Math.sin(a) * out * r };
    if ([0, 0.15, -0.15].every((h) => density(p.x, p.y + h, p.z) <= ISO_LEVEL)) return p;
  }
  return null;
};

/** A thin thing that rolls no faster than this (m/s) for so long (s) is held by what grows there, and lies still so much later. */
export const ROLL = { slow: 1.4, after: 0.7, stops: 0.7, thin: 0.12 } as const;
/** Does it roll about its own length, lying: a stick, never one that is tipping over, sliding or being thrown? */
const rollsAlong = (size: readonly number[], q: { x: number; y: number; z: number; w: number }, v: Place, w: Place): boolean => {
  const i = size.indexOf(Math.max(...size)), long = size[i];
  if (size.some((s, k) => k !== i && (s > ROLL.thin || s * 3 > long)) || Math.hypot(v.x, v.y, v.z) > ROLL.slow) return false;
  const { x, y, z, w: r } = q, axis = i === 0 ? [1 - 2 * (y * y + z * z), 2 * (x * y + z * r), 2 * (x * z - y * r)] : i === 1 ? [2 * (x * y - z * r), 1 - 2 * (x * x + z * z), 2 * (y * z + x * r)] : [2 * (x * z + y * r), 2 * (y * z - x * r), 1 - 2 * (x * x + y * y)];
  return Math.abs(axis[1]) < 0.5 && Math.abs(axis[0] * w.x + axis[1] * w.y + axis[2] * w.z) > 0.8 * Math.hypot(w.x, w.y, w.z);
};

/** Does it lie on something now: not in the air, nor just on its way over an edge? */
const liesOnSomething = (world: World, body: RigidBody): boolean => {
  let any = false;
  for (let i = 0; i < body.numColliders() && !any; i++) { const own = body.collider(i); world.contactPairsWith(own, (other) => { if (!any) world.contactPair(own, other, (m) => { any ||= m.numContacts() > 0 && Math.abs(m.normal().y) > 0.8; }); }); }
  return any;
};

const lay = (body: RigidBody) => { body.setLinvel(ZERO, false); body.setAngvel(ZERO, false); body.sleep(); };

/** The box round all its pieces, half of it. */
const extent = (pieces: readonly Piece[]): [number, number, number] =>
  (['x', 'y', 'z'] as const).map((side, i) => Math.max(...pieces.map((p) => Math.abs(p[side]) + p.half.reduce((n, h) => n + Math.abs(h[i]), 0)))) as [number, number, number];

const measure = (body: RigidBody): Loose | null => {
  const pieces = cutUp(body);
  if (!pieces.length) return null;
  const length = (h: number[]) => Math.hypot(...h);
  return {
    body, pieces, size: extent(pieces), under: 0, stir: 0, still: 0, rolls: 0, rested: false, skips: 0, since: 0, hold: null, buried: 0, pose: null,
    touches: pieces.map((p) => ({ x: p.x, y: p.y, z: p.z, share: p.share, size: Math.min(...p.half.map(length)) })),
    reach: Math.max(...pieces.map((p) => Math.hypot(p.x, p.y, p.z) + length(p.half[0]) + length(p.half[1]) + length(p.half[2]))),
  };
};

/** Everything loose in the world, stepped once before each step of the physics. */
export class LooseBodies {
  private readonly seen = new Map<number, Loose>();
  /** `luck`: the wave a skipping stone happens to meet, 0..1. */
  constructor(private readonly luck: () => number = Math.random) {}

  clear(): void { this.seen.clear(); }

  step(world: World, around: Surroundings): void {
    const dt = world.timestep, gravity = -world.gravity.y;
    world.bodies.forEach((body) => {
      if (!body.isDynamic() || !body.isEnabled()) return;
      const against = AGAINST_WATER[(body.userData as { type?: string } | undefined)?.type as keyof typeof AGAINST_WATER];
      if (against === undefined) return;
      let a = this.seen.get(body.handle);
      if (!a || a.body !== body) {
        const fresh = measure(body);
        if (!fresh) return;
        this.seen.set(body.handle, a = fresh);
        // Set down by a saved world: it lies where it lay.
        a.rested = Math.hypot(...Object.values(body.linvel())) < 0.05;
      }
      this.one(a, against, gravity, dt, around, world);
    });
    // Bodies that are gone (picked up, sawn) are forgotten.
    if (this.seen.size > 400) this.seen.forEach((a, handle) => { if (!a.body.isValid()) this.seen.delete(handle); });
  }

  private one(a: Loose, against: number, gravity: number, dt: number, around: Surroundings, world: World): void {
    const { body } = a, t = body.translation();
    const solid = around.solid(t.x, t.z), low = t.y - a.reach < around.waterLevel;
    const hold = this.why(a, against, t, solid, low, around);
    if (hold) {
      if (a.hold !== hold || !a.pose) a.pose = { t: { ...t }, q: { ...body.rotation() } };
      a.hold = hold;
      // Whatever nudged it (its ground being taken away does), it is where it was.
      if (!body.isSleeping()) { body.setTranslation(a.pose.t, false); body.setRotation(a.pose.q, false); lay(body); }
      return;
    }
    if (t.y < BELOW_ALL) { a.hold = a.pose = null; a.rested = false; a.still = 0; around.lost?.(body); return; }
    if (a.hold) { a.hold = a.pose = null; a.still = 0; body.wakeUp(); }

    // The land closed over it, or it slipped in while the land was being changed: out to the nearest open place.
    a.buried = around.known(t.x, t.z) && isSunk(t, around.density) ? a.buried + dt : 0;
    if (a.buried > 0.1) {
      const open = nearestOpen(t, around.density);
      // Nothing open anywhere near: left to the physics, and looked at again later.
      a.buried = open ? 0 : -5;
      if (open) {
        body.setTranslation(open, true);
        body.setLinvel(ZERO, true); body.setAngvel(ZERO, true);
        a.still = 0;
        return;
      }
    }

    const asleep = body.isSleeping();
    if (!asleep && !solid) farGroundStep(body, a.touches, dt, around.density);
    // Round things never quite stop on a slope: what hardly moves lies still.
    const v = body.linvel(), w = body.angvel(), turning = Math.hypot(w.x, w.y, w.z) * a.reach;
    // Near water it may lie on something that drifts: let be there.
    a.rolls = !asleep && solid && !low && rollsAlong(a.size, body.rotation(), v, w) ? a.rolls + dt : 0;
    // Over an edge it turns on in the air: there nothing holds it.
    if (a.rolls > ROLL.after && !liesOnSomething(world, body)) a.rolls = ROLL.after;
    if (a.rolls > ROLL.after) {
      const speed = Math.hypot(v.x, v.y, v.z), most = ROLL.slow * (1 - (a.rolls - ROLL.after) / ROLL.stops);
      if (most <= 0) { lay(body); a.rolls = a.still = 0; a.rested = true; return; }
      if (speed > most) { const k = most / speed; body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true); body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true); }
    }
    a.still = a.under === 0 && v.x * v.x + v.y * v.y + v.z * v.z + turning * turning < 0.05 ? a.still + dt : 0;
    if (a.still > 1.2 && !asleep) { lay(body); a.still = 0; }
    a.rested = body.isSleeping() || a.still > 0.3;

    // It came down on the far bank, or on something that floats.
    if (a.skips > 0 && (a.since += dt) > 2.5) { around.skimmed?.(a.skips, 0); a.skips = 0; }
    if (!low) { a.under = 0; if (a.skips < 0) a.skips = 0; return; }
    // On its way up again it is clear of the water, however low.
    if (a.skips > 0 && v.y > 0) { a.under = 0; return; }
    if (a.under === 0 && a.skips >= 0 && v.y < 0 && canSkim((body.userData as { type?: string } | undefined)?.type) && this.skips(a, t, v, dt, around)) return;
    // Lying still on the bed, or on the shore: leave it asleep.
    if (body.isSleeping() && (against > 1 || a.under < 0.05)) return;
    const under = floatStep(body, a.pieces, against, gravity, dt, around.water);
    if (a.under === 0 && under > 0 && v.y < -1) around.splash?.(t, -v.y, a.reach);
    a.under = under;
    if (under > 0) around.stir?.(body, under, a.size);
    // Moving through: a ring now and then.
    a.stir -= dt * Math.hypot(v.x, v.y * 2, v.z);
    if (under > 0 && under < 0.98 && a.stir < 0) { a.stir = 0.9; around.ripple?.(t.x, t.z); }
  }

  /** Does the water throw it back, or has it not reached it yet? Either way the water has no hold on it. */
  private skips(a: Loose, t: Place, v: Place, dt: number, around: Surroundings): boolean {
    const { surface } = around.water(t.x, t.z), low = Math.max(...a.size);
    if (surface === null) return false;
    if (t.y - low > surface) return true;
    // Only what came down through it: a diver's stone, or one in a dry cave under a lake, is below it all along.
    if (t.y - v.y * dt < surface) return false;
    const shallow = around.density(t.x, surface - SKIM.depth, t.z) > ISO_LEVEL, off = shallow ? null : skim(v, this.luck());
    if (!off) { if (a.skips || !shallow) around.skimmed?.(a.skips, Math.hypot(v.x, v.z)); a.skips = -1; return false; }
    a.body.setTranslation({ x: t.x, y: surface + low, z: t.z }, true);
    a.body.setLinvel(off, true); a.body.setAngvel({ x: 0, y: SKIM.spin, z: 0 }, true);
    a.skips++; a.since = 0;
    around.skipped?.({ x: t.x, y: surface, z: t.z }, a.skips, v);
    return true;
  }

  private why(a: Loose, against: number, t: { x: number; y: number; z: number }, solid: boolean, low: boolean, around: Surroundings): Hold | null {
    // Its ground is back, but what it lay on may not be. Only what was held already: a load just set down on solid ground falls at once.
    if (solid) return a.rested && (a.hold === 'rests' || a.hold === 'waits') && around.building?.() ? 'rests' : null;
    if (!around.known(t.x, t.z)) return 'waits';
    const wet = low && around.water(t.x, t.z).surface !== null;
    if (wet && !around.near(t.x, t.z)) return 'far';
    // What should be floating is never at rest down there.
    if (a.hold === 'rests' || (a.rested && !(wet && against < 1))) return 'rests';
    return null;
  }
}
