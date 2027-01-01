import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bladeCorners, bladesIn, bladesOf, denseAt, RINGS, squaresIn } from '@features/terrain/logic/grassRings';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { BUNCH, KEPT_VERTEX, SIEVE, VERTEX } from '@features/terrain/shaders/grassBlade';

const everywhere = new THREE.Frustum(...Array.from({ length: 6 }, () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6)));

describe('The grass round the camera', () => {
  for (let cz = -4; cz < 4; cz++) for (let cx = -4; cx < 4; cx++) groundAtlas.write(cx, cz, { height: new Float32Array(1024).fill(10), cover: new Uint8Array(1024).fill(255), biome: new Uint8Array(1024), open: new Uint8Array(1024).fill(1) });

  it('covers each place once, whichever ring it lies in', () => {
    const taken = new Map<string, number>();
    for (const ring of RINGS) squaresIn(ring, 3.3, -7.9, everywhere, (_step, x, _turn, z) => {
      for (let i = 0; i < ring.patch; i += 2) for (let j = 0; j < ring.patch; j += 2) { const key = `${x + i},${z + j}`; taken.set(key, (taken.get(key) ?? 0) + 1); }
    });
    expect([...taken.values()].every((n) => n === 1)).toBe(true);
    for (let x = -60; x < 60; x += 2) for (let z = -60; z < 60; z += 2) expect(taken.has(`${x},${z}`)).toBe(true);
  });

  it('has room for every square of a ring', () => {
    for (const ring of RINGS) { let n = 0; squaresIn(ring, 1, 1, everywhere, () => { n++; }); expect(n).toBeLessThanOrEqual(ring.maxPatches); }
  });

  it('asks about every blade that may still stand in a step', () => {
    for (const ring of RINGS) for (let s = 0; s < 5; s++) expect(bladesIn(ring, s, 1) / ring.patch ** 2).toBeGreaterThanOrEqual(denseAt(ring, ring.from + ((ring.to - ring.from) * s) / 5) - 0.01);
  });

  it('numbers the blades of a bunch and keeps their ranks in order', () => {
    for (const ring of RINGS) {
      const { position, index } = bladeCorners(ring, BUNCH), per = ring.rows * 2 + 1, blades = bladesOf(ring);
      expect(position.length).toBe(BUNCH * per * 3);
      for (let v = 0; v < BUNCH * per; v++) expect(position[v * 3 + 2]).toBe(Math.floor(v / per));
      for (let i = 0; i < index.length; i += 3) expect(new Set([0, 1, 2].map((k) => position[index[i + k] * 3 + 2])).size).toBe(1);
      for (let b = 4; b < blades.length; b += 4) expect(blades[b + 2]).toBeGreaterThan(blades[b - 2]);
    }
  });

  it('asks the same rules on both ways', () => {
    const rules = (text: string) => text.slice(text.indexOf('void chooseBlade('), text.indexOf('bDry = step('));
    expect(rules(SIEVE)).toBe(rules(VERTEX));
    expect(rules(SIEVE).length).toBeGreaterThan(1000);
    expect(KEPT_VERTEX).not.toContain('chooseBlade');
  });
});
