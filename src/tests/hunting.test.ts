import { describe, expect, it } from 'vitest';
import { FOX, threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { newNeeds, seekWater, spreadAlarm } from '@features/creatures/wildlife/needs';
import { makeAgent, updateHares, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const far: PlayerInfo = { x: 500, y: 10, z: 500 };
const DT = 1 / 30;

const makeWorld = (hares: Group | null, wet: (x: number) => boolean = (x) => x < -60): WildlifeWorld => ({
  groundAt: () => 10,
  waterAt: (x) => (wet(x) ? 4.5 : null),
  habitat: () => 1,
  prey: (x, z, reach) => {
    const by = (h: { x: number; z: number }) => Math.hypot(h.x - x, h.z - z);
    return hares?.members.filter((h) => by(h) < reach).sort((a, b) => by(a) - by(b))[0] ?? null;
  },
});

const one = (kind: Group['kind'], x: number, rand: () => number): Group => ({
  kind, state: 'graze', timer: 4, tx: x, ty: 10, tz: 0, members: [makeAgent(x, 10, 0, 0, rand)],
});

/** Runs a fox and a hare together, as WildlifeManager does. */
const run = (seed: number, seconds: number, hunger: number, count = 1, wet?: (x: number) => boolean) => {
  const rand = mulberry32(seed), fox = one('fox', 0, rand), hares = one('hare', 26, rand);
  fox.hunger = hunger;
  fox.needs = { thirst: 0, aim: 'eat' };
  for (let i = 1; i < count; i++) hares.members.push(makeAgent(26 + i * 2, 10, i * 3, 0, rand));
  const world = makeWorld(hares, wet), seen = new Set<string>(), fled = { hare: false };
  let nearest = Infinity, faced = false;
  for (let i = 0; i < seconds / DT; i++) {
    updateFox(fox, DT, far, world, rand);
    updateHares(hares, DT, threatTo(hares, [fox, hares], far), world, rand);
    spreadAlarm([fox, hares], rand);
    seen.add(fox.state);
    faced ||= hares.state === 'stand';
    fled.hare ||= hares.state === 'flee';
    for (const h of hares.members) nearest = Math.min(nearest, Math.hypot(fox.members[0].x - h.x, fox.members[0].z - h.z));
  }
  return { fox, hares, seen, fled, nearest, faced };
};

describe('the fox', () => {
  it('hungry, creeps up on a hare and chases it; the hare runs', () => {
    // Some it never gets near: the hare has seen it, stands up and shows it that it has.
    let hunts = 0, seenThrough = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { seen, fled, faced } = run(seed, 120, 0.9);
      expect(seen.has('stalk'), `seed ${seed} stalks`).toBe(true);
      if (seen.has('hunt')) { hunts++; expect(fled.hare).toBe(true); }
      if (faced) seenThrough++;
    }
    expect(hunts).toBeGreaterThan(6); // about half and half
    expect(seenThrough).toBeGreaterThan(4);
  });

  it('never runs through a hare: not one of three, not with their backs to a lake', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(run(seed, 200, 0.9, 3).nearest, `open, seed ${seed}`).toBeGreaterThan(0.6);
      expect(run(seed, 200, 0.9, 3, (x) => x > 40).nearest, `lake, seed ${seed}`).toBeGreaterThan(0.6);
    }
  });

  it('with a river between, turns to mice instead of standing on the bank', () => {
    for (let seed = 1; seed <= 10; seed++) {
      // Half do within 45 s, one in twenty takes over 200 s (200 worlds measured, none over 600).
      const { seen } = run(seed, 600, 0.9, 1, (x) => x > 8 && x < 16);
      expect(seen.has('pounce'), `seed ${seed}`).toBe(true);
    }
  });

  it('frightens the hares when it is near any one of them', () => {
    const rand = mulberry32(4), hares = one('hare', 30, rand), fox = one('fox', 0, rand);
    hares.members.push(makeAgent(3, 10, 0, 0, rand));
    expect(threatTo(hares, [fox], { x: 50, y: 10, z: 0 }).x).toBe(0);
  });

  it('a thirsty herd finds water a ring at a time, and does not search dry land again', () => {
    const rand = mulberry32(5);
    let asked = 0;
    const count = (wet: (x: number) => boolean): WildlifeWorld => ({ ...makeWorld(null), waterAt: (x) => { asked++; return wet(x) ? 4.5 : null; } });
    const lake = count((x) => x > 30), needs = newNeeds(rand);
    let most = 0;
    for (let i = 0; i < 30; i++) { asked = 0; seekWater(needs, 0, 0, lake, rand); most = Math.max(most, asked); }
    expect(most).toBeLessThanOrEqual(16);
    expect(needs.search?.bank?.water?.x).toBeGreaterThan(30);
    const dry = count(() => false), other = newNeeds(rand);
    for (let i = 0; i < 40; i++) seekWater(other, 0, 0, dry, rand);
    asked = 0;
    seekWater(other, 5, 5, dry, rand);
    expect(asked).toBe(0);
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
