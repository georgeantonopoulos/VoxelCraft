import { describe, expect, it } from 'vitest';
import { FOX, threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { spreadAlarm } from '@features/creatures/wildlife/needs';
import { makeAgent, updateHares, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const far: PlayerInfo = { x: 500, y: 10, z: 500 };
const DT = 1 / 30;

const makeWorld = (hares: Group | null): WildlifeWorld => ({
  groundAt: () => 10,
  waterAt: (x) => (x < -60 ? 4.5 : null),
  habitat: () => 1,
  prey: (x, z, reach) => hares?.members.find((h) => Math.hypot(h.x - x, h.z - z) < reach) ?? null,
});

const one = (kind: Group['kind'], x: number, rand: () => number): Group => ({
  kind, state: 'graze', timer: 4, tx: x, ty: 10, tz: 0, members: [makeAgent(x, 10, 0, 0, rand)],
});

/** Runs a fox and a hare together, as WildlifeManager does. */
const run = (seed: number, seconds: number, hunger: number) => {
  const rand = mulberry32(seed), fox = one('fox', 0, rand), hares = one('hare', 26, rand);
  fox.hunger = hunger;
  const world = makeWorld(hares), seen = new Set<string>(), fled = { hare: false };
  let nearest = Infinity;
  for (let i = 0; i < seconds / DT; i++) {
    updateFox(fox, DT, far, world, rand);
    updateHares(hares, DT, threatTo(hares, [fox, hares], far), world, rand);
    spreadAlarm([fox, hares], rand);
    seen.add(fox.state);
    fled.hare ||= hares.state === 'flee';
    nearest = Math.min(nearest, Math.hypot(fox.members[0].x - hares.members[0].x, fox.members[0].z - hares.members[0].z));
  }
  return { fox, hares, seen, fled, nearest };
};

describe('the fox', () => {
  it('hungry, creeps up on a hare and chases it; the hare runs and lives', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { seen, fled, hares } = run(seed, 120, 0.9);
      expect(seen.has('stalk'), `seed ${seed} stalks`).toBe(true);
      expect(seen.has('hunt'), `seed ${seed} hunts`).toBe(true);
      expect(fled.hare).toBe(true);
      expect(hares.members.length).toBe(1);
    }
  });

  it('keeps up a chase for seconds: the hare\'s fright does not call it off', () => {
    const rand = mulberry32(7), fox = one('fox', 0, rand), hares = one('hare', 8, rand);
    fox.state = 'hunt'; fox.timer = FOX.chase; fox.hunger = 0.9;
    const world = makeWorld(hares);
    for (let i = 0; i < 1.5 / DT; i++) {
      updateFox(fox, DT, far, world, rand);
      updateHares(hares, DT, threatTo(hares, [fox, hares], far), world, rand);
      spreadAlarm([fox, hares], rand);
    }
    expect(fox.state).toBe('hunt');
    expect(hares.state).toBe('flee');
  });

  it('fed, leaves the hare in peace', () => {
    const { seen } = run(3, 60, 0);
    expect(seen.has('stalk')).toBe(false);
    expect(seen.has('pounce')).toBe(false);
  });

  it('leaps on mice: up, over, and back on the ground', () => {
    const rand = mulberry32(11), fox = one('fox', 0, rand), world = makeWorld(null);
    fox.state = 'pounce'; fox.timer = 0.5; fox.hunger = 0.9;
    let top = 0, dive = 0;
    for (let i = 0; i < 3 / DT; i++) {
      updateFox(fox, DT, far, world, rand);
      top = Math.max(top, fox.members[0].air ?? 0);
      dive = Math.min(dive, fox.members[0].pitch);
    }
    expect(top).toBeGreaterThan(0.45);
    expect(top).toBeLessThan(1);
    expect(dive).toBeLessThan(-0.6);
    expect(fox.members[0].air).toBeUndefined();
    expect(fox.members[0].pitch).toBe(0);
    expect(fox.state).toBe('graze');
  });

  it('a fright nearby never catches it in mid-air', () => {
    const rand = mulberry32(12), fox = one('fox', 0, rand), hares = one('hare', 5, rand);
    fox.state = 'pounce'; fox.members[0].air = 0.5; hares.alarm = true;
    spreadAlarm([fox, hares], rand);
    expect(fox.state).toBe('pounce');
  });

  it('runs from the player rather than hunt', () => {
    const rand = mulberry32(13), fox = one('fox', 0, rand), hares = one('hare', 15, rand);
    fox.state = 'stalk'; fox.timer = 40; fox.hunger = 1;
    const player = { x: -5, y: 10, z: 0 }, world = makeWorld(hares);
    for (let i = 0; i < 1 / DT; i++) updateFox(fox, DT, player, world, rand);
    expect(fox.state).toBe('flee');
  });
});
