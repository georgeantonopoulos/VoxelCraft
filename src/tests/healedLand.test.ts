import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEAL, HealedLand, healedLand } from '@features/terrain/logic/healedLand';
import { GroundAtlas, type GroundSource } from '@features/terrain/logic/groundAtlas';
import { BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { FAR_TILE, buildFarTile, healTile } from '@features/terrain/logic/farLand';
import { MeadowFlowers } from '@features/flora/flowers/meadowFlowers';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { findNearestGroveCenter } from '@features/grove/hollowSense';
import { buildGeneratedChunk } from '@features/terrain/logic/chunkPipeline';
import { useGroveStore } from '@state/GroveStore';

const N = 32 * 32, NOW = 1e12, MIN = 60_000;
const ground = (cover: number, biome: number = BIOME_IDS.PLAINS): GroundSource => ({
  height: new Float32Array(N).fill(12), cover: new Uint8Array(N).fill(cover), biome: new Uint8Array(N).fill(biome), open: new Uint8Array(N).fill(1),
});
const land = (src: GroundSource) => {
  const atlas = new GroundAtlas();
  for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) atlas.write(cx, cz, src);
  return atlas;
};
const at = (a: GroundAtlas, x: number, z: number) => { const o = a.at(x, z); return { cover: a.data[o + 1], life: a.life(o), biome: a.biome(o) }; };

describe('land around a woken hollow', () => {
  afterEach(() => healedLand.set({}));

  it('heals outward from the stump, never back, and only so far', () => {
    const l = new HealedLand();
    l.set({ '0,0': NOW });
    const reachAt = (min: number) => { let r = 0; while (r < 80 && l.at(r, 0, NOW + min * MIN) > 0.5) r++; return r; };
    const far = [0, 0.5, 1, 2, 4, 8, 60].map(reachAt);
    expect(far[0]).toBe(0);
    expect(far[2]).toBeGreaterThan(3);
    for (let i = 1; i < far.length; i++) expect(far[i]).toBeGreaterThanOrEqual(far[i - 1]);
    expect(far[5]).toBeGreaterThan(HEAL.reach - HEAL.edge - HEAL.ragged - 1);
    expect(far[6]).toBe(far[5]);
    expect(l.at(HEAL.reach, 0, NOW + 60 * MIN)).toBe(0);
    expect(l.spreading(NOW + MIN)).toHaveLength(1);
    expect(l.spreading(NOW + 60 * MIN)).toHaveLength(0);
  });

  it('gives drained ground grass, and leaves rock and sound turf alone', () => {
    const drained = land(ground(1)), rock = land(ground(0)), turf = land(ground(255));
    healedLand.set({ '0,0': NOW });
    for (const a of [drained, rock, turf]) a.heal(true, true, NOW + 60 * MIN);
    expect(at(drained, 5, 5)).toMatchObject({ cover: 1, biome: BIOME_IDS.PLAINS });
    expect(at(drained, 5, 5).life).toBeCloseTo(1);
    expect(at(rock, 5, 5)).toMatchObject({ cover: 0, life: 0 });
    expect(at(turf, 5, 5)).toMatchObject({ cover: 1, life: 0 });
    expect(at(drained, 60, 60).cover).toBeLessThan(0.05);
  });

  it('greens the desert and the snow too, and keeps whose land it is', () => {
    for (const biome of [BIOME_IDS.DESERT, BIOME_IDS.SNOW, BIOME_IDS.SKY_ISLANDS]) {
      const a = land(ground(1, biome));
      expect(at(a, 5, 5)).toMatchObject({ cover: 0, biome });
      healedLand.set({ '0,0': NOW }); a.heal(true, true, NOW + 60 * MIN);
      expect(at(a, 5, 5)).toMatchObject({ cover: 1, biome });
      expect(a.at(5 + 256, 5)).toBe(-1); // still not the ground a map's width away
      healedLand.set({});
    }
  });

  it('is there at once on ground that loads later, and flowers come with it', () => {
    vi.useFakeTimers({ now: NOW + 60 * MIN });
    try {
      const before = new MeadowFlowers(land(ground(1))).near(0, 0, 20).length;
      healedLand.set({ '0,0': NOW });
      const after = new MeadowFlowers(land(ground(1))).near(0, 0, 20).length, meadow = new MeadowFlowers(land(ground(255))).near(0, 0, 20).length;
      expect(before).toBe(0);
      expect(after).toBeGreaterThan(meadow * 1.15);
    } finally { vi.useRealTimers(); }
  });

  it('plants look again only where life still spreads', () => {
    const a = land(ground(1));
    healedLand.set({ '0,0': NOW });
    const stamp = () => a.stamp(0, 0, 31, 31), was = stamp();
    a.heal(false, false, NOW + MIN); expect(stamp()).toBe(was);
    a.heal(false, true, NOW + MIN); expect(stamp()).toBeGreaterThan(was);
    // The end came while nobody was looking (a hidden tab): it is laid down all the same, once.
    a.heal(false, false, NOW + 60 * MIN);
    const then = stamp();
    expect(at(a, 30, 0).life).toBe(healedLand.at(30.5, 0.5, NOW + 60 * MIN));
    expect(at(a, 30, 0).life).toBeGreaterThan(0.9);
    a.heal(false, true, NOW + 61 * MIN); expect(stamp()).toBe(then);
    healedLand.set({ '0,0': NOW, '40,0': NOW + 60 * MIN }); a.heal(true, true, NOW + 62 * MIN); // and another one wakes later
    a.heal(false, true, NOW + 63 * MIN); expect(stamp()).toBeGreaterThan(then);
  });

  it('the generator marks grove ground as able to heal', () => {
    BiomeManager.reinitialize(1337);
    const g = findNearestGroveCenter(16, 16, 1200, 16)!, cx = Math.floor(g.x / 32), cz = Math.floor(g.z / 32);
    const chunk = buildGeneratedChunk(cx, cz, []).payload as { grassMaterialTex: Uint8Array }, i = Math.floor(g.x) - cx * 32 + (Math.floor(g.z) - cz * 32) * 32;
    expect(chunk.grassMaterialTex[i]).toBe(1);
  });

  it('shows from afar', () => {
    BiomeManager.reinitialize(1337);
    const g = findNearestGroveCenter(16, 16, 1200, 16)!;
    const tile = buildFarTile(Math.floor(g.x / FAR_TILE), Math.floor(g.z / FAR_TILE), 8, false), brown = tile.tint.slice();
    expect(healTile(tile, () => 0)).toBe(true);
    const v = tile.drained.indexOf(1);
    expect(tile.tint[v * 4 + 3]).toBe(0);
    healTile(tile, () => 1);
    expect(tile.tint[v * 4 + 3]).toBe(1);
    expect(tile.tint[v * 4 + 1]).toBeGreaterThan(tile.tint[v * 4]);
    const sound = tile.drained.indexOf(0);
    expect(tile.tint.slice(sound * 4, sound * 4 + 4)).toEqual(brown.slice(sound * 4, sound * 4 + 4));
  });

  it('remembers when a hollow woke, once', () => {
    useGroveStore.getState().resetWorld();
    vi.useFakeTimers({ now: NOW });
    try {
      useGroveStore.getState().markHollowRestored('16,-56');
      vi.setSystemTime(NOW + MIN);
      useGroveStore.getState().markHollowRestored('16,-56');
      expect(useGroveStore.getState().wokenAt).toEqual({ '16,-56': NOW });
      useGroveStore.getState().resetWorld();
      expect(useGroveStore.getState().wokenAt).toEqual({});
    } finally { vi.useRealTimers(); }
  });

  describe('kept for next time', () => {
    const kept = new Map<string, string>(), grove = () => useGroveStore.getState();
    beforeEach(() => {
      kept.clear();
      vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
      grove().resetWorld(); grove().bindWorld(7);
    });
    afterEach(() => { grove().resetWorld(); vi.unstubAllGlobals(); });

    it('leaving right after a waking loses nothing, and worlds do not mix', () => {
      grove().markHollowRestored('16,-56');
      const woke = grove().wokenAt;
      grove().resetWorld();
      grove().bindWorld(8); expect(grove().restoredHollows).toEqual({});
      grove().resetWorld(); grove().bindWorld(7);
      expect(grove().restoredHollows).toEqual({ '16,-56': true });
      expect(grove().wokenAt).toEqual(woke);
    });

    it('leaving between the last plant given and the waking: it is awake on return', () => {
      expect(grove().offerTo('16,-56')).toBe(true);
      grove().resetWorld(); grove().bindWorld(7);
      expect(grove().restoredHollows).toEqual({ '16,-56': true });
      expect(grove().offerings).toEqual({});
      expect(grove().progression.stats.hollowsRestored).toBe(1);
    });

    it('progress saved before hollows had a time still counts', () => {
      grove().markHollowRestored('16,-56'); grove().resetWorld();
      const [[key, text]] = [...kept], { wokenAt: _gone, ...old } = JSON.parse(text);
      kept.set(key, JSON.stringify(old));
      grove().bindWorld(7);
      expect(grove().restoredHollows).toEqual({ '16,-56': true });
      expect(grove().wokenAt).toEqual({});
    });
  });
});
