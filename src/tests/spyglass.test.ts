import { describe, expect, it } from 'vitest';
import { DrawnMap } from '@features/map/drawnMap';
import { GLASS, Sightline, glass, lensOf, lifted, powerAt, shutAt } from '@features/spyglass/spyglass';

const look = (pitch: number, height: (x: number, z: number) => number, eye = 21.6) => {
  const s = new Sightline({ x: 0, y: eye, z: 0 }, { x: 0, y: Math.sin(pitch), z: Math.cos(pitch) });
  let steps = 0;
  while (!s.done) { s.step(height); if (++steps > 400) throw new Error('never ends'); }
  return { at: s.at, steps };
};

describe('the lens', () => {
  it('changes only while it is dark behind the rim', () => {
    let raised = 0, was = 1;
    for (const up of [true, false]) for (let i = 0; i < 60; i++) {
      raised = lifted(raised, up, 1 / 60);
      const power = powerAt(raised);
      if (power !== was) expect(shutAt(raised)).toBeGreaterThan(0.8);
      was = power;
    }
    expect(raised).toBe(0);
    expect(shutAt(0)).toBe(0);
    expect(shutAt(1)).toBe(0);
  });
  it('does not come down when the clock is turned back', () => { expect(lifted(1, true, -3)).toBe(1); expect(lifted(0, false, -3)).toBe(0); });
  it('makes things stand as much nearer as it says, and gives the plain eye back', () => {
    const size = (fov: number) => 1 / Math.tan((fov * Math.PI) / 360);
    expect(size(lensOf(75, GLASS.power)) / size(75)).toBeCloseTo(GLASS.power);
    expect(lensOf(75, 1)).toBeCloseTo(75);
    expect(glass.power).toBe(1);
  });
});

describe('where a look meets the land', () => {
  it('finds level ground about where it is', () => {
    const { at } = look(-0.1, () => 10);
    expect(at!.far).toBeGreaterThan(116);
    expect(at!.far).toBeLessThan(124);
  });
  it('a hill hides what is behind it', () => {
    const { at } = look(-0.02, (_, z) => (z > 200 && z < 260 ? 40 : 5));
    expect(at!.z).toBeGreaterThan(199);
    expect(at!.z).toBeLessThan(215);
  });
  it('looks up into nothing, and gives up in reasonable time', () => {
    const { at, steps } = look(0.3, () => 5);
    expect(at).toBeNull();
    expect(steps).toBeLessThan(120);
  });
  it('rests on the sea, not on its bed', () => {
    expect(look(-0.1, () => -30).at!.far).toBeLessThan(190);
  });
});

describe('land seen through it', () => {
  it('goes onto the map once, and stays there', () => {
    const drawnMap = new DrawnMap();
    expect(drawnMap.glimpse(400, 0, GLASS.round)).toBe(true);
    expect(drawnMap.glimpse(400, 0, GLASS.round)).toBe(false);
    expect(drawnMap.seen.at(400, 0)).toBe(true);
    expect(drawnMap.seen.at(200, 0)).toBe(false);
  });
});
