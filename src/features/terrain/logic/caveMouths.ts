import { MESH_Y_OFFSET, WATER_LEVEL } from '@/constants';
import { hash01 } from '@core/math/noise';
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
