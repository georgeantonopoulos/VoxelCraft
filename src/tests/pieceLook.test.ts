import { describe, expect, it } from 'vitest';
import { seedOf } from '@features/building/logic/pieceFrame';

describe('how a building piece looks', () => {
  it('is its own for logs of one tree, which are numbered in a row', () => {
    const wall = Array.from({ length: 40 }, (_, i) => seedOf(`log_tree7_${i}`));
    // Before, every log was a hundredth from the next. By chance a pair may still be close, a wall may not.
    const twins = wall.filter((s, i) => i > 0 && Math.abs(s - wall[i - 1]) < 0.05);
    expect(twins.length).toBeLessThanOrEqual(2);
    expect(wall.every((s) => s >= 0 && s < 10)).toBe(true);
    const tenths = new Set(wall.map((s) => Math.floor(s)));
    expect(tenths.size).toBeGreaterThan(7);
  });
  it('stays the same when it is asked again', () => {
    expect(seedOf('log_a_1')).toBe(seedOf('log_a_1'));
  });
});
