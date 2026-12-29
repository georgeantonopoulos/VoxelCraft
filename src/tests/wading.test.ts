import { describe, expect, it } from 'vitest';
import { PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, MESH_Y_OFFSET, WATER_LEVEL } from '@/constants';
import { MaterialType } from '@/types';
import { TerrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { footfall, kick, wade } from '@features/water/wading';

/** A beach that sinks by a third of a metre each metre; its ground is the height `4.5 + 5 - x / 3`. */
const beach = (): TerrainRuntime => {
  const n = TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ, density = new Float32Array(n), material = new Uint8Array(n);
  for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < TOTAL_SIZE_Y; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) {
    const i = x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y, wy = y - PAD + MESH_Y_OFFSET, d = groundAt(x - PAD) - wy + 0.5;
    density[i] = Math.min(1, Math.max(0, d));
    material[i] = density[i] > 0.5 ? MaterialType.SAND : wy < WATER_LEVEL ? MaterialType.WATER : MaterialType.AIR;
  }
  const t = new TerrainRuntime();
  t.registerChunk('0,0', 0, 0, density, material);
  return t;
};
const groundAt = (x: number): number => WATER_LEVEL + 5 - x / 3;

describe('water over the feet', () => {
  const t = beach();
  it('is known from the first hand of water to over the head', () => {
    for (let x = 16; x < 24; x += 0.37) expect(t.waterOverFeet(x, groundAt(x), 16), `${(x / 3 - 5).toFixed(2)} m deep`).toBeCloseTo(x / 3 - 5, 5);
  });
  it('is none on the sand, and none in a dry pit away from the water', () => {
    expect(t.waterOverFeet(12, groundAt(12), 16)).toBe(0);
    expect(t.waterOverFeet(6, WATER_LEVEL - 0.8, 16)).toBe(0);
  });
});

describe('wading', () => {
  const w = { x: 0, z: 0, wayX: 1, wayZ: 0, speed: 4, depth: 0.5, strides: 0, swimming: false, over: 0, tread: 0 };
  const said = (o: Partial<typeof w>) => { const out = new Map<string, number[]>(); wade({ ...w, ...o }, { body: (id, x, z, draft) => { out.set(id, [x, z, draft]); } }); return out; };
  it('two legs go in turn, and the trunk only when it is in', () => {
    const a = said({ strides: 0 }), b = said({ strides: 1 });
    expect(a.get('left leg')![0]).toBeGreaterThan(a.get('right leg')![0]);
    expect(b.get('left leg')![0]).toBeLessThan(b.get('right leg')![0]);
    expect(a.has('player')).toBe(false);
    expect(said({ depth: 1.05 }).has('player')).toBe(true);
    expect([...said({ swimming: true, depth: 2 }).keys()]).toEqual(['player']);
  });
  it('spray goes ahead, more of it the faster, none when the leg cannot get out', () => {
    const into = { drop: () => {} }, slow = footfall(0, 4.5, 0, { ...w, speed: 1.5 }, 0, into), fast = footfall(0, 4.5, 0, { ...w, speed: 6 }, 0, into);
    expect(fast.length).toBeGreaterThan(slow.length * 1.8);
    expect(fast.reduce((s, d) => s + d.vx, 0) / fast.length).toBeGreaterThan(1);
    expect(footfall(0, 4.5, 0, { ...w, depth: 1.1 }, 0, into)).toHaveLength(0);
    for (const d of kick(0, 4.5, 0, 1, 0, 1, 0)) expect(d.vy).toBeGreaterThan(0);
  });
});
