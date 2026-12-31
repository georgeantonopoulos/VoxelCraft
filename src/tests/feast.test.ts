import { afterEach, describe, expect, it } from 'vitest';
import { ANIMAL_PAGES } from '@features/grove/journal';
import { feasts } from '@features/creatures/wildlife/feasts';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { ItemType } from '@/types';
import { mulberry32 } from './random';
import { FEAST, nerveOf, type Feast } from '@features/creatures/wildlife/feast';
import { makeAgent, updateBirds, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const scene = (seed: number, meals = 0, over: Partial<WildlifeWorld> = {}) => {
  const rand = mulberry32(seed), eaten = { by: 0 };
  const seats = [0, 1, 2].map((k) => ({ x: 20 + Math.cos(k * 2.1) * 0.25, y: 10.8, z: Math.sin(k * 2.1) * 0.25 }));
  let feast: Feast | null = { id: 'f', x: 20, y: 10.8, z: 0, seats };
  const world: WildlifeWorld = {
    groundAt: () => 10, waterAt: () => null, habitat: () => 1, conditions: { daylight: 1, rain: 0 },
    feast: (x, z, reach) => (feast && Math.hypot(feast.x - x, feast.z - z) < reach ? feast : null),
    peck: (_id, dt) => { eaten.by += dt; if (eaten.by < FEAST.handful) return false; feast = null; return true; },
    nerve: () => nerveOf(meals), ...over,
  };
  const g: Group = { kind: 'bird', state: 'fly', timer: 3, tx: -20, ty: 24, tz: 10, members: [0, 1, 2, 3, 4].map((i) => makeAgent(-15 + i, 24, 5 + i, 0, rand)) };
  const player = { x: 20, y: 10, z: 60, speed: 0 };
  let sat = 0, t = 0;
  const run = (seconds: number, each: () => void = () => {}) => { for (const end = t + seconds; t < end; t += 1 / 30) { updateBirds(g, 1 / 30, player, world, rand); const n = g.members.filter((a) => a.sat && a.spot?.feast).length; if (n) sat += n / 30; each(); } };
  return { g, player, eaten, world, run, get sat() { return sat; }, get left() { return !!feast; }, take: () => { feast = null; } };
};

describe('food laid out for birds', () => {
  it('a flock comes down to it, eats it up and leaves', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = scene(seed); s.run(150);
      expect(s.left, `seed ${seed}`).toBe(false); expect(s.sat).toBeGreaterThan(15);
      const before = s.sat; s.run(30); expect(s.g.feast).toBeUndefined(); expect(s.sat - before).toBeLessThan(1);
    }
  });
  it('who sits by it stands on the table and pecks at the food', () => {
    const s = scene(3); let looked = 0;
    s.run(60, () => { for (const a of s.g.members) if (a.sat && a.spot?.feast && Math.abs(a.y - 10.8) < 0.02) { looked++; expect(Math.hypot(a.x - 20, a.z)).toBeLessThan(0.45); } });
    expect(looked).toBeGreaterThan(100);
    const deed = ANIMAL_PAGES.bird.deeds.find((d) => d.id === 'feast')!, eats = scene(3); let told = false;
    eats.run(60, () => { told ||= eats.g.members.some((agent) => deed.when({ state: eats.g.state, agent })); }); expect(told).toBe(true);
  });
  it('nobody comes while one stands beside it, and each meal lets one stand nearer', () => {
    const s = scene(5); s.player.x = 20; s.player.z = 3; s.run(60); expect(s.sat).toBe(0);
    const known = scene(5, 9); known.player.z = 3.6; known.run(200); expect(known.left).toBe(false);
    expect(nerveOf(0)).toBeGreaterThan(nerveOf(3)); expect(nerveOf(50)).toBe(FEAST.least);
  });
  it('whoever walks up to them sends them off, and they come back when it is quiet', () => {
    const s = scene(7); s.run(60, () => { if (s.g.state === 'ground' && s.g.feast) s.player.z = 2; }); s.run(5); expect(s.g.state === 'ground' && !!s.g.feast).toBe(false);
    s.player.z = 14; s.run(300); expect(s.left).toBe(false);
  });
  it('not in the rain, not at night, and not for what has been taken away', () => {
    for (const c of [{ daylight: 1, rain: 1 }, { daylight: 0.1, rain: 0 }]) { const s = scene(2, 0, { conditions: c }); s.run(60); expect(s.sat).toBe(0); }
    const s = scene(4); s.run(60, () => { if (s.g.state === 'ground' && s.g.feast) s.take(); }); s.run(30); expect(s.g.feast).toBeUndefined(); expect(s.g.members.some((a) => a.spot?.feast)).toBe(false);
  });
  it('rain or dusk sends them off the table, and nobody sits there through the night', () => {
    for (const c of [{ daylight: 1, rain: 1 }, { daylight: 0.05, rain: 0 }]) {
      const s = scene(6); let set = false;
      s.run(90, () => { if (!set && s.sat > 2) { s.world.conditions = c; set = true; } });
      expect(set).toBe(true); const before = s.sat; s.run(60); expect(s.sat - before).toBeLessThan(0.5);
    }
  });
  it('nobody pecks at what has been cleared away', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = scene(seed); let gone = 0;
      s.run(120, () => { if (!gone && s.sat > 2) { s.take(); gone = 1; } else if (gone) { gone += 1 / 30; if (gone > 1.7) expect(s.g.members.some((a) => a.sat && a.spot?.feast && a.head > 0.5)).toBe(false); if (gone > 4) expect(s.g.members.some((a) => a.spot?.feast)).toBe(false); } });
      expect(gone).toBeGreaterThan(4);
    }
  });
  it('a watcher near the spare birds\' tree does not keep the meal from ending', () => {
    const s = scene(9, 0, { perches: (_x, _z, n) => Array.from({ length: n }, (_, i) => ({ x: 20 + i * 0.3, y: 14, z: 8 })) });
    s.player.z = 10; s.run(200); expect(s.left).toBe(false);
    // Birds that know one well still mind somebody right under their branch.
    const known = scene(9, 9, { perches: (_x, _z, n) => Array.from({ length: n }, (_, i) => ({ x: 20 + i * 0.3, y: 11, z: 8 })) });
    known.player.z = 12; let up = 0, was = ''; known.run(200, () => { if (known.g.state === 'takeoff' && was !== 'takeoff' && known.g.alarm) up++; was = known.g.state; });
    expect(known.left).toBe(false); expect(up).toBe(0);
  });
});

describe('what is laid out in the world', () => {
  const lay = (id: string, at: { x: number; y: number; z: number }) => {
    usePhysicsItemStore.setState((st) => ({ items: [...st.items, { id, type: ItemType.BERRIES, position: [at.x, at.y, at.z], velocity: [0, 0, 0] } as (typeof st.items)[number]] }));
    physicsItemBodies.set(id, () => ({ isValid: () => true, translation: () => at, linvel: () => ({ x: 0, y: 0, z: 0 }) }) as never);
  };
  afterEach(() => { usePhysicsItemStore.setState({ items: [] }); physicsItemBodies.clear(); feasts.bind(1, 'T')(); feasts.feel = null; });
  it('one flock to a handful, the next flock to another', () => {
    feasts.feel = { down: (_x, y) => y - 0.3, roofed: () => false };
    lay('a', { x: 0, y: 1, z: 0 }); lay('b', { x: 9, y: 1, z: 0 });
    feasts.near(0, 0, 50, {}, undefined, -2); // they have to lie still for a moment
    const one = {}, two = {}, three = {};
    expect(feasts.near(0, 0, 50, one, undefined, 0)?.id).toBe('a');
    expect(feasts.near(0, 0, 50, two, undefined, 0)?.id).toBe('b');
    expect(feasts.near(0, 0, 50, three, undefined, 1)).toBeNull();
    expect(feasts.near(0, 0, 50, one, 'a', 5)?.id).toBe('a');
    expect(feasts.near(0, 0, 50, three, undefined, 9)?.id).toBe('b'); // the second has not asked for a while
  });
  it('a roof is seen when it goes up and when it goes', () => {
    let roof = true;
    feasts.feel = { down: (_x, y) => y - 0.3, roofed: () => roof };
    lay('a', { x: 0, y: 1, z: 0 }); const who = {};
    feasts.near(0, 0, 50, who, undefined, -2); expect(feasts.near(0, 0, 50, who, undefined, 0)).toBeNull();
    roof = false; expect(feasts.near(0, 0, 50, who, undefined, 5)?.id).toBe('a');
    roof = true; expect(feasts.near(0, 0, 50, who, 'a', 10)).toBeNull();
  });
  it('berries that rock on a log lie there, berries that roll do not', () => {
    feasts.feel = { down: (_x, y) => y - 0.3, roofed: () => false };
    const at = { x: 0, y: 1, z: 0 }, who = {}; lay('a', at);
    for (let t = 0; t < 4; t += 0.5) { at.x = Math.sin(t * 9) * 0.01; const f = feasts.near(0, 0, 50, who, undefined, t); if (t >= 1) expect(f?.id).toBe('a'); }
    for (let t = 10; t < 14; t += 0.5) { at.x += 0.3; expect(feasts.near(0, 0, 50, who, undefined, t)).toBeNull(); }
  });
});
