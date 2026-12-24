import { describe, expect, it } from 'vitest';
import { howlPitch } from '@core/audio/ambience/AnimalVoices';
import { onTrail, updatePack, WOLF } from '@features/creatures/wildlife/pack';
import { threatTo } from '@features/creatures/wildlife/hunting';
import { spreadAlarm } from '@features/creatures/wildlife/needs';
import { makeAgent, updateDeer, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const DT = 1 / 30, far: PlayerInfo = { x: 900, y: 10, z: 900, speed: 0 };
type Spot = { x: number; z: number };
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

const herd = (kind: Group['kind'], n: number, x: number, rand: () => number): Group => ({
  kind, state: 'graze', timer: 3, tx: x, ty: 10, tz: 0, members: Array.from({ length: n }, (_, i) => makeAgent(x + i * 1.5, 10, (i % 2) * 2, 0, rand)),
});
const makeWorld = (more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 }, ...more });

/** A pack on its own for a while; `each` looks on. */
const live = (seed: number, seconds: number, world: WildlifeWorld, player: PlayerInfo, each: (g: Group, t: number) => void, start?: (g: Group) => void): Group => {
  const rand = mulberry32(seed), g = herd('wolf', 4, 0, rand);
  g.hunger = 0; g.needs = { thirst: 0, aim: 'eat' };
  start?.(g);
  for (let t = 0; t < seconds; t += DT) { updatePack(g, DT, player, world, rand); each(g, t); }
  return g;
};

describe('a pack of wolves', () => {
  it('walks in single file, each near the line the first one took', () => {
    let steps = 0, off = 0, worst = 0;
    live(3, 240, makeWorld(), far, (g) => {
      if (g.state !== 'walk' || Math.hypot(g.members[0].vx, g.members[0].vz) < 1.2) return;
      const [lead, ...rest] = g.members;
      rest.forEach((a, i) => {
        const d = apart(a, onTrail(lead, g.pack!.trail, (i + 1) * WOLF.gap));
        steps++; off += d; worst = Math.max(worst, d);
      });
    });
    expect(steps).toBeGreaterThan(500);
    expect(off / steps).toBeLessThan(1.3);
    expect(worst).toBeLessThan(9);
  });

  it('stays together and never stands in one another', () => {
    for (let seed = 1; seed <= 10; seed++) {
      let close = 0, all = 0;
      const g = live(seed, 200, makeWorld({ conditions: { daylight: 0, rain: 0 } }), far, (p, t) => {
        if (t < 5) return;
        p.members.forEach((a, i) => p.members.slice(i + 1).forEach((b) => { all++; if (apart(a, b) < 0.7) close++; }));
      });
      expect(close / all, `seed ${seed}`).toBeLessThan(0.01);
      for (const a of g.members) expect(apart(a, g.members[0])).toBeLessThan(16);
    }
  });

  it('howls at dusk, one after the other, and by day not at all', () => {
    const songs = (daylight: number) => {
      const began: number[] = [];
      live(5, 160, makeWorld({ conditions: { daylight, rain: 0 }, voice: (what) => { if (what === 'howl') began.push(1); } }), far, (g) => {
        for (const a of g.members) if (a.call !== undefined) expect(g.state).toBe('howl');
      });
      return began.length;
    };
    expect(songs(0.1)).toBeGreaterThanOrEqual(4);
    expect(songs(1)).toBe(0);
  });

  it('by day it looks at someone who comes near, then moves off; walked up to, it runs', () => {
    const player = { x: 40, y: 10, z: 0, speed: 0 }, seen = new Set<string>();
    const g = live(2, 40, makeWorld(), player, (p) => { seen.add(p.state); });
    expect(seen.has('alert')).toBe(true);
    expect(seen.has('shadow')).toBe(false);
    expect(apart(g.members[0], player)).toBeGreaterThan(WOLF.alertDist);
    const close = { x: 12, y: 10, z: 0, speed: 4 };
    const h = live(2, 20, makeWorld(), close, () => {});
    for (const a of h.members) expect(apart(a, close)).toBeGreaterThan(45);
  });

  it('in the dark it keeps you company from a distance, and never comes close', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const player = { x: 38, y: 10, z: 0, speed: 1.5 }, world = makeWorld({ conditions: { daylight: 0, rain: 0 } });
      let shadowed = 0, nearest = Infinity;
      live(seed, 150, world, player, (g) => {
        player.x += 1.2 * DT; // they follow someone who walks on
        if (g.state === 'shadow') shadowed += DT;
        for (const a of g.members) nearest = Math.min(nearest, apart(a, player));
      });
      expect(shadowed, `seed ${seed}`).toBeGreaterThan(15);
      expect(nearest, `seed ${seed}`).toBeGreaterThan(WOLF.bold - 3);
    }
  });

  it('keeps out of the light of a fire', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const at = { x: 36, z: 0 }, player = { x: 38, y: 10, z: 0, speed: 0 };
      const fire: WildlifeWorld['fire'] = (x, z, reach) => (apart({ x, z }, at) < reach ? at : null);
      let nearest = Infinity;
      live(seed, 200, makeWorld({ conditions: { daylight: 0, rain: 0 }, fire }), player, (g) => { for (const a of g.members) nearest = Math.min(nearest, apart(a, at)); });
      expect(nearest, `seed ${seed}`).toBeGreaterThan(WOLF.fire - 9);
    }
  });

  it('hungry, it runs after deer; the deer run, and none is ever caught', () => {
    let hunts = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rand = mulberry32(seed), wolves = herd('wolf', 4, 0, rand), deer = herd('deer', 3, 55, rand);
      wolves.hunger = 1; wolves.needs = { thirst: 0, aim: 'eat' }; deer.needs = { thirst: 0, aim: 'eat' };
      const world = makeWorld({ waterAt: (x) => (seed % 2 && x > 90 ? 4.5 : null), prey: (x, z, reach) => deer.members.filter((d) => apart(d, { x, z }) < reach).sort((a, b) => apart(a, { x, z }) - apart(b, { x, z }))[0] ?? null });
      const all = [wolves, deer];
      let nearest = Infinity, hunted = false;
      for (let t = 0; t < 150; t += DT) {
        updatePack(wolves, DT, far, world, rand);
        updateDeer(deer, DT, threatTo(deer, all, far), world, rand);
        spreadAlarm(all, rand);
        hunted ||= wolves.state === 'hunt';
        for (const a of wolves.members) for (const d of deer.members) nearest = Math.min(nearest, apart(a, d));
      }
      if (hunted) hunts++;
      expect(nearest, `seed ${seed}`).toBeGreaterThan(1.2);
    }
    expect(hunts).toBeGreaterThan(40);
  });

  it('water stops it, and it never stands in it', () => {
    for (let seed = 1; seed <= 10; seed++) live(seed, 200, makeWorld({ waterAt: (x) => (Math.abs(x) > 25 ? 4.5 : null), conditions: { daylight: 0, rain: 0 } }), { x: 24, y: 10, z: 0, speed: 3 }, (g) => {
      for (const a of g.members) { expect(Math.abs(a.x)).toBeLessThanOrEqual(25); expect(Number.isFinite(a.yaw)).toBe(true); }
    });
  });

  it('a howl rises, holds, and sinks at the end', () => {
    for (let seed = 0; seed < 20; seed++) {
      const p = howlPitch(seed / 20, mulberry32(seed)), top = Math.max(...p);
      expect(p[0]).toBeLessThan(top * 0.75);
      expect(p[p.length - 1]).toBeLessThan(top * 0.85);
      expect(top).toBeLessThan(700);
      expect(Math.min(...p)).toBeGreaterThan(120);
    }
  });
});
