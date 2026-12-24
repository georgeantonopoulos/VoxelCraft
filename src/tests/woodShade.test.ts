import { describe, expect, it } from 'vitest';
import { SHADE, WoodShade, type TreesOf } from '@features/terrain/logic/woodShade';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

const land = (trees: Record<string, number[]>): TreesOf => (cx, cz) => (Math.abs(cx) < 5 && Math.abs(cz) < 5 ? trees[`${cx},${cz}`] ?? none : undefined);
const none: number[] = [];
const run = (s: WoodShade, trees: TreesOf, frames = 400, dt = 0) => { for (let i = 0; i < frames; i++) s.update(0, 0, dt, trees); };

describe('shade of the wood', () => {
  it('is deep under a crown, gone in the open, and does not stop at a chunk border', () => {
    const s = new WoodShade();
    run(s, land({ '0,0': [31, 0, 16, TreeType.OAK, 1] }));
    expect(s.at(30, 16)).toBeGreaterThan(0.85);
    expect(s.at(33, 16)).toBeGreaterThan(0.75); // in the next chunk
    expect(s.at(31.9, 16)).toBeCloseTo(s.at(32.1, 16), 1);
    expect(s.at(31, 24)).toBe(0);
    expect(s.at(31 - 256, 16)).toBe(s.at(31, 16)); // it wraps
  });

  it('is deeper between trees than beside one alone, and a cactus gives none', () => {
    const alone = new WoodShade(), wood = new WoodShade(), desert = new WoodShade();
    run(alone, land({ '0,0': [12, 0, 16, TreeType.OAK, 1] }));
    run(wood, land({ '0,0': [12, 0, 16, TreeType.OAK, 1, 20, 0, 16, TreeType.OAK, 1] }));
    run(desert, land({ '0,0': [12, 0, 16, TreeType.CACTUS, 1] }));
    expect(wood.at(16, 16)).toBeGreaterThan(alone.at(16, 16) + 0.2);
    expect(desert.at(12, 16)).toBe(0);
  });

  it('light comes back slowly where a tree was felled, and plants are told on the way', () => {
    const s = new WoodShade(), tree = land({ '0,0': [16, 0, 16, TreeType.OAK, 1] });
    run(s, tree);
    const before = s.at(16, 16), stamp = s.stamp(16, 16, 17, 17), open = land({ '0,0': [] });
    s.witness(16, 16);
    run(s, open, 200, 0);
    expect(s.at(16, 16)).toBeCloseTo(before, 1);
    run(s, open, SHADE.follow / 2, 1);
    expect(s.at(16, 16)).toBeGreaterThan(0.2); expect(s.at(16, 16)).toBeLessThan(0.8);
    expect(s.stamp(16, 16, 17, 17)).toBeGreaterThan(stamp);
    run(s, open, SHADE.follow, 1);
    expect(s.at(16, 16)).toBe(0);
  });

  it('a chunk that comes in later completes the shade at once', () => {
    const s = new WoodShade(), trees: Record<string, number[]> = { '1,0': [1, 0, 16, TreeType.OAK, 1] };
    run(s, (cx, cz) => (cx < 1 && cx > -5 && Math.abs(cz) < 5 ? none : undefined));
    expect(s.at(31, 16)).toBe(0);
    run(s, land(trees));
    expect(s.at(31, 16)).toBeGreaterThan(0.75);
  });

  it('trees added or taken away while the land comes in are right at once', () => {
    const s = new WoodShade();
    run(s, land({}));
    run(s, land({ '0,0': [16, 0, 16, TreeType.OAK, 1] }), 200);
    expect(s.at(16, 16)).toBeGreaterThan(0.85);
    run(s, land({}), 200);
    expect(s.at(16, 16)).toBe(0);
  });

  it('land taken over by a place 256 m away carries nothing across', () => {
    const s = new WoodShade();
    run(s, land({ '0,0': [16, 0, 16, TreeType.OAK, 1] }));
    for (let i = 0; i < 400; i++) s.update(256, 0, 0, () => none);
    expect(s.at(256 + 16, 16)).toBe(0);
  });
});
