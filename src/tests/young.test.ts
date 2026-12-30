import { beforeAll, describe, expect, it } from 'vitest';
import { makeAgent, updateBoars, updateDeer, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { hasFamily, YOUNG } from '@features/creatures/wildlife/young';
import { settle } from '@features/creatures/wildlife/ways';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

interface Seen { near: number; seconds: number; meals: number; sucks: number; games: number; plays: number; lies: number; motherLies: number; leaps: number; far: number; lost: number; walkGap: number; walks: number; jerk: number }
const DT = 1 / 30;

/** A family left to itself for `minutes`, by day, with nobody about but at the end. */
const family = (kind: 'deer' | 'boar', others: number, children: number, seed: number, minutes = 10): { seen: Seen; g: Group; run: (p: PlayerInfo, s: number) => void } => {
  const { world } = makeWood(seed, 300), rand = mulberry32(seed * 7 + 1), Y = YOUNG[kind]!;
  const at = (x: number, z: number): Agent => makeAgent(x, world.groundAt(x, z), z, 0, rand);
  const g: Group = { kind, state: 'graze', timer: 5, tx: 0, ty: 0, tz: 0, members: [at(0, 0)] }, [mother] = g.members;
  mother.species = Y.of;
  for (let i = 0; i < others; i++) g.members.push(Object.assign(at(2 + i, 2), { species: Y.of }));
  for (let i = 0; i < children; i++) g.members.push(Object.assign(at(-1 - i * 0.4, 1), { species: Y.species, mother }));
  const live = kind === 'deer' ? updateDeer : updateBoars, seen: Seen = { near: 0, seconds: 0, meals: 0, sucks: 0, games: 0, plays: 0, lies: 0, motherLies: 0, leaps: 0, far: 0, lost: 0, walkGap: 0, walks: 0, jerk: 0 };
  const was = new Map<Agent, { suck: boolean; play: boolean; air: boolean; x: number; z: number }>();
  const run = (p: PlayerInfo, s: number): void => {
    for (let t = 0; t < s; t += DT) {
      live(g, DT, p, world, rand);
      if ((mother.low ?? 0) > 0.9) seen.motherLies += DT;
      for (const a of g.members) if (a.mother) {
        const d = Math.hypot(a.x - mother.x, a.z - mother.z), suck = a.habit?.what === 'suck', play = !!a.play, air = a.air !== undefined, w = was.get(a);
        seen.seconds += DT; if (d < 6) seen.near += DT; if (d > 14) seen.lost += DT; seen.far = Math.max(seen.far, d);
        if (suck) seen.sucks += DT; if (play) seen.plays += DT; if ((a.low ?? 0) > 0.9) seen.lies += DT;
        if (Math.hypot(mother.vx, mother.vz) > 0.8 && g.state === 'walk') { seen.walks += DT; seen.walkGap += d * DT; }
        if (w) { if (suck && !w.suck) seen.meals++; if (play && !w.play) seen.games++; if (air && !w.air) seen.leaps++; seen.jerk = Math.max(seen.jerk, Math.hypot(a.x - w.x, a.z - w.z) / DT); }
        was.set(a, { suck, play, air, x: a.x, z: a.z });
      }
    }
  };
  run({ x: 300, y: 14, z: 300, speed: 0 }, minutes * 60);
  return { seen, g, run };
};

describe('the young', () => {
  const all: { kind: string; f: ReturnType<typeof family> }[] = [];
  beforeAll(() => {
    for (let seed = 1; seed <= 4; seed++) { all.push({ kind: 'deer', f: family('deer', 2, 1, seed) }); all.push({ kind: 'boar', f: family('boar', 1, 4, seed) }); }
    if (process.env.TABLE) for (const { kind, f: { seen: s } } of all) console.log(kind, JSON.stringify(Object.fromEntries(Object.entries({ ...s, walkGap: s.walkGap / (s.walks || 1) }).map(([k, v]) => [k, +v.toFixed(2)]))));
  }, 120000);

  it('keep by their mother, and never lose her', () => {
    for (const { kind, f } of all) { expect(f.seen.walkGap / f.seen.walks, kind).toBeLessThan(6); expect(f.seen.jerk, kind).toBeLessThan(6.5); expect(f.seen.near / f.seen.seconds, kind).toBeGreaterThan(0.88); }
    // Now and then one is cut off by the lake for a while: over all the woods, not in each.
    for (const kind of ['deer', 'boar']) { const of = all.filter((a) => a.kind === kind).map((a) => a.f.seen); expect(of.reduce((n, s) => n + s.lost, 0) / of.reduce((n, s) => n + s.seconds, 0), kind).toBeLessThan(0.04); }
  });
  it('drink from her, play and jump', () => {
    for (const kind of ['deer', 'boar']) {
      const of = all.filter((a) => a.kind === kind).map((a) => a.f.seen), sum = (k: keyof Seen) => of.reduce((n, s) => n + s[k], 0), seconds = sum('seconds');
      expect(sum('meals'), kind).toBeGreaterThan(8);
      expect(sum('games'), kind).toBeGreaterThan(8);
      expect(sum('leaps'), kind).toBeGreaterThan(5);
      expect(sum('sucks') / seconds, kind).toBeLessThan(0.25);
      expect(sum('plays') / seconds, kind).toBeLessThan(0.3);
    }
  });
  it('run with the others when somebody comes, and drop what they were at', () => {
    for (const { kind, f: { g, run } } of all) {
      const [m] = g.members;
      run({ x: m.x + 7, y: m.y, z: m.z, speed: 7 }, 5);
      for (const a of g.members) if (a.mother) { expect(a.suck ?? a.play, kind).toBeUndefined(); expect(hasFamily(a, g)).toBe(true); }
      expect(hasFamily(m, g)).toBe(true);
      expect(g.first?.mother, `${kind}: a grown one says it`).toBeUndefined();
    }
  });
  it('on the way she stops for one that has fallen behind, head up, and does not stand there as if she walked', () => {
    const { world } = makeWood(3, 300), rand = mulberry32(5), at = (x: number, z: number, more: Partial<Agent> = {}): Agent => Object.assign(makeAgent(x, world.groundAt(x, z), z, 0, rand), more);
    const mother = at(0, 0, { species: 'boar' }), child = at(-10.5, 0, { species: 'piglet', mother });
    const g: Group = { kind: 'boar', state: 'walk', timer: 60, tx: 40, ty: 0, tz: 0, members: [mother, child] };
    let waits = 0;
    for (let t = 0; t < 12; t += DT) {
      updateBoars(g, DT, { x: 300, y: 14, z: 300, speed: 0 }, world, rand);
      if (g.state !== 'walk' || !mother.waited) continue;
      waits += DT; expect(mother.acts).toBe('alert'); expect(mother.gaze).toBeTruthy();
    }
    expect(waits).toBeGreaterThan(0.5);
  });

  it.each([['deer', 'doe', ['doe', 'fawn'], 95], ['boar', 'boar', ['piglet', 'piglet', 'piglet'], 73], ['boar', 'boar', ['piglet', 'piglet', 'piglet'], 103], ['boar', 'boar', ['piglet', 'piglet', 'piglet'], 140]] as const)('%s: a child walks after its mother in one go, not in fits and starts (wood %#)', (kind, first, rest, seed) => {
    const dt = 1 / 60, who = [first, ...rest], { world } = makeWood(seed, 60), rand = mulberry32(seed * 13 + who.length);
    const at = (x: number, z: number, species: string): Agent => Object.assign(makeAgent(x, world.groundAt(x, z), z, rand() * 6, rand), { species });
    const g: Group = { kind, state: 'graze', timer: 2 + rand() * 6, tx: 0, ty: 0, tz: 0, members: who.map((w, i) => at(i * 1.7, (i % 2) * 1.8, w)) };
    const young = g.members.filter((m) => m.species === 'fawn' || m.species === 'piglet'), last = new Map<Agent, string>(), turns = new Map(young.map((m) => [m, [] as number[]]));
    for (const m of young) Object.assign(m, { mother: g.members[0], playful: 1, hungry: 11 });
    let most = 0;
    for (let t = 0; t < 31; t += dt) {
      (kind === 'boar' ? updateBoars : updateDeer)(g, dt, { x: 0, y: 0, z: -26, speed: 0 }, world, rand);
      for (const m of young) { const does = m.acts ?? g.state, at = turns.get(m)!; if (last.has(m) && last.get(m) !== does) at.push(t); last.set(m, does); while (at.length && t - at[0] >= 1) at.shift(); most = Math.max(most, at.length); }
    }
    expect(most).toBeLessThan(5);
  });

  it('split by a river: she still fears whoever comes, and has her child again once nobody looks', () => {
    // A river 8 m wide along z.
    const world: WildlifeWorld = { groundAt: (x) => (Math.abs(x) < 4 ? 2 : 10), waterAt: (x) => (Math.abs(x) < 4 ? 4.5 : null), habitat: () => 1 };
    for (let seed = 1; seed <= 12; seed++) {
      const rand = mulberry32(seed), mother = Object.assign(makeAgent(12, 10, 0, 0, rand), { species: 'doe' }), child = Object.assign(makeAgent(-9, 10, 0, 0, rand), { species: 'fawn', mother });
      const g: Group = { kind: 'deer', state: 'graze', timer: 3, tx: 12, ty: 10, tz: 0, members: [mother, child] }, p: PlayerInfo = { x: 50, y: 10, z: 0, speed: 0 };
      let ran = Infinity;
      for (let t = 0; t < 40 && ran === Infinity; t += DT) { const d = Math.hypot(mother.x - p.x, mother.z - p.z); p.speed = 2; p.x += ((mother.x - p.x) / d) * 2 * DT; p.z += ((mother.z - p.z) / d) * 2 * DT; updateDeer(g, DT, p, world, rand); if (g.state === 'flee') ran = d; }
      expect(ran, `seed ${seed}`).toBeGreaterThan(9);
      expect(ran, `seed ${seed}`).toBeLessThan(40);
      let was = { x: child.x, z: child.z }, put = Infinity;
      // Within sight nobody is put anywhere.
      const near = { x: mother.x + 58, y: 10, z: mother.z, speed: 0 };
      for (let t = 0; t < 80; t += DT) { updateDeer(g, DT, near, world, rand); expect(Math.hypot(child.x - was.x, child.z - was.z), `seed ${seed}`).toBeLessThan(2); was = { x: child.x, z: child.z }; }
      for (let t = 0; t < 120; t += DT) { updateDeer(g, DT, { x: 400, y: 10, z: 0, speed: 0 }, world, rand); if (Math.hypot(child.x - was.x, child.z - was.z) > 2) put = Math.hypot(child.x - mother.x, child.z - mother.z); was = { x: child.x, z: child.z }; }
      expect(put, `seed ${seed}: beside her, not in her`).toBeGreaterThan(1);
      expect(Math.hypot(mother.x - child.x, mother.z - child.z), `seed ${seed}`).toBeLessThan(14);
    }
  });
  it('a doe alone with her fawn lies down, and it with her', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rand = mulberry32(seed), mother = makeAgent(0, 10, 0, 0, rand), child = Object.assign(makeAgent(1, 10, 1, 0, rand), { mother }), g = { kind: 'deer', state: 'lie', timer: 9, tx: 0, ty: 0, tz: 0, members: [mother, child] } as Group;
      settle(g, rand);
      expect([mother.lies, child.lies]).toEqual([true, true]);
    }
  });
});
