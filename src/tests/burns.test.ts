import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { bareAt, burntAt, setBurn } from '@core/graphics/burns';

describe('burnt ground', () => {
  afterEach(() => { setBurn('a', null); });
  it('is as wide as a fire in the open made it', () => {
    setBurn('a', new THREE.Vector4(0, 5, 0, 0.5));
    expect(burntAt(0.55, 5, 0)).toBe(true); expect(burntAt(0.7, 5, 0)).toBe(false); expect(burntAt(0, 8, 0)).toBe(false);
  });
  it('before a hearth is swept wide but dead only at the threshold: what was planted beside it stays', () => {
    setBurn('a', new THREE.Vector4(0, 5, 0.2, -0.9)); // a hearth at 0, 0 that looks along z
    expect(burntAt(0, 5, 0.3)).toBe(true);
    expect(bareAt(0, 5, 1.2)).toBe(true); // nothing new is set where it is drawn bare
    for (let w = 0; w < 6.3; w += 0.2) expect(burntAt(Math.sin(w) * 1.1, 5, Math.cos(w) * 1.1)).toBe(false);
  });
});
