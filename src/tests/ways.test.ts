import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAMP } from '@features/creatures/body/doings';
import { spreadAlarm } from '@features/creatures/wildlife/needs';
import type { Solid } from '@features/creatures/wildlife/going';
import { MOVERS } from '@features/creatures/wildlife/going';
import { runTo, takeNotice, WAYS } from '@features/creatures/wildlife/ways';
import { makeAgent, takeFlight, TUNING, updateBirds, updateBoars, updateDeer, updateHares, type Group, type GroupKind, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const DT = 1 / 30;
const far: PlayerInfo = { x: 400, y: 10, z: 400, speed: 0 };
const flat = (more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 }, ...more });
const group = (kind: GroupKind, n: number, rand: () => number, more: Partial<Group> = {}): Group => ({
  kind, state: 'graze', timer: 20, tx: 0, ty: 10, tz: 0, fed: 0, tires: 1e9, needs: { thirst: 0, aim: 'eat' },
  members: Array.from({ length: n }, (_, i) => makeAgent((i % 2) * 2.2, 10, Math.floor(i / 2) * 2.2, 0, rand)), ...more,
});
const live = { deer: updateDeer, boar: updateBoars, hare: updateHares, bird: updateBirds } as const;
/** Lets them live for so many seconds; `each` looks on. */
const pass = (g: Group, seconds: number, player: PlayerInfo, world: WildlifeWorld, rand: () => number, each?: (t: number) => void): void => {
  for (let i = 0; i < seconds / DT; i++) { live[g.kind as keyof typeof live](g, DT, player, world, rand); each?.(i * DT); }
};
const speed = (a: { vx: number; vz: number }) => Math.hypot(a.vx, a.vz);
const off = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('the table', () => {
  it('has an entry for every kind, and every kind that walks watches out for itself in some way', () => {
    // The kinds as the population knows them (its module cannot be loaded without a browser).
    const kinds = [...readFileSync('src/features/creatures/wildlife/WildlifeManager.tsx', 'utf8').split('const KINDS')[1].split('\n};')[0].matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
    expect(kinds.length).toBeGreaterThan(7);
    for (const k of kinds) expect(WAYS, k).toHaveProperty(k);
    for (const k of kinds) if (k in MOVERS && k !== 'fish') expect(WAYS[k as GroupKind].lies && WAYS[k as GroupKind].small, k).toBeTruthy();
  });
  it('asks no body for a habit it cannot show', () => {
    const body = readFileSync('src/features/creatures/body/manner.ts', 'utf8');
    for (const w of Object.values(WAYS)) for (const what of Object.keys(w.small ?? {})) expect(body, what).toContain(`case '${what}':`);
  });
});

describe('1: heads go up one at a time', () => {
  it('never all of them, seldom none, and each for a few seconds', () => {
    for (const n of [3, 5]) {
      const rand = mulberry32(n), g = group('deer', n, rand, { timer: 1e9 }), ups = new Array(n + 1).fill(0), spells: number[] = [], since = new Array(n).fill(0);
      pass(g, 240, far, flat(), rand, () => {
        const up = g.members.filter((a, i) => { const u = a.watch! < 0; if (u) since[i] += DT; else if (since[i]) { spells.push(since[i]); since[i] = 0; } return u; }).length;
        ups[up]++;
      });
      const share = ups.map((u) => u / (240 / DT));
      expect(share[n]).toBe(0);
      expect(1 - share[0]).toBeGreaterThan(0.3); // somebody keeps watch a good part of the time
      expect(share[0]).toBeGreaterThan(0.05);
      expect(spells.length).toBeGreaterThan(n * 8);
      for (const s of spells) { expect(s).toBeGreaterThan(1.9); expect(s).toBeLessThan(5.2); }
    }
  });
  it('one alone looks up more, a wood hides it, and a fright makes it jumpy', () => {
    const looks = (n: number, more: Partial<Group>, w: Partial<WildlifeWorld> = {}): number => {
      const rand = mulberry32(9), g = group('deer', n, rand, { timer: 1e9, ...more });
      let count = 0, was = false;
      pass(g, 400, far, flat(w), rand, () => { const u = g.members[0].watch! < 0; if (u && !was) count++; was = u; if (more.jumpy) g.jumpy = 20; });
      return count;
    };
    const usual = looks(2, {});
    expect(looks(1, {})).toBeGreaterThan(usual * 1.2);
    expect(looks(2, {}, { wooded: () => 0.9 })).toBeLessThan(usual * 0.75);
    expect(looks(2, { jumpy: 20 })).toBeGreaterThan(usual * 1.4);
  });
});

describe('2: alarm goes from one to the next', () => {
  it('the nearest knows first, the others within a second; and they run in that order', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const rand = mulberry32(seed), g = group('deer', 4, rand), from = { x: -6, y: 10, z: 0, speed: 0 };
      for (const a of g.members) a.watch = 5;
      const first = takeNotice(g, from, rand);
      expect(first).toBe(g.members[0]);
      for (const a of g.members) if (a !== first) { expect(a.lag).toBeGreaterThan(0.15); expect(a.lag).toBeLessThan(1); }
      const herd = group('deer', 4, rand), begun = new Map<number, number>();
      pass(herd, 2.5, { ...from, x: -9 }, flat(), rand, (t) => herd.members.forEach((a, i) => { if (!begun.has(i) && speed(a) > 1) begun.set(i, t); }));
      expect(begun.size).toBe(4);
      expect(new Set(begun.values()).size).toBeGreaterThan(2);
      expect(Math.max(...begun.values()) - Math.min(...begun.values())).toBeGreaterThan(0.15);
    }
  });
  it('who has not noticed goes on feeding', () => {
    const rand = mulberry32(3), g = group('deer', 3, rand);
    g.members.forEach((a) => { a.head = 1; a.watch = 9; a.lag = 0; });
    pass(g, DT, { x: 22, y: 10, z: 0, speed: 1 }, flat(), rand);
    expect(g.state).toBe('alert');
    const late = g.members.filter((a) => a.lag! > 0);
    expect(late).toHaveLength(2);
    for (const a of late) { expect(a.acts).toBe('graze'); expect(a.head).toBe(1); }
  });
  it('and over to other herds, later the further off, who look to where it came from', () => {
    const rand = mulberry32(4), a = group('deer', 1, rand), b = group('boar', 2, rand);
    b.members.forEach((m) => { m.x += 30; });
    a.alarm = true;
    spreadAlarm([a, b], rand);
    expect(b.state).toBe('alert');
    expect(Math.min(...b.members.map((m) => m.lag!))).toBeGreaterThan(0.8);
    expect(b.source).toMatchObject({ x: a.members[0].x, z: a.members[0].z });
  });
});

describe('3: having run, they stop, turn side on and look back', () => {
  for (const kind of ['deer', 'hare'] as const) it(kind, () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rand = mulberry32(seed), g = group(kind, 2, rand), you = { x: -3, y: 10, z: 0, speed: 0 };
      let looks = 0, was = g.state, ran = false, trot = 0;
      pass(g, 60, you, flat(), rand, () => {
        if (g.state === 'lookBack' && was !== 'lookBack') looks++;
        if (g.state === 'flee') { ran = true; if (g.pace) trot = Math.max(trot, ...g.members.map(speed)); }
        if (g.state === 'lookBack' && g.back! > 2.6) for (const a of g.members) {
          expect(speed(a)).toBeLessThan(0.2);
          const side = off(a.yaw, Math.atan2(you.x - a.x, you.z - a.z));
          expect(side).toBeGreaterThan(1.1); expect(side).toBeLessThan(2.05);
          expect(a.gaze).toMatchObject({ x: you.x, z: you.z });
        }
        was = g.state;
      });
      expect(ran).toBe(true);
      expect(looks).toBeGreaterThan(0); expect(looks).toBeLessThan(5);
      expect(trot).toBeLessThan(4.3);
      expect(g.state).not.toBe('flee');
    }
  });
});

describe('4: flight has a goal', () => {
  it('deer to the wood, hares to the open, the fox to its edge', () => {
    // A wood on one side, meadow on the other, its edge between.
    const w = flat({ wooded: (x) => Math.max(0, Math.min(1, (x + 8) / 20)) }), you = { x: 0, z: -12 };
    const mean = (kind: GroupKind): number => { let sum = 0; for (let s = 1; s <= 20; s++) { const to = runTo(group(kind, 1, mulberry32(s)), 0, 0, you, w, mulberry32(s))!; sum += Math.sin(to.way) * to.far; } return sum / 20; };
    expect(mean('deer')).toBeGreaterThan(12);
    expect(mean('hare')).toBeLessThan(-8);
    expect(Math.abs(mean('fox'))).toBeLessThan(12);
  });
  it('not over water nor up a wall, and away from you; or it says there is none', () => {
    const rand = mulberry32(2), g = group('deer', 1, rand);
    const lake = flat({ waterAt: (x) => (x > 15 ? 4.5 : null), groundAt: (x) => 10 + Math.max(0, -x - 12) * 3 });
    for (let i = 0; i < 30; i++) { const to = runTo(g, 0, 0, { x: 0, z: -12 }, lake, rand); if (to) { const x = Math.sin(to.way) * to.far; expect(x).toBeLessThan(15); expect(x).toBeGreaterThan(-16); expect(Math.cos(to.way)).toBeGreaterThan(-0.3); } }
    expect(runTo(g, 0, 0, { x: 0, z: -12 }, flat({ waterAt: (x, z) => (Math.hypot(x, z) > 9 ? 4.5 : null) }), rand)).toBeNull();
  });
  it('is chosen once, and costs no more than a look round', () => {
    let asked = 0;
    const count = flat({ groundAt: () => { asked++; return 10; }, waterAt: () => { asked++; return null; } }), rand = mulberry32(5), g = group('deer', 3, rand);
    runTo(g, 0, 0, { x: 0, z: -12 }, count, rand);
    expect(asked).toBeLessThan(110);
    takeFlight(g, { x: -9, y: 10, z: 0 }, rand, flat());
    const { tx, tz } = g;
    pass(g, 2.5, { x: -9, y: 10, z: 0, speed: 0 }, flat(), rand);
    expect([g.tx, g.tz]).toEqual([tx, tz]);
  });
});

describe('5: one leads, the others follow late', () => {
  it('it looks the way it will go, and they set off one after the other, in a loose file', () => {
    for (const kind of ['deer', 'boar'] as const) for (let seed = 1; seed <= 5; seed++) {
      const rand = mulberry32(seed), g = group(kind, 4, rand, { timer: 0.1 }), set = new Map<number, number>();
      let walking = 0, spread = 0;
      pass(g, 40, far, flat(), rand, (t) => {
        if (g.state !== 'walk') return;
        walking ||= t;
        g.members.forEach((a, i) => { if (!set.has(i) && a.acts === undefined && speed(a) > 0.4) set.set(i, t - walking); });
        spread = Math.max(spread, Math.hypot(g.members[3].x - g.members[0].x, g.members[3].z - g.members[0].z));
      });
      const at = [0, 1, 2, 3].map((i) => set.get(i) ?? Infinity);
      expect(at[0]).toBeGreaterThan(0.9); expect(at[0]).toBeLessThan(3);
      expect(at[1]).toBeGreaterThan(at[0] + 0.8);
      expect(at[2]).toBeGreaterThan(at[1] + 0.8);
      expect(spread).toBeGreaterThan(3); expect(spread).toBeLessThan(22);
      // And where it stops they come up and feed.
      pass(g, 30, far, flat(), rand);
      for (const a of g.members) expect(Math.hypot(a.x - g.members[0].x, a.z - g.members[0].z)).toBeLessThan(14);
    }
  });
});

describe('6: they lie down', () => {
  it('when they have fed, never all of a herd, looking every way; and get up in time and stretch', () => {
    const rand = mulberry32(8), g = group('deer', 4, rand, { fed: 100, tires: 101, timer: 1e3 });
    const w = flat();
    pass(g, 20, far, w, rand);
    expect(g.state).toBe('lie');
    const lie = g.members.filter((a) => a.down === 1);
    expect(lie).toHaveLength(3);
    for (const a of lie) for (const b of lie) if (a !== b) expect(off(a.yaw, b.yaw)).toBeGreaterThan(0.5);
    expect(g.members.find((a) => a.down !== 1)!.acts).toBe('graze');
    let stretched = 0;
    pass(g, 140, far, w, rand, () => { if (g.members.some((a) => a.habit?.what === 'stretch')) stretched += DT; for (const a of g.members) if (a.low) expect(speed(a)).toBeLessThan(0.05); });
    expect(g.state).not.toBe('lie');
    expect(stretched).toBeGreaterThan(2);
  });
  it('lying they let you come nearer, and are up and away in half a second', () => {
    const rand = mulberry32(6), g = group('deer', 2, rand, { fed: 100, tires: 101, timer: 1e3 });
    pass(g, 25, far, flat(), rand);
    const a = g.members.find((o) => o.low === 1)!;
    pass(g, 0.5, { x: a.x + TUNING.deer.alertDist * 0.8, y: 10, z: a.z, speed: 0 }, flat(), rand);
    expect(g.state).toBe('lie');
    let up = 0;
    pass(g, 3, { x: a.x + 5, y: 10, z: a.z, speed: 3 }, flat(), rand, (t) => { if (!up && speed(a) > 2) up = t; });
    expect(up).toBeGreaterThan(0.25); expect(up).toBeLessThan(1.8);
  });
  it('under the trees in the rain, some lie, some stand', () => {
    const rand = mulberry32(7), g = group('deer', 4, rand, { timer: 0.1 }), wet = flat({ cover: () => ({ x: 12, z: 3 }), conditions: { daylight: 1, rain: 1 } });
    pass(g, 70, far, wet, rand);
    expect(g.state).toBe('rest');
    const down = g.members.filter((a) => a.down === 1).length;
    expect(down).toBeGreaterThan(0); expect(down).toBeLessThan(4);
  });
});

describe('7, 8: the hare', () => {
  it('presses flat before a walker, and bursts away from under their feet', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rand = mulberry32(seed), g = group('hare', 1, rand), you = { x: 20, y: 10, z: 0, speed: 1.4 };
      const [a] = g.members;
      let pressed = 0, burst = 0, top = 0, after = 0;
      pass(g, 16, you, flat({ conditions: undefined }), rand, () => {
        const d = Math.hypot(you.x - a.x, you.z - a.z);
        if (!burst) { you.x += (a.x - you.x) / d * 1.4 * DT; you.z += (a.z - you.z) / d * 1.4 * DT; }
        if (g.state === 'press') { pressed += DT; if (a.lag === 0) expect(a.down).toBe(1); expect(d).toBeLessThan(TUNING.hare.alertDist * 1.3); }
        if (g.state === 'flee' && !burst) burst = d;
        if (burst) { after += DT; if (after < 0.6) top = Math.max(top, speed(a)); }
      });
      expect(pressed, `seed ${seed}`).toBeGreaterThan(3);
      expect(burst).toBeGreaterThan(2.8); expect(burst).toBeLessThan(5.1);
      expect(top).toBeGreaterThan(5);
    }
  });
  it('a runner puts it up from further off', () => {
    const rand = mulberry32(2), g = group('hare', 1, rand);
    pass(g, DT * 2, { x: 6, y: 10, z: 0, speed: 8 }, flat(), rand);
    expect(g.state).toBe('flee');
  });
  it('shows itself to a fox that does not run, moves off when that comes on, and runs when it runs', () => {
    const rand = mulberry32(3), g = group('hare', 1, rand), fox: PlayerInfo = { x: 30, y: 10, z: 0, speed: 2, beast: true };
    pass(g, 60, fox, flat(), rand, () => { if (g.state === 'stand') g.timer = 6; });
    expect(g.state).toBe('stand');
    const [a] = g.members;
    expect(a.stand).toBe(1);
    expect(off(a.yaw, Math.atan2(30 - a.x, -a.z))).toBeLessThan(0.3);
    fox.x = a.x + 15; fox.z = a.z;
    let quick = 0;
    pass(g, 1.5, fox, flat(), rand, () => { quick = Math.max(quick, speed(a)); });
    expect(g.state).toBe('walk'); expect(quick).toBeGreaterThan(3); expect(quick).toBeLessThan(4.6);
    fox.speed = 9;
    pass(g, DT * 2, fox, flat(), rand);
    expect(g.state).toBe('flee');
  });
  it('by day most are met lying in the long grass', () => {
    let lie = 0;
    for (let seed = 1; seed <= 60; seed++) { const rand = mulberry32(seed), g = group('hare', 1, rand, { fed: undefined, tires: undefined }); pass(g, DT, far, flat(), rand); if (g.state === 'lie') lie++; }
    expect(lie / 60).toBeGreaterThan(0.65); expect(lie / 60).toBeLessThan(0.95);
  });
});

describe('9, 13: what they say', () => {
  const heard = (g: Group, seconds: number, you: PlayerInfo, rand: () => number): { said: string[]; stamps: number } => {
    const said: string[] = [];
    let stamps = 0;
    const was = new Map(g.members.map((a) => [a, false]));
    pass(g, seconds, you, flat({ voice: (what) => { said.push(what); } }), rand, () => { for (const a of g.members) { const on = a.stamp !== undefined && a.stamp > STAMP.strikes; if (on && !was.get(a)) { stamps++; expect(a).toBe(g.first); } was.set(a, on); } });
    return { said, stamps };
  };
  it('the deer that saw you stamps one to three times, one in three barks; nobody does for somebody who stands', () => {
    let barks = 0, all = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rand = mulberry32(seed), { said, stamps } = heard(group('deer', 3, rand), 4, { x: 21, y: 10, z: 0, speed: 1 }, rand);
      expect(stamps).toBeGreaterThan(0); expect(stamps).toBeLessThan(4);
      if (said.length) barks++;
      all++;
    }
    expect(barks / all).toBeGreaterThan(0.15); expect(barks / all).toBeLessThan(0.5);
    const rand = mulberry32(1);
    expect(heard(group('deer', 3, rand), 4, { x: 21, y: 10, z: 0, speed: 0 }, rand)).toEqual({ said: [], stamps: 0 });
  });
  it('a boar huffs before it comes at you', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rand = mulberry32(seed), g = group('boar', 2, rand), { said } = heard(g, DT * 2, { x: 6, y: 10, z: 0, speed: 1 }, rand);
      if (g.state === 'charge') expect(said).toEqual(['huff']);
    }
  });
  it('a small bird warns once, and is off before the rest', () => {
    const rand = mulberry32(4), g = group('bird', 5, rand, { state: 'ground', timer: 30 }), said: string[] = [], up = new Map<number, number>();
    g.members.forEach((a) => { a.sat = true; });
    const w = flat({ voice: (what) => { said.push(what); }, cover: (x, z) => ({ x: x + 3, z: z + 3 }) });
    let pecks = 0, looks = 0;
    pass(g, 20, far, w, rand, () => { for (const a of g.members) if (a.vy === 0) { if (a.head > 0.5) pecks++; else looks++; } });
    expect(pecks).toBeGreaterThan(looks * 0.6); expect(looks).toBeGreaterThan(pecks * 0.2);
    pass(g, 1.2, { x: 6, y: 10, z: 0, speed: 1 }, w, rand, (t) => g.members.forEach((a, i) => { if (!up.has(i) && a.vy > 1.5) up.set(i, t); }));
    expect(said).toEqual(['seep']);
    const [first, second] = [...up.values()].sort((a, b) => a - b);
    expect(up.size).toBe(5); expect(second - first).toBeGreaterThan(0.1);
  });
});

describe('14: small habits', () => {
  it('one every quarter to half a minute, never one that is frightened', () => {
    const rand = mulberry32(12), g = group('deer', 3, rand, { timer: 1e9 }), what = new Map<string, number>();
    const busy = new Array(3).fill(false);
    let n = 0;
    pass(g, 600, far, flat(), rand, () => g.members.forEach((a, i) => { if (a.habit && !busy[i]) { n++; what.set(a.habit.what, (what.get(a.habit.what) ?? 0) + 1); expect(speed(a)).toBeLessThan(0.3); } busy[i] = !!a.habit; }));
    expect(n / 3).toBeGreaterThan(12); expect(n / 3).toBeLessThan(40);
    expect([...what.keys()].sort()).toEqual(expect.arrayContaining(['groom', 'scratch', 'shake']));
    g.members[0].habit = { what: 'scratch', t: 0 };
    pass(g, 1.5, { x: 20, y: 10, z: 0, speed: 1 }, flat(), rand);
    expect(g.members[0].habit).toBeUndefined();
  });
  it('a boar goes to a trunk and rubs itself along it', () => {
    const tree: Solid = { ax: 5, az: 3, bx: 5, bz: 3, r: 0.35, low: 9, top: 18, crown: { r: 2, low: 14, top: 20 } };
    const w = flat({ solids: (_x, _z, _r, out) => { out.length = 0; out.push(tree); return out; } });
    let rubbed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rand = mulberry32(seed), g = group('boar', 1, rand, { timer: 1e9 });
      pass(g, 200, far, w, rand, () => { const [a] = g.members; if (a.habit?.what === 'rub') { rubbed += DT; const d = Math.hypot(a.x - 5, a.z - 3); expect(d).toBeLessThan(1); expect(d).toBeGreaterThan(0.5); } });
    }
    expect(rubbed).toBeGreaterThan(5);
  });
  it('wet, it shakes itself when the rain is over', () => {
    const rand = mulberry32(5), g = group('deer', 1, rand, { timer: 1e9 }), w = flat();
    w.conditions!.rain = 0.25;
    pass(g, 5, far, w, rand);
    g.members[0].small = 30; g.members[0].habit = undefined;
    w.conditions!.rain = 0;
    let shook = false;
    pass(g, 2, far, w, rand, () => { shook ||= g.members[0].habit?.what === 'shake'; });
    expect(shook).toBe(true);
  });
});
