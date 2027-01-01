import { describe, expect, it } from 'vitest';
import { joins } from '@features/creatures/wildlife/songbirds';

const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

describe('who is in a flock of small birds', () => {
  const rand = seeded(77), flocks = Array.from({ length: 2000 }, () => { const f: string[] = []; for (let i = 0; i < 5; i++) f.push(joins(f, rand)); return f; });
  it('never holds two robins', () => { for (const f of flocks) expect(f.filter((b) => b === 'birdRobin').length).toBeLessThan(2); });
  it('is all goldfinches or has none', () => { for (const f of flocks) expect([0, 5]).toContain(f.filter((b) => b === 'birdGoldfinch').length); });
  it('shows every kind often enough to be met', () => {
    for (const kind of ['bird', 'birdRobin', 'birdBlueTit', 'birdGoldfinch']) expect(flocks.filter((f) => f.includes(kind)).length / flocks.length, kind).toBeGreaterThan(0.15);
  });
});
