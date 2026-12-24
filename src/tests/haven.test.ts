import { describe, expect, it } from 'vitest';
import { HEAL, HealedLand } from '@features/terrain/logic/healedLand';
import { NEEDS } from '@features/creatures/wildlife/needs';
import { type Group, type PlayerInfo, type WildlifeWorld, makeAgent, updateBirds, updateBoars, updateDeer, TUNING } from '@features/creatures/wildlife/wildlifeSim';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const FAR: PlayerInfo = { x: 900, y: 10, z: 900 };
const NOW = 1e12;
/** Bare flat land, healed long ago round the origin. */
const land = new HealedLand();
land.set({ '0,0': 0 });
const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 0, haven: (x, z, within) => land.haven(x, z, within, NOW) };
const herd = (x: number, rand: () => number, kind: Group['kind'] = 'deer'): Group => ({
  kind, state: kind === 'bird' ? 'fly' : 'graze', timer: 1, tx: x, ty: 10, tz: 0, needs: { thirst: 0, aim: 'eat' },
  members: Array.from({ length: 3 }, (_, i) => makeAgent(x + i * 1.5, kind === 'bird' ? 22 : 10, 0, 0, rand)),
});
const out = (g: Group) => Math.hypot(g.members[0].x, g.members[0].z);

describe('animals and healed land', () => {
  it('is found from its edge on, and only once there is grass to speak of', () => {
    expect(land.haven(HEAL.reach + 50, 0, 60, NOW)).toMatchObject({ x: 0, z: 0 });
    expect(land.haven(HEAL.reach + 80, 0, 60, NOW)).toBeNull();
    const young = new HealedLand();
    young.set({ '0,0': NOW });
    expect(young.haven(0, 0, 60, NOW + 1000)).toBeNull();
    expect(young.haven(0, 0, 60, NOW + HEAL.seconds * 1000)).not.toBeNull();
  });

  it('a herd walks to it from afar, and stays', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const rand = mulberry32(seed), g = herd(HEAL.reach + NEEDS.havenReach - 20, rand);
      for (let i = 0; i < 300 * 30 && out(g) > HEAL.reach; i++) { g.needs!.thirst = 0; updateDeer(g, 1 / 30, FAR, world, rand); }
      expect(out(g)).toBeLessThanOrEqual(HEAL.reach);
      let strayed = 0;
      for (let i = 0; i < 300 * 30; i++) { g.needs!.thirst = 0; updateDeer(g, 1 / 30, FAR, world, rand); strayed = Math.max(strayed, out(g)); }
      expect(strayed).toBeLessThan(HEAL.reach + 30);
    }
  });

  it('one too far away knows nothing of it', () => {
    const rand = mulberry32(3), g = herd(HEAL.reach + NEEDS.havenReach + 60, rand);
    for (let i = 0; i < 60 * 30; i++) updateDeer(g, 1 / 30, FAR, world, rand);
    expect(g.needs!.aim).toBe('eat');
  });

  it('goes round a lake on the way, never into it', () => {
    const lake: WildlifeWorld = { ...world, waterAt: (x, z) => (Math.hypot(x - 80, z) < 15 ? 4.5 : null) };
    const rand = mulberry32(4), g = herd(110, rand);
    let there = false;
    for (let i = 0; i < 500 * 30 && !there; i++) {
      g.needs!.thirst = 0; updateDeer(g, 1 / 30, FAR, lake, rand);
      for (const a of g.members) expect(lake.waterAt(a.x, a.z)).toBeNull();
      there = out(g) < HEAL.reach;
    }
    expect(there).toBe(true);
  });

  it('there they let a quiet walker near, but not a runner', () => {
    const near = TUNING.deer.fleeDist * 0.7, state = (x: number, speed: number) => {
      const rand = mulberry32(5), g = herd(x, rand); g.timer = 30;
      const c = x + 1.5;
      for (let i = 0; i < 10; i++) updateDeer(g, 1 / 30, { x: c, y: 10, z: near, speed }, world, rand);
      return g.state;
    };
    expect(state(0, 2)).not.toBe('flee');
    expect(state(0, 7)).toBe('flee');
    expect(state(400, 2)).toBe('flee');
  });

  it('birds keep coming back to it', () => {
    const rand = mulberry32(6), g = herd(120, rand, 'bird');
    let inside = 0;
    const seconds = 400;
    for (let i = 0; i < seconds * 30; i++) { updateBirds(g, 1 / 30, { x: 60, y: 10, z: 0 }, world, rand); if (out(g) < HEAL.reach) inside++; }
    expect(inside / (seconds * 30)).toBeGreaterThan(0.3);
  });

  it('birds stay with a player who is near it, but not on it', () => {
    const rand = mulberry32(7), g = herd(150, rand, 'bird');
    for (let i = 0; i < 300 * 30; i++) { updateBirds(g, 1 / 30, { x: 150, y: 10, z: 0 }, world, rand); expect(Math.abs(g.members[0].x - 150)).toBeLessThan(130); }
  });

  it('boars charge once at most, never through someone standing still, there or elsewhere', () => {
    for (const x of [0, 400]) {
      let charged = 0, touched = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const rand = mulberry32(seed), g = herd(x, rand, 'boar'), me: PlayerInfo = { x, y: 10, z: 6.5, speed: 0 };
        let charges = 0, was = g.state;
        for (let i = 0; i < 20 * 30; i++) {
          updateBoars(g, 1 / 30, me, world, rand);
          if (g.state === 'charge' && was !== 'charge') charges++;
          was = g.state;
          if (g.members.some((a) => Math.hypot(a.x - me.x, a.z - me.z) < 0.8)) { touched++; break; }
        }
        expect(charges).toBeLessThanOrEqual(1);
        if (charges) charged++;
      }
      expect(touched, `at ${x}`).toBeLessThanOrEqual(5);
      if (x) expect(charged).toBeGreaterThan(40); else expect(charged).toBeLessThan(20);
    }
  });
});
