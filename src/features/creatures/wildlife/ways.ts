import type { Habit } from '../body/doings';
import { STAMP } from '../body/doings';
import { gapTo, isFree, openWay, type Solid } from './going';
import { followsHer, grownOf, motherOf } from './young';
import type { Agent, Group, GroupKind, WildlifeWorld } from './wildlifeSim';

/**
 * What each kind of animal does with its day, and how often: the numbers of
 * `docs/ANIMALS.md`, in one table. A behaviour looks here for whether a kind
 * has it; nowhere else is asked which animal it is. The rules that turn the
 * numbers into what one animal does now are below, pure like the rest.
 */

type Span = readonly [number, number];
type Rand = () => number;
type Spot = { x: number; z: number };

export interface Small {
  /** How often, against the kind's other habits; 0: only when its time has come (`after`). */
  often: number;
  lasts: Span;
  /** Somebody of its own beside it, or a trunk to stand against. */
  needs?: 'friend' | 'trunk';
  /** Always when it has got up, or has come out of the wet. */
  after?: 'lying' | 'wet';
}

/** So many places, so near and so far from the middle (m); its pace between them when it is fed (m/s; hungry, it walks and listens), and the short stops at some of them: how long (s), and how often. */
export interface Rounds { places: number; wide: Span; pace: number; stops: Span; often: number }

export interface Ways {
  /** Feeding, it looks up now and then: seconds with the head down and up, alone also; nobody looks up while more than this share are looking. */
  watch?: { down: Span; up: Span; alone: Span; most: number; /** Whoever stands at the edge looks up so much sooner. */ edge?: number };
  /** A fright goes from one to the next: seconds until each has understood, and how fast it goes from animal to animal (m/s). */
  alarm?: { notice: Span; speed: number };
  /** Having run, it stops and looks back: for so long, then on at this pace, so many times; and it is jumpy for a while after. */
  looksBack?: { looks: Span; pace: number; times: number; jumpy: number };
  /** Where it runs to. */
  runsTo?: 'cover' | 'open' | 'edge';
  /** It has a round it goes, always the same (`round.ts`). */
  round?: Rounds;
  /** One leads: it looks the way it will go for so long, the next sets off so much later, and they keep so far apart. */
  follows?: { looks: Span; later: Span; apart: Span };
  /** It lies down: after so many seconds of feeding, for so many; this share of them; and lets one come nearer then (share of the usual distance). `byDay`: the chance that it is met lying, by day. */
  lies?: { after: Span; lasts: Span; share: number; wary: number; byDay?: number };
  /** Before it runs it warns: stamps of the forefoot and how far apart, what it says, how often it says it, and again while it runs. */
  warns?: { stamps: Span; apart: Span; says: 'bark' | 'huff'; chance: number; again?: Span };
  /** Seconds between two small habits, and which. */
  every?: Span;
  small?: Partial<Record<Habit, Small>>;
}

const SHAKE: Small = { often: 1, lasts: [0.8, 0.8], after: 'wet' }, EVERY: Span = [15, 40], ALARM = { notice: [0.15, 0.6], speed: 20 } as const;

export const WAYS: Record<GroupKind, Ways> = {
  deer: {
    watch: { down: [6, 16], up: [2, 5], alone: [4, 9], most: 0.4 }, alarm: ALARM, looksBack: { looks: [3, 6], pace: 3.5, times: 3, jumpy: 20 }, runsTo: 'cover',
    follows: { looks: [1, 2], later: [1, 4], apart: [1.5, 4] }, lies: { after: [90, 150], lasts: [60, 120], share: 0.7, wary: 0.7 },
    warns: { stamps: [1, 3], apart: [1.5, 3], says: 'bark', chance: 1 / 3, again: [4, 8] },
    every: EVERY, small: { scratch: { often: 2, lasts: [2, 2.6] }, shake: SHAKE, groom: { often: 2, lasts: [4, 8], needs: 'friend' }, stretch: { often: 0, lasts: [2.6, 2.6], after: 'lying' } },
  },
  boar: {
    watch: { down: [6, 16], up: [2, 5], alone: [4, 9], most: 0.4 }, alarm: ALARM, runsTo: 'cover',
    follows: { looks: [1, 2], later: [1, 4], apart: [1.5, 4] }, lies: { after: [90, 150], lasts: [60, 120], share: 0.7, wary: 0.7 },
    warns: { stamps: [1, 1], apart: [1.5, 3], says: 'huff', chance: 0.5 },
    every: EVERY, small: { shake: SHAKE, rub: { often: 3, lasts: [5, 5], needs: 'trunk' } },
  },
  hare: {
    watch: { down: [6, 16], up: [2, 5], alone: [4, 9], most: 0.4 }, alarm: ALARM, looksBack: { looks: [3, 6], pace: 3.5, times: 3, jumpy: 20 }, runsTo: 'open',
    lies: { after: [90, 150], lasts: [60, 120], share: 1, wary: 1, byDay: 0.8 },
    every: EVERY, small: { scratch: { often: 1, lasts: [2, 2.4] }, shake: SHAKE, wash: { often: 2, lasts: [5, 5] } },
  },
  fox: {
    round: { places: 6, wide: [14, 30], pace: 2.4, stops: [1.2, 2.4], often: 0.5 },
    runsTo: 'edge', lies: { after: [90, 150], lasts: [60, 120], share: 1, wary: 0.7 },
    every: EVERY, small: { scratch: { often: 2, lasts: [3.6, 4.4] }, shake: SHAKE, stretch: { often: 0, lasts: [2.6, 2.6], after: 'lying' } },
  },
  wolf: {
    lies: { after: [90, 150], lasts: [60, 120], share: 0.7, wary: 1 },
    every: EVERY, small: { scratch: { often: 1, lasts: [3.6, 4.4] }, shake: SHAKE, greet: { often: 3, lasts: [3, 3], needs: 'friend' }, stretch: { often: 0, lasts: [2.6, 2.6], after: 'lying' } },
  },
  bird: { watch: { down: [0.5, 1.5], up: [0.4, 1], alone: [0.4, 1], most: 1, edge: 0.5 }, alarm: { notice: [0.2, 0.45], speed: 40 } },
  // These have no head to lift: what they do stands in their own rules.
  butterfly: {}, fish: {}, pike: {}, trout: {}, owl: {},
};

export const within = ([a, b]: Span, rand: Rand): number => a + (b - a) * rand();
const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

// --- 1: heads go up one at a time ------------------------------------------------------------------------------

/** Each keeps its own watch over its feeding (`Agent.watch`). In a wood, where nobody sees far, half as often; after a flight twice. */
export const keepWatch = (g: Group, dt: number, woods: number, rand: Rand): void => {
  const w = WAYS[g.kind].watch, m = g.members;
  if (!w) return;
  const cx = m.reduce((s, a) => s + a.x, 0) / m.length, cz = m.reduce((s, a) => s + a.z, 0) / m.length, wide = m.reduce((s, a) => s + Math.hypot(a.x - cx, a.z - cz), 0) / m.length;
  const down = m.length === 1 ? w.alone : w.down, all = (woods > 0.5 ? 2 : 1) * ((g.jumpy ?? 0) > 0 ? 0.5 : 1);
  let up = 0;
  for (const a of m) if ((a.watch ??= within(down, rand) * rand()) < 0) up++;
  for (const a of m) {
    const was = a.watch!;
    if (was < 0) { a.watch = was + dt < 0 ? was + dt : within(down, rand) * all * (w.edge && Math.hypot(a.x - cx, a.z - cz) > wide ? w.edge : 1); if (a.watch >= 0) up--; continue; }
    a.watch = was - dt;
    if (a.watch > 0) continue;
    if (up / m.length > w.most) a.watch = 0.4 + rand();
    else { a.watch = -within(w.up, rand); up++; }
  }
};

// --- 2: alarm goes through the group ---------------------------------------------------------------------------

/** Somebody is there: who has its head up or stands nearest knows first, the others one after another (`Agent.lag`). They look to where it is. `late`: seconds the news itself took. */
export const takeNotice = (g: Group, from: Spot & { y?: number }, rand: Rand, late = 0): Agent => {
  const heeds = WAYS[g.kind].alarm;
  let first = g.members[0], near = Infinity;
  for (const a of g.members) { const d = apart(a, from) * ((a.watch ?? 0) < 0 ? 0.6 : 1); if (d < near) { near = d; first = a; } }
  for (const a of g.members) a.lag = a === first || !heeds ? late : late + within(heeds.notice, rand) + apart(a, first) / heeds.speed;
  g.source = { x: from.x, y: from.y ?? first.y + 1.6, z: from.z };
  // (It may be a child that saw it: the word is its mother's.)
  g.first = motherOf(first, g) ?? first; g.was = g.state;
  // Who does not know yet goes on, from this very frame: the news may come after their own turn, and one frame of a raised head is a twitch.
  if (g.kind !== 'bird') for (const a of g.members) if (a.lag) a.acts ??= g.was;
  return first;
};
/** They look up and listen to where it is, for so many seconds; the first of them may have something to say (`warn`). */
export const lookUp = (g: Group, from: Spot & { y?: number }, seconds: number, rand: Rand, late = 0): void => {
  const w = WAYS[g.kind].warns;
  takeNotice(g, from, rand, late);
  g.state = 'alert'; g.timer = seconds; g.leaving = false;
  g.stamps = w ? Math.round(within(w.stamps, rand)) : 0; g.speaks = !!w && rand() < w.chance; g.said = false; g.next = 0.4 + rand() * 0.6;
};

// --- 4: flight has a goal --------------------------------------------------------------------------------------

/** How much a place is what this kind runs to, 0..1. `woods`: how much stands over it. */
export const shelterOf = (to: NonNullable<Ways['runsTo']>, woods: number): number => (to === 'cover' ? woods : to === 'open' ? 1 - woods : Math.max(0, 1 - Math.abs(woods - 0.4) / 0.4));

/** Turns off the straight way from whoever is there (radians): eight, within a hundred degrees. */
const TURNS = [0.2, -0.2, 0.65, -0.65, 1.15, -1.15, 1.7, -1.7];
/** Where to run: the best of eight ways, near or far, that is dry and not too steep all along. Null: there is none. `not`: a way that has proved shut. */
export const runTo = (g: Group, x: number, z: number, from: Spot, world: WildlifeWorld, rand: Rand, not?: number): { way: number; far: number } | null => {
  const to = WAYS[g.kind].runsTo;
  if (!to) return null;
  const straight = Math.atan2(x - from.x, z - from.z), h = world.groundAt(x, z), all: { way: number; far: number; worth: number }[] = [];
  for (const turn of TURNS) for (const far of [25, 45]) {
    const way = straight + turn, px = Math.round(x + Math.sin(way) * far), pz = Math.round(z + Math.cos(way) * far);
    if (not !== undefined && Math.abs(wrap(way - not)) < 0.5) continue;
    const drop = (h - world.groundAt(px, pz)) / far;
    if (Math.abs(drop) > 0.7 || world.waterAt(px, pz) !== null) continue;
    all.push({ way, far, worth: 2 * shelterOf(to, world.wooded?.(px, pz) ?? 0) + Math.hypot(px - from.x, pz - from.z) / 45 + 0.5 * Math.max(-1, Math.min(1, drop * 4)) + rand() * 0.1 });
  }
  all.sort((a, b) => b.worth - a.worth);
  for (const o of all.slice(0, 5)) if (openWay(world, x, z, o.way, o.far, 0.9) >= o.far) return o;
  return null;
};

// --- 5: a leader, and others that follow late ------------------------------------------------------------------

/** They are to go: the first looks where to, then goes; the next ends its bite first, and so on down the line. */
export const setOff = (g: Group, rand: Rand): void => {
  const f = WAYS[g.kind].follows;
  if (!f) return;
  let at = 0, back = 0;
  g.members.forEach((a, i) => {
    at += within(i ? f.later : f.looks, rand); back += i ? within(f.apart, rand) : 0;
    a.wait = at; a.behind = back;
  });
  followsHer(g);
  g.trail = [{ x: g.members[0].x, z: g.members[0].z }];
};

// --- 6: lying down ---------------------------------------------------------------------------------------------

/** Who lies down now, each a while after the other, and which way: apart, so that somebody looks everywhere. More than one: never all. */
export const settle = (g: Group, rand: Rand): void => {
  const l = WAYS[g.kind].lies, m = grownOf(g), n = m.length;
  if (!l) return;
  let left = n === 1 || l.share === 1 ? n : Math.min(n - 1, Math.max(1, Math.round(n * l.share)));
  const cx = m.reduce((s, a) => s + a.x, 0) / n, cz = m.reduce((s, a) => s + a.z, 0) / n, by = rand() * n;
  for (let k = 0; k < n; k++) {
    const a = m[Math.floor(by + k) % n];
    a.lies = left-- > 0;
    a.wait = 1 + rand() * 9;
    a.turn = n === 1 ? a.yaw : Math.atan2(a.x - cx, a.z - cz);
  }
  for (const a of g.members) { const by = motherOf(a, g); if (by) { a.lies = by.lies; a.turn = by.turn; a.wait = (by.wait ?? 0) + 1 + rand() * 3; } } // when she does
};
/** Lies down or gets up, in the time its body takes (`body/walker.ts`). True while its legs are not under it. */
export const lying = (a: Agent, want: boolean, dt: number, hurry = false, takes = 3.2): boolean => {
  const was = a.low ?? 0;
  if (!want && was === 0) { a.down = undefined; return false; }
  a.low = want ? Math.min(1, was + dt / takes) : Math.max(0, was - dt / (hurry ? 0.4 : Math.min(1.9, takes)));
  a.down = want ? 1 : a.low > 0 ? 0 : undefined;
  if (was > 0.6 && !hurry) a.rested = true;
  return a.low > 0;
};

// --- 9: stamp and bark -----------------------------------------------------------------------------------------

/** One stamp goes on by itself once begun (`Agent.stamp`). */
export const stampOn = (a: Agent, dt: number): void => { if (a.stamp !== undefined && (a.stamp += dt) >= STAMP.lasts) a.stamp = undefined; };
/** The one that saw you first stamps, a few times, and may bark. `mind`: you are there, and on the move. */
export const warn = (g: Group, mind: boolean, dt: number, world: WildlifeWorld, rand: Rand): void => {
  const w = WAYS[g.kind].warns, a = g.first;
  if (!w || !a || a.lag || !g.stamps) return;
  g.next = (g.next ?? 0) - dt;
  if (!mind || g.next > 0 || a.stamp !== undefined || (a.low ?? 0) > 0) return;
  if (g.speaks && !g.said) { world.voice?.(w.says, a, 0.2); g.said = true; }
  a.stamp = 0; g.stamps--; g.next = within(w.apart, rand);
};
/** What it says as it goes: once at the start, and some go on saying it while they run. */
export const cry = (g: Group, dt: number, world: WildlifeWorld, rand: Rand): void => {
  const w = WAYS[g.kind].warns, a = g.first;
  if (!w?.again || !g.speaks || !a) return;
  if ((g.next = (g.next ?? 0) - dt) > 0) return;
  world.voice?.(w.says, a, 0.2); g.next = within(w.again, rand);
};

// --- 14: small habits ------------------------------------------------------------------------------------------

/** On the side of its body that it leans to (`body/manner.ts`): + is its left. */
export const leansTo = (a: Agent): number => (a.seed > 0.5 ? 1 : -1);
const near: Solid[] = [];
/** Beside a trunk, along it, with the side it leans to against the bark. */
const besideTrunk = (a: Agent, world: WildlifeWorld): Agent['trunk'] => {
  let best: Agent['trunk'], far = 6;
  for (const s of world.solids?.(a.x, a.z, 6, near) ?? []) {
    if (!s.crown || s.r > 0.9) continue;
    const d = gapTo(s, a.x, a.z);
    if (d > far) continue;
    // It comes to rest where it reaches the trunk first.
    const way = Math.atan2(a.x - s.ax, a.z - s.az), stands = s.r + 0.36, x = s.ax + Math.sin(way) * stands, z = s.az + Math.cos(way) * stands;
    if (!isFree(world, x, z, 0.25)) continue;
    far = d; best = { x, z, yaw: wrap(way + (leansTo(a) * Math.PI) / 2), left: 10 };
  }
  return best;
};

/** What it does with itself when nothing else asks for it (`calm`). True while that keeps it where it is. */
export const potter = (a: Agent, g: Group, calm: boolean, dt: number, world: WildlifeWorld, rand: Rand): boolean => {
  const { small, every } = WAYS[g.kind];
  a.led = true;
  if (!small || !every) return false;
  if (a.holds) a.holds = Math.max(0, a.holds - dt);
  // Wet: from the sky, or from what it has waded through.
  const wades = (world.depthAt?.(a.x, a.z) ?? -1) > 0.05;
  if (wades || (world.conditions?.rain ?? 0) > 0.15) a.soaked = true;
  if (!calm) { a.habit = undefined; a.trunk = undefined; a.rested = false; a.holds = 0; a.small = Math.max(a.small ?? 0, 4); return false; }
  if (a.habit) {
    a.habit.t += dt;
    if (a.habit.t < (a.lasts ?? 1)) return true;
    a.habit = undefined; a.small = within(every, rand);
    return false;
  }
  if ((a.low ?? 0) > 0 || a.trunk) return false;
  const begin = (what: Habit, lasts: number): true => { a.habit = { what, t: 0 }; a.lasts = lasts; return true; };
  a.small = (a.small ?? within(every, rand) * rand()) - dt;
  if (Math.hypot(a.vx, a.vz) > 0.1) return false; // not in mid-step
  const owed = Object.entries(small).find(([, s]) => (s.after === 'lying' && a.rested) || (s.after === 'wet' && a.soaked && !wades && (world.conditions?.rain ?? 0) < 0.05)) as [Habit, Small] | undefined;
  if (owed) { if (owed[1].after === 'lying') a.rested = false; else a.soaked = false; return begin(owed[0], within(owed[1].lasts, rand)); }
  if (a.small > 0 || a.holds) return !!a.holds;
  // One of them, by how often it is seen; what it needs has to be there.
  const all = (Object.entries(small) as [Habit, Small][]).filter(([, s]) => s.often > 0);
  let pick = rand() * all.reduce((n, [, s]) => n + s.often, 0);
  const [what, s] = all.find(([, o]) => (pick -= o.often) < 0) ?? all[0];
  a.small = 2 + rand() * 4; // if it cannot be: something else, soon
  if (s.needs === 'trunk') { a.trunk = besideTrunk(a, world); return false; }
  const lasts = within(s.lasts, rand);
  if (s.needs === 'friend') {
    const b = g.members.find((o) => o !== a && apart(o, a) < 2 && !o.habit && !(o.low ?? 0) && Math.hypot(o.vx, o.vz) < 0.05 && !(o.lag ?? 0));
    const off = b ? Math.abs(wrap(Math.atan2(b.x - a.x, b.z - a.z) - a.yaw)) : 0;
    if (!b || (what === 'groom' && off < 0.5) || (what === 'greet' && off > 0.7)) return false;
    b.holds = lasts;
  }
  return begin(what, lasts);
};
/** It has reached its trunk. */
export const rubs = (a: Agent, g: Group, rand: Rand): void => {
  a.trunk = undefined; a.habit = { what: 'rub', t: 0 }; a.lasts = within(WAYS[g.kind].small!.rub!.lasts, rand);
};

// --- shared by who walks --------------------------------------------------------------------------------------

/** The place `far` metres back along the way the first of them has come (`trail`: newest first). */
export const onTrail = (lead: Spot, trail: Spot[], far: number): Spot => {
  let from = lead, left = far;
  for (const p of trail) {
    const d = apart(from, p);
    if (d >= left && d > 0) { const k = left / d; return { x: from.x + (p.x - from.x) * k, z: from.z + (p.z - from.z) * k }; }
    left -= d; from = p;
  }
  return from;
};

/** 3: slows to a stand over a second or so, side on to whoever it ran from, and looks. `since`: seconds into it. */
export const looksRound = (a: Agent, since: number, pace: number, from: Spot): { way: number; speed: number; face: boolean } => {
  if (since < 1.2) return { way: a.yaw, speed: pace * (1 - Math.max(0, since) / 1.2), face: false };
  const to = Math.atan2(from.x - a.x, from.z - a.z), off = wrap(a.yaw - to);
  return { way: to + (off < 0 ? -1 : 1) * Math.max(1.22, Math.min(1.92, Math.abs(off))), speed: 0, face: true };
};
