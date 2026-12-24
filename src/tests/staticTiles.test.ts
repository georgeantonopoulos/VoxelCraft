import { describe, expect, it } from 'vitest';
import { tiles } from '@core/physics/staticBodies';

/** A bumpy 32 m square of ground. */
const ground = (n = 33) => {
  const positions = new Float32Array(n * n * 3), indices: number[] = [];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) positions.set([x, Math.sin(x * 0.7) + Math.cos(z * 0.4), z], (z * n + x) * 3);
  for (let z = 0; z + 1 < n; z++) for (let x = 0; x + 1 < n; x++) {
    const a = z * n + x;
    indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  return { positions, indices: new Uint32Array(indices) };
};
const triangles = ({ positions, indices }: { positions: Float32Array; indices: Uint32Array }) =>
  Array.from({ length: indices.length / 3 }, (_, i) => [0, 1, 2].map((k) => Array.from(positions.subarray(indices[i * 3 + k] * 3, indices[i * 3 + k] * 3 + 3)).join()).join('|'));

describe('ground collision in tiles', () => {
  it('keeps every triangle exactly once, facing the same way', () => {
    const whole = ground();
    const cut = [...tiles(whole.positions, whole.indices, 8)];
    expect(cut.length).toBe(16);
    expect(cut.flatMap(triangles).sort()).toEqual(triangles(whole).sort());
  });

  it('no tile carries points it does not use', () => {
    const whole = ground();
    for (const t of tiles(whole.positions, whole.indices, 8)) {
      expect(new Set(t.indices).size).toBe(t.positions.length / 3);
      expect(Math.max(...t.indices)).toBe(t.positions.length / 3 - 1);
    }
  });
});
