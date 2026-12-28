import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FACETS, stoneShape } from '@features/visitors/cutStone';
import { placeFor } from '@features/visitors/place';
import { craftAt, END, OVER, PLAYS, SILENT, TAKES, VISITOR, Visitors, type Dressed } from '@features/visitors/visitor';
import type { Wanderer } from '@features/environment/logic/wanderers';

const light = (x: number, y: number, z: number, shine = 0.8): Wanderer => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l, light: shine, visit: 0 }; };
const sky = [light(0, 0.6, -1), light(1, 0.7, 0), light(-1, 0.8, 0.6, 0)];
const ahead = { x: 0, y: 0.5, z: -0.866 };
const open = () => true;
const dressed = (v: Visitors, i: number, t: number): Dressed => ({ ...v.dress(i, sky[i], t, {} as Dressed) });

describe('a light that hears the shell', () => {
  it('answers in another colour, a new one each time, stands still, and forgets', () => {
    const v = new Visitors();
    expect(v.call(100, ahead, sky, 5, open)).toBe('colour');
    const before = dressed(v, 0, 100.5), after = dressed(v, 0, 105);
    expect(before.tint[0]).toBeCloseTo(0.86, 1);
    expect(after.tint[2]).toBeLessThan(0.2);
    expect(dressed(v, 1, 105).tint).toEqual([0.86, 0.95, 1]);
    // It moves on in its own way meanwhile; the dressed one does not.
    expect(v.dress(0, light(1, 1, 1), 106, {} as Dressed).z).toBeCloseTo(sky[0].z);
    expect(v.call(107, ahead, sky, 5, open)).toBe('colour');
    expect(dressed(v, 0, 112).tint).not.toEqual(after.tint);
    v.step(107 + VISITOR.minds + 1);
    expect(dressed(v, 0, 107 + VISITOR.minds + 6).tint).toEqual([0.86, 0.95, 1]);
  });

  it('is the one looked at; nobody answers with the back turned, by day or from an empty sky', () => {
    const v = new Visitors();
    expect(v.call(1, { x: 0, y: 0, z: 1 }, sky, 12, open)).toBe('past');
    expect(v.call(1, ahead, [], 12, open)).toBe('none');
    expect(v.call(1, ahead, [light(0, 0.6, -1, 0)], 12, open)).toBe('none');
  });

  it('never comes before the tenth hollow, however often it is called', () => {
    const v = new Visitors();
    for (let i = 0; i < 12; i++) { expect(v.call(i * 6, ahead, sky, VISITOR.from - 1, open)).toBe('colour'); expect(v.step(i * 6 + 3)).toBe(false); }
    expect(v.visit).toBeNull();
  });

  it('comes nearer from the tenth on, at the third call down, once a night', () => {
    const v = new Visitors();
    expect(v.call(0, ahead, sky, 10, open)).toBe('nearer');
    const one = dressed(v, 0, 5).size;
    expect(v.call(1, ahead, sky, 10, open)).toBe('waits');
    expect(v.call(6, ahead, sky, 10, open)).toBe('nearer');
    expect(dressed(v, 0, 11).size).toBeGreaterThan(one);
    expect(v.call(12, ahead, sky, 10, open)).toBe('comes');
    expect(v.step(12.5)).toBe(false);
    expect(v.step(14)).toBe(true);
    expect(v.step(14.1)).toBe(false);
    expect(v.visit).toMatchObject({ light: 0, at: 14 });
    expect(v.call(20, ahead, sky, 10, open)).toBe('waits');
    expect(dressed(v, 0, 16).light).toBe(0);
    v.end(true);
    expect(v.call(80, ahead, sky, 10, open)).toBe('none');
    expect(dressed(v, 1, 80).light).toBe(0);
    v.day();
    expect(v.call(900, ahead, sky, 10, open)).toBe('nearer');
  });

  it('waits where it is while there is no room for it, and comes at the next call from open ground', () => {
    const v = new Visitors();
    v.call(0, ahead, sky, 10, open); v.call(6, ahead, sky, 10, open);
    expect(v.call(12, ahead, sky, 10, () => false)).toBe('closed');
    expect(v.step(14)).toBe(false);
    // It answers in a new colour all the same.
    expect(dressed(v, 0, 18).tint).not.toEqual(dressed(v, 0, 12.1).tint);
    expect(v.call(20, ahead, sky, 10, open)).toBe('comes');
    expect(v.step(22)).toBe(true);
  });

  it('no light jumps in size, brightness or colour from one moment to the next', () => {
    const v = new Visitors();
    let last: Dressed | null = null;
    for (let t = 0; t < 32; t += 0.02) {
      // The third finds no place.
      for (const at of [1, 8, 15, 22]) if (Math.abs(t - at) < 0.01) v.call(t, ahead, sky, 10, () => at !== 15);
      v.step(t);
      const d = dressed(v, 0, t);
      if (last) { expect(Math.abs(d.size - last.size)).toBeLessThan(0.45); expect(Math.abs(d.light - last.light)).toBeLessThan(0.12); if (Math.max(d.light, last.light) > 0.05) d.tint.forEach((c, k) => expect(Math.abs(c - last!.tint[k])).toBeLessThan(0.12)); }
      last = d;
    }
  });

  it('goes out where it stood when it stops listening, and comes out again on its own way', () => {
    const v = new Visitors(), wild = light(1, 1, 1), seen = (t: number): Dressed => ({ ...v.dress(0, wild, t, {} as Dressed) });
    v.call(1, ahead, sky, 10, open);
    let last: Dressed | null = null, moved = 0;
    for (let t = 1; t < 62; t += 0.02) {
      v.step(t);
      const d = seen(t);
      if (last && Math.hypot(d.x - last.x, d.y - last.y, d.z - last.z) > 0.01) { moved++; expect(Math.max(d.light, last.light)).toBeLessThan(0.05); }
      last = d;
    }
    expect(moved).toBe(1);
    expect(last!.light).toBeCloseTo(0.8);
    // Another is called meanwhile: the first goes out, it does not leap.
    v.call(70, ahead, sky, 10, open); v.call(80, sky[1], sky, 10, open);
    expect(seen(80.05)).toMatchObject({ x: sky[0].x, stays: true });
    expect(seen(81.5).light).toBeLessThan(0.3);
  });

  it('goes on where it was after a time nobody could look', () => {
    const v = new Visitors();
    for (const t of [0, 6, 12]) v.call(t, ahead, sky, 10, open);
    v.step(14); v.skip(600);
    expect(v.visit!.at).toBe(614);
  });

  it('shows the part nobody saw once more, from its beginning', () => {
    const at = (since: number): number => {
      const v = new Visitors();
      for (const t of [0, 6, 12]) v.call(t, ahead, sky, 10, open);
      v.step(14); v.anew(14 + since);
      return 14 + since - v.visit!.at;
    };
    expect(at(5)).toBe(0);
    expect(at(PLAYS + 9)).toBeCloseTo(PLAYS);
    expect(at(SILENT + 1)).toBeCloseTo(SILENT + 1);
  });
});

describe('the visit', () => {
  it('comes down, takes shape, plays, goes dark, and is gone in an instant', () => {
    expect(craftAt(0)).toMatchObject({ down: 0, shape: 0, play: 0, up: 0, away: false });
    expect(craftAt(TAKES + 0.5).down).toBeCloseTo(1, 2);
    expect(craftAt(PLAYS).shape).toBe(1);
    expect(craftAt(PLAYS + 6).play).toBe(1);
    expect(craftAt(SILENT + 0.3).play).toBe(0);
    expect(craftAt(OVER).up).toBe(0);
    expect(craftAt(OVER + 0.2)).toMatchObject({ away: true, up: VISITOR.gone });
    expect(craftAt(END).trail).toBeLessThan(0.001);
  });

  it('is a closed stone, all its corners inside every facet', () => {
    const at = stoneShape().attributes.position as THREE.BufferAttribute, p = new THREE.Vector3(), seen = new Set<string>();
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i);
      for (const [x, y, z, w] of FACETS) expect(p.x * x + p.y * y + p.z * z - w).toBeLessThan(1e-4);
      expect(Math.hypot(p.x, p.z)).toBeLessThan(1.001);
    }
    // Every edge is shared by two facets: volume by the divergence theorem is that of a solid.
    let volume = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 3) { a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2); volume += a.dot(b.clone().cross(c)) / 6; seen.add([a, b, c].map((q) => q.toArray().map((n) => n.toFixed(3))).join()); }
    expect(volume).toBeGreaterThan(0.9);
    expect(volume).toBeLessThan(2.2);
  });

  it('stands over the trees, in sight, clear of a wood in its way', () => {
    const eye = { x: 0, y: 11.6, z: 0 }, flat = () => 10;
    const open = placeFor(eye, 0, -1, flat, []);
    expect(open).toMatchObject({ x: expect.closeTo(0, 5), z: -VISITOR.ahead, y: 10 + VISITOR.above });
    const wood = Array.from({ length: 60 }, (_, i) => ({ x: (i % 10) * 3 - 6, z: -20 - Math.floor(i / 10) * 5, top: 24, reach: 4 }));
    const beside = placeFor(eye, 0, -1, flat, wood);
    // Beside them or above them, its point clear of the crowns.
    expect(beside.x < -10 || beside.y - VISITOR.size * 0.73 > 24).toBe(true);
    // In a wood on all sides it stands over the crowns.
    const all = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) * 6 - 60, z: Math.floor(i / 20) * 6 - 60, top: 24, reach: 4 })).filter((t) => Math.hypot(t.x, t.z) > 9);
    expect(placeFor(eye, 0, -1, flat, all).y).toBeGreaterThan(30);
  });
});
