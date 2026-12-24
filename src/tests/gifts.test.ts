import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GIFT, GIFTS, giftFor, hasGift } from '@features/grove/gifts';
import { VERSES } from '@features/grove/story';
import { wariness } from '@features/creatures/wildlife/needs';
import { type Group, type PlayerInfo, type WildlifeWorld, makeAgent, updateBirds, updateBoars, updateDeer, updateFish, updateHares } from '@features/creatures/wildlife/wildlifeSim';

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'tests' ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [readFileSync(join(dir, e.name), 'utf8')] : []);

describe('gifts of the hollows', () => {
  it('come one with each hollow, in order', () => {
    expect(hasGift('softStep', 0)).toBe(false);
    GIFTS.forEach((g, i) => {
      expect(giftFor(i + 1)).toBe(g);
      expect(hasGift(g.id, i)).toBe(false);
      expect(hasGift(g.id, i + 1)).toBe(true);
    });
    expect(giftFor(GIFTS.length + 1)).toBeNull();
    expect(GIFTS.length).toBeLessThanOrEqual(VERSES.length); // each is told on its verse's page
  });

  it('every one of them does something in the game', () => {
    const all = sources('src').join('\n');
    for (const g of GIFTS) expect(all.includes(`gifted('${g.id}')`), g.id).toBe(true);
  });

  it('a soft step brings a quiet walker nearer, never a runner', () => {
    const world: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1 };
    const me = { x: 0, y: 10, z: 0, softly: GIFT.softStep };
    expect(wariness(5, 5, { ...me, speed: 3 }, world)).toBe(GIFT.softStep);
    expect(wariness(5, 5, { ...me, speed: 8 }, world)).toBe(1);
  });

  it('every shy kind feels the soft step', () => {
    const rand = () => 0.5;
    const land: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1 }, lake: WildlifeWorld = { groundAt: () => 0, waterAt: () => 4.5, habitat: () => 1 };
    const kinds: [Group['kind'], (g: Group, dt: number, p: PlayerInfo, w: WildlifeWorld, r: () => number) => void, WildlifeWorld][] =
      [['deer', updateDeer, land], ['boar', updateBoars, land], ['hare', updateHares, land], ['bird', updateBirds, land], ['fish', updateFish, lake]];
    for (const [kind, live, world] of kinds) {
      // The furthest at which one that sits still is frightened by someone quiet.
      const reach = (softly: number) => {
        for (let d = 20; d > 0; d -= 0.1) {
          const y = kind === 'fish' ? 2.5 : 10, a = makeAgent(0, y, 0, 0, rand); if (kind === 'bird') a.sat = true;
          const g: Group = { kind, state: kind === 'bird' ? 'ground' : kind === 'fish' ? 'swim' as Group['state'] : 'graze', timer: 9, tx: 0, ty: y, tz: 0.01, needs: { thirst: 0, aim: 'eat' }, members: [a] };
          for (let i = 0; i < 6; i++) live(g, 1 / 30, { x: d, y, z: 0, speed: 1, softly }, world, rand);
          if (kind === 'fish' ? Math.hypot(a.vx, a.vz) > 0.75 : ['flee', 'charge', 'takeoff'].includes(g.state)) return d;
        }
        return 0;
      };
      expect(reach(1), kind).toBeGreaterThan(1);
      expect(reach(GIFT.softStep) / reach(1), kind).toBeLessThan(0.85);
    }
  });
});
