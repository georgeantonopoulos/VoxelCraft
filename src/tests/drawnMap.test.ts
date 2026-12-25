import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { DrawnMap, mapKey, REACH } from '@features/map/drawnMap';
import { builds } from '@features/map/landmarks';
import { drawTile, TILE } from '@features/map/land';
import { inked, lengthOf, onPaper } from '@features/map/pen';
import { CELL, cellAt, SeenLand } from '@features/map/seen';
import { EMPTY, fitted, loadSketch, pack, ROOM, rub, saveSketch, sizeOf, thin, unpack, type Sketch, type Stroke } from '@features/map/sketch';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { WATER_LEVEL } from '@/constants';

const world = (seed: number, type = WorldType.DEFAULT) => { initializeNoise(seed); BiomeManager.reinitialize(seed); BiomeManager.setWorldType(type); };
/** A hand's scribble: a point every few pixels. */
const scribble = (n: number, at = 0): Stroke => ({ stick: 'charcoal', w: 1.5, line: Array.from({ length: n }, (_, i) => [at + i * 1.3 + Math.sin(i / 7) * 6, at + Math.cos(i / 5) * 9]).flat() });

describe('what the player has seen', () => {
  it('is only the land they have been near', () => {
    const seen = new SeenLand(), news = seen.look(0, 0, REACH);
    expect(news.length).toBe(seen.count);
    expect(seen.at(5, 5)).toBe(true);
    expect(seen.at(REACH + CELL, 0)).toBe(false);
    expect(seen.look(1, 1, REACH - CELL)).toEqual([]);
    expect(news.slice(0, 4)).toContain(cellAt(0, 0));
  });

  it('comes back from the save, on every side of the middle of the world', () => {
    const seen = new SeenLand();
    for (let i = 0; i < 40; i++) seen.look(-900 + i * 37, 700 - i * 41, REACH);
    const again = SeenLand.load(JSON.parse(JSON.stringify(seen.save())));
    expect(again.count).toBe(seen.count);
    for (let i = 0; i < 40; i++) expect(again.at(-900 + i * 37, 700 - i * 41)).toBe(true);
    expect(again.at(900, 700)).toBe(false);
    expect(again.bounds()).toEqual(seen.bounds());
    expect(SeenLand.load({ '0,0': 'not ours', x: 'AAAA', '1,1': 5 }).count).toBe(0);
  });

  it('stays small: a hundred kilometres of wandering', () => {
    const seen = new SeenLand();
    let x = 0, z = 0;
    for (let i = 0; i < 4000; i++) { const a = Math.sin(i * 0.013) * 3 + i * 0.002; x += Math.cos(a) * 25; z += Math.sin(a) * 25; seen.look(x, z, REACH); }
    expect(seen.count).toBeGreaterThan(5000);
    expect(JSON.stringify(seen.save()).length).toBeLessThan(40_000);
  });
});

describe('the drawing of the land', () => {
  beforeEach(() => world(1337));

  it('is the same every time', () => {
    const one = drawTile(3, -7);
    drawTile(4, -7);
    expect(drawTile(3, -7)).toEqual(one);
    expect(one.pictures.length).toBeGreaterThan(5);
  });

  it('draws its shores where the water ends', () => {
    let points = 0, off = 0;
    for (let tz = -4; tz < 4; tz++) for (let tx = 0; tx < 5; tx++) for (const l of drawTile(tx, tz).lines) {
      if (l.w < 1) continue;
      // The place on the land is not kept, but the sheet is never off by more than a stone's throw.
      for (let i = 0; i < l.line.length; i += 8) {
        points++;
        let wet = false, dry = false;
        for (let a = -24; a <= 24; a += 6) for (let b = -24; b <= 24; b += 6) if (columnInfo(l.line[i] + a, l.line[i + 1] + b).height < WATER_LEVEL) wet = true; else dry = true;
        if (!wet || !dry) off++;
      }
    }
    expect(points).toBeGreaterThan(100);
    expect(off / points).toBeLessThan(0.05);
  });

  it('carries a shore on from one tile to the next', () => {
    const ends: [number, number][] = [];
    let open = 0;
    const tiles = [];
    for (let tz = -4; tz < 4; tz++) for (let tx = 0; tx < 5; tx++) tiles.push(...drawTile(tx, tz).lines.filter((l) => l.w > 1));
    for (const l of tiles) ends.push([l.line[0], l.line[1]], [l.line[l.line.length - 2], l.line[l.line.length - 1]]);
    // Inside the rectangle every end of a stretch lies on the end of another.
    const inside = ends.filter(([x, z]) => x > 30 && x < 5 * TILE - 30 && z > -4 * TILE + 30 && z < 4 * TILE - 30);
    for (const [x, z] of inside) if (ends.filter(([a, b]) => Math.hypot(a - x, b - z) < 0.6).length < 2) open++;
    expect(inside.length).toBeGreaterThan(20);
    expect(open).toBe(0);
  });

  it('has nothing without numbers in it, in any land', () => {
    for (const type of Object.values(WorldType)) {
      world(77, type);
      for (const [x, z] of [[0, 0], [9, -4], [-13, 6]]) {
        const t = drawTile(x, z);
        for (const l of t.lines) { expect(l.line.every(Number.isFinite)).toBe(true); expect(inked(l).every(Number.isFinite)).toBe(true); }
        for (const p of t.pictures) for (const q of p.pulls) expect(inked(q, 0.4).every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('is a little off, never far off', () => {
    for (let i = 0; i < 200; i++) { const x = i * 71 - 6000, z = i * 37, [a, b] = onPaper(x, z); expect(Math.hypot(a - x, b - z)).toBeLessThan(23); }
  });

  it('lets a line grow to its whole length', () => {
    const line = [0, 0, 10, 0, 20, 5], whole = lengthOf(line);
    const reach = (share: number) => Math.max(...inked({ line, w: 1 }, share).filter((_, i) => i % 2 === 0));
    expect(reach(0.25)).toBeLessThan(whole * 0.3);
    expect(reach(0.5)).toBeGreaterThan(reach(0.25));
    expect(reach(1)).toBeGreaterThan(19);
  });
});

describe('what the player draws on it', () => {
  it('keeps a stroke to a quarter of a metre', () => {
    const { line } = scribble(80, -700), back = unpack(pack(line));
    expect(back.length).toBe(line.length);
    back.forEach((v, i) => expect(Math.abs(v - line[i])).toBeLessThanOrEqual(0.126));
    expect(pack(line)).not.toMatch(/["\\]/);
    expect(unpack('\u0001')).toEqual([]);
  });

  it('thins a line without moving it', () => {
    const { line } = scribble(400), few = thin(line, 0.3);
    expect(few.length).toBeLessThan(line.length / 2);
    expect(few.slice(0, 2)).toEqual(line.slice(0, 2));
    expect(few.slice(-2)).toEqual(line.slice(-2));
    for (let i = 0; i < line.length; i += 2) {
      let near = Infinity;
      for (let k = 0; k + 3 < few.length; k += 2) {
        const dx = few[k + 2] - few[k], dz = few[k + 3] - few[k + 1], t = Math.max(0, Math.min(1, ((line[i] - few[k]) * dx + (line[i + 1] - few[k + 1]) * dz) / (dx * dx + dz * dz)));
        near = Math.min(near, Math.hypot(few[k] + t * dx - line[i], few[k + 1] + t * dz - line[i + 1]));
      }
      expect(near).toBeLessThanOrEqual(0.31);
    }
  });

  it('rubs out only what is under the crumb', () => {
    const line: Stroke = { stick: 'ochre', w: 1, line: [0, 0, 100, 0] }, s: Sketch = { strokes: [line], words: [{ stick: 'berry', x: 0, z: 50, size: 8, text: 'home' }] };
    expect(rub(s, 50, 30, 5)).toBe(s);
    const cut = rub(s, 50, 0, 5);
    expect(cut.strokes.map((k) => k.line.map((v) => Math.round(v * 1e6) / 1e6))).toEqual([[0, 0, 44.5, 0], [55.5, 0, 100, 0]]);
    expect(cut.words).toHaveLength(1);
    expect(rub(s, 6, 52, 3).words).toHaveLength(0);
    expect(rub({ strokes: [{ ...line, line: [1, 1] }], words: [] }, 0, 0, 3).strokes).toHaveLength(0);
  });

  it('never outgrows its room, and says the same after a save', () => {
    const s: Sketch = { strokes: Array.from({ length: 3000 }, (_, i) => scribble(90, i % 50)), words: [] }, kept = fitted(s);
    expect(sizeOf(s)).toBeGreaterThan(ROOM);
    expect(sizeOf(kept)).toBeLessThanOrEqual(ROOM);
    expect(JSON.stringify(saveSketch(kept)).length).toBeLessThan(200_000);
    const small: Sketch = { strokes: [scribble(30)], words: [{ stick: 'berry', x: 3, z: 4, size: 6, text: 'deer here' }] }, back = loadSketch(JSON.parse(JSON.stringify(saveSketch(small))));
    expect(back.words).toEqual(small.words);
    expect(back.strokes[0].line.length).toBe(60);
    expect(loadSketch(null)).toEqual(EMPTY);
    expect(loadSketch({ s: [[9, 1, 'x']], w: 'no' } as never)).toEqual(EMPTY);
  });
});

describe('the map as it is kept', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    world(1337);
    store.clear();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } }, addEventListener: () => {}, removeEventListener: () => {} });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('begins blank in a world that never had one, with the place one stands on', () => {
    const map = new DrawnMap(), leave = map.bind(1, 'LUSH');
    expect(map.seen.count).toBe(0);
    map.walk(300, -200);
    expect(map.from).toEqual([300, -200]);
    expect(map.seen.at(300, -200)).toBe(true);
    leave();
    expect(store.has(mapKey(1, 'LUSH'))).toBe(true);
  });

  it('comes back whole, each world with its own', () => {
    const map = new DrawnMap(), leave = map.bind(1, 'LUSH');
    map.walk(0, 0);
    map.walk(60, 0, [{ x: 70, z: 5 }, { x: 900, z: 0 }]);
    map.walk(64, 0, [{ x: 70, z: 5 }]);
    map.draw({ strokes: [scribble(12)], words: [] });
    leave();
    const other = map.bind(2, 'LUSH');
    expect([map.seen.count, map.sketch.strokes.length, map.canTakeBack]).toEqual([0, 0, false]);
    other();
    const again = map.bind(1, 'LUSH');
    expect(map.stones).toEqual([[70, 5]]);
    expect(map.from).toEqual([0, 0]);
    expect(map.seen.at(60, 0)).toBe(true);
    expect(map.sketch.strokes).toHaveLength(1);
    expect(map.news).toEqual([]);
    again();
  });

  it('takes back a stroke, a rub as one, and no more than was drawn', () => {
    const map = new DrawnMap(), leave = map.bind(1, 'LUSH'), a = scribble(12), b = scribble(12, 200);
    map.draw({ strokes: [a], words: [] });
    map.draw({ strokes: [a, b], words: [] });
    map.draw(rub(map.sketch, 200, 209, 3));
    map.draw(rub(map.sketch, 208, 205, 6), true);
    map.takeBack();
    expect(map.sketch.strokes).toEqual([a, b]);
    map.takeBack(); map.takeBack();
    expect([map.sketch.strokes.length, map.canTakeBack]).toEqual([0, false]);
    map.takeBack();
    leave();
  });
});

it('one picture for each homestead, none for a lone plank', () => {
  const hut = Array.from({ length: 30 }, (_, i) => [100 + (i % 6), 40 + Math.floor(i / 6)] as const);
  expect(builds([...hut, [500, 500], [300, 0], [304, 2], [308, 4]])).toHaveLength(2);
});
