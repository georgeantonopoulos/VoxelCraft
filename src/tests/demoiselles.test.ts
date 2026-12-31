import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { demoiselleShape } from '@features/creatures/demoiselles/demoiselleShape';
import { FLY, makeDemoiselle, meet, updateDemoiselle, type Demoiselle, type FlyWorld, type Perch } from '@features/creatures/demoiselles/demoiselles';

const stem = (x: number, z: number): Perch => ({ at: () => ({ x, y: 5.1, z }), key: `${x},${z}` });
/** Water for z < 0 at 4.5, stems along the bank. */
const river = (more: Partial<FlyWorld> = {}): FlyWorld => {
  let s = 11;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  return { floor: () => 4.5, perch: (x) => stem(Math.round(x + (rand() - 0.5) * 6), 0.5), water: (x) => ({ x: x + (rand() - 0.5) * 2, y: 4.7, z: -1 - rand() }), hand: null, taken: false, player: { x: 60, y: 5, z: 60, speed: 0 }, awake: true, rand, ...more };
};
const one = (w: FlyWorld, x = 0, male = true): Demoiselle => { const p = stem(x, 0.5); return makeDemoiselle(p, p.at()!, male, w.rand); };
const live = (all: Demoiselle[], w: FlyWorld, seconds: number, each?: () => void): void => { for (let i = 0; i < seconds * 60; i++) { for (const f of all) updateDemoiselle(f, w, 1 / 60); meet(all, w); each?.(); } };

describe('Demoiselles', () => {
  it('sit, dart out over the water and come back, never under it nor in a jump', () => {
    const w = river(), f = one(w), seen = { sit: 0, fly: 0, whirl: 0 };
    let low = 99, most = 0, water = false, last = { x: f.x, y: f.y, z: f.z };
    live([f], w, 240, () => { seen[f.state]++; low = Math.min(low, f.y); water ||= f.z < -0.5; most = Math.max(most, Math.hypot(f.x - last.x, f.y - last.y, f.z - last.z) * 60); last = { x: f.x, y: f.y, z: f.z }; });
    expect(seen.sit).toBeGreaterThan(seen.fly);
    expect(seen.fly).toBeGreaterThan(240 * 60 * 0.08);
    expect(water).toBe(true);
    expect(low).toBeGreaterThan(4.55);
    expect(most).toBeLessThan(4.2);
  });
  it('stay where they are by night and in rain', () => {
    const w = river({ awake: false }), f = one(w);
    live([f], w, 120, () => expect(f.state).toBe('sit'));
    expect(f.fold).toBeGreaterThan(0.99);
  });
  it('leave before somebody who comes too near, and let a quiet one watch', () => {
    const w = river(), f = one(w);
    f.left = 99; w.player = { x: 0, y: 5.6, z: 1.9, speed: 0.4 };
    live([f], w, 5); expect(f.state).toBe('sit');
    w.player = { x: 0, y: 5.4, z: 1.1, speed: 1 };
    live([f], w, 0.1); expect(f.state).toBe('fly');
    live([f], w, 1); expect(Math.hypot(f.x, f.z - 1.1)).toBeGreaterThan(1.2);
  });
  it('settle on what a still hand holds out, and leave when it moves', () => {
    const tip = { x: 1, y: 5.8, z: 1.5 }, w = river({ player: { x: 1, y: 5.9, z: 2.3, speed: 0 } });
    w.hand = { at: () => ({ ...tip }), hand: true, key: 'hand' };
    const f = one(w, 0, false);
    let sat = false;
    for (let i = 0; i < 180 * 60 && !sat; i++) { updateDemoiselle(f, w, 1 / 60); sat = f.state === 'sit' && !!f.perch.hand; }
    expect(sat).toBe(true);
    expect(f.x).toBeCloseTo(1, 5);
    tip.x += 0.05; updateDemoiselle(f, w, 1 / 60);
    expect(f.state).toBe('fly');
    expect(f.perch.hand).toBeFalsy();
  });
  it('two males that meet whirl round each other and part; a female is left alone', () => {
    const w = river(), a = one(w), b = one(w, 0.8), c = one(w, 0.4, false);
    a.rest = b.rest = -1; a.left = 0;
    let whirled = 0, near = 9, apart = 0;
    live([a, b, c], w, 12, () => { expect(c.state).not.toBe('whirl'); if (a.state === 'whirl') { whirled++; expect(b.state).toBe('whirl'); if (whirled > 40) { const d = Math.hypot(a.x - b.x, a.z - b.z); near = Math.min(near, d); apart = Math.max(apart, d); } } });
    expect(whirled / 60).toBeGreaterThan(FLY.whirl[0] - 0.1);
    expect(near).toBeGreaterThan(0.15); expect(apart).toBeLessThan(0.45);
    expect(a.with).toBeNull(); expect(b.with).toBeNull();
  });
  it('robbed of its flower, looks for another over the water, and is gone only after a long while', () => {
    let any = false;
    const w = river(), free = w.perch; w.perch = (x, z) => (any ? free(x, z) : null);
    const f = makeDemoiselle({ at: () => null, key: '' }, { x: 0, y: 5, z: 0 }, true, w.rand);
    for (let i = 0; i < 10 * 60; i++) expect(updateDemoiselle(f, w, 1 / 60)).toBe(true);
    expect(f.state).toBe('fly'); expect(Math.hypot(f.x, f.z)).toBeLessThan(12);
    any = true; live([f], w, 12); expect(f.lost).toBe(0);
    any = false; f.perch = { at: () => null, key: '' };
    let there = true; for (let i = 0; i < 60 * 60 && there; i++) there = updateDemoiselle(f, w, 1 / 60);
    expect(there).toBe(false);
  });
  it('do not run after a rod that is carried off', () => {
    const tip = { x: 1, y: 5.8, z: 1.5 }, w = river(), rod: Perch = { at: () => ({ ...tip }), hand: true, key: 'hand' }, f = one(w, 0, false);
    w.hand = rod; f.perch = rod; f.state = 'fly';
    live([f], w, 0.2); expect(f.perch.hand).toBe(true);
    w.hand = null; live([f], w, 0.1); expect(f.perch.hand).toBeFalsy();
  });
  it('frightened up a steep bank they still find a place to sit', () => {
    // The land rises 1.5 m for every metre away from the water.
    const floor = (_x: number, z: number) => (z < 0.6 ? 4.5 : 4.5 + (z - 0.6) * 1.5), w = river({ floor }), f = one(w);
    w.player = { x: 0, y: 5, z: -0.2, speed: 1 };
    live([f], w, 0.5); expect(f.state).toBe('fly');
    w.player = { x: 0, y: 5, z: -30, speed: 0 };
    let sat = false; live([f], w, 20, () => { sat ||= f.state === 'sit'; });
    expect(sat).toBe(true);
  });
  it('one that has just whirled is left in peace', () => {
    const w = river(), a = one(w), b = one(w, 0.5); a.state = 'fly'; a.rest = -1; b.rest = 10;
    meet([a, b], w); expect(b.state).toBe('sit');
    b.rest = -1; meet([a, b], w); expect(b.state).toBe('whirl');
  });
  it('have a body whose skin faces outwards', () => {
    const g = demoiselleShape(), p = g.attributes.position, part = g.attributes.aPart, index = g.index!, sum = [0, 0, 0];
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < index.count; i += 3) {
      const kind = part.getX(index.getX(i)); if (kind > 2.5) continue;
      a.fromBufferAttribute(p, index.getX(i)); b.fromBufferAttribute(p, index.getX(i + 1)); c.fromBufferAttribute(p, index.getX(i + 2));
      sum[kind] += a.dot(b.clone().cross(c));
    }
    for (const v of sum) expect(v).toBeGreaterThan(0);
  });
});
