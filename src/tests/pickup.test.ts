import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ItemType } from '@/types';
import { along, drawTime, groundFrame, lyingOnGround, sag, weightOf } from '@features/interaction/logic/pickup';

describe('picking things up', () => {
  it('leaves the ground at rest and arrives at rest, never turning back', () => {
    for (const w of [0, 0.35, 1]) {
      expect(along(0, w)).toBe(0);
      expect(along(1, w)).toBe(1);
      let last = 0;
      for (let u = 0.02; u < 1; u += 0.02) { const e = along(u, w); expect(e).toBeGreaterThan(last); last = e; }
      expect(along(0.02, w)).toBeLessThan(0.02);
      expect(1 - along(0.98, w)).toBeLessThan(0.02);
    }
  });

  it('is slower and hangs lower with weight', () => {
    expect(drawTime(weightOf(ItemType.STONE))).toBeGreaterThan(drawTime(weightOf(ItemType.SHARD)));
    expect(sag(0.5, 1)).toBeLessThan(0);
    expect(sag(0.5, 0)).toBeGreaterThan(0);
    expect(sag(0, 1)).toBeCloseTo(0);
    expect(sag(1, 1)).toBeCloseTo(0);
  });

  it('starts a stick flat on its slope and a stone upright on it', () => {
    const slope = new THREE.Vector3(0.4, 1, -0.2).normalize(), at = new THREE.Vector3(3, 12, -7);
    const stick = lyingOnGround(ItemType.STICK, at, slope, 17.3);
    const lengthwise = new THREE.Vector3(0, 1, 0).applyQuaternion(stick.quaternion);
    expect(Math.abs(lengthwise.dot(slope))).toBeLessThan(1e-5);
    expect(stick.position.distanceTo(at)).toBeLessThan(0.05);
    const stone = lyingOnGround(ItemType.STONE, at, slope, 17.3);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(stone.quaternion).dot(slope)).toBeCloseTo(1, 5);
  });

  it('has an upright frame that is not mirrored, on flat ground too', () => {
    for (const n of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.7, 0.7, 0.1)]) {
      const q = groundFrame(n);
      expect(q.length()).toBeCloseTo(1, 5);
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(q).dot(n.clone().normalize())).toBeCloseTo(1, 5);
    }
  });
});
