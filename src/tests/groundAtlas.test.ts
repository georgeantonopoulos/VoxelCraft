import { describe, expect, it } from 'vitest';
import { ISO_LEVEL, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { MaterialType } from '@/types';
import { initializeNoise } from '@core/math/noise';
import { BARREN, BIOME_IDS } from '@features/terrain/logic/biomeIds';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { buildGeneratedChunk, buildRemeshedChunk } from '@features/terrain/logic/chunkPipeline';
import { ATLAS_SIZE, GroundAtlas, NO_GROUND, type GroundSource } from '@features/terrain/logic/groundAtlas';

const ground = (height: number): GroundSource => ({
  height: new Float32Array(1024).fill(height), cover: new Uint8Array(1024), biome: new Uint8Array(1024), open: new Uint8Array(1024).fill(1),
});
const heightAt = (atlas: GroundAtlas, cx: number, cz: number): number => atlas.data[GroundAtlas.index(cx * 32 + 5, cz * 32 + 5)];
const far = ATLAS_SIZE / 32;

describe('ground atlas', () => {
  it('keeps the ground of a standing chunk when an old one in the same slot writes late and leaves', () => {
    const atlas = new GroundAtlas();
    atlas.write(far, 1, ground(20));
    atlas.write(0, 1, ground(9));
    atlas.clear(0, 1);
    expect(heightAt(atlas, far, 1)).toBe(20);
  });

  it('does not lend ground to the place one map-width away', () => {
    const atlas = new GroundAtlas();
    for (const [cx, cz] of [[1, 2], [-3, -5]]) {
      atlas.write(cx, cz, ground(20));
      const x = cx * 32 + 5, z = cz * 32 + 5;
      expect(atlas.data[atlas.at(x, z)]).toBe(20);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]]) expect(atlas.at(x + dx * ATLAS_SIZE, z + dz * ATLAS_SIZE)).toBe(-1);
    }
  });

  it('is empty again once every chunk of a slot has left', () => {
    const atlas = new GroundAtlas();
    atlas.write(0, 1, ground(9));
    atlas.write(far, 1, ground(20));
    atlas.clear(0, 1);
    expect(heightAt(atlas, far, 1)).toBe(20);
    atlas.clear(far, 1);
    expect(heightAt(atlas, far, 1)).toBe(NO_GROUND);
  });

  it('grows blades on turf whatever the land is called, and none on drained ground in barren land', () => {
    const at = (cover: number, biome: number) => {
      const atlas = new GroundAtlas(), src = ground(20);
      src.cover.fill(cover); src.biome.fill(biome);
      atlas.write(0, 0, src);
      return atlas.data[atlas.at(5, 5) + 1];
    };
    expect(at(255, BIOME_IDS.SNOW)).toBe(1);
    expect(at(120, BIOME_IDS.SNOW)).toBe(0);
    expect(at(0, BIOME_IDS.PLAINS)).toBe(0);
    expect(at(120, BIOME_IDS.PLAINS)).toBeGreaterThan(0.4);
  });

  it('is told of all turf at the edge of snow, and of no grass on bare earth in it', () => {
    BiomeManager.reinitialize(1337); initializeNoise(1337); BiomeManager.setWorldType(WorldType.FROZEN);
    let turfInSnow = 0;
    for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [-1, 0]]) {
      const c = buildGeneratedChunk(cx, cz, []).payload as unknown as { density: Float32Array; material: Uint8Array; grassMaterialTex: Uint8Array; grassBiomeTex: Uint8Array };
      for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        let y = TOTAL_SIZE_Y - 2;
        const v = () => x + PAD + y * TOTAL_SIZE_XZ + (z + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
        while (y > 0 && c.density[v()] <= ISO_LEVEL) y--;
        const m = c.material[v()], cover = c.grassMaterialTex[x + z * 32], snow = BARREN.has(c.grassBiomeTex[x + z * 32]);
        if (m === MaterialType.GRASS) { expect(cover).toBeGreaterThan(0); if (snow) turfInSnow++; }
        else if (snow && m === MaterialType.DIRT) expect(cover).toBeLessThan(255);
        else if (m === MaterialType.SNOW) expect(cover).toBe(0);
      }
    }
    BiomeManager.setWorldType(WorldType.DEFAULT);
    expect(turfInSnow).toBeGreaterThan(50);
  }, 60_000);

  it('calls only drained ground baked that nobody dug, never rock, sand, turf or the lowest ground', () => {
    const baked = (cover: number, height = 20): boolean => {
      const atlas = new GroundAtlas(), src = ground(height);
      src.cover.fill(cover); src.biome.fill(BIOME_IDS.SAVANNA);
      atlas.write(0, 0, src);
      const o = atlas.at(5, 5);
      expect(atlas.biome(o)).toBe(BIOME_IDS.SAVANNA);
      return atlas.baked(o);
    };
    expect([0, 1, 121, 253, 255].map((c) => baked(c))).toEqual([false, false, false, false, false]);
    expect([2, 120, 254].map((c) => baked(c))).toEqual([true, true, true]);
    expect(baked(120, 4.8)).toBe(false);
  });

  it('tells the drained ground as it always lay from a pit dug in it', () => {
    BiomeManager.reinitialize(1337); initializeNoise(1337); BiomeManager.setWorldType(WorldType.DEFAULT);
    let where: [number, number] | null = null;
    for (let r = 0; r < 60 && !where; r++) for (let cx = -r; cx <= r && !where; cx++) for (const cz of [-r, r]) if (BiomeManager.getSacredGroveInfo(cx * 32 + 16, cz * 32 + 16).intensity > 0.35) { where = [cx, cz]; break; }
    const [cx, cz] = where!;
    const c = buildGeneratedChunk(cx, cz, []).payload as unknown as { density: Float32Array; material: Uint8Array; metadata: { wetness: Uint8Array; mossiness: Uint8Array }; grassMaterialTex: Uint8Array };
    const drained = [...c.grassMaterialTex].filter((v) => v > 0 && v < 255);
    expect(drained.length).toBeGreaterThan(300);
    expect(drained.filter((v) => v % 2 === 0).length / drained.length).toBeGreaterThan(0.97);
    for (let z = 14; z < 19; z++) for (let x = 14; x < 19; x++) {
      const v = (y: number): number => x + PAD + y * TOTAL_SIZE_XZ + (z + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
      let y = TOTAL_SIZE_Y - 2;
      while (y > 0 && c.density[v(y)] <= ISO_LEVEL) y--;
      c.density[v(y)] = 0;
    }
    const dug = buildRemeshedChunk({ density: c.density, material: c.material, wetness: c.metadata.wetness, mossiness: c.metadata.mossiness, key: `${cx},${cz}`, cx, cz, version: 1 } as never).payload as unknown as { grassMaterialTex: Uint8Array };
    expect(dug.grassMaterialTex[16 + 16 * 32] % 2).toBe(1);
    expect(dug.grassMaterialTex[2 + 2 * 32]).toBe(c.grassMaterialTex[2 + 2 * 32]);
  }, 60_000);
});
