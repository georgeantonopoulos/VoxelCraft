/**
 * Wildlife behaviour: pure simulation (no rendering), unit-testable.
 *
 * Each species is a small state machine with steering:
 *  - Birds: flocks (boids) that wander above the canopy, land together to feed,
 *    hop on the ground, and burst into the air when the player approaches.
 *  - Deer: herds that graze (head down), amble to new spots, turn alert to watch
 *    an approaching player and bolt away together when it gets too close.
 *  - Hares: sit and nibble, move in a few hops, freeze when someone comes near,
 *    then bolt in a zigzag.
 *  - Boars: a small sounder rooting in the soil. They let you come nearer than deer,
 *    then one may rush at you and break off (a bluff) before they all run.
 *  - Butterflies: each on its own crooked way just above the grass, resting now
 *    and then with slowly beating wings.
 *  - Fish: schools that cruise under the surface of rivers and the sea, dart away
 *    from the player and occasionally leap.
 *  - Rootling: a forest spirit that leads the player to the nearest dormant Root
 *    Hollow, waiting whenever the player falls behind.
 *
 * World queries go through `WildlifeWorld` so the sim can run against the real
 * terrain or a flat test world.
 */

import type { PackMind } from './pack';
import { CALLED, enough, hearing, towards } from './called';
import { gaveUp, isFree, move, moverOf, MOVERS, openWay, wayFrom, type Going, type Solid } from './going';
import { NEEDS, dryWay, newNeeds, nextPlace, seekWater, wantsCover, wariness, type Needs } from './needs';

export interface WildlifeWorld {
  /** Ground height (m) at a column. */
  groundAt(x: number, z: number): number;
  /** Water surface height, or null when the column is dry. */
  waterAt(x: number, z: number): number | null;
  /** The nearest brook within `reach` metres of its edge: a place in the middle of it. Brooks are stepped over, and drunk from. */
  brook?(x: number, z: number, reach: number): { x: number; z: number } | null;
  /** Up to `n` places on branches of a tree near (x, z), if there is one with room. */
  perches?(x: number, z: number, n: number, rand: Rand): { x: number; y: number; z: number; tree?: number }[];
  /** A seed of this kind of tree falls here. */
  plantSeed?: (type: number, x: number, z: number) => void;
  /** 0..1: how suitable the biome at (x, z) is for a species. */
  habitat(kind: GroupKind, x: number, z: number): number;
  /** 0..1: how much there is to eat for it at (x, z). */
  food?(kind: GroupKind, x: number, z: number): number;
  /** 0..1: how far the grass at (x, z) has been eaten down. */
  eaten?(x: number, z: number): number;
  /** A mouth at (x, z) feeds for `dt` seconds. */
  graze?(kind: GroupKind, x: number, z: number, dt: number): void;
  /** The nearest animal of a kind that is hunted (hares, if not said). */
  prey?(x: number, z: number, reach: number, kind?: GroupKind): Agent | null;
  /** The nearest burning fire or torch, one in the player's hand too. */
  fire?(x: number, z: number, reach: number): { x: number; z: number } | null;
  /** Something is heard: a wolf that howls for so many seconds, or another pack far away that answers. */
  voice?(what: 'howl' | 'answer', from: Agent, seconds: number): void;
  /** An open flower to feed on near (x, z), of the same kind as `like` if it can be. */
  flower?(x: number, z: number, reach: number, rand: Rand, like?: string): { x: number; z: number; kind: string; head(): { x: number; y: number; z: number }; stands(): boolean } | null;
  /** How thick weed stands under water at a place, 0..1. */
  weed?(x: number, z: number): number;
  /** Pollen from one flower has reached another of its kind. */
  pollinated?(flower: { x: number; z: number; kind: string }, rand: Rand): void;
  /** A place under a tree near (x, z). */
  cover?(x: number, z: number, reach: number): { x: number; z: number } | null;
  /** Land healed by a woken hollow whose edge is within `within` metres of (x, z), if any. */
  haven?(x: number, z: number, within: number): { x: number; z: number; reach: number } | null;
  /** Daylight 0..1 and rain 0..1, now. */
  conditions?: { daylight: number; rain: number };
  /** Metres of sea or river over the ground here; 0 or less where it is dry. */
  depthAt?(x: number, z: number): number;
  /** Everything solid within `reach` of (x, z), put into `out` (emptied first), which is also the answer. */
  solids?(x: number, z: number, reach: number, out: Solid[]): Solid[];
  /** Exact walkable surface under (x, yHint, z), e.g. a physics ray (dug terrain included). Optional. */
  surfaceAt?(x: number, z: number, yHint: number): number | null;
}

export interface Agent {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  /** Gait / flap phase (radians) and animation amplitude. */
  phase: number; amp: number;
  /** 0..1 head lowered (grazing). */
  head: number;
  group: number;
  seed: number;
  /** Which body it wears (`body/species.ts`); its group decides how it behaves. */
  species?: string;
  /** Per-agent timers. */
  t: number;
  /** Birds: where this one will sit, and whether it sits there (`high`: off the ground, on a branch). */
  spot?: { x: number; y: number; z: number; high: boolean; yaw?: number; tree?: number; flower?: { x: number; z: number; kind: string; head(): { x: number; y: number; z: number }; stands(): boolean } };
  sat?: boolean;
  /** Birds: the kind of tree whose seed it carries. */
  seedOf?: number;
  /** Butterflies: the kind of flower whose pollen it carries. */
  pollen?: string;
  /** Walkers: height above the ground while leaping, below it (negative) while in the soil (metres). */
  air?: number;
  /** Wolves: seconds into its howl, and how long this one lasts. */
  call?: number; breath?: number;
  /** Grazing: the way it will turn for its next pace. */
  turn?: number;
  /** Birds: lean into the turn (radians). */
  roll?: number;
  /** How fast it is turning (radians per second, + to its left), and what it remembers of its way (`going.ts`). */
  turnRate?: number;
  going?: Going;
  groundY: number; groundX: number; groundZ: number;
}

export type FlockState = 'fly' | 'landing' | 'ground' | 'takeoff';
export type HerdState = 'graze' | 'walk' | 'alert' | 'flee' | 'charge' | 'drink' | 'rest' | 'stalk' | 'hunt' | 'pounce' | 'howl' | 'shadow' | 'lurk' | 'strike';

export type GroupKind = 'bird' | 'deer' | 'fish' | 'hare' | 'boar' | 'butterfly' | 'fox' | 'wolf' | 'pike';

export interface Group {
  kind: GroupKind;
  state: FlockState | HerdState | 'swim';
  timer: number;
  /** Wander target / flock centre goal. */
  tx: number; ty: number; tz: number;
  members: Agent[];
  /** Herds: what they lack and what they are after. */
  needs?: Needs;
  /** Hunters: 0 has just eaten .. 1 starving. */
  hunger?: number;
  /** Hunters: seconds until it tries for a hare again. */
  leave?: number;
  /** Wolves: what the pack has in mind. */
  pack?: PackMind;
  /** Has just taken fright (read and cleared by `spreadAlarm`). */
  alarm?: boolean;
  /** A whistle was heard from here; they are coming to look, for so many seconds more (`called.ts`). */
  called?: { x: number; z: number; left: number };
  /** Seconds until they mind the whistle again. */
  tired?: number;
  /** Hunters: what they have just let go. They run past it, not through it. */
  spared?: Agent;
  /** Those who found no way to where they are all going, how long ago, and where that was. */
  lost?: { x: number; z: number; who: Map<Agent, number> };
  /** Seconds until they think again about which way to run. */
  sure?: number;
  /** Birds: someone else's fright reached them. */
  startled?: boolean;
}

export interface RootlingState {
  active: boolean;
  agent: Agent;
  mode: 'wait' | 'lead' | 'arrive' | 'burrow';
  targetX: number; targetZ: number;
  timer: number;
  /** How often it has found no way on. */
  lost?: number;
}

export interface PlayerInfo { x: number; y: number; z: number; /** Horizontal speed (m/s), if known. */ speed?: number; /** An animal, not the player. */ beast?: boolean; /** Share of the usual distance at which animals mind them while they walk quietly (default 1). */ softly?: number; }

type Rand = () => number;

export const TUNING = {
  bird: { speed: 7, groundHop: 0.8, scatter: 10, scatterHigh: 4.5, takesSeed: 0.35, altitude: [9, 20] as [number, number] },
  deer: { walk: 1.3, run: 9.5, alertDist: 24, fleeDist: 14, calmDist: 45 },
  boar: { walk: 1.1, run: 7.5, alertDist: 15, fleeDist: 7, calmDist: 34, bluff: 0.6, stopShort: 2.4 },
  butterfly: { sees: 7, speed: 1.5, startle: 1.6, low: 0.45, high: 1.7, perch: 0.3 },
  hare: { hop: 1.5, run: 11, alertDist: 13, fleeDist: 6.5, calmDist: 32 },
  fish: { speed: 1.6, dart: 5.5, fleeDist: 4.5 },
  rootling: { speed: 3.4, runSpeed: 9, leadGap: 7, waitDist: 18, startDist: 10, arriveDist: 5 },
};

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function makeAgent(x: number, y: number, z: number, group: number, rand: Rand): Agent {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw: rand() * Math.PI * 2, pitch: 0,
    phase: rand() * Math.PI * 2, amp: 0, head: 0, group, seed: rand(), t: rand() * 3,
    groundY: y, groundX: x, groundZ: z,
  };
}

/** Ground height with a per-agent cache (terrain queries are not free). */
function ground(a: Agent, world: WildlifeWorld): number {
  if ((a.x - a.groundX) ** 2 + (a.z - a.groundZ) ** 2 > 0.6) {
    a.groundY = world.groundAt(a.x, a.z);
    a.groundX = a.x; a.groundZ = a.z;
  }
  return a.groundY;
}

// ---------------------------------------------------------------------------
// Birds
// ---------------------------------------------------------------------------

/** Give every bird of the flock its own place to land: branches of a tree near the goal, else open ground. */
function chooseSpots(g: Group, world: WildlifeWorld, rand: Rand): boolean {
  const branches = rand() < (wantsCover(world) ? 1 : 0.75) ? world.perches?.(g.tx, g.tz, g.members.length, rand) ?? [] : [];
  g.members.forEach((a, i) => {
    a.sat = false;
    const b = branches[i];
    if (b) { a.spot = { ...b, high: true }; return; }
    const dir = rand() * Math.PI * 2, r = 0.6 + Math.sqrt(rand()) * 2.6;
    const x = (branches[0]?.x ?? g.tx) + Math.cos(dir) * r, z = (branches[0]?.z ?? g.tz) + Math.sin(dir) * r;
    a.spot = { x, y: world.groundAt(x, z), z, high: false };
  });
  // Not into a trunk, a wall or a boulder.
  for (const a of g.members) if (!a.spot!.high && world.solids && !isFree(world, a.spot!.x, a.spot!.z, 0.25)) return false;
  return g.members.every((a) => a.spot!.high || world.waterAt(a.spot!.x, a.spot!.z) === null);
}

/** On the ground: hops between pecks. On a branch: sits and turns now and then. */
function sit(a: Agent, dt: number, world: WildlifeWorld, rand: Rand): void {
  a.t -= dt;
  a.pitch = 0; a.roll = 0;
  if (a.spot?.high) {
    a.vx = a.vy = a.vz = 0;
    const dx = a.spot.x - a.x, dy = a.spot.y - a.y, dz = a.spot.z - a.z, near = Math.min(1, dt / Math.max(1e-3, Math.hypot(dx, dy, dz)));
    a.x += dx * near; a.y += dy * near; a.z += dz * near;
    if (a.t <= 0) { a.t = 3 + rand() * 9; if (rand() < 0.4) a.spot.yaw = a.yaw + Math.PI * (rand() < 0.5 ? 1 : -1) * (0.6 + 0.4 * rand()); }
    if (a.spot.yaw !== undefined) { const by = wrapAngle(a.spot.yaw - a.yaw); a.yaw += Math.sign(by) * Math.min(Math.abs(by) * Math.min(1, dt * 12), 13 * dt); }
    a.head = 0;
    return;
  }
  if (a.t <= 0) {
    // One to three hops in a row, then a while of pecking or looking about.
    a.phase = a.phase > 0 && a.phase < 3 ? a.phase - 1 : 1 + Math.floor(rand() * 3);
    if (a.phase >= 1) {
      a.turn = a.yaw + (rand() - 0.5) * 1.6;
      a.vx = Math.sin(a.turn) * TUNING.bird.groundHop; a.vz = Math.cos(a.turn) * TUNING.bird.groundHop;
      a.vy = 1.35; a.t = 0.32; a.head = 0;
    } else { a.vx = a.vz = 0; a.t = 1.2 + rand() * 3; a.head = rand() < 0.65 ? 1 : 0; }
  }
  if (a.turn !== undefined) a.yaw += Math.max(-9 * dt, Math.min(9 * dt, wrapAngle(a.turn - a.yaw)));
  a.vy -= 9.8 * dt;
  a.x += a.vx * dt; a.z += a.vz * dt; a.y += a.vy * dt;
  const gy = ground(a, world);
  if (a.y <= gy) { a.y = gy; a.vy = 0; a.vx = a.vz = 0; }
}

const wood: Solid[] = [];
/** Trunks and crowns ahead are flown round, or over when it is high enough already. The tree it means to sit in lets it in. */
function dodge(a: Agent, dt: number, world: WildlifeWorld): void {
  const v = Math.hypot(a.vx, a.vz);
  wood.length = 0;
  if (v < 0.05) return;
  const sx = a.vx / v, sz = a.vz / v, sight = v * 1.3 + 1;
  let push = 0, lift = 0;
  for (const s of world.solids!(a.x + sx * sight * 0.5, a.z + sz * sight * 0.5, sight * 0.5 + 6, wood)) {
    const dx = (s.ax + s.bx) / 2 - a.x, dz = (s.az + s.bz) / 2 - a.z, on = dx * sx + dz * sz, by = dx * sz - dz * sx;
    const c = s.crown, own = !!a.spot && Math.hypot((s.ax + s.bx) / 2 - a.spot.x, (s.az + s.bz) / 2 - a.spot.z) < (c?.r ?? 0) + 1.5;
    const inCrown = !!c && !own && a.y > c.low - 0.5 && a.y < c.top + 0.5;
    if (!inCrown && !(a.y > s.low && a.y < s.top)) continue;
    const r = (inCrown ? c.r * 0.9 : Math.hypot(s.bx - s.ax, s.bz - s.az) / 2 + s.r) + 0.35, out = Math.hypot(dx, dz);
    if (on < 0 && out > r || on > sight + r || Math.abs(by) > r) continue;
    const close = 1 - Math.max(0, on - r) / (sight + 1);
    push -= (by >= 0 ? 1 : -1) * close * (1.2 - Math.abs(by) / r * 0.6) * v * 2.6;
    if (inCrown && a.y > (c.low + c.top) / 2) lift += close * 5;
  }
  push = Math.max(-v * 3, Math.min(v * 3, push));
  a.vx += sz * push * dt; a.vz -= sx * push * dt; a.vy += Math.min(6, lift) * dt;
}

/** Among the boughs it slips by: turned aside before one and never inside, whatever the flock wants (`wood` is from `dodge`). */
function clearOfBoughs(a: Agent, dt: number): void {
  // On its own bough it comes to sit.
  if (a.spot && Math.hypot(a.spot.x - a.x, a.spot.y - a.y, a.spot.z - a.z) < 0.6) return;
  for (const tree of wood) {
    const b = tree.boughs;
    if (!b || Math.hypot(tree.ax - a.x, tree.az - a.z) > (tree.crown?.r ?? 3) + 1) continue;
    for (let i = 0; i < b.length; i += 7) {
      const ux = b[i + 3] - b[i], uy = b[i + 4] - b[i + 1], uz = b[i + 5] - b[i + 2];
      const t = Math.max(0, Math.min(1, ((a.x - b[i]) * ux + (a.y - b[i + 1]) * uy + (a.z - b[i + 2]) * uz) / (ux * ux + uy * uy + uz * uz)));
      const dx = a.x - b[i] - ux * t, dy = a.y - b[i + 1] - uy * t, dz = a.z - b[i + 2] - uz * t, d = Math.hypot(dx, dy, dz), gap = d - b[i + 6] - 0.12;
      if (gap > 1.6 || d < 1e-4) continue;
      const nx = dx / d, ny = dy / d, nz = dz / d, into = -(a.vx * nx + a.vy * ny + a.vz * nz);
      // As hard as it must to stop short of it, and what is left of its way goes on along the bough, or over it.
      const hard = (into * into) / (2 * Math.max(0.04, gap));
      if (into > 0 && hard > 6) {
        const k = Math.min(into, hard * 1.3 * dt, 2.2), tx = a.vx + nx * into, ty = a.vy + ny * into, tz = a.vz + nz * into, tl = Math.hypot(tx, ty, tz);
        a.vx += nx * k + (tl > 0.3 ? (tx / tl) * k * 0.6 : 0); a.vy += ny * k + (tl > 0.3 ? (ty / tl) * k * 0.6 : k * 0.6); a.vz += nz * k + (tl > 0.3 ? (tz / tl) * k * 0.6 : 0);
      }
      if (gap < 0) { const by = Math.min(-gap, 7 * dt); a.x += nx * by; a.y += ny * by; a.z += nz * by; }
    }
  }
}

export function updateBirds(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.bird;
  g.timer -= dt;
  const m = g.members;
  let cx = 0, cy = 0, cz = 0;
  for (const a of m) { cx += a.x; cy += a.y; cz += a.z; }
  cx /= m.length; cy /= m.length; cz /= m.length;
  const pd = Math.hypot(player.x - cx, player.z - cz);
  hearing(g, dt);
  if (g.called && Math.hypot(g.called.x - cx, g.called.z - cz) > 18) {
    // Up from where they sit, and over there.
    if (g.state === 'ground') g.timer = 0;
    else if (g.state === 'fly' && Math.hypot(g.tx - g.called.x, g.tz - g.called.z) > 16) g.timer = 0;
  }

  if (g.state === 'fly') {
    // Wander: new goal every few seconds, sometimes come down to sit and feed.
    if (g.timer <= 0) {
      const a = rand() * Math.PI * 2, r = 25 + rand() * 40, haven = world.haven?.(cx, cz, NEEDS.havenReach);
      g.tx = cx + Math.cos(a) * r; g.tz = cz + Math.sin(a) * r;
      if (g.called) {
        const d = 8 + rand() * 6;
        g.tx = g.called.x + Math.cos(a) * d; g.tz = g.called.z + Math.sin(a) * d;
      } else if (haven && Math.hypot(haven.x - player.x, haven.z - player.z) < NEEDS.flockKeeps && rand() < 0.6) {
        // Healed land has the best seeds.
        const d = haven.reach * Math.sqrt(rand()) * 0.9;
        g.tx = haven.x + Math.cos(a) * d; g.tz = haven.z + Math.sin(a) * d;
      } else if (rand() < 0.75) {
        // Often back toward the player's part of the land, where the trees are near enough to sit in.
        const b = rand() * Math.PI * 2, d = 8 + rand() * 14;
        g.tx = player.x + Math.cos(b) * d; g.tz = player.z + Math.sin(b) * d;
      }
      g.ty = world.groundAt(g.tx, g.tz) + T.altitude[0] + rand() * (T.altitude[1] - T.altitude[0]);
      g.timer = g.called ? 2.5 + rand() * 2 : 6 + rand() * 8;
      if (rand() < (g.called ? 1 : wantsCover(world) ? 0.95 : 0.5) && Math.hypot(player.x - g.tx, player.z - g.tz) > T.scatterHigh + 3 && world.waterAt(g.tx, g.tz) === null && chooseSpots(g, world, rand)
        && m.every((b) => Math.hypot(player.x - b.spot!.x, player.z - b.spot!.z) > (b.spot!.high ? T.scatterHigh : T.scatter) + 1)) {
        g.state = 'landing'; g.timer = 25; g.ty = world.groundAt(g.tx, g.tz);
      }
    }
  } else if (g.state === 'landing') {
    if (m.every((a) => a.sat)) { g.state = 'ground'; g.timer = 14 + rand() * 26; if (g.called) enough(g); }
    else if (g.timer <= 0) { g.state = 'fly'; g.timer = 0; }
  } else if (g.state === 'takeoff' && g.timer <= 0) {
    g.state = 'fly'; g.timer = 0;
  }
  const wary = wariness(cx, cz, player, world);
  const scared = (a: Agent) => (a.sat ?? g.state === 'ground') && Math.hypot(player.x - a.x, player.z - a.z, a.spot?.high ? player.y - a.y : 0) < (a.spot?.high ? T.scatterHigh : T.scatter) * wary;
  // In the rain and at night they stay on their branches.
  if (g.state === 'ground' && g.timer <= 0 && wantsCover(world) && m.some((a) => a.spot?.high)) g.timer = 8 + rand() * 8;
  const fright = m.some(scared);
  if ((g.state === 'ground' || g.state === 'landing') && ((g.state === 'ground' && (g.timer <= 0 || g.startled)) || fright)) {
    g.alarm = fright;
    g.state = 'takeoff'; g.timer = 1.2 + rand() * 0.6;
    g.ty = cy + 14;
    const away = Math.max(1, pd);
    g.tx = cx + ((cx - player.x) / away) * 22; g.tz = cz + ((cz - player.z) / away) * 22;
    // One after the other, not all on the same beat.
    for (const a of m) { a.spot = undefined; a.t = a.sat === false ? 0 : rand() * 0.35; a.sat = false; }
  }

  g.startled = false;
  if (g.state === 'fly') for (const a of m) a.spot = undefined;

  for (const a of m) {
    if (g.state === 'ground' || (g.state === 'landing' && a.sat)) { sit(a, dt, world, rand); continue; }
    if (g.state === 'takeoff' && a.t > 0) { a.t -= dt; if (a.t <= 0) { a.vy = 3.2; a.y += 0.05; } continue; }

    if (g.state === 'landing' && a.spot) {
      // Each to its own place: come in slightly high, brake, settle.
      const dx = a.spot.x - a.x, dz = a.spot.z - a.z, flat = Math.hypot(dx, dz);
      const dy = a.spot.y + Math.min(2.5, Math.max(0, flat - 0.6) * 0.35) - a.y, d = Math.hypot(dx, dy, dz);
      if (flat < 0.12 && Math.abs(a.spot.y - a.y) < 0.15) {
        a.vx = a.vy = a.vz = 0; // the last hand's breadth is `sit`'s
        a.sat = true; a.t = 0.8 + rand() * 2; a.head = 0; a.phase = 0; a.turn = undefined;
        // From a tree it takes a seed along; where it next feeds on the ground, it hides it and forgets.
        if (a.spot.high) { if (a.spot.tree !== undefined && rand() < T.takesSeed) a.seedOf = a.spot.tree; }
        else if (a.seedOf !== undefined) { world.plantSeed?.(a.seedOf, a.x, a.z); a.seedOf = undefined; }
        continue;
      }
      const want = Math.min(T.speed, 0.7 + d * 1.5), k = Math.min(1, dt * (d < 3 ? 7 : 2.5));
      a.vx += ((dx / d) * want - a.vx) * k; a.vy += ((dy / d) * want - a.vy) * k; a.vz += ((dz / d) * want - a.vz) * k;
      // Up a slope it comes in over the ground, not along it.
      const low = flat > 1.5 ? world.groundAt(a.x + a.vx * 0.4, a.z + a.vz * 0.4) + 0.9 - a.y : 0;
      if (low > 0) a.vy = Math.max(a.vy, Math.min(5, low * 4));
    } else {
      // Boids: separation, alignment, cohesion + goal seeking.
      let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0;
      for (const b of m) {
        if (b === a) continue;
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 2.2) { sx += dx / (d2 + 0.1); sy += dy / (d2 + 0.1); sz += dz / (d2 + 0.1); }
        ax += b.vx; ay += b.vy; az += b.vz;
      }
      const n = Math.max(1, m.length - 1);
      const speed = g.state === 'takeoff' ? T.speed * 1.3 : T.speed;
      let gx = g.tx - a.x, gy = g.ty - a.y, gz = g.tz - a.z;
      const gl = Math.hypot(gx, gy, gz) + 1e-3;
      gx /= gl; gy /= gl; gz /= gl;
      a.vx += (sx * 1.4 + (ax / n - a.vx) * 0.5 + (cx - a.x) * 0.25 + gx * speed * 0.9) * dt * 1.6;
      a.vy += (sy * 1.4 + (ay / n - a.vy) * 0.5 + (cy - a.y) * 0.25 + gy * speed * 0.9) * dt * 1.6;
      a.vz += (sz * 1.4 + (az / n - a.vz) * 0.5 + (cz - a.z) * 0.25 + gz * speed * 0.9) * dt * 1.6;
      const v = Math.hypot(a.vx, a.vy, a.vz);
      if (v > speed) { a.vx *= speed / v; a.vy *= speed / v; a.vz *= speed / v; }
      // Clear of the ground, eased so it never jumps up.
      const low = ground(a, world) + 2.5 - a.y;
      if (low > 0) a.vy = Math.max(a.vy, Math.min(4, 1 + low * 2));
    }
    if (world.solids) dodge(a, dt, world);
    a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt;
    if (world.solids) clearOfBoughs(a, dt);
    // (The ground height is remembered over a metre or so: near its own spot that would hold it off a slope.)
    if (!a.spot || Math.hypot(a.spot.x - a.x, a.spot.z - a.z) > 1.5) {
      const under = world.groundAt(a.x, a.z);
      if (a.y < under) a.y = Math.min(under, a.y + 7 * dt);
    }
    const flat = Math.hypot(a.vx, a.vz), before = a.yaw;
    if (flat > 0.3) { const by = wrapAngle(Math.atan2(a.vx, a.vz) - a.yaw); a.yaw += Math.sign(by) * Math.min(Math.abs(by) * Math.min(1, dt * 6), 9 * dt); }
    const bank = Math.max(-0.9, Math.min(0.9, -wrapAngle(a.yaw - before) / Math.max(dt, 1e-3) * 0.55));
    a.roll = (a.roll ?? 0) + (bank - (a.roll ?? 0)) * Math.min(1, dt * 5);
    a.pitch += (Math.atan2(a.vy, flat + 0.5) * 0.6 - a.pitch) * Math.min(1, dt * 8);
    // How hard it beats its wings: hard to climb, hardly to come down.
    const beats = a.vy > 0.5 || g.state === 'takeoff' ? 1 : a.vy < -0.8 ? 0.1 : 0.55;
    a.amp += (beats - a.amp) * Math.min(1, dt * 4);
    a.head = 0;
  }
}

// ---------------------------------------------------------------------------
// Deer
// ---------------------------------------------------------------------------

/** The whole herd runs from the player: straight off, or where the land lets them (`not`: a way that has just proved shut). */
export function takeFlight(g: Group, player: PlayerInfo, rand: Rand, world?: WildlifeWorld, not?: number): void {
  const n = g.members.length, cx = g.members.reduce((s, a) => s + a.x, 0) / n, cz = g.members.reduce((s, a) => s + a.z, 0) / n;
  g.state = 'flee'; g.alarm = true; g.timer = 6 + rand() * 3;
  g.sure = 1;
  let { way, far } = world ? wayFrom(world, cx, cz, player, 60, not) : { way: Math.atan2(cx - player.x, cz - player.z), far: 60 };
  const near = Math.hypot(player.x - cx, player.z - cz);
  if (world && far < CORNERED) {
    // Water or rock on all sides: past them, where there is room beside them, or at bay until there is.
    const to = Math.atan2(player.x - cx, player.z - cz);
    let past = 0;
    if (near < 20) for (const turn of [0.35, -0.35, 0.65, -0.65]) { const open = openWay(world, cx, cz, to + turn, near + 25); if (open > past) { past = open; way = to + turn; } }
    if (past < near + 6) { g.state = 'alert'; g.timer = g.sure = 2 + rand() * 2; g.tx = cx; g.tz = cz; return; }
    far = past;
  }
  g.tx = cx + Math.sin(way) * Math.max(8, far); g.tz = cz + Math.cos(way) * Math.max(8, far);
}

/** Less open ground than this in front of them (m) is no way to run. */
const CORNERED = 10;
/** Seconds a failure to get there is held against the place. */
const HEEDS = 8;
/** Notes who has given up on the way to (g.tx, g.tz); the answer: how many have, of late. */
export const lostOnTheWay = (g: Group, dt: number): number => {
  if (!g.lost || Math.hypot(g.lost.x - g.tx, g.lost.z - g.tz) > 0.5) g.lost = { x: g.tx, z: g.tz, who: new Map() };
  const { who } = g.lost;
  for (const [a, t] of who) if (t + dt > HEEDS) who.delete(a); else who.set(a, t + dt);
  for (const a of g.members) if (gaveUp(a)) who.set(a, 0);
  return who.size;
};

/** Of a few ways to turn, the one with the most grass left a step ahead. */
const freshest = (a: Agent, turn: number, world: WildlifeWorld, rand: Rand): number => {
  let best = a.yaw + (rand() - 0.5) * turn;
  if (!world.eaten) return best;
  let least = world.eaten(a.x + Math.sin(best) * 1.5, a.z + Math.cos(best) * 1.5);
  for (let i = 0; i < 2 && least > 0.1; i++) {
    const yaw = a.yaw + (rand() - 0.5) * turn * 2, e = world.eaten(a.x + Math.sin(yaw) * 1.5, a.z + Math.cos(yaw) * 1.5);
    if (e < least) { least = e; best = yaw; }
  }
  return best;
};

export function updateDeer(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand, T: { walk: number; run: number; alertDist: number; fleeDist: number; calmDist: number } = TUNING.deer): void {
  g.timer -= dt;
  const m = g.members;
  let cx = 0, cz = 0;
  for (const a of m) { cx += a.x; cz += a.z; }
  cx /= m.length; cz /= m.length;
  const pd = Math.hypot(player.x - cx, player.z - cz);

  const needs = g.needs ??= newNeeds(rand);
  hearing(g, dt);
  const curious = g.called && (player.speed ?? 0) <= CALLED.quiet ? CALLED.trust : 1;
  const wary = wariness(cx, cz, player, world) * curious, alertDist = T.alertDist * wary, fleeDist = T.fleeDist * wary;
  needs.thirst = g.state === 'drink' ? Math.max(0, needs.thirst - dt / 12) : Math.min(1, needs.thirst + dt / NEEDS.thirstEvery);

  if (g.state === 'graze' && needs.thirst > NEEDS.thirsty) seekWater(needs, cx, cz, world, rand);
  // Nothing left where they stand: on to the next place.
  const grazes = g.kind === 'deer'; // boars and the fox move as herds too, but do not eat grass
  if (grazes && g.state === 'graze' && world.eaten && g.timer > 1 && m.reduce((n, a) => n + world.eaten!(a.x, a.z), 0) > 0.6 * m.length) g.timer = 1;

  // Herd decisions.
  g.sure = Math.max(0, (g.sure ?? 0) - dt);
  if (g.state !== 'flee' && pd < fleeDist && g.sure === 0) {
    if (g.called) enough(g);
    takeFlight(g, player, rand, world);
  } else if (g.state === 'flee') {
    const there = Math.hypot(g.tx - cx, g.tz - cz) < 9;
    if ((g.timer <= 0 || there) && pd > T.calmDist) { g.state = 'alert'; g.timer = 3; }
    // Still after them, or at the end of the open ground they ran for: on, wherever there is room now.
    else if (g.sure === 0 && (pd < alertDist && g.timer <= 0 || pd < T.calmDist && there)) takeFlight(g, player, rand, world);
  } else if (pd < alertDist && g.state !== 'alert') {
    g.state = 'alert'; g.timer = 4 + rand() * 4;
  } else if (g.state === 'alert' && g.timer <= 0 && g.called) {
    const to = towards(g, cx, cz);
    if (to && dryWay(cx, cz, to.x, to.z, world)) { g.state = 'walk'; g.tx = to.x; g.tz = to.z; g.timer = CALLED.comes; }
    // They have come, or cannot: a long look, and it is over.
    else { g.timer = 9 + rand() * 5; enough(g); }
  } else if (g.state === 'walk' && g.called && Math.hypot(g.tx - cx, g.tz - cz) < 3) {
    g.state = 'alert'; g.timer = 0.1;
  } else if (g.state === 'alert' && g.timer <= 0) {
    g.state = pd < alertDist ? 'walk' : 'graze';
    g.timer = 5;
    if (g.state === 'walk') {
      // Calmly move away from the watcher.
      const { way, far } = wayFrom(world, cx, cz, player, 25);
      g.tx = cx + Math.sin(way) * far; g.tz = cz + Math.cos(way) * far;
    }
  } else if (g.state === 'graze' && g.timer <= 0) {
    const to = nextPlace(g.kind, needs, cx, cz, alertDist + 4, player, world, rand);
    needs.aim = to.aim; needs.water = to.water;
    g.state = 'walk'; g.tx = to.x; g.tz = to.z;
    g.timer = 6 + Math.hypot(to.x - cx, to.z - cz) / T.walk * 1.4;
  } else if (g.state === 'walk' && (g.timer <= 0 || Math.hypot(g.tx - cx, g.tz - cz) < 3)) {
    const there = g.timer > 0;
    if (!there && needs.aim === 'drink') needs.search = undefined; // no way through to that bank: look again
    g.state = there && needs.aim === 'drink' ? 'drink' : there && needs.aim === 'shelter' ? 'rest' : 'graze';
    // On the way to healed land they only stop for a mouthful.
    const passing = there && needs.aim === 'haven' && !world.haven?.(cx, cz, 0);
    g.timer = passing ? 2 + rand() * 4 : g.state === 'drink' ? 14 + rand() * 10 : 10 + rand() * 18;
  } else if ((g.state === 'drink' || g.state === 'rest') && g.timer <= 0) {
    if (g.state === 'rest' && wantsCover(world, g.kind)) g.timer = 8 + rand() * 12;
    else { g.state = 'graze'; g.timer = 1 + rand() * 4; }
  }

  const body = moverOf(g.kind), shun = [player, g.spared];
  for (let i = 0; i < m.length; i++) {
    const a = m[i];
    a.t -= dt;
    let desired = 0, atWater = false;
    let dirX = 0, dirZ = 0, far = Infinity, face = false;
    if (g.state === 'flee' || g.state === 'walk') {
      // Individual offset around the herd goal keeps them spread out.
      const out = m.length > 1 ? 3 : 0, ox = Math.cos(a.seed * 40) * out, oz = Math.sin(a.seed * 40) * out;
      dirX = g.tx + ox - a.x; dirZ = g.tz + oz - a.z;
      desired = g.state === 'flee' ? T.run * (0.9 + a.seed * 0.2) : T.walk;
      far = Math.hypot(dirX, dirZ);
      if (far < 1) desired = 0;
      else if (g.state === 'walk') desired = Math.min(desired, 0.3 + far * 0.6);
    } else if (g.state === 'graze') {
      // Step a pace every few seconds while grazing.
      if (a.t <= 0) { a.t = 3 + rand() * 5; a.turn = grazes ? freshest(a, 1.2, world, rand) : a.yaw + (rand() - 0.5) * 1.2; }
      if (a.t < 0.7) { const to = a.turn ?? a.yaw; desired = 0.5; dirX = Math.sin(to); dirZ = Math.cos(to); } // one pace, then graze
    } else if (g.state === 'drink' && needs.water) {
      // Down to the water's edge, each a little apart, and no further.
      // First its own place along the bank, then down to the water, facing it.
      const wx = needs.water.x - g.tx, wz = needs.water.z - g.tz, wl = Math.hypot(wx, wz) + 1e-3, fx = wx / wl, fz = wz / wl;
      const aside = (i - (m.length - 1) / 2) * 2.3 - ((a.z - g.tz) * fx - (a.x - g.tx) * fz), side = Math.sign(aside);
      const wetAt = (x: number, z: number) => world.waterAt(x, z) !== null || !!world.brook?.(x, z, 0);
      // A brook can be stepped over: each goes to what is nearest to itself, from the side it stands on.
      const brook = world.waterAt(needs.water.x, needs.water.z) === null ? world.brook?.(a.x, a.z, 16) ?? null : null;
      const bx = brook ? brook.x - a.x : fx, bz = brook ? brook.z - a.z : fz, bl = Math.hypot(bx, bz);
      const ox = bl > 0.05 ? bx / bl : fx, oz = bl > 0.05 ? bz / bl : fz;
      const wetAhead = brook ? !!world.brook?.(a.x, a.z, 1.1) : wetAt(a.x + fx * 1.1, a.z + fz * 1.1);
      const canSide = Math.abs(aside) > 0.35 && !wetAt(a.x - fz * side * 1.1, a.z + fx * side * 1.1);
      if (canSide) { dirX = -fz * side + (wetAhead ? 0 : ox * 0.7); dirZ = fx * side + (wetAhead ? 0 : oz * 0.7); }
      else { dirX = ox; dirZ = oz; }
      atWater = !canSide && wetAhead;
      face = atWater;
      if (!atWater) desired = T.walk * 0.7;
    } else if (g.state === 'alert') {
      // Frozen, head up: the body stays where its feet are and only the head follows (`body/species.ts`).
    }
    // Separation from herd mates.
    for (const b of m) {
      if (b === a) continue;
      const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
      if (d2 < 2.5 && d2 > 1e-4) { dirX += (dx / d2) * 1.5; dirZ += (dz / d2) * 1.5; }
    }
    const heading = Math.hypot(dirX, dirZ) > 1e-3 ? Math.atan2(dirX, dirZ) : a.yaw;
    move(a, body, { way: heading, far, speed: desired, quick: g.state === 'flee', face, settles: g.state === 'walk', mates: m, shun }, dt, world);
    const ns = Math.hypot(a.vx, a.vz);
    // Gait: phase advances with distance; amplitude from speed.
    a.phase += ns * dt * (ns > 4 ? 2.4 : 5.5);
    a.amp += (Math.min(1, ns / 2.5) - a.amp) * Math.min(1, dt * 5);
    const wantHead = (g.state === 'graze' || atWater) && ns < 0.2 ? 1 : 0;
    a.head += (wantHead - a.head) * Math.min(1, dt * (wantHead ? 1.2 : 5));
    if (g.state === 'graze' && a.head > 0.7) world.graze?.(g.kind, a.x + Math.sin(a.yaw), a.z + Math.cos(a.yaw), dt);
    a.pitch = 0;
  }
  // No way there for half of them: somewhere else, then.
  if (lostOnTheWay(g, dt) * 2 >= m.length) {
    g.lost = undefined;
    if (g.state === 'walk') g.timer = 0;
    else if (g.state === 'flee') takeFlight(g, player, rand, world, Math.atan2(g.tx - cx, g.tz - cz));
    else if (g.state === 'drink') { g.state = 'graze'; g.timer = 2; needs.search = undefined; }
  }
}

// ---------------------------------------------------------------------------
// Boars
// ---------------------------------------------------------------------------

/** A herd like the deer, except that the first of them may stand up to whoever comes too close. */
export function updateBoars(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.boar, [first] = g.members;
  const reach = Math.hypot(player.x - first.x, player.z - first.z);
  if (g.state === 'charge') {
    g.timer -= dt;
    // It runs straight at you, and thinks better of it at the last moment, or when something stands between.
    if (g.timer > 0 && reach > T.stopShort && !gaveUp(first)) {
      const M = MOVERS.boar;
      for (const a of g.members) {
        a.head = 0;
        move(a, M, a === first ? { way: Math.atan2(player.x - a.x, player.z - a.z), far: reach, speed: Math.min(T.run, Math.sqrt(2 * M.brake * 0.8 * Math.max(0.1, reach - T.stopShort * 0.75))), quick: true } : { way: a.yaw, speed: 0, mates: g.members }, dt, world);
      }
      return;
    }
    takeFlight(g, player, rand, world);
  } else if (g.state !== 'flee' && reach < T.fleeDist * wariness(first.x, first.z, player, world)) {
    // Too close: it makes up its mind once, to charge or to run.
    if (reach > T.stopShort + 1 && rand() < T.bluff) { g.state = 'charge'; g.timer = 2.4; return; }
    takeFlight(g, player, rand, world);
  }
  updateDeer(g, dt, player, world, rand, T);
}

// ---------------------------------------------------------------------------
// Butterflies
// ---------------------------------------------------------------------------

/** Each flies alone: `t` is the time left before it changes its mind, `amp` the height it wants, `sat` when it rests. */
export function updateButterflies(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.butterfly;
  for (const a of g.members) {
    a.t -= dt;
    const near = Math.hypot(player.x - a.x, player.z - a.z);
    const startled = near < T.startle && (player.speed ?? 0) > 0.4;
    if (a.sat && (a.t <= 0 || startled)) { a.sat = false; a.t = 2 + rand() * 6; a.amp = T.low + rand() * (T.high - T.low); a.spot = undefined; if (startled) a.yaw = Math.atan2(a.x - player.x, a.z - player.z); }
    // Dug up or burnt from under it: off it goes, with nothing to land on.
    if (a.spot?.flower && !a.spot.flower.stands()) { a.spot = undefined; a.sat = false; a.t = 1 + rand() * 2; }
    if (a.sat && a.spot?.flower) Object.assign(a, a.spot.flower.head()); // it rides the flower in the wind
    if (a.sat) { a.vx = a.vy = a.vz = 0; a.pitch = 0; a.roll = 0; continue; }
    const gy = ground(a, world);
    if (a.t <= 0) {
      if (a.spot === undefined && rand() < 0.6) {
        const f = world.flower?.(a.x, a.z, T.sees, rand, a.pollen);
        if (f) { a.spot = { ...f.head(), high: true, flower: f }; a.t = 16; }
        else { a.spot = { x: a.x, y: gy, z: a.z, high: false }; a.t = 6; }
      }
      else { a.spot = undefined; a.t = 2 + rand() * 5; a.amp = T.low + rand() * (T.high - T.low); }
    }
    // A crooked way: two slow swings and a quick one, never quite where it was going.
    a.phase += dt;
    const p = a.phase + a.seed * 50;
    let turn = Math.sin(p * 1.7) * 1.6 + Math.sin(p * 4.3 + 1) * 2.4 + Math.sin(p * 0.6) * 0.8;
    const hx = g.tx - a.x, hz = g.tz - a.z, home = Math.hypot(hx, hz);
    if (home > 7) turn += wrapAngle(Math.atan2(hx, hz) - a.yaw) * 1.5;
    if (world.waterAt(a.x + a.vx, a.z + a.vz) !== null && home > 0.5) turn += wrapAngle(Math.atan2(hx, hz) - a.yaw) * 3;
    a.yaw = wrapAngle(a.yaw + turn * dt);
    const spot = a.spot, landing = spot !== undefined;
    if (spot?.flower) {
      Object.assign(spot, spot.flower.head());
      // To a flower: still crooked, but it gets there, and drops onto it from just above.
      const fx = spot.x - a.x, fz = spot.z - a.z, d = Math.hypot(fx, fz), near01 = Math.max(0, 1 - d / 1.2);
      a.yaw = wrapAngle(a.yaw + (wrapAngle(Math.atan2(fx, fz) - a.yaw) * (2.5 + 6 * near01) - turn * 0.6 * near01) * dt);
      const go = T.speed * Math.min(0.9, 0.12 + d * 0.8), up = spot.y + 0.04 * near01 + 0.35 * Math.min(1, d) - a.y;
      const k = Math.min(1, dt * (4 + 5 * near01));
      a.vx += ((d > 0.02 ? (fx / d) * near01 + Math.sin(a.yaw) * (1 - near01) : 0) * go - a.vx) * k;
      a.vz += ((d > 0.02 ? (fz / d) * near01 + Math.cos(a.yaw) * (1 - near01) : 0) * go - a.vz) * k;
      a.vy += (Math.max(-0.9, Math.min(1.2, up * 2.2)) + 0.45 * (1 - near01) * Math.sin(p * 21) - a.vy) * Math.min(1, dt * 12);
      a.x += a.vx * dt; a.y = Math.max(gy + 0.12, a.y + a.vy * dt); a.z += a.vz * dt;
      a.pitch = 0.35 * (1 - near01); a.roll = Math.max(-0.5, Math.min(0.5, -turn * 0.1)) * (1 - near01);
      if (d < 0.06 && Math.abs(a.y - spot.y) < 0.07) {
        a.sat = true; a.x = spot.x; a.y = spot.y; a.z = spot.z; a.t = 5 + rand() * 9;
        if (a.pollen === spot.flower.kind) world.pollinated?.(spot.flower, rand);
        a.pollen = spot.flower.kind;
        // Where there is food is where they stay.
        g.tx += (spot.x - g.tx) * 0.3; g.tz += (spot.z - g.tz) * 0.3;
      }
      continue;
    }
    const pace = T.speed * (landing ? 0.35 : 0.7 + 0.5 * Math.sin(p * 2.3));
    const want = gy + (landing ? T.perch : a.amp + 0.3 * Math.sin(p * 1.1));
    // It is lifted by every wing beat and drops between them.
    const lift = Math.max(-1.1, Math.min(1.4, (want - a.y) * 1.6)) + (landing ? 0.1 : 0.55) * Math.sin(p * 21);
    a.vx += (Math.sin(a.yaw) * pace - a.vx) * Math.min(1, dt * 4);
    a.vz += (Math.cos(a.yaw) * pace - a.vz) * Math.min(1, dt * 4);
    a.vy += (lift - a.vy) * Math.min(1, dt * 14);
    a.x += a.vx * dt; a.y = Math.max(gy + 0.12, a.y + a.vy * dt); a.z += a.vz * dt;
    a.pitch = 0.35; a.roll = Math.max(-0.6, Math.min(0.6, -turn * 0.14));
    if (landing && Math.abs(a.y - gy - T.perch) < 0.06) { a.sat = true; a.t = 4 + rand() * 12; }
  }
}

// ---------------------------------------------------------------------------
// Hares
// ---------------------------------------------------------------------------

/** Each hare is its own animal: `t` is the time left in what it is doing, `amp` its heading. */
export function updateHares(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.hare;
  g.timer -= dt;
  const [first] = g.members;
  const pd = Math.min(...g.members.map((a) => Math.hypot(player.x - a.x, player.z - a.z)));
  // A walker gets close; someone running is noticed from further off.
  const hurry = Math.min(1, (player.speed ?? 0) / 7), wary = wariness(first.x, first.z, player, world);
  if (g.state !== 'flee' && pd < T.fleeDist * wary * (0.7 + 0.9 * hurry)) { g.state = 'flee'; g.alarm = true; g.timer = 3 + rand() * 2; for (const a of g.members) a.t = 0; }
  else if (g.state === 'flee' && g.timer <= 0 && pd > T.calmDist) { g.state = 'alert'; g.timer = 3 + rand() * 3; }
  else if (g.state === 'graze' && pd < T.alertDist * wary * (0.8 + 0.6 * hurry)) { g.state = 'alert'; g.timer = 2.5 + rand() * 3; }
  else if (g.state === 'alert' && g.timer <= 0 && pd > T.alertDist * wary * 0.8) { g.state = 'graze'; g.timer = 0; }

  for (const a of g.members) {
    a.t -= dt;
    let want = 0;
    if (g.state === 'flee') {
      if (a.t <= 0) {
        // A sharp turn every second or so, never back toward the danger.
        a.t = 0.5 + rand() * 0.7;
        // Cornered, it doubles back past the danger: `move` goes round whoever it is.
        a.amp = wayFrom(world, a.x, a.z, player, 14).way + (rand() - 0.5) * 1.9;
      }
      want = T.run * (0.9 + a.seed * 0.2);
    } else if (g.state === 'graze') {
      if (a.t <= 0) {
        // Nibble for a while, then a few hops to the next bite, not too far from the others.
        const hops = Math.hypot(a.vx, a.vz) < 0.1 && rand() < 0.6;
        a.t = hops ? 0.6 + rand() * 1.4 : 3 + rand() * 7;
        a.head = hops ? 0 : 1;
        const home = Math.hypot(first.x - a.x, first.z - a.z) > 7;
        if (hops) a.amp = home ? Math.atan2(first.x - a.x, first.z - a.z) : freshest(a, 2.4, world, rand);
      }
      if (a.head > 0.5 && Math.hypot(a.vx, a.vz) < 0.1) world.graze?.(g.kind, a.x + Math.sin(a.yaw) * 0.25, a.z + Math.cos(a.yaw) * 0.25, dt);
      want = a.head > 0.5 ? 0 : T.hop;
    }
    move(a, MOVERS.hare, { way: a.amp, speed: want, quick: g.state === 'flee', mates: g.members, shun: [player] }, dt, world);
    // Nothing that way: another.
    if (gaveUp(a)) { a.amp = a.yaw + Math.PI * (0.6 + rand() * 0.8); a.t = 0.8; }
    a.pitch = 0;
  }
}

// ---------------------------------------------------------------------------
// Fish
// ---------------------------------------------------------------------------

export function updateFish(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.fish;
  g.timer -= dt;
  const m = g.members;
  let cx = 0, cz = 0;
  for (const a of m) { cx += a.x; cz += a.z; }
  cx /= m.length; cz /= m.length;
  if (g.timer <= 0) {
    // New cruise target inside water.
    let best = -1;
    for (let k = 0; k < 6 && best < 0.5; k++) { // weed when there is some: food, and a place to hide
      const ang = rand() * Math.PI * 2, r = 4 + rand() * 12;
      const tx = cx + Math.cos(ang) * r, tz = cz + Math.sin(ang) * r, weed = world.weed?.(tx, tz) ?? 1;
      if (weed > best && world.waterAt(tx, tz) !== null && world.groundAt(tx, tz) < (world.waterAt(tx, tz) ?? 0) - 1) { best = weed; g.tx = tx; g.tz = tz; }
    }
    g.timer = 4 + rand() * 6;
  }
  const shy = T.fleeDist * wariness(cx, cz, player, world);
  for (const a of m) {
    const surface = world.waterAt(a.x, a.z);
    const bed = world.groundAt(a.x, a.z);
    const pdx = a.x - player.x, pdz = a.z - player.z;
    const pd = Math.hypot(pdx, pdz);
    let dx = g.tx - a.x + Math.cos(a.seed * 50) * 1.5, dz = g.tz - a.z + Math.sin(a.seed * 50) * 1.5;
    let speed = T.speed;
    if (pd < shy && Math.abs(player.y - a.y) < 4) { dx = pdx; dz = pdz; speed = T.dart; }
    for (const b of m) {
      if (b === a) continue;
      const sx = a.x - b.x, sz = a.z - b.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.5 && d2 > 1e-5) { dx += (sx / d2) * 0.6; dz += (sz / d2) * 0.6; }
    }
    // Where the school is going it hangs in the water, instead of going round and round the place.
    const far = Math.hypot(dx, dz), hangs = speed === T.speed && far < 1.6;
    if (hangs) { speed = far < 0.7 ? 0 : T.speed * 0.35; g.timer = Math.min(g.timer, 2); }
    move(a, MOVERS.fish, { way: Math.atan2(dx, dz), far, speed, quick: speed > T.speed, settles: speed <= T.speed }, dt, world);
    if (gaveUp(a)) g.timer = 0; // no water that way
    const ns = Math.hypot(a.vx, a.vz);
    // Depth: cruise between bed and surface; occasional leap.
    a.t -= dt;
    if (surface !== null) {
      const cruise = Math.max(bed + 0.3, surface - 0.5 - a.seed * 0.8);
      if (a.t <= 0 && rand() < 0.02) { a.vy = Math.sqrt(2 * 9.8 * (Math.max(0, surface - a.y) + 0.35 + rand() * 0.4)); a.t = 8 + rand() * 20; } // from any depth, clear of the water
      if (a.vy !== 0) {
        a.vy -= 9.8 * dt; a.y += a.vy * dt;
        if (a.y < cruise && a.vy < 0) { a.vy = 0; }
        a.pitch = Math.atan2(a.vy, Math.max(0.5, ns)) * 0.8;
      } else {
        a.y += (cruise - a.y) * Math.min(1, dt * 1.5);
        a.pitch = 0;
      }
    }
    a.phase += dt * (6 + ns * 6);
    a.amp = 0.6 + Math.min(0.8, ns / T.dart);
  }
}

// ---------------------------------------------------------------------------
// Rootling guide
// ---------------------------------------------------------------------------

const smooth01 = (x: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Returns true on the frame the rootling reaches the hollow with the player. */
export function updateRootling(r: RootlingState, dt: number, player: PlayerInfo, world: WildlifeWorld): boolean {
  if (!r.active) return false;
  const T = TUNING.rootling;
  const a = r.agent;
  r.timer -= dt;
  const pd = Math.hypot(player.x - a.x, player.z - a.z);
  const td = Math.hypot(r.targetX - a.x, r.targetZ - a.z);
  let arrived = false;
  let want = 0, way = a.yaw;

  // It comes up out of the soil, and only then sets off.
  const rising = r.mode !== 'burrow' && (a.air ?? 0) < 0;
  if (rising) a.air = Math.min(0, (a.air ?? 0) + dt * 0.6);

  if (r.mode === 'wait') {
    way = Math.atan2(player.x - a.x, player.z - a.z);
    if (pd < T.startDist && !rising) r.mode = 'lead';
  } else if (r.mode === 'lead') {
    if (pd > T.waitDist) {
      r.mode = 'wait';
    } else if (td < T.arriveDist) {
      r.mode = 'arrive'; r.timer = 2.5;
    } else {
      // Stay a few strides ahead: stroll while the player hangs back, run as
      // they close in, and sprint past if they overtake (always faster than them).
      const pt = Math.hypot(r.targetX - player.x, r.targetZ - player.z);
      const urge = Math.max(1 - smooth01(pd, T.leadGap * 0.4, T.leadGap), pt < td ? 1 : 0);
      const top = Math.max(T.runSpeed, (player.speed ?? 0) * 1.3);
      want = T.speed + (top - T.speed) * urge;
      way = Math.atan2(r.targetX - a.x, r.targetZ - a.z);
    }
  } else if (r.mode === 'arrive') {
    // A little dance, then burrow into the ground at the hollow.
    way = a.yaw + 1;
    if (r.timer <= 0) { r.mode = 'burrow'; r.timer = 1.8; arrived = pd < 18; }
  } else if (r.mode === 'burrow') {
    a.air = (a.air ?? 0) - dt * 0.6;
    if (r.timer <= 0) r.active = false;
  }

  // In the soil it stays where it is.
  if (r.mode === 'burrow') { a.vx = a.vz = 0; a.turnRate = 0; }
  else move(a, MOVERS.rootling, { way, far: r.mode === 'lead' ? td : Infinity, speed: want, quick: want > T.speed, face: want === 0, shun: [player], close: true }, dt, world);
  // It tries the other side; then it goes by its own way, through the soil, and comes up nearer to you.
  if (gaveUp(a) && r.mode === 'lead') { r.lost = (r.lost ?? 0) + 1; if (r.lost > 1) { r.mode = 'burrow'; r.timer = 1.8; } }
  const speed = Math.hypot(a.vx, a.vz);
  // Running: bounding gait (the shader reads this from the head channel).
  const run = smooth01(speed, 4.5, 7);
  a.head = run;
  const walkRate = speed * 3.3;
  a.phase += dt * (speed > 0 ? walkRate + (13 + speed * 0.4 - walkRate) * run : r.mode === 'arrive' ? 14 : 2);
  a.amp += ((speed > 0 || r.mode === 'arrive' ? 1 : 0.15) - a.amp) * Math.min(1, dt * 6);
  return arrived;
}
