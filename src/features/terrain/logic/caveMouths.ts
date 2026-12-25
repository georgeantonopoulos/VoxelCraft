import { MESH_Y_OFFSET, WATER_LEVEL } from '@/constants';
import { hash01, noise as noise3D } from '@core/math/noise';
import { BiomeManager, WorldType } from './BiomeManager';
import { columnInfo } from './terrainShape';

/**
 * Where caves open to the sky: at most one mouth per square of land, at the
 * foot of a steep rock face, with a passage that runs in and down to a real
 * tunnel. Pure: seed and place decide. Not yet cut into the land (see
 * "Cave mouths" in docs/HYPERREAL.md).
 */
export const MOUTH = {
  /** One square of land (m), the step it is searched in, and how near its edge a mouth may be. */
  cell: 192, step: 6, edge: 12,
  /** The face: how far in it is measured, how much it must rise there, and how level the ground before it is. */
  into: 6, rise: 5, before: 4, level: 2.4,
  /** The foot stands this far above the water. */
  dry: 2,
  /** The passage: shortest and longest way in, steepest way down (m per m), rock over its end. */
  near: 8, far: 40, steep: 0.5, cover: 6,
  /** How deep in a tunnel its end must lie (see `CaveAt`). */
  inside: -2,
  /** The cave behind must go on at least this far from there (m, level); looked at in steps of `stride`, giving up after `looks`. */
  leads: 45, stride: 2, looks: 4000,
  /** How many faces of a square are tried, the steepest first. */
  tries: 14,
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
        if (caveAt(ex, ey, ez, land.climate) < MOUTH.inside) return { end: { x: ex, y: ey, z: ez }, length: Math.hypot(far, down) };
      }
    }
  }
  return null;
};

/** The mouth of one square of land, or null where it has none. */
export function findMouth(ix: number, iz: number, caveAt: CaveAt): CaveMouth | null {
  if (BiomeManager.getWorldType() === WorldType.SKY_ISLANDS) return null;
  const { cell, step, edge, into, before } = MOUTH, faces: { x: number; y: number; z: number; inX: number; inZ: number; rise: number }[] = [];
  for (let j = edge; j <= cell - edge; j += step) for (let i = edge; i <= cell - edge; i += step) {
    const x = ix * cell + i + (hash01(ix * 71 + i, 5, iz * 71 + j, 811) - 0.5) * step, z = iz * cell + j + (hash01(ix * 71 + i, 6, iz * 71 + j, 812) - 0.5) * step;
    const y = height(x, z);
    if (y < WATER_LEVEL + MOUTH.dry) continue;
    const gx = height(x + 3, z) - height(x - 3, z), gz = height(x, z + 3) - height(x, z - 3), g = Math.hypot(gx, gz);
    if (g < 2) continue;
    const inX = gx / g, inZ = gz / g, rise = height(x + inX * into, z + inZ * into) - y;
    if (rise < MOUTH.rise || Math.abs(y - height(x - inX * before, z - inZ * before)) > MOUTH.level) continue;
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
let keptFor = '';

/** The mouths whose passage may touch a piece of land, found once per square and world. */
export function mouthsNear(x0: number, z0: number, x1: number, z1: number, caveAt: CaveAt): CaveMouth[] {
  const world = `${BiomeManager.getSeed()}:${BiomeManager.getWorldType()}`, reach = MOUTH.far + 8, out: CaveMouth[] = [];
  if (world !== keptFor) { kept.clear(); keptFor = world; }
  for (let iz = Math.floor((z0 - reach) / MOUTH.cell); iz <= Math.floor((z1 + reach) / MOUTH.cell); iz++) {
    for (let ix = Math.floor((x0 - reach) / MOUTH.cell); ix <= Math.floor((x1 + reach) / MOUTH.cell); ix++) {
      const id = `${ix},${iz}`;
      let m = kept.get(id);
      if (m === undefined) kept.set(id, m = findMouth(ix, iz, caveAt));
      if (m && Math.max(m.x, m.end.x) > x0 - 8 && Math.min(m.x, m.end.x) < x1 + 8 && Math.max(m.z, m.end.z) > z0 - 8 && Math.min(m.z, m.end.z) < z1 + 8) out.push(m);
    }
  }
  return out;
}

/**
 * Metres to the wall of the passage: below 0 is air. Wide at the face, a flat floor all the way.
 * `land` is the height of the ground there: a roof thinner than THIN is no roof but crumbs in the air, so it is open to the sky.
 */
const THIN = 2;
export function passageAt(m: CaveMouth, x: number, y: number, z: number, land: number): number {
  const dx = m.end.x - m.x, dz = m.end.z - m.z, far = Math.hypot(dx, dz), ux = dx / far, uz = dz / far;
  const along = (x - m.x) * ux + (z - m.z) * uz, t = Math.min(Math.max(along / far, 0), 1);
  const past = along < -3 ? -3 - along : Math.max(along - far, 0), side = (x - m.x) * -uz + (z - m.z) * ux;
  if (past > 6 || Math.abs(side) > 9) return 9;
  const narrow = Math.min(t * far / 14, 1), wide = 2.7 - 1.1 * narrow, high = 3.7 - 1.0 * narrow;
  const floor = m.y + (m.end.y - 1.2 - m.y) * t, up = y - floor, bent = side + Math.sin(along * 0.23 + m.x) * 0.9 * narrow;
  const rough = noise3D(x * 0.23, y * 0.23, z * 0.23) * 0.5 + noise3D(x * 0.6, y * 0.6, z * 0.6) * 0.18;
  // An arch: half a circle's worth of roof on low walls.
  const roofed = land - (floor + high) >= THIN;
  const arch = (Math.hypot(bent / wide, roofed ? Math.max(up - high * 0.35, 0) / (high * 0.65) : 0) - 1) * wide;
  return Math.max(Math.hypot(Math.max(arch, 0), past) + Math.min(arch, 0) + rough, -up + rough * 0.35);
}
