/**
 * The antler whistle: what comes, and what answers.
 *
 * Birds sing back by day and the nearest flock flies over to sit in a tree close
 * by; deer lift their heads and come to see who it is, as long as nobody runs;
 * after dark a pack of wolves howls back, or an owl. Nobody comes twice in a
 * row: they have looked, and it was only you. Pure, like the rest of the behaviour.
 */
import { lookUp } from './ways';
import { takeFlight, type Group, type WildlifeWorld } from './wildlifeSim';

export const CALLED = {
  /** How far it carries (m). */
  birds: 110, deer: 70, wolves: 190, owl: 90,
  /** Seconds a called animal keeps coming, and until it minds the whistle again. */
  comes: 50, bored: 90,
  /** Share of the usual distance at which a curious deer takes fright. */
  trust: 0.55,
  /** Faster than this (m/s) and they are not curious any more. */
  quiet: 2.5,
  /** How near deer come (m). */
  stops: 15,
};

export interface Answer { who: 'bird' | 'owl' | 'wolves'; x: number; z: number; away: number }

const middle = (g: Group): { x: number; z: number } => {
  let x = 0, z = 0;
  for (const a of g.members) { x += a.x; z += a.z; }
  return { x: x / g.members.length, z: z / g.members.length };
};

/** Tells the animals in hearing; returns what is heard in answer. `birdland`: how well birds like it here (0..1). */
export const answerCall = (groups: readonly Group[], from: { x: number; z: number }, daylight: number, birdland: number, rand: () => number): Answer[] => {
  const out: Answer[] = [], day = daylight > 0.25;
  const within = (kind: Group['kind'], reach: number) => groups.filter((g) => g.kind === kind && !(g.tired && g.tired > 0))
    .map((g) => { const m = middle(g); return { g, ...m, away: Math.hypot(m.x - from.x, m.z - from.z) }; }).filter((e) => e.away < reach).sort((a, b) => a.away - b.away);
  const call = (g: Group) => { g.called = { x: from.x, z: from.z, left: CALLED.comes }; };

  if (day) {
    const [flock] = within('bird', CALLED.birds);
    if (flock) { call(flock.g); out.push({ who: 'bird', x: flock.x, z: flock.z, away: flock.away }); }
    // Others sing back from the trees, unseen.
    for (let i = flock ? 1 : 0; i < 2; i++) if (rand() < birdland) { const a = rand() * Math.PI * 2, d = 25 + rand() * 35; out.push({ who: 'bird', x: from.x + Math.cos(a) * d, z: from.z + Math.sin(a) * d, away: d }); }
  } else {
    const packs = groups.filter((g) => g.kind === 'wolf').map((g) => ({ g, ...middle(g) })).filter((p) => Math.hypot(p.x - from.x, p.z - from.z) < CALLED.wolves);
    if (packs.length) { for (const p of packs) if (p.g.pack) p.g.pack.song = 0; out.push({ who: 'wolves', x: packs[0].x, z: packs[0].z, away: 0 }); }
    // One that lives here comes itself, and says so when it sits (`owl.ts`).
    const [owl] = packs.length ? [] : within('owl', CALLED.owl);
    if (owl) { call(owl.g); out.push({ who: 'owl', x: owl.x, z: owl.z, away: owl.away }); }
    else if (!packs.length && birdland > 0) { const a = rand() * Math.PI * 2, d = 30 + rand() * 25; out.push({ who: 'owl', x: from.x + Math.cos(a) * d, z: from.z + Math.sin(a) * d, away: d }); }
  }
  for (const herd of within('deer', CALLED.deer)) if (herd.g.state === 'graze' || herd.g.state === 'walk' || herd.g.state === 'rest' || herd.g.state === 'lie') {
    call(herd.g);
    lookUp(herd.g, from, 2.2 + rand(), rand);
  }
  return out;
};

export const BELL = {
  /** How far wolves hear it, how near others start at it, and how far off they lift their heads (m). */
  wolves: 130, starts: 22, looks: 60,
  /** Seconds a pack that heard it leaves people alone. */
  shy: 240,
};
/** A bell is rung: a pack turns and goes, whoever stands right by it runs, others lift their heads. */
export const hearBell = (groups: readonly Group[], from: { x: number; y: number; z: number }, rand: () => number, world?: WildlifeWorld): void => {
  const ringer = { ...from, speed: 0 };
  for (const g of groups) {
    const m = middle(g), d = Math.hypot(m.x - from.x, m.z - from.z);
    if (g.kind === 'wolf') {
      if (d > BELL.wolves) continue;
      takeFlight(g, ringer, rand, world);
      if (g.pack) { g.pack.bored = Math.max(g.pack.bored, BELL.shy); g.pack.leave = Math.max(g.pack.leave, 30); }
    } else if (g.kind === 'deer' || g.kind === 'boar' || g.kind === 'hare') {
      if (d < BELL.starts) takeFlight(g, ringer, rand, world);
      else if (d < BELL.looks && (g.state === 'graze' || g.state === 'walk' || g.state === 'lie')) lookUp(g, from, 2 + rand() * 2, rand);
    }
  }
};

/** The great shell: whatever grazes lifts its head and stands; in the dark a pack sings back. Nobody comes, nobody runs. */
export const hearConch = (groups: readonly Group[], from: { x: number; z: number }, daylight: number, rand: () => number): void => {
  for (const g of groups) {
    const m = middle(g), d = Math.hypot(m.x - from.x, m.z - from.z);
    if (g.kind === 'wolf') { if (g.pack && daylight <= 0.25 && d < CALLED.wolves) g.pack.song = 0; }
    else if ((g.kind === 'deer' || g.kind === 'boar' || g.kind === 'hare') && d < 90 && (g.state === 'graze' || g.state === 'walk' || g.state === 'lie' || g.state === 'rest')) lookUp(g, from, 4 + rand() * 2, rand);
  }
};

/** Time passes for a called group; it has come, or given up. */
export const hearing = (g: Group, dt: number): void => {
  if (g.tired !== undefined && g.tired > 0) g.tired -= dt;
  if (g.knows !== undefined && g.knows > 0) g.knows -= dt;
  if (g.called && (g.called.left -= dt) <= 0) enough(g);
};
export const enough = (g: Group): void => { g.called = undefined; g.tired = g.knows = CALLED.bored; };

/** Where a curious herd goes next: straight up to its distance, never past it. */
export const towards = (g: Group, x: number, z: number): { x: number; z: number } | null => {
  if (!g.called) return null;
  const dx = x - g.called.x, dz = z - g.called.z, d = Math.hypot(dx, dz);
  return d < CALLED.stops + 3 ? null : { x: g.called.x + (dx / d) * CALLED.stops, z: g.called.z + (dz / d) * CALLED.stops };
};
