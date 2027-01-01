import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { GEN_VERSION } from '@/constants';
import { ItemType } from '@/types';
import { FLOWERS } from '@features/flora/flowers/flowerKinds';
import { MeadowFlowers } from '@features/flora/flowers/meadowFlowers';
import { liftedFlowers, sownFlowers } from '@features/flora/flowers/sownFlowers';
import { YOUNG, YoungTrees, heightOf, growth, type TreeGround } from '@features/flora/trees/youngTrees';
import { GARDEN, LIFTED, SEEDS, climateRefuses, heapLeft, itemOf, plantsBerries, rainGives, seedOf, soilRefuses, type SeedItem } from '@features/garden/garden';
import { MADE } from '@features/making/makings';
import { placesIn } from '@features/making/forage';
import { GroundAtlas } from '@features/terrain/logic/groundAtlas';
import { BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

const MIN = 60_000, NOW = 1e12;
const open = (over: Partial<TreeGround> = {}): TreeGround => ({ ground: () => ({ y: 10, cover: 1, slope: 0 }), suits: () => true, trees: () => [], built: () => false, ...over });

describe('what can be planted', () => {
  it('has a thing to carry for each, and says how', () => {
    for (const item of [...Object.keys(SEEDS), ...Object.keys(LIFTED)] as (keyof typeof MADE)[]) {
      expect(MADE[item].use).toBe('plant');
      expect((MADE[item] as { found?: string }).found).toContain('{use}');
    }
    for (const [item, kind] of Object.entries(LIFTED)) { expect(FLOWERS[kind]).toBeTruthy(); expect(itemOf(kind)).toBe(item); }
    expect(itemOf('bramble')).toBeNull();
    expect(seedOf(TreeType.OAK)).toBe(ItemType.ACORN);
    expect(seedOf(TreeType.CACTUS)).toBeNull();
  });
  it('asks for the right ground and climate', () => {
    expect(soilRefuses('turf')).toBeNull(); expect(soilRefuses('earth')).toBeNull();
    expect(soilRefuses('hard', true)).toBe('hard'); expect(soilRefuses('snow')).toBe('hard'); expect(soilRefuses('snow', true)).toBeNull();
    expect(climateRefuses(ItemType.ACORN, 0.9)).toBe('hot'); expect(climateRefuses(ItemType.POD, -0.5)).toBe('cold');
    for (const t of [-1, -0.5, 0, 0.5, 1]) expect((Object.keys(SEEDS) as SeedItem[]).some((s) => !climateRefuses(s, t))).toBe(true); // something grows in every land
    expect([null, 'turf', 'snow', 'hard', 'earth'].map((s) => plantsBerries(s as never))).toEqual([false, false, false, false, true]);
  });
  it('is helped by rain, and by nothing when it is dry', () => {
    expect(rainGives(0, 10_000)).toBe(0);
    expect(rainGives(1, 10_000)).toBe((GARDEN.rain - 1) * 10_000);
    expect(rainGives(0.3, 10_000)).toBeGreaterThan(0);
    expect([heapLeft(0), heapLeft(GARDEN.settles)]).toEqual([1, 0]);
  });
});

describe('a tree set by hand', () => {
  it('may stand near a house and in a crowd, but not in a wall or under a tree', () => {
    const at = (w: Partial<TreeGround>) => new YoungTrees(open(w)).plant(TreeType.OAK, 0, 0, NOW);
    expect(at({ built: (_x, _z, reach = YOUNG.fromBuild) => reach > 1.5 })).toBeNull();
    expect(at({ built: (_x, _z, reach = YOUNG.fromBuild) => reach > 0.5 })).toBe('built');
    expect(at({ trees: (_x, _z, reach) => (reach > 3 ? [3, 4, 5, 6, 7, 8] : []) })).toBeNull();
    expect(at({ trees: () => [1] })).toBe('tree');
    expect(at({ ground: () => ({ y: 10, cover: 0, slope: 0 }) })).toBeNull(); // bare earth: the hand has looked at it
    expect(at({ ground: () => ({ y: 10, cover: 1, slope: 1 }) })).toBe('steep');
    const wood = new YoungTrees(open());
    for (let i = 0; i < 24; i++) expect(wood.plant(TreeType.OAK, (i % 6) * 2.5, Math.floor(i / 6) * 2.5, NOW)).toBeNull();
    expect(wood.plant(TreeType.OAK, 0.3, 0, NOW)).toBe('young');
    expect(wood.sow(TreeType.OAK, 20, 0, 'bird', NOW)).toBe(false); // the wild ones keep to their limits
  });
  it('outlives deer, feet and a house near by, not a wall on top of it or a pit', () => {
    let wall = 2, y = 10;
    const w = new YoungTrees(open({ built: (_x, _z, reach = YOUNG.fromBuild) => reach > wall, ground: () => ({ y, cover: 0, slope: 0 }) }));
    w.plant(TreeType.OAK, 0, 0, NOW);
    for (let i = 0; i < 50; i++) w.browse(0, 0, 60, NOW + MIN);
    w.tend(NOW + MIN);
    expect(w.all).toHaveLength(1);
    wall = 0.1; w.tend(NOW + MIN); expect(w.all).toHaveLength(0);
    wall = 2; w.plant(TreeType.OAK, 0, 0, NOW); y = 8; w.tend(NOW + MIN); expect(w.all).toHaveLength(0);
  });
  it('shows within a minute and grows faster in rain', () => {
    const w = new YoungTrees(open());
    w.plant(TreeType.OAK, 0, 0, NOW);
    expect(heightOf(w.all[0], NOW + MIN)).toBeGreaterThan(0.12);
    const dry = growth(w.all[0], NOW + 10 * MIN);
    w.water(rainGives(1, 5 * MIN), NOW + 10 * MIN);
    expect(growth(w.all[0], NOW + 10 * MIN)).toBeGreaterThan(dry * 3);
  });
  it('makes way for nothing wild when the world is full', () => {
    const w = new YoungTrees(open());
    w.kept.load(Array.from({ length: YOUNG.most }, (_, i) => ({ x: 100 + i * 9, y: 10, z: 0, type: TreeType.OAK, born: NOW, gen: GEN_VERSION, ...(i ? { hand: NOW } : {}) })));
    expect(w.plant(TreeType.OAK, 0, 0, NOW)).toBeNull(); // the one nobody planted goes
    expect(w.plant(TreeType.OAK, 0, 9, NOW)).toBe('full');
  });
});

describe('flowers moved by hand', () => {
  const N = 32 * 32;
  const land = (height: Float32Array = new Float32Array(N).fill(12), cover = 255) => {
    const atlas = new GroundAtlas();
    for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) atlas.write(cx, cz, { height, cover: new Uint8Array(N).fill(cover), biome: new Uint8Array(N).fill(BIOME_IDS.PLAINS), open: new Uint8Array(N).fill(1) });
    return new MeadowFlowers(atlas);
  };
  const kept = new Map<string, string>();
  let off = () => {};
  beforeEach(() => {
    kept.clear();
    const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    vi.stubGlobal('window', { localStorage, addEventListener: () => {}, removeEventListener: () => {} });
    off = sownFlowers.bind(7, 'T');
  });
  afterEach(() => { off(); sownFlowers.load(null); vi.unstubAllGlobals(); });

  it('a wild one that was lifted is gone, alone, and stays gone in the save', () => {
    const m = land(), all = m.near(0, 0, 20), one = all.find((f) => f.kind === 'daisy')!;
    m.lift(one);
    const left = m.near(0, 0, 20);
    expect(left).toHaveLength(all.length - 1);
    expect(left.some((f) => f.x === one.x && f.z === one.z)).toBe(false);
    expect(liftedFlowers.has(one.x, one.z)).toBe(true);
    off(); off = sownFlowers.bind(7, 'T');
    expect(land().near(0, 0, 20)).toHaveLength(all.length - 1);
  });
  it('one set by hand stands at once, in bare earth too, and can be taken up again', () => {
    const m = land(undefined, 0);
    sownFlowers.set('poppy', 1.5, 2.5, 12, GEN_VERSION, true);
    const f = m.near(1.5, 2.5, 0.2).find((o) => o.kind === 'poppy')!;
    expect(f.age).toBe(1);
    expect(f.hand).toBe(true);
    m.lift(f);
    expect(m.near(1.5, 2.5, 0.2)).toHaveLength(0);
    expect(sownFlowers.all).toHaveLength(0);
  });
  it('goes with the ground it stood on', () => {
    sownFlowers.set('poppy', 1.5, 2.5, 12, GEN_VERSION, true);
    expect(land(new Float32Array(N).fill(10), 0).near(1.5, 2.5, 0.2)).toHaveLength(0);
  });
  it('a planted berry takes its time, and less of it in the rain', () => {
    const now = Date.now();
    sownFlowers.set('bramble', 0, 0, 12, GEN_VERSION, false, now);
    const s = () => sownFlowers.age(sownFlowers.all[0], now + 4 * MIN);
    const dry = s();
    expect(dry).toBeGreaterThan(0.2); expect(dry).toBeLessThan(0.5);
    sownFlowers.water(2 * MIN, now + 4 * MIN);
    expect(s()).toBeGreaterThan(dry);
  });
});

describe('seeds under the trees', () => {
  it('lie near a tree of their own kind, and only there', () => {
    const trees = new Float32Array([TreeType.OAK, TreeType.PINE, TreeType.CACTUS, TreeType.GUM].flatMap((t, i) => [4 + i * 8, 20, 16, t, 1]));
    const lie = Array.from({ length: 40 }, (_, c) => placesIn(c, 3, { trees, height: () => 20, birds: () => 0, deer: () => 0, sea: () => 0 }, () => 0)).flat().filter((p) => Object.hasOwn(SEEDS, p.kind));
    expect(lie.length).toBeGreaterThan(20);
    expect(new Set(lie.map((p) => p.kind))).toEqual(new Set([ItemType.ACORN, ItemType.CONE, ItemType.GUMNUT]));
    for (const p of lie) {
      const i = [ItemType.ACORN, ItemType.CONE, null, ItemType.GUMNUT].indexOf(p.kind as ItemType);
      expect(Math.hypot(((p.x % 32) + 32) % 32 - (4 + i * 8), ((p.z % 32) + 32) % 32 - 16)).toBeLessThan(3.3);
    }
  });
});
