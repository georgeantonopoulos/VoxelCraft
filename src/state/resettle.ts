import { GEN_VERSION, WATER_LEVEL } from '@/constants';
import { ItemType } from '@/types';
import type { LogData } from './LogStore';
import { besidePiece } from '@features/building/logic/beside';
import { kilnsKey } from '@features/kiln/kiln';
import { hearthsKey } from '@features/hearth/hearth';
import { settleLogs } from '@features/building/logic/settleLogs';
import { dryGround } from '@features/player/startSpot';
import { placeKey, type SavedPlace } from './placePersistence';
import { worldObjectsKey, type SavedWorldObjects } from './worldObjectsPersistence';

/**
 * A new generator version puts new land under old worlds. Everything the player
 * left there is set down again, once, before any of it is loaded: what stood
 * together stays together (a hut, its fire, the torches round it, the player),
 * and moves as one to the nearest dry, level ground when its spot is now water.
 */

type HeightAt = (x: number, z: number) => number;
type Vec3 = [number, number, number];

/** What stands on the land by itself, saved with its place and the version of the land. */
interface Standing { gen?: number; p: Vec3 }

export interface Belongings { logs: LogData[]; objects: SavedWorldObjects; place: SavedPlace | null; kilns?: Standing[] }
export interface Resettled extends Belongings {
  /** How far builds had to move to stay out of the water (metres, the furthest one). */
  moved: number;
}

/** Things this close together belong to one homestead (metres). */
const TOGETHER = 9;
/** The player counts as being at home this near to any of it. */
const AT_HOME = 25;
/** A thing this near to a built piece (any part of it) stands in or on the build, and keeps its height in it. */
const IN_BUILD = 1.5;
/** A planted stick's middle stands this high (PhysicsItem buries its foot). */
const PLANTED_STICK = 0.275;

interface Thing { p: Vec3; built: boolean }

/** Numbers of the homestead each thing belongs to. */
const homesteads = (things: Thing[]): number[] => {
  const of = new Array<number>(things.length).fill(-1);
  // Neighbours come from a coarse grid: large builds hold thousands of pieces.
  const grid = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / TOGETHER);
  things.forEach(({ p }, i) => { const k = `${cell(p[0])},${cell(p[2])}`; grid.set(k, [...(grid.get(k) ?? []), i]); });
  let n = 0;
  for (let i = 0; i < things.length; i++) {
    if (of[i] >= 0) continue;
    const stack = [i]; of[i] = n;
    while (stack.length) {
      const [x, , z] = things[stack.pop()!].p;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of grid.get(`${cell(x) + a},${cell(z) + b}`) ?? []) {
        if (of[k] < 0 && Math.hypot(things[k].p[0] - x, things[k].p[2] - z) <= TOGETHER) { of[k] = n; stack.push(k); }
      }
    }
    n++;
  }
  return of;
};

export const resettle = ({ logs, objects, place, kilns = [] }: Belongings, heightAt: HeightAt): Resettled => {
  const items = objects.items ?? [], entities = objects.entities ?? [];
  const things: Thing[] = [
    ...logs.map((l) => ({ p: l.position, built: l.state === 'placed' })),
    ...items.map((i) => ({ p: i.position, built: false })),
    ...entities.map((e) => ({ p: e.p, built: false })),
    ...kilns.map((k) => ({ p: k.p, built: false })),
  ];
  const home = homesteads(things);
  const shifts: { x: number; z: number }[] = [];
  let moved = 0;
  for (let h = 0; h <= Math.max(-1, ...home); h++) {
    const all = things.filter((_, i) => home[i] === h);
    const built = all.filter((t) => t.built), core = built.length ? built : all;
    const xs = core.map((t) => t.p[0]), zs = core.map((t) => t.p[2]);
    const lo = [Math.min(...xs), Math.min(...zs)], hi = [Math.max(...xs), Math.max(...zs)];
    const x = (lo[0] + hi[0]) / 2, z = (lo[1] + hi[1]) / 2;
    // Only water sends them away: a jetty, or a corner near the bank, is where it was meant to be.
    const drowned = core.filter((t) => heightAt(t.p[0], t.p[2]) < WATER_LEVEL).length > core.length / 2;
    const to = !drowned ? { x, z } : dryGround(x, z, heightAt, Math.min(8, Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2));
    shifts.push({ x: to.x - x, z: to.z - z });
    if (built.length) moved = Math.max(moved, Math.hypot(to.x - x, to.z - z));
  }

  const aside = logs.map((l, i): LogData => {
    const by = shifts[home[i]];
    return by.x || by.z ? { ...l, position: [l.position[0] + by.x, l.position[1], l.position[2] + by.z] } : l;
  });
  const settled = settleLogs(aside, heightAt);

  const seat = (p: Vec3, index: number, lift: number): Vec3 => {
    const by = shifts[home[index]], x = p[0] + by.x, z = p[2] + by.z, ground = heightAt(x, z) + lift;
    let near = -1, best = IN_BUILD;
    logs.forEach((l, i) => {
      if (l.state !== 'placed') return;
      const d = besidePiece(l, p[0], p[2]);
      if (d < best) { best = d; near = i; }
    });
    return [x, near < 0 ? ground : Math.max(ground, p[1] + settled[near].position[1] - logs[near].position[1]), z];
  };

  let to = place;
  if (place) {
    let near = -1, best = AT_HOME;
    things.forEach((t, i) => { const d = Math.hypot(t.p[0] - place.x, t.p[2] - place.z); if (d < best) { best = d; near = i; } });
    if (near >= 0) to = { ...place, x: place.x + shifts[home[near]].x, z: place.z + shifts[home[near]].z };
  }

  return {
    logs: settled,
    objects: {
      ...objects, gen: GEN_VERSION,
      items: items.map((it, i) => ({ ...it, position: seat(it.position, logs.length + i, it.isPlanted ? PLANTED_STICK : it.isAnchored ? 0.12 : 0.4) })),
      entities: entities.map((e, i) => ({ ...e, p: seat(e.p, logs.length + items.length + i, e.type === ItemType.FLORA ? 0.2 : 0) })),
    },
    kilns: kilns.map((k, i) => ({ ...k, gen: GEN_VERSION, p: seat(k.p, logs.length + items.length + entities.length + i, 0) })),
    // Its version stays the old one: the game then looks for a good spot near it.
    place: to, moved,
  };
};

export const logsKey = (seed: number) => `vc-logs-v1-${seed}`;

const read = <T>(key: string): T | null => {
  try { return JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; /* unreadable: the others still count */ }
};

/**
 * Settles a saved world on the present land, if it was saved on another. Call
 * with the world's noise already set. Returns how far builds had to move (0 = none).
 * Floating islands never sink or drown: there everything stays where it was.
 */
export const resettleWorld = (type: string, seed: number, heightAt: HeightAt, floating: boolean): number => {
  try {
    // Older saves of logs are a bare array, and of objects have no version.
    const savedLogs = read<LogData[] | { gen: number; logs: LogData[] }>(logsKey(seed));
    const objects = read<SavedWorldObjects>(worldObjectsKey(type, seed));
    const place = read<SavedPlace>(placeKey(type, seed));
    const logs = Array.isArray(savedLogs) ? savedLogs : savedLogs?.logs ?? [];
    const oldLogs = logs.length > 0 && (Array.isArray(savedLogs) || savedLogs?.gen !== GEN_VERSION);
    const oldObjects = !!objects && objects.gen !== GEN_VERSION;
    const standing = (key: string) => { const stood = read<Standing[]>(key); return (Array.isArray(stood) ? stood : []).filter((k) => k && Array.isArray(k.p) && k.p.length === 3 && k.p.every(Number.isFinite)); };
    // Kilns and hearths alike.
    const clay = standing(kilnsKey(seed, type)), kilns = [...clay, ...standing(hearthsKey(seed, type))];
    const oldKilns = kilns.some((k) => k.gen !== GEN_VERSION);
    if (floating || (!oldLogs && !oldObjects && !oldKilns)) return 0;
    const out = resettle({ logs: oldLogs ? logs : [], objects: oldObjects ? objects : { items: [], entities: [] }, place: place && place.gen !== GEN_VERSION ? place : null, kilns: oldKilns ? kilns : [] }, heightAt);
    if (oldLogs) window.localStorage.setItem(logsKey(seed), JSON.stringify({ gen: GEN_VERSION, logs: out.logs }));
    if (oldObjects) window.localStorage.setItem(worldObjectsKey(type, seed), JSON.stringify(out.objects));
    if (oldKilns) for (const [key, list] of [[kilnsKey, out.kilns.slice(0, clay.length)], [hearthsKey, out.kilns.slice(clay.length)]] as const) if (list.length) window.localStorage.setItem(key(seed, type), JSON.stringify(list));
    if (out.place) window.localStorage.setItem(placeKey(type, seed), JSON.stringify(out.place));
    return out.moved;
  } catch (e) {
    console.warn('[resettle] left as it was', e);
    return 0;
  }
};
