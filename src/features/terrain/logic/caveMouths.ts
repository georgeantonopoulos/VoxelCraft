import { MESH_Y_OFFSET, WATER_LEVEL } from '@/constants';
import { hash01, noise as noise3D } from '@core/math/noise';
import { BiomeManager, WorldType } from './BiomeManager';
import { columnInfo, overhangFade } from './terrainShape';

/**
 * Where caves open to the sky: at most one mouth per square of land, at the
 * foot of a steep rock face, with a passage that runs in and down to a real
 * tunnel. Pure: seed and place decide, and the short list of mouths that stay
 * shut in a world because somebody already lives there (`shutMouths`, see
 * `state/openMouths.ts`): that is why they need no new GEN_VERSION.
 */
export const MOUTH = {
  /** One square of land (m), the step it is searched in, and how near its edge a mouth may be. */
  cell: 192, step: 6, edge: 12,
  /** The face: how far in it is measured, and how much it must rise there (enough for a roof over the opening). */
  into: 6, rise: 6.2,
  /** The way up to it: seen from this far off, over ground that is neither much lower than the foot nor in the way. */
  yard: 12, below: 3.2, above: 0.8,
  /** The foot stands this far above the water. */
  dry: 2,
  /** The passage: shortest and longest way in, steepest way down (m per m), rock over its end. */
  near: 8, far: 40, steep: 0.5, cover: 6,
  /** How deep in a tunnel its end must lie (see `CaveAt`). */
  inside: -2,
  /** How far under that the tunnel's floor may lie (m): the passage comes out on it. */
  drop: 5,
  /** The cave behind must go on at least this far from there (m, level); looked at in steps of `stride`, giving up after `looks`. */
  leads: 45, stride: 2, looks: 4000,
  /** How many faces of a square are tried, the steepest first. */
  tries: 50,
} as const;

/** Distance to the nearest tunnel in the generator's own units: below 0 is air. */
export type CaveAt = (x: number, y: number, z: number, climate: { temp: number; humid: number; erosion: number }) => number;

export interface CaveMouth {
  id: string;
  /** The middle of its floor at the face. */
  x: number; y: number; z: number;
  /** The way in, level, length 1. */
  inX: number; inZ: number;
  /** Where the passage meets the tunnel. */
  end: { x: number; y: number; z: number };
  length: number;
}

const height = (x: number, z: number): number => columnInfo(x, z).height;

/** Where the ground really is: the column's height and the bumps the generator lays on it. */
const ground = (x: number, z: number): number => {
  const { height: h, groveMod } = columnInfo(x, z), bumps = 6 * groveMod.overhangMultiplier;
  let y = h;
  for (let i = 0; i < 4; i++) y = (y + h + noise3D(x * 0.06, y * 0.08, z * 0.06) * bumps * overhangFade(y, h)) / 2;
  return y;
};
/** Nothing on the way up hides the opening, and the ground does not fall away before it. */
const openBefore = (x: number, y: number, z: number, inX: number, inZ: number): boolean => {
  for (let d = 3; d <= MOUTH.yard; d += 1.5) {
    const g = ground(x - inX * d, z - inZ * d) - y;
    if (g > MOUTH.above || g < -MOUTH.below * d / MOUTH.yard - 0.8) return false;
  }
  return true;
};

const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]] as const;

/** Is there a cave behind that point, and not just a pocket? Followed through the air from step to step. */
export const leadsOn = (at: { x: number; y: number; z: number }, caveAt: CaveAt): boolean => {
  const { leads, stride, looks } = MOUTH, seen = new Set(['0,0,0']), open: number[][] = [[0, 0, 0]], lands = new Map<string, ReturnType<typeof columnInfo>>();
  for (let q = 0; q < open.length && q < looks; q++) {
    const [a, b, c] = open[q];
    if (Math.hypot(a, c) * stride >= leads) return true;
    for (const [i, j, k] of SIDES) {
      const na = a + i, nb = b + j, nc = c + k, id = `${na},${nb},${nc}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const x = at.x + na * stride, y = at.y + nb * stride, z = at.z + nc * stride, column = `${na},${nc}`;
      if (y < MESH_Y_OFFSET + 4) continue; // the floor of the world
      let land = lands.get(column);
      if (!land) lands.set(column, land = columnInfo(x, z));
      // The generator keeps this much rock under the grass.
      if (land.height - y > 4 && caveAt(x, y, z, land.climate) < -0.5) open.push([na, nb, nc]);
    }
  }
  return false;
};

/** How the passage narrows on its way in: half its width, and its height (m). */
const sizeAt = (on: number): [number, number] => { const n = Math.min(Math.max(on, 0) / 14, 1); return [2.7 - 0.7 * n, 3.7 - 0.7 * n]; };
/** A roof thinner than this is no roof but crumbs in the air: there the passage is open to the sky. */
const THIN = 2;

/** Whether a passage has a roof from a few steps in. */
const hasRoof = (x: number, y: number, z: number, ex: number, floor: number, ez: number): boolean => {
  const far = Math.hypot(ex - x, ez - z), ux = (ex - x) / far, uz = (ez - z) / far;
  for (let on = 5; on < far; on += 1.5) {
    const f = y + (floor - y) * on / far, [wide, high] = sizeAt(on);
    for (const side of [0, wide * 0.8, -wide * 0.8]) {
      if (ground(x + ux * on - uz * side, z + uz * on + ux * side) - f - high < THIN + 0.8) return false;
    }
  }
  return true;
};

/** The way from a foot to a tunnel: the shortest that can be walked. */
const wayIn = (x: number, y: number, z: number, inX: number, inZ: number, caveAt: CaveAt): Pick<CaveMouth, 'end' | 'length'> | null => {
  for (let far: number = MOUTH.near; far <= MOUTH.far; far += 2) {
    for (const turn of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
      const c = Math.cos(turn), s = Math.sin(turn), ex = x + (inX * c - inZ * s) * far, ez = z + (inX * s + inZ * c) * far;
      const land = columnInfo(ex, ez);
      for (let down = 0; down <= far * MOUTH.steep; down += 1.5) {
        // The middle of the passage, not its floor.
        const ey = y + 1.2 - down;
        if (land.height - ey < MOUTH.cover) continue;
        if (caveAt(ex, ey, ez, land.climate) >= MOUTH.inside) continue;
        // Down to the floor there, or one steps out of the passage into a pit.
        let deep = 1.2;
        while (deep <= MOUTH.drop && caveAt(ex, ey - deep, ez, land.climate) < 0) deep += 0.4;
        const fall = down + deep - 1.2;
        if (deep > MOUTH.drop || fall > far * MOUTH.steep) continue;
        if (!hasRoof(x, y, z, ex, y - fall, ez)) continue;
        return { end: { x: ex, y: y + 1.2 - fall, z: ez }, length: Math.hypot(far, fall) };
      }
    }
  }
  return null;
};

/** The mouth of one square of land, or null where it has none. */
export function findMouth(ix: number, iz: number, caveAt: CaveAt): CaveMouth | null {
  if (BiomeManager.getWorldType() === WorldType.SKY_ISLANDS) return null;
  const { cell, step, edge, into } = MOUTH, faces: { x: number; y: number; z: number; inX: number; inZ: number; rise: number }[] = [];
  for (let j = edge; j <= cell - edge; j += step) for (let i = edge; i <= cell - edge; i += step) {
    const x = ix * cell + i + (hash01(ix * 71 + i, 5, iz * 71 + j, 811) - 0.5) * step, z = iz * cell + j + (hash01(ix * 71 + i, 6, iz * 71 + j, 812) - 0.5) * step;
    if (height(x, z) < WATER_LEVEL + MOUTH.dry) continue;
    const gx = height(x + 3, z) - height(x - 3, z), gz = height(x, z + 3) - height(x, z - 3), g = Math.hypot(gx, gz);
    if (g < 2) continue;
    const inX = gx / g, inZ = gz / g;
    const y = ground(x, z), rise = ground(x + inX * into, z + inZ * into) - y;
    if (y < WATER_LEVEL + MOUTH.dry || rise < MOUTH.rise || ground(x + inX * 3.5, z + inZ * 3.5) - y < 3 || ground(x + inX * 10, z + inZ * 10) - y < MOUTH.rise) continue;
    if (!openBefore(x, y, z, inX, inZ)) continue;
    faces.push({ x, y, z, inX, inZ, rise });
  }
  faces.sort((a, b) => b.rise - a.rise);
  for (const { x, y, z, inX, inZ } of faces.slice(0, MOUTH.tries)) {
    const way = wayIn(x, y, z, inX, inZ, caveAt);
    if (way && leadsOn(way.end, caveAt)) return { id: `${ix},${iz}`, x, y, z, inX, inZ, ...way };
  }
  return null;
}

const kept = new Map<string, CaveMouth | null>();
/** The mouths by blocks of 32 m, for questions about single points. */
const blocks = new Map<number, readonly CaveMouth[]>();
let keptFor = '', shut: ReadonlySet<string> | 'all' = new Set(), seeks: CaveAt | null = null;

/** Before an id: that mouth is open, but no rocks lie at it (`BARE + EVERY`: at none). */
export const BARE = '~', EVERY = 'all';
/** Which mouths stay closed in the world that is entered next: their ids, or all of them; and which are open but bare. */
export const shutMouths = (ids: readonly string[] | 'all'): void => { shut = ids === 'all' ? 'all' : new Set(ids); blocks.clear(); };

export interface FallenRock { x: number; z: number; r: number; /** 0..1, its own. */ seed: number }
/** Half the way in that no rock ever stands in (m), and how far a rock reaches from its middle, in its radius. */
export const WALK = 1.35, SPREAD = 1.2;
/**
 * Rocks that came down from the face and lie at its foot: great ones to both sides of the opening,
 * lesser ones strewn before it, never in the way in. Where the ground is too steep for one it is left out.
 */
export const rocksAt = (m: CaveMouth): FallenRock[] => {
  if (shut !== 'all' && (shut.has(BARE + m.id) || shut.has(BARE + EVERY))) return [];
  const far = Math.hypot(m.end.x - m.x, m.end.z - m.z), ux = (m.end.x - m.x) / far, uz = (m.end.z - m.z) / far;
  const lie: FallenRock[] = [];
  for (let i = 0; i < 16; i++) {
    const chance = (n: number) => hash01(m.x, i, m.z, 9100 + n), great = i < 7, side = i % 2 ? 1 : -1;
    const r = great ? 1 + chance(1) * 0.7 : 0.4 + chance(1) * chance(1) * 0.6;
    const on = great ? 0.9 - chance(2) * 3 : -1 - chance(2) * 6.5;
    const off = side * (WALK + r * SPREAD + (great ? 0.15 + chance(3) * 1.1 : 0.2 + chance(3) * 3.4));
    const rock = { x: m.x + ux * on - uz * off, z: m.z + uz * on + ux * off, r, seed: chance(4) };
    if (lie.every((o) => Math.hypot(o.x - rock.x, o.z - rock.z) > (o.r + r) * 0.75)) lie.push(rock);
  }
  return lie;
};
/** In a worker: look for mouths wherever anybody asks (some 20 ms per square). The main thread only knows what it is told. */
export const seekMouths = (caveAt: CaveAt): void => { seeks = caveAt; };

function sameWorld(): void {
  const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}`;
  if (world !== keptFor) { kept.clear(); blocks.clear(); keptFor = world; }
}

/** On the main thread: mouths a chunk came with. */
export const learnMouths = (mouths: readonly CaveMouth[]): void => {
  sameWorld();
  for (const m of mouths) if (!kept.get(m.id)) { kept.set(m.id, m); blocks.clear(); }
};

/** The mouths whose passage may touch a piece of land, found once per square and world. Without `caveAt` only those already found. */
export function mouthsNear(x0: number, z0: number, x1: number, z1: number, caveAt: CaveAt | null): CaveMouth[] {
  const reach = MOUTH.far + 8, out: CaveMouth[] = [];
  sameWorld();
  if (shut === 'all') return out;
  for (let iz = Math.floor((z0 - reach) / MOUTH.cell); iz <= Math.floor((z1 + reach) / MOUTH.cell); iz++) {
    for (let ix = Math.floor((x0 - reach) / MOUTH.cell); ix <= Math.floor((x1 + reach) / MOUTH.cell); ix++) {
      const id = `${ix},${iz}`;
      let m = kept.get(id);
      if (m === undefined && caveAt) kept.set(id, m = findMouth(ix, iz, caveAt));
      if (m && !shut.has(id) && Math.max(m.x, m.end.x) > x0 - 10 && Math.min(m.x, m.end.x) < x1 + 10 && Math.max(m.z, m.end.z) > z0 - 10 && Math.min(m.z, m.end.z) < z1 + 10) out.push(m);
    }
  }
  return out;
}

/** The mouths near one point (quick: asked for every height of the land). */
export function mouthsAt(x: number, z: number): readonly CaveMouth[] {
  sameWorld();
  const bx = Math.floor(x / 32), bz = Math.floor(z / 32), key = bx * 4194304 + bz;
  let list = blocks.get(key);
  if (!list) blocks.set(key, list = mouthsNear(bx * 32, bz * 32, bx * 32 + 32, bz * 32 + 32, seeks));
  return list;
}

/** How far along its passage a point lies (m, below 0: before the face), how far to the side, and how long the passage is. */
const along = (m: CaveMouth, x: number, z: number): [number, number, number] => {
  const dx = m.end.x - m.x, dz = m.end.z - m.z, far = Math.hypot(dx, dz), ux = dx / far, uz = dz / far;
  return [(x - m.x) * ux + (z - m.z) * uz, (x - m.x) * -uz + (z - m.z) * ux, far];
};

/** No tree on the doorstep, nor over a passage its roots would come into. */
export const inTheWayOf = (m: CaveMouth, x: number, z: number, land: number): boolean => {
  const [on, side, far] = along(m, x, z);
  if (on < -9 || on > far + 3 || Math.abs(side) > 6) return false;
  return on < 6 || land - (m.y + (m.end.y - 1.2 - m.y) * Math.min(on / far, 1) + 3.7) < 7;
};

/** How damp and shaded the ground beside an opening is, 0..1: where ferns take hold, on rock as well. Never in the way in. */
export const dampAt = (x: number, z: number): number => {
  let most = 0;
  for (const m of mouthsAt(x, z)) {
    const [on, side] = along(m, x, z);
    if (on < -7 || on > 7 || Math.abs(side) < WALK) continue;
    most = Math.max(most, Math.min(1, Math.max(0, (7 - Math.hypot(on, side)) / 3.5)));
  }
  return most;
};

/** Level distance from a point to the ground a mouth takes up, its doorstep included. */
export const awayFrom = (m: CaveMouth, x: number, z: number): number => {
  const [on, side, far] = along(m, x, z);
  return Math.hypot(on < -6 ? -6 - on : Math.max(on - far, 0), side);
};

/**
 * Metres to the wall of the passage: below 0 is air. Wide at the face, a flat floor all the way.
 * `land` is the height of the ground there (see THIN).
 */
export function passageAt(m: CaveMouth, x: number, y: number, z: number, land: number): number {
  const [on, side, far] = along(m, x, z), t = Math.min(Math.max(on / far, 0), 1), past = on < -3 ? -3 - on : Math.max(on - far, 0);
  if (past > 6 || Math.abs(side) > 9) return Infinity; // no say in it at all: any number would shift cave floors far from here
  const narrow = Math.min(t * far / 14, 1), [wide, high] = sizeAt(t * far);
  const floor = m.y + (m.end.y - 1.2 - m.y) * t, up = y - floor;
  if (up < -5) return -up;
  const bent = side + Math.sin(on * 0.23 + m.x) * 0.5 * narrow;
  const rough = noise3D(x * 0.23, y * 0.23, z * 0.23) * 0.5 + noise3D(x * 0.6, y * 0.6, z * 0.6) * 0.18;
  // An arch: half a circle's worth of roof on low walls.
  const roofed = land - (floor + high) >= THIN;
  const arch = (Math.hypot(bent / wide, roofed ? Math.max(up - high * 0.35, 0) / (high * 0.65) : 0) - 1) * wide;
  return Math.max(Math.hypot(Math.max(arch, 0), past) + Math.min(arch, 0) + rough, -up + rough * 0.35);
}

/**
 * Metres into the rock that carries the passage's floor (below 0: outside it). Where another tunnel
 * runs right under it, this bridges that one, or one would step in and fall.
 */
export function floorUnder(m: CaveMouth, x: number, y: number, z: number): number {
  const [on, side, far] = along(m, x, z), up = y - (m.y + (m.end.y - 1.2 - m.y) * Math.min(Math.max(on / far, 0), 1));
  const inside = Math.min(-up, up + 2.6, sizeAt(on)[0] + 1.2 - Math.abs(side), on + 1, far + 0.5 - on);
  return inside > -2 ? inside : -Infinity; // see passageAt
}
