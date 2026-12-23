import { describe, it, expect } from 'vitest';
import { CHUNK_SIZE_XZ } from '@/constants';
import { FAR_TILE, FAR_TREE_STRIDE, buildFarTile, farTreesOfChunk } from '@features/terrain/logic/farLand';
import { TerrainService } from '@features/terrain/logic/terrainService';

describe('far land', () => {
  it('puts distant trees where the real ones load', () => {
    let real = 0, matched = 0, far = 0;
    for (let cx = -12; cx <= 12; cx += 4) {
      for (let cz = -12; cz <= 12; cz += 4) {
        const chunk = TerrainService.generateChunk(cx, cz).treePositions;
        const out: number[] = [];
        farTreesOfChunk(cx, cz, out);
        far += out.length / FAR_TREE_STRIDE;
        for (let i = 0; i < chunk.length; i += 5) {
          real++;
          const x = chunk[i] + cx * CHUNK_SIZE_XZ, y = chunk[i + 1], z = chunk[i + 2] + cz * CHUNK_SIZE_XZ;
          for (let j = 0; j < out.length; j += FAR_TREE_STRIDE) {
            if (Math.hypot(out[j] - x, out[j + 2] - z) < 0.05 && Math.abs(out[j + 1] - y) < 1) { matched++; break; }
          }
        }
      }
    }
    expect(real).toBeGreaterThan(50);
    expect(matched / real).toBeGreaterThan(0.93);
    expect(far / real).toBeLessThan(1.1);
  }, 60000);

  it('builds tiles whose shared edges agree', () => {
    const a = buildFarTile(0, 0, 8, false), b = buildFarTile(1, 0, 8, false);
    const n = FAR_TILE / 8, side = n + 1;
    for (let j = 0; j < side; j++) {
      const p = (n + j * side) * 3, q = j * side * 3;
      expect(a.positions[p + 1]).toBeCloseTo(b.positions[q + 1], 4);
      expect(a.normals[p]).toBeCloseTo(b.normals[q], 4);
    }
    for (const v of a.positions) expect(Number.isFinite(v)).toBe(true);
    expect(Math.max(...a.indices)).toBeLessThan(a.positions.length / 3);
  });

  it('faces its triangles up', () => {
    const t = buildFarTile(2, -1, 16, false);
    const n = FAR_TILE / 16;
    for (let i = 0; i < n * n * 6; i += 3) {
      const [a, b, c] = [t.indices[i], t.indices[i + 1], t.indices[i + 2]].map((v) => [t.positions[v * 3], t.positions[v * 3 + 2]]);
      expect((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])).toBeGreaterThan(0);
    }
  });
});
