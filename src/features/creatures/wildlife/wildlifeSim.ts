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

import type { Lure } from './trout';
import type { Doings } from '../body/doings';
import type { Bond } from './bond';
import type { PackMind } from './pack';
import type { OwlMind } from './owl';
import { WAYS, cry, keepWatch, looksRound, lookUp, lying, onTrail, potter, rubs, runTo, setOff, settle, stampOn, takeNotice, warn, within } from './ways';
import { CALLED, enough, hearing, towards } from './called';
import { gaveUp, isFree, move, moverOf, MOVERS, openWay, wayFrom, type Going, type Solid } from './going';
import { boxes, updateBout, type Bout } from './boxing';
import { endLeg } from './round';
import { senses } from './scent';
import { findsHer, grownOf, strays, inTheirSteps, mindsTheWay, leftBehind, motherOf, moverOfYoung, whimOf } from './young';
import { awake, feedsFor, liesFor, steppedOut } from './hours';
import { FEAST, leave, minds, type Feast } from './feast';
import { NEEDS, dryWay, newNeeds, nextPlace, parched, seekWater, wantsCover, wariness, type Needs } from './needs';

export interface WildlifeWorld {
  /** Ground height (m) at a column. */
  groundAt(x: number, z: number): number;
  /** Water surface height, or null when the column is dry. */
  waterAt(x: number, z: number): number | null;
  /** The nearest brook within `reach` metres of its edge: a place in the middle of it. Brooks are stepped over, and drunk from. */
  brook?(x: number, z: number, reach: number): { x: number; z: number } | null;
  /** Up to `n` places on branches of a tree near (x, z), if there is one with room. */
  perches?(x: number, z: number, n: number, rand: Rand): { x: number; y: number; z: number; tree?: number }[];
  /** The same for one that wants a stout bough near the trunk; `yaw`: the way it looks when it sits across it. */
  roosts?(x: number, z: number, n: number, rand: Rand): { x: number; y: number; z: number; yaw: number; /** The foot of its tree. */ root?: { x: number; z: number } }[];
  /** The nearest food laid out for birds under the open sky that no other flock is after (`keep`: only the one they are at). */
  feast?(x: number, z: number, reach: number, who: object, keep?: string): Feast | null;
  /** A beak in it for so many seconds; true when that was the last of it. */
  peck?(id: string, dt: number): boolean;
  /** How near whoever lays it may stand while they eat (m). */
  nerve?(): number;
  /** Whether a tree still stands with its foot here. */
  treeAt?(x: number, z: number): boolean;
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
  /** The nearest fire that stays where it is, for whoever would lie down beside it; `front`: the way its mouth looks, when it has one. */
  hearth?(x: number, z: number, reach: number): { x: number; y: number; z: number; front?: number } | null;
  /** 0..1: how much stands over the ground at (x, z). */
  wooded?(x: number, z: number): number;
  /** Something is heard: a wolf that howls for so many seconds, another pack far away that answers, a deer that barks, a boar that huffs, a small bird's thin note or its scolding, an owl. */
  voice?(what: 'howl' | 'answer' | 'bark' | 'huff' | 'seep' | 'cheep' | 'chink' | 'hoot' | 'kewick', from: Agent, seconds: number): void;
  /** A small bird sings from its branch. */
  sings?(from: Agent): void;
  /** An open flower to feed on near (x, z), of the same kind as `like` if it can be. */
  flower?(x: number, z: number, reach: number, rand: Rand, like?: string): { x: number; z: number; kind: string; head(): { x: number; y: number; z: number }; stands(): boolean } | null;
  /** How thick weed stands under water at a place, 0..1. */
  weed?(x: number, z: number): number;
  /** Which way the river runs at a place, and how fast (m/s). */
  current?(x: number, z: number): { x: number; z: number };
  /** Somebody's line on the water. */
  lure?(): Lure | null;
  /** A fish has taken something off the water here. */
  ring?(x: number, z: number): void;
  /** Pollen from one flower has reached another of its kind. */
  pollinated?(flower: { x: number; z: number; kind: string }, rand: Rand): void;
  /** A place under a tree near (x, z). */
  cover?(x: number, z: number, reach: number): { x: number; z: number } | null;
  /** Land healed by a woken hollow whose edge is within `within` metres of (x, z), if any. */
  haven?(x: number, z: number, within: number): { x: number; z: number; reach: number } | null;
  /** Daylight 0..1 and rain 0..1, now; how high the sun stands (-1..1), and whether it is still climbing. */
  conditions?: { daylight: number; rain: number; sun?: number; rising?: boolean };
  /** The way the wind goes, one metre long. */
  wind?: { readonly x: number; readonly z: number };
  /** Metres of sea or river over the ground here; 0 or less where it is dry. */
  depthAt?(x: number, z: number): number;
  /** Everything solid within `reach` of (x, z), put into `out` (emptied first), which is also the answer. */
  solids?(x: number, z: number, reach: number, out: Solid[]): Solid[];
  /** Exact walkable surface under (x, yHint, z), e.g. a physics ray (dug terrain included). Optional. */
  surfaceAt?(x: number, z: number, yHint: number): number | null;
}

export interface Agent extends Doings {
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
  spot?: { x: number; y: number; z: number; high: boolean; /** Beside food that was laid out. */ feast?: { x: number; z: number; id: string; /** It is eaten up or cleared away. */ gone?: boolean }; /** On somebody's hand. */ hand?: boolean; yaw?: number; tree?: number; root?: { x: number; z: number }; flower?: { x: number; z: number; kind: string; head(): { x: number; y: number; z: number }; stands(): boolean } };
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
  /** What it does by itself, where that is not what its group does: it has not noticed yet, waits for the one before, grazes among those that lie. */
  acts?: Group['state'];
  /** Following: it is where it should be. */
  there?: boolean;
  /** Seconds until the news reaches it; until it follows (or lies down); and how far behind the first it goes (m). */
  lag?: number; wait?: number; behind?: number;
  /** Cut off from the others, by a river say: seconds it still feeds where it is before it tries again, and how often it has tried. */
  apart?: number; tried?: number;
  /** One of those that lie down; how far down it is, 0..1. */
  lies?: boolean; low?: number;
  /** Small habits (`ways.ts`): seconds until the next and how long this one lasts, kept still by another's, the trunk it means to rub against, wet, just got up. */
  small?: number; lasts?: number; holds?: number; trunk?: { x: number; z: number; yaw: number; left: number }; soaked?: boolean; rested?: boolean;
  /** Young (`young.ts`): its mother; seconds until it is hungry and until it has to play; what is left of a meal, and on which side of her; its game; on its way back to her. */
  mother?: Agent; lostFor?: number; waited?: number; nearest?: number; hungry?: number; playful?: number; suck?: number; flank?: number; play?: { left: number; side: number; wait: number; leap: number }; strayed?: boolean;
  /** Its nose is up: it smells somebody. */
  nosing?: boolean;
  /** Trout: the place it keeps, and where it hides; how far through a rise (0..1); how far aside it goes for a bite, and how far through that; it is after a feather on a line. */
  home?: { x: number; z: number }; hide?: { x: number; z: number }; rose?: number; aside?: number; took?: number; lured?: boolean; cut?: number;
  /** Feeding out in the open at an hour when they come out for it (`hours.ts`). */
  out?: boolean;
  /** How often it has been all round its round. */
  laps?: number;
  /** Meals it has had from somebody's hand, since it was last seen. */
  taken?: number;
  groundY: number; groundX: number; groundZ: number;
}

export type FlockState = 'fly' | 'landing' | 'ground' | 'takeoff';
export type HerdState = 'graze' | 'walk' | 'alert' | 'flee' | 'charge' | 'drink' | 'rest' | 'stalk' | 'hunt' | 'pounce' | 'howl' | 'shadow' | 'lurk' | 'strike' | 'lie' | 'lookBack' | 'press' | 'box' | 'stand';

export type GroupKind = 'bird' | 'deer' | 'fish' | 'hare' | 'boar' | 'butterfly' | 'fox' | 'wolf' | 'pike' | 'trout' | 'owl';
const IN_WATER: ReadonlySet<GroupKind> = new Set(['fish', 'pike', 'trout']);
/** Lives under water. */
export const swims = (kind: GroupKind): boolean => IN_WATER.has(kind);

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
  /** Owls: what it has in mind (`owl.ts`). */
  owl?: OwlMind;
  /** One that knows the player, or is about to: it lives by `bond.ts`. */
  bond?: Bond;
  /** A pair that lives in a nest box, and which: `nesting.ts` moves it, not the rules of its kind. */
  nest?: string;
  /** One bird on its way to a hand, on it, or going back: `onHand.ts` moves it. */
  onHand?: boolean;
  /** Has just taken fright (read and cleared by `spreadAlarm`). */
  alarm?: boolean;
  /** A whistle was heard from here; they are coming to look, for so many seconds more (`called.ts`). */
  called?: { x: number; z: number; left: number };
  /** Seconds until they mind the whistle again. */
  tired?: number;
  /** Seconds they still know who whistled, and do not mind the scent. Gone the moment they run. */
  knows?: number;
  /** Hunters: what they have just let go. They run past it, not through it. */
  spared?: Agent;
  /** Those who found no way to where they are all going, how long ago, and where that was. */
  lost?: { x: number; z: number; who: Map<Agent, number> };
  /** What frightened them, who of them saw it first, and what they were doing until then. */
  source?: { x: number; y: number; z: number }; first?: Agent; was?: Group['state'];
  /** Stamps the first still has in it, whether it speaks, and seconds until the next. */
  stamps?: number; speaks?: boolean; said?: boolean; next?: number;
  /** Looking back: seconds into it, how often they have gone on since the flight, and their pace then (m/s); and how long they stay jumpy. */
  back?: number; runs?: number; pace?: number; jumpy?: number;
  /** Where the first of them has walked, newest first. */
  trail?: { x: number; z: number }[];
  /** On their way off from somebody who stands there: they have looked at them enough. */
  leaving?: boolean;
  /** Seconds they have fed since they last lay down, and after how many they do. */
  fed?: number; tires?: number;
  /** Birds: food laid out that they are after, seconds until they look for some again, and until they want any. */
  feast?: Feast; peeks?: number; full?: number;
  /** Birds: they make for a tree to hide in. */
  hides?: boolean;
  /** Hares: how near they let somebody come (m); foxes: seconds they have been looked at. */
  nerve?: number; seen?: number;
  /** Hares: the two that box, and seconds until they feel like it again (`boxing.ts`). */
  bout?: Bout; boxes?: number;
  /** Hares: seconds until they mind a fox again that they have looked at, and that does nothing. */
  heeds?: number;
  /** Seconds until they think again about which way to run. */
  sure?: number;
  /** Birds: someone else's fright reached them. */
  startled?: boolean;
  /** They have the scent of somebody and have not seen them yet. */
  smells?: boolean;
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

export interface PlayerInfo { x: number; y: number; z: number; /** Horizontal speed (m/s), if known. */ speed?: number; /** An animal, not the player. */ beast?: boolean; /** It creeps up on something, or runs after it. */ hunts?: boolean; /** Share of the usual distance at which animals mind them while they walk quietly (default 1). */ softly?: number; /** They go crouched. */ low?: boolean; /** Something about them smells stronger than they do. */ masked?: boolean; }

type Rand = () => number;

export const TUNING = {
  bird: { speed: 7, groundHop: 0.8, scatter: 10, scatterHigh: 4.5, takesSeed: 0.35, altitude: [9, 20] as [number, number] },
  deer: { walk: 1.3, run: 9.5, alertDist: 24, fleeDist: 14, calmDist: 45 },
  boar: { walk: 1.1, run: 7.5, alertDist: 15, fleeDist: 7, calmDist: 34, bluff: 0.6, stopShort: 2.4 },
  butterfly: { sees: 7, speed: 1.5, startle: 1.6, low: 0.45, high: 1.7, perch: 0.3 },
  /** `nerve`: how near a walker comes before it bolts; `runner`: faster than this is running; `sees`: a fox this near moves it, this far it shows itself, and how surely (a second); `off`, `slips`: how fast and how far it moves away without haste; `heeds`: seconds until it minds the same fox again, if that does nothing. */
  hare: { hop: 1.5, run: 11, alertDist: 13, fleeDist: 6.5, calmDist: 32, nerve: [3, 5] as const, runner: 6.5, sees: [20, 45] as const, notices: 0.055, off: 4, slips: [10, 15] as const, heeds: [30, 60] as const },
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
function chooseSpots(g: Group, world: WildlifeWorld, rand: Rand, high = false): boolean {
  const branches = high || rand() < (wantsCover(world) ? 1 : 0.75) ? world.perches?.(g.tx, g.tz, g.members.length, rand) ?? [] : [];
  let bx = branches[0]?.x ?? g.tx, bz = branches[0]?.z ?? g.tz;
  // Seeds are picked where the grass is short: in long grass they would not see who comes, nor be seen.
  if (!branches.length && world.food) for (let k = 0, best = world.food('bird', bx, bz); k < 8; k++) {
    const w = rand() * Math.PI * 2, x = g.tx + Math.cos(w) * (3 + k), z = g.tz + Math.sin(w) * (3 + k), thick = world.food('bird', x, z);
    if (thick < best - 0.08) { best = thick; bx = x; bz = z; }
  }
  g.members.forEach((a, i) => {
    a.sat = false;
    const b = branches[i];
    if (b) { a.spot = { ...b, high: true }; return; }
    const dir = rand() * Math.PI * 2, r = 0.6 + Math.sqrt(rand()) * 2.6;
    const x = bx + Math.cos(dir) * r, z = bz + Math.sin(dir) * r;
    a.spot = { x, y: world.groundAt(x, z), z, high: false };
  });
  // Not into a trunk, a wall or a boulder.
  for (const a of g.members) if (!a.spot!.high && world.solids && !isFree(world, a.spot!.x, a.spot!.z, 0.25)) return false;
  return g.members.every((a) => a.spot!.high || world.waterAt(a.spot!.x, a.spot!.z) === null);
}

/** Round food that was laid out: as many as there is room for beside it, the others in a tree near by, or on the ground on the side away from whoever watches. */
function takeSeats(g: Group, f: Feast, world: WildlifeWorld, player: PlayerInfo, near: number, rand: Rand): boolean {
  const off = Math.atan2(f.z - player.z, f.x - player.x), rest = g.members.slice(f.seats.length), branches = rest.length ? (world.perches?.(f.x, f.z, rest.length, rand) ?? []).filter((b) => Math.hypot(player.x - b.x, player.z - b.z) > near + 1) : [];
  g.members.forEach((a, i) => {
    a.sat = false;
    const s = f.seats[i], b = branches[i - f.seats.length];
    if (s) { a.spot = { ...s, high: true, yaw: Math.atan2(f.x - s.x, f.z - s.z), feast: { x: f.x, z: f.z, id: f.id } }; return; }
    if (b) { a.spot = { ...b, high: true }; return; }
    const w = off + (rand() - 0.5) * 2.2, r = 1.6 + rand() * 1.6, x = f.x + Math.cos(w) * r, z = f.z + Math.sin(w) * r;
    a.spot = { x, y: world.groundAt(x, z), z, high: false };
  });
  return g.members.every((a) => a.spot!.high || world.waterAt(a.spot!.x, a.spot!.z) === null && (!world.solids || isFree(world, a.spot!.x, a.spot!.z, 0.25)));
}

/** On the ground: hops between pecks. On a branch: sits and turns now and then. */
function sit(a: Agent, dt: number, world: WildlifeWorld, rand: Rand): void {
  a.t -= dt;
  a.pitch = 0; a.roll = 0;
  if (a.spot?.high) {
    a.vx = a.vy = a.vz = 0;
    const dx = a.spot.x - a.x, dy = a.spot.y - a.y, dz = a.spot.z - a.z, near = Math.min(1, dt / Math.max(1e-3, Math.hypot(dx, dy, dz)));
    a.x += dx * near; a.y += dy * near; a.z += dz * near;
    const { feast } = a.spot;
    if (feast) {
      // Pecks, looks about, pecks; now and then it turns a little.
      if (feast.gone || (a.watch ?? 0) < 0) a.head = 0;
      else if (a.t <= 0) { a.head = a.head > 0.5 ? 0 : 1; a.t = a.head ? 0.9 + rand() * 1.6 : 0.4 + rand() * 1.1; if (!a.head) a.spot.yaw = Math.atan2(feast.x - a.x, feast.z - a.z) + (rand() - 0.5) * 0.9; }
      a.yaw += wrapAngle(a.spot.yaw! - a.yaw) * Math.min(1, dt * 9);
      return;
    }
    if (a.t <= 0) { a.t = 3 + rand() * 9; if (rand() < 0.4) a.spot.yaw = a.yaw + Math.PI * (rand() < 0.5 ? 1 : -1) * (0.6 + 0.4 * rand()); }
    if (a.spot.yaw !== undefined) { const by = wrapAngle(a.spot.yaw - a.yaw); a.yaw += Math.sign(by) * Math.min(Math.abs(by) * Math.min(1, dt * 12), 13 * dt); }
    a.head = 0;
    return;
  }
  if (a.vy === 0 && a.t > 0 && a.phase < 1) a.head = (a.watch ?? 0) < 0 ? 0 : 1; // peck, look, peck
  if (a.t <= 0) {
    // One to three hops in a row, then a while of pecking or looking about.
    a.phase = a.phase > 0 && a.phase < 3 ? a.phase - 1 : 1 + Math.floor(rand() * 3);
    if (a.phase >= 1) {
      a.turn = a.yaw + (rand() - 0.5) * 1.6;
      a.vx = Math.sin(a.turn) * TUNING.bird.groundHop; a.vz = Math.cos(a.turn) * TUNING.bird.groundHop;
      a.vy = 1.35; a.t = 0.32; a.head = 0;
    } else { a.vx = a.vz = 0; a.t = 1.2 + rand() * 3; a.phase = 0; }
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
      if (gap < 0) { const by = Math.min(-gap, Math.min(7, 1.5 + 1.3 * Math.hypot(a.vx, a.vy, a.vz)) * dt); // (just off its perch, no faster than it could hop)
        a.x += nx * by; a.y += ny * by; a.z += nz * by; }
    }
  }
}

/** Its own rules move it, not those of its kind: a friend, a pair with a nest box, one on a hand. Never counted, called or taken away with the rest. */
export const isApart = (g: Group): boolean => !!g.bond || !!g.nest || !!g.onHand;

/** What the air does with a bird that has made up its mind (vx, vy, vz): on by a step, round what stands there (not when it is `free` to go close), turned and leaning the way it flies. `up`: it has just taken off. */
export function flown(a: Agent, dt: number, world: WildlifeWorld, up: boolean, free = false): void {
  if (world.solids && !free) dodge(a, dt, world);
  a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt;
  if (world.solids && !free) clearOfBoughs(a, dt);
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
  const beats = a.vy > 0.5 || up ? 1 : a.vy < -0.8 ? 0.1 : 0.55;
  a.amp += (beats - a.amp) * Math.min(1, dt * 4);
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
  const wary = wariness(cx, cz, player, world), nerve = (world.nerve?.() ?? 0) * wary;
  minds(g, dt, { x: cx, z: cz }, player, nerve, world);
  if (g.called && Math.hypot(g.called.x - cx, g.called.z - cz) > 18) {
    // Up from where they sit, and over there.
    if (g.state === 'ground') g.timer = 0;
    else if (g.state === 'fly' && Math.hypot(g.tx - g.called.x, g.tz - g.called.z) > 16) g.timer = 0;
  }

  if (g.state === 'fly') {
    // There already: on over it, bending a little, or they mill about over one spot until the time is up.
    if (g.timer > 0 && Math.hypot(g.tx - cx, g.tz - cz) < 7) {
      const by = Math.atan2(m.reduce((n, a) => n + a.vx, 0), m.reduce((n, a) => n + a.vz, 0)) + (rand() - 0.5) * 1.8, on = 18 + rand() * 14;
      g.tx = cx + Math.sin(by) * on; g.tz = cz + Math.cos(by) * on;
      g.ty = world.groundAt(g.tx, g.tz) + T.altitude[0] + rand() * (T.altitude[1] - T.altitude[0]);
    }
    // Wander: new goal every few seconds, sometimes come down to sit and feed.
    if (g.timer <= 0) {
      const a = rand() * Math.PI * 2, r = 25 + rand() * 40, haven = world.haven?.(cx, cz, NEEDS.havenReach);
      g.tx = cx + Math.cos(a) * r; g.tz = cz + Math.sin(a) * r;
      if (g.called) {
        const d = 8 + rand() * 6;
        g.tx = g.called.x + Math.cos(a) * d; g.tz = g.called.z + Math.sin(a) * d;
      } else if (g.feast) {
        g.tx = g.feast.x; g.tz = g.feast.z;
      } else if (g.hides && g.source) {
        // Into a tree on the far side of what frightened them.
        const tree = world.cover?.(cx + (cx - g.source.x), cz + (cz - g.source.z), 25);
        if (tree) { g.tx = tree.x; g.tz = tree.z; }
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
      g.timer = g.called ? 2.5 + rand() * 2 : g.feast ? 1 + rand() : 6 + rand() * 8;
      // Over to what is laid out, and down to it.
      if (g.feast) { g.ty = world.groundAt(g.tx, g.tz) + 7; if (Math.hypot(g.tx - cx, g.tz - cz) < 26 && takeSeats(g, g.feast, world, player, Math.max(nerve, T.scatterHigh * wary), rand)) { g.state = 'landing'; g.timer = 25; g.ty = g.feast.y; } }
      else if (rand() < (g.called || g.hides ? 1 : wantsCover(world) ? 0.95 : 0.5) && Math.hypot(player.x - g.tx, player.z - g.tz) > T.scatterHigh + 3 && world.waterAt(g.tx, g.tz) === null && chooseSpots(g, world, rand, g.hides)
        && m.every((b) => Math.hypot(player.x - b.spot!.x, player.z - b.spot!.z) > (b.spot!.high ? T.scatterHigh : T.scatter) + 1)) {
        g.state = 'landing'; g.timer = 25; g.ty = world.groundAt(g.tx, g.tz);
      }
      g.hides = false;
    }
  } else if (g.state === 'landing') {
    if (m.every((a) => a.sat)) { g.state = 'ground'; g.timer = m.some((a) => a.spot?.feast?.gone) ? 1 : 14 + rand() * 26; if (g.called) enough(g); }
    else if (g.timer <= 0) { g.state = 'fly'; g.timer = 0; }
  } else if (g.state === 'takeoff' && g.timer <= 0) {
    g.state = 'fly'; g.timer = 0;
  }
  const eats = m.some((a) => a.spot?.feast);
  const scared = (a: Agent) => (a.sat ?? g.state === 'ground') && Math.hypot(player.x - a.x, player.z - a.z, a.spot?.high ? player.y - a.y : 0) < (a.spot?.high && !a.spot.feast ? T.scatterHigh * wary : eats ? nerve : T.scatter * wary);
  // In the rain and at night they stay on their branches.
  if (g.state === 'ground' && g.timer <= 0 && wantsCover(world) && !eats && m.some((a) => a.spot?.high)) g.timer = 8 + rand() * 8;
  if (g.state === 'ground' && g.feast) {
    // They stay by it; those who came down somewhere else before they saw it go over.
    g.timer = m.some((a) => a.spot?.feast) ? Math.max(g.timer, 4) : 0;
    const beaks = m.filter((a) => a.sat && a.spot?.feast && a.head > 0.5).length;
    // The last of it: a look round, and off.
    if (beaks && world.peck?.(g.feast.id, beaks * dt)) { g.full = FEAST.full; g.timer = 9; leave(g, 2 + rand() * 2); }
  }
  const fright = m.some(scared);
  if ((g.state === 'ground' || g.state === 'landing') && ((g.state === 'ground' && (g.timer <= 0 || g.startled)) || fright)) {
    if (fright && eats) { g.feast = undefined; g.full = Math.max(g.full ?? 0, FEAST.shy); }
    g.alarm = fright;
    g.state = 'takeoff'; g.timer = 1.2 + rand() * 0.6;
    g.ty = cy + 14;
    const away = Math.max(1, pd);
    g.tx = cx + ((cx - player.x) / away) * 22; g.tz = cz + ((cz - player.z) / away) * 22;
    // One sees it, says so, and is gone; the others after it, not all on the same beat.
    if (fright) { const saw = takeNotice(g, player, rand); g.first = saw; g.hides = true; if (!player.beast) world.voice?.('seep', saw, 0.3); }
    for (const a of m) { a.spot = undefined; a.t = a.sat === false ? 0 : fright ? a.lag! : rand() * 0.35; a.sat = false; a.watch = undefined; }
  }

  g.startled = false;
  if (g.state === 'ground') keepWatch(g, dt, 0, rand);
  if (g.state === 'fly') for (const a of m) { a.spot = undefined; a.sat = false; }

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
    flown(a, dt, world, g.state === 'takeoff', !!a.spot?.feast && Math.hypot(a.spot.x - a.x, a.spot.z - a.z) < 2.5);
    a.head = 0;
  }
}

// ---------------------------------------------------------------------------
// Deer
// ---------------------------------------------------------------------------

/** The whole herd runs from the player: straight off, or where the land lets them (`not`: a way that has just proved shut). */
export function takeFlight(g: Group, player: PlayerInfo, rand: Rand, world?: WildlifeWorld, not?: number): void {
  const all = grownOf(g), n = all.length, cx = all.reduce((s, a) => s + a.x, 0) / n, cz = all.reduce((s, a) => s + a.z, 0) / n;
  // Known to one, then to the next; who is running already runs on.
  if (g.state !== 'flee') takeNotice(g, player, rand);
  if (g.state !== 'flee' || g.pace) g.runs = 0;
  g.state = 'flee'; g.alarm = true; g.timer = 6 + rand() * 3;
  g.sure = 1; g.pace = undefined; g.leaving = false;
  let { way, far } = !world ? { way: Math.atan2(cx - player.x, cz - player.z), far: 60 } : runTo(g, cx, cz, player, world, rand, not) ?? wayFrom(world, cx, cz, player, 60, not);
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
  g.timer -= g.state === 'lie' ? dt / liesFor(g.kind, world) : dt; // (their hour wakes them, however long they meant to sleep)
  const m = g.members;
  // The herd is where those are that are together; one cut off counts for itself.
  let cx = 0, cz = 0, n = 0, pd = Infinity;
  for (const a of m) if (a.tried || a.mother && m.length > 1) pd = Math.min(pd, Math.hypot(player.x - a.x, player.z - a.z)); else { cx += a.x; cz += a.z; n++; }
  cx /= n; cz /= n;
  pd = Math.min(pd, Math.hypot(player.x - cx, player.z - cz));

  const needs = g.needs ??= newNeeds(rand), W = WAYS[g.kind], [lead] = m, leads = !!W.follows && m.length > 1;
  hearing(g, dt);
  findsHer(g, player, dt, world);
  const low = m.some((a) => (a.low ?? 0) > 0.5) ? W.lies?.wary ?? 1 : 1;
  const curious = g.called && (player.speed ?? 0) <= CALLED.quiet ? CALLED.trust : 1;
  // (Who has come to a whistle has looked at them, and minds the scent of them no more.)
  const sharp = senses(cx, cz, g.called || (g.knows ?? 0) > 0 ? { ...player, masked: true } : player, world), wary = wariness(cx, cz, player, world) * curious * sharp, alertDist = T.alertDist * wary * low, fleeDist = T.fleeDist * wary * low;
  needs.thirst = g.state === 'drink' ? Math.max(0, needs.thirst - dt / 12) : Math.min(1, needs.thirst + dt / NEEDS.thirstEvery);

  needs.shut = Math.max(0, (needs.shut ?? 0) - dt);
  if (g.state === 'drink') needs.vain = 0;
  if (g.state === 'graze' && needs.thirst > NEEDS.thirsty && !needs.shut) seekWater(needs, cx, cz, world, rand);
  // Nothing left where they stand: on to the next place.
  const grazes = g.kind === 'deer'; // boars and the fox move as herds too, but do not eat grass
  if (grazes && g.state === 'graze' && world.eaten && g.timer > 1 && m.reduce((n, a) => n + world.eaten!(a.x, a.z), 0) > 0.6 * m.length) g.timer = 1;
  // Full, they lie down.
  if (W.lies) {
    g.fed ??= rand() * W.lies.after[1]; g.tires ??= within(W.lies.after, rand);
    if (g.state === 'graze') g.fed += dt;
  }
  g.jumpy = Math.max(0, (g.jumpy ?? 0) - dt);

  // Herd decisions.
  g.sure = Math.max(0, (g.sure ?? 0) - dt);
  const chased = (player.speed ?? 0) > 2.5 && pd < alertDist, there = Math.hypot(g.tx - (leads && g.state === 'walk' ? lead.x : cx), g.tz - (leads && g.state === 'walk' ? lead.z : cz));
  // (On at a trot after the look back, somebody who comes after them makes them run at once.)
  if (g.state === 'flee' && g.pace ? pd < fleeDist || chased : g.state !== 'flee' && (pd < fleeDist || g.state === 'lookBack' && chased) && g.sure === 0) {
    if (g.called) enough(g);
    g.knows = 0;
    takeFlight(g, player, rand, world);
  } else if (g.state === 'flee') {
    // Far enough from somebody who does not come after them: they stop where one still sees them, wherever they were going.
    const done = g.timer <= 0 || there < 9 || !!W.looksBack && !g.pace && !player.beast && pd > T.alertDist * 1.4 && (player.speed ?? 0) < 4;
    if (done && W.looksBack && pd > alertDist * 1.15) { g.state = 'lookBack'; g.back = 0; g.timer = 1.2 + within(W.looksBack.looks, rand); }
    else if (done && pd > T.calmDist) { g.state = 'alert'; g.timer = 3; g.stamps = 0; }
    // Still after them, or at the end of the open ground they ran for: on, wherever there is room now.
    else if (g.sure === 0 && (pd < alertDist && g.timer <= 0 || pd < T.calmDist && there < 9)) takeFlight(g, player, rand, world);
  } else if (g.state === 'lookBack' && W.looksBack) {
    if (g.timer <= 0 && pd < T.calmDist && (g.runs ?? 0) < W.looksBack.times) {
      // Not far enough yet: on at a trot, and another look from there.
      g.runs = (g.runs ?? 0) + 1; g.state = 'flee'; g.pace = W.looksBack.pace; g.timer = 7; g.sure = 1;
      for (const a of m) a.wait = a === lead ? 0 : 0.2 + rand() * 1.3; // one by one
      if (there < 12) { const { way, far } = wayFrom(world, cx, cz, player, 25); g.tx = cx + Math.sin(way) * Math.max(8, far); g.tz = cz + Math.cos(way) * Math.max(8, far); }
    } else if (g.timer <= 0) { g.state = 'graze'; g.timer = 8 + rand() * 10; g.jumpy = W.looksBack.jumpy; g.speaks = false; }
  } else if (pd < alertDist && g.state !== 'alert' && !(g.state === 'walk' && g.leaving)) {
    lookUp(g, player, 4 + rand() * 4, rand);
    // Further off than they would have seen them: it came on the wind.
    g.smells = sharp > 1 && !g.called;
  } else if (g.state === 'alert' && g.timer <= 0 && g.called) {
    // By the place of the one that leads, as `there` goes: by the middle of the herd they had come and not come, sixteen times a second.
    const { x, z } = leads ? lead : { x: cx, z: cz }, to = towards(g, x, z);
    if (to && dryWay(x, z, to.x, to.z, world)) { g.state = 'walk'; g.leaving = false; g.tx = to.x; g.tz = to.z; g.timer = CALLED.comes; setOff(g, rand); }
    // They have come, or cannot: a long look, and it is over.
    else { g.timer = 9 + rand() * 5; enough(g); }
  } else if (g.state === 'walk' && g.called && there < 3) {
    g.state = 'alert'; g.timer = 0.1;
  } else if (g.state === 'alert' && g.timer <= 0) {
    g.state = pd < alertDist ? 'walk' : 'graze';
    g.timer = 5;
    if (g.state === 'walk') {
      // Calmly move away from the watcher.
      const { way, far } = wayFrom(world, cx, cz, player, 25);
      g.tx = cx + Math.sin(way) * far; g.tz = cz + Math.cos(way) * far;
      g.leaving = true; g.timer = 8 + far / T.walk * 1.4; setOff(g, rand);
    }
  } else if (g.state === 'graze' && W.lies && g.fed! > g.tires! * feedsFor(g.kind, world) && !parched(needs) && !wantsCover(world, g.kind) && !g.jumpy && ((g.hunger ?? 0) < 0.45 || awake(g.kind, world) < 0.4)) { // (nobody sleeps hungry, but at their hour of rest)
    g.state = 'lie'; g.timer = 10 + within(W.lies.lasts, rand); g.fed = 0; g.tires = undefined; settle(g, rand);
  } else if (g.state === 'lie' && (g.timer <= 0 || parched(needs, 0.95) || wantsCover(world, g.kind))) {
    g.state = 'graze'; g.timer = 8 + rand() * 8;
    for (const a of m) a.wait = rand() * 3; // they get up one by one
  } else if (g.state === 'graze' && g.timer <= 0) {
    const to = nextPlace(g.kind, needs, cx, cz, alertDist + 4, player, world, rand);
    needs.aim = to.aim; needs.water = to.water;
    g.state = 'walk'; g.leaving = false; g.tx = to.x; g.tz = to.z;
    g.timer = 8 + Math.hypot(to.x - cx, to.z - cz) / T.walk * 1.4;
    setOff(g, rand);
  } else if (g.state === 'walk' && (g.timer <= 0 || there < 3)) {
    const came = g.timer > 0;
    if (needs.aim === 'round' && needs.round && !g.leaving) endLeg(needs.round, came);
    if (!came && needs.aim === 'drink') { // no way through to that bank: look again, and then not for a while
      needs.search = undefined; needs.vain = (needs.vain ?? 0) + 1;
      if (needs.vain >= 2) { needs.vain = 0; needs.shut = NEEDS.shut; }
    }
    g.state = g.leaving ? 'graze' : came && needs.aim === 'drink' ? 'drink' : came && needs.aim === 'shelter' ? 'rest' : 'graze';
    if (g.state === 'rest') settle(g, rand);
    g.leaving = false;
    // On the way to healed land they only stop for a mouthful.
    const passing = came && needs.aim === 'haven' && !world.haven?.(cx, cz, 0);
    g.timer = passing ? 2 + rand() * 4 : came && needs.aim === 'round' && W.round && rand() < W.round.often ? within(W.round.stops, rand) : g.state === 'drink' ? 14 + rand() * 10 : 10 + rand() * 18;
  } else if ((g.state === 'drink' || g.state === 'rest') && g.timer <= 0) {
    if (g.state === 'rest' && wantsCover(world, g.kind)) g.timer = 8 + rand() * 12;
    else { g.state = 'graze'; g.timer = 1 + rand() * 4; }
  }

  const out = g.state === 'graze' && steppedOut(g.kind, world.wooded?.(cx, cz) ?? 1, world);
  const state = g.state, eases = state === 'graze' || state === 'lie' || state === 'rest';
  if (state === 'graze' || state === 'lie') keepWatch(g, dt, world.wooded?.(cx, cz) ?? 0, rand);
  // They keep their eyes on it as it moves.
  if ((state === 'alert' || state === 'lookBack' || state === 'flee') && pd < T.calmDist * 1.3 && (g.source = g.source ?? { x: 0, y: 0, z: 0 }) && (state !== 'alert' || pd < T.alertDist * 1.4)) { g.source.x = player.x; g.source.y = player.y; g.source.z = player.z; }
  if (state !== 'alert' || sharp <= 1) g.smells = false;
  if (state === 'alert') warn(g, pd > fleeDist && pd < alertDist && !player.beast && (player.speed ?? 0) > 0.3, dt, world, rand);
  else if (state === 'flee' && !player.beast) cry(g, dt, world, rand);
  if (state === 'lookBack') g.back = (g.back ?? 0) + dt;
  if (leads && state === 'walk' && g.trail && Math.hypot(lead.x - g.trail[0].x, lead.z - g.trail[0].z) > 0.6) { g.trail.unshift({ x: lead.x, z: lead.z }); g.trail.length = Math.min(g.trail.length, 90); }

  const body = moverOf(g.kind), shun = [player, g.spared];
  const grown = grownOf(g); // (nobody makes way for a child)
  for (let i = 0; i < m.length; i++) {
    const a = m[i];
    a.t -= dt; a.out = out; a.laps = needs.round?.laps;
    a.lag = Math.max(0, (a.lag ?? 0) - dt); a.wait = Math.max(0, (a.wait ?? 0) - dt);
    stampOn(a, dt);
    if (a.lag > 0 && (state === 'flee' || state === 'alert')) {
      // It does not know yet: it goes on with what it was at.
      a.acts ??= g.was; // (what *it* was at: the others may have set off while it still stood)
      if (a.habit) a.habit.t += dt;
      move(a, a.mother ? moverOfYoung(g.kind) : body, { way: a.yaw, speed: Math.hypot(a.vx, a.vz), mates: a.mother ? m : grown, shun, still: !!a.low }, dt, world);
      continue;
    }
    // What this one does: mostly what they all do.
    let s = state;
    if (a.apart && (a.apart = Math.max(0, a.apart - dt)) > 0 && (s === 'walk' || s === 'drink')) s = 'graze'; // cut off: it feeds where it is
    else if (s === 'walk' && leads && a.wait > 0) s = i && !g.leaving ? 'graze' : 'alert'; // (the first looks where to; nobody feeds on under the eyes of somebody they are leaving)
    else if (s === 'flee' && g.pace && a.wait > 0) s = 'lookBack';
    else if (s === 'graze' && !a.apart && leads && i > 0 && !a.mother && Math.hypot(lead.x - a.x, lead.z - a.z) > (a.acts === 'walk' ? 5 : 8)) s = 'walk';
    else if (s === 'lie' && !a.lies || s === 'drink' && a.mother) s = 'graze'; // (it has milk: it keeps by her while she drinks)
    a.acts = s === state ? undefined : s;
    a.gaze = (state !== 'walk' || i > 0) && (s === 'alert' || s === 'lookBack') ? g.source : undefined;
    // Nose up into the wind, each working it at its own beat.
    a.nosing = !!g.smells && s === 'alert';
    if (a.nosing && g.source) a.gaze = { x: g.source.x, y: g.source.y + pd * (0.3 + 0.07 * Math.sin(g.timer * 5 + a.seed * 20)), z: g.source.z };
    const mother = a.mother && motherOf(a, g), whim = mother ? whimOf(a, g, (eases || state === 'drink') && s !== 'walk' && !g.called && pd > alertDist, dt, world, rand) : null;
    if (whim) { a.led = true; if (whim.speed > 0 || whim.busy) a.head = Math.max(0, a.head - dt * 4); }
    const child = grown !== m && !mother && (a.holds ?? 0) > 0 ? m.find((b) => b.mother === a && b.habit?.what === 'suck') : undefined;
    if (child) a.gaze = Math.sin(g.timer * 0.9 + a.seed * 9) > 0 ? { x: child.x, y: child.y + 0.5, z: child.z } : undefined; // she looks round at it
    const busy = whim ? !!whim.busy : potter(a, g, eases && s !== 'walk' && !g.called && pd > alertDist, dt, world, rand);
    const down = lying(a, (state === 'lie' || state === 'rest') && !!a.lies && a.wait === 0 && !(mother && (a.low ?? 0) === 0 && (strays(a, mother, g) || a.air !== undefined || Math.hypot(a.vx, a.vz) > 0.3)) || state === 'graze' && !!a.low && a.wait > 0, dt, state === 'flee');
    if (a.lies && !down && !eases) a.lies = false;
    if (down && !eases) a.acts = 'lie'; // not up yet

    let desired = 0, atWater = false;
    let dirX = 0, dirZ = 0, far = Infinity, face = false;
    if (whim && !down) {
      dirX = whim.x; dirZ = whim.z; desired = whim.speed; far = whim.far; face = !!whim.face;
    } else if (down || busy) {
      // Lies, gets up, or is busy with itself.
    } else if (a.trunk) {
      dirX = a.trunk.x - a.x; dirZ = a.trunk.z - a.z; far = Math.hypot(dirX, dirZ);
      if (far > 0.12) desired = Math.min(T.walk * 0.7, 0.2 + far);
      else { dirX = Math.sin(a.trunk.yaw); dirZ = Math.cos(a.trunk.yaw); face = true; if (Math.abs(wrapAngle(a.trunk.yaw - a.yaw)) < 0.15) rubs(a, g, rand); }
      if (a.trunk && (a.trunk.left -= dt) < 0) a.trunk = undefined;
    } else if (s === 'walk' && leads && i > 0) {
      // Behind the first, each where the one before has walked; when that one stops, to where it feeds.
      const to = mother && inTheirSteps(a, mother, g) || (state === 'walk' ? onTrail(lead, g.trail ?? [], a.behind ?? 2) : lead);
      dirX = to.x - a.x; dirZ = to.z - a.z; far = Math.hypot(dirX, dirZ);
      if (mother) mindsTheWay(a, mother, dt);
      // Once in its place it stays there until that is a good step off: with one limit for both it stopped and set off several times a second.
      a.there = far < (a.there ? 0.95 : 0.5);
      if (!a.there) desired = Math.min(T.walk * (mother ? 3 : 1.35), 0.3 + far * 0.6); // (short legs: a child that has fallen behind runs)
      else if (mother && Math.hypot(mother.vx, mother.vz) > 0.25) desired = Math.hypot(mother.vx, mother.vz) * 0.9; // (at her heels: with her, not in fits and starts)
      else if (state === 'walk') a.acts = 'graze'; // where it should be: it takes a bite until the one before it goes on
      if (state === 'walk' && (a.going?.rests ?? 0) > 0.3) a.acts = 'graze'; // near enough, with the one before it still standing in between: the same
    } else if (state === 'walk' && s === 'alert' && i === 0) {
      dirX = g.tx - a.x; dirZ = g.tz - a.z; face = true;
      a.gaze = { x: g.tx, y: world.groundAt(g.tx, g.tz) + 1.2, z: g.tz };
    } else if (s === 'flee' || s === 'walk') {
      // Individual offset around the herd goal keeps them spread out.
      const out = m.length > 1 && !leads || s === 'flee' && m.length > 1 ? 3 : 0, by = mother ?? a, near = mother ? 1.2 : 0, ox = Math.cos(by.seed * 40) * out + near * Math.cos(a.seed * 90), oz = Math.sin(by.seed * 40) * out + near * Math.sin(a.seed * 90);
      dirX = g.tx + ox - a.x; dirZ = g.tz + oz - a.z;
      desired = s === 'flee' ? (g.pace ?? T.run) * (0.9 + by.seed * 0.2) : needs.aim === 'round' && W.round && !g.leaving && (g.hunger ?? 0) < 0.45 ? W.round.pace : T.walk;
      far = Math.hypot(dirX, dirZ);
      if (far < 1) desired = 0;
      else if (s === 'walk') desired = Math.min(desired, 0.3 + far * 0.6);
      const late = s === 'walk' && desired > 0 ? leftBehind(a, g, dt) : null;
      if (late) { desired = 0; a.acts = 'alert'; a.gaze = { x: late.x, y: late.y + 0.5, z: late.z }; g.timer += dt; } // she waits, and looks back for it
    } else if (s === 'graze') {
      // Step a pace every few seconds while grazing.
      if (a.t <= 0) { a.t = 3 + rand() * 5; a.turn = grazes ? freshest(a, 1.2, world, rand) : a.yaw + (rand() - 0.5) * 1.2; }
      if (a.t < 0.7 && (a.watch ?? 0) >= 0) { const to = a.turn ?? a.yaw; desired = 0.5; dirX = Math.sin(to); dirZ = Math.cos(to); } // one pace, then graze
    } else if ((s === 'lie' || s === 'rest') && a.lies && a.turn !== undefined) {
      dirX = Math.sin(a.turn); dirZ = Math.cos(a.turn); face = true; // turns to where it will look
    } else if (s === 'drink' && needs.water) {
      // Down to the water's edge, each a little apart, and no further.
      // First its own place along the bank, then down to the water, facing it.
      const wx = needs.water.x - g.tx, wz = needs.water.z - g.tz, wl = Math.hypot(wx, wz) + 1e-3, fx = wx / wl, fz = wz / wl;
      const aside = (i - (grown.length - 1) / 2) * 2.3 - ((a.z - g.tz) * fx - (a.x - g.tx) * fz), side = Math.sign(aside);
      const wetAt = (x: number, z: number) => world.waterAt(x, z) !== null || !!world.brook?.(x, z, 0);
      // A brook can be stepped over: each goes to what is nearest to itself, from the side it stands on.
      const brook = world.waterAt(needs.water.x, needs.water.z) === null ? world.brook?.(a.x, a.z, 16) ?? null : null;
      const bx = brook ? brook.x - a.x : fx, bz = brook ? brook.z - a.z : fz, bl = Math.hypot(bx, bz);
      const ox = bl > 0.05 ? bx / bl : fx, oz = bl > 0.05 ? bz / bl : fz;
      const wetAhead = brook ? !!world.brook?.(a.x, a.z, 1.1) : wetAt(a.x + fx * 1.1, a.z + fz * 1.1);
      const canSide = Math.abs(aside) > 0.35 && !wetAt(a.x - fz * side * 1.1, a.z + fx * side * 1.1);
      if (canSide) { dirX = -fz * side + (wetAhead ? 0 : ox * 0.7); dirZ = fx * side + (wetAhead ? 0 : oz * 0.7); }
      else { dirX = ox; dirZ = oz; }
      // In a corner of the bank the water it can reach lies to one side: that will do, or it would pace to and fro before the rest.
      const at = Math.atan2(ox, oz), by = canSide || wetAhead || brook ? undefined : [0.8, -0.8].find((o) => wetAt(a.x + Math.sin(at + o) * 1.7, a.z + Math.cos(at + o) * 1.7));
      if (by !== undefined) { dirX = Math.sin(at + by); dirZ = Math.cos(at + by); }
      atWater = !canSide && (wetAhead || by !== undefined);
      face = atWater;
      if (!atWater) desired = T.walk * 0.7;
    } else if (s === 'lookBack') {
      const w = looksRound(a, (g.back ?? 0) - a.seed * 0.7, g.pace ?? T.run * 0.8, player);
      dirX = Math.sin(w.way); dirZ = Math.cos(w.way); desired = w.speed; face = w.face;
    } else if (s === 'alert' && g.source) {
      // Frozen, head up: only the head follows (`body/species.ts`), unless it is right behind.
      dirX = g.source.x - a.x; dirZ = g.source.z - a.z;
      face = Math.abs(wrapAngle(Math.atan2(dirX, dirZ) - a.yaw)) > 1.7;
    }
    // Separation from herd mates.
    if (desired > 0 && !a.mother) for (const b of grown) {
      if (b === a) continue;
      const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
      if (d2 < 2.5 && d2 > 1e-4) { dirX += (dx / d2) * 1.5; dirZ += (dz / d2) * 1.5; }
    }
    const heading = Math.hypot(dirX, dirZ) > 1e-3 ? Math.atan2(dirX, dirZ) : a.yaw;
    // (While she walks on, near enough is not there yet: a child stopped at every bend and ran after her again.)
    const settles = s === 'walk' && !(mother && Math.hypot(mother.vx, mother.vz) > 0.25);
    move(a, a.mother ? moverOfYoung(g.kind) : body, { way: heading, far, speed: desired, quick: s === 'flee' || !!whim?.quick, face, settles, still: down || busy, mates: a.mother ? (a.suck !== undefined ? undefined : m) : grown, shun }, dt, world);
    const ns = Math.hypot(a.vx, a.vz);
    // Gait: phase advances with distance; amplitude from speed.
    a.phase += ns * dt * (ns > 4 ? 2.4 : 5.5);
    a.amp += (Math.min(1, ns / 2.5) - a.amp) * Math.min(1, dt * 5);
    const wantHead = (s === 'graze' && (a.watch ?? 0) >= 0 && !down && !busy && !whim && !a.trunk || atWater) && ns < 0.2 ? 1 : 0;
    a.head += (wantHead - a.head) * Math.min(1, dt * (wantHead ? 1.2 : 5));
    if (s === 'graze' && a.head > 0.7 && !a.mother) world.graze?.(g.kind, a.x + Math.sin(a.yaw), a.z + Math.cos(a.yaw), dt);
    a.pitch = 0;
  }
  // No way there for half of them: somewhere else, then.
  // Where one leads, it is that one who has to find it.
  const lost = lostOnTheWay(g, dt);
  // One that cannot get to the others stays on its own side a while, longer each time, instead of walking up and down the bank.
  if (leads) for (const a of m) if (a.tried && Math.hypot(lead.x - a.x, lead.z - a.z) < 8) { a.tried = undefined; a.apart = 0; }
  if (leads) for (const a of m) if (a !== lead && !a.mother && g.lost!.who.get(a) === 0 && (g.state === 'walk' || g.state === 'graze' || g.state === 'drink') && !dryWay(a.x, a.z, lead.x, lead.z, world)) { a.tried = (a.tried ?? 0) + 1; a.apart = Math.min(4, a.tried) * (25 + rand() * 20); }
  if (lost * 2 >= m.length || leads && g.state === 'walk' && g.lost?.who.has(lead)) {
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
/** From the very moment it makes up its mind: one frame in which nobody moved was a dead stop. */
const chargeOn = (g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, reach: number): void => {
  const T = TUNING.boar, M = MOVERS.boar, [first] = g.members;
  for (const a of g.members) {
    a.head = 0;
    lying(a, false, dt, true); stampOn(a, dt);
    move(a, M, a === first && !a.low ? { way: Math.atan2(player.x - a.x, player.z - a.z), far: reach, speed: Math.min(T.run, Math.sqrt(2 * M.brake * 0.8 * Math.max(0.1, reach - T.stopShort * 0.75))), quick: true } : { way: a.yaw, speed: 0, mates: g.members }, dt, world);
  }
};

export function updateBoars(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const T = TUNING.boar, [first] = g.members;
  const reach = Math.hypot(player.x - first.x, player.z - first.z);
  if (g.state === 'charge') {
    g.timer -= dt;
    // It runs straight at you, and thinks better of it at the last moment, or when something stands between.
    if (g.timer > 0 && reach > T.stopShort && !gaveUp(first)) {
      chargeOn(g, dt, player, world, reach);
      return;
    }
    takeFlight(g, player, rand, world);
  } else if (g.state !== 'flee' && reach < T.fleeDist * wariness(first.x, first.z, player, world) * senses(first.x, first.z, player, world)) {
    // Too close: it makes up its mind once, to charge or to run.
    if (reach > T.stopShort + 1 && rand() < T.bluff) { g.state = 'charge'; g.timer = 2.4; for (const a of g.members) Object.assign(a, { habit: undefined, trunk: undefined, acts: undefined, lag: 0 }); world.voice?.('huff', first, 0.35); chargeOn(g, dt, player, world, reach); return; }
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
  const T = TUNING.hare, W = WAYS.hare, L = W.looksBack!;
  g.timer -= g.state === 'lie' ? dt / liesFor('hare', world) : dt;
  const [first] = g.members;
  const pd = Math.min(...g.members.map((a) => Math.hypot(player.x - a.x, player.z - a.z)));
  // A walker gets close, for they trust to not being seen; someone running does not get so near, and a hunter is no walker.
  const pace = player.speed ?? 0, hurry = Math.min(1, pace / 7), wary = wariness(first.x, first.z, player, world) * senses(first.x, first.z, player, world);
  const bolts = player.beast ? T.fleeDist * (0.7 + 0.9 * hurry) : pace > T.runner ? T.fleeDist : (g.nerve ??= within(T.nerve, rand)) * wary;
  if (g.fed === undefined) {
    g.fed = rand() * W.lies!.after[1];
    // By day most of them lie in their form, a hollow in the long grass.
    if (g.state === 'graze' && (world.conditions?.daylight ?? 0) > 0.4 && awake('hare', world) <= 0.5 && rand() < W.lies!.byDay! && (world.food?.('hare', first.x, first.z) ?? 1) > 0.4) { g.state = 'lie'; g.timer = 100 + rand() * 260; settle(g, rand); for (const a of g.members) { a.wait = 0; a.low = 1; } }
  }
  g.tires ??= within(W.lies!.after, rand);
  if (g.state === 'graze') g.fed += dt;
  g.jumpy = Math.max(0, (g.jumpy ?? 0) - dt);
  g.sure = Math.max(0, (g.sure ?? 0) - dt);
  g.heeds = Math.max(0, (g.heeds ?? 0) - dt);

  const goes = (to: Group['state'], seconds: number): void => { g.state = to; g.timer = seconds; };
  const trots = g.state === 'flee' && !!g.pace, cornered = g.state === 'alert' && g.sure > 0;
  if (cornered) { /* at bay: it has looked, there is no way out, and it looks again when `sure` has run out */ }
  else if ((g.state !== 'flee' || trots) && (pd < bolts || player.beast && pace > 5 && pd < T.sees[0] * 1.3 && (g.state === 'stand' || g.state === 'walk') || (g.state === 'lookBack' || trots) && pace > 2.5 && pd < T.alertDist)) {
    takeFlight(g, player, rand, world);
    if ((g.state as string) === 'flee') g.timer = 3 + rand() * 2;
    g.nerve = undefined;
    for (const a of g.members) a.t = 0;
  } else if (g.state === 'flee') {
    const there = Math.hypot(g.tx - first.x, g.tz - first.z) < 6;
    if ((g.timer <= 0 || there || !g.pace && !player.beast && pace < 4 && pd > T.alertDist * 1.7) && pd > T.alertDist * 1.5) { goes('lookBack', 1.2 + within(L.looks, rand)); g.back = 0; }
    else if ((g.timer <= 0 || there) && g.sure === 0) { takeFlight(g, player, rand, world); g.timer = 3 + rand() * 2; }
  } else if (g.state === 'lookBack') {
    if (g.timer <= 0 && pd < T.calmDist && (g.runs ?? 0) < L.times) {
      const { way, far } = wayFrom(world, first.x, first.z, player, 20);
      g.runs = (g.runs ?? 0) + 1; goes('flee', 5); g.pace = L.pace; g.sure = 1;
      g.tx = first.x + Math.sin(way) * Math.max(8, far); g.tz = first.z + Math.cos(way) * Math.max(8, far);
      for (const a of g.members) a.t = 0;
    } else if (g.timer <= 0) { goes('graze', 0); g.jumpy = L.jumpy; for (const a of g.members) a.t = 0; }
  } else if (!player.beast && pd < T.alertDist * wary && g.state !== 'press' && !g.leaving) {
    takeNotice(g, player, rand); goes('press', 25);
  } else if (g.state === 'press') {
    if (pd > T.alertDist * Math.max(1, wary) * 1.25 || player.beast) goes('graze', 0); // (as far as its nose reaches, or it would lie down again at once)
    // Somebody who only stands there: it slips away in the end.
    else if (g.timer <= 0 && pace < 0.5) { slipOff(g, player, world, rand, T.slips); g.leaving = true; }
  } else if (player.beast && (g.state === 'stand' || g.state === 'walk')) {
    // Seen: it shows itself, and a hunter that knows it is seen has nothing to hope for. One that only lies there or goes its way is soon old news; from one that creeps on and on it moves away.
    if (pd > T.sees[1] + 5 || g.state === 'stand' && g.timer <= 0 && !player.hunts && pd > T.sees[0]) { goes('graze', 0); g.heeds = within(T.heeds, rand); }
    else if (g.state === 'walk' ? g.timer <= 0 || Math.hypot(g.tx - first.x, g.tz - first.z) < 2 : false) goes('stand', 6);
    else if (g.state === 'stand' && (pd < T.sees[0] || g.timer < -5) && g.sure === 0) slipOff(g, player, world, rand, T.slips);
  } else if (player.beast && pd < T.sees[1] && (!g.heeds || pd < T.sees[0] || player.hunts) && (g.state === 'graze' || g.state === 'lie') && rand() < dt * T.notices * (g.members.some((a) => (a.watch ?? 0) < 0) ? 2 : 0.6) * (pace > 1 ? 1 : 0.4)) {
    takeNotice(g, player, rand); goes('stand', 6);
  } else if (g.state === 'walk' || g.state === 'stand') {
    if (g.state === 'stand' || g.timer <= 0 || Math.hypot(g.tx - first.x, g.tz - first.z) < 2) { goes('graze', 0); g.leaving = false; for (const a of g.members) a.t = 0; }
  } else if (g.state === 'alert' && g.timer <= 0) goes('graze', 0);
  else if (g.state === 'graze' && g.fed > g.tires * feedsFor('hare', world) && !g.jumpy) { goes('lie', within(W.lies!.lasts, rand)); g.fed = 0; g.tires = undefined; settle(g, rand); }
  else if (g.state === 'lie' && g.timer <= 0) { goes('graze', 0); for (const a of g.members) { a.wait = rand() * 3; a.t = 0; } }

  const { state } = g;
  if (state === 'graze') keepWatch(g, dt, world.wooded?.(first.x, first.z) ?? 0, rand);
  if ((state === 'lookBack' || state === 'stand' || state === 'press') && (g.source ??= { x: 0, y: 0, z: 0 })) { g.source.x = player.x; g.source.y = player.y; g.source.z = player.z; }
  if (state === 'lookBack') g.back = (g.back ?? 0) + dt;

  updateBout(g, state === 'graze' && pd > T.alertDist * wary && !g.jumpy, dt, world, rand);

  for (const a of g.members) {
    a.t -= dt;
    a.lag = Math.max(0, (a.lag ?? 0) - dt); a.wait = Math.max(0, (a.wait ?? 0) - dt);
    if (a.lag > 0 && state !== 'graze' && state !== 'lie') {
      a.acts ??= g.was; // (what *it* was at: the others may have set off while it still stood)
      move(a, MOVERS.hare, { way: a.yaw, speed: Math.hypot(a.vx, a.vz), mates: g.members, shun: [player], still: !!a.low }, dt, world);
      continue;
    }
    a.acts = undefined;
    const bout = boxes(a, g, dt);
    if (bout) {
      a.acts = 'box'; a.gaze = undefined; a.head = 0; a.watch = Math.max(1, a.watch ?? 1); a.led = true; a.pitch = 0;
      lying(a, false, dt, false, 0.5);
      a.stand = bout.stand ? 1 : undefined;
      move(a, MOVERS.hare, { way: bout.way, far: bout.far, speed: bout.speed, face: bout.face, quick: true, still: bout.stand, mates: g.members.filter((o) => o !== g.bout!.a && o !== g.bout!.b), shun: g.members.filter((o) => o !== g.bout!.a && o !== g.bout!.b) }, dt, world);
      continue;
    }
    a.gaze = state === 'lookBack' || state === 'stand' || state === 'alert' ? g.source : undefined;
    const busy = potter(a, g, (state === 'graze' || state === 'lie') && pd > T.alertDist * wary && Math.hypot(a.vx, a.vz) < 0.1, dt, world, rand);
    const down = lying(a, state === 'press' || state === 'lie' && a.wait === 0 || state === 'graze' && !!a.low && a.wait > 0, dt, state === 'flee', 0.5);
    a.stand = state === 'stand' ? 1 : undefined;
    let want = 0, face = false, far = Infinity, way = a.amp;
    if (state === 'flee' && !(down && a.low! > 0.4)) {
      if (a.t <= 0) {
        // A sharp turn every second or so, about the way they are all going, never back toward the danger.
        a.t = 0.5 + rand() * 0.7;
        const on = Math.atan2(g.tx - a.x, g.tz - a.z), off = Math.atan2(a.x - player.x, a.z - player.z), near = Math.hypot(player.x - a.x, player.z - a.z) < 12;
        // Cornered, it doubles back past the danger: `move` goes round whoever it is.
        const base = Math.hypot(g.tx - a.x, g.tz - a.z) > 6 && !(near && Math.abs(wrapAngle(on - off)) > 1.2) ? on : wayFrom(world, a.x, a.z, player, 14).way;
        a.amp = base + (rand() - 0.5) * (g.pace ? 0.8 : 1.9);
      }
      way = a.amp;
      want = (g.pace ?? T.run) * (0.9 + a.seed * 0.2);
    } else if (down || busy) {
      a.head = 0;
    } else if (state === 'lookBack') {
      const w = looksRound(a, (g.back ?? 0) - a.seed * 0.7, g.pace ?? T.run * 0.8, player);
      way = w.way; want = w.speed; face = w.face;
    } else if (state === 'walk') {
      way = Math.atan2(g.tx - a.x, g.tz - a.z); far = Math.hypot(g.tx - a.x, g.tz - a.z); a.head = 0; a.amp = way;
      want = far < 1.5 ? 0 : player.beast ? T.off : T.hop;
    } else if (state === 'stand' || state === 'alert') {
      a.head = 0; face = true;
      way = g.source ? Math.atan2(g.source.x - a.x, g.source.z - a.z) : a.yaw;
    } else if (state === 'graze') {
      if (a.t <= 0) {
        // Nibble for a while, then a few hops to the next bite, not too far from the others.
        const hops = Math.hypot(a.vx, a.vz) < 0.1 && rand() < 0.6;
        a.t = hops ? 0.6 + rand() * 1.4 : 3 + rand() * 7;
        a.head = hops ? 0 : 1;
        const home = Math.hypot(first.x - a.x, first.z - a.z) > 7;
        if (hops) a.amp = home ? Math.atan2(first.x - a.x, first.z - a.z) : freshest(a, 2.4, world, rand);
      }
      way = a.amp;
      if (a.head > 0.5 && (a.watch ?? 0) >= 0 && Math.hypot(a.vx, a.vz) < 0.1) world.graze?.(g.kind, a.x + Math.sin(a.yaw) * 0.25, a.z + Math.cos(a.yaw) * 0.25, dt);
      want = a.head > 0.5 ? 0 : T.hop;
    }
    move(a, MOVERS.hare, { way, far, speed: want, face, quick: state === 'flee', still: down || busy, mates: g.members, shun: [player] }, dt, world);
    // Nothing that way: another.
    if (gaveUp(a)) { a.amp = a.yaw + Math.PI * (0.6 + rand() * 0.8); a.t = 0.8; if (state === 'walk') g.timer = 0; }
    a.pitch = 0;
  }
}
/** Off to one side a little way, without haste. */
const slipOff = (g: Group, from: PlayerInfo, world: WildlifeWorld, rand: Rand, far: readonly [number, number]): void => {
  const [a] = g.members, d = within(far, rand), to = wayFrom(world, a.x, a.z, from, d);
  g.state = 'walk'; g.timer = 9; g.sure = 2; g.tx = a.x + Math.sin(to.way) * to.far; g.tz = a.z + Math.cos(to.way) * to.far;
};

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
