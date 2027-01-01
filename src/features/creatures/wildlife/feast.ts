/**
 * Food laid out for small birds: berries on a table, a shelf, a log, or on the ground. A flock that has seen them
 * comes down when nobody stands too near, and picks at them until they are gone. Each time it is easier with whoever
 * laid them: they let one come nearer. Pure, like the rest of the behaviour.
 */
import type { Group, PlayerInfo, WildlifeWorld } from './wildlifeSim';

export interface Feast { id: string; x: number; y: number; z: number; /** Places to stand round it, on whatever it lies on. */ seats: readonly { x: number; y: number; z: number }[] }

export const FEAST = {
  /** How far off a flock sees it (m), and how often it looks (s). */
  sees: 75, looks: 2,
  /** Seconds of pecking in a handful, all birds together. */
  handful: 34,
  /** How near one may stand the first time (m), how much nearer after each meal, and never nearer than this. */
  first: 7, eases: 0.7, least: 2.2,
  /** Seconds until a flock that has eaten looks for more, and one that was chased off dares again. */
  full: 80, shy: 25,
} as const;

/** How near somebody may come to birds that eat here, after so many meals. */
export const nerveOf = (meals: number): number => Math.max(FEAST.least, FEAST.first - meals * FEAST.eases);

/** They are done with it, or it is no longer what they came down to: nobody pecks at a bare table. */
export const leave = (g: Group, inSeconds: number): void => {
  g.feast = undefined;
  let there = false;
  for (const a of g.members) if (a.spot?.feast) { a.spot.feast.gone = true; there = true; }
  if (there && (g.state === 'ground' || g.state === 'landing')) g.timer = Math.min(g.timer, inSeconds);
};

/** The flock has something laid out in mind, or finds it: is it still worth going there? `near`: how close somebody may be to it. */
export const minds = (g: Group, dt: number, at: { x: number; z: number }, player: PlayerInfo, near: number, world: WildlifeWorld): void => {
  if (g.full !== undefined && (g.full -= dt) <= 0) g.full = undefined;
  const was = g.feast;
  if (!world.feast || g.called || g.hides) { if (was) leave(g, 1); return; }
  g.peeks = (g.peeks ?? 0) - dt;
  if (g.peeks > 0) return;
  g.peeks = was ? 0.5 : FEAST.looks;
  const c = world.conditions, dark = !!c && (c.daylight < 0.3 || c.rain > 0.3);
  const f = g.full || dark ? null : world.feast(at.x, at.z, FEAST.sees, g, was?.id);
  const shy = !!f && Math.hypot(player.x - f.x, player.z - f.z) <= near + (was ? 0 : 1);
  // Moved, or somebody has cleared it away.
  const same = !!f && !shy && (!was || Math.hypot(was.x - f.x, was.y - f.y, was.z - f.z) < 0.12);
  if (same) {
    g.feast = f;
    // Up from where they sit, or at once out of the air.
    if (!was && (g.state === 'ground' || g.state === 'fly')) g.timer = 0;
  } else if (was) { leave(g, 1); g.full ??= shy ? FEAST.shy : FEAST.looks * 2; }
};
