import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { climbOut } from '@features/player/climbOut';

describe('climbOut', () => {
  const ground = (top: number) => (_x: number, y: number) => y < top;
  it('stays put where the body already fits', () => {
    expect(climbOut(new THREE.Vector3(1, 10.8, 2), ground(10)).y).toBe(10.8);
  });
  it('rises to the surface when the last clear spot was built over', () => {
    const y = climbOut(new THREE.Vector3(1, 10.8, 2), ground(13)).y;
    expect(y).toBeGreaterThanOrEqual(13.5);
    expect(y).toBeLessThan(14.5);
  });
});
