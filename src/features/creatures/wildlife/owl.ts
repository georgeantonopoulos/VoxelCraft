/**
 * The tawny owl: alone, and at home in one piece of wood. By day it sits asleep on a bough, eyes shut, and is hardly
 * ever found but by the noise: small birds that come upon it gather round and scold it, and it lets them. At dusk it
 * wakes, stretches, calls, and goes from tree to tree by low long glides over open ground, where now and then it drops
 * on a mouse. Nothing is heard of its wings. Somebody quiet may stand under its tree; who comes close or runs sees it
 * leave. Pure, like the rest of the behaviour.
 */
import { awake } from './hours';
import { isFree } from './going';
import { wariness } from './needs';
import { flown, isApart, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';
import { within } from './ways';

type Rand = () => number;

export const OWL = {
  speed: 5.4,
  /** It opens its eyes for somebody this near, leaves for who is nearer than `goes`, or `runs` when they run (m); faster than `runner` is running. */
  wakes: 13, goes: 4.2, runs: 10, runner: 5.5,
  /** Height over the ground on its way (m), and how near its seat it begins to rise to it. */
  low: 2.6, rises: 11,
  /** How far it goes for its next tree, and for the open ground between (m). */
  far: [18, 34] as const, field: [10, 24] as const,
  /** Seconds on a bough at night, on the ground with a mouse, and between two calls. */
  sits: [16, 38] as const, eats: [2.5, 4.5] as const, calls: [14, 32] as const,
  /** Of its glides over a field so many end on the ground. */
  drops: 0.5,
  /** Its seat: at least this high over the ground, and no higher than it must be. */
  seat: 2.6,
  /** Whistled for, it sits so far from whoever called (m): never where it would leave at once. */
  visits: [9, 14, 19] as const,
};
/** Small birds that scold it: how far they hear of it, how near they sit then (m), how long it goes on, how long until the next time, and how often it moves house afterwards. */
export const SCOLD = { hears: 48, near: 19, lasts: [22, 40] as const, again: [120, 240] as const, leaves: 0.35 };

export interface OwlMind {
  /** Seconds they will still scold it, and until they find it again. */
  scolded: number; rest: number;
  /** They sit round it now. */
  ringed?: boolean;
  /** Seconds until it is asked again whether its tree still stands. */
  feels?: number;
  /** Seconds until it calls. */
  calls: number;
  /** It has stretched since it woke. */
  up: boolean;
  /** Asleep last time one looked. */
  slept: boolean;
}

export const sleepsNow = (world: WildlifeWorld): boolean => awake('owl', world) < 0.4;

/** A bough near (x, z): the lowest of a few that is high enough to be left alone on. */
const boughNear = (x: number, z: number, world: WildlifeWorld, rand: Rand, off?: { x: number; z: number }): Agent['spot'] | undefined => {
  const all = (world.roosts?.(x, z, 8, rand) ?? []).filter((p) => p.y - world.groundAt(p.x, p.z) > OWL.seat && (!off || Math.hypot(p.x - off.x, p.z - off.z) > OWL.goes + 2.5)).sort((a, b) => a.y - b.y);
  return all.length ? { x: all[0].x, y: all[0].y, z: all[0].z, high: true, yaw: all[0].yaw, root: all[0].root } : undefined;
};
/** What it flies over: the ground, or the water on it. */
const floor = (x: number, z: number, world: WildlifeWorld): number => Math.max(world.groundAt(x, z), world.waterAt(x, z) ?? -Infinity);

const sits = (a: Agent): void => { a.sat = true; a.vx = a.vy = a.vz = 0; a.pitch = 0; a.roll = 0; a.amp = 0; };

/** Off to another tree: over a field first where there is one to hunt, or straight away from `from`. */
const goes = (g: Group, a: Agent, world: WildlifeWorld, rand: Rand, from?: { x: number; z: number }): void => {
  const base = from ? Math.atan2(a.x - from.x, a.z - from.z) : rand() * Math.PI * 2;
  a.sat = false; a.spot = undefined; a.habit = undefined; a.head = 0;
  a.vx = Math.sin(base) * 1.5; a.vz = Math.cos(base) * 1.5; a.vy = 0.4; a.amp = 0.9; // off with beating wings
  let best = -1;
  for (let k = 0; k < 10; k++) {
    const w = base + (rand() - 0.5) * (from ? 1.4 : Math.PI * 2), [near, far] = from ? OWL.far : OWL.field, d = near + rand() * (far - near), x = a.x + Math.sin(w) * d, z = a.z + Math.cos(w) * d;
    const good = (world.waterAt(x, z) === null ? 1 : 0) + (from ? 0 : 1 - (world.wooded?.(x, z) ?? 0));
    if (good > best) { best = good; g.tx = x; g.tz = z; }
  }
  g.state = 'fly'; g.timer = 14; g.hides = !!from;
};

/** Down on a seat: there in the end whatever happens on the way. */
const lands = (g: Group, a: Agent, spot: NonNullable<Agent['spot']>): void => { a.spot = spot; a.sat = false; g.state = 'landing'; g.timer = 12; };

export function updateOwl(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const [a] = g.members, day = sleepsNow(world), away = Math.hypot(player.x - a.x, player.z - a.z), over = Math.hypot(away, (player.y - a.y) * 0.6);
  const mind = (g.owl ??= { scolded: 0, rest: within([15, 60], rand), calls: within([4, 12], rand), up: false, slept: day });
  mind.scolded = Math.max(0, mind.scolded - dt); mind.rest = Math.max(0, mind.rest - dt);
  if (g.called) { g.called.left -= dt; if (g.called.left <= 0) g.called = undefined; }
  if (g.tired) g.tired = Math.max(0, g.tired - dt);
  g.timer -= dt;

  // Newly here: it has been sitting there all along.
  if (g.state === 'fly' && !g.sure && away > 22) {
    const seat = boughNear(a.x, a.z, world, rand);
    if (seat) { a.spot = seat; Object.assign(a, { x: seat.x, y: seat.y, z: seat.z, yaw: seat.yaw }); sits(a); g.state = 'ground'; g.timer = within(OWL.sits, rand); a.head = day ? 1 : 0; }
  }
  g.sure = 1;

  if (g.state === 'ground') {
    // Its tree was felled under it.
    if (a.spot?.root && (mind.feels = (mind.feels ?? 0) - dt) <= 0) { mind.feels = 0.5; if (world.treeAt?.(a.spot.root.x, a.spot.root.z) === false) { goes(g, a, world, rand, player); return; } }
    const wary = wariness(a.x, a.z, player, world), runs = (player.speed ?? 0) > OWL.runner;
    if (over < (runs ? OWL.runs : OWL.goes) * wary && !player.beast) { goes(g, a, world, rand, player); return; }
    if (a.spot && !a.spot.high) { // on the ground, over what it has caught
      a.head = 0;
      if (g.timer <= 0) goes(g, a, world, rand);
      return;
    }
    // Across the bough, whichever way it came.
    if (a.spot?.yaw !== undefined) { const by = Math.atan2(Math.sin(a.spot.yaw - a.yaw), Math.cos(a.spot.yaw - a.yaw)); a.yaw += by * Math.min(1, dt * 4); }
    // Asleep with its eyes shut; for somebody under its tree they open, for small birds hardly.
    a.head = day ? (over < OWL.wakes * wary ? 0 : mind.scolded > 0 && mind.ringed ? 0.5 : 1) : 0;
    if (a.habit) { a.habit.t += dt; if (a.habit.t > 3.2) a.habit = undefined; }
    if (day) {
      mind.up = false; mind.slept = true;
      if (mind.scolded > 0 && mind.scolded <= dt * 1.5) { mind.scolded = 0; if (rand() < SCOLD.leaves) goes(g, a, world, rand); } // it has had enough
      return;
    }
    // Night is coming: one long stretch, and then its first call.
    if (!mind.up) { mind.up = true; if (mind.slept) { a.habit = { what: 'stretch', t: 0 }; g.timer = within(OWL.sits, rand); mind.calls = 5 + rand() * 4; } mind.slept = false; return; }
    if ((mind.calls -= dt) <= 0 && !a.habit) { mind.calls = within(OWL.calls, rand); world.voice?.(rand() < 0.78 ? 'hoot' : 'kewick', a, 3); g.timer = Math.max(g.timer, 5); }
    const rain = world.conditions?.rain ?? 0;
    if (g.called && !g.tired) {
      // Somebody whistled in the dark: it comes to see, and sits near by.
      const { x, z } = g.called, way = Math.atan2(a.x - x, a.z - z);
      let seat: Agent['spot'];
      for (const off of OWL.visits) for (const by of [0, 0.7, -0.7]) seat ??= boughNear(x + Math.sin(way + by) * off, z + Math.cos(way + by) * off, world, rand, player);
      g.called = undefined; g.tired = 90;
      if (seat && Math.hypot(seat.x - a.x, seat.z - a.z) > 6) { goes(g, a, world, rand); mind.calls = 9; lands(g, a, seat); return; }
      // No bough there to come to, or it sits by it already: it answers from where it is, and may be asked again soon.
      { world.voice?.('hoot', a, 3); g.tired = 15; g.timer = Math.max(g.timer, 5); }
    }
    if (g.timer <= 0) { if (rain > 0.35) g.timer = within(OWL.sits, rand); else goes(g, a, world, rand); }
    return;
  }

  let tx = g.tx, tz = g.tz, ty = 0, speed = OWL.speed;
  if (g.state === 'landing' && a.spot) {
    const s = a.spot, flat = Math.hypot(s.x - a.x, s.z - a.z), d = Math.hypot(flat, s.y - a.y);
    if (d < 0.14 || g.timer <= 0) {
      if (d < 0.14 || away > 30) { a.x = s.x; a.y = s.y; a.z = s.z; sits(a); g.state = 'ground'; g.timer = within(s.high ? OWL.sits : OWL.eats, rand); return; }
      g.timer = 3; // still on its way, and somebody looks: straight at it
    }
    tx = s.x; tz = s.z;
    // In low under its seat, and up to it at the last: that is how they lose their speed. On a mouse it drops.
    ty = s.high ? (flat < OWL.rises ? s.y - Math.max(0, flat - 1.5) * 0.12 : Math.max(floor(a.x, a.z, world) + OWL.low, Math.min(a.y, s.y))) : flat < 2.5 ? s.y : s.y + Math.min(OWL.low, (flat - 1) * 0.6);
    speed = Math.min(OWL.speed, 0.6 + d * 1.1);
  } else {
    const left = Math.hypot(tx - a.x, tz - a.z);
    if (left < 3.5 || g.timer <= 0) {
      const mouse = !day && !g.hides && world.waterAt(a.x, a.z) === null && (world.wooded?.(a.x, a.z) ?? 0) < 0.35 && away > 9 && rand() < OWL.drops;
      const w = Math.atan2(a.vx, a.vz), x = a.x + Math.sin(w) * 3.5, z = a.z + Math.cos(w) * 3.5;
      if (mouse && world.waterAt(x, z) === null && isFree(world, x, z)) {
        // (Over the edge of a floating island there is no ground.)
        const y = world.surfaceAt ? world.surfaceAt(x, z, world.groundAt(x, z)) : world.groundAt(x, z);
        if (y !== null) { lands(g, a, { x, y, z, high: false }); return; }
      }
      const reach = within(OWL.far, rand), seat = boughNear(a.x + Math.sin(w + (rand() - 0.5) * 2) * reach * 0.6, a.z + Math.cos(w + (rand() - 0.5) * 2) * reach * 0.6, world, rand);
      if (seat && Math.hypot(seat.x - player.x, seat.z - player.z) > OWL.runs) { lands(g, a, seat); return; }
      const on = w + (rand() - 0.5) * 2.4; g.tx = a.x + Math.sin(on) * reach; g.tz = a.z + Math.cos(on) * reach; g.timer = 8; tx = g.tx; tz = g.tz; // no tree here: on
    }
    ty = Math.max(floor(a.x, a.z, world), floor(a.x + a.vx, a.z + a.vz, world)) + OWL.low + (g.hides ? 1.5 : 0);
  }
  // One will, slow to turn: broad wings. Near its seat it goes where it must.
  const dx = tx - a.x, dz = tz - a.z, flat = Math.hypot(dx, dz) + 1e-3, k = Math.min(1, dt * (flat < 4 ? 5 : 1.7));
  const level = speed * Math.min(1, flat / Math.max(0.3, Math.hypot(flat, ty - a.y)) + (flat > 3 ? 0.3 : 0));
  a.vx += ((dx / flat) * level - a.vx) * k; a.vz += ((dz / flat) * level - a.vz) * k;
  a.vy += (Math.max(-2.6, Math.min(2.8, (ty - a.y) * 1.5)) - a.vy) * Math.min(1, dt * 3.5);
  flown(a, dt, world, false, flat < 1.2);
  // Three or four slow beats, and a long glide.
  if (a.vy < 0.5 && g.state === 'fly') { const beat = (g.timer * 0.42 + a.seed) % 1 < 0.36; a.amp += ((beat ? 0.7 : 0.1) - a.amp) * Math.min(1, dt * 5); }
}

/** Small birds find it by day: the nearest flock comes over, sits round it and scolds. Asked once a frame for all of them. */
export const scoldOwls = (groups: readonly Group[], dt: number, world: WildlifeWorld, rand: Rand): void => {
  for (const g of groups) {
    const mind = g.owl;
    if (g.kind !== 'owl' || !mind || g.state !== 'ground' || !sleepsNow(world)) continue;
    mind.ringed = false;
    const [a] = g.members, wet = (world.conditions?.rain ?? 0) > 0.15;
    let flock: Group | undefined, near = SCOLD.hears;
    for (const f of groups) if (f.kind === 'bird' && !isApart(f) && (mind.scolded > 0 || !f.called)) /* who was whistled for is on its way */ { const [b] = f.members, d = Math.hypot(b.x - a.x, b.z - a.z); if (d < near) { near = d; flock = f; } }
    if (mind.scolded <= 0) {
      if (mind.rest > 0 || wet || !flock || (flock.state !== 'ground' && flock.state !== 'fly')) continue;
      mind.scolded = within(SCOLD.lasts, rand); mind.rest = mind.scolded + within(SCOLD.again, rand);
      flock.called = { x: a.x, z: a.z, left: mind.scolded }; flock.tired = undefined;
      continue;
    }
    if (!flock || near > SCOLD.near) continue;
    // Each on its own, sharp and quick, all facing it.
    for (const b of flock.members) if (b.sat) {
      mind.ringed = true;
      const by = Math.atan2(a.x - b.x, a.z - b.z);
      if (b.spot?.high) b.spot.yaw = by;
      if (rand() < dt * 0.9) world.voice?.('chink', b, 0.1);
    }
  }
};
