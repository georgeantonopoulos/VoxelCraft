import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { setBurn } from '@core/graphics/burns';
import { GroundAtlas, type GroundSource } from '@features/terrain/logic/groundAtlas';
import { FLOWERS, FLOWER_IDS, type FlowerKind } from '@features/flora/flowers/flowerKinds';
import { buildFlower } from '@features/flora/flowers/flowerShapes';
import { headOf, inShade, MeadowFlowers } from '@features/flora/flowers/meadowFlowers';
import { SOWN, sownFlowers } from '@features/flora/flowers/sownFlowers';
import { woodShade } from '@features/terrain/logic/woodShade';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { WATER_LEVEL } from '@/constants';
import { makeAgent, updateButterflies, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const N = 32 * 32;
const ground = (over: Partial<GroundSource> = {}): GroundSource => ({
  height: new Float32Array(N).fill(12), cover: new Uint8Array(N).fill(255), biome: new Uint8Array(N).fill(BIOME_IDS.PLAINS), open: new Uint8Array(N).fill(1), ...over,
});
const land = (src = ground()) => {
  const atlas = new GroundAtlas();
  for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) atlas.write(cx, cz, src);
  return { atlas, meadow: new MeadowFlowers(atlas) };
};

describe('meadow flowers', () => {
  beforeEach(() => sownFlowers.load(null));
  afterEach(() => { setBurn('test', null); vi.unstubAllGlobals(); });

  it('grow in drifts on turf, the same every time, and nowhere else', () => {
    const a = land().meadow.near(0, 0, 50), b = land().meadow.near(0, 0, 50);
    expect(a.length).toBeGreaterThan(500);
    expect(a).toEqual(b);
    for (const f of a) { expect(f.y).toBeCloseTo(12); expect(f.tall).toBeGreaterThan(0.1); expect(f.tall).toBeLessThan(1.5); }
    // Drifts: some squares are full of a kind, many have none.
    const squares = Array.from({ length: 144 }, (_, i) => land().meadow.cell((i % 12) - 6, Math.floor(i / 12) - 6).filter((f) => f.kind === 'daisy').length);
    expect(Math.max(...squares)).toBeGreaterThan(10);
    expect(squares.filter((n) => n <= 1).length).toBeGreaterThan(40);
    expect(land(ground({ cover: new Uint8Array(N) })).meadow.near(0, 0, 50)).toHaveLength(0);
    // Desert: bushes and dry tufts, and room between them.
    const dry = land(ground({ biome: new Uint8Array(N).fill(BIOME_IDS.DESERT), cover: new Uint8Array(N) })).meadow.near(0, 0, 50);
    expect(dry.length).toBeGreaterThan(60);
    const red = { biome: new Uint8Array(N).fill(BIOME_IDS.RED_DESERT), cover: new Uint8Array(N) };
    expect(land(ground({ ...red, height: new Float32Array(N).fill(3) })).meadow.near(0, 0, 50).filter((f) => !f.drawn)).toHaveLength(0); // the bed of a river
    expect(land(ground({ ...red, cover: new Uint8Array(N).fill(1) })).meadow.near(0, 0, 50)).toHaveLength(0); // dead ground round a hollow
    // Dug out, they are gone, and nowhere else.
    const dug = land(ground({ ...red, height: new Float32Array(N).fill(12).fill(10, 0, N / 2) })), pit = new MeadowFlowers(dug.atlas, () => 12).near(0, 0, 50);
    expect(pit.length).toBeGreaterThan(20);
    for (const f of pit) expect(f.y).toBeGreaterThan(11.4);
    expect(dry.length).toBeLessThan(2500);
    expect(dry.every((f) => (FLOWERS[f.kind] as FlowerKind).bare)).toBe(true);
  });

  it('weed grows on the bed only, below the surface, in beds that hide a fish', () => {
    const at = (y: number, biome: number = BIOME_IDS.PLAINS) => land(ground({ height: new Float32Array(N).fill(y), biome: new Uint8Array(N).fill(biome), cover: new Uint8Array(N) })).meadow;
    const river = at(WATER_LEVEL - 2.5), all = river.near(0, 0, 50);
    expect(all.length).toBeGreaterThan(200);
    for (const f of all) {
      expect((FLOWERS[f.kind] as FlowerKind).wet, f.kind).toBe(true);
      expect(f.y + f.tall).toBeLessThan(WATER_LEVEL);
      expect(f.drawn!.pull).toBeGreaterThanOrEqual(0); expect(f.drawn!.pull).toBeLessThanOrEqual(1);
    }
    const spots = Array.from({ length: 400 }, (_, i) => river.weedAt((i % 20) * 4 - 40, Math.floor(i / 20) * 4 - 40));
    expect(Math.max(...spots)).toBe(1);
    expect(spots.filter((w) => w === 0).length).toBeGreaterThan(100); // clean gravel between the beds
    expect(at(WATER_LEVEL - 0.4).near(0, 0, 50)).toHaveLength(0); // too shallow
    expect(at(WATER_LEVEL - 12).near(0, 0, 50)).toHaveLength(0); // too dark
    expect(at(WATER_LEVEL - 2.5, BIOME_IDS.SNOW).near(0, 0, 50)).toHaveLength(0); // too cold
    expect(land().meadow.near(0, 0, 50).some((f) => f.drawn)).toBe(false);
    // A pit dug that deep on dry land stays dry; a river dug deeper is still a river.
    const dug = land(ground({ height: new Float32Array(N).fill(WATER_LEVEL - 2.5), cover: new Uint8Array(N) })).atlas;
    expect(new MeadowFlowers(dug, () => 12).near(0, 0, 50)).toHaveLength(0);
    expect(new MeadowFlowers(dug, () => WATER_LEVEL - 1).near(0, 0, 50).length).toBeGreaterThan(200);
  });

  it('new ground brings its flowers, and leaves the rest as they were', () => {
    const { atlas, meadow } = land(), far = meadow.cell(-12, -12), near = meadow.cell(2, 2);
    atlas.write(0, 0, ground({ cover: new Uint8Array(N) }));
    expect(meadow.ready(-12, -12)).toBe(true);
    expect(meadow.ready(2, 2)).toBe(false);
    expect(meadow.cell(-12, -12)).toBe(far);
    expect(near.length).toBeGreaterThan(0);
    expect(meadow.cell(2, 2)).toHaveLength(0);
    // A seed shows in its own square at once.
    meadow.cell(-3, -3);
    sownFlowers.sow({ x: -10, z: -10, kind: 'poppy', born: Date.now() });
    expect(meadow.cell(-3, -3).some((f) => f.kind === 'poppy' && f.x === -10)).toBe(true);
    expect(meadow.cell(-12, -12)).toBe(far);
  });

  it('bared ground keeps no flower, also where tufts reach over the edge of a chunk, whatever loaded first', () => {
    const { atlas, meadow } = land();
    meadow.near(0, 0, 45);
    for (let cz = -2; cz < 2; cz++) atlas.write(-1, cz, ground({ cover: new Uint8Array(N) }));
    expect(meadow.near(0, 0, 45).filter((f) => f.x > -32 && f.x < -1)).toHaveLength(0);
    expect(meadow.near(0, 0, 45)).toEqual(new MeadowFlowers(atlas).near(0, 0, 45));
    const late = new GroundAtlas(), seen = new MeadowFlowers(late);
    for (let cx = 1; cx >= -2; cx--) for (let cz = 1; cz >= -2; cz--) { late.write(cx, cz, ground()); seen.near(0, 0, 45); }
    expect(seen.near(0, 0, 45)).toEqual(land().meadow.near(0, 0, 45));
  });

  it('a full world takes a new seed without looking at every square again', () => {
    const { meadow } = land();
    for (let i = 0; i < SOWN.most; i++) sownFlowers.sow({ x: -30 + (i % 8), z: -30, kind: 'daisy', born: 0 });
    for (let c = -8; c < 8; c++) for (let d = -8; d < 8; d++) meadow.cell(c, d);
    const before = meadow.cell(5, 5);
    sownFlowers.sow({ x: 10, z: 10, kind: 'poppy', born: 0 });
    expect(meadow.cell(2, 2).some((f) => f.x === 10 && f.kind === 'poppy')).toBe(true);
    expect(meadow.cell(5, 5)).toBe(before);
    expect(meadow.cell(-8, -8).filter((f) => f.x === -30 && f.z === -30)).toHaveLength(SOWN.most / 8 - 1);
    // Another world's flowers replace them all.
    sownFlowers.load([{ x: -10, z: -10, kind: 'poppy', born: 0 }]);
    expect(meadow.cell(2, 2).some((f) => f.x === 10)).toBe(false);
    expect(meadow.cell(-3, -3).some((f) => f.x === -10)).toBe(true);
  });

  it('nobody feeds on a burnt flower, and one dug up from under a butterfly lets it go', () => {
    const { atlas, meadow } = land(), rand = mulberry32(2), f = meadow.near(0, 0, 12)[0];
    expect(meadow.stands(f)).toBe(true);
    setBurn('test', new THREE.Vector4(f.x, f.y, f.z, 2));
    expect(meadow.stands(f)).toBe(false);
    for (let i = 0; i < 40; i++) { const o = meadow.pick(f.x, f.z, 5, rand); if (o) expect(Math.hypot(o.x - f.x, o.z - f.z)).toBeGreaterThan(2); }
    setBurn('test', null);
    const a = Object.assign(makeAgent(f.x, 12.5, f.z, 0, rand), { sat: true, t: 100, spot: { ...headOf(f, 0, 0), high: true, flower: { ...f, head: () => headOf(f, 0, 0), stands: () => meadow.stands(f) } } });
    const g: Group = { kind: 'butterfly', state: 'fly', timer: 1, tx: 0, ty: 13, tz: 0, members: [a] };
    const world: WildlifeWorld = { groundAt: () => 12, waterAt: () => null, habitat: () => 1 }, player = { x: 200, y: 12, z: 200 };
    updateButterflies(g, 1 / 30, player, world, rand);
    expect(a.sat).toBe(true);
    for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) atlas.write(cx, cz, ground({ cover: new Uint8Array(N) }));
    updateButterflies(g, 1 / 30, player, world, rand);
    expect(a.sat).toBe(false);
  });

  it('each world keeps its own flowers', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }, addEventListener: () => {}, removeEventListener: () => {} });
    const leave = sownFlowers.bind(1, 'LUSH');
    sownFlowers.sow({ x: 1, z: 1, kind: 'daisy', born: 5 });
    leave();
    const leaveOther = sownFlowers.bind(2, 'LUSH');
    expect(sownFlowers.all).toHaveLength(0);
    leaveOther();
    const again = sownFlowers.bind(1, 'LUSH');
    expect(sownFlowers.all).toEqual([{ x: 1, z: 1, kind: 'daisy', born: 5 }]);
    again();
    expect([...kept.keys()]).toEqual(['vc-flowers-v1-1:LUSH']);
  });

  it('every kind builds a whole plant whose petals close', () => {
    for (const id of FLOWER_IDS) for (const fine of [true, false]) {
      const g = buildFlower(FLOWERS[id] as FlowerKind, 1, fine), open = g.getAttribute('position').array, shut = g.getAttribute('aShut').array, part = g.getAttribute('aPart').array;
      for (const v of [...open, ...shut, ...g.getAttribute('normal').array]) expect(Number.isFinite(v)).toBe(true);
      let wide = 0, narrow = 0;
      for (let i = 0; i < open.length / 3; i++) if (part[i * 4 + 3] === 1 && part[i * 4] === 1) { wide = Math.max(wide, Math.hypot(open[i * 3], open[i * 3 + 2])); narrow = Math.max(narrow, Math.hypot(shut[i * 3], shut[i * 3 + 2])); }
      const kind: FlowerKind = FLOWERS[id];
      if (!kind.form) expect(narrow, id).toBeLessThan(wide); // bells hang open, a fern has none
      expect(g.getIndex()!.count / 3, id).toBeLessThan(kind.form === 'fern' || kind.form === 'bush' || kind.form === 'laurel' || kind.form === 'fan' || kind.form === 'bramble' ? (fine ? 18500 : 3400) : fine ? 2600 : kind.form ? 420 : 260);
    }
  });

  it('meadow flowers keep to the open, woodland ones to the shade, and nobody feeds on a fern', () => {
    for (const id of FLOWER_IDS) {
      const kind: FlowerKind = FLOWERS[id];
      if (kind.edge) { expect(inShade(kind, 0.4), id).toBeGreaterThan(inShade(kind, 1)); continue; }
      expect(inShade(kind, 0), id).toBe(kind.woodland ? 0 : 1);
      expect(inShade(kind, 1), id).toBeCloseTo(kind.wet ? 0.5 : kind.woodland ? 1 : 0.03);
    }
    expect(land().meadow.setSeed({ x: 0, z: 0, kind: 'fern' }, () => 0)).toBe(false);
  });

  it('follow the trees: a wood brings its own flowers, and they do not walk out of it', () => {
    const { meadow } = land(), kinds = () => { const f = meadow.near(0, 0, 14); return { all: f.length, wood: f.filter((o) => (FLOWERS[o.kind] as FlowerKind).woodland).length }; };
    const trees = Array.from({ length: 25 }, (_, i) => [(i % 5) * 6.4 + 3.2, 0, Math.floor(i / 5) * 6.4 + 3.2, TreeType.OAK, 1]).flat();
    const shade = (list: number[]) => { for (let i = 0; i < 400; i++) woodShade.update(0, 0, 0, () => list); };
    const seeds = (kind: string) => { const r = mulberry32(2); let n = 0; for (let i = 0; i < 100; i++) if (meadow.setSeed({ x: i % 10, z: Math.floor(i / 10), kind }, () => r() * 0.3)) n++; sownFlowers.load(null); return n; };
    try {
      expect(kinds().wood).toBe(0);
      expect(seeds('bluebell')).toBe(0);
      shade(trees);
      const now = kinds();
      expect(now.wood).toBeGreaterThan(now.all * 0.8);
      expect(seeds('bluebell')).toBeGreaterThan(5); expect(seeds('daisy')).toBe(0);
      shade([]);
      expect(kinds().wood).toBe(0);
    } finally { woodShade.clear(); }
  });

  it('butterflies feed on them, and pollinated ones set seed that grows', () => {
    const { meadow } = land(), rand = mulberry32(4);
    let fed = 0, spread = 0, time = 0;
    const world: WildlifeWorld = {
      groundAt: () => 12, waterAt: () => null, habitat: () => 1,
      flower: (x, z, reach, r, like) => { const f = meadow.pick(x, z, reach, r, like); return f && { ...f, head: () => headOf(f, time, 0), stands: () => meadow.stands(f) }; },
      pollinated: (f, r) => { spread++; meadow.setSeed(f, r, 1000); },
    };
    const start = meadow.near(0, 0, 20)[0];
    const g: Group = { kind: 'butterfly', state: 'fly', timer: 1, tx: start.x, ty: 13, tz: start.z, members: [0, 1, 2, 3].map((i) => makeAgent(start.x + i, 13, start.z, 0, rand)) };
    const sat = g.members.map(() => false);
    for (let i = 0; i < 30 * 600; i++) {
      time += 1 / 30;
      updateButterflies(g, 1 / 30, { x: 200, y: 12, z: 200 }, world, rand);
      g.members.forEach((a, k) => {
        if (a.sat && !sat[k] && a.spot?.flower) {
          fed++;
        }
        if (a.sat && sat[k] && a.spot?.flower) { const h = a.spot.flower.head(); expect(Math.hypot(h.x - a.x, h.y - a.y, h.z - a.z)).toBeLessThan(1e-6); expect(Math.hypot(h.x - a.spot.flower.x, h.z - a.spot.flower.z)).toBeLessThan(0.5); }
        sat[k] = !!a.sat;
      });
    }
    expect(fed).toBeGreaterThan(40);
    expect(spread).toBeGreaterThan(15);
    expect(sownFlowers.all.length).toBeGreaterThan(2);
    const s = sownFlowers.all[0];
    expect(sownFlowers.age(s, 1000)).toBe(0);
    expect(sownFlowers.age(s, 1000 + SOWN.growth)).toBe(1);
  });

  it('a saved world with nonsense in it still opens, and never holds more than its share', () => {
    sownFlowers.load([null, { x: 1, z: 2, kind: 'triffid', born: 0 }, { x: 'a', z: 2, kind: 'daisy', born: 0 }, { x: 1, z: 2, kind: 'daisy', born: 0 }]);
    expect(sownFlowers.all).toHaveLength(1);
    for (let i = 0; i < SOWN.most + 20; i++) sownFlowers.sow({ x: i, z: 0, kind: 'daisy', born: i });
    expect(sownFlowers.all).toHaveLength(SOWN.most);
    expect(sownFlowers.all.at(-1)!.x).toBe(SOWN.most + 19);
  });
});
