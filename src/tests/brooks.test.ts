import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { BANK, BROOK, Brooks, findBrooks, livedBy, STRIDE, type Brook } from '@features/terrain/logic/brooks';
import { makeAgent, updateDeer, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { rollTreeCell, TREE_CELL } from '@features/terrain/logic/treePlacement';

const land = (seed: number, type = WorldType.DEFAULT) => { initializeNoise(seed); BiomeManager.reinitialize(seed); BiomeManager.setWorldType(type); };
const round = (): Brook[] => [-1, 0].flatMap((z) => [-1, 0].flatMap((x) => findBrooks(x, z)));
const pts = (b: Brook) => Array.from({ length: b.points.length / STRIDE }, (_, i) => ({ x: b.points[i * STRIDE], z: b.points[i * STRIDE + 1], half: b.points[i * STRIDE + 2] }));

describe('brooks', () => {
  it('run in most lands, from a spring down to the water, and never uphill', () => {
    const counts: string[] = [];
    let all = 0;
    for (const seed of [1337, 42, 7, 9]) {
      land(seed);
      const t = performance.now(), found = round();
      all += found.length;
      counts.push(`${seed}: ${found.length} (${((performance.now() - t) / 4).toFixed(0)} ms a square) ${found.map((b) => `${pts(b).length}m`).join(' ')}`);
      for (const b of found) {
        const p = pts(b), h = p.map((q) => columnInfo(q.x, q.z).height);
        expect(h[0] - WATER_LEVEL, b.id).toBeGreaterThan(BROOK.fall * 0.6);
        expect(h[h.length - 1], b.id).toBeLessThan(WATER_LEVEL + 0.4);
        let least = Infinity;
        h.forEach((v) => { expect(v).toBeLessThan(least + BROOK.hollow + 0.01); least = Math.min(least, v); });
        for (let i = 1; i < p.length; i++) { expect(Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z)).toBeLessThan(1.1); expect(p[i].half).toBeLessThan(BROOK.wide * 1.2); }
      }
    }
    console.log(counts.join('\n'));
    expect(all).toBeGreaterThan(12);
  });

  it('are the same every time', () => {
    land(1337); const a = findBrooks(-1, 0);
    land(42); findBrooks(0, 0);
    land(1337); const b = findBrooks(-1, 0);
    expect(b.map((x) => x.id)).toEqual(a.map((x) => x.id));
    expect(b.map((x) => [...x.points])).toEqual(a.map((x) => [...x.points]));
  });

  it('go round the trees', () => {
    let trunks = 0, wet = 0;
    for (const seed of [1337, 42]) for (const b of (land(seed), round())) for (const p of pts(b)) {
      const from = (v: number) => Math.floor((v + 2) / TREE_CELL) * TREE_CELL - 2;
      for (let tz = from(p.z - 4); tz <= p.z + 4; tz += TREE_CELL) for (let tx = from(p.x - 4); tx <= p.x + 4; tx += TREE_CELL) {
        const t = rollTreeCell(tx, tz);
        if (!t) continue;
        trunks++;
        if (Math.hypot(tx + t.offX - p.x, tz + t.offZ - p.z) < p.half + 0.2) wet++;
      }
    }
    expect(trunks).toBeGreaterThan(50);
    expect(wet / trunks).toBeLessThan(0.02);
  });

  it('there is none in the desert, and what lies beside one knows it', () => {
    const set = new Brooks(), one: Brook = { id: 'a', points: new Float32Array([0, 0, 0.5, 1, 0, 0.5, 2, 0, 0.5]) };
    set.set([one]);
    expect(set.at(1, 0)).toBeGreaterThan(0.6);
    expect(set.at(1, 0.5)).toBeCloseTo(0.5, 5);
    expect(set.at(1, 0.5 + BANK)).toBe(0);
    expect(set.damp(1, 0)).toBe(0);
    expect(set.damp(1, 1.2)).toBeGreaterThan(0.5);
    expect(set.near(1.2, 0.9)?.i).toBe(1);
    land(5, WorldType.CHAOS);
    for (const b of round()) for (const p of pts(b)) expect(['DESERT', 'RED_DESERT', 'SNOW', 'ICE_SPIKES']).not.toContain(BiomeManager.getBiomeAt(p.x, p.z));
  });

  it('is wet all along its middle, however narrow, and keeps away from what stands beside it', () => {
    const line = { id: 'a', points: new Float32Array(Array.from({ length: 20 }, (_, i) => [i * 1.05, 0, 0.3]).flat()) }, set = new Brooks();
    set.set([line]);
    for (let x = 0; x < 19; x += 0.1) { expect(set.near(x, 0.1)?.edge).toBeCloseTo(-0.2, 3); expect(set.at(x, 0)).toBeGreaterThan(0.5); }
    expect(livedBy(line, [{ x: 10, z: 4 }])).toBe(true);
    expect(livedBy(line, [{ x: 10, z: 5 }])).toBe(false);
  });

  it.each([[0.3, 30], [0.3, 4], [0.7, 30], [0.7, 4]])('nobody wanders off from a brook %f m to each side while drinking, coming from %f m', (half, from) => {
    const set = new Brooks();
    set.set([{ id: 'a', points: new Float32Array(Array.from({ length: 120 }, (_, i) => [from, i - 60, half]).flat()) }]);
    let astray = 0, drinks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let s = seed * 7919;
      const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, brook: (x, z, reach) => set.near(x, z, reach) };
      const g: Group = { kind: 'deer', state: 'graze', timer: 1, tx: 0, ty: 10, tz: 0, needs: { thirst: 0.95, aim: 'eat' }, members: [0, 1, 2].map((i) => makeAgent(i * 3, 10, i * 2, 0, rand)) };
      for (let t = 0, was = g.state; t < 160; t += 1 / 30) {
        updateDeer(g, 1 / 30, { x: 300, y: 10, z: 300 }, world, rand);
        if (was === 'drink' && g.state !== 'drink') { drinks++; astray += g.members.filter((a) => !set.near(a.x, a.z, 2.5)).length; break; }
        was = g.state;
      }
    }
    expect(drinks).toBeGreaterThan(15);
    expect(astray).toBeLessThanOrEqual(drinks * 3 * 0.05);
  });

  it('thirsty deer go to the nearest brook and drink at its edge, facing the water', () => {
    const set = new Brooks();
    set.set([{ id: 'a', points: new Float32Array(Array.from({ length: 80 }, (_, i) => [30, i - 40, 0.7]).flat()) }]);
    let s = 7;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, brook: (x, z, reach) => set.near(x, z, reach) };
    const g: Group = { kind: 'deer', state: 'graze', timer: 1, tx: 0, ty: 10, tz: 0, needs: { thirst: 0.95, aim: 'eat' }, members: [0, 1, 2].map((i) => makeAgent(i * 2, 10, i, 0, rand)) };
    let drank = false;
    for (let t = 0; t < 120 && !drank; t += 1 / 30) {
      updateDeer(g, 1 / 30, { x: 200, y: 10, z: 200 }, world, rand);
      drank = g.state === 'drink' && g.members.every((a) => Math.abs((set.near(a.x, a.z, 9)?.edge ?? 9) - 0.7) < 0.7 && Math.sin(a.yaw) > 0.7);
    }
    expect(drank).toBe(true);
  });
});
