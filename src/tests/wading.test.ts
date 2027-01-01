import { describe, expect, it } from 'vitest';
import { PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, MESH_Y_OFFSET, WATER_LEVEL } from '@/constants';
import { MaterialType } from '@/types';
import { TerrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { bowBeads, footfall, kick, wade } from '@features/water/wading';
import { Flying } from '@features/water/splash';
import { Stirs } from '@features/water/stirs';
import { BOW, bowCrest } from '@features/water/waveMath';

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
  const said = (o: Partial<typeof w>) => { const out = new Map<string, number[]>(); wade({ ...w, ...o }, { body: (id, x, z, draft) => { out.set(id, [x, z, draft]); }, swims: () => {} }); return out; };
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

describe('drops in the air', () => {
  it('take the lowest free places, never one that is still flying, and only those are drawn', () => {
    const f = new Flying(4);
    expect([f.place(0, 1), f.place(0, 3), f.place(0, 1)]).toEqual([0, 1, 2]);
    expect(f.upTo(0.5)).toBe(3);
    expect([f.place(2, 5), f.place(2, 5), f.place(2, 5), f.place(2, 5)]).toEqual([0, 2, 3, -1]);
    expect(f.upTo(4)).toBe(4);
    expect(f.upTo(6)).toBe(0);
  });
  it('the drops of a thread leave one place at one time, or it would be drawn between strangers', () => {
    const drops = kick(0, 0, 0, 1, 0, 5, 0.6, 2), linked = drops.filter((d) => d.link);
    expect(linked.length).toBeGreaterThan(20);
    for (const d of linked) {
      const other = drops.find((o) => o.vx === d.link!.vx && o.vy === d.link!.vy && o.vz === d.link!.vz);
      if (other) expect([other.x, other.y, other.z, other.at]).toEqual([d.x, d.y, d.z, d.at]);
    }
    expect(linked.some((d) => drops.some((o) => o.vx === d.link!.vx && o.vz === d.link!.vz))).toBe(true);
  });
});

describe('the bow wave', () => {
  const w = { x: 3, z: 5, wayX: 0, wayZ: 1, speed: 4, depth: 2, strides: 0, swimming: true, over: 0, tread: 0 };
  const after = (seconds: number, say: Partial<typeof w> | null, s = new Stirs()) => { for (let i = 0; i < seconds * 60; i++) { if (say) wade({ ...w, ...say }, s); s.gather(1 / 60, -8, -8, -8, -8, 24); } return s; };
  it('swells while somebody swims at the surface, and is gone soon after', () => {
    const s = after(2, {});
    expect(s.bow.might).toBeGreaterThan(0.9);
    expect(s.bow.wayZ).toBeCloseTo(1);
    expect(after(2.5, null, s).bow.might).toBe(0);
    expect(s.out.stirred).toBe(false);
  });
  it('is not there treading water, wading or diving', () => {
    for (const o of [{ speed: 0 }, { swimming: false, depth: 0.5 }, { over: 1 }]) expect(after(2, o).bow.might).toBeLessThan(0.01);
  });
  it('goes ahead again after a turn right about: the old one sinks first, and never swings through him', () => {
    const s = after(2, {});
    let least = 1;
    for (let i = 0; i < 180; i++) {
      after(1 / 60, { wayZ: -1 }, s);
      least = Math.min(least, s.bow.might);
      if (s.bow.wayZ > 0) expect(s.bow.wayZ).toBeCloseTo(1); else expect(s.bow.wayZ).toBeCloseTo(-1);
    }
    expect(least).toBeLessThan(0.05);
    expect(s.bow.wayZ).toBeCloseTo(-1);
    expect(s.bow.might).toBeGreaterThan(0.8);
  });
  it('swings round with him in a lesser turn, and keeps its height', () => {
    const s = after(2, {});
    after(1, { wayX: 1, wayZ: 0 }, s);
    expect(s.bow.wayX).toBeGreaterThan(0.99);
    expect(s.bow.might).toBeGreaterThan(0.9);
  });
  it('lets the water come to rest over a diver', () => {
    const s = after(2, {});
    after(4, { over: 2 }, s);
    expect(s.bow.might).toBe(0);
    expect(s.out.stirred).toBe(false);
  });
  it('sheds its beads from its crest, ahead of the swimmer and to both sides', () => {
    const beads = Array.from({ length: 800 }, () => bowBeads(w, 4.5, 1 / 60, 0)).flat();
    expect(beads.length).toBeGreaterThan(50);
    expect(Math.min(...beads.map((b) => b.x))).toBeLessThan(2.5);
    expect(Math.max(...beads.map((b) => b.x))).toBeGreaterThan(3.5);
    for (const b of beads) { expect(b.z - 5).toBeLessThanOrEqual(BOW.ahead + 0.1); expect(b.y).toBeGreaterThanOrEqual(4.5); expect(b.vy).toBeGreaterThan(0); }
    expect(bowCrest(1.5)).toBeLessThan(bowCrest(0));
  });
});
