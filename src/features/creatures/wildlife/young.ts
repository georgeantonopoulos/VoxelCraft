import { freeSpot, isRounding, leap, moverOf, type Mover } from './going';
import type { Agent, Group, GroupKind, WildlifeWorld } from './wildlifeSim';

/**
 * The young of deer and boars (`docs/ANIMALS.md`). One lives in its mother's herd and by its rules, but it minds her and
 * not the leader: it stays by her, walks at her heels, lies down when she does, drinks from her with its tail going, and
 * now and then has to run for no reason at all. Pure, like the rest of the behaviour.
 */
export interface Young {
  /** The body it wears, and its mother's. */
  species: string; of: string;
  /** How often a mother has young with her, and how many. */
  chance: number; litter: readonly [number, number];
  /** Its size beside hers: what it can do follows from it. */
  size: number;
  /** How far from her it feeds before it goes back to her, and how far behind her heels it walks (m). */
  strays: number; heel: number;
  /** Seconds between meals, and how long one lasts. */
  hungry: readonly [number, number]; drinks: readonly [number, number];
  /** Where her milk is, back from her middle, and how far its own mouth is before its middle (m, at her size and its own as they are drawn). */
  milk: number; mouth: number;
  /** Seconds between two bouts of play, how long one is, how wide its ring round her (m), and how fast (m/s). */
  playful: readonly [number, number]; plays: readonly [number, number]; ring: number; pace: number;
}

export const YOUNG: Partial<Record<GroupKind, Young>> = {
  deer: { species: 'fawn', of: 'doe', chance: 0.45, litter: [1, 1], size: 0.55, strays: 4.5, heel: 1.5, hungry: [45, 90], drinks: [9, 15], milk: 0.3, mouth: 0.42, playful: [30, 70], plays: [6, 10], ring: 3.8, pace: 4.6 },
  boar: { species: 'piglet', of: 'boar', chance: 0.6, litter: [3, 5], size: 0.45, strays: 2.8, heel: 1, hungry: [60, 110], drinks: [9, 14], milk: 0.12, mouth: 0.26, playful: [20, 50], plays: [5, 8], ring: 2.6, pace: 3.4 },
};

type Rand = () => number;
const within = ([a, b]: readonly [number, number], rand: Rand): number => a + (b - a) * rand();
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const movers = new Map<GroupKind, Mover>();
/** What its body can do: its kind's, only smaller; it has to get over whatever its mother gets over. */
export const moverOfYoung = (kind: GroupKind): Mover => {
  let m = movers.get(kind);
  if (!m) {
    const k = moverOf(kind), s = YOUNG[kind]?.size ?? 1;
    movers.set(kind, m = { ...k, r: k.r * s, nose: k.nose * s, tail: k.tail * s, tall: k.tall * s, room: k.room * s, turn: k.turn * 1.5, ease: k.ease * 1.4 });
  }
  return m;
};

/** Its mother, as long as she is in the herd. */
export const motherOf = (a: Agent, g: Group): Agent | undefined => (a.mother && g.members.includes(a.mother) ? a.mother : undefined);
/** Those of the herd that decide for the others: all but the young. */
export const grownOf = (g: Group): Agent[] => (g.members.some((a) => a.mother) ? g.members.filter((a) => !a.mother) : g.members);
/** Whether somebody here depends on it, or it on somebody: such a one does not go off with a stranger. */
export const hasFamily = (a: Agent, g: Group): boolean => !!motherOf(a, g) || g.members.some((b) => b.mother === a);

/** What it does of its own: where to, how fast. `busy`: it stands and is taken up with it. */
export interface Whim { x: number; z: number; speed: number; far: number; face?: boolean; quick?: boolean; busy?: boolean }

/** `calm`: nobody is there, and they feed or rest. Null: it does as the others do. */
export const whimOf = (a: Agent, g: Group, calm: boolean, dt: number, world: WildlifeWorld, rand: Rand): Whim | null => {
  const Y = YOUNG[g.kind], m = motherOf(a, g);
  if (!Y || !m) return null;
  const stops = (): null => { if (a.habit?.what === 'suck') a.habit = undefined; a.suck = a.play = undefined; return null; };
  a.hungry = (a.hungry ?? within(Y.hungry, rand) * rand()) - dt;
  a.playful = (a.playful ?? within(Y.playful, rand) * rand()) - dt;
  if (!calm || (a.low ?? 0) > 0) return stops();
  const d = apart(a, m), stands = !(m.low ?? 0) && !m.habit && !m.trunk && Math.hypot(m.vx, m.vz) < 0.15;

  if (a.play) {
    const p = a.play;
    p.left -= dt;
    if (p.wait > 0) { p.wait -= dt; return { x: m.x - a.x, z: m.z - a.z, speed: 0, far: d, face: true }; }
    if (p.left <= 0 || d > Y.ring * 2 || (world.conditions?.rain ?? 0) > 0.2) { a.play = undefined; a.playful = within(Y.playful, rand); return null; }
    // Round her, on a ring that breathes, out of it and back; and a jump into the air for good measure.
    const way = Math.atan2(a.x - m.x, a.z - m.z), ring = Y.ring * (1 + 0.25 * Math.sin(p.left * 1.7 + a.seed * 20)), in_ = Math.max(-1.1, Math.min(1.1, (d - ring) * 0.7));
    const to = way + p.side * (Math.PI / 2 + in_);
    if ((p.leap -= dt) < 0 && a.air === undefined && Math.hypot(a.vx, a.vz) > Y.pace * 0.7) { p.leap = 1.2 + rand() * 1.6; if (rand() < 0.35) p.side = -p.side; else leap(a, 1.9 + rand() * 0.5, Math.hypot(a.vx, a.vz)); }
    return { x: Math.sin(to), z: Math.cos(to), speed: Y.pace * (p.left < 1 ? 0.45 : 0.85 + 0.15 * Math.sin(p.left * 3)), far: Infinity, quick: p.left > 1 };
  }

  if (a.suck !== undefined) {
    a.suck -= dt;
    if (a.suck <= 0 || !stands || d > Y.strays * 2) { a.hungry = within(Y.hungry, rand) * (a.habit?.what === 'suck' ? 1 : 0.3); return stops(); }
    m.holds = Math.max(m.holds ?? 0, 0.6); // she stands for it
    // Her side, from where it comes; more than one, one behind the other along her.
    const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw), all = g.members.filter((b) => b.mother === m && b.suck !== undefined), n = all.indexOf(a);
    const lies = (a.x - m.x) * fz - (a.z - m.z) * fx;
    a.flank ??= all.length > 1 ? (n % 2 ? -1 : 1) : lies < 0 ? -1 : 1;
    const back = Y.milk - Math.floor(n / 2) * 0.24, ux = m.x - fx * back, uz = m.z - fz * back;
    // Beside her with its rump toward her head, its nose under her: so it is with nearly all that suck standing.
    const lean = all.length > 1 ? 0.12 : 0.5, bx = fx * lean + fz * a.flank * Math.sqrt(1 - lean * lean), bz = fz * lean - fx * a.flank * Math.sqrt(1 - lean * lean);
    const px = ux + bx * Y.mouth, pz = uz + bz * Y.mouth, far = Math.hypot(px - a.x, pz - a.z);
    if (a.habit?.what === 'suck' || far < 0.1) {
      const off = wrap(Math.atan2(-bx, -bz) - a.yaw);
      if (a.habit?.what === 'suck') { a.habit.t += dt; return { x: -bx, z: -bz, speed: 0, far: 0, face: true, busy: true }; }
      if (Math.abs(off) < 0.2) { a.habit = { what: 'suck', t: 0 }; a.suck = within(Y.drinks, rand); }
      return { x: -bx, z: -bz, speed: 0, far: 0, face: true };
    }
    // On the wrong side of her: round her, not through.
    const wide = 1.1 * Y.mouth + 0.45;
    if (lies * a.flank < 0.3 && far > 0.5) { const ahead = (a.x - m.x) * fx + (a.z - m.z) * fz > 0 ? 1.1 : -1.1, gx = m.x + fx * ahead + fz * a.flank * wide, gz = m.z + fz * ahead - fx * a.flank * wide; return { x: gx - a.x, z: gz - a.z, speed: 1.2, far: Math.max(0.3, Math.hypot(gx - a.x, gz - a.z)) }; }
    return { x: px - a.x, z: pz - a.z, speed: Math.min(1.4, 0.18 + far * 1.2), far };
  }

  if (a.habit || a.trunk || a.holds) return null;
  const litter = g.members.filter((b) => b.mother === m);
  if (a.hungry <= 0 && stands && d < Y.strays * 1.6) {
    for (const b of litter) if (!b.play && !(b.low ?? 0) && !b.habit) { b.suck = 14; b.hungry = 0; b.flank = undefined; }
    return null;
  }
  if (a.playful <= 0 && d < Y.strays * 1.6 && !(world.conditions && (world.conditions.rain > 0.1 || world.conditions.daylight < 0.25))) {
    const side = rand() < 0.5 ? 1 : -1, left = within(Y.plays, rand);
    // One begins, and the others cannot help it.
    for (const b of litter) if (b.suck === undefined && !(b.low ?? 0) && !b.habit) b.play = { left: left + rand(), side, wait: b === a ? 0 : 0.2 + rand() * 0.7, leap: 0.6 + rand() * 1.5 };
    return null;
  }
  // Too far from her: back to her side.
  if (d > Y.strays || a.strayed && d > Y.heel * 1.3) { a.strayed = true; mindsTheWay(a, m, dt); const to = inTheirSteps(a, m, g) ?? m; return { x: to.x - a.x, z: to.z - a.z, speed: Math.min(4.2, 0.4 + (d - Y.heel) * 0.8), far: to === m ? Math.max(0.1, d - Y.heel) : apart(a, to) }; }
  a.strayed = false;
  return null;
};

/** Seconds she waits for a child that does not come. */
const WAITS = 20;
/** Which of her young has fallen behind, if she should wait for it: not for ever, or she would starve beside a brook it will not cross. */
export const leftBehind = (a: Agent, g: Group, dt: number): Agent | null => {
  if (g.members.length < 2) return null;
  let far: Agent | null = null, d = a.waited ? 5 : 9;
  // (One that stands in its place in the line has come, however long the line is: she waited for it, and it for her.)
  const come = (b: Agent) => !!a.waited && b.acts === 'graze' && !b.apart && Math.hypot(b.vx, b.vz) < 0.1 && apart(a, b) < 9;
  for (const b of g.members) if (motherOf(b, g) === a && apart(a, b) > d && !come(b)) { d = apart(a, b); far = b; }
  a.waited = far ? (a.waited ?? 0) + dt : Math.max(0, (a.waited ?? 0) - dt);
  if (!far && a.waited < WAITS - 4) a.waited = 0;
  return far && a.waited < WAITS ? far : null;
};

/** On its feet and too far from her to lie down where it is. */
export const strays = (a: Agent, m: Agent, g: Group): boolean => !(a.low ?? 0) && apart(a, m) > (YOUNG[g.kind]?.strays ?? 4) + 0.5;
/** Going round something it gets further from her all the time: then it was the wrong side. */
export const mindsTheWay = (a: Agent, m: Agent, dt: number): void => {
  const d = apart(a, m), on = a.going;
  a.nearest = Math.min(d, (a.nearest ?? d) + dt * 0.3);
  if (!on || !isRounding(a) || d < a.nearest + 3) return;
  on.side = -on.side; on.round = 0; a.nearest = d;
};

/** The way back to them for a child that has fallen far behind: where they have walked, not straight across what they went round. */
export const inTheirSteps = (a: Agent, m: Agent, g: Group): { x: number; z: number } | null => {
  const d = apart(a, m), trail = g.trail;
  if (!trail || d < 6) return null;
  let k = -1, near = 12;
  for (let i = 0; i < trail.length; i++) { const e = apart(a, trail[i]); if (e < near - 0.3) { near = e; k = i; } }
  return k < 5 ? null : trail[k - 5];
};

/** Nobody sees what walks appear or vanish from here on (m), wherever they look. */
const UNSEEN = 66;
/** Cut off from her by water for good, a child would starve on the other bank: once nobody is near enough to see, it has found the way. */
export const findsHer = (g: Group, player: { x: number; z: number }, dt: number, world: WildlifeWorld): void => {
  for (const [i, a] of g.members.entries()) {
    const m = motherOf(a, g);
    if (!m) continue;
    a.lostFor = apart(a, m) > 14 ? (a.lostFor ?? 0) + dt : 0;
    if (a.lostFor < 45 || Math.min(apart(a, player), apart(m, player)) < UNSEEN) continue;
    // Beside her, each in a place of its own: animals are nothing solid, so her very own spot would do as well.
    const by = m.yaw + Math.PI / 2 + i * 1.1, to = freeSpot(world, m.x + Math.sin(by) * 1.9, m.z + Math.cos(by) * 1.9, moverOfYoung(g.kind).room + 0.4, 1.2);
    if (!to || world.waterAt(to.x, to.z) !== null) continue;
    a.x = to.x; a.z = to.z; a.y = world.groundAt(to.x, to.z); a.vx = a.vy = a.vz = 0; a.going = undefined; a.lostFor = 0; a.nearest = undefined; stopAll(a);
  }
};
const stopAll = (a: Agent): void => { a.play = a.suck = a.air = undefined; a.strayed = false; if (a.habit?.what === 'suck') a.habit = undefined; };

/** They set off: at her heels, one after the other. */
export const followsHer = (g: Group): void => {
  const Y = YOUNG[g.kind];
  if (!Y) return;
  const n = new Map<Agent, number>();
  for (const a of g.members) {
    const m = motherOf(a, g);
    if (!m) continue;
    const i = n.get(m) ?? 0;
    n.set(m, i + 1);
    a.behind = (m.behind ?? 0) + Y.heel + i * Y.heel * 0.62; a.wait = (m.wait ?? 0) + 0.3 + i * 0.25;
  }
};
