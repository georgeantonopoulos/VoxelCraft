import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GIFT, GIFTS, giftFor, hasGift } from '@features/grove/gifts';
import { VERSES } from '@features/grove/story';
import { wariness } from '@features/creatures/wildlife/needs';
import type { WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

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
});
