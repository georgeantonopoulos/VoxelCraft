import type { GroupKind, WildlifeWorld } from './wildlifeSim';

/**
 * What the hour does to animals. Hardly one of them lives by day as people do: they are about at dawn and dusk, lie up
 * in cover while the sun is high, and some have the night to themselves. One table; a kind that is not in it is about
 * at all hours. Pure.
 */
/** Dawn, day, dusk, night. */
type Hours = readonly [number, number, number, number];

/** How awake (0..1): it says how long they feed before they lie down, for how long, and whether the dark sends them under the trees. */
export const AWAKE: Partial<Record<GroupKind, Hours>> = {
  deer: [1, 0.35, 1, 0.45], hare: [0.8, 0.2, 1, 1], boar: [0.8, 0.05, 1, 0.85], fox: [1, 0.25, 1, 0.85], wolf: [0.9, 0.3, 1, 1], owl: [0.7, 0, 1, 1],
};
/** Where they feed: out in the open (1) or within the wood (-1). */
const OPEN: Partial<Record<GroupKind, Hours>> = { deer: [1, -0.6, 1, 0.2], boar: [-0.2, -1, 0.3, 0.8] };

const ramp = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How much of the hour is half-light, and how much night, by the height of the sun (-1..1); the rest is day. */
export const lightOf = (sun: number): { half: number; night: number } => {
  const up = ramp(-0.17, -0.05, sun);
  return { half: up * (1 - ramp(0.2, 0.4, sun)), night: 1 - up };
};
const at = (h: Hours, world: WildlifeWorld): number | undefined => {
  const c = world.conditions;
  if (c?.sun === undefined) return undefined;
  const { half, night } = lightOf(c.sun);
  return h[c.rising ? 0 : 2] * half + h[3] * night + h[1] * (1 - half - night);
};

/** How awake this kind is now. Where nobody says what hour it is: neither one nor the other. */
export const awake = (kind: GroupKind, world: WildlifeWorld): number => { const h = AWAKE[kind]; return h ? at(h, world) ?? 0.5 : 0.5; };
/** How much longer than usual they feed before they lie down, and how much longer they lie. */
export const feedsFor = (kind: GroupKind, world: WildlifeWorld): number => 4 ** (2 * awake(kind, world) - 1);
export const liesFor = (kind: GroupKind, world: WildlifeWorld): number => 6 ** (1 - 2 * awake(kind, world));
/** The night belongs to these: the dark does not send them to rest. */
export const nightly = (kind?: GroupKind): boolean => !!kind && (AWAKE[kind]?.[3] ?? 0) > 0.8;
/** Has the night come that sends them under the trees? The half-light is not it yet. Undefined for who has no hours here, or where nobody says what hour it is. */
export const bedtime = (kind: GroupKind | undefined, world: WildlifeWorld): boolean | undefined => {
  if (nightly(kind)) return false;
  const sun = world.conditions?.sun;
  return kind && AWAKE[kind] && sun !== undefined ? lightOf(sun).night > 0.6 : undefined;
};
/** How much a place is worth to feed in at this hour, `wooded` as it is (0..1). */
export const hourly = (kind: GroupKind, wooded: number, world: WildlifeWorld): number => { const h = OPEN[kind]; return h ? 1 + 0.75 * (at(h, world) ?? 0) * (1 - 2 * wooded) : 1; };
/** Out in the open at an hour when one sees them there. */
export const steppedOut = (kind: GroupKind, wooded: number, world: WildlifeWorld): boolean => {
  const h = OPEN[kind], c = world.conditions;
  if (!h || c?.sun === undefined || wooded > 0.15) return false;
  const { half, night } = lightOf(c.sun);
  return kind === 'boar' ? night > 0.6 : half > 0.6;
};
