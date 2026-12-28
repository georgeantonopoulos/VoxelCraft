import { describe, expect, it } from 'vitest';
import { WANDERERS, wandererAt, wanderersFor, type Wanderer } from '@features/environment/logic/wanderers';

const at = (seed: number, light: number, t: number): Wanderer => wandererAt(seed, light, t, { x: 0, y: 0, z: 0, light: 0, visit: 0 });
const apart = (a: Wanderer, b: Wanderer): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('wandering lights', () => {
  it('are not there before the fifth hollow, and grow in number after it', () => {
    for (let n = 0; n < 5; n++) expect(wanderersFor(n)).toBe(0);
    expect(wanderersFor(5)).toBe(3);
    expect(wanderersFor(7)).toBeGreaterThan(wanderersFor(5));
    expect(wanderersFor(500)).toBe(WANDERERS.most);
  });

  it('stay above the trees and below the top of the sky', () => {
    let off = 0, lowest = 9, highest = -9;
    for (let i = 0; i < WANDERERS.most; i++) for (let t = 0; t < 2000; t += 0.7) {
      const w = at(3, i, t), up = Math.asin(w.y);
      off = Math.max(off, Math.abs(Math.hypot(w.x, w.y, w.z) - 1)); lowest = Math.min(lowest, up); highest = Math.max(highest, up);
    }
    expect(off).toBeLessThan(1e-9);
    expect(lowest).toBeGreaterThan(0.2);
    expect(highest).toBeLessThan(1.2);
  });

  it('never jump while they shine: they go out first', () => {
    let furthest = 0, brightest = 0, moves = 0;
    for (let i = 0; i < WANDERERS.most; i++) for (let t = 0; t < 1500; t += 1 / 60) {
      const a = at(9, i, t), b = at(9, i, t + 1 / 60);
      if (a.visit !== b.visit) { brightest = Math.max(brightest, a.light, b.light); moves++; } else furthest = Math.max(furthest, apart(a, b));
    }
    expect(furthest).toBeLessThan(0.05);
    expect(moves).toBeGreaterThan(10);
    expect(brightest).toBeLessThan(0.001);
  });

  it('hang still most of the time, and move for real in between', () => {
    let still = 0, all = 0, fastest = 0;
    for (let i = 0; i < 3; i++) for (let t = 0; t < 1500; t += 0.1) {
      const a = at(5, i, t), b = at(5, i, t + 0.1);
      if (Math.min(a.light, b.light) < 0.01) continue;
      const speed = apart(a, b) / 0.1;
      all++; if (speed < 1e-4) still++;
      fastest = Math.max(fastest, speed);
    }
    expect(still / all).toBeGreaterThan(0.45);
    expect(still / all).toBeLessThan(0.9);
    expect(fastest).toBeGreaterThan(0.3);
  });

  it('do not do the same in another world', () => {
    expect(apart(at(1, 0, 100), at(2, 0, 100))).toBeGreaterThan(0.001);
  });
});
