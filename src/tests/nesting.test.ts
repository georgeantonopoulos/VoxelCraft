import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ItemType } from '@/types';
import { useWorldStore } from '@/state/WorldStore';
import { NEST, Nests, stageOf, type NestBox, type NestNews } from '@features/creatures/wildlife/nesting';
import type { PlayerInfo, WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { LEFT, NEST_AT, NESTBOX, badPlace, boxOf, nestBoxes, nestIn, noPair } from '@features/making/nestBox';
import { placeOn } from '@features/making/setting';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { healedLand } from '@features/terrain/logic/healedLand';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { HOOK } from '@features/making/makings';
import { applyCut, cutsFor, missingFor } from '@features/building/logic/carpentry';
import { ANIMAL_PAGES } from '@features/grove/journal';
import type { LogData } from '@/state/LogStore';

const MIN = 60000;
const dice = (seed = 7) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
/** A trunk with a box on it, looking to +Z, flat land, a branch here and there. */
const home = (began?: number): NestBox => ({ id: 'a', x: 0, y: 2.2, z: 0.4, ox: 0, oz: 1, began });
const live = (box: NestBox, player: PlayerInfo = { x: 9, y: 1.6, z: 5, speed: 0 }, seed = 7, more: Partial<WildlifeWorld> = {}) => {
  const voices: string[] = [], news: NestNews['kind'][] = [], nests = new Nests(), rand = dice(seed), at = { now: 1e12 };
  const world: WildlifeWorld = {
    groundAt: () => 0, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 }, voice: (w) => { voices.push(w); }, sings: () => { voices.push('song'); },
    perches: (x, z, n) => Array.from({ length: n }, (_, i) => ({ x: x + i, y: 4, z, tree: 0 })), ...more,
  } as WildlifeWorld;
  const boxes = [box];
  let last = { groups: [], free: [], news: [] } as ReturnType<Nests['step']>;
  const run = (seconds: number, each?: (s: typeof last) => void) => { for (let t = 0; t < seconds; t += 1 / 30) { at.now += 1000 / 30; last = nests.step(boxes, 1 / 30, at.now, player, world, rand); news.push(...last.news.map((n) => n.kind)); each?.(last); } };
  return { nests, boxes, world, player, voices, news, at, run, last: () => last };
};

describe('a pair in a nest box', () => {
  it('goes by the clock, also while nobody is there', () => {
    expect([0, 2.9, 3.1, 7.9, 8.1, 12.9, 13.1, 14.9, 15.1, 1e6].map((m) => stageOf(0, m * MIN))).toEqual(['build', 'build', 'sit', 'sit', 'feed', 'feed', 'leave', 'leave', 'done', 'done']);
    expect(stageOf(5000, 0)).toBe('build'); // a clock that was put back
  });
  it('finds a new box, looks at it and moves in', () => {
    for (const seed of [3, 7, 11, 19]) {
      const m = live(home(), undefined, seed);
      m.run(100);
      expect(m.news.slice(0, 2), `seed ${seed}`).toEqual(['found', 'moved']);
      expect(m.boxes[0].began).toBeGreaterThan(1e12);
    }
  });
  it('comes only by day, when it is dry, and not to somebody who stands before the box', () => {
    for (const [player, more] of [[undefined, { conditions: { daylight: 0, rain: 0 } }], [undefined, { conditions: { daylight: 1, rain: 1 } }], [{ x: 0, y: 1.6, z: 3, speed: 0 }, {}]] as const) {
      const m = live(home(), player as PlayerInfo | undefined, 7, more as Partial<WildlifeWorld>);
      m.run(100); expect(m.news).toEqual([]);
    }
  });
  it('lives through it all: grass, eggs, food, young that fly, and is a flock like any other after', () => {
    const m = live(home()), deed = ANIMAL_PAGES.bird.deeds.find((d) => d.id === 'nest')!, carried = new Set<string>();
    let most = 0, visits = 0, was = 0, flock = 0;
    m.run(17.5 * 60, (s) => {
      for (const g of s.groups) { expect(g.members.length).toBeGreaterThan(0); expect(g.nest).toBe('a'); expect((deed as { when: (s: unknown) => boolean }).when({ state: g.state, agent: g.members[0], nest: m.nests.stage('a') })).toBe(m.nests.stage('a') === 'feed' || m.nests.stage('a') === 'leave'); most = Math.max(most, g.members.length); for (const a of g.members) { expect(Number.isFinite(a.x + a.y + a.z + a.yaw)).toBe(true); expect(a.y).toBeGreaterThan(-0.05); expect(Math.hypot(a.x, a.z)).toBeLessThan(60); } }
      for (const c of m.nests.carried) carried.add(c.what);
      const pegged = s.groups.flatMap((g) => g.members).filter((a) => Math.hypot(a.x, a.y - 2.2, a.z - 0.4) < 0.05 && a.sat).length;
      expect(pegged, 'one at a time on the peg').toBeLessThan(2);
      if (pegged && !was) visits++; was = pegged;
      for (const g of s.free) { flock = g.members.length; expect(g.nest).toBeUndefined(); expect(g.members.every((a) => a.acts === undefined)).toBe(true); }
    });
    expect(m.news).toEqual(['found', 'moved', 'hatched', 'leaving', 'flown']);
    expect([...carried].sort()).toEqual(['food', 'grass']);
    expect(visits).toBeGreaterThan(40);
    expect(most).toBe(2 + NEST.young); expect(flock).toBe(2 + NEST.young);
    for (const v of ['cheep', 'song']) expect(m.voices).toContain(v);
    expect(m.last().groups).toHaveLength(0);
    m.run(120); expect(m.news, 'nobody moves into an old nest').toHaveLength(5);
  });
  it('does not go in or out while somebody stands before it, says so, and goes on once they have stepped back', () => {
    const m = live(home(1e12 - 9 * MIN), { x: 10, y: 1.6, z: 6, speed: 0 });
    m.run(40);
    Object.assign(m.player, { x: 0.5, z: 2.5 });
    m.run(8);
    let near = 0;
    m.voices.length = 0;
    m.run(40, (s) => { for (const g of s.groups) for (const a of g.members) if (Math.hypot(a.x, a.z - 0.4) < 1) near++; });
    expect(near).toBe(0);
    expect(m.voices).toContain('seep');
    Object.assign(m.player, { x: 10, z: 6 });
    m.run(40, (s) => { for (const g of s.groups) for (const a of g.members) if (Math.hypot(a.x, a.z - 0.4) < 0.1) near++; });
    expect(near).toBeGreaterThan(0);
  });
  it('sleeps in the box at night', () => {
    const m = live(home(1e12 - 9 * MIN));
    m.run(30); m.world.conditions!.daylight = 0; m.run(45);
    let out = 0; m.run(30, (s) => { out += s.groups.length; }); expect(out).toBe(0);
  });
  it('is let go when the box is taken from under it, whoever was inside too', () => {
    const m = live(home(1e12 - 9 * MIN)); m.run(20); m.boxes.length = 0;
    const free: number[] = []; m.run(0.1, (s) => free.push(...s.free.map((g) => g.members.length)));
    expect(free).toEqual([2]);
  });
  it('is there when one comes back, inside and not in the air', () => {
    const m = live(home(1e12 - 9 * MIN), { x: 200, y: 1.6, z: 0 }); m.run(5); expect(m.last().groups).toHaveLength(0);
    m.player.x = 12; m.run(0.5); expect(m.last().groups).toHaveLength(0); m.run(25); expect(m.voices.length).toBeGreaterThan(0);
  });
});

describe('the nest box', () => {
  const Z = new THREE.Vector3(0, 0, 1), look = new THREE.Vector3(0, 0, -1), free = () => Infinity;
  beforeEach(() => useWorldStore.setState({ entities: new Map(), spatialMap: new Map() }));
  it('is sawn from a plank, and what is left stays a plank', () => {
    const board = (length: number) => ({ id: 'p', kind: 'plank', length, radius: 0.15, position: [0, 0, 0], rotation: [0, 0, 0, 1], state: 'loose' }) as LogData;
    const cut = cutsFor(board(3)).find((c) => c.id === 'nestbox')!, none = { hinges: 0, glass: 0, fibre: 0 };
    const made = applyCut(board(3), cut);
    expect(made.item).toBe(ItemType.NESTBOX); expect(made.pieces).toHaveLength(1); expect(made.pieces[0].length).toBeCloseTo(2.2);
    expect(applyCut(board(1), cut).pieces).toHaveLength(0);
    expect(missingFor(cut, board(3), { saw: false, axe: true }, none)).toMatch(/saw/);
    expect(missingFor(cut, board(0.6), { saw: true, axe: true }, none)).toMatch(/long/);
  });
  it('hangs flat on a wall or trunk, high, with free air before it', () => {
    const place = placeOn(ItemType.NESTBOX, new THREE.Vector3(0, 2, 0), Z, look);
    if (typeof place === 'string') throw new Error(place);
    // Its back is at the wall, its middle where one looked.
    expect(place.position.z + NEST_AT.out - NESTBOX.deep / 2).toBeCloseTo(0, 5); expect(place.position.y + HOOK).toBeCloseTo(2, 5);
    expect(badPlace(place.position, place.rotation, free)).toBeNull();
    expect(badPlace(place.position, place.rotation, (_, way, reach) => (way.y < -0.5 ? 1 : reach))).toMatch(/higher/);
    expect(badPlace(place.position, place.rotation, (_, way, reach) => (Math.abs(way.y) > 0.5 ? reach : 1))).toMatch(/before the hole/);
    expect(badPlace(place.position, place.rotation, free, (_, way, reach) => (way.y > 0.5 ? 0 : reach))).toMatch(/no room/);
    expect(badPlace(place.position, place.rotation, (_, way, reach) => (way.y > 0.5 ? Math.min(reach, 2) : Math.min(reach, 5)))).toMatch(/indoors/);
    expect(badPlace(place.position, place.rotation, (_, way, reach) => (way.y > 0.5 ? Math.min(2, reach) : reach))).toBeNull(); // under the eaves
    for (const y of [1, -1]) expect(placeOn(ItemType.NESTBOX, new THREE.Vector3(), new THREE.Vector3(0, y, 0), look)).toEqual(expect.any(String));
  });
  it('has its peg in front of it, below the hole', () => {
    const b = boxOf({ id: 'x', type: ItemType.NESTBOX, position: new THREE.Vector3(5, 2, 5), rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), held: 'side' });
    expect(b.x).toBeGreaterThan(5.15); expect(b.z).toBeCloseTo(5); expect(b.ox).toBeCloseTo(1); expect(b.y).toBeLessThan(2 + HOOK + NESTBOX.hole.y);
  });
  it('stays lived in when another is hung beside it, which nobody takes', () => {
    const at = new THREE.Vector3(8, TerrainService.getHeightAt(8, 8) + 2, 8), box = (id: string, x: number, nest?: number) => ({ id, type: ItemType.NESTBOX as const, position: at.clone().setX(at.x + x), nest });
    vi.spyOn(BiomeManager, 'getBiomeAt').mockReturnValue('THE_GROVE');
    vi.spyOn(TerrainService, 'getHeightAt').mockReturnValue(at.y - 2);
    const put = (...all: ReturnType<typeof box>[]) => { useWorldStore.setState({ entities: new Map(all.map((e) => [e.id, e])) }); return nestBoxes().map((b) => b.id); };
    expect(noPair(at)).toBeNull();
    expect(put(box('a', 0), box('b', 8))).toEqual(['a']); expect(noPair(at.clone().setX(at.x + 4))).toMatch(/Another box/);
    expect(put(box('a', 0), box('b', 8, 1e12))).toEqual(['b']);
    expect(put(box('a', 0), box('b', 13))).toEqual(['a', 'b']);
    // Land that heals is looked at again.
    vi.spyOn(BiomeManager, 'getBiomeAt').mockReturnValue('DESERT');
    expect(put(box('a', 0))).toEqual([]);
    const heals = vi.spyOn(healedLand, 'at').mockReturnValue(1);
    expect(nestBoxes(Date.now() + 16000)).toHaveLength(1);
    heals.mockRestore(); vi.spyOn(BiomeManager, 'getBiomeAt').mockReturnValue('THE_GROVE');
    vi.spyOn(TerrainService, 'getHeightAt').mockReturnValue(-3); expect(noPair(at)).not.toBeNull();
    vi.restoreAllMocks();
  });
  it('knows whether somebody lives in it', () => {
    const e = { id: 'x', type: ItemType.NESTBOX, position: new THREE.Vector3() } as const;
    expect(nestIn(e, 1e12)).toBeNull(); expect(nestIn({ ...e, nest: 1e12 }, 1e12 + MIN)).toBe('lived'); expect(nestIn({ ...e, nest: 1e12 }, 1e12 + 40 * MIN)).toBe('old');
    expect(LEFT.feather).toBeGreaterThan(0);
  });
});
