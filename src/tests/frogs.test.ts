import { describe, expect, it } from 'vitest';
import { frogShape } from '@features/creatures/frogs/frogShape';
import { Chorus, FROG, makeFloater, makeFrog, seat, shallow, updateFrog, waterFrom, type Frog, type FrogWorld } from '@features/creatures/frogs/frogs';

/** A bank: the ground falls from +z towards -z and meets the water at z = 0. */
const bank = (more: Partial<FrogWorld> = {}): FrogWorld & { splashes: number; croaks: Frog[] } => {
  let s = 7;
  const ground = (_x: number, z: number) => 4.5 + z * 0.3;
  const w = {
    splashes: 0, croaks: [] as Frog[], ground, depth: (x: number, z: number) => 4.5 - ground(x, z), top: 4.5, free: () => true, grass: () => 0,
    player: { x: 50, y: 5, z: 50, speed: 0, low: false }, song: 0, splash: () => { w.splashes++; }, croak: (f: Frog) => { w.croaks.push(f); },
    rand: () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, ...more,
  };
  return w;
};
const run = (f: Frog, w: FrogWorld, seconds: number, each?: () => void): void => { for (let i = 0; i < seconds * 60; i++) { updateFrog(f, w, 1 / 60); each?.(); } };
const frogAt = (w: FrogWorld, x = 0, z = 0.8): Frog => makeFrog(x, w.ground(x, z), z, 0, w.rand);

describe('Frogs', () => {
  it('sit only on dry ground a leap or two from water', () => {
    const w = bank();
    expect(seat(w, 0, 0.8)).toBe(true);
    expect(seat(w, 0, -1)).toBe(false);
    expect(seat(w, 0, 6)).toBe(false);
    expect(seat({ ...w, grass: () => 1 }, 0, 0.8)).toBe(false);
    expect(waterFrom(w, 0, 0.8, 0.3)).toBeNull();
  });

  it('leap into the water before somebody who walks up, hide, look out, and climb back', () => {
    const w = bank(), f = frogAt(w), seen = new Set<string>();
    w.player = { x: 0, y: 5, z: 2, speed: 3, low: false };
    run(f, w, 4, () => seen.add(f.state));
    expect(f.state).toBe('hide');
    expect(w.splashes).toBe(1);
    expect(f.z).toBeLessThan(0);
    expect(f.y).toBeLessThan(w.top);
    w.player = { x: 50, y: 5, z: 50, speed: 0, low: false };
    run(f, w, 60, () => seen.add(f.state));
    expect([...seen].sort()).toEqual(['dive', 'float', 'hide', 'leap', 'sit']);
    run(f, w, 60);
    expect(w.depth(f.x, f.z)).toBeLessThan(FROG.above);
  });

  it('have a body that is turned the right way out, folded and stretched', () => {
    const g = frogShape(), index = g.index!.array, part = g.attributes.aPart.array;
    for (const name of ['position', 'aLeap']) {
      const p = g.attributes[name].array, volume = [0, 0, 0, 0];
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
        volume[part[index[i] * 4]] += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
      }
      expect(volume.map(Math.sign), name).toEqual([1, 1, 1, 1]);
    }
  });

  it('keep to the water also when somebody comes out of it', () => {
    for (let n = 0; n < 12; n++) {
      const w = bank(), f = frogAt(w, 0, 0.5 + n * 0.05);
      for (let i = 0; i < n; i++) w.rand();
      w.player = { x: (n - 6) * 0.2, y: 4.5, z: -1.2, speed: 3, low: false };
      run(f, w, 40, () => { if ((f.state === 'dive' || f.state === 'hide' || f.state === 'float') && w.depth(f.x, f.z) <= 0) throw new Error(`${f.state} under the bank`); });
    }
  });

  it('do not leap through a wall', () => {
    const w = bank({ free: (_x, z) => Math.abs(z - 0.4) > 0.15 }), f = frogAt(w);
    expect(seat(w, 0, 0.8)).toBe(false);
    w.player = { x: 0, y: 5, z: 2, speed: 3, low: false };
    run(f, w, 5);
    expect(f.z).toBeGreaterThan(0.5);
  });

  it('live in the shallows too, where no bank is bare, and never leave the water there', () => {
    const w = bank(), f = makeFloater(0, w.top, -0.8, { x: 0, z: -0.8 }, w.rand), at = new Set<string>();
    if (!shallow(w, 0, -0.8)) throw new Error('not shallow');
    run(f, w, 240, () => { at.add(f.state); if (w.depth(f.x, f.z) <= 0) throw new Error('on land'); });
    expect([...at].sort()).toEqual(['dive', 'float']);
  });

  it('let somebody crouched and slow come close', () => {
    const w = bank(), f = frogAt(w);
    w.player = { x: 0, y: 5, z: 2.4, speed: 1, low: true };
    run(f, w, 1.5);
    expect(w.splashes).toBe(0);
  });

  it('never jump from place to place, whatever happens', () => {
    const w = bank(), f = frogAt(w);
    let x = f.x, y = f.y, z = f.z, most = 0;
    for (let i = 0; i < 60 * 600; i++) {
      if (i % 900 === 0) w.player = i % 1800 ? { x: 50, y: 5, z: 50, speed: 0, low: false } : { x: f.x + 0.5, y: 5, z: f.z + 0.8, speed: 3, low: false };
      updateFrog(f, w, 1 / 60);
      most = Math.max(most, Math.hypot(f.x - x, f.y - y, f.z - z)); ({ x, y, z } = f);
      expect(f.y).toBeGreaterThan(w.ground(f.x, f.z) - 0.02);
    }
    expect(most).toBeLessThan(0.12);
  });

  it('sing together at dusk, and fall silent for a walker, not for one who sits still', () => {
    const w = bank({ song: 1 }), all = [0, 3, 6, 9].map((x) => frogAt(w, x)), chorus = new Chorus();
    const sing = (seconds: number): number => { const n = w.croaks.length; for (let i = 0; i < seconds * 60; i++) { chorus.update(all, w, 1 / 60); for (const f of all) { f.call = Math.max(0, f.call - 1 / 60); f.rest -= 1 / 60; } } return w.croaks.length - n; };
    expect(sing(60)).toBeGreaterThan(20);
    expect(new Set(w.croaks).size).toBe(4);
    w.player = { x: 4, y: 5, z: 4, speed: 3, low: false };
    expect(sing(30)).toBe(0);
    w.player.speed = 0;
    expect(sing(60)).toBeGreaterThan(10);
    w.song = 0;
    expect(sing(60)).toBe(0);
  });
});
