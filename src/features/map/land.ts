import { BROOK, brooks, findBrooks, livedBy, STRIDE, type Brook } from '@features/terrain/logic/brooks';
import { WATER_LEVEL } from '@/constants';
import { hash01 } from '@core/math/noise';
import { BiomeManager, WorldType, type BiomeType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { gumShare, treeChance } from '@features/terrain/logic/treePlacement';
import { getTreeForBiome, TreeType } from '@features/terrain/logic/VegetationConfig';
import { dots, drifted, dune, hill, luck, mountain, treePicture, tuft, type Dab, type Picture } from './glyphs';
import { drift, evenly, lengthOf, onPaper, soften, tremble, type Line } from './pen';
import { CELL, cellAt } from './seen';

/**
 * What somebody would draw of the land, one tile of 128 m at a time: shores
 * and river banks as lines, mountains, woods and bare ground as little
 * pictures. A pure function of the world and the tile, so what is on the sheet
 * never changes as more is added beside it.
 */

export const TILE = 128;
/** Below this there is no island (m). */
const VOID = 28;
/** Ledges of the islands are drawn where the ground passes this height steeply (m). */
const LEDGE = 47;
const STEP = 8, N = TILE / STEP, W = N + 3;

/** A stretch of a line through one square. `before` and `after` are the squares it comes from and goes to: where they are blank, the pen is lifted. */
export interface Stretch { cell: number; before: number; after: number; line: Line; w: number }
/** A little picture with its foot at x, z on the sheet. `room`: nothing taller than grass is drawn so near to it (m). */
export interface Placed extends Picture { cell: number; x: number; z: number; room?: number }
export interface Tile { lines: Stretch[]; pictures: Placed[]; dabs: (Dab & { cell: number })[] }

/** The lines along which a field (W x W values, one step of margin all round) passes `level`, in world metres. */
export const contours = (field: Float32Array, level: number, x0: number, z0: number): Line[] => {
  // A crossing belongs to one edge of the lattice: 2k to the right of point k, 2k+1 below it.
  const next = new Map<number, number[]>(), at = new Map<number, [number, number]>();
  const cross = (i: number, j: number, down: boolean): number => {
    const k = i + j * W, id = k * 2 + (down ? 1 : 0);
    if (!at.has(id)) {
      const a = field[k] - level, b = field[down ? k + W : k + 1] - level, t = a === b ? 0.5 : a / (a - b);
      at.set(id, [x0 + (i - 1 + (down ? 0 : t)) * STEP, z0 + (j - 1 + (down ? t : 0)) * STEP]);
    }
    return id;
  };
  const join = (a: number, b: number) => { next.set(a, [...(next.get(a) ?? []), b]); next.set(b, [...(next.get(b) ?? []), a]); };
  for (let j = 1; j <= N; j++) for (let i = 1; i <= N; i++) {
    const k = i + j * W, a = field[k] >= level, b = field[k + 1] >= level, c = field[k + W + 1] >= level, d = field[k + W] >= level;
    const edges: number[] = [];
    if (a !== b) edges.push(cross(i, j, false));
    if (b !== c) edges.push(cross(i + 1, j, true));
    if (c !== d) edges.push(cross(i, j + 1, false));
    if (d !== a) edges.push(cross(i, j, true));
    if (edges.length === 2) join(edges[0], edges[1]);
    else if (edges.length === 4) { if (a) { join(edges[0], edges[1]); join(edges[2], edges[3]); } else { join(edges[3], edges[0]); join(edges[1], edges[2]); } }
  }
  const out: Line[] = [], used = new Set<number>();
  const follow = (from: number) => {
    const line: Line = [...at.get(from)!];
    used.add(from);
    for (let k = from; ;) {
      const to = next.get(k)!.find((n) => !used.has(n));
      if (to === undefined) { if (next.get(k)!.includes(from) && line.length > 4) line.push(line[0], line[1]); break; }
      used.add(to); line.push(...at.get(to)!); k = to;
    }
    if (line.length >= 4) out.push(line);
  };
  for (const [id, to] of next) if (to.length === 1 && !used.has(id)) follow(id);
  for (const id of next.keys()) if (!used.has(id)) follow(id);
  return out;
};

/** Cuts a line where it passes from one square into the next. */
const stretches = (line: Line, w: number, keep: (x: number, z: number) => boolean = () => true): Stretch[] => {
  const out: Stretch[] = [], n = line.length;
  let part: Line = [], cell = -1;
  const beyond = (i: number, j: number) => cellAt(line[i] + (line[i] - line[j]) * 0.5, line[i + 1] + (line[i + 1] - line[j + 1]) * 0.5);
  const end = () => { if (part.length >= 4) out.push({ cell, before: cell, after: cell, line: part, w }); };
  const kept: boolean[] = [];
  for (let i = 0; i + 3 < n; i += 2) kept.push(keep((line[i] + line[i + 2]) / 2, (line[i + 1] + line[i + 3]) / 2));
  // Not worth setting the pen down for a few metres.
  for (let i = 0, from = 0; i <= kept.length; i++) if (!kept[i]) { if (i - from < 7 && (from > 0 || i < kept.length)) kept.fill(false, from, i); from = i + 1; }
  for (let i = 0; i + 3 < n; i += 2) {
    const c = kept[i >> 1] ? cellAt((line[i] + line[i + 2]) / 2, (line[i + 1] + line[i + 3]) / 2) : -1;
    if (c !== cell) { end(); part = c < 0 ? [] : [line[i], line[i + 1]]; cell = c; }
    if (c >= 0) part.push(line[i + 2], line[i + 3]);
  }
  if (cell >= 0) end();
  const meets = (a: Stretch, b: Stretch) => a.line[a.line.length - 2] === b.line[0] && a.line[a.line.length - 1] === b.line[1];
  out.forEach((s, i) => {
    const was = out[(i + out.length - 1) % out.length], to = out[(i + 1) % out.length], m = s.line.length;
    s.before = meets(was, s) ? was.cell : s.line[0] === line[0] && s.line[1] === line[1] ? beyond(0, 2) : -1;
    s.after = meets(s, to) ? to.cell : s.line[m - 2] === line[n - 2] && s.line[m - 1] === line[n - 1] ? beyond(n - 2, n - 4) : -1;
  });
  for (const s of out) {
    const drawn: Line = [];
    for (let i = 0; i < s.line.length; i += 2) drawn.push(...onPaper(s.line[i], s.line[i + 1]));
    s.line = tremble(tremble(drawn, 1.5, 17), 0.7, 5);
  }
  return out;
};

/** Every value the mean of itself and those around it, on a square of `wide` values: a hand does not follow every tussock. The rim stays as it is. */
const smoothed = (f: Float32Array, wide: number): Float32Array => {
  const out = f.slice();
  for (let j = 1; j < wide - 1; j++) for (let i = 1; i < wide - 1; i++) {
    const k = i + j * wide;
    out[k] = (4 * f[k] + 2 * (f[k - 1] + f[k + 1] + f[k - wide] + f[k + wide]) + f[k - wide - 1] + f[k - wide + 1] + f[k + wide - 1] + f[k + wide + 1]) / 16;
  }
  return out;
};

/** All the player left on the land, for brooks nobody has been near yet: the game will keep them away from it. */
export const homes: { spots: readonly { x: number; z: number }[] } = { spots: [] };

/** The brooks that may run through a tile: known ones, or found now. */
const brooksRound = (x0: number, z0: number): Brook[] => {
  const { cell, round } = BROOK, out: Brook[] = [];
  for (let j = Math.floor((z0 - round) / cell); j <= Math.floor((z0 + TILE + round) / cell); j++) for (let i = Math.floor((x0 - round) / cell); i <= Math.floor((x0 + TILE + round) / cell); i++) {
    const k = `${i},${j}`;
    let list = brooks.found.get(k);
    if (!list) brooks.found.set(k, list = findBrooks(i, j).filter((b) => brooks.runs.has(b.id) || !livedBy(b, homes.spots)));
    out.push(...list.filter((b) => !brooks.shut.has(b.id)));
  }
  return out;
};

const DRY: Partial<Record<BiomeType, true>> = { DESERT: true, RED_DESERT: true };
const WHITE: Partial<Record<BiomeType, true>> = { SNOW: true, ICE_SPIKES: true };

/** The tile whose corner is (tx, tz) * TILE. */
export const drawTile = (tx: number, tz: number): Tile => {
  const x0 = tx * TILE, z0 = tz * TILE, sky = BiomeManager.getWorldType() === WorldType.SKY_ISLANDS;
  const tile: Tile = { lines: [], pictures: [], dabs: [] };
  // Smoothing needs neighbours: two more rings are read than are drawn from.
  const pad = 2, wide = W + pad * 2, raw = new Float32Array(wide * wide), river = new Float32Array(W * W).fill(999), half = new Float32Array(W * W), wet = new Float32Array(wide * wide);
  for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) {
    const x = x0 + (i - pad - 1) * STEP, z = z0 + (j - pad - 1) * STEP, k = i + j * wide, a = i - pad, b = j - pad;
    if (sky) { raw[k] = TerrainService.skyIslandTop(x, z) ?? VOID - 14; continue; }
    const c = columnInfo(x, z);
    raw[k] = c.height;
    // Never so narrow that it slips between two points of the lattice.
    wet[k] = (Math.abs(c.river) - Math.max(6.5, c.riverHalf * 1.1)) * 0.35;
    if (a >= 0 && b >= 0 && a < W && b < W) { river[a + b * W] = c.river; half[a + b * W] = c.riverHalf; }
  }
  const inner = (f: Float32Array): Float32Array => {
    const out = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) out[i + j * W] = f[i + pad + (j + pad) * wide];
    return out;
  };
  const land = smoothed(raw, wide), height = inner(land);
  /** Above the water (m); negative in it. A river is wet along its whole bed, however narrow. */
  const above = sky ? land.map((h) => h - VOID) : land.map((h, k) => Math.min(h - WATER_LEVEL - 0.15, wet[k])), dry = inner(above);
  const read = (f: Float32Array, x: number, z: number): number => {
    const u = Math.max(0, Math.min(W - 1.001, (x - x0) / STEP + 1)), v = Math.max(0, Math.min(W - 1.001, (z - z0) / STEP + 1));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = i + j * W;
    return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + W] * (1 - a) + f[k + W + 1] * a) * b;
  };
  const place = (x: number, z: number, p: Picture) => { const [px, pz] = onPaper(x, z); tile.pictures.push({ ...p, cell: cellAt(x, z), x: px, z: pz }); };

  /** The way across the river here, and whether a place lies in one (within `more` metres), not in the sea it has reached. */
  const acrossRiver = (x: number, z: number): [number, number] => {
    const gx = read(river, x + 4, z) - read(river, x - 4, z), gz = read(river, x, z + 4) - read(river, x, z - 4), l = Math.hypot(gx, gz) || 1;
    return [gx / l, gz / l];
  };
  const streams = (x: number, z: number, more = 0): boolean => Math.abs(read(river, x, z)) < read(half, x, z) * 1.2 + more && read(height, x, z) > WATER_LEVEL - 2.8;

  // --- Shores and banks ---
  const line = (l: Line) => evenly(soften(l), 3);
  for (const l of contours(dry, 0, x0, z0)) {
    // A puddle is not worth the ink.
    if (l[0] === l[l.length - 2] && l[1] === l[l.length - 1] && lengthOf(l) < 42) continue;
    const shore = line(l);
    tile.lines.push(...stretches(shore, 1.25));
    // Where the land breaks off, short strokes hang from its edge.
    for (let i = 2; i + 3 < shore.length; i += 4) {
      const x = shore[i], z = shore[i + 1], r = luck(x, z, 9201);
      const drop = sky ? (read(dry, x, z + 9) < 0 ? 1 : 0) : Math.max(0, Math.min(1, (Math.max(read(height, x, z - 9), read(height, x - 9, z), read(height, x + 9, z)) - WATER_LEVEL - 6) / 8));
      if (drop <= 0 || r() < 0.15) continue;
      const long = (sky ? 6 : 3.5) + r() * (sky ? 7 : 3) * drop;
      place(x, z, { pulls: [{ line: [0, 0.6, 0.35, long * 0.5, 0.1 - r() * 0.8, long], w: 0.7 }] });
    }
  }
  // --- Brooks: one thin line from the spring down ---
  if (!sky) for (const b of brooksRound(x0, z0)) {
    const way: number[] = [];
    let inside = false;
    for (let i = 0; i < b.points.length; i += STRIDE * 3) {
      way.push(b.points[i], b.points[i + 1]);
      inside ||= b.points[i] >= x0 && b.points[i] < x0 + TILE && b.points[i + 1] >= z0 && b.points[i + 1] < z0 + TILE;
    }
    // Each tile draws its own piece of it, and what lies in open water is not drawn.
    if (inside) tile.lines.push(...stretches(line(way), 0.8, (x, z) => x >= x0 && x < x0 + TILE && z >= z0 && z < z0 + TILE && read(dry, x, z) > 0));
  }
  if (sky) {
    // The islands lie in steps: the edge of a higher one, and the short strokes of its side.
    const steep = (x: number, z: number) => Math.hypot(read(height, x + 6, z) - read(height, x - 6, z), read(height, x, z + 6) - read(height, x, z - 6)) / 12;
    for (const l of contours(height, LEDGE, x0, z0)) {
      if (lengthOf(l) < 70) continue;
      const edge = line(l);
      tile.lines.push(...stretches(edge, 0.95, (x, z) => steep(x, z) > 0.42));
      for (let i = 2; i + 3 < edge.length; i += 4) {
        const x = edge[i], z = edge[i + 1], r = luck(x, z, 9211), gx = read(height, x - 4, z) - read(height, x + 4, z), gz = read(height, x, z - 4) - read(height, x, z + 4), g = Math.hypot(gx, gz) || 1;
        if (steep(x, z) < 0.42 || r() < 0.2) continue;
        const long = 2.6 + r() * 3;
        place(x, z, { pulls: [{ line: [(gx / g) * 0.8, (gz / g) * 0.8, (gx / g) * long, (gz / g) * long], w: 0.55 }] });
      }
    }
  } else {
    // Two fainter, broken lines follow the shore out into open water.
    const open = inner(smoothed(above, wide));
    for (const [level, w, gaps] of [[-1.1, 0.6, -0.25], [-3.2, 0.5, 0.25]]) for (const l of contours(open, level, x0, z0)) {
      if (lengthOf(l) < 30) continue;
      tile.lines.push(...stretches(line(l), w, (x, z) => !streams(x, z, 3) && drift(x, z, 22, 13) > gaps));
    }
  }

  // --- Water: a wash that fades away from the land, and strokes for the current ---
  if (!sky) for (let j = 0; j < TILE / CELL; j++) for (let i = 0; i < TILE / CELL; i++) {
    let x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
    const r = luck(x, z, 9203), flowing = streams(x, z, 9);
    // A narrow river passes beside the middle of most squares: the brush follows it.
    if (flowing) { const [ux, uz] = acrossRiver(x, z), off = read(river, x, z); x -= ux * off; z -= uz * off; }
    const d = read(dry, x, z);
    if (d > -0.3) continue;
    const [px, pz] = onPaper(x + (r() - 0.5) * (flowing ? 4 : 13), z + (r() - 0.5) * (flowing ? 4 : 13)), far = Math.exp(d / 2.5);
    // A loose brush: wide dabs by the shore, fewer and thinner ones further out.
    if (flowing) {
      // Pulled along with the current.
      const [ux, uz] = acrossRiver(x, z), wide = read(half, x, z) * 1.25 + 4;
      for (const by of [-6.5, 0, 6.5]) tile.dabs.push({ cell: cellAt(x, z), tone: 'water', x: px - uz * by, z: pz + ux * by, r: wide * (0.9 + r() * 0.3), much: 0.17 + r() * 0.13 });
    } else if (r() < 0.55 + 0.45 * far) tile.dabs.push({ cell: cellAt(x, z), tone: 'water', x: px, z: pz, r: 17 + r() * 13, much: 0.1 + 0.42 * far });
    if (flowing) {
      const [gx, gz] = acrossRiver(x, z), side = (r() - 0.5) * 5, long = 5 + r() * 4, ux = -gz, uz = gx;
      if (r() < 0.6) place(x + gx * side, z + gz * side, { pulls: [{ line: [-ux * long, -uz * long, -ux * long * 0.3 + uz * 0.8, -uz * long * 0.3 - ux * 0.8, ux * long * 0.4 - uz * 0.6, uz * long * 0.4 + ux * 0.6, ux * long, uz * long], w: 0.6 }] });
    } else if (d < -2 && r() < 0.16) {
      const s = 2.6 + r() * 1.6;
      place(x, z, { pulls: [{ line: [-s * 2, 0, -s * 1.5, -1.1, -s, -1.2, -s * 0.3, 0, s * 0.3, -1.1, s, -1.2, s * 1.6, 0.1], w: 0.6 }] });
    }
  }

  // --- Mountains and hills ---
  const M = TILE / 4, peaks: [number, number, number][] = [];
  if (!sky) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const cx = x0 + (i + 0.5) * M, cz = z0 + (j + 0.5) * M, r = luck(cx, cz, 9205), x = cx + (r() - 0.5) * M * 0.6, z = cz + (r() - 0.5) * M * 0.6;
    const h = read(height, x, z), s = 9, steep = Math.hypot(read(height, x + s, z) - read(height, x - s, z), read(height, x, z + s) - read(height, x, z - s)) / (2 * s);
    if (read(dry, x, z) < 2) continue;
    const rise = Math.max(0, Math.min(1, (h - 26) / 30));
    if (h > 25 && steep > 0.32 - rise * 0.2 && r() < 0.8) {
      const across = 31 + 24 * rise + r() * 9;
      peaks.push([x, z, across]);
      place(x, z + across * 0.2, mountain(r, across, rise, columnInfo(x, z).climate.temp < -0.25));
    } else if (h > 12 && steep > 0.24 && r() < 0.6) {
      const across = 17 + r() * 9;
      peaks.push([x, z, across * 0.8]);
      place(x, z + 3, hill(r, across));
    }
  }

  // --- Woods and bare ground ---
  const T = 9, g = TILE / T;
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    const cx = x0 + (i + 0.5) * g, cz = z0 + (j + 0.5) * g, r = luck(cx, cz, 9207), x = cx + (r() - 0.5) * g * 0.8, z = cz + (r() - 0.5) * g * 0.8;
    if (sky ? read(dry, x, z) < 1.5 || read(dry, x, z - 7) < 0 : read(dry, x, z) < 0.5 || read(dry, x, z - 5) < -0.2) continue;
    const c = sky ? null : columnInfo(x, z), climate = c?.climate ?? BiomeManager.getClimate(x, z);
    const biome = c ? BiomeManager.getBiomeFromMetrics(climate.temp, climate.humid, climate.continent, climate.erosion, c.height) : 'SKY_ISLANDS';
    // Mountains stand free: only the odd tree at their feet.
    if (peaks.some(([mx, mz, w]) => Math.abs(x - mx) < w * 0.5 && z - mz < w * 0.24 && z - mz > -w * 0.55)) continue;
    const bare = c?.groveMod.useBarrenMaterial ?? false, chance = bare ? 0 : treeChance(x, z, climate, biome);
    // Woods are drawn as woods, a tree for every dozen in them; elsewhere only one here and there.
    const wood = Math.max(0, Math.min(1, (chance - 0.13) / 0.1));
    if (r() < 0.02 + chance * 0.4 + 0.76 * wood) {
      let kind = getTreeForBiome(biome, r()) ?? TreeType.OAK;
      if (kind === TreeType.OAK && climate.temp < -0.08) kind = TreeType.PINE;
      else if (kind === TreeType.OAK && c && hash01(cx, 11, cz, 9211) < gumShare(x, z, climate.temp)) kind = TreeType.GUM;
      place(x, z, treePicture(kind, r, 0.8 + r() * 0.45 + 0.1 * wood));
      continue;
    }
    const other = hash01(cx, 7, cz, 9209);
    if (bare) { if (other < 0.5) place(x, z, dots(r, 4, null)); }
    else if (DRY[biome]) { if (other < 0.2) place(x, z, dune(r)); else if (other < 0.85) place(x, z, dots(r, 7, biome === 'DESERT' ? 'sand' : 'red')); }
    else if (WHITE[biome]) { if (other < 0.42) place(x, z, drifted(r)); }
    else if (biome === 'BEACH') { if (other < 0.75) place(x, z, dots(r, 5, 'sand')); }
    else if (biome === 'SAVANNA') { if (other < 0.22) place(x, z, tuft(r)); else if (other < 0.55) place(x, z, dots(r, 3, 'sand')); }
    else if (biome !== 'MOUNTAINS' && other < 0.12) place(x, z, tuft(r));
  }
  return tile;
};
