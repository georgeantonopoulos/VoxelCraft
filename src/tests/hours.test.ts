import { describe, expect, it } from 'vitest';
import { awake, feedsFor, hourly, liesFor, lightOf, nightly, steppedOut } from '@features/creatures/wildlife/hours';
import { NEEDS, newNeeds, parched, wantsCover } from '@features/creatures/wildlife/needs';
import { makeAgent, updateBoars, updateDeer, updateHares, type Group, type GroupKind, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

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
  // Found in review: how long they lay was settled when they lay down, so most slept on through the hour that is theirs.
  const LIVE = { deer: updateDeer, boar: updateBoars, hare: updateHares }, FAR = { x: 900, y: 10, z: 900, speed: 0 };
  const herd = (kind: 'deer' | 'boar' | 'hare', seed: number): { g: Group; rand: () => number } => { const rand = mulberry32(seed * 31); return { rand, g: { kind, state: 'graze', timer: 4, tx: 0, ty: 0, tz: 0, members: [makeAgent(0, 10, 0, 0, rand), makeAgent(3, 10, 0, 0, rand)] } }; };
  const land = (sun: number, more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, habitat: () => 1, food: () => 1, wooded: () => 0, cover: () => null, ...at(sun), ...more } as unknown as WildlifeWorld);
  it('who sleeps when dusk falls is up soon after', () => {
    for (const kind of ['deer', 'boar', 'hare'] as const) {
      let slept = 0, still = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const { g, rand } = herd(kind, seed), noon = land(0.8), dusk = land(0.05);
        for (let t = 0; t < 400; t += 0.05) LIVE[kind](g, 0.05, FAR, noon, rand);
        if (g.state !== 'lie') continue;
        slept++;
        for (let t = 0; t < 45; t += 0.05) LIVE[kind](g, 0.05, FAR, dusk, rand);
        if ((g.state as string) === 'lie') still++;
      }
      expect(slept, `${kind} asleep at noon`).toBeGreaterThan(3); expect(still, `${kind} asleep at dusk`).toBeLessThanOrEqual(slept * 0.2);
    }
  });
  it('hares that come at dusk have come to feed', () => {
    let asleep = 0;
    for (let seed = 1; seed <= 60; seed++) { const { g, rand } = herd('hare', seed); updateHares(g, 0.05, FAR, land(0.05), rand); if (g.state === 'lie') asleep++; }
    expect(asleep).toBe(0);
  });
  it('water behind a rock face lets them sleep all the same', () => {
    let lain = 0, all = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { g, rand } = herd('deer', seed), w = land(0.8, { groundAt: (x) => (x > 25 ? 20 : 10), waterAt: (x) => (x > 45 ? 19.5 : null) });
      for (let t = 0; t < 1000; t += 0.05) { updateDeer(g, 0.05, FAR, w, rand); if (t > 300) { all++; if (g.state === 'lie') lain++; } }
    }
    expect(lain / all).toBeGreaterThan(0.15);
  });
});
