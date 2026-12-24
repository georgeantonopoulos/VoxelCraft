import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RopeBody } from '@features/rope/ropeBody';
import { ROPE } from '@features/rope/rope';

/** Level ground at 0 up to x = 0, then a step up to 5. Densities change over a metre, as the land's do. */
const land = (height: (x: number) => number) => ({ density: (x: number, y: number) => THREE.MathUtils.clamp(0.5 + (height(x) - y) * 0.5, 0, 1) });
const flat = land(() => 0);
const run = (body: RopeBody, seconds: number, held: Parameters<RopeBody['step']>[1], ground: { density: (x: number, y: number, z: number) => number }) => {
  for (let t = 0; t < seconds; t += 1 / 60) body.step(1 / 60, held, ground);
};
const long = (b: RopeBody) => b.at.slice(1).reduce((sum, p, i) => sum + p.distanceTo(b.at[i]), 0);

describe('the rope as it hangs and lies', () => {
  it('hangs straight down from its hook, as long as it is, and comes to rest', () => {
    const body = new RopeBody(), tail = new THREE.Vector3(0, 30, 0);
    body.lay([tail, new THREE.Vector3(6, 22, 1)]);
    run(body, 40, { tail, hand: null }, flat);
    expect(body.foot.y).toBeGreaterThan(30 - ROPE.length * 1.06);
    expect(body.foot.y).toBeLessThan(30 - ROPE.length * 0.97);
    expect(body.still).toBe(true);
  });

  it('lies on the ground, not in it, and sleeps there until the ground goes', () => {
    const body = new RopeBody(), tail = new THREE.Vector3(0, 5, 0);
    body.lay([tail, new THREE.Vector3(1, 0.5, 0)]);
    run(body, 25, { tail, hand: null }, flat);
    for (const p of body.at) expect(p.y).toBeGreaterThan(-0.02);
    expect(body.still).toBe(true);
    body.feel(flat);
    expect(body.still).toBe(true);
    body.feel(land(() => -2));
    expect(body.still).toBe(false);
  });

  it('sags between the hook and a hand, and is tight when it is all taken up', () => {
    const body = new RopeBody(), tail = new THREE.Vector3(0, 10, 0), hand = new THREE.Vector3(8, 10, 0);
    body.gather(tail);
    run(body, 6, { tail, hand, paid: 9 }, flat);
    const low = Math.min(...body.at.map((p) => p.y));
    expect(low).toBeLessThan(8.6);
    run(body, 6, { tail, hand, paid: 8.02 }, flat);
    expect(Math.min(...body.at.map((p) => p.y))).toBeGreaterThan(low + 0.6);
  });

  it('runs tight over its corners to the hand and hangs free below it', () => {
    const body = new RopeBody(), tail = new THREE.Vector3(-3, 20, 0), edge = new THREE.Vector3(0, 20, 0), hand = new THREE.Vector3(0.2, 16, 0);
    body.lay([tail, edge, hand]);
    run(body, 12, { tail, hand, tight: { bends: [edge], out: 7 } }, flat);
    expect(body.at.some((p) => p.distanceTo(edge) < 0.2)).toBe(true);
    expect(body.foot.y).toBeLessThan(16 - (ROPE.length - 7) * 0.9);
    expect(long(body)).toBeLessThan(ROPE.length * 1.06);
  });
});
