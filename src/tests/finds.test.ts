import { beforeEach, describe, expect, it } from 'vitest';
import { FIND_KINDS, layOut, spotsOf } from '@features/grove/finds';
import { journal } from '@features/grove/journal';
import type { StoneRing } from '@features/terrain/logic/stoneRings';

const ring = (n: number): StoneRing => ({
  id: `${n},0`, x: n * 640 + 300.5, y: 30, z: 210.25, radius: 8,
  stones: Array.from({ length: 9 }, (_, i) => ({
    n: i, x: n * 640 + 300.5 + Math.cos(i * 0.7) * 8, z: 210.25 + Math.sin(i * 0.7) * 8, y: 30, shape: 0, tall: i === 4 ? 4 : 1.5 + i * 0.1, yaw: 0, lean: 0, leanTo: 0, fallen: i === 2,
  })),
});
const take = (l: { spot: { id: string }; kind: string }) => journal.write({ page: l.kind, spot: l.spot.id, at: 1 });

describe('finds at the standing stones', () => {
  beforeEach(() => journal.kept.load(null));

  it('two lie in a ring, inside it and clear of the stones', () => {
    for (let n = 0; n < 20; n++) {
      const r = ring(n), spots = spotsOf(r);
      expect(spots).toHaveLength(2);
      for (const s of spots) {
        expect(Math.hypot(s.x - r.x, s.z - r.z)).toBeLessThan(r.radius);
        expect(Math.min(...r.stones.map((o) => Math.hypot(o.x - s.x, o.z - s.z)))).toBeGreaterThan(0.6);
      }
    }
  });

  it('taking one never changes the other, and no kind lies twice in a ring', () => {
    for (let n = 0; n < 40; n++) for (const first of [0, 1]) {
      journal.kept.load(null);
      const spots = spotsOf(ring(n)), before = layOut(spots);
      expect(new Set(before.map((l) => l.kind)).size).toBe(2);
      take(before[first]);
      expect(layOut(spots)).toEqual([before[1 - first]]);
    }
  });

  it('every ring has something new until all are found, and then none has anything', () => {
    let rings = 0;
    while (FIND_KINDS.some((k) => !journal.met(k))) {
      const lying = layOut(spotsOf(ring(rings++)));
      expect(lying.length).toBeGreaterThan(0);
      lying.forEach((l) => expect(take(l)).toBe(true));
    }
    expect(rings).toBe(Math.ceil(FIND_KINDS.length / 2));
    expect(layOut(spotsOf(ring(50)))).toEqual([]);
  });

  it('remembers where each lay', () => {
    const spots = spotsOf(ring(3)), [l] = layOut(spots);
    take(l);
    journal.kept.load(JSON.parse(JSON.stringify(journal.kept.all)));
    expect(layOut(spots).some((o) => o.spot.id === l.spot.id)).toBe(false);
  });
});
