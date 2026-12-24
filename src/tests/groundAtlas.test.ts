import { describe, expect, it } from 'vitest';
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
});
