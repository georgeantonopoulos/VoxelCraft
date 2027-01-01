import { describe, expect, it } from 'vitest';
import { HAND, OnHand, type Around } from '@features/creatures/wildlife/onHand';
import { makeAgent, updateBirds, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const DAY = { daylight: 1, rain: 0, night: 0 };
const meadow = (over: Partial<WildlifeWorld> = {}): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, conditions: DAY, ...over }) as unknown as WildlifeWorld;
const flock = (rand: () => number, x = 15, z = 12): Group => ({ kind: 'bird', state: 'fly', timer: 4, tx: x, ty: 24, tz: z, members: [0, 1, 2, 3].map((i) => makeAgent(x + i, 22, z + i, 0, rand)) });
const quiet = (over: Partial<Around> = {}): Around => ({ player: { x: 0, y: 11, z: 0, speed: 0 }, hand: { x: 0, y: 11.4, z: 0.6, yaw: Math.PI }, turning: 0, climbing: 0, meals: HAND.meals, ...over });

const play = (seed: number, seconds: number, c: (t: number) => Around, world = meadow()) => {
  const rand = seeded(seed), it = new OnHand();
  let groups = [flock(rand)], sat = 0, ate = 0, worst = 0;
  const count = () => groups.reduce((n, g) => n + g.members.length, 0);
  for (let t = 0; t < seconds; t += 1 / 60) {
    const now = c(t), s = it.step(groups, 1 / 60, now, world, rand);
    groups = s.groups; if (s.ate) ate++;
    if (it.sits) { sat += 1 / 60; const a = groups.find((g) => g.onHand)!.members[0]; worst = Math.max(worst, Math.hypot(a.x - now.hand!.x, a.y - now.hand!.y, a.z - now.hand!.z)); }
    for (const g of groups) if (!g.onHand) updateBirds(g, 1 / 60, now.player, world, rand);
    expect(count()).toBe(4);
  }
  return { it, groups, sat, ate, worst };
};

describe('a bird on the hand', () => {
  it('comes to one who keeps still, eats its fill and is one of the flock again', () => {
    for (const seed of [3, 11, 29, 71, 104]) {
      const r = play(seed, 45, () => quiet());
      expect(r.ate, `seed ${seed}`).toBe(1); expect(r.sat).toBeGreaterThan(HAND.stays - 1); expect(r.worst).toBeLessThan(0.001);
      expect(r.groups.some((g) => g.onHand)).toBe(false);
    }
  });
  it('does not come to a stranger, to one who walks or looks about, in the rain or at night', () => {
    expect(play(5, 40, () => quiet({ meals: HAND.meals - 1 })).sat).toBe(0);
    expect(play(5, 40, () => quiet({ player: { x: 0, y: 11, z: 0, speed: 2 } })).sat).toBe(0);
    expect(play(5, 40, () => quiet({ turning: 2 })).sat).toBe(0);
    expect(play(5, 40, () => quiet({ climbing: 1.2 })).sat).toBe(0);
    expect(play(5, 40, () => quiet({ hand: null })).sat).toBe(0);
    for (const c of [{ daylight: 1, rain: 0.8 }, { daylight: 0.1, rain: 0 }]) expect(play(5, 40, () => quiet(), meadow({ conditions: c } as Partial<WildlifeWorld>)).sat).toBe(0);
  });
  it('is off at the first quick movement, and has eaten nothing', () => {
    let from = 0;
    const r = play(11, 60, (t) => quiet(from && t > from + 2 ? { turning: 3 } : (from ||= t > 12 ? t : 0, {})));
    expect(r.ate).toBeLessThanOrEqual(0); expect(r.sat).toBeLessThan(HAND.stays); expect(r.it.awaited).toBe(false);
  });
});
