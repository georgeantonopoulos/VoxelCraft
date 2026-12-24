import { getNoiseSeed, hash01, noise as noise3D } from '@core/math/noise';
import { WATER_LEVEL, CHUNK_SIZE_Y, MESH_Y_OFFSET } from '@/constants';
import { BiomeManager } from './BiomeManager';

/**
 * Column surface shape: the single source of truth for terrain height, and for
 * the climate the ground itself makes (damp valleys, dry ridges).
 * Used by TerrainService.generateChunk (density), TerrainService.getHeightAt
 * (placement, spawns, creatures) and the far land, so they never drift apart.
 *
 * The order is the one water works in:
 *  1. Rivers come first (the zero lines of a slow noise). Every column knows how
 *     far it is from its river, and the land rises away from there: flood plain,
 *     valley side, upland. So everything drains to water.
 *  2. Side valleys are cut as a share of the height above the river: deep in the
 *     hills, level with the plain where they come out.
 *  3. Slopes are cut by gullies that follow the fall of the ground and branch
 *     (`gullies`), strongly in bare mountains, faintly in soft hills.
 *  4. The channel, the coast (beach or cliff) and rock ledges are cut last.
 *
 * Steps 1 and 2 are smooth over tens of metres, so they are worked out on an 8 m
 * lattice, cached, and read through a cubic B-spline, which also gives the slope.
 */

/** Overhang noise fades out this far above the column surface (no floating islands). */
export const OVERHANG_FADE_ABOVE = 5;

/**
 * Overhang contribution at height wy. Above the surface it fades to zero within
 * OVERHANG_FADE_ABOVE metres, so noise can shape ledges and overhangs attached
 * to the ground but never lift detached blobs of rock into the air.
 */
export function overhangFade(wy: number, surface: number): number {
  const t = (wy - surface) / OVERHANG_FADE_ABOVE;
  return t <= 0 ? 1 : t >= 1 ? 0 : 1 - t;
}

/** Upper bound for the surface so overhang noise stays inside the chunk column. */
export const MAX_SURFACE_Y = MESH_Y_OFFSET + (CHUNK_SIZE_Y - 1) - 7;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The air cools this much per metre above this height: snow lies on the high ground of mild lands. */
const LAPSE = 0.016;
const LAPSE_FROM = 28;
/** The shore is where the continent noise passes this. */
const SHORE = -0.06;
/** Height of a river's bank and the plain beside it. */
const PLAIN = WATER_LEVEL + 1.5;
/** Metres between neighbouring rivers. */
const RIVER_SPACING = 700;
/** How often a river leans to one side (1/m). */
const RIVER_FREQ = 0.0016;
const SIDE_FREQ = 0.0052;

// --- The smooth layer ---

const STEP = 8;
/** Values kept per lattice node. */
const enum F { Land, River, Half, Coast, Cliff, Rugged, Damp, Temp, Humid, Continent, Soft, Count }

/**
 * Zero on the line of a river. A slow wave across the land, bent at two sizes:
 * each bend shifts the ground by less than its own length, so the lines wander
 * but do not fold into rings, and every river runs until it meets the sea.
 */
const riverAt = (x: number, z: number): number => {
  const wide = 0.00045, tight = 0.0034;
  const bx = x + 560 * noise3D(x * wide, 3.1, z * wide) + 110 * noise3D(x * tight, 5.9, z * tight) + 36 * noise3D(x * 0.006, 3.1, z * 0.006);
  const bz = z + 560 * noise3D(x * wide, 13.4, z * wide) + 110 * noise3D(x * tight, 17.2, z * tight) + 36 * noise3D(x * 0.006 + 5.2, 3.1, z * 0.006 + 1.3);
  const lie = hash01(0, 0, 0, 9311) * Math.PI;
  const across = (bx * Math.cos(lie) + bz * Math.sin(lie)) / RIVER_SPACING + 0.4 * noise3D(bx * RIVER_FREQ, 7.7, bz * RIVER_FREQ) + 0.35;
  return Math.sin(across * Math.PI);
};
const sideAt = (x: number, z: number): number => {
  const qx = noise3D(x * 0.012, 9.4, z * 0.012) * 14, qz = noise3D(x * 0.012 + 8.1, 9.4, z * 0.012 - 2.2) * 14;
  return noise3D((x + qx) * SIDE_FREQ, 13.3, (z + qz) * SIDE_FREQ);
};
/** Signed distance (m) to the zero line of a noise field; `least` keeps far, flat parts of it from reading as near. */
function lineDistance(field: (x: number, z: number) => number, x: number, z: number, least: number): number {
  const e = 4;
  const n = field(x, z);
  const g = Math.hypot(field(x + e, z) - n, field(x, z + e) - n) / e;
  return n / Math.max(g, least);
}

/** Metres to the middle of the nearest river, without the rest of the column (its bed is some 6 to 13 m to either side). */
export const metresToRiver = (x: number, z: number): number => Math.abs(lineDistance(riverAt, x, z, 0.0028));

/** Crests of a ridged noise, 0..1, rounded at the very top. */
const ridge = (n: number): number => { const r = 1 - Math.sqrt(n * n + 0.0012) * 2.1; return r > 0 ? r * r : 0; };

function makeNode(x: number, z: number): Float64Array {
  const out = new Float64Array(F.Count);
  const { temp, humid, continent, erosion } = BiomeManager.getClimate(x, z);
  const grove = BiomeManager.getSacredGroveTerrainMod(x, z).ampMultiplier;

  const coast = continent - SHORE + 0.03 * noise3D(x * 0.009, 25.7, z * 0.009) + 0.014 * noise3D(x * 0.026, 25.7, z * 0.026);
  const rugged = smoothstep(0.42, 0.86, (erosion + 1) * 0.5);
  const inland = smoothstep(0, 0.45, coast);
  const damp01 = smoothstep(-0.6, 0.7, humid);

  const river = lineDistance(riverAt, x, z, 0.0028);
  const half = mix(9, 5.5, inland) * (1 + 0.5 * noise3D(x * 0.011, 21.5, z * 0.011));

  // How far the plain reaches from the river, then how quickly the land climbs.
  const plain = half + mix(34, 5, rugged) * (1 + 1.1 * noise3D(x * 0.007, 15.8, z * 0.007));
  const away = Math.max(0, Math.sqrt(river * river + 9) - plain);
  const rise = 1 - Math.exp(-Math.pow(away / mix(105, 62, rugged), 1.35));

  // Upland: a table that climbs from the coast, rolling hills, and ranges.
  const hills = 0.5 + 0.95 * noise3D(x * 0.0046, 0.4, z * 0.0046) + 0.42 * noise3D(x * 0.0113 + 17.1, 0.4, z * 0.0113 - 9.4);
  const warp = noise3D(x * 0.004 + 40, 5.5, z * 0.004) * 45;
  const range = 0.68 * ridge(noise3D((x + warp) * 0.0038, 2.2, (z - warp) * 0.0038))
    + 0.34 * ridge(noise3D((x + warp) * 0.0079 + 31.7, 2.2, (z - warp) * 0.0079 - 11.3));
  const upland = 2.5 + 7 * inland
    + Math.max(0, hills) * mix(12, 27, damp01) * mix(1, 0.6, rugged) * grove
    + rugged * (9 + 80 * range) * grove * mix(0.45, 1, inland);

  // Side valleys: a share of the height above the plain, so they come out level with it.
  const side = lineDistance(sideAt, x, z, 0.0042);
  const reach = mix(30, 20, rugged);
  const cut = Math.exp(-(side * side) / (reach * reach)) * grove;

  out[F.Land] = PLAIN + rise * upland * (1 - 0.62 * cut);
  out[F.River] = river;
  out[F.Half] = half;
  out[F.Coast] = coast;
  out[F.Cliff] = smoothstep(-0.05, 0.3, noise3D(x * 0.0055 + 3.3, 18.2, z * 0.0055) + 0.35 * rugged);
  out[F.Rugged] = rugged;
  // Water gathers in valley floors and leaves the tops.
  out[F.Damp] = clamp01(0.95 * (1 - rise) + 0.75 * cut);
  out[F.Temp] = temp;
  out[F.Humid] = humid;
  out[F.Continent] = continent;
  out[F.Soft] = grove;
  return out;
}

const nodes = new Map<number, Float64Array>();
let nodesFor = '';
let cellX = NaN, cellZ = NaN;
const cell: Float64Array[] = new Array(16);

function loadCell(ix: number, iz: number): void {
  if (nodes.size > 60000) nodes.clear();
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const nx = ix + i - 1, nz = iz + j - 1;
    const key = nx * 4194304 + nz;
    let n = nodes.get(key);
    if (!n) { n = makeNode(nx * STEP, nz * STEP); nodes.set(key, n); }
    cell[i + j * 4] = n;
  }
  cellX = ix; cellZ = iz;
}

let seedSeen = NaN, noiseSeen = NaN;
const at = new Float64Array(F.Count);
const slope = [0, 0];
const wx4 = [0, 0, 0, 0], wz4 = [0, 0, 0, 0], dx4 = [0, 0, 0, 0], dz4 = [0, 0, 0, 0];
const spline = (t: number, w: number[], d: number[]): void => {
  const u = 1 - t, t2 = t * t;
  w[0] = (u * u * u) / 6; w[1] = (3 * t2 * t - 6 * t2 + 4) / 6; w[2] = (-3 * t2 * t + 3 * t2 + 3 * t + 1) / 6; w[3] = (t2 * t) / 6;
  d[0] = -0.5 * u * u; d[1] = 1.5 * t2 - 2 * t; d[2] = -1.5 * t2 + t + 0.5; d[3] = 0.5 * t2;
};

/** Reads the smooth layer into `at`, and the slope of the land into `slope`. */
function readSmooth(x: number, z: number): void {
  // A new world starts a new lattice.
  if (seedSeen !== BiomeManager.getSeed() || noiseSeen !== getNoiseSeed() || nodesFor !== BiomeManager.getWorldType()) {
    seedSeen = BiomeManager.getSeed(); noiseSeen = getNoiseSeed(); nodesFor = BiomeManager.getWorldType();
    nodes.clear(); cellX = NaN;
  }
  const gx = x / STEP, gz = z / STEP, ix = Math.floor(gx), iz = Math.floor(gz);
  if (ix !== cellX || iz !== cellZ) loadCell(ix, iz);
  spline(gx - ix, wx4, dx4); spline(gz - iz, wz4, dz4);
  at.fill(0);
  let sx = 0, sz = 0;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const n = cell[i + j * 4], w = wx4[i] * wz4[j];
    for (let k = 0; k < F.Count; k++) at[k] += n[k] * w;
    sx += n[F.Land] * dx4[i] * wz4[j]; sz += n[F.Land] * wx4[i] * dz4[j];
  }
  slope[0] = sx / STEP; slope[1] = sz / STEP;
}

// --- Gullies ---

/** Metres between the largest gullies; each step down halves it. */
const GULLY = 38;
const GULLY_STEPS = 3;

/**
 * How much running water has cut out of a slope at one point (m, 0 = nothing;
 * negative). No simulation: each patch of ground carries stripes that run down
 * its own slope, neighbouring patches are blended as waves (so stripes that
 * don't line up fork instead of breaking), and every finer set follows the sides
 * of the coarser one, which makes it branch. Level ground is left alone.
 * The idea of slope-following, branching stripe noise is known as an erosion
 * filter (Clay John, Felix Westin, Rune Skovbo Johansen); this is our own.
 */
function gullies(x: number, z: number, gx: number, gz: number): number {
  let sum = 0;
  // Bent a little, or long slopes comb into straight lines.
  x += noise3D(x * 0.03, 33.3, z * 0.03) * 13; z += noise3D(x * 0.03 + 9.2, 33.3, z * 0.03) * 13;
  let size = GULLY;
  for (let o = 0; o < GULLY_STEPS; o++) {
    const steep = Math.hypot(gx, gz);
    if (steep < 0.02) break;
    const u = 1 - clamp01(steep / 0.75);
    const onset = 1 - u * u;
    // Along the contour: the way across a gully.
    const ax = -gz / steep, az = gx / steep;
    const px = x / size, pz = z / size, cx = Math.floor(px), cz = Math.floor(pz);
    let c = 0, s = 0, total = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const jx = cx + i, jz = cz + j;
      const dx = px - (jx + 0.25 + 0.5 * hash01(jx, o, jz, 9151)), dz = pz - (jz + 0.25 + 0.5 * hash01(jx, o, jz, 9157));
      const w = 1 - (dx * dx + dz * dz) / 1.5625;
      if (w <= 0) continue;
      const ww = w * w, phase = (dx * ax + dz * az) * Math.PI * 2 * 1.25;
      c += Math.cos(phase) * ww; s += Math.sin(phase) * ww; total += ww;
    }
    c /= total; s /= total;
    // Where waves cancel they fade; elsewhere they keep their full height.
    const len = Math.hypot(c, s), full = len > 1e-6 ? Math.min(1, len * 2) / len : 0;
    c *= full; s *= full;
    const depth = size * 0.105 * onset;
    sum += depth * (c - 1) * 0.5;
    const side = -depth * 0.5 * s * ((Math.PI * 2 * 1.25) / size);
    gx += ax * side; gz += az * side;
    size *= 0.5;
  }
  return sum;
}

// --- Columns ---

/** Everything the chunk generator needs about a column. */
export interface ColumnInfo {
  height: number;
  /** The climate at the ground: cooler with height and in shade; valley floors and shaded slopes are damper than the land around, ridges drier. `erosion` is high on bare high ground. */
  climate: { temp: number; humid: number; continent: number; erosion: number };
  groveMod: ReturnType<typeof BiomeManager.getSacredGroveTerrainMod>;
  /** Signed distance (m) to the middle of the nearest river, and half that river's width. */
  river: number;
  riverHalf: number;
}

/** Pulls heights toward the tops and feet of beds `bed` metres thick. */
const ledge = (h: number, bed: number): number => {
  const q = h / bed, f = q - Math.floor(q);
  return (smoothstep(0.25, 0.75, f) - f) * bed;
};

/** The land at one column, before the height limit. */
export function columnInfo(wx: number, wz: number): ColumnInfo {
  readSmooth(wx, wz);
  const rugged = clamp01(at[F.Rugged]), soft = at[F.Soft], coast = at[F.Coast];
  const temp = at[F.Temp], humid = at[F.Humid], continent = at[F.Continent];
  const river = at[F.River], half = at[F.Half], cliff = clamp01(at[F.Cliff]), damp = clamp01(at[F.Damp]);
  const gx = slope[0], gz = slope[1];
  const arid = smoothstep(0.1, 0.55, temp) * (1 - smoothstep(-0.45, 0.1, humid));

  let h = at[F.Land];
  // Room for the highest peaks under the ceiling of the world, without cutting them flat.
  if (h > 54) h = 54 + 26 * (1 - Math.exp((54 - h) / 26));
  // Never below the plain they run out on, and each hillside is worn differently.
  const worn = mix(0.45, 1.25, clamp01(0.5 + 1.3 * noise3D(wx * 0.008, 27.1, wz * 0.008)));
  const cutTo = gullies(wx, wz, gx, gz) * mix(0.3, 1, Math.max(rugged, arid)) * soft * worn;
  const above = Math.max(0, h - PLAIN);
  h -= above * (1 - Math.exp(cutTo / Math.max(above * 0.9, 0.5)));
  // Tussocks and hummocks.
  h += (noise3D(wx * 0.045, 0, wz * 0.045) * 1.1 + noise3D(wx * 0.13 + 7.1, 0, wz * 0.13 - 2.9) * 0.45) * mix(0.35, 1, clamp01((h - PLAIN) / 12)) * mix(0.3, 1, soft);
  h += noise3D(wx * 0.23 + 3.3, 0, wz * 0.23 + 8.8) * 0.16;

  // Beds of harder rock stand out as ledges: mesas in dry land, cliff bands high on a mountain.
  const beds = noise3D(wx * 0.012, 30.5, wz * 0.012) * 6;
  h += ledge(h + beds, 4.5) * arid * 0.85 * smoothstep(6, 18, h - PLAIN) * soft;
  h += ledge(h + beds * 1.4, 9) * rugged * 0.75 * smoothstep(16, 38, h - PLAIN) * soft;

  // The river: a flat bed with a deeper line on the outside, steep banks.
  const d = Math.abs(river);
  if (d < half * 2.2) {
    const bed = WATER_LEVEL - 2.6;
    const bank = 1 - smoothstep(half * 0.55, half * 1.55, d);
    h -= Math.max(0, h - bed) * bank;
  }

  // The coast: a beach slopes in over ~90 m, a headland stands straight up.
  if (coast < 0.2) {
    const shelf = coast < 0 ? WATER_LEVEL + 0.4 - 36 * (1 - Math.exp(coast * 2.6)) + coast * 6 : WATER_LEVEL + 0.4 + coast * 22;
    const reach = mix(0.17, 0.022, cliff);
    const keep = smoothstep(0, reach, coast);
    h = mix(Math.min(h, shelf), h, keep);
  }

  // Shade and sun: the noon sun stands toward +Z, so ground that falls toward -Z
  // stays cool and keeps its water, and the other side of the hill dries out.
  const shade = gz / Math.hypot(1, gx, gz);
  let wet = humid + 0.62 * (damp - 0.32) + 0.34 * shade - 0.3 * smoothstep(26, 60, h);
  // Rain-soaked country stays green to the hilltops.
  if (wet < humid) wet = mix(wet, humid, smoothstep(0.15, 0.5, humid));
  // A damp hollow in a mild land is a wood, not a jungle; nor is a dry ridge a desert.
  // Hot country is even drier between its rivers, but a strip of green follows the water.
  const hot = smoothstep(0.4, 0.55, temp);
  const riverside = 1 - smoothstep(half * 1.6, half * 1.6 + 24, Math.abs(river));
  if (wet > 0.44) wet = Math.max(humid, mix(0.44, wet, hot));
  wet = mix(wet, humid, hot * 0.6 * (1 - riverside));
  // Bare high ground.
  const high = smoothstep(27, 50, h + 8 * noise3D(wx * 0.018, 11.1, wz * 0.018)) * smoothstep(0.1, 0.5, rugged);

  // Broken, overhanging ground belongs to steep rock; a meadow or a river bank is whole.
  const groveMod = BiomeManager.getSacredGroveTerrainMod(wx, wz);
  const crag = smoothstep(0.3, 0.9, Math.hypot(gx, gz)) * mix(0.35, 1, Math.max(rugged, arid));
  const headland = coast < 0.12 && coast > -0.05 ? cliff * smoothstep(3, 9, h - WATER_LEVEL) : 0;
  groveMod.overhangMultiplier *= mix(0.06, 1, Math.max(crag, headland));

  // Colder with height.
  const air = temp - Math.max(0, h - LAPSE_FROM) * LAPSE - 0.14 * shade * smoothstep(20, 45, h);

  return {
    height: Math.min(MAX_SURFACE_Y, h),
    climate: { temp: air, humid: Math.max(-1, Math.min(1, wet)), continent, erosion: -0.2 + 1.1 * high },
    groveMod,
    river, riverHalf: half,
  };
}

// Biome lookups need the ground (BiomeManager cannot import this module).
BiomeManager.setGroundProvider(columnInfo);
