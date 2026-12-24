import { describe, expect, it } from 'vitest';
import { threatTo } from '@features/creatures/wildlife/hunting';
import { lieNear, PIKE, updatePike } from '@features/creatures/wildlife/pike';
import { makeAgent, updateFish, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const far: PlayerInfo = { x: 500, y: 10, z: 500 };
const DT = 1 / 30, SURFACE = 4.5;

/** A river along Z: 5 m deep in the middle, its banks 10 m to either side. */
const bed = (x: number) => SURFACE + 0.5 - 5.5 * Math.max(0, 1 - (x / 10) ** 2);

const make = (seed: number, school: number | null, hunger = 1) => {
  const rand = mulberry32(seed);
  const pike: Group = { kind: 'pike', state: 'lurk', timer: 30, tx: 0, ty: 0, tz: 0, hunger, leave: 0, members: [makeAgent(6, bed(6) + 0.5, 0, 0, rand)] };
  const fish: Group = { kind: 'fish', state: 'swim', timer: 0, tx: 0, ty: 0, tz: 0, members: [] };
  if (school !== null) for (let i = 0; i < 4; i++) fish.members.push(makeAgent(6 - school + i * 0.4, SURFACE - 1, i * 0.4, 1, rand));
  const world: WildlifeWorld = {
    groundAt: bed, waterAt: (x) => (bed(x) < SURFACE ? SURFACE : null), habitat: () => 1,
    prey: (x, z, reach, kind) => {
      expect(kind).toBe('fish');
      const by = (h: { x: number; z: number }) => Math.hypot(h.x - x, h.z - z);
      return fish.members.filter((h) => by(h) < reach).sort((a, b) => by(a) - by(b))[0] ?? null;
    },
  };
  return { rand, pike, fish, world };
};

describe('the pike', () => {
  it('stays in the water, above the bed and below the surface, for a long time', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { rand, pike, fish, world } = make(seed, 5), [a] = pike.members;
      for (let i = 0; i < 600 / DT; i++) {
        updatePike(pike, DT, far, world, rand);
        updateFish(fish, DT, threatTo(fish, [pike, fish], far), world, rand);
        expect(Number.isFinite(a.x + a.y + a.z + a.yaw + a.pitch)).toBe(true);
        if (i * DT < 5) continue;
        expect(a.y).toBeGreaterThan(bed(a.x) + 0.05);
        expect(a.y).toBeLessThan(SURFACE - 0.1);
      }
    }
  });

  it('hardly moves: most of the time it hangs still', () => {
    const { rand, pike, world } = make(3, null), [a] = pike.members;
    let still = 0, all = 0; const places = new Set<string>();
    for (let i = 0; i < 900 / DT; i++) {
      updatePike(pike, DT, far, world, rand);
      all++; if (Math.hypot(a.vx, a.vz) < 0.05) { still++; places.add(`${Math.round(a.x)},${Math.round(a.z)}`); }
    }
    expect(still / all).toBeGreaterThan(0.6);
    expect(places.size).toBeGreaterThan(3); // but not in one place for good
  });

  it('steals up on a school, strikes, and the school bursts apart only then', () => {
    let struck = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { rand, pike, fish, world } = make(seed, 5);
      for (let i = 0; i < 120 / DT; i++) {
        updatePike(pike, DT, far, world, rand);
        const threat = threatTo(fish, [pike, fish], far);
        expect(threat === far).toBe(pike.state !== 'strike');
        updateFish(fish, DT, threat, world, rand);
        if (pike.state === 'strike') { struck++; break; }
      }
    }
    expect(struck).toBeGreaterThan(6);
  });

  it('after a strike it leaves them be for a while', () => {
    let again = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { rand, pike, fish, world } = make(seed, 2);
      let was = '', last = -Infinity;
      for (let i = 0; i < 600 / DT; i++) {
        pike.hunger = 1; // always hungry, and a school that comes back to where it lies: only its sulking holds it back
        if (i % 300 === 0) fish.members.forEach((f, k) => { f.x = pike.members[0].x - 2; f.z = pike.members[0].z + k * 0.3; });
        updatePike(pike, DT, far, world, rand);
        updateFish(fish, DT, threatTo(fish, [pike, fish], far), world, rand);
        if (pike.state === 'strike' && was !== 'strike') {
          if (last > 0) { again++; expect(i * DT - last, `seed ${seed}`).toBeGreaterThan(PIKE.leave[0]); }
          last = i * DT + 1e-6;
        }
        was = pike.state;
      }
    }
    expect(again).toBeGreaterThan(6);
  });

  it('fish are safe in thick weed, and seek it out; the pike lies among it too', () => {
    // Weed along one side of the river, x 2..5.
    const weed = (x: number) => (x > 2 && x < 5 ? 1 : 0);
    let inside = 0, all = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { rand, pike, fish, world } = make(seed, 2);
      world.weed = weed;
      const seen = world.prey!;
      world.prey = (...q) => { const f = seen(...q); return f && { ...f, x: Math.min(4.5, Math.max(2.5, f.x)) }; }; // a school that never leaves it
      for (let i = 0; i < 60 / DT; i++) { updatePike(pike, DT, far, world, rand); expect(pike.state).not.toBe('strike'); }
      for (let i = 0; i < 300 / DT; i++) { updateFish(fish, DT, far, world, rand); all += fish.members.length; for (const f of fish.members) if (weed(f.x)) inside++; }
    }
    expect(inside / all).toBeGreaterThan(0.3); // 3 m of 17
    const { world, rand } = make(1, null);
    world.weed = (x) => (x < 0 ? 1 : 0);
    const lies = Array.from({ length: 60 }, () => lieNear(0, 0, 12, world, rand)).filter((l) => l !== null);
    expect(lies.filter((l) => l.x < 0).length / lies.length).toBeGreaterThan(0.75);
  });

  it('shoots away from whoever comes too close', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { rand, pike, world } = make(seed, null), [a] = pike.members;
      const swimmer: PlayerInfo = { x: a.x - 1.5, y: a.y, z: a.z + 0.5, speed: 2 };
      for (let i = 0; i < 3 / DT; i++) updatePike(pike, DT, swimmer, world, rand);
      expect(Math.hypot(a.x - swimmer.x, a.z - swimmer.z), `seed ${seed}`).toBeGreaterThan(PIKE.shy);
    }
  });
});
