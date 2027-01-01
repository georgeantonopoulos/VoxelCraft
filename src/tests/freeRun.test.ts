import { beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '@/testing/animalFaults';
import { ANIMAL_PAGES, type Deed } from '@features/grove/journal';
import { makeAgent, updateRootling, type RootlingState } from '@features/creatures/wildlife/wildlifeSim';
import { freeRun, table, type Kept } from './freeRun';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

/**
 * The rules left to run for hours: faults that no single scene shows, because each moment of them is right. Every
 * number of the table is asked whether a real animal would. To look at it: TABLE=1 npx vitest run src/tests/freeRun.test.ts
 */
describe('left to themselves for six days', () => {
  let all: Record<string, Kept>;
  beforeAll(() => { all = freeRun(6); if (process.env.TABLE) { console.log(table(all)); console.log(Object.entries(all).map(([k, a]) => `${k} lies by day ${(a.dayLain / a.day).toFixed(2)}, in the half-light ${(a.duskLain / a.dusk).toFixed(2)}`).join("\n")); } }, 120000);
  const share = (kind: string, ...states: string[]) => states.reduce((n, s) => n + (all[kind].shares[s] ?? 0), 0) / all[kind].seconds;

  it('nobody dithers, and nobody stands and stares for good', () => {
    for (const [kind, k] of Object.entries(all)) {
      expect(k.most, `${kind}: changes in one second`).toBeLessThanOrEqual(LIMITS.changes);
      for (const [state, most] of Object.entries(LIMITS.holds)) expect(k.longest[state] ?? 0, `${kind}: seconds of ${state}`).toBeLessThan(most);
    }
  });
  it('every deed the field notes wait for comes up in play', () => {
    for (const [kind, k] of Object.entries(all)) for (const d of ANIMAL_PAGES[kind as keyof typeof ANIMAL_PAGES].deeds as readonly Deed[]) if (!d.prints && !d.shared && d.id !== 'nest' && d.id !== 'feast' && d.id !== 'hand') expect(k.deeds.has(d.id), `${kind}: ${d.id}`).toBe(true);
    expect(Object.keys(all).length).toBe(Object.keys(ANIMAL_PAGES).length - 1);
    // The rootling, that goes with somebody.
    const { world } = makeWood(3), modes = new Set<string>(), r: RootlingState = { active: true, agent: makeAgent(0, 14, 0, 0, mulberry32(1)), mode: 'wait', targetX: -30, targetZ: 30, timer: 0 }, p = { x: 4, y: 14, z: 0, speed: 3 };
    for (let t = 0; t < 120 && r.active; t += 1 / 30) { updateRootling(r, 1 / 30, p, world); modes.add(r.mode); const d = Math.hypot(r.agent.x - p.x, r.agent.z - p.z); if (d > 4) { p.x += ((r.agent.x - p.x) / d) * 0.12; p.z += ((r.agent.z - p.z) / d) * 0.12; } }
    for (const d of ANIMAL_PAGES.rootling.deeds) expect([...modes].some((state) => d.when({ state, agent: r.agent })), `rootling: ${d.id}`).toBe(true);
  });
  it('their days are the days of such animals', () => {
    for (const kind of ['deer', 'boar', 'hare']) expect(share(kind, 'graze'), `${kind} feeds`).toBeGreaterThan(0.2);
    // The large ones ruminate and rest through the night; a hare lies in its form most of the time it does not feed.
    for (const kind of ['deer', 'boar', 'hare']) expect(share(kind, 'lie', 'rest'), `${kind} lies or rests`).toBeGreaterThan(kind === 'boar' ? 0.18 : 0.25); // (boars are up all night)
    // The high sun is for sleeping, the half-light for feeding.
    for (const kind of ['deer', 'boar', 'hare', 'fox', 'wolf']) expect(all[kind].dayLain / all[kind].day, `${kind} by day`).toBeGreaterThan(all[kind].duskLain / all[kind].dusk * 1.8);
    // To be frightened, looking about and running, is the exception, even with somebody about every hundred seconds.
    for (const kind of ['deer', 'boar', 'hare', 'fox', 'wolf']) expect(share(kind, 'alert', 'flee', 'lookBack', 'stand', 'press'), `${kind} is troubled`).toBeLessThan(0.18);
    expect(share('hare', 'stand')).toBeLessThan(0.06);
    expect(share('deer', 'walk')).toBeLessThan(0.35);
    expect(share('wolf', 'walk'), 'wolves cover ground').toBeGreaterThan(0.3);
    expect(share('pike', 'lurk'), 'a pike waits').toBeGreaterThan(0.5);
    expect(share('owl', 'ground'), 'an owl sits most of the time').toBeGreaterThan(0.6);
    expect(share('bird', 'ground'), 'birds sit more than they fly').toBeGreaterThan(share('bird', 'fly'));
  });
});
