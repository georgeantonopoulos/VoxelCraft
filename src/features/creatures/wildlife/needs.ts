import { isFree } from './going';
import { bedtime, hourly } from './hours';
import { layRound, nextOnRound, type Round } from './round';
import { lookUp, WAYS } from './ways';
import type { Group, GroupKind, PlayerInfo, WildlifeWorld } from './wildlifeSim';

/**
 * Why animals go where they go. Each herd gets thirsty and looks for food and
 * cover; `nextPlace` turns that into the place it walks to next, and
 * `spreadAlarm` lets one animal's fright warn the others. Pure, like the rest
 * of the behaviour.
 */

export type Aim = 'eat' | 'drink' | 'shelter' | 'haven' | 'round';

export interface Needs {
  /** 0 has just drunk .. 1 must drink. */
  thirst: number;
  aim: Aim;
  /** Drinking: the wet spot they face. */
  water?: { x: number; z: number };
  /** The round it goes. */
  round?: Round;
  /** Walks to water in vain, one after another, and seconds until they try again. */
  vain?: number; shut?: number;
  /** The search for water: from where, how far it has looked, and what it found. */
  search?: { x: number; z: number; turn: number; r: number; bank: Omit<Place, 'aim'> | null };
}

export interface Place { x: number; z: number; aim: Aim; water?: { x: number; z: number } }

type Rand = () => number;

export const NEEDS = {
  /** Seconds from a drink to the next thirst. */
  thirstEvery: 260,
  /** They set out for water from here on. */
  thirsty: 0.6,
  /** Seconds they do without, once there has proved to be no way to the water. */
  shut: 150,
  /** How far they know of water, and of trees to stand under (metres). */
  waterReach: 90, coverReach: 45,
  /** Rain that sends them under the trees, and light under which they settle for the night. */
  rain: 0.3, dusk: 0.12,
  /** A fright is noticed this far (metres). */
  alarmReach: 38,
  /** Healed land draws them from this far beyond its edge (metres). On its grass they let a quiet walker come nearer: this share of the usual distance, up to this pace (m/s; a walk is 5, a run 8). The trust grows over the first metres inside the edge. */
  havenReach: 110, trust: 0.5, quiet: 6.5, trustFade: 8,
  /** Birds leave the player only for healed land whose middle is this near to them (metres): further, and they would fly out of the world. */
  flockKeeps: 80,
};

/** How near they let someone come here, as a share of the usual: healed land makes them trusting, and so does a soft step, but never of one who runs. */
export const wariness = (x: number, z: number, player: PlayerInfo, world: WildlifeWorld): number => {
  if (player.beast || (player.speed ?? 0) > NEEDS.quiet) return 1;
  const h = world.haven?.(x, z, 0);
  return (player.softly ?? 1) * (h ? 1 - (1 - NEEDS.trust) * Math.min(1, Math.max(0, h.reach - Math.hypot(x - h.x, z - h.z)) / NEEDS.trustFade) : 1);
};

export const newNeeds = (rand: Rand): Needs => ({ thirst: rand(), aim: 'eat' });

/** A way down to the water at this distance: where to stop on the bank, and the wet spot beyond. */
const bankAt = (x: number, z: number, r: number, turn: number, world: WildlifeWorld): Omit<Place, 'aim'> | null => {
  const rays = 16;
  for (let k = 0; k < rays; k++) {
    const a = turn + (k / rays) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const surface = world.waterAt(x + c * r, z + s * r);
    if (surface === null) continue;
    // Not down a cliff: the last metres to the water must be a walk.
    const back = Math.max(0, r - 6);
    if (world.groundAt(x + c * back, z + s * back) - Math.max(surface, world.groundAt(x + c * r, z + s * r)) > 4) continue;
    const stop = Math.max(0, r - 3.5);
    if (!isFree(world, x + c * stop, z + s * stop)) continue;
    return { x: x + c * stop, z: z + s * stop, water: { x: x + c * (r + 1.5), z: z + s * (r + 1.5) } };
  }
  return null;
};

/**
 * Look for the nearest water, one ring further out each call (all rings at once
 * cost a frame). What it finds, or that there is none, holds until they have moved on.
 */
export const seekWater = (needs: Needs, x: number, z: number, world: WildlifeWorld, rand: Rand): void => {
  let s = needs.search;
  if (!s || Math.hypot(s.x - x, s.z - z) > (s.bank ? 12 : 30)) s = needs.search = { x, z, turn: rand() * Math.PI * 2, r: 0, bank: null };
  if (s.bank || s.r >= NEEDS.waterReach) return;
  s.r += 4;
  // A brook as near as this ring is as good as a river.
  const brook = world.brook?.(s.x, s.z, s.r);
  if (brook) {
    const far = Math.hypot(s.x - brook.x, s.z - brook.z) || 1, stop = Math.min(3.5, far) / far;
    s.bank = { x: brook.x + (s.x - brook.x) * stop, z: brook.z + (s.z - brook.z) * stop, water: { x: brook.x, z: brook.z } };
    return;
  }
  s.bank = bankAt(s.x, s.z, s.r, s.turn, world);
};

/** Too thirsty to lie down. Where they have looked all round and there is no water, or no way to it, thirst keeps nobody on its feet. */
export const parched = (needs: Needs, from = 0.9): boolean => needs.thirst > from && !needs.shut && !(needs.search && !needs.search.bank && needs.search.r >= NEEDS.waterReach);

/** Should they stay under the trees now? (To some the night is the day: `hours.ts`.) */
export const wantsCover = (world: WildlifeWorld, kind?: GroupKind): boolean => {
  const c = world.conditions;
  return !!c && (c.rain > NEEDS.rain || (bedtime(kind, world) ?? c.daylight < NEEDS.dusk));
};

/** A walk there on dry land, up and down no cliff. (What stands in the way is gone round.) */
export const dryWay = (x: number, z: number, tx: number, tz: number, world: WildlifeWorld): boolean => {
  const d = Math.hypot(tx - x, tz - z);
  let h = world.groundAt(x, z);
  for (let r = 2.5; r < d + 2.5; r += 2.5) {
    const k = Math.min(1, r / d), px = x + (tx - x) * k, pz = z + (tz - z) * k, to = world.groundAt(px, pz);
    if (world.waterAt(px, pz) !== null || Math.abs(to - h) > 2.9) return false;
    h = to;
  }
  return true;
};

/** Where a herd at (x, z) goes next, keeping `berth` metres from the player. */
export const nextPlace = (kind: GroupKind, needs: Needs, x: number, z: number, berth: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): Place => {
  const free = (p: { x: number; z: number }) => Math.hypot(p.x - player.x, p.z - player.z) > berth;
  if (needs.thirst > NEEDS.thirsty) {
    const bank = needs.search?.bank;
    if (bank && free(bank)) return { ...bank, aim: 'drink' };
  }
  if (wantsCover(world, kind)) {
    const tree = world.cover?.(x, z, NEEDS.coverReach);
    if (tree && free(tree) && isFree(world, tree.x, tree.z, 0.35)) return { ...tree, aim: 'shelter' };
  }
  // Healed land within reach: they make for it, a leg at a time, round water and people.
  const haven = world.haven?.(x, z, NEEDS.havenReach);
  const inside = (p: { x: number; z: number }) => !haven || Math.hypot(p.x - haven.x, p.z - haven.z) < haven.reach * 0.85;
  if (haven && !inside({ x, z })) {
    const dx = haven.x - x, dz = haven.z - z, d = Math.hypot(dx, dz), straight = Math.atan2(dz, dx);
    for (let i = 0; i < 6; i++) {
      const a = straight + (rand() - 0.5) * (0.4 + i * 0.4), r = Math.min(26 + rand() * 8, d - haven.reach * 0.5), p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
      if (free(p) && isFree(world, p.x, p.z) && dryWay(x, z, p.x, p.z, world)) return { ...p, aim: 'haven' };
    }
  }
  // Those that have a round go on with it.
  const r = WAYS[kind].round;
  if (r && !haven) {
    const to = needs.round && nextOnRound(needs.round, r, x, z, free, world, dryWay);
    if (to) return { ...to, aim: 'round' };
    // (Down by the water there is often no straight way back: it feeds its way up, and goes on from there.)
    if (!needs.round || needs.round.vain > 4) needs.round = layRound(r, x, z, free, world, dryWay, rand) ?? undefined;
    const first = needs.round && !needs.round.vain && nextOnRound(needs.round, r, x, z, free, world, dryWay);
    if (first) return { ...first, aim: 'round' };
  }
  // The best of a few places a short walk away: food there, and nobody near.
  let best: Place = { x, z, aim: 'eat' }, most = -1;
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2, r = 10 + rand() * 18, p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
    if (!isFree(world, p.x, p.z)) continue;
    const good = world.habitat(kind, p.x, p.z) * (dryWay(x, z, p.x, p.z, world) ? 1 : 0.1) * (world.food?.(kind, p.x, p.z) ?? 1) * hourly(kind, world.wooded?.(p.x, p.z) ?? 0.5, world) * (free(p) ? 1 : 0.2) * (inside(p) ? 1 : 0.4) + rand() * 0.15;
    if (good > most) { most = good; best = { ...p, aim: 'eat' }; }
  }
  return best;
};

const LISTENS: Partial<Record<GroupKind, true>> = { bird: true, deer: true, hare: true, boar: true, fox: true };

/** Busy with its prey, a hunter hears nothing else (and may be in mid-leap). */
const HUNTING: Partial<Record<Group['state'], boolean>> = { stalk: true, hunt: true, pounce: true };

/** Already minding somebody in its own way. */
const SELF: Partial<Record<Group['state'], boolean>> = { press: true, stand: true, lookBack: true };

/** One group's fright (`alarm`, set by the behaviour) makes the others near it look up, or fly. */
export const spreadAlarm = (groups: Group[], rand: Rand): void => {
  for (const g of groups) {
    if (!g.alarm) continue;
    g.alarm = false;
    const [from] = g.members;
    for (const o of groups) {
      if (o === g || !LISTENS[o.kind]) continue;
      const [a] = o.members;
      const d = Math.hypot(a.x - from.x, a.z - from.z);
      if (d > NEEDS.alarmReach) continue;
      if (o.kind === 'bird') { if (o.state === 'ground') o.startled = true; }
      else if (o.state !== 'flee' && o.state !== 'charge' && o.state !== 'alert' && !HUNTING[o.state]) { if (!SELF[o.state]) lookUp(o, { x: from.x, y: from.y + 1, z: from.z }, 3 + rand() * 4, rand, d / 30); }
    }
  }
};
