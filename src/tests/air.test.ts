import { describe, expect, it } from 'vitest';
import { Burners, chimneyOf } from '@features/air/burners';
import { FEED, Feeding } from '@features/air/feeding';
import { freePass, gasPass, lookFrag, pressPass, squeezePass, windPass } from '@features/air/airShaders';

const box = (b: Burners) => b.within({ x: -1, y: -1, z: -1 }, { x: 1, y: 4, z: 1 });

describe('what burns', () => {
  it('works out the nearest fire, and does not hop between two', () => {
    const b = new Burners();
    b.light('a', 0, 0, 0); b.light('b', 4, 0, 0);
    expect(b.nearest(1.6, 0, 0, 16, null)?.id).toBe('a');
    expect(b.nearest(2.4, 0, 0, 16, 'a')?.id).toBe('a');
    expect(b.nearest(3.6, 0, 0, 16, 'a')?.id).toBe('b');
    expect(b.nearest(60, 0, 0, 16, 'a')).toBeNull();
  });
  it('is looked at through its flames, not only at its stones', () => {
    const b = new Burners(), eye = { x: -2, y: 1.5, z: 0 }, to = (x: number, y: number) => { const l = Math.hypot(x - eye.x, y - eye.y); return { x: (x - eye.x) / l, y: (y - eye.y) / l, z: 0 }; };
    b.light('a', 0, 0, 0);
    expect(b.inSight(eye, to(0, 0.45), 3)?.id).toBe('a');
    expect(b.inSight(eye, to(0, 1.5), 3)).toBeNull();
    expect(b.inSight(eye, to(0, 0.2), 1.5)).toBeNull();
    expect(b.inSight(eye, { x: -1, y: 0, z: 0 }, 3)).toBeNull();
  });
  it('steams and smokes on when it goes out, for a while', () => {
    const b = new Burners();
    b.light('a', 0, 0, 0);
    b.out('a'); b.puff(0, 0, 0, 1, 0.5, 5);
    expect(b.nearest(1, 0, 0, 16, null)).toMatchObject({ id: null, x: 0 });
    b.step(0.5);
    const [early] = box(b);
    expect(early.steam).toBeGreaterThan(0.5);
    b.step(3);
    const [late] = box(b);
    expect(late.steam).toBeLessThan(0.1);
    expect(late.smoke).toBeGreaterThan(0.2);
    b.step(2);
    expect(box(b)).toHaveLength(0);
  });
  it('burns lower in the rain, higher when fed, and throws sparks when struck', () => {
    const b = new Burners();
    b.light('a', 0, 0, 0); b.step(5); b.light('a', 0, 0, 0);
    const [plain] = box(b);
    b.rainOn('a', 0.8);
    const [wet] = box(b);
    expect(wet.gas).toBeLessThan(plain.gas); expect(wet.smoke).toBeGreaterThan(plain.smoke); expect(wet.steam).toBeGreaterThan(0);
    b.rainOn('a', 0); b.feed('a', 5);
    expect(box(b)[0].gas).toBeGreaterThan(plain.gas);
    b.strike('a');
    expect(box(b)[0].sparks).toBeGreaterThan(plain.sparks * 10);
    b.step(1);
    expect(box(b)[0].sparks).toBeLessThan(plain.sparks * 5);
  });
});

describe('sticks in the fire', () => {
  const fire = [{ id: 'f', x: 0, y: 0, z: 0 }], stick = (x: number, y = 0.2) => [{ id: 's', x, y, z: 0 }];
  it('catch and burn away', () => {
    const f = new Feeding();
    expect(f.look(fire, stick(0.2), 0)).toEqual({ caught: [], gone: [] });
    expect(f.look(fire, stick(0.2), FEED.catches).caught).toEqual([{ stick: 's', fire: 'f' }]);
    expect(f.look(fire, stick(0.2), FEED.catches + 1).caught).toEqual([]);
    expect(f.look(fire, stick(0.2), FEED.burns).gone).toEqual([{ stick: 's', fire: 'f' }]);
  });
  it('burn when one end lies in the coals, not when they lie past them', () => {
    const lying = (x: number, z: number) => [{ id: 's', x, y: 0.1, z, along: { x: 1, y: 0, z: 0 }, half: 0.47 }];
    for (const [x, z, burns] of [[0.6, 0, true], [0.9, 0, false], [0, 0.6, false]] as const) {
      const f = new Feeding();
      f.look(fire, lying(x, z), 0);
      expect(f.look(fire, lying(x, z), FEED.burns).gone.length > 0, `${x} ${z}`).toBe(burns);
    }
  });
  it('beside it or taken out in time they stay', () => {
    const f = new Feeding();
    f.look(fire, stick(0.9), 0);
    expect(f.look(fire, stick(0.9), 60).gone).toEqual([]);
    f.look(fire, stick(0.1), 61); f.look(fire, stick(1.5), 65);
    expect(f.look(fire, stick(0.1), 66 + FEED.burns)).toEqual({ caught: [], gone: [] });
  });
});

describe('the box of air', () => {
  it('writes its shaders for any grid, without marks the translator chokes on', () => {
    const g = { nx: 20, ny: 40, nz: 20, across: 5, cell: 0.03 };
    for (const text of [windPass(g), gasPass(g), squeezePass(g), pressPass(g), freePass(g), lookFrag(g, 40)]) {
      expect(text).not.toMatch(/`|undefined|NaN|#include/);
    }
  });
});

describe('a chimney', () => {
  it('has stone all round its flue, in every column of air and however it is turned', () => {
    const body = { throat: 0.3, back: -0.26, front: 0.06, from: 0.7 };
    // Two cells of air to a column: of an open fire, and of the finer box a hearth gets (LiveFire).
    for (const [cell, thick] of [[0.08, undefined], [0.044, 0.066]] as const)
    for (let turn = 0; turn < 6.3; turn += 0.35) for (const [ox, oz] of [[0, 0], [0.03, 0.05], [0.04, 0.01]]) {
      const { at, top } = chimneyOf({ x: 5, y: 10, z: 7 }, turn, body, 3, thick), part = (i: number, j: number) => at(5 + ox + i * cell, 7 + oz + j * cell); let open = 0;
      expect(top).toBe(13);
      const n = Math.ceil(0.96 / cell); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (part(i, j) === 'flue') {
        open++;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) if (part(i + di, j + dj) === null) {
          // Nothing said about it: then it lies behind, where the back of the hearth stands.
          const dx = ox + (i + di) * cell, dz = oz + (j + dj) * cell; expect(dx * Math.sin(turn) + dz * Math.cos(turn)).toBeLessThanOrEqual(body.back + 1e-6); expect(Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn))).toBeLessThan(0.33);
        }
      }
      expect(open).toBeGreaterThan(18);
    }
  });
});
