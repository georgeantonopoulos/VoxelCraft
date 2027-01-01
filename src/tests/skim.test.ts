import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { LooseBodies, type Surroundings } from '@features/terrain/logic/looseBodies';
import { canSkim, fanOf, skim, SKIM, told } from '@features/water/skim';

beforeAll(async () => { await RAPIER.init(); });

/** A stone thrown as the hand throws it (24 m/s along the look, and 2 up) from so high over the water; `down` is how far below level one looks (degrees). */
const thrown = (high: number, down: number, type = 'stone', deep = true, luck: () => number = () => 0.5) => {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), loose = new LooseBodies(luck), at: number[] = [];
  let ended: number | null = null;
  const around: Surroundings = {
    solid: () => true, known: () => true, near: () => true, density: (_x, y) => (y < (deep ? -12 : -0.1) ? 1 : 0),
    water: () => ({ surface: 0, vx: 0, vz: 0 }), waterLevel: 0,
    skipped: (p) => { at.push(p.x); }, skimmed: (n) => { ended = n; },
  };
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, high, 0));
  body.userData = { type };
  world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array([-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].flatMap((z) => [x * 0.09, y * 0.05, z * 0.07])))))!.setDensity(4), body);
  const a = (down * Math.PI) / 180;
  body.setLinvel({ x: 24 * Math.cos(a), y: 2 - 24 * Math.sin(a), z: 0 }, true);
  for (let i = 0; i < 600; i++) { loose.step(world, around); world.step(); }
  return { at, ended, y: body.translation().y };
};

if (process.env.TABLE) it('table', () => { for (const h of [0.9, 1.4, 1.9, 2.5, 3.5]) for (const d of [-4, 0, 3, 6, 10]) console.log(h, d, Array.from({ length: 10 }, () => { const s = thrown(h, d, 'stone', true, Math.random); return `${s.at.length}(${Math.round((s.at.at(-1) ?? 0))}m)`; }).join(' ')); });

describe('a stone over the water', () => {
  it('skips when it is thrown level from the edge, each hop shorter than the last, and sinks in the end', () => {
    const s = thrown(1.9, 0);
    expect(s.at.length).toBeGreaterThanOrEqual(3); expect(s.at.length).toBeLessThanOrEqual(14);
    expect(s.ended).toBe(s.at.length);
    const hops = s.at.slice(1).map((x, i) => x - s.at[i]);
    expect(hops[0]).toBeGreaterThan(hops[hops.length - 1] * 2);
    expect(s.y).toBeLessThan(-1);
  });
  it('goes further from low down, and straight in from high up or thrown steeply', () => {
    const mean = (high: number) => [0.2, 0.35, 0.5, 0.65, 0.8].reduce((n, l) => n + thrown(high, 0, 'stone', true, () => l).at.length, 0) / 5;
    expect(mean(1)).toBeGreaterThan(mean(2.4));
    expect(thrown(8, 0).at.length).toBe(0); expect(thrown(1.9, 30).at.length).toBe(0); expect(thrown(1.9, 30).ended).toBe(0);
  });
  it('is thrown back by water, not by wet ground, and only if it is a stone', () => {
    expect(thrown(1.9, 0, 'stone', false).at.length).toBe(0);
    expect(thrown(1.9, 0, 'stick').at.length).toBe(0); expect(canSkim(undefined)).toBe(false);
  });
  it('never comes up from below: a diver throws one, or somebody in a dry cave under a lake', () => {
    for (const high of [-0.4, -3, -9]) for (const down of [-4, 0, 8]) { const s = thrown(high, down); expect(s.at.length).toBe(0); expect(s.y).toBeLessThan(high + 1); }
  });
  it('that ends in the shallows says nothing of how to throw', () => { expect(thrown(1.9, 0, 'stone', false).ended).toBeNull(); });
  it('never gains speed', () => {
    for (let l = 0; l <= 1; l += 0.25) for (const y of [-0.1, -1, -4, -9]) { const v = skim({ x: 20, y, z: 3 }, l); if (v) expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(Math.hypot(20, y, 3)); }
    expect(skim({ x: SKIM.slowest - 0.1, y: -0.5, z: 0 })).toBeNull();
  });
  it('throws a low fan ahead of it, larger the harder it comes', () => {
    const hard = fanOf(0, 0, 0, { x: 20, y: -8, z: 0 }, 5), soft = fanOf(0, 0, 0, { x: 7, y: -0.6, z: 0 }, 5);
    expect(hard.length).toBeGreaterThan(soft.length * 1.4);
    expect(hard.filter((d) => d.vx > 0).length).toBeGreaterThan(hard.length * 0.7);
    expect(hard.every((d) => d.vy > 0 && d.at >= 5)).toBe(true); expect(Math.max(...hard.map((d) => d.vy ** 2 / 19.62))).toBeLessThan(0.6);
  });
  it('is told of the first time and when it is the best yet, never otherwise', () => {
    expect(told(1, 0)).toBe('One skip. From low down by the edge it goes further');
    expect(told(6, 4)).toBe('Six skips, your best yet'); expect(told(4, 4)).toBeNull(); expect(told(0, 0)).toBeNull(); expect(told(14, 3)).toBe('14 skips, your best yet');
  });
});
