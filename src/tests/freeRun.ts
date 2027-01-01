import { answerCall } from '@features/creatures/wildlife/called';
import { threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { spreadAlarm } from '@features/creatures/wildlife/needs';
import { updatePack } from '@features/creatures/wildlife/pack';
import { scoldOwls, updateOwl } from '@features/creatures/wildlife/owl';
import { updatePike } from '@features/creatures/wildlife/pike';
import { updateTrout, type Lure } from '@features/creatures/wildlife/trout';
import { makeAgent, swims, updateBirds, updateBoars, updateButterflies, updateDeer, updateFish, updateHares, type Agent, type Group, type GroupKind, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { ANIMAL_PAGES } from '@features/grove/journal';
import { YOUNG } from '@features/creatures/wildlife/young';
import { isFree } from '@features/creatures/wildlife/going';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

/** All kinds of animals left to themselves in one made-up wood by a lake, for a day of twenty minutes, with somebody who comes by now and then. */

type Live = (g: Group, dt: number, p: PlayerInfo, w: WildlifeWorld, r: () => number) => void;
const LIVE: Record<GroupKind, Live> = { deer: updateDeer, hare: updateHares, boar: updateBoars, fox: updateFox, wolf: updatePack, bird: updateBirds, owl: updateOwl, butterfly: updateButterflies, trout: updateTrout, fish: updateFish, pike: updatePike };
const CAST: [GroupKind, number][] = [['deer', 3], ['hare', 2], ['hare', 1], ['boar', 3], ['fox', 1], ['bird', 5], ['owl', 1], ['butterfly', 3], ['fish', 5], ['pike', 1], ['trout', 2], ['wolf', 4]];
const LAKE = { x: 45, z: -30 };

export interface Kept {
  /** Seconds in each state, as one sees them. */
  shares: Record<string, number>; seconds: number;
  /** How often each state was begun, the most changes of one group in a second, and the longest one animal was in a state (s). */
  begun: Record<string, number>; most: number; longest: Record<string, number>;
  /** Seconds that lay between dawn and dusk with the sun high, and how many of them it lay down. */
  day: number; dayLain: number; dusk: number; duskLain: number;
  /** Deeds of the field notes that somebody near enough could have seen. */
  deeds: Set<string>;
}

export const freeRun = (seeds: number, minutes = 20): Record<string, Kept> => {
  const DT = 1 / 30, all: Record<string, Kept> = {};
  for (let seed = 1; seed <= seeds; seed++) {
    const { world, solids } = makeWood(seed), rand = mulberry32(seed * 13 + 5), groups: Group[] = [], sky = world.conditions!;
    const trees = solids.filter((s) => s.top - s.low > 5), nearest = (x: number, z: number, reach: number) => { let best = null, near = reach; for (const s of trees) { const d = Math.hypot(s.ax - x, s.az - z); if (d < near) { near = d; best = s; } } return best; };
    let asked = 0, line: Lure | null = null;
    const crowns = new Map<string, number>();
    const wooded = (x: number, z: number): number => { const k = `${x >> 2},${z >> 2}`; let w = crowns.get(k); if (w === undefined) crowns.set(k, w = Math.min(1, trees.filter((s) => Math.hypot(s.ax - x, s.az - z) < 6).length / 3)); return w; };
    Object.assign(world, {
      depthAt: (x: number, z: number) => 4.5 - world.groundAt(x, z), habitat: (kind: GroupKind, x: number, z: number) => (swims(kind) === (world.waterAt(x, z) !== null) ? 1 : 0),
      wooded, food: (kind: GroupKind, x: number, z: number) => (kind === 'boar' ? 0.35 + 0.65 * wooded(x, z) : 1 - 0.6 * wooded(x, z)),
      cover: (x: number, z: number, reach: number) => { const s = nearest(x, z, reach); return s && { x: s.ax + 1.2, z: s.az }; }, weed: () => 0.3, current: () => ({ x: 0.3, z: 0 }),
      // Somebody fishes for twenty seconds every four minutes.
      lure: () => { asked += DT; const a = groups.find((g) => g.kind === 'trout')?.members[0]; if (!a?.home || asked % 240 < 220) line = null; else line ??= { x: a.home.x + 1, z: a.home.z + 1, state: 'lies' }; return line; }, plantSeed: () => {},
      perches: (x: number, z: number, n: number) => { const s = nearest(x, z, 20); return s ? Array.from({ length: n }, (_, i) => ({ x: s.ax + 1 + i * 0.5, y: s.top - 1, z: s.az, tree: 1 })) : []; },
      roosts: (x: number, z: number, n: number) => { const s = nearest(x, z, 20); return s ? Array.from({ length: n }, (_, i) => ({ x: s.ax + s.r + 0.6, y: s.low + 3.2 + i * 0.4, z: s.az, yaw: 0 })) : []; },
      flower: (x: number, z: number, reach: number, r: () => number) => { const fx = x + (r() - 0.5) * reach, fz = z + (r() - 0.5) * reach, y = world.groundAt(fx, fz) + 0.4; return world.waterAt(fx, fz) === null ? { x: fx, z: fz, kind: 'daisy', head: () => ({ x: fx, y, z: fz }), stands: () => true } : null; },
      prey: (x: number, z: number, reach: number, kind: GroupKind = 'hare') => { let best: Agent | null = null, near = reach; for (const g of groups) if (g.kind === kind) for (const a of g.members) { const d = Math.hypot(a.x - x, a.z - z); if (d < near) { near = d; best = a; } } return best; },
    } satisfies Partial<WildlifeWorld>);
    for (const [kind, n] of CAST) {
      if (kind === 'wolf' && seed % 2) continue; // they are not in every wood
      const g: Group = { kind, state: kind === 'pike' ? 'lurk' : swims(kind) ? 'swim' : kind === 'bird' || kind === 'butterfly' || kind === 'owl' ? 'fly' : 'graze', timer: 5, tx: 0, ty: 0, tz: 0, members: [] };
      for (let tries = 0; g.members.length < n; tries++) {
        const c = g.members[0] ?? (swims(kind) ? { x: LAKE.x + (rand() - 0.5) * 16, z: LAKE.z + (rand() - 0.5) * 16 } : { x: (rand() - 0.5) * 80, z: (rand() - 0.5) * 80 }), x = c.x + (rand() - 0.5) * 6, z = c.z + (rand() - 0.5) * 6;
        if (tries < 500 && (swims(kind) ? world.waterAt(x, z) === null : !isFree(world, x, z, 0.8)) || g.members.some((b) => Math.hypot(b.x - x, b.z - z) < 1)) continue;
        g.members.push(makeAgent(x, swims(kind) ? 3.5 : world.groundAt(x, z), z, 0, rand));
      }
      const Y = YOUNG[kind], [mother] = g.members;
      if (Y) for (let i = 0; i < Y.litter[1]; i++) g.members.push(Object.assign(makeAgent(mother.x + 0.6 + i * 0.3, mother.y, mother.z + 0.6, 0, rand), { species: Y.species, mother }));
      [g.tx, g.tz] = [g.members[0].x, g.members[0].z];
      groups.push(g);
    }
    const player: PlayerInfo = { x: 0, y: 14, z: 300, speed: 0 }, was = new Map<Agent, { state: string; since: number }>(), changes = new Map<Group, { state: string; at: number[] }>();
    for (let i = 0; i < minutes * 60 / DT; i++) {
      const t = i * DT, visit = t % 100, whom = groups[Math.floor(t / 100 + seed) % groups.length].members[0];
      const hour = t % 1200; sky.sun = 0.8 * (hour < 700 ? Math.sin((hour / 700) * Math.PI) : -Math.sin(((hour - 700) / 500) * Math.PI)); sky.rising = hour < 350 || hour > 950; sky.daylight = Math.min(1, Math.max(0, (sky.sun + 0.1) / 0.25)); sky.rain = t % 600 > 300 && t % 600 < 380 ? 0.6 : 0;
      // One visit in a hundred seconds: up to them at a walk, every other time as near as they let one, a look, a run at them, and gone. A whistle now and then.
      if (visit < DT) { const way = rand() * 6.3; player.x = whom.x + Math.sin(way) * 45; player.z = whom.z + Math.cos(way) * 45; }
      const d = Math.hypot(whom.x - player.x, whom.z - player.z), pace = visit < 25 && d > (swims(groups[0].kind) || Math.floor(t / 100) % 2 ? 4 : 10) ? 1.5 : visit > 32 && visit < 42 && d > 1 ? 6.8 : 0;
      if (visit > 45) { player.x = whom.x + (player.x - whom.x) / (d || 1) * 75; player.z = whom.z + (player.z - whom.z) / (d || 1) * 75; player.speed = 0; } // far off
      else { player.speed = pace; if (pace) { player.x += ((whom.x - player.x) / d) * pace * DT; player.z += ((whom.z - player.z) / d) * pace * DT; } player.y = swims(groups[Math.floor(t / 100 + seed) % groups.length].kind) ? 3.5 : world.groundAt(player.x, player.z) + 1; }
      if (Math.abs(t % 700 - 560) < DT / 2) answerCall(groups, { x: groups[0].members[0].x + 40, z: groups[0].members[0].z }, sky.daylight, 1, rand);
      for (const g of groups) LIVE[g.kind](g, DT, threatTo(g, groups, player), world, rand);
      spreadAlarm(groups, rand);
      scoldOwls(groups, DT, world, rand);
      for (const g of groups) {
        const k = all[g.kind] ??= { shares: {}, seconds: 0, begun: {}, most: 0, longest: {}, day: 0, dayLain: 0, dusk: 0, duskLain: 0, deeds: new Set() }, c = changes.get(g) ?? { state: '', at: [] };
        if (c.state !== g.state) { k.begun[g.state] = (k.begun[g.state] ?? 0) + 1; c.state = g.state; c.at = c.at.filter((s) => t - s < 1); c.at.push(t); k.most = Math.max(k.most, c.at.length); changes.set(g, c); }
        for (const a of g.members) {
          if (!Number.isFinite(a.x + a.y + a.z + a.yaw + a.vx)) throw new Error(`${g.kind} is nowhere at ${t}`);
          const state = a.acts ?? g.state;
          k.shares[state] = (k.shares[state] ?? 0) + DT; k.seconds += DT;
          const lain = state === 'lie' || state === 'rest' ? DT : 0;
          if (sky.rain === 0 && sky.sun! > 0.5) { k.day += DT; k.dayLain += lain; } else if (sky.rain === 0 && sky.sun! > -0.05 && sky.sun! < 0.2) { k.dusk += DT; k.duskLain += lain; }
          const w = was.get(a);
          if (w?.state !== state) was.set(a, { state, since: t }); else k.longest[state] = Math.max(k.longest[state] ?? 0, t - w.since);
          for (const deed of ANIMAL_PAGES[g.kind as keyof typeof ANIMAL_PAGES].deeds) if (!k.deeds.has(deed.id) && deed.when({ state, agent: a, scolded: (g.owl?.scolded ?? 0) > 0 })) k.deeds.add(deed.id);
        }
      }
    }
  }
  return all;
};

export const table = (all: Record<string, Kept>): string => Object.entries(all).map(([kind, k]) => `${kind.padEnd(10)} most changes in a second ${k.most}\n` + Object.entries(k.shares).sort(([, a], [, b]) => b - a)
  .map(([s, v]) => `   ${s.padEnd(9)} ${((v / k.seconds) * 100).toFixed(1).padStart(5)}%  begun ${String(k.begun[s] ?? 0).padStart(4)}x  longest ${(k.longest[s] ?? 0).toFixed(0).padStart(4)} s`).join('\n')).join('\n');
