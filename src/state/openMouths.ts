import { CHUNK_SIZE_XZ } from '@/constants';
import { awayFrom, BARE, EVERY, mouthsNear, shutMouths, type CaveAt, type CaveMouth } from '@features/terrain/logic/caveMouths';
import { felledTreesKey } from './FelledTreeStore';
import { placeKey } from './placePersistence';
import { logsKey } from './resettle';
import { worldObjectsKey } from './worldObjectsPersistence';
import { makeWorldKey } from './worldKey';
import { ropesKey } from '@features/rope/ropes';
import { laddersKey } from '@features/rope/ladders';
import { raftsKey } from '@features/raft/raft';
import { kilnsKey } from '@features/kiln/kiln';
import { hearthsKey } from '@features/hearth/hearth';
import { youngKey } from '@features/flora/trees/youngTrees';
import { sownKey } from '@features/flora/flowers/sownFlowers';

/**
 * Caves open to the sky in worlds that were begun before they did. Where the
 * player had already dug, built or left something, the mouth stays shut for
 * good; everywhere else it is there. Decided once per world, the first time it
 * is entered, and kept: a mouth never closes on somebody who moved in later.
 * In the same way the rocks at their foot (`rocksAt`) stay away from mouths
 * somebody lived at before there were any (`bare`).
 */
export const mouthsKey = (type: string, seed: number): string => `vc-mouths-v1-${seed}:${type}`;

export interface Spot { x: number; z: number; /** Where it is written down. */ y?: number }
/** How near (m) anything of the player's keeps a mouth shut; ground that was dug or picked over counts by its whole chunk. */
const NEAR = 14, NEAR_CHUNK = 7;

type Numbers = readonly number[];
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const spot = (p: unknown): Spot[] => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[2]) ? [{ x: (p as Numbers)[0], z: (p as Numbers)[2], ...(Number.isFinite(p[1]) ? { y: (p as Numbers)[1] } : {}) }] : []);
const ofPoint = (p: { x?: unknown; y?: unknown; z?: unknown } | null | undefined): Spot[] => (p && Number.isFinite(p.x) && Number.isFinite(p.z) ? [{ x: p.x as number, z: p.z as number, ...(Number.isFinite(p.y) ? { y: p.y as number } : {}) }] : []);

/** Everything a world holds that stands on its land. `read` gives a saved value by its key. */
export function spotsOf(type: string, seed: number, read: (key: string) => unknown): Spot[] {
  const logs = read(logsKey(seed)) as { logs?: unknown } | unknown[] | null;
  const objects = read(worldObjectsKey(type, seed)) as { items?: unknown; entities?: unknown } | null;
  const felled = read(felledTreesKey(type, seed)) as { trees?: unknown } | null;
  return [
    ...list(Array.isArray(logs) ? logs : logs?.logs).flatMap((l) => spot((l as { position?: unknown }).position)),
    ...list(objects?.items).flatMap((i) => spot((i as { position?: unknown }).position)),
    ...list(objects?.entities).flatMap((e) => spot((e as { p?: unknown }).p)),
    ...list(felled?.trees).flatMap((t) => { const f = t as { at?: unknown; p?: unknown }; return [...spot(f.at), ...spot(f.p)]; }),
    ...list(read(ropesKey(seed, type))).flatMap((r) => { const h = r as { at?: unknown; foot?: unknown }; return [...spot(h.at), ...spot(h.foot)]; }),
    ...list(read(laddersKey(seed, type))).flatMap((l) => spot((l as { peg?: unknown }).peg)),
    ...list(read(raftsKey(seed, type))).flatMap((r) => spot((r as { p?: unknown }).p)),
    ...[kilnsKey, hearthsKey].flatMap((key) => list(read(key(seed, type)))).flatMap((k) => spot((k as { p?: unknown }).p)),
    ...list(read(youngKey(seed, type))).flatMap((t) => ofPoint(t as Spot)),
    ...list(read(sownKey(seed, type))).flatMap((s) => ((s as { hand?: unknown }).hand ? ofPoint(s as Spot) : [])),
    ...ofPoint(read(placeKey(type, seed)) as Spot | null),
  ];
}

/** Which mouths must stay shut: near a spot, or near a chunk where something was dug or picked up. */
export function mouthsInTheWay(spots: readonly Spot[], chunks: readonly [number, number][], mouthsIn: (x0: number, z0: number, x1: number, z1: number) => readonly CaveMouth[]): string[] {
  const shut = new Set<string>();
  for (const { x, z } of spots) for (const m of mouthsIn(x - NEAR, z - NEAR, x + NEAR, z + NEAR)) if (awayFrom(m, x, z) < NEAR) shut.add(m.id);
  for (const [cx, cz] of chunks) {
    const x0 = cx * CHUNK_SIZE_XZ, z0 = cz * CHUNK_SIZE_XZ, x1 = x0 + CHUNK_SIZE_XZ, z1 = z0 + CHUNK_SIZE_XZ;
    for (const m of mouthsIn(x0 - NEAR_CHUNK, z0 - NEAR_CHUNK, x1 + NEAR_CHUNK, z1 + NEAR_CHUNK)) {
      if (shut.has(m.id)) continue;
      for (let x = x0; x <= x1; x += 4) for (let z = z0; z <= z1; z += 4) if (awayFrom(m, x, z) < NEAR_CHUNK) { shut.add(m.id); }
    }
  }
  return [...shut];
}

const read = (key: string): unknown => { try { return JSON.parse(window.localStorage.getItem(key) ?? 'null'); } catch { return null; } };
let current: readonly string[] | 'all' = [];

/** Everything of the player's that stands in a world, as it was last saved. */
export const leftIn = (type: string, seed: number): Spot[] => spotsOf(type, seed, read);

/** Chunks of a world the player has dug or built rock in. */
export const dugIn = async (type: string, seed: number): Promise<[number, number][]> => {
  const { worldDB } = await import('./WorldDB'), prefix = `${makeWorldKey(seed, type)}|`;
  const ids = await worldDB.modifications.where('chunkId').startsWith(prefix).uniqueKeys();
  return ids.map((id) => String(id).slice(prefix.length).split(',').map(Number) as [number, number]).filter((c) => c.length === 2 && c.every(Number.isFinite));
};

/** For the workers: what this world was decided to be. */
export const shutHere = (): readonly string[] | 'all' => current;
const use = (ids: readonly string[] | 'all'): void => { current = ids; shutMouths(ids); };

/** What was decided for a world; false when nothing was yet (then every mouth stays shut, to be safe). */
export function recallMouths(type: string, seed: number): boolean {
  const saved = read(mouthsKey(type, seed)) as { shut?: unknown; bare?: unknown } | null;
  if (!Array.isArray(saved?.shut)) { use('all'); return false; }
  const known = Array.isArray(saved.bare);
  use([...saved.shut.map(String), ...(known ? (saved.bare as unknown[]).map((id) => BARE + String(id)) : [BARE + EVERY])]);
  return known;
}

/**
 * Before a world is entered, with its noise already set: decides once which
 * mouths stay shut. When the changed ground cannot be read, all of them do for
 * this visit, and it is asked again the next time.
 */
export async function openMouths(type: string, seed: number, caveAt: CaveAt): Promise<void> {
  if (recallMouths(type, seed)) return;
  const before = current;
  try {
    const { worldDB } = await import('./WorldDB');
    const prefix = `${makeWorldKey(seed, type)}|`;
    // What was picked up is known by its place in the chunk's lists, and a mouth changes those.
    const [dug, picked] = await Promise.all([worldDB.modifications, worldDB.groundPickups].map((t) => t.where('chunkId').startsWith(prefix).uniqueKeys()));
    const chunks = [...new Set([...dug, ...picked])].map((id) => String(id).slice(prefix.length).split(',').map(Number) as [number, number]).filter((c) => c.length === 2 && c.every(Number.isFinite));
    shutMouths([]); // to see them all
    const lived = mouthsInTheWay(spotsOf(type, seed, read), chunks, (x0, z0, x1, z1) => mouthsNear(x0, z0, x1, z1, caveAt));
    // Opened by an earlier version of the game: what is open stays open, only without rocks where somebody lives.
    const old = before === 'all' ? null : before.filter((id) => !id.startsWith(BARE));
    const shut = old ?? lived, bare = lived.filter((id) => !shut.includes(id));
    window.localStorage.setItem(mouthsKey(type, seed), JSON.stringify({ shut, bare }));
    use([...shut, ...bare.map((id) => BARE + id)]);
  } catch (e) {
    console.warn('[mouths] stay shut this time', e);
    use(before);
  }
}
