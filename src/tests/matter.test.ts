import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { MaterialType } from '@/types';
import { NET } from '@core/render/bounce';
import { boxShape, cellAt, crownShape, Matter, type Land, type Shape } from '@features/environment/logic/matter';

const { wide: N, high: H } = NET;

/** Flat land of one kind up to a height. */
const flat = (top: number, kind: MaterialType, stamp = 1, shapes: Shape[] = []): Land => {
  const size = TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ, density = new Float32Array(size), material = new Uint8Array(size);
  for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < TOTAL_SIZE_Y; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) {
    const i = x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y, solid = y - PAD + MESH_Y_OFFSET <= top;
    density[i] = solid ? 1 : 0; material[i] = solid ? kind : MaterialType.AIR;
  }
  return { density, material, stamp, shapes };
};
const mod = (v: number, n: number) => ((v % n) + n) % n;
const read = (m: Matter, x: number, y: number, z: number): number[] => {
  const [i, j, k] = [mod(Math.floor(x / m.cell), N), mod(Math.floor(y / m.cell), H), mod(Math.floor(z / m.cell), N)], o = (i + j * N + k * N * H) * 4;
  return [...m.data.slice(o, o + 4)];
};
const finish = (m: Matter, land: (cx: number, cz: number) => Land | null) => { for (let n = 0; n < 4000 && !m.settled; n++) m.work(land, 1e9); };

describe('the coarse model of the world', () => {
  it('finds the cell of a tile that lies nearest to the middle', () => {
    for (const middle of [-100, -3, 0, 31, 517]) {
      const seen = new Set<number>();
      for (let i = 0; i < N; i++) { const c = cellAt(i, middle, N); expect(mod(c, N)).toBe(i); expect(Math.abs(c - middle)).toBeLessThanOrEqual(N / 2); seen.add(c); }
      expect(seen.size).toBe(N);
    }
  });

  it('knows where the ground is and what colour it has, in both sizes, also left of zero', () => {
    for (const cell of [NET.near, NET.far]) {
      const m = new Matter(cell);
      m.follow(-40, 20, -70);
      const land = flat(20, MaterialType.RED_SAND);
      finish(m, () => land);
      const [r, g, b, a] = read(m, -40, 20 - cell * 1.5, -70);
      expect(a).toBe(255);
      expect(r).toBeGreaterThan(g * 2); expect(g).toBeGreaterThan(b);
      expect(read(m, -40, 20 + cell * 2, -70)[3]).toBe(0);
    }
  });

  it('follows the player and takes in what was dug', () => {
    const m = new Matter(NET.near), land = flat(20, MaterialType.DIRT), dug = flat(15, MaterialType.DIRT, 2);
    expect(m.follow(0, 20, 0)).toBe(true);
    finish(m, () => land);
    expect(m.follow(5, 20, 0)).toBe(false);
    expect(m.settled).toBe(false);
    finish(m, () => land);
    expect(read(m, 36, 18, 3)[3]).toBe(255);
    m.look();
    finish(m, () => dug);
    expect(read(m, 3, 18, 3)[3]).toBe(0);
  });

  it('spreads its work over many frames', () => {
    const m = new Matter(NET.near);
    m.follow(0, 20, 0);
    let clock = 0;
    const land = flat(20, MaterialType.DIRT);
    for (let frames = 0; ; frames++) {
      m.work(() => land, 1, () => (clock += 0.4));
      if (m.settled) { expect(frames).toBeGreaterThan(20); break; }
      expect(frames).toBeLessThan(5000);
    }
  });

  it('a thin roof stops the light, a doorway lets it in, a crown takes part of it', () => {
    const roof = boxShape(new THREE.Vector3(0.5, 30.5, 0.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), new THREE.Vector3(0.025, 2, 2), [0.2, 0.15, 0.1]);
    expect(roof.full(0.5, 30.5, 0.5, 1)).toBeGreaterThan(0.6);
    expect(roof.full(0.5, 32, 0.5, 1)).toBe(0);
    const crown = crownShape(0, 30, 0, 5, 4, 0.16, [0.05, 0.08, 0.03]);
    expect(crown.full(0, 30, 0, 1)).toBeGreaterThan(0.1);
    expect(crown.full(0, 30, 0, 1)).toBeLessThan(0.3);
    expect(crown.full(0, 30, 0, 3)).toBeGreaterThan(crown.full(0, 30, 0, 1));
    expect(crown.full(6, 30, 0, 1)).toBe(0);
  });
});
