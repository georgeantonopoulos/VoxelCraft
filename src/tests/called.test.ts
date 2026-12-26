import { describe, expect, it } from 'vitest';
import { BELL, CALLED, answerCall, hearBell } from '@features/creatures/wildlife/called';
import { updatePack } from '@features/creatures/wildlife/pack';
import { swingAt } from '@features/making/bell';
import { makeAgent, updateBirds, updateDeer, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const seeded = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const flat: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 } };
const group = (kind: 'bird' | 'deer' | 'wolf', x: number, z: number, rand: () => number, state: Group['state']): Group =>
  ({ kind, state, timer: 5, tx: x, ty: 24, tz: z, members: [0, 1, 2].map((i) => makeAgent(x + i * 2, kind === 'bird' ? 24 : 10, z, 0, rand)) });
const away = (g: Group) => Math.hypot(g.members[0].x, g.members[0].z);
const still = { x: 0, y: 10, z: 0, speed: 0 };

describe('the bell', () => {
  const night: WildlifeWorld = { ...flat, conditions: { daylight: 0, rain: 0 } };
  /** How near a pack comes in the dark in two minutes. */
  const nearest = (seed: number, rings: boolean): number => {
    const rand = seeded(seed), pack = group('wolf', 45, 5, rand, 'graze');
    pack.hunger = 0; pack.needs = { thirst: 0, aim: 'eat' };
    let near = 99;
    for (let i = 0; i < 30 * 120; i++) {
      updatePack(pack, 1 / 30, still, night, rand);
      if (i === 30 * 6 && rings) hearBell([pack], still, rand);
      if (i > 30 * 20) near = Math.min(near, away(pack));
    }
    return near;
  };
  it('wolves that would keep somebody company go away and stay away', () => {
    for (const seed of [11, 222, 3333]) {
      expect(nearest(seed, false)).toBeLessThan(35);
      expect(nearest(seed, true)).toBeGreaterThan(45);
    }
  });
  it('deer right beside it run, those further off only look up, those out of hearing graze on', () => {
    const rand = seeded(5), herds = [BELL.starts - 8, BELL.looks - 10, BELL.looks + 20].map((x) => group('deer', x, 0, rand, 'graze'));
    hearBell(herds, still, rand);
    expect(herds.map((h) => h.state)).toEqual(['flee', 'alert', 'graze']);
  });
  it('swings out, slower and slower to rest', () => {
    const peak = (from: number) => Math.max(...Array.from({ length: 30 }, (_, i) => Math.abs(swingAt(from + i / 30))));
    expect(swingAt(-1)).toBe(0);
    expect(peak(0)).toBeGreaterThan(0.4);
    expect(peak(3)).toBeLessThan(peak(0) * 0.3);
    expect(swingAt(20)).toBe(0);
  });
});

describe('the whistle', () => {
  it('brings deer close enough to look, and no closer', () => {
    for (let s = 1; s <= 5; s++) {
      const rand = seeded(s * 77), herd = group('deer', 45, 5, rand, 'graze');
      answerCall([herd], still, 1, 0, rand);
      let nearest = 99, fled = false;
      for (let i = 0; i < 60 * 50; i++) { updateDeer(herd, 1 / 60, still, flat, rand); nearest = Math.min(nearest, away(herd)); fled ||= herd.state === 'flee'; }
      expect(nearest).toBeLessThan(21);
      expect(nearest).toBeGreaterThan(9);
      expect(fled).toBe(false);
    }
  });
  it('they do not come running to someone who runs', () => {
    const rand = seeded(9), herd = group('deer', 9, 0, rand, 'graze');
    answerCall([herd], still, 1, 0, rand);
    for (let i = 0; i < 30; i++) updateDeer(herd, 1 / 60, { ...still, speed: 6 }, flat, rand);
    expect(herd.state).toBe('flee');
  });
  it('a flock comes over and sits near by', () => {
    let came = 0;
    for (let s = 1; s <= 5; s++) {
      const rand = seeded(s * 131), flock = group('bird', 60, -30, rand, 'fly');
      expect(answerCall([flock], still, 1, 0, rand).map((a) => a.who)).toEqual(['bird']);
      let sat = 99;
      for (let i = 0; i < 60 * 60; i++) { updateBirds(flock, 1 / 60, still, flat, rand); if (flock.state === 'ground') sat = Math.min(sat, away(flock)); }
      if (sat < 24) came++;
    }
    expect(came).toBeGreaterThanOrEqual(4);
  });
  it('nobody comes twice in a row', () => {
    const rand = seeded(3), herd = group('deer', 40, 0, rand, 'graze');
    answerCall([herd], still, 1, 0, rand);
    for (let i = 0; i < 60 * (CALLED.comes + 5); i++) updateDeer(herd, 1 / 60, still, flat, rand);
    expect(herd.called).toBeUndefined();
    herd.state = 'graze';
    answerCall([herd], still, 1, 0, rand);
    expect(herd.called).toBeUndefined();
  });
  it('at night the wolves answer, or an owl; in a dead land nobody', () => {
    const rand = seeded(5), pack = group('wolf', 90, 0, rand, 'graze');
    pack.pack = { song: 100 } as Group['pack'];
    expect(answerCall([pack], still, 0, 1, rand)[0].who).toBe('wolves');
    expect(pack.pack!.song).toBe(0);
    expect(answerCall([], still, 0, 1, rand)[0].who).toBe('owl');
    expect(answerCall([], still, 0, 0, rand)).toEqual([]);
  });
});
