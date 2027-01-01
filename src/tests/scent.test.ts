import { describe, expect, it } from 'vitest';
import { CALLED } from '@features/creatures/wildlife/called';
import { SCENT, scentAt, senses } from '@features/creatures/wildlife/scent';
import { TUNING, makeAgent, updateDeer, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const seeded = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** The wind goes toward +x. */
const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, wind: { x: 1, z: 0 } };
const at = (x: number, z: number, more: Partial<PlayerInfo> = {}): PlayerInfo => ({ x, y: 10, z, speed: 2, ...more });

/** How near somebody comes to a deer at the origin before it looks up, walking straight at it from (x, z). */
const nearest = (x: number, z: number, more: Partial<PlayerInfo> = {}, seed = 1): { away: number; smells: boolean; nosing: boolean } => {
  const rand = seeded(seed), g: Group = { kind: 'deer', state: 'graze', timer: 99, tx: 0, ty: 10, tz: 0, needs: { thirst: 0, aim: 'eat' }, fed: 0, tires: 999, members: [makeAgent(0, 10, 0, 0, rand)] };
  const far = Math.hypot(x, z);
  for (let d = far; d > 1; d -= 2 / 30) {
    g.timer = 99;
    updateDeer(g, 1 / 30, at((x / far) * d, (z / far) * d, more), world, rand);
    if (g.state !== 'graze') return { away: d, smells: !!g.smells, nosing: !!g.members[0].nosing };
  }
  return { away: 0, smells: false, nosing: false };
};

describe('the wind carries your scent', () => {
  it('straight downwind and in a cone, not to the sides or behind', () => {
    expect(scentAt(20, 0, at(0, 0), world)).toBe(1);
    expect(scentAt(20, 6, at(0, 0), world)).toBe(1);
    expect(scentAt(20, 22, at(0, 0), world)).toBe(0);
    expect(scentAt(-20, 0, at(0, 0), world)).toBe(0);
  });

  it('a deer has it long before it would see them, and lifts its nose', () => {
    const down = nearest(-50, 0), side = nearest(0, 50), up = nearest(50, 0);
    expect(down.away).toBeGreaterThan(TUNING.deer.alertDist * 1.3);
    expect(down).toMatchObject({ smells: true, nosing: true });
    expect(side.away).toBeCloseTo(TUNING.deer.alertDist, 0);
    expect(side.smells).toBe(false);
    expect(up.away).toBeCloseTo(TUNING.deer.alertDist * SCENT.against, 0);
  });

  it('into the wind and low one comes nearest of all; low with the wind does not help', () => {
    expect(nearest(50, 0, { low: true }).away).toBeLessThan(TUNING.deer.fleeDist);
    expect(nearest(-50, 0, { low: true }).away).toBeGreaterThan(TUNING.deer.alertDist * 1.3);
  });

  it('who has come to the whistle does not run from the scent it came through', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const rand = seeded(seed), g: Group = { kind: 'deer', state: 'graze', timer: 4, tx: 40, ty: 10, tz: 0, needs: { thirst: 0, aim: 'eat' }, fed: 0, tires: 999, members: [makeAgent(40, 10, 0, 0, rand)], called: { x: 0, z: 0, left: CALLED.comes } };
      let changes = 0, was: string = g.state;
      for (let t = 0; t < 80; t += 1 / 30) { updateDeer(g, 1 / 30, at(0, 0, { speed: 0 }), world, rand); if (g.state !== was) { changes++; was = g.state; } expect(g.state).not.toBe('flee'); }
      expect(changes).toBeLessThan(14);
    }
  });

  it('nobody who runs is overlooked, animals do not mind each other\'s, food in the hand covers it, and without wind all is as it was', () => {
    expect(senses(-20, 0, at(0, 0, { speed: 8, low: true }), world)).toBe(1);
    expect(senses(20, 0, at(0, 0, { beast: true }), world)).toBe(1);
    expect(senses(20, 0, at(0, 0, { masked: true }), world)).toBe(1);
    expect(senses(20, 0, at(0, 0), { ...world, wind: undefined })).toBe(1);
  });
});
