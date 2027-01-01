import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { generateMesh } from '@features/terrain/logic/mesher';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { groundUnder, laidAgain, laySticks, layStones, stickWay } from '@features/terrain/logic/lying';
import { groundFrame, lyingOnGround } from '@features/interaction/logic/pickup';
import { initializeNoise } from '@core/math/noise';
import { ISO_LEVEL, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { ItemType } from '@/types';
import * as THREE from 'three';

/** Seen in play: sticks hung in the air. They took their height from the corner of their square metre. */
interface Land { density: Float32Array; sticks: Float32Array; stones: Float32Array; before: Float32Array; stonesBefore: Float32Array; heights: (x: number, z: number, near: number) => number | null }
const lands: Land[] = [];
beforeAll(() => {
  // The land it was seen in.
  BiomeManager.reinitialize(1589820003); initializeNoise(1589820003); BiomeManager.setWorldType(WorldType.LUSH);
  for (const [cx, cz] of [[-3, -3], [-3, -4], [-4, -4], [-2, -3], [1, 1], [4, -2]]) {
    const c = TerrainService.generateChunk(cx, cz), m = generateMesh(c.density, c.material, c.metadata.wetness, c.metadata.mossiness), p = m.positions, idx = m.indices;
    const heights = (x: number, z: number, near: number): number | null => {
      let best: number | null = null;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, d = idx[i + 2] * 3;
        const det = (p[b + 2] - p[d + 2]) * (p[a] - p[d]) + (p[d] - p[b]) * (p[a + 2] - p[d + 2]);
        if (Math.abs(det) < 1e-12) continue;
        const u = ((p[b + 2] - p[d + 2]) * (x - p[d]) + (p[d] - p[b]) * (z - p[d + 2])) / det, v = ((p[d + 2] - p[a + 2]) * (x - p[d]) + (p[a] - p[d]) * (z - p[d + 2])) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = u * p[a + 1] + v * p[b + 1] + (1 - u - v) * p[d + 1];
        if (best === null || Math.abs(y - near) < Math.abs(best - near)) best = y;
      }
      return best;
    };
    const before = c.stickPositions.slice(), stonesBefore = c.rockPositions.slice();
    laySticks(c.density, c.stickPositions, c.treePositions);
    layStones(c.density, c.rockPositions);
    lands.push({ density: c.density, sticks: c.stickPositions, stones: c.rockPositions, before, stonesBefore, heights });
  }
}, 120_000);

/** How far the ground drawn is below a stick, all along it: the least of it, and at its middle. */
const gaps = (land: Land, rows: Float32Array): { least: number; most: number }[] => {
  const out: { least: number; most: number }[] = [];
  for (let i = 0; i < rows.length; i += 8) {
    const [x, y, z, nx, ny, nz, , seed] = rows.subarray(i, i + 8);
    if (x < 1 || z < 1 || x > 31 || z > 31) continue;
    const [ax, az] = stickWay(nx, ny, nz, seed), along = -(nx * ax + nz * az) / ny, g: number[] = [];
    for (let d = -0.4; d <= 0.41; d += 0.1) { const at = y + along * d, h = land.heights(x + ax * d, z + az * d, at); if (h !== null) g.push(at - h); }
    out.push({ least: Math.min(...g), most: Math.max(...g) });
  }
  return out;
};

describe('Sticks and stones lie on the ground', () => {
  it('a stick touches the drawn ground, neither hanging over it nor buried in it', () => {
    const now = lands.flatMap((l) => gaps(l, l.sticks)), before = lands.flatMap((l) => gaps(l, l.before));
    const off = (g: { least: number }[]) => g.filter((v) => Math.abs(v.least) > 0.12).length / g.length;
    expect(now.length).toBeGreaterThan(80);
    expect(off(before)).toBeGreaterThan(0.2); // the measure sees the fault
    expect(off(now)).toBeLessThan(0.02);
    expect(Math.max(...now.map((v) => v.least))).toBeLessThan(0.15);
  });
  it('a stone sits in it', () => {
    let n = 0, off = 0;
    for (const l of lands) for (let i = 0; i < l.stones.length; i += 8) {
      const [x, y, z] = l.stones.subarray(i, i + 3), h = x > 0 && z > 0 && x < 32 && z < 32 ? l.heights(x, z, y) : null;
      if (h === null) continue;
      n++; if (Math.abs(y - h) > 0.15) off++;
    }
    expect(off / n).toBeLessThan(0.05);
  });
  it('keeps their number, order and seeds: what was picked up is remembered by them', () => {
    for (const l of lands) for (let i = 0; i < l.sticks.length; i += 8) expect([...l.sticks.subarray(i + 6, i + 8)]).toEqual([...l.before.subarray(i + 6, i + 8)]);
  });
  it('knows which way the shader turns a stick', () => {
    for (const [seed, n] of [[0.13, new THREE.Vector3(0, 1, 0)], [0.71, new THREE.Vector3(0.3, 0.9, -0.2).normalize()], [0.42, new THREE.Vector3(-0.5, 0.8, 0.1).normalize()]] as const) {
      const real = new THREE.Vector3(0, 1, 0).applyQuaternion(lyingOnGround(ItemType.STICK, new THREE.Vector3(), n, seed).quaternion), [x, z] = stickWay(n.x, n.y, n.z, seed), flat = Math.hypot(real.x, real.z);
      expect(Math.abs((real.x * x + real.z * z) / flat)).toBeGreaterThan(0.999);
      expect(groundFrame(n)).toBeDefined();
    }
  });
  it('comes down when the ground under it is dug away, and what was taken stays taken', () => {
    const l = lands[0], density = l.density.slice(), rows = l.sticks.slice(0, 16), under = groundUnder(density, rows[0], rows[1], rows[2])!;
    rows[9] = -10000;
    expect(laidAgain(density, rows, 'stick')).toBeNull();
    const at = (x: number, y: number, z: number) => x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -2; y <= 2; y++) {
      const o = at(Math.min(35, Math.max(0, Math.round(rows[0]) + 2 + x)), Math.round(under + 35) + 2 + y, Math.min(35, Math.max(0, Math.round(rows[2]) + 2 + z)));
      if (density[o] > ISO_LEVEL) density[o] = 0;
    }
    const next = laidAgain(density, rows, 'stick')!;
    expect(next[1]).toBeLessThan(rows[1] - 1);
    expect(next[9]).toBe(-10000);
  });

  /** Flat ground with its top at grid height `top`, and a cave under it. */
  const flat = (top: number, cave?: [number, number]): Float32Array => {
    const d = new Float32Array(TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ);
    for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < top; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) if (!cave || y < cave[0] || y > cave[1]) d[x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y] = 1;
    return d;
  };
  it('new land leaves a cave its stones, and digging elsewhere does not call them up', () => {
    let deep = 0;
    for (const l of lands) for (let i = 0; i < l.stones.length; i += 8) {
      const was = l.stonesBefore[i + 1], y = l.stones[i + 1];
      if (y < -9000) continue;
      expect(y - was).toBeLessThan(2);
      const top = groundUnder(l.density, l.stones[i], 90, l.stones[i + 2]);
      if (top !== null && y < top - 3) deep++;
    }
    expect(deep).toBeGreaterThan(5); // there are some to look at
    for (const l of lands) for (const kind of ['stick', 'stone'] as const) {
      const rows = kind === 'stick' ? l.sticks : l.stones, next = laidAgain(l.density, rows, kind);
      if (next) for (let i = 0; i < rows.length; i += 8) expect(next[i + 1] - rows[i + 1]).toBeLessThan(2);
    }
  });
  it('a pit filled over a stick brings it up, never down into the cave below; with no ground at all it is gone', () => {
    const pit = groundUnder(flat(60, [40, 50]), 16, 200, 16)!, row = new Float32Array([16, pit, 16, 0, 1, 0, 0, 0.4]);
    const filled = flat(64, [40, 50]);
    for (const kind of ['stick', 'stone'] as const) {
      expect(laidAgain(filled, row, kind)![1]).toBeCloseTo(pit + 4, 1);
      expect(laidAgain(flat(0), row, kind)![1]).toBeLessThan(-9999);
      expect(laidAgain(flat(60, [40, 50]), row, kind)).toBeNull();
    }
  });
});
