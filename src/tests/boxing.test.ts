import { describe, expect, it } from 'vitest';
import { BOXING } from '@features/creatures/wildlife/boxing';
import { ANIMAL_PAGES } from '@features/grove/journal';
import { FOX, threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { makeAgent, updateHares, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const DT = 1 / 30, FAR: PlayerInfo = { x: 900, y: 10, z: 900, speed: 0 };
const land = (sun: number): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, habitat: () => 1, food: () => 1, wooded: () => 0, cover: () => null, conditions: { daylight: 0.6, rain: 0, sun, rising: false } } as unknown as WildlifeWorld);
const pair = (rand: () => number): Group => ({ kind: 'hare', state: 'graze', timer: 4, tx: 0, ty: 0, tz: 0, boxes: 0, fed: 0, members: [makeAgent(0, 10, 0, 0, rand), makeAgent(4, 10, 2, 0, rand)] });
const gap = (g: Group) => Math.hypot(g.members[0].x - g.members[1].x, g.members[0].z - g.members[1].z);

describe('boxing hares', () => {
  it('meet, stand up face to face within reach, chase, and leave it at that', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rand = mulberry32(seed), g = pair(rand), w = land(0.1), did: string[] = [];
      let nearest = 9, widest = 0, t = 0;
      for (; t < 60 && !(did.length && !g.bout); t += DT) {
        updateHares(g, DT, FAR, w, rand);
        if (g.bout && g.bout.does !== did[did.length - 1]) did.push(g.bout.does);
        nearest = Math.min(nearest, gap(g));
        if (g.bout?.does === 'box' && g.bout.left < 1) {
          const [a, b] = g.members;
          widest = Math.max(widest, gap(g)); expect(a.stand).toBe(1); expect(a.habit?.what).toBe('box');
          expect(Math.abs(Math.sin((a.yaw - Math.atan2(b.x - a.x, b.z - a.z)) / 2)), `seed ${seed} faces it`).toBeLessThan(0.2);
        }
      }
      expect(did.slice(0, 2), `seed ${seed}`).toEqual(['meet', 'box']); expect(did).toContain('chase');
      expect(did.filter((s) => s === 'box').length, `seed ${seed}`).toBeGreaterThanOrEqual(BOXING.times[0]);
      expect(widest).toBeLessThan(0.75); expect(nearest, `seed ${seed}: not through each other`).toBeGreaterThan(0.25);
      expect(t).toBeLessThan(50); expect(g.members.every((a) => !a.habit || a.habit.what !== 'box')).toBe(true); expect(g.boxes).toBeGreaterThan(40);
      expect(Math.hypot(g.members[0].x, g.members[0].z)).toBeLessThan(25);
    }
  });
  it('only in the half-light, and never with somebody near', () => {
    for (const sun of [0.8, -0.5]) { const rand = mulberry32(2), g = pair(rand); for (let t = 0; t < 60; t += DT) { updateHares(g, DT, FAR, land(sun), rand); expect(g.bout).toBeUndefined(); } }
    const rand = mulberry32(2), g = pair(rand), w = land(0.1);
    for (let t = 0; t < 40 && g.bout?.does !== 'box'; t += DT) updateHares(g, DT, FAR, w, rand);
    expect(g.bout).toBeDefined();
    const [a] = g.members;
    for (let i = 0; i < 3; i++) updateHares(g, DT, { x: a.x + 8, y: 10, z: a.z, speed: 1.5 }, w, rand);
    expect(g.bout).toBeUndefined(); expect(g.members.every((h) => h.habit?.what !== 'box' && !h.stand)).toBe(true);
  });
  it('never across a rock face', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const rand = mulberry32(seed), g = pair(rand), w = Object.assign(land(0.1), { groundAt: (x: number) => (x > 2 ? 19 : 10) });
      g.members[1].y = 19;
      for (let t = 0; t < 60; t += DT) { updateHares(g, DT, FAR, w, rand); if (g.bout?.does === 'box') expect(Math.abs(g.members[0].y - g.members[1].y)).toBeLessThan(1); }
    }
  });
  it('the field note waits until they stand', () => {
    const deed = ANIMAL_PAGES.hare.deeds.find((d) => d.id === 'box')!, rand = mulberry32(4), g = pair(rand), w = land(0.1);
    let seen = false;
    for (let t = 0; t < 40; t += DT) { updateHares(g, DT, FAR, w, rand); for (const a of g.members) if (deed.when({ state: a.acts ?? g.state, agent: a })) { seen = true; expect(a.stand).toBe(1); } }
    expect(seen).toBe(true);
  });
  it('a fox goes on creeping up on them: they have not seen it, and they run for each other', () => {
    let hunts = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rand = mulberry32(seed), g = pair(rand), fox: Group = { kind: 'fox', state: 'graze', timer: 0, tx: 30, ty: 0, tz: 0, hunger: 0.9, needs: { thirst: 0, aim: 'eat' }, members: [makeAgent(30, 10, 0, 0, rand)] }, [f] = fox.members;
      const w = land(0.1); w.prey = (x, z, reach) => g.members.map((a) => ({ a, d: Math.hypot(a.x - x, a.z - z) })).filter(({ d }) => d < reach).sort((p, q) => p.d - q.d)[0]?.a ?? null;
      let was = '';
      for (let t = 0; t < 90; t += DT) {
        updateFox(fox, DT, FAR, w, rand);
        if (fox.state === 'hunt' && was !== 'hunt') { hunts++; const p = w.prey(f.x, f.z, 99)!; if (p.acts === 'box') expect(Math.hypot(p.x - f.x, p.z - f.z), `seed ${seed}`).toBeLessThan(FOX.creepTo + 1); }
        was = fox.state;
        updateHares(g, DT, threatTo(g, [fox], FAR), w, rand);
      }
    }
    expect(hunts).toBeGreaterThan(5);
  });
});
