import { builtGround } from '@features/building/logic/builtGround';
import { hash01 } from '@core/math/noise';
import { bareAt, burntAt } from '@core/graphics/burns';
import { swardWear } from '@features/terrain/logic/swardWear';
import { SHADED_HEIGHT, woodShade } from '@features/terrain/logic/woodShade';
import { dampAt as dampAtMouth } from '@features/terrain/logic/caveMouths';
import { brooks } from '@features/terrain/logic/brooks';
import { BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { groundAtlas, type GroundAtlas } from '@features/terrain/logic/groundAtlas';
import { gustAt, swardHeight } from '@features/terrain/logic/meadowMap';
import { RIVER_SPEED, RiverCurrent } from '@features/terrain/logic/waterFlow';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { GEN_VERSION, WATER_LEVEL } from '@/constants';
import { FLOWERS, FLOWER_IDS, type FlowerId, type FlowerKind } from './flowerKinds';
import { liftedFlowers, sownFlowers, type Sown } from './sownFlowers';

/**
 * Where the flowers stand. A pure function of the world's seed and the ground,
 * plus the ones pollination has added, so the picture and the butterflies
 * always agree about every single flower.
 */
export interface Flower {
  x: number; y: number; z: number;
  kind: FlowerId;
  /** Height of the stem when grown (metres). */
  tall: number;
  /** 0..1, its own. */
  seed: number;
  /** Baked daylight on the ground there. */
  light: number;
  /** 0 a seed .. 1 grown. */
  age: number;
  /** Set there by hand: the grass round it is kept short, and that does not hide it. */
  hand?: boolean;
  /** Of what grows under water: which way the current lays it (radians about up, from +x), and how hard (0..1). */
  drawn?: { way: number; pull: number };
}

/** Damp ground beside a cave's mouth or a brook: ferns take hold there. */
const dampAt = (x: number, z: number): number => Math.max(dampAtMouth(x, z), 0.55 * brooks.damp(x, z));

/** How much a place is the bank of running water, 0..1: from its edge a few steps up. */
const bankAt = (x: number, z: number, height: number): number => {
  const run = brooks.all.length ? brooks.near(x, z, 5) : null, beside = run ? ease(0.1, 0.3, run.edge) * (1 - ease(2, 5, run.edge)) : 0;
  if (run || height > WATER_LEVEL + 2.4 || height < WATER_LEVEL + 0.12) return beside;
  const { river, riverHalf } = columnInfo(x, z);
  return Math.abs(river) < riverHalf * 3 + 8 ? 1 - ease(0.9, 2.4, height - WATER_LEVEL) : 0;
};

/** Where the middle of a grown flower's head is now, in the wind (the same bend as the shader in FlowerField). */
export function headOf(f: Flower, time: number, rain: number): { x: number; y: number; z: number } {
  const gust = gustAt(f.x, f.z, time), own = f.seed, still = 0.16 + 0.2 * rain, stir = 0.02 + 0.06 * gust;
  const worn = swardWear.at(f.x, f.z), lies = worn.trodden * 1.1;
  const bx = worn.lx * lies + 0.92 * (0.05 + 0.34 * gust) + Math.sin(own * 40) * still + Math.sin(time * 2.3 + own * 30) * stir;
  const bz = worn.lz * lies + 0.38 * (0.05 + 0.34 * gust) + Math.cos(own * 40) * still + Math.cos(time * 1.9 + own * 50) * stir;
  return { x: f.x + bx * f.tall, y: f.y + f.tall * (1 - (bx * bx + bz * bz) * 0.4) - 0.01, z: f.z + bz * f.tall };
}

/** Eaten this far, a flower is gone until the grass has grown back. */
const EATEN = 0.4;
const gone = (x: number, y: number, z: number) => bareAt(x, y, z) || swardWear.at(x, z).eaten > EATEN;

export const CELL = 4;
/** Chances for a plant in one cell: they come in tufts of a few. */
const TRIES = 56, TUFT = 4, SCATTER = 0.42;
const SALT = 7100;

const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Smooth random hills, 0..1, `size` metres across. */
function hills(x: number, z: number, size: number, salt: number): number {
  const gx = x / size, gz = z / size, ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = ease(0, 1, gx - ix), fz = ease(0, 1, gz - iz);
  const at = (i: number, j: number) => hash01(ix + i, salt, iz + j, SALT);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fz) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fz;
}

/** How thickly a kind stands here, 0..1: broad drifts with ragged edges, and a few strays anywhere. */
export function drift(kind: number, x: number, z: number): number {
  const { woodland: wood, bare, wet, bank } = FLOWERS[FLOWER_IDS[kind]] as FlowerKind;
  const v = hills(x, z, 27, kind * 3) * 0.62 + hills(x, z, 9, kind * 3 + 1) * 0.38;
  if (wet) return ease(0.46, 0.60, v); // beds of it, and clean gravel between them
  if (bank) return ease(0.40, 0.62, v) * 1.6 + 0.12; // thickets of one kind, and open bank between
  if (bare) return ease(0.42, 0.72, v) * 0.75 + 0.05; // room between them, nowhere none
  return wood ? ease(0.42, 0.68, v) * 0.6 + 0.03 : ease(0.6, 0.76, v) * 0.9 + 0.006;
}

const byBiome = new Map<number, number[]>();
/** Abundance of every kind in a biome, in the order of FLOWER_IDS. */
function abundance(biome: number): number[] {
  let row = byBiome.get(biome);
  if (!row) {
    const name = Object.entries(BIOME_IDS).find(([, id]) => id === biome)?.[0] ?? '';
    row = FLOWER_IDS.map((id) => (FLOWERS[id] as FlowerKind).lands[name] ?? 0);
    byBiome.set(biome, row);
  }
  return row;
}

/** What the shade of trees leaves of a kind: meadow flowers want the open, woodland ones the wood. */
export const inShade = (kind: FlowerKind, shade: number): number => (kind.wet ? 1 - 0.5 * shade : kind.edge ? 0.35 + ease(0.08, 0.3, shade) * (1 - 0.8 * ease(0.6, 0.85, shade)) : kind.woodland ? ease(0.3, 0.75, shade) : 1 - 0.97 * ease(0.25, 0.65, shade));

/** Ground under a place: height between the texels, how much grows, biome, light; null where nothing stands. */
export function groundUnder(atlas: GroundAtlas, x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const a = atlas.at(ix, iz), b = atlas.at(ix + 1, iz), c = atlas.at(ix, iz + 1), d = atlas.at(ix + 1, iz + 1);
  if (a < 0 || b < 0 || c < 0 || d < 0) return null;
  const g = atlas.data, mix = (k: number) => (g[a + k] * (1 - fx) + g[b + k] * fx) * (1 - fz) + (g[c + k] * (1 - fx) + g[d + k] * fx) * fz;
  const slope = Math.hypot(g[b] - g[a], g[c] - g[a]);
  return { y: mix(0), cover: Math.min(g[a + 1], g[b + 1], g[c + 1], g[d + 1]), biome: atlas.biome(a), light: mix(3), slope };
}

/** The land as it was made, before anyone dug in it. */
type AsMade = (x: number, z: number) => number;
/** What grows on bare ground is gone where that was dug away or buried by more than this (m): no turf tells of it there. */
const DISTURBED = 0.6;
/** How many of the chances at a cave mouth become ferns; and how far the ground there bends from what a column tells (m). */
const AT_MOUTHS = 0.4, BENDS = 1.5;

/** Dry ground that nobody touched, sand or rock: where desert plants stand. */
const untouched = (atlas: GroundAtlas, g: { y: number; slope: number }, x: number, z: number, asMade?: AsMade): boolean =>
  g.slope <= 0.6 && g.y > WATER_LEVEL + 0.7 && !atlas.earth(x, z) && (!asMade || Math.abs(asMade(x, z) - g.y) < DISTURBED);

/** Water over the bed that weed grows in (metres): from the least it wants to where too little light comes down. */
const DEPTH = { least: 0.7, most: 7 };
const current = new RiverCurrent(), pulled = { vx: 0, vz: 0 };

function plant(atlas: GroundAtlas, asMade: AsMade | undefined, kind: FlowerId, x: number, z: number, seed: number, age: number, hand?: Sown): Flower | null {
  const g = groundUnder(atlas, x, z);
  if (!g || g.slope > 0.9) return null;
  const { above, tall, bare, wet, mouths, bank }: FlowerKind = FLOWERS[kind];
  if (wet && tall) {
    const depth = WATER_LEVEL - g.y;
    if (depth < DEPTH.least || depth > DEPTH.most || g.slope > 0.7) return null;
    if (asMade && asMade(x, z) >= WATER_LEVEL) return null; // a pit somebody dug, and dry
    current.at(x, z, pulled);
    return { x, y: g.y, z, kind, seed, light: g.light, age, tall: Math.min(tall[0] + (tall[1] - tall[0]) * seed, depth - 0.12), drawn: { way: Math.atan2(-pulled.vz, pulled.vx), pull: Math.min(1, Math.hypot(pulled.vx, pulled.vz) / RIVER_SPEED) } };
  }
  // Set by hand it holds in bare earth too, until that is dug away or buried.
  const held = !!hand?.hand && g.y > WATER_LEVEL && (hand.gen !== GEN_VERSION || Math.abs(g.y - (hand.y ?? g.y)) < DISTURBED);
  const rooted = held || g.cover >= 0.4 || !!bank && bankAt(x, z, g.y) > 0 && !atlas.earth(x, z) || !!mouths && dampAt(x, z) > 0 && (!asMade || Math.abs(asMade(x, z) - g.y) < BENDS);
  if (bare ? !untouched(atlas, g, x, z, asMade) : !rooted) return null;
  const grass = swardHeight(x, z, g.biome) * (1 - (1 - SHADED_HEIGHT) * woodShade.at(x, z));
  return { x, y: g.y, z, kind, seed, light: g.light, age, ...(held ? { hand: true } : {}), tall: tall ? tall[0] + (tall[1] - tall[0]) * seed : (held ? Math.min(grass, IN_BEDS) : grass) * 1.12 + above[0] + (above[1] - above[0]) * seed };
}

/** In a bed, where no grass stands about them, flowers need not reach over it (m). */
const IN_BEDS = 0.24;

/** Ground a hollow brought back flowers this much more than any other. */
const HEALED_BLOOM = 1.5;

/** Shrubs of the bank leave this much room round anything built (m). */
const OFF_BUILDS = 1.8;

export class MeadowFlowers {
  private readonly cells = new Map<string, { stamp: number; list: Flower[]; growing: boolean }>();
  private readonly sown = new Map<string, Sown[]>();
  private seen = -1;
  private built = -1;
  private lifted = -1;
  /** The sown flowers when they were last sorted into squares. */
  private had: readonly Sown[] = [];
  constructor(private readonly atlas: GroundAtlas = groundAtlas, private readonly asMade?: AsMade) {}

  /** The flowers of one CELL x CELL square. */
  cell(cx: number, cz: number): readonly Flower[] {
    if (this.seen !== sownFlowers.version) {
      // What came, went or changed touches its own square only.
      const all = sownFlowers.all, was = new Set(this.had), are = new Set(all);
      for (const s of [...this.had.filter((o) => !are.has(o)), ...all.filter((o) => !was.has(o))]) this.cells.delete(`${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}`);
      this.sown.clear(); this.seen = sownFlowers.version; this.had = all;
      for (const s of sownFlowers.all) {
        const k = `${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}`, there = this.sown.get(k);
        if (there) there.push(s); else this.sown.set(k, [s]);
      }
    }
    if (this.lifted !== liftedFlowers.version) { this.cells.clear(); this.lifted = liftedFlowers.version; }
    this.heedBuilds();
    const key = `${cx},${cz}`;
    const stamp = this.stamp(cx, cz), known = this.cells.get(key);
    if (known?.stamp === stamp && !known.growing) return known.list; // what still grows is looked at afresh
    const list: Flower[] = [];
    for (let i = 0; i < TRIES; i++) {
      // Tufts: a middle, and plants scattered closely about it.
      const tuft = Math.floor(i / TUFT), h = (n: number) => hash01(cx, i + n * 64, cz, SALT + 1), t = (n: number) => hash01(cx, tuft + n * 64, cz, SALT + 2);
      const a = h(0) * Math.PI * 2, r = SCATTER * Math.sqrt(h(1));
      const x = (cx + t(0)) * CELL + Math.cos(a) * r, z = (cz + t(1)) * CELL + Math.sin(a) * r;
      const o = this.atlas.at(x, z);
      if (o < 0 || liftedFlowers.has(x, z) || (this.atlas.data[o] > WATER_LEVEL && brooks.at(x, z) > 0.45)) continue; // none in a brook
      const here = abundance(this.atlas.biome(o)), shade = woodShade.at(x, z), sunk = this.atlas.data[o] < WATER_LEVEL - DEPTH.least, bloom = 1 + HEALED_BLOOM * this.atlas.life(o), damp = dampAt(x, z), bank = sunk ? 0 : bankAt(x, z, this.atlas.data[o]);
      // Each kind has its share of the chance; where drifts meet, they mingle.
      let roll = h(2), kind = -1;
      for (let k = 0; k < here.length && kind < 0; k++) {
        const own: FlowerKind = FLOWERS[FLOWER_IDS[k]];
        if (here[k] <= 0 || !!own.wet !== sunk || (own.bank && bank <= 0)) continue;
        const p = own.bank ? here[k] * own.bank * bank * drift(k, x, z) : Math.max(own.mouths ? damp * AT_MOUTHS : 0, here[k] * bloom * inShade(own, shade) * drift(k, x, z));
        if (roll < p) kind = k; else roll -= p;
      }
      if (kind < 0 || ((FLOWERS[FLOWER_IDS[kind]] as FlowerKind).bank && builtGround.near(x, z, OFF_BUILDS))) continue;
      const f = plant(this.atlas, this.asMade, FLOWER_IDS[kind], x, z, h(3), 1);
      if (f) list.push(f);
    }
    let growing = false;
    for (const s of this.sown.get(key) ?? []) {
      if (!s.hand && inShade(FLOWERS[s.kind], woodShade.at(s.x, s.z)) < 0.25) continue; // the wood closed over it, or opened
      const f = plant(this.atlas, this.asMade, s.kind, s.x, s.z, hash01(s.x, 0, s.z, SALT + 3), sownFlowers.age(s), s);
      if (f) { list.push(f); growing ||= f.age < 1; }
    }
    if (this.cells.size > 6000) this.cells.clear();
    this.cells.set(key, { stamp, list, growing });
    return list;
  }

  /** One is taken up with its root: nothing grows there again until something is set there. */
  lift(f: Flower): void {
    if (sownFlowers.remove(f.x, f.z)) return;
    liftedFlowers.add(f.x, f.z);
    // Tufts reach over the edges of their square: it may belong to one beside this.
    const cx = Math.floor(f.x / CELL), cz = Math.floor(f.z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) this.cells.delete(`${cx + i},${cz + j}`);
    if (this.lifted === liftedFlowers.version - 1) this.lifted = liftedFlowers.version;
  }

  /** Something was built or taken away: every square is looked at again, a few a frame. */
  private heedBuilds(): void {
    if (this.built !== builtGround.version) { this.cells.clear(); this.built = builtGround.version; }
  }

  /** Of all the ground a square's plants can stand on: tufts reach over its edges, and height leans on the next metre. */
  private stamp(cx: number, cz: number): number {
    const at = [cx * CELL - SCATTER, cz * CELL - SCATTER, (cx + 1) * CELL + SCATTER + 1, (cz + 1) * CELL + SCATTER + 1] as const;
    return this.atlas.stamp(...at) * 1e6 + woodShade.stamp(...at); // both only grow
  }

  /** Whether a flower is still there: not dug up, burnt or eaten. */
  stands(f: Flower): boolean {
    // Tufts reach over the edge of their square, so look in the ones around too.
    return !(f.hand ? burntAt(f.x, f.y, f.z) : gone(f.x, f.y, f.z)) && this.near(f.x, f.z, 0.05).some((o) => o.kind === f.kind);
  }

  /** Whether a square is worked out already (doing it takes ~20 microseconds: do not ask for a thousand at once). */
  ready(cx: number, cz: number): boolean {
    this.heedBuilds();
    return this.cells.get(`${cx},${cz}`)?.stamp === this.stamp(cx, cz);
  }

  /** Every flower within `reach` of a place. */
  near(x: number, z: number, reach: number): Flower[] {
    const out: Flower[] = [];
    const far = reach + SCATTER;
    for (let cz = Math.floor((z - far) / CELL); cz <= Math.floor((z + far) / CELL); cz++) {
      for (let cx = Math.floor((x - far) / CELL); cx <= Math.floor((x + far) / CELL); cx++) {
        for (const f of this.cell(cx, cz)) if (Math.hypot(f.x - x, f.z - z) < reach) out.push(f);
      }
    }
    return out;
  }

  /** How thick the weed stands under water here: 0 none .. 1 a thicket to hide in. */
  weedAt(x: number, z: number): number {
    let n = 0;
    for (const f of this.near(x, z, 0.8)) if ((FLOWERS[f.kind] as FlowerKind).wet) n++;
    return Math.min(1, n / 4);
  }

  /** One to feed on: a grown one, of the kind it was last on when there is any (they keep to a kind). */
  pick(x: number, z: number, reach: number, rand: () => number, like?: string): Flower | null {
    const all = this.near(x, z, reach).filter((f) => FLOWERS[f.kind].heads[1] > 0 && f.age > 0.9 && !(f.hand ? burntAt(f.x, f.y, f.z) : gone(f.x, f.y, f.z)) && Math.hypot(f.x - x, f.z - z) > 0.4);
    const same = all.filter((f) => f.kind === like);
    const from = same.length ? same : all;
    return from.length ? from[Math.floor(rand() * from.length)] : null;
  }

  /** A pollinated flower sets seed: some fall on good ground near it and grow. */
  setSeed(f: { x: number; z: number; kind: string }, rand: () => number, now = Date.now()): boolean {
    if (!Object.hasOwn(FLOWERS, f.kind) || FLOWERS[f.kind as FlowerId].heads[1] === 0 || rand() > SEEDS.chance) return false;
    const a = rand() * Math.PI * 2, r = 0.3 + rand() * rand() * 3.2, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
    const near = this.near(x, z, 1);
    if (near.length >= SEEDS.crowded || near.some((o) => Math.hypot(o.x - x, o.z - z) < 0.12)) return false;
    const seedling = plant(this.atlas, this.asMade, f.kind as FlowerId, x, z, 0, 0);
    if (!seedling || bareAt(x, seedling.y, z) || inShade(FLOWERS[f.kind as FlowerId], woodShade.at(x, z)) < 0.5) return false;
    sownFlowers.sow({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, kind: f.kind as FlowerId, born: now });
    return true;
  }
}

/** Not every visit makes a flower, and none where they already stand close (plants within 1 m). */
export const SEEDS = { chance: 0.3, crowded: 14 };

export const meadowFlowers = new MeadowFlowers(groundAtlas, (x, z) => TerrainService.getHeightAt(x, z));
if (typeof window !== 'undefined') (window as unknown as { __flowers?: unknown }).__flowers = { meadow: meadowFlowers, sown: sownFlowers };
