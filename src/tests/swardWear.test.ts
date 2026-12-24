import { describe, expect, it } from 'vitest';
import { SwardWear, WEAR } from '@features/terrain/logic/swardWear';
import { makeAgent, updateDeer, updateHares, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const field = (x = 0, z = 0) => { const w = new SwardWear(); w.follow(x, z); return w; };
const pass = (w: SwardWear, seconds: number) => { for (let s = 0; s < seconds; s++) w.update(1); };

describe('wear of the sward', () => {
  it('eaten grass grows back slowly, trodden grass rises sooner', () => {
    const w = field();
    w.graze(5, -5, 0.4, 1);
    w.tread(-5, 5, 0, 2, 0.3, 1, 0.8);
    expect(w.at(5, -5).eaten).toBeCloseTo(1);
    expect(w.at(-5, 5)).toMatchObject({ eaten: 0, trodden: expect.closeTo(0.8, 5) });
    expect(w.at(-5, 5).lz).toBeGreaterThan(0.4);
    expect(Math.abs(w.at(-5, 5).lx)).toBeLessThan(0.05);
    expect(w.at(8, -5).eaten).toBe(0);
    pass(w, WEAR.rise + 1);
    expect(w.at(-5, 5).trodden).toBe(0);
    expect(w.at(5, -5).eaten).toBeGreaterThan(0.7);
    pass(w, WEAR.regrow);
    expect(w.at(5, -5).eaten).toBe(0);
  });

  it('never shows up again a whole map away, and forgets another world', () => {
    const w = field();
    w.graze(100, 0, 0.5, 1);
    w.graze(300, 0, 0.5, 1); // too far off to be kept
    expect(w.at(300, 0).eaten).toBe(0);
    expect(w.at(100 - 256, 0).eaten).toBe(0);
    w.follow(-60, 0); // the square now stands for -156
    expect(w.at(100 - 256, 0).eaten).toBe(0);
    expect(w.at(100, 0).eaten).toBe(0);
    const data = w.texture.image.data as Uint8Array;
    expect(data.filter((v, i) => i % 4 < 2 && v > 0)).toHaveLength(0);
    w.graze(-60, 0, 0.5, 1);
    w.clear(); w.follow(-60, 0);
    expect(w.at(-60, 0).eaten).toBe(0);
  });

  it('a herd eats where it stands and moves on when a patch is spent', () => {
    const w = field(), rand = mulberry32(4), at = { x: 0, z: 0 };
    let most = 0, bites = 0;
    const world: WildlifeWorld = {
      groundAt: () => 10, waterAt: () => null, habitat: () => 1,
      eaten: (x, z) => w.at(x, z).eaten,
      food: (_k, x, z) => 1 - w.at(x, z).eaten,
      graze: (_k, x, z, dt) => { bites++; w.graze(x, z, 0.4, dt * 0.16); most = Math.max(most, w.at(x, z).eaten); },
    };
    const g: Group = { kind: 'deer', state: 'graze', timer: 1e9, tx: 0, ty: 0, tz: 0, members: [makeAgent(0, 10, 0, 0, rand), makeAgent(3, 10, 2, 0, rand)] };
    g.needs = { thirst: 0, aim: 'eat' };
    // Bare ground under them: they do not wait for the clock.
    w.graze(0, 0, 9, 1);
    const player = { x: 500, y: 10, z: 500 };
    for (let i = 0; i < 90 && g.state === 'graze'; i++) updateDeer(g, 1 / 30, player, world, rand);
    expect(g.state).toBe('walk');
    at.x = g.tx; at.z = g.tz;
    expect(w.at(at.x, at.z).eaten).toBeLessThan(0.3);
    for (let i = 0; i < 30 * 60; i++) { g.needs.thirst = 0; updateDeer(g, 1 / 30, player, world, rand); }
    expect(bites).toBeGreaterThan(200);
    expect(most).toBeGreaterThan(0.4);
  });

  it('hares nibble with their heads down', () => {
    const rand = mulberry32(9);
    let bites = 0;
    const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, graze: () => { bites++; } };
    const g: Group = { kind: 'hare', state: 'graze', timer: 0, tx: 0, ty: 0, tz: 0, members: [makeAgent(0, 10, 0, 0, rand)] };
    for (let i = 0; i < 30 * 40; i++) updateHares(g, 1 / 30, { x: 500, y: 10, z: 500 }, world, rand);
    expect(bites).toBeGreaterThan(200);
  });
});
