/**
 * Animals that come to trust somebody.
 *
 * Whoever holds out what an animal likes and keeps still is looked at, thought
 * about, and in the end come up to: a few steps, a stop, a long look, a few steps
 * more. It stretches its neck, takes the food and steps back. The next time it
 * thinks for less long. After a few meals it is a friend: it has a name, comes
 * along when it is asked to by a hand on its neck, and stays when it is asked again.
 * It never needs anything and never dies.
 *
 * Pure, like the rest of the behaviour. One animal is taken out of its herd into a
 * `Group` of its own that has a `bond`; `updateBond` then lives in place of its kind's rules.
 */
import { hasFamily } from './young';
import { ItemType } from '@/types';
import type { Ridden } from '@features/riding/riding';
import type { Agent, Group, GroupKind, PlayerInfo, WildlifeWorld } from './wildlifeSim';
import { takeFlight } from './wildlifeSim';
import { dryWay } from './needs';
import { gaveUp, isFree, move, moverOf, wayFrom, type Wish } from './going';
import { lying } from './ways';

type Rand = () => number;
interface Spot { x: number; z: number }

export type Tame = 'deer' | 'hare' | 'boar' | 'fox' | 'wolf';
interface Trust {
  /** What it cannot resist, best first. */
  likes: readonly ItemType[];
  /** Meals until it is a friend. */
  meals: number;
  /** From how far it notices food in a quiet hand (m). */
  notices: number;
  /** Where its middle stands when it eats from a hand (m from the player). */
  reach: number;
  /** How long it thinks between steps the first time (s), and how many metres it comes at a go. */
  thinks: readonly [number, number]; steps: readonly [number, number];
  /** Pace when it is wary, beside a friend, and flat out (m/s). */
  walk: number; along: number; run: number;
  /** How near a friend keeps, and from how far it comes after (m). */
  near: number; far: number;
  /** How far it bends its neck down to a hand (0..1): the small ones look up to it instead. */
  bends: number;
  /** Up on its hind legs for the food. */
  stands?: boolean;
  /** Sits like a dog, or feeds, when there is nothing to do. */
  idles: 'sits' | 'grazes';
  /** Runs after a stick that is thrown, and brings it back. */
  fetches?: boolean;
}

export const TRUST: Record<Tame, Trust> = {
  deer: { likes: [ItemType.BERRIES], meals: 3, notices: 26, reach: 1.62, thinks: [1.4, 3.4], steps: [2.2, 4.5], walk: 0.95, along: 2.4, run: 9, near: 3.4, far: 7.5, bends: 1, idles: 'grazes' },
  hare: { likes: [ItemType.BERRIES], meals: 2, notices: 16, reach: 1.02, thinks: [0.9, 2.6], steps: [0.8, 2], walk: 1.1, along: 2.6, run: 9.5, near: 2.2, far: 5, bends: 0, stands: true, idles: 'grazes' },
  boar: { likes: [ItemType.BERRIES, ItemType.SKEWER], meals: 3, notices: 22, reach: 1.42, thinks: [0.8, 2], steps: [2.5, 5], walk: 0.9, along: 2.2, run: 7.5, near: 3, far: 7, bends: 0, idles: 'grazes' },
  fox: { likes: [ItemType.ROAST, ItemType.SKEWER], meals: 3, notices: 28, reach: 1.22, thinks: [1.6, 4], steps: [1.8, 4], walk: 1.0, along: 2.6, run: 9.2, near: 2.6, far: 7, bends: 0, idles: 'sits', fetches: true },
  wolf: { likes: [ItemType.ROAST, ItemType.SKEWER], meals: 5, notices: 40, reach: 1.5, thinks: [2.2, 5], steps: [3, 6], walk: 1.1, along: 2.8, run: 9.8, near: 3, far: 8, bends: 0.1, idles: 'sits', fetches: true },
};
export const isTame = (kind: GroupKind): kind is Tame => kind in TRUST;

export const BOND = {
  /** Slower than this is standing quietly; faster than `starts` close by and a stranger starts back; faster than `runs` and it is gone (m/s). */
  quiet: 1.6, starts: 2.6, runs: 6.5, close: 9,
  /** Seconds of quiet before anyone dares. */
  patience: 1.6,
  /** It smells what is held out for so long before it takes it, and chews for so long (s). */
  smells: 1.1, chews: 3.2,
  /** A hand further up or down than this is on another floor (m). */
  level: 1.6,
  /** Hand on its neck: from how near, and how long it leans into it (m, s). */
  stroke: 2.7, leans: 2.6,
  /** A friend this far off that nobody sees is let catch up (m); it comes when it is called from this far (m). */
  lost: 55, hears: 140,
  /** Standing still for so long, somebody has settled: it sits or lies down too (s). */
  settles: 14,
  /** Beside a fire they settle sooner (s), if it is this near to them, or to where the animal lives (m); it lies this far from it, and asks again after so long (s). */
  warms: { still: 5, near: 5.5, home: 14, off: 1.25, again: 40 },
  /** A stick is seen flying from this far (m); it is looked for, and carried, no longer than so (s), and takes a moment to pick up and to lay down (s); higher over the ground than `high` nobody gets at it (m). */
  fetch: { sees: 18, looks: 25, brings: 120, bends: 0.55, high: 0.9 },
};

/** The stick somebody has thrown. */
export interface Toy extends Spot {
  y: number;
  /** It lies still. */
  rests: boolean;
  /** It still rolls, but no faster than a snap of the jaws. */
  slow?: boolean;
  /** It has been seen that there is a way to it. */
  known?: boolean;
  /** Whose it is to bring, and whether they have it in the mouth. */
  who?: string; held: boolean;
  takes(): void;
  drops(at: Spot & { y: number; yaw: number }): void;
}

/** What an animal is told about whoever it trusts, or might. */
export interface Company {
  player: PlayerInfo;
  /** What the hand holds out, if it can be eaten; null with a closed or full hand. */
  hand: ItemType | null;
  /** Seconds they have been standing quietly. */
  still: number;
  /** Where the one that carries them is, if any does. */
  ridden?: Ridden | null;
  /** A fox or a wolf that is nobody's friend, close enough to mind. */
  danger?: Spot | null;
  toy?: Toy | null;
  /** It takes what is held out. False: too late, it is gone. */
  takes(item: ItemType): boolean;
}

export type BondMood = 'thinks' | 'comes' | 'smells' | 'chews' | 'starts' | 'about' | 'along' | 'leans' | 'called' | 'shows' | 'fetches' | 'ridden';
export interface Bond {
  /** Its own for good, once it has eaten. */
  id: string;
  meals: number;
  /** Friends have one. */
  name?: string;
  follows: boolean;
  /** Where it lives when it does not come along. */
  home: Spot;
  mood: BondMood;
  /** Seconds left of the mood, and until it gives up on whoever holds the food. */
  t: number; left: number;
  /** Where it is going in small. */
  to?: Spot;
  /** What it shows has to be dug out first, for so many seconds more. */
  digs?: number;
  /** The herd it came out of. */
  herd?: Group;
  /** Told once to whoever looks after it, then cleared: it has eaten, become a friend, been stroked, seen something. */
  news?: 'came' | 'ate' | 'friend' | 'dug' | 'warm' | 'brought';
  /** Seconds its head has been down to pick the stick up, or to lay it down. */
  bends?: number;
  /** Metres it comes at this go. */
  leg?: number;
  /** The fire it lies down by, and its place there; seconds until it looks for one again. */
  by?: Spot & { fire: Spot }; cools?: number;
  /** Seconds it still lies there. */
  rest?: number;
  /** A few steps to another place, for no reason. */
  goal?: Spot;
}

export const isFriend = (b: Bond | undefined): boolean => !!b?.name;
/** Too far off to be kept alive (m)? Never the one that carries somebody: a rider may be set down elsewhere before it is drawn under them. */
export const farOff = (b: Bond, metres: number): boolean => b.mood !== 'ridden' && metres > 135;
/** What it likes of what there is. */
export const likes = (kind: GroupKind, item: ItemType | null): boolean => !!item && isTame(kind) && TRUST[kind].likes.includes(item);

const NAMES = ['Bramble', 'Fern', 'Alder', 'Moss', 'Willow', 'Rowan', 'Hazel', 'Sorrel', 'Thistle', 'Juniper', 'Linden', 'Clover', 'Teasel', 'Nettle', 'Tansy', 'Burr', 'Yarrow', 'Birch', 'Acorn', 'Heather', 'Maple', 'Barley', 'Reed', 'Sedge', 'Lichen', 'Pebble', 'Ember', 'Dusk', 'Frost', 'Wren'];
/** A name nobody has yet. */
export const nameFor = (seed: number, taken: readonly string[]): string => {
  const from = Math.floor(seed * NAMES.length);
  for (let i = 0; i < NAMES.length; i++) { const n = NAMES[(from + i) % NAMES.length]; if (!taken.includes(n)) return n; }
  return `${NAMES[from]} ${taken.length}`;
};

const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);
const within = ([a, b]: readonly [number, number], rand: Rand): number => a + (b - a) * rand();
/** Too busy, or too frightened, to think of food. */
const ELSEWHERE = new Set<Group['state']>(['flee', 'charge', 'hunt', 'stalk', 'pounce', 'lookBack']);
/** The grass a head is lowered into, or the hand: how high that is over its feet (m). */
const HAND = 0.95;

/** Who of all these, if anyone, takes an interest now. The nearest that can walk here. */
export const whoComes = (groups: readonly Group[], c: Company, world: WildlifeWorld): { g: Group; a: Agent } | null => {
  if (c.still <= BOND.patience) return null;
  let best: { g: Group; a: Agent } | null = null, near = Infinity;
  for (const g of groups) {
    if (!isTame(g.kind) || g.bond && (g.bond.mood !== 'about' || isFriend(g.bond)) || ELSEWHERE.has(g.state) || !likes(g.kind, c.hand)) continue;
    const T = TRUST[g.kind];
    for (const a of g.members) {
      const d = apart(a, c.player);
      if (hasFamily(a, g)) continue;
      if (d < T.notices && d < near && Math.abs(a.y - c.player.y) < 7) { near = d; best = { g, a }; }
    }
  }
  if (!best) return null;
  return dryWay(best.a.x, best.a.z, c.player.x, c.player.z, world) ? best : null;
};

/** It leaves the others standing and turns to look. Returns its own group (the same one, if it was alone). */
export const callOut = (g: Group, a: Agent, id: string): Group => {
  a.acts = undefined; a.lag = a.wait = 0; a.habit = undefined; a.trunk = undefined; a.head = 0; a.watch = undefined;
  const fresh: Bond = { id, meals: 0, follows: false, home: { x: a.x, z: a.z }, mood: 'thinks', t: 2.2, left: 70, news: 'came' };
  if (g.bond) { Object.assign(g.bond, { mood: 'thinks', t: 1, left: 70, to: undefined }); return g; }
  if (g.members.length === 1) { g.bond = fresh; g.state = 'alert'; return g; }
  g.members = g.members.filter((m) => m !== a);
  return { kind: g.kind, state: 'alert', timer: 5, tx: a.x, ty: a.y, tz: a.z, members: [a], bond: { ...fresh, herd: g } };
};

/** It does not dare after all. A stranger goes back to its own kind. */
const loses = (g: Group, groups: Group[]): Group => {
  const b = g.bond!;
  if (b.meals > 0) { b.mood = isFriend(b) && b.follows ? 'along' : 'about'; b.t = 6; b.to = undefined; b.home = { x: g.members[0].x, z: g.members[0].z }; g.state = 'graze'; return g; }
  g.bond = undefined; g.state = 'graze'; g.timer = 4;
  const [a] = g.members;
  a.gaze = undefined; a.stretch = undefined; a.stand = undefined; a.watch = undefined;
  if (b.herd && groups.includes(b.herd) && b.herd.members.length && apart(b.herd.members[0], a) < 40) { b.herd.members.push(a); g.members = []; return b.herd; }
  return g;
};

/** A hand on its neck: it leans into it, and from then on comes along, or stays. */
export const stroke = (g: Group): boolean => {
  const b = g.bond;
  if (!b || !isFriend(b) || b.mood === 'leans') return false;
  b.mood = 'leans'; b.t = BOND.leans; b.follows = !b.follows; b.to = b.goal = undefined;
  b.home = { x: g.members[0].x, z: g.members[0].z };
  return true;
};
/** Somebody blew the whistle: friends come from far, whether they were told to stay or not. */
export const hearsFriend = (g: Group, from: Spot): boolean => {
  const b = g.bond;
  if (!b || !isFriend(b) || b.mood === 'ridden' || apart(g.members[0], from) > BOND.hears) return false;
  b.mood = 'called'; b.t = 40; b.to = b.goal = undefined;
  return true;
};

/** It has found something and goes there; it stays by it until somebody comes to look. `dig`: it is still in the ground. */
export const shows = (g: Group, at: Spot, dig = false): boolean => {
  const b = g.bond;
  if (!b || !isFriend(b) || b.mood !== 'along' || b.to || b.by) return false; // nobody leaves a warm fire to look for feathers
  b.mood = 'shows'; b.t = 45; b.to = { ...at }; b.goal = b.rest = undefined; b.digs = dig ? 3.5 : undefined;
  return true;
};

/** Somebody has thrown a stick: up, and after it. */
export const chases = (g: Group, toy: Spot): boolean => {
  const b = g.bond;
  if (!b || !isTame(g.kind) || !TRUST[g.kind].fetches || !isFriend(b) || b.mood !== 'along' || apart(g.members[0], toy) > BOND.fetch.sees) return false;
  b.mood = 'fetches'; b.t = BOND.fetch.looks; b.to = b.goal = b.rest = b.by = b.bends = undefined;
  return true;
};

/** Is there a way to where it lies, for these legs: not up on a roof, over a river or out in the water? */
const canFetch = (g: Group, a: Agent, toy: Toy, world: WildlifeWorld): boolean => {
  if (toy.y - world.groundAt(toy.x, toy.z) > BOND.fetch.high) return false;
  if (toy.known) return true;
  const wade = moverOf(g.kind).wade ?? Infinity, d = apart(a, toy);
  for (let r = 0; r < d + 1; r++) { const k = Math.min(1, r / Math.max(1, d)); if ((world.depthAt?.(a.x + (toy.x - a.x) * k, a.z + (toy.z - a.z) * k) ?? 0) > wade) return false; }
  return toy.known = dryWay(a.x, a.z, toy.x, toy.z, world);
};

const go = (g: Group, a: Agent, to: Spot, far: number, speed: number, dt: number, world: WildlifeWorld, more: Partial<Wish> = {}): void =>
  move(a, moverOf(g.kind), { way: Math.atan2(to.x - a.x, to.z - a.z), far, speed: far > 0.06 ? speed : 0, settles: true, close: true, ...more }, dt, world);
const standAndFace = (g: Group, a: Agent, at: Spot, dt: number, world: WildlifeWorld): void =>
  move(a, moverOf(g.kind), { way: Math.atan2(at.x - a.x, at.z - a.z), speed: 0, face: true, close: true }, dt, world);

/** One moment of an animal with somebody on its mind. `groups`: everyone, for the way back to its herd. */
export function updateBond(g: Group, dt: number, c: Company, world: WildlifeWorld, rand: Rand, groups: Group[]): void {
  const b = g.bond!, [a] = g.members, T = TRUST[g.kind as Tame], { player } = c, speed = player.speed ?? 0;
  const d = apart(a, player), friend = isFriend(b), trust = Math.min(1, b.meals / T.meals);
  b.t -= dt; g.timer = 9;
  a.led = true;
  a.gaze = undefined; a.stand = undefined; a.stretch = undefined;
  const wants = likes(g.kind, c.hand), level = Math.abs(a.y - player.y) < BOND.level;
  const eyes = { x: player.x, y: player.y + 0.6, z: player.z };
  const watches = () => { a.gaze = eyes; };

  // Somebody who comes on fast is nobody to eat with.
  if (!friend && b.mood !== 'about' && b.mood !== 'starts') {
    if (speed > BOND.runs && d < BOND.close * 1.6) { if (b.meals) { b.mood = 'starts'; b.t = 3.5; b.to = undefined; } else takeFlight(loses(g, groups), player, rand, world); return; }
    if (speed > BOND.starts && d < BOND.close * (1 - 0.6 * trust)) { b.mood = 'starts'; b.t = 1.1 + rand() * 0.6; b.to = undefined; }
  }

  // Up from where it lay before anything else.
  const lies = (b.mood === 'along' || b.mood === 'about') && (b.rest ?? 0) > 0;
  if (b.mood !== 'ridden' && lying(a, lies, dt, false, T.idles === 'sits' ? 2.2 : 3.2) && !lies) { g.state = 'lie'; a.head = 0; watches(); standAndFace(g, a, { x: a.x + Math.sin(a.yaw), z: a.z + Math.cos(a.yaw) }, dt, world); return; }

  if (b.mood === 'ridden') {
    const r = c.ridden;
    a.habit = a.trunk = a.watch = a.chews = a.down = undefined; a.head = r ? 0.16 : 0;
    // How fast it turns is read off the way it goes: the turn it was in when its rider got on stayed, and it leaned and looked aside all the way.
    a.turnRate = undefined;
    if (!r) { b.mood = 'about'; b.t = 4; b.home = { x: a.x, z: a.z }; a.air = undefined; a.vy = 0; a.vx = a.vz = 0; a.going = undefined; if (b.follows) b.mood = 'along'; return; }
    g.state = 'walk';
    // Told of the frame before: what the rider does in this one is still to come, and without it the animal trails behind.
    const up = r.air > 0.02 ? r.air + r.vy * dt : 0;
    a.x = r.x + r.vx * dt; a.z = r.z + r.vz * dt; a.y = r.y - r.air; a.air = up > 0.02 ? up : undefined;
    a.gaze = { x: a.x + Math.sin(r.yaw) * 12, y: a.y + 0.6, z: a.z + Math.cos(r.yaw) * 12 }; a.yaw = r.yaw; a.vx = r.vx; a.vz = r.vz;
    return;
  }

  switch (b.mood) {
    case 'thinks': {
      g.state = 'alert'; a.head = 0; watches();
      b.left -= dt;
      if (!wants || b.left < 0) { if (b.t < 0 || b.left < 0) loses(g, groups); standAndFace(g, a, player, dt, world); return; }
      standAndFace(g, a, player, dt, world);
      if (b.t <= 0) { b.mood = 'comes'; const by = Math.min(within(T.steps, rand) * (1 + trust), Math.max(0, d - T.reach)); b.t = by / T.walk + 1; b.to = { x: a.x, z: a.z }; b.leg = by; }
      return;
    }
    case 'comes': {
      const far = d - T.reach;
      g.state = 'walk'; a.head = 0; watches(); b.left -= dt;
      if (!wants) { b.mood = 'thinks'; b.t = 2.5; return; }
      if (gaveUp(a) || far < 0.1 && !level) { b.left -= 20; b.mood = 'thinks'; b.t = 1; return; }
      go(g, a, player, Math.max(0, far), T.walk * (1 + 0.5 * trust) * (far < 2 ? 0.7 : 1), dt, world);
      if (far < 0.1) { b.mood = 'smells'; b.t = BOND.smells * (1.5 - 0.7 * trust); }
      // A few steps, and it thinks again: the nearer it is, the longer. One that knows you hardly stops.
      else if (b.t <= 0 || apart(a, b.to ?? a) > (b.leg ?? 3)) { b.mood = 'thinks'; b.t = within(T.thinks, rand) * (1 - 0.75 * trust) * (d < 6 ? 1.2 : 0.8); }
      return;
    }
    case 'smells': {
      g.state = 'alert';
      standAndFace(g, a, player, dt, world);
      if (!wants) { b.mood = 'thinks'; b.t = 2; return; }
      if (d > T.reach + 0.55 || !level) { b.mood = 'comes'; b.t = 3; b.leg = 3; b.to = { x: a.x, z: a.z }; return; }
      a.gaze = { x: player.x, y: a.y + HAND, z: player.z }; a.stretch = T.bends; if (T.stands) a.stand = 1;
      if (b.t > 0) return;
      if (!c.takes(c.hand!)) { b.mood = 'thinks'; b.t = 1; return; }
      b.meals++;
      b.home = { x: a.x, z: a.z };
      b.news = b.meals >= T.meals && !friend ? 'friend' : 'ate';
      b.mood = 'chews'; b.t = BOND.chews; b.left = 70;
      a.taken = (a.taken ?? 0) + 1;
      return;
    }
    case 'chews': {
      g.state = 'alert';
      standAndFace(g, a, player, dt, world);
      a.chews = true; a.watch = undefined;
      watches();
      if (b.t < 0) {
        a.chews = undefined; a.head = 0;
        if (friend) { b.mood = b.follows ? 'along' : 'about'; b.t = 1; } else if (likes(g.kind, c.hand)) { b.mood = 'thinks'; b.t = 1; } else { b.mood = 'about'; b.t = 5; }
      }
      return;
    }
    case 'starts': {
      // Back a few metres, and round again to look.
      g.state = 'flee'; a.head = 0; a.chews = undefined;
      if (!b.to) { const { way, far } = wayFrom(world, a.x, a.z, player, 7); b.to = { x: a.x + Math.sin(way) * Math.min(far, 7), z: a.z + Math.cos(way) * Math.min(far, 7) }; }
      const far = apart(a, b.to);
      if (b.t > 0 && far > 0.4) go(g, a, b.to, far, T.run * 0.5, dt, world, { quick: true, settles: true });
      else if (Math.hypot(a.vx, a.vz) > 0.1) go(g, a, b.to, 0, 0, dt, world);
      else { b.to = undefined; b.mood = 'thinks'; b.t = 2 + 2 * (1 - trust); b.left -= 12; }
      return;
    }
    case 'leans': {
      g.state = 'alert'; a.head = 0; a.chews = undefined; b.rest = undefined;
      standAndFace(g, a, player, dt, world);
      a.gaze = { x: player.x, y: a.y + HAND, z: player.z }; a.stretch = 0.75 * T.bends;
      if (a.habit) a.habit.t += dt; else if (T.idles === 'sits') a.habit = { what: 'greet', t: 0 };
      if (b.t < 0) { a.habit = undefined; b.mood = b.follows ? 'along' : 'about'; b.t = 3; }
      return;
    }
    case 'called': {
      const far = d - T.near;
      a.head = 0; b.rest = undefined;
      if (far > 0.3 && b.t > 0) { g.state = 'walk'; go(g, a, player, far, d > 14 ? T.run * 0.85 : T.along, dt, world, { quick: d > 14 }); if (gaveUp(a)) b.t -= 12; return; }
      g.state = 'alert'; watches(); standAndFace(g, a, player, dt, world);
      if (b.t > 3) b.t = 3; else if (b.t < 0) { b.mood = b.follows ? 'along' : 'about'; b.home = { x: a.x, z: a.z }; b.t = 2; }
      return;
    }
    case 'shows': {
      const at = b.to!, far = apart(a, at) - moverOf(g.kind).nose - 0.15;
      if (b.t < 0 || !b.digs && far < 0.6 && d < 3 || d > 40 || gaveUp(a)) { b.mood = 'along'; b.to = undefined; b.digs = undefined; a.head = 0; b.t = 3; return; }
      if (far > 0.12 && Math.hypot(a.vx, a.vz) + far > 0.2) { g.state = 'walk'; a.head = 0; go(g, a, at, far, T.along, dt, world); return; }
      standAndFace(g, a, at, dt, world);
      if (b.digs) { // snout in the soil
        g.state = 'graze'; a.head = 1;
        if ((b.digs -= dt) <= 0) { b.digs = undefined; b.news = 'dug'; b.t = 45; }
        return;
      }
      // There, and then to you: well?
      g.state = 'alert'; a.head = 0;
      if (T.idles === 'sits') a.down = 0.5;
      if (Math.sin(b.t * 1.7) > -0.3) watches(); else { a.gaze = { x: at.x, y: a.y, z: at.z }; }
      return;
    }
    case 'fetches': {
      const toy = c.toy, F = BOND.fetch, body = moverOf(g.kind);
      if (!toy || toy.who !== b.id || b.t < 0 || d > 45 || gaveUp(a) || !toy.held && toy.rests && !canFetch(g, a, toy, world)) {
        if (toy?.held && toy.who === b.id) toy.drops(a);
        a.bites = undefined; a.head = 0; b.bends = undefined; b.mood = 'along'; b.t = 3;
        return;
      }
      a.bites = toy.held || undefined;
      const to = toy.held ? player : toy, far = apart(a, to) - (toy.held ? T.reach + 0.25 : body.nose + 0.05);
      // Something solid stands beside it, or beside them: near enough is near enough.
      const held = (a.going?.rests ?? 0) > 0.4 && far < 2.2;
      if (far > (b.bends === undefined ? 0.12 : 1) && !held) {
        b.bends = undefined; a.head = 0; g.state = 'walk';
        const pace = far < 2.5 ? Math.max(T.walk, far * 1.6) : toy.held ? Math.max(T.run * 0.5, Math.min(T.run, speed * 1.3)) : T.run * 0.85;
        if (toy.held) watches(); else a.gaze = { x: toy.x, y: toy.y, z: toy.z };
        go(g, a, to, far, pace, dt, world, { quick: pace > 4, settles: far < 2.2 });
        return;
      }
      const rests = a.going?.rests;
      standAndFace(g, a, to, dt, world);
      if (held && a.going) a.going.rests = rests;
      g.state = 'alert'; a.head = 0;
      if (!toy.held && !toy.rests && !(toy.slow && canFetch(g, a, toy, world))) { b.bends = undefined; a.gaze = { x: toy.x, y: toy.y, z: toy.z }; return; }
      g.state = 'graze'; a.head = 1;
      if ((b.bends = (b.bends ?? 0) + dt) < F.bends) return;
      b.bends = undefined;
      if (!toy.held) { toy.takes(); a.bites = true; b.t = F.brings; return; }
      toy.drops({ x: a.x + Math.sin(a.yaw) * body.nose, y: world.groundAt(a.x + Math.sin(a.yaw) * body.nose, a.z + Math.cos(a.yaw) * body.nose), z: a.z + Math.cos(a.yaw) * body.nose, yaw: a.yaw });
      a.bites = undefined; a.head = 0; b.news = 'brought'; b.mood = 'along'; b.t = 5;
      return;
    }
    case 'along': {
      // Beside somebody it knows: near, but never in the way.
      const back = b.to !== undefined, wanted = d > (back ? T.near : T.far);
      if (wanted) {
        a.head = 0; a.habit = undefined; if (b.by) b.cools = BOND.warms.again; // its way there led too far from them
        b.rest = b.goal = b.by = undefined; a.watch = undefined;
        b.to = { x: player.x, z: player.z };
        // It falls in beside them, on its own side, and keeps their pace.
        const side = (a.seed > 0.5 ? 1 : -1) * T.near * 0.8, l = Math.max(0.1, d), at = { x: player.x + ((player.z - a.z) / l) * side, z: player.z - ((player.x - a.x) / l) * side };
        const pace = d > 16 ? T.run : Math.min(T.run, Math.max(T.along * (d > T.far ? 1.25 : 0.8), speed * (d > T.far ? 1.25 : 1)));
        g.state = 'walk';
        go(g, a, at, Math.max(0.2, d - T.near), pace, dt, world, { quick: pace > 4, shun: [player] });
        gaveUp(a); // nobody asks it to give up: it is let catch up when it is lost (`BOND.lost`)
        b.t = 2 + rand() * 3;
        return;
      }
      b.to = undefined;
      idle(g, a, b, T, dt, c, world, rand, player, groups);
      return;
    }
    default:
      if (!friend && speed > BOND.runs && d < 4.5) { b.mood = 'starts'; b.t = 1.5; b.left = 20; b.to = b.goal = b.rest = undefined; return; }
      // At home: about the place where it was last asked to stay.
      idle(g, a, b, T, dt, c, world, rand, b.home, groups);
  }
}

/** Does somebody lie there, or is on the way to? */
const taken = (g: Group, at: Spot, groups: readonly Group[]): boolean => {
  const body = moverOf(g.kind);
  return groups.some((o) => o !== g && o.members.some((m) => { const other = moverOf(o.kind), apiece = body.r + other.r + (body.nose + other.nose) * 0.55; return apart(m, at) < apiece || !!o.bond?.by && apart(o.bond.by, at) < apiece; }));
};
/** By the fire already, in a small room or with somebody in the way: it may as well lie where it is. */
const warmHere = (g: Group, a: Agent, fire: Spot, groups: readonly Group[]): boolean => { const d = apart(a, fire); return d > 0.9 && d < 2.6 && !taken(g, a, groups); };
/** A place to lie beside a fire: before its mouth if it has one, else on this side of it, and not on anybody's feet. */
const besideFire = (g: Group, a: Agent, fire: { x: number; y: number; z: number; front?: number }, player: PlayerInfo, world: WildlifeWorld, groups: readonly Group[], reach: number): Spot | null => {
  const body = moverOf(g.kind), off = BOND.warms.off + body.r + body.nose * 0.5 + (fire.front === undefined ? 0 : 0.35);
  let best: Spot | null = null, least = Infinity;
  // Close round it, and behind those who lie there already.
  for (const back of [0, 0.75, 1.5]) for (let k = -5; k <= 6; k++) {
    if (fire.front !== undefined && Math.abs(k) > 3) continue;
    const w = fire.front !== undefined ? fire.front + k * 0.33 : Math.atan2(a.x - fire.x, a.z - fire.z) + k * (Math.PI / 6);
    const x = fire.x + Math.sin(w) * (off + back), z = fire.z + Math.cos(w) * (off + back), cost = Math.hypot(x - a.x, z - a.z) * 0.4 + Math.abs(k) * 0.15 + back * 3 + (apart(player, { x, z }) < 1.1 + body.r ? 50 : 0);
    if (cost < least && apart(player, { x, z }) < reach && !taken(g, { x, z }, groups) && Math.abs(world.groundAt(x, z) - fire.y) < 1.6 && isFree(world, x, z, body.r + 0.12) && dryWay(a.x, a.z, x, z, world)) { least = cost; best = { x, z }; }
  }
  if (least < 50) return best;
  return Math.abs(a.y - fire.y) < 1.6 && warmHere(g, a, fire, groups) ? { x: a.x, z: a.z } : null;
};

/** Nothing to do but to be there: it feeds, sits, lies down when they have settled, and looks up now and then. */
function idle(g: Group, a: Agent, b: Bond, T: Trust, dt: number, c: Company, world: WildlifeWorld, rand: Rand, about: Spot, groups: readonly Group[]): void {
  const night = (world.conditions?.daylight ?? 1) < 0.2, wet = (world.conditions?.rain ?? 0) > 0.2, home = b.mood === 'about', W = BOND.warms;
  // Somebody sits by a fire, or it is dark or wet: what is better than to lie there?
  b.cools = Math.max(0, (b.cools ?? 0) - dt);
  const fire = (home ? night || wet : c.still > W.still) && isFriend(b) ? world.hearth?.(about.x, about.z, home ? W.home : Math.min(W.near, T.far - 2.2)) ?? null : null;
  if (b.by && (!fire || apart(b.by.fire, fire) > 0.5)) { b.by = undefined; b.rest = b.rest === undefined ? undefined : 0; }
  if (fire && !b.by && !b.cools && b.rest === undefined) { const at = besideFire(g, a, fire, c.player, world, groups, home ? Infinity : T.far - 0.8); if (at) { b.by = { ...at, fire: { x: fire.x, z: fire.z } }; b.goal = undefined; } else b.cools = W.again / 4; }
  const settled = !!b.by || (home ? night : c.still > BOND.settles), body = moverOf(g.kind), shun = [c.player];
  a.chews = undefined;
  if (settled && !b.by && b.rest === undefined && b.t < 0) b.rest = 30 + rand() * 40;
  if (b.rest !== undefined) {
    b.rest -= dt;
    if (!settled) b.rest = Math.min(b.rest, 0);
    if (b.rest <= 0) { b.rest = undefined; b.t = 4 + rand() * 4; }
    g.state = 'lie'; a.head = 0;
    move(a, body, { way: a.yaw, speed: 0, close: true, still: true }, dt, world);
    return;
  }
  if (b.by) {
    const far = apart(a, b.by);
    g.state = 'walk'; a.head = 0;
    // There, and round to face it; then down.
    if (far > 0.35) { b.t = 0; move(a, body, { way: Math.atan2(b.by.x - a.x, b.by.z - a.z), far, speed: Math.min(T.walk, 0.3 + far), settles: far < 0.8, close: true, shun }, dt, world); if (gaveUp(a) || (a.going?.rests ?? 0) > 3) { if (warmHere(g, a, b.by.fire, groups)) b.by = { x: a.x, z: a.z, fire: b.by.fire }; else { b.by = undefined; b.cools = W.again; b.t = 4; } } return; }
    const way = Math.atan2(b.by.fire.x - a.x, b.by.fire.z - a.z) + (a.seed > 0.5 ? 0.9 : -0.9), off = Math.abs(Math.atan2(Math.sin(way - a.yaw), Math.cos(way - a.yaw)));
    g.state = 'alert'; a.gaze = { x: b.by.fire.x, y: a.y + 0.3, z: b.by.fire.z };
    move(a, body, { way, speed: 0, face: true, close: true }, dt, world);
    if (off < 0.35 || b.t < -6) { b.rest = 70 + rand() * 80; b.news = 'warm'; }
    return;
  }
  const spot = b.goal;
  if (spot) {
    const far = apart(a, spot);
    g.state = 'walk'; a.head = 0;
    move(a, body, { way: Math.atan2(spot.x - a.x, spot.z - a.z), far, speed: far > 0.25 ? Math.min(T.walk, 0.3 + far) : 0, settles: true, close: true, shun }, dt, world);
    if (far < 0.3 || gaveUp(a) || (a.going?.rests ?? 0) > 0.4) { b.goal = undefined; b.t = 4 + rand() * 8; }
    return;
  }
  const looks = c.player && apart(a, c.player) < 7 && Math.sin(b.t * 0.9 + a.seed * 20) > 0.55;
  if (T.idles === 'grazes') {
    g.state = 'graze'; a.head = looks ? 0 : 1;
    if (!looks) world.graze?.(g.kind, a.x + Math.sin(a.yaw) * body.nose * 1.5, a.z + Math.cos(a.yaw) * body.nose * 1.5, dt);
  } else { g.state = 'graze'; a.head = 0; a.down = 0.5; }
  if (looks) a.gaze = { x: c.player.x, y: c.player.y + 0.6, z: c.player.z };
  // It smells a hunter long before anybody sees one.
  if (c.danger && T.idles === 'grazes') { g.state = 'alert'; a.head = 0; a.gaze = { x: c.danger.x, y: a.y + 0.4, z: c.danger.z }; if (T.stands) a.stand = 1; }
  // It gives way to whoever walks into it.
  move(a, body, { way: a.yaw, speed: 0, close: true, shun }, dt, world);
  if (b.t > 0) return;
  // A few steps to somewhere else, not far from where it wants to be.
  const reach = b.mood === 'about' ? 9 : T.far * 0.72;
  for (let i = 0; i < 6; i++) {
    const w = rand() * Math.PI * 2, r = 1.2 + rand() * 3.4, x = a.x + Math.sin(w) * r, z = a.z + Math.cos(w) * r, off = Math.hypot(x - about.x, z - about.z);
    if (off < Math.max(reach, apart(a, about) - 1) && apart(c.player, { x, z }) > T.near * 0.7 && Math.abs(world.groundAt(x, z) - a.y) < 2.5 && isFree(world, x, z, body.room) && dryWay(a.x, a.z, x, z, world)) { b.goal = { x, z }; break; }
  }
  b.t = 5 + rand() * 9;
}
