import { describe, expect, it } from 'vitest';
import { awake, feedsFor, hourly, liesFor, lightOf, nightly, steppedOut } from '@features/creatures/wildlife/hours';
import { NEEDS, newNeeds, parched, wantsCover } from '@features/creatures/wildlife/needs';
import type { GroupKind, WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const at = (sun: number, rising = false): WildlifeWorld => ({ conditions: { daylight: Math.min(1, Math.max(0, (sun + 0.1) / 0.25)), rain: 0, sun, rising } } as unknown as WildlifeWorld);
const NOON = at(0.8), DUSK = at(0.05), DAWN = at(0.05, true), NIGHT = at(-0.6);

describe('the hours of animals', () => {
  it('the light of an hour is day, half-light and night, and never more than one whole', () => {
    for (let sun = -1; sun <= 1; sun += 0.01) { const { half, night } = lightOf(sun); expect(half).toBeGreaterThanOrEqual(0); expect(half + night).toBeLessThanOrEqual(1.0001); }
    expect(lightOf(0.05).half).toBeGreaterThan(0.95); expect(lightOf(-0.6).night).toBe(1); expect(lightOf(0.8)).toEqual({ half: 0, night: 0 });
  });
  it('all of them are up at dusk and dawn, and sleep through noon', () => {
    for (const kind of ['deer', 'hare', 'boar', 'fox', 'wolf'] as GroupKind[]) {
      for (const hour of [DUSK, DAWN]) expect(awake(kind, hour), kind).toBeGreaterThan(awake(kind, NOON) + 0.4);
      expect(feedsFor(kind, NOON)).toBeLessThan(feedsFor(kind, DUSK) / 2); expect(liesFor(kind, NOON)).toBeGreaterThan(liesFor(kind, DUSK) * 3);
    }
  });
  it('the night sends deer under the trees, and leaves it to boars, hares, foxes and wolves', () => {
    expect(wantsCover(NIGHT, 'deer')).toBe(true); expect(wantsCover(at(-0.05), 'deer')).toBe(false); expect(wantsCover(at(-0.09), 'bird')).toBe(true);
    for (const kind of ['boar', 'hare', 'fox', 'wolf'] as GroupKind[]) { expect(nightly(kind)).toBe(true); expect(wantsCover(NIGHT, kind)).toBe(false); }
  });
  it('deer feed in the open in the half-light and within the wood by day', () => {
    expect(hourly('deer', 0, DUSK)).toBeGreaterThan(hourly('deer', 1, DUSK) * 2); expect(hourly('deer', 1, NOON)).toBeGreaterThan(hourly('deer', 0, NOON) * 1.5);
    expect(steppedOut('deer', 0, DUSK)).toBe(true); expect(steppedOut('deer', 0, NOON)).toBe(false); expect(steppedOut('deer', 0.8, DUSK)).toBe(false);
  });
  it('where nobody says what hour it is, none of it changes anything', () => {
    const none = {} as WildlifeWorld;
    expect(feedsFor('deer', none)).toBe(1); expect(liesFor('deer', none)).toBe(1); expect(hourly('deer', 0.3, none)).toBe(1); expect(feedsFor('bird', NOON)).toBe(1);
  });
  it('thirst keeps them on their feet only while there may be water', () => {
    const n = newNeeds(() => 1);
    expect(parched(n)).toBe(true);
    n.search = { x: 0, z: 0, turn: 0, r: NEEDS.waterReach, bank: null };
    expect(parched(n)).toBe(false);
    n.search.bank = { x: 5, z: 0 };
    expect(parched(n)).toBe(true);
  });
});
