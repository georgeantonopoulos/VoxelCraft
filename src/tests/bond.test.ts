import { describe, expect, it } from 'vitest';
import { ItemType } from '@/types';
import { chases, type Toy, BOND, TRUST, callOut, farOff, hearsFriend, isFriend, isTame, nameFor, shows, stroke, updateBond, whoComes, type Company, type Tame } from '@features/creatures/wildlife/bond';
import { makeAgent, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

const flat: WildlifeWorld = { groundAt: () => 10, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 } };
const KINDS = Object.keys(TRUST) as Tame[];
const herd = (kind: Tame, x: number, n: number, rand: () => number): Group => ({ kind, state: 'graze', timer: 5, tx: x, ty: 10, tz: 0, members: Array.from({ length: n }, (_, i) => makeAgent(x + i * 2, 10, i, 0, rand)) });

/** Somebody with food in the hand; `run` lets time pass and says how it went. */
const meeting = (kind: Tame, x: number, n = 2, seed = 5, world: WildlifeWorld = flat) => {
  const rand = mulberry32(seed), groups = [herd(kind, x, n, rand)], eaten: string[] = [], news: string[] = [];
  const c: Company = { player: { x: 0, y: world.groundAt(0, 0), z: 0, speed: 0 }, hand: TRUST[kind].likes[0], still: 5, takes: () => { eaten.push(kind); return true; } };
  const step = 1 / 30;
  let nearest = 99;
  const run = (seconds: number, each?: (g: Group) => void) => {
    for (let t = 0; t < seconds; t += step) {
      if (!groups.some((g) => g.bond && g.bond.mood !== 'about')) { const w = whoComes(groups, c, world); if (w) { const g = callOut(w.g, w.a, 'a'); if (!groups.includes(g)) groups.push(g); } }
      if (world !== flat) c.player.y = world.groundAt(c.player.x, c.player.z);
      c.still = (c.player.speed ?? 0) < BOND.quiet ? c.still + step : 0;
      for (const g of [...groups]) if (g.bond) {
        updateBond(g, step, c, world, rand, groups);
        if (g.bond?.news) { news.push(g.bond.news); if (g.bond.news === 'friend') { g.bond.name = nameFor(0.3, []); } g.bond.news = undefined; }
        if (g.members[0]) { if (g.bond?.mood !== 'about') nearest = Math.min(nearest, Math.hypot(g.members[0].x - c.player.x, g.members[0].z - c.player.z)); }
        if (g.bond) each?.(g);
      }
      for (let i = groups.length - 1; i >= 0; i--) if (!groups[i].members.length) groups.splice(i, 1);
    }
  };
  return { c, groups, eaten, news, run, nearest: () => nearest, bonded: () => groups.find((g) => g.bond) };
};

describe('an animal and somebody with food in a quiet hand', () => {
  for (const kind of KINDS) it(`a ${kind} comes, eats, and is a friend in the end`, () => {
    for (const seed of [1, 22, 333]) {
      const m = meeting(kind, TRUST[kind].notices * 0.8, 3, seed);
      m.run(60);
      expect(m.eaten.length, 'it dares within a minute').toBeGreaterThan(0);
      for (let i = 0; i < 40 && !m.news.includes('friend'); i++) m.run(4);
      expect(m.news).toContain('friend');
      expect(m.bonded()!.bond!.meals, 'as many meals as it takes').toBe(TRUST[kind].meals);
      expect(m.nearest(), 'never into the player').toBeGreaterThan(TRUST[kind].reach - 0.35);
      expect(m.groups.reduce((n, g) => n + g.members.length, 0), 'nobody lost').toBe(3);
    }
  });
  it('comes in steps, with looks between them, not straight up', () => {
    const m = meeting('deer', 20), moods: string[] = [];
    m.run(60, (g) => { if (m.eaten.length === 0 && moods.at(-1) !== g.bond!.mood) moods.push(g.bond!.mood); });
    expect(moods.filter((s) => s === 'thinks').length).toBeGreaterThan(2);
  });
  it('nobody comes to an empty hand, to food it does not like, or to somebody who walks about', () => {
    for (const change of [{ hand: null }, { hand: ItemType.ROAST }, { still: 0 }]) {
      const m = meeting('deer', 15);
      Object.assign(m.c, change);
      if ('still' in change) m.c.player.speed = 3;
      m.run(20);
      expect(m.bonded()).toBeUndefined();
    }
  });
  it('a stranger runs from one who runs, and goes back to its herd when the food is put away', () => {
    const m = meeting('deer', 18);
    m.run(6); expect(m.bonded()).toBeDefined();
    m.c.hand = null; m.run(12);
    expect(m.bonded()).toBeUndefined(); expect(m.groups.length).toBe(1); expect(m.groups[0].members.length).toBe(2);
    const n = meeting('deer', 11);
    n.run(4); n.c.player.speed = 8; n.run(0.2);
    expect(n.bonded()).toBeUndefined(); expect(n.groups.some((g) => g.state === 'flee')).toBe(true);
  });
  it('a quick step near it makes it start back, and it comes again', () => {
    const m = meeting('deer', 12, 1);
    while (Math.hypot(m.groups[0].members[0].x, m.groups[0].members[0].z) > 5) m.run(0.5);
    m.c.player.speed = 4; m.run(0.4); m.c.player.speed = 0;
    expect(m.bonded()!.bond!.mood).toBe('starts');
    m.run(1.5); expect(Math.hypot(m.bonded()!.members[0].x, m.bonded()!.members[0].z)).toBeGreaterThan(5.5);
    m.run(70); expect(m.eaten.length).toBeGreaterThan(0);
  });
  it('takes nothing through a floor: somebody a storey higher keeps the food', () => {
    const m = meeting('deer', 12, 1); m.c.player.y = 13;
    m.run(60); expect(m.eaten.length).toBe(0);
  });
});

describe('a friend', () => {
  const friend = (kind: Tame, world?: WildlifeWorld) => { const m = meeting(kind, 10, 1, 7, world); m.run(170); expect(isFriend(m.bonded()!.bond)).toBe(true); m.c.hand = null; return m; };
  const off = (m: ReturnType<typeof meeting>) => { const [a] = m.bonded()!.members; return Math.hypot(a.x - m.c.player.x, a.z - m.c.player.z); };
  for (const kind of KINDS) it(`a ${kind} comes along when stroked, and stays when stroked again`, () => {
    const m = friend(kind), g = m.bonded()!;
    expect(stroke(g)).toBe(true); expect(g.bond!.follows).toBe(true);
    m.run(4);
    m.c.player.speed = 4.5;
    let furthest = 0;
    m.run(40, () => { m.c.player.x += 4.5 / 30; furthest = Math.max(furthest, off(m)); });
    expect(furthest, 'keeps up with a walk').toBeLessThan(TRUST[kind].far + 9);
    m.c.player.speed = 0; m.run(12);
    expect(off(m)).toBeLessThan(TRUST[kind].far + 1);
    expect(off(m)).toBeGreaterThan(0.6);
    stroke(g); m.run(4); const { x, z } = g.members[0];
    m.c.player.x += 60; m.run(30);
    expect(Math.hypot(g.members[0].x - x, g.members[0].z - z)).toBeLessThan(13);
  });
  it('one that comes along still does after food was held out and put away', () => {
    const m = friend('deer'), g = m.bonded()!;
    stroke(g); m.run(4); m.c.hand = ItemType.BERRIES; m.run(1); g.bond!.mood = 'thinks'; m.c.hand = null; m.run(5);
    expect(g.bond!.mood).toBe('along');
    m.c.player.speed = 4; m.run(15, () => { m.c.player.x += 4 / 30; }); expect(off(m)).toBeLessThan(14);
  });
  it('does not leave the one it carries for a whistle', () => {
    const g = friend('deer').bonded()!; g.bond!.mood = 'ridden'; expect(hearsFriend(g, { x: 0, z: 0 })).toBe(false); expect(g.bond!.mood).toBe('ridden');
  });
  it('forgets the turn it was in when somebody gets on: it does not lean and look aside all the way', () => {
    const m = friend('deer'), g = m.bonded()!, [d] = g.members;
    d.turnRate = 1.8; g.bond!.mood = 'ridden';
    m.c.ridden = { x: d.x, y: d.y, z: d.z, yaw: 0.4, vx: 0, vy: 0, vz: 0, air: 0 };
    m.run(0.2);
    expect(d.turnRate).toBeUndefined(); expect(d.yaw).toBe(0.4);
  });
  it('comes to the whistle from far', () => {
    const m = friend('fox');
    m.c.player.x += 90;
    expect(hearsFriend(m.bonded()!, m.c.player)).toBe(true);
    m.run(25); expect(off(m)).toBeLessThan(7);
    m.c.player.x += BOND.hears + 30;
    expect(hearsFriend(m.bonded()!, m.c.player)).toBe(false);
  });
  it('lies down by somebody who has settled, and gets up when they go', () => {
    const m = friend('deer'), g = m.bonded()!;
    stroke(g); m.run(60); expect(g.members[0].low).toBeGreaterThan(0.9);
    m.c.player.speed = 4; m.run(20, () => { m.c.player.x += 4 / 30; });
    expect(g.members[0].low ?? 0).toBe(0); expect(off(m)).toBeLessThan(16);
  });
  for (const kind of KINDS) it(`a ${kind} that is a friend lies down by the fire one sits at, and at home when it is dark or wet`, () => {
    for (const front of [undefined, 0.7]) for (const home of [false, true]) {
      const fire = { x: 1.6, y: 10, z: 1.2, front }, sky = { daylight: 1, rain: 0 };
      const m = meeting(kind, 4, 1, 3, { ...flat, conditions: sky, hearth: (x, z, reach) => (Math.hypot(x - fire.x, z - fire.z) < reach ? fire : null) });
      for (let i = 0; i < 60 && !m.news.includes('friend'); i++) m.run(4);
      m.c.hand = null; m.run(6);
      const g = m.bonded()!, [a] = g.members;
      if (home) { Object.assign(m.c.player, { x: 60 }); sky.rain = 0.6; } else stroke(g);
      m.run(60);
      const d = Math.hypot(a.x - fire.x, a.z - fire.z);
      expect(m.news).toContain('warm'); expect(g.state).toBe('lie');
      expect(d).toBeGreaterThan(0.9); expect(d).toBeLessThan(3.4);
      if (front !== undefined) expect(Math.abs(Math.atan2(Math.sin(Math.atan2(a.x - fire.x, a.z - fire.z) - front), Math.cos(Math.atan2(a.x - fire.x, a.z - fire.z) - front))), 'before its mouth').toBeLessThan(1.25);
      // The fire goes out, or the rain stops: it gets up again.
      if (home) sky.rain = 0; else { m.c.player.speed = 2; m.c.player.x = -12; }
      m.run(home ? 12 : 8);
      expect(g.state).not.toBe('lie');
    }
  });
  it('a fox or a wolf brings back a stick, a deer does not, and one that nobody can reach is let be', () => {
    const throwFor = (kind: Tame, over: Partial<Toy> = {}, away = 0, world: WildlifeWorld = flat, seed = 5) => {
      const rand = mulberry32(seed), g = mate(kind, 1.5, 1, 'a', rand), [a] = g.members, from = { x: 1.5, z: 1 }; let went2 = 0; const news: string[] = []; let dropped: { x: number; z: number } | null = null, held = 0;
      const toy: Toy = { x: 4, y: 10, z: 13, rests: false, held: false, takes: () => { toy.held = true; }, drops: (at) => { toy.held = false; dropped = { x: at.x, z: at.z }; c.toy = null; }, ...over };
      const c: Company = { player: { x: 0, y: 10, z: 0, speed: 0 }, hand: null, still: 3, takes: () => false, toy };
      const went = chases(g, toy); toy.who = went ? 'a' : undefined;
      for (let t = 0; t < 60 && g.bond!.mood === 'fetches'; t += 1 / 30) {
        if (t > 1 && over.rests === undefined) toy.rests = true;
        if (toy.held) { held += 1 / 30; expect(a.bites).toBe(true); const walks = away && held > 1 && held < 7; if (walks) c.player.z -= away / 30; c.player.speed = walks ? away : 0; }
        updateBond(g, 1 / 30, c, world, rand, [g]); went2 = Math.max(went2, Math.hypot(a.x - from.x, a.z - from.z)); if (g.bond!.news) news.push(g.bond!.news); g.bond!.news = undefined;
      }
      return { went, news, dropped: dropped as { x: number; z: number } | null, held, mood: g.bond!.mood, bites: a.bites, player: c.player, farthest: went2 };
    };
    for (const kind of ['fox', 'wolf'] as const) for (const away of [0, 4.2]) {
      const r = throwFor(kind, {}, away);
      expect(r.news, `${kind} ${away}`).toContain('brought'); expect(r.mood).toBe('along'); expect(r.bites).toBeUndefined();
      expect(Math.hypot(r.dropped!.x - r.player.x, r.dropped!.z - r.player.z)).toBeLessThan(2.2);
    }
    expect(throwFor('deer').went).toBe(false);
    const up = throwFor('wolf', { y: 14, rests: true }); expect(up.held).toBe(0); expect(up.mood).toBe('along');
    // A trunk beside the stick, or beside whoever threw it.
    const trunk = (x: number, z: number): WildlifeWorld => ({ ...flat, solids: (_x, _z, _r, out) => { out.length = 0; out.push({ ax: x, az: z, bx: x, bz: z, r: 0.45, low: 9, top: 16 }); return out; } });
    for (const kind of ['fox', 'wolf'] as const) for (const seed of [1, 2, 3, 4]) for (const [x, z] of [[4, 13.6], [4.5, 12.5], [3.4, 12.4], [0.3, 1.2], [0.6, 0.9]]) {
      const r = throwFor(kind, {}, 0, trunk(x, z), seed); expect(r.news, `${kind}, trunk at ${x} ${z}, seed ${seed}`).toContain('brought');
    }
    // Over a river, and in water that is too deep for it: it does not race along the bank.
    const river: WildlifeWorld = { ...flat, waterAt: (_x, z) => (z > 6 && z < 11 ? 10.5 : null), depthAt: (_x, z) => (z > 6 && z < 11 ? 2 : 0) };
    for (const kind of ['fox', 'wolf'] as const) { const r = throwFor(kind, {}, 0, river); expect(r.held).toBe(0); expect(r.farthest).toBeLessThan(12); }
    // It comes to rest on a roof while somebody waits below.
    { const r = throwFor('fox', { y: 13 }); expect(r.held).toBe(0); }
    // Slopes it can stand on are no reason to turn back, up or down.
    for (const kind of ['fox', 'wolf'] as const) for (const s of [-0.9, -0.6, 0.6, 0.9]) {
      const slope: WildlifeWorld = { ...flat, groundAt: (_x, z) => 10 + z * s }, r = throwFor(kind, { y: 10 + 13 * s }, 0, slope); expect(r.news, `${kind}, slope ${s}`).toContain('brought');
    }
    // One that creeps on down a slope is snapped up as it goes.
    for (const kind of ['fox', 'wolf'] as const) { let z = 13; const r = throwFor(kind, { rests: false, slow: true, get z() { return z -= 0.012; } } as Partial<Toy>); expect(r.news, `${kind}, rolling`).toContain('brought'); }
    const flying = throwFor('fox', { rests: false }); expect(flying.held).toBe(0); expect(flying.mood).toBe('along');
  });
  /** A hearth as animals meet it, whoever is told about it at the origin of the test. */
  const withHearth = (fire: { x: number; y: number; z: number; front?: number }): WildlifeWorld => ({ ...flat, hearth: (x, z, reach) => (Math.hypot(x - fire.x, z - fire.z) < reach ? fire : null), solids: (_x, _z, _r, out) => { out.length = 0; out.push({ ax: fire.x, az: fire.z, bx: fire.x, bz: fire.z, r: 0.88, low: 9, top: 13 }); return out; } });
  const mate = (kind: Tame, x: number, z: number, id: string, rand: () => number): Group => ({ kind, state: 'graze', timer: 5, tx: x, ty: 10, tz: z, members: [makeAgent(x, 10, z, 0, rand)], bond: { id, name: id, meals: 9, follows: true, home: { x, z }, mood: 'along', t: 2, left: 70 } });
  const sit = (groups: Group[], world: WildlifeWorld, seconds: number, rand: () => number, each: (dt: number) => void = () => {}) => {
    const c: Company = { player: { x: 0, y: 10, z: 0, speed: 0 }, hand: null, still: 20, takes: () => false };
    for (let t = 0; t < seconds; t += 1 / 30) { c.still += 1 / 30; for (const g of groups) { updateBond(g, 1 / 30, c, world, rand, groups); g.bond!.news = undefined; } each(1 / 30); }
  };
  it('comes to rest whichever side of a hearth one sits on, and never paces to and fro', () => {
    for (const kind of KINDS) for (const off of [3, 3.9, 4.2, 4.5]) for (const seed of [1, 2, 3, 4]) {
      const rand = mulberry32(seed), g = mate(kind, 2.5, -1.5, 'a', rand), [a] = g.members; let lay = 0, went = 0, was = { x: a.x, z: a.z };
      // Its mouth looks away from whoever sits behind it.
      sit([g], withHearth({ x: 0, y: 10, z: off, front: 0 }), 240, rand, (dt) => { if (g.state === 'lie') lay += dt; went += Math.hypot(a.x - was.x, a.z - was.z); was = { x: a.x, z: a.z }; });
      if (g.bond!.by) expect(shows(g, { x: 9, z: 9 }), 'it stays by the fire').toBe(false);
      expect(lay, `${kind}, ${off} m, seed ${seed}`).toBeGreaterThan(80); expect(went, `${kind}, ${off} m, seed ${seed}`).toBeLessThan(110);
    }
  });
  it('friends lie beside each other at a fire, never in each other', () => {
    for (const front of [undefined, Math.PI]) for (const [p, q] of [['fox', 'fox'], ['deer', 'fox'], ['wolf', 'deer'], ['deer', 'deer']] as const) for (let seed = 1; seed <= 12; seed++) {
      const rand = mulberry32(seed), one = mate(p, 2, 0.5, 'a', rand), two = mate(q, -2, 0.8, 'b', rand);
      sit([one, two], withHearth({ x: 0.4, y: 10, z: 3.2, front }), 70, rand);
      const [a] = one.members, [b] = two.members;
      expect(Math.hypot(a.x - b.x, a.z - b.z), `${p} and ${q}, seed ${seed}, ${front}`).toBeGreaterThan(0.55);
    }
  });
  it('is not lost in a wood, and keeps out of the trunks', () => {
    const { world } = makeWood(4), m = friend('wolf', { ...world, conditions: { daylight: 1, rain: 0 } });
    stroke(m.bonded()!); m.c.player.speed = 3;
    m.run(25, () => { m.c.player.x += 3 / 30; });
    m.c.player.speed = 0; m.run(12);
    expect(off(m)).toBeLessThan(12);
  });
  it('shows what it has found, and waits there until somebody comes', () => {
    const m = friend('fox'), g = m.bonded()!, [a] = g.members;
    stroke(g); m.run(4);
    expect(shows(g, { x: 14, z: 6 })).toBe(true);
    m.run(12); expect(Math.hypot(a.x - 14, a.z - 6)).toBeLessThan(2); expect(g.bond!.mood).toBe('shows');
    m.c.player.x = 13; m.c.player.z = 5; m.run(3); expect(g.bond!.mood).toBe('along');
  });
  it('a boar digs one up first', () => {
    const m = friend('boar'), g = m.bonded()!;
    stroke(g); m.run(4); for (let i = 0; i < 20 && !shows(g, { x: 6, z: 4 }, true); i++) m.run(0.5); m.run(18);
    expect(m.news.filter((n) => n === 'dug').length).toBe(1);
  });
  it('one that is far off is let go, but never from under its rider', () => {
    const b = { id: 'a', meals: 9, name: 'Willow', follows: true, home: { x: 0, z: 0 }, mood: 'along', t: 0, left: 0 } as const;
    expect(farOff(b, 100)).toBe(false); expect(farOff(b, 400)).toBe(true); expect(farOff({ ...b, mood: 'ridden' }, 400)).toBe(false);
  });
  it('only these make friends, and names are not given twice', () => {
    expect(isTame('bird')).toBe(false); expect(isTame('pike')).toBe(false);
    const all: string[] = []; for (let i = 0; i < 40; i++) all.push(nameFor(0.99, all));
    expect(new Set(all).size).toBe(40);
  });
});
