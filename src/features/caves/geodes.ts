import * as THREE from 'three';
import { create } from 'zustand';
import { CHUNK_SIZE_XZ, GEN_VERSION, ISO_LEVEL } from '@/constants';
import { SavedList } from '@/state/savedList';
import { hash01 } from '@core/math/noise';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { gain, inWords } from '@features/making/atHand';
import { tellInTurn } from '@features/grove/FieldNotes';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { lightOf, settle } from './caveGrowth';
import type { CaveChunk, CaveSpot } from './caveSpots';

/**
 * Geodes: round, knobbly stones on the floors of the deepest caves, hollow and
 * lined with crystals. Only a pick with an edge of bronze opens one; everything
 * else slips off with a hollow ring. Things on the land, never a change of it.
 * Which chunk has one, and where, hangs on the seed and the cave alone; those
 * that were opened are saved and stay open.
 */
export const GEODE = {
  /** So many of the chunks that have a deep enough cave hold one. */
  chance: 0.36,
  /** Rock over the cave, height of the cave (metres), and the most daylight there. */
  cover: 9, high: 2.1, dark: 0.03,
  /** Places tried in a chunk, and how far from its border they keep (metres). */
  tries: 26, edge: 2,
  size: [0.36, 0.56] as const,
  /** Blows of a pick with bronze. */
  blows: 3,
  /** Crystals in one: at least, and up to so many more. */
  crystals: 4, more: 3,
  /** How far each half turns over (radians), and the seconds it takes. */
  turns: 1.12, falls: 0.85,
};

export interface Geode {
  /** Its chunk: there is at most one in each. */
  id: string;
  x: number; y: number; z: number;
  size: number; turn: number;
  /** Its own number, 0..1: its shape's turn, its colour. */
  own: number;
  /** Daylight and the glow of plants there (`lightOf`). */
  light: number;
}

/** Violet, honey or clear as water. */
export const colourOf = (own: number): 'violet' | 'honey' | 'clear' => (own < 0.5 ? 'violet' : own < 0.75 ? 'honey' : 'clear');
export const crystalsIn = (g: Pick<Geode, 'own'>): number => GEODE.crystals + Math.floor(((g.own * 97) % 1) * (GEODE.more + 0.999));

/**
 * The geode of one chunk, or none. `wild` says whether there was air at a place before
 * anybody dug: a cellar has none. The places are tried in an order the seed gives, not the
 * shape of the cave, so that digging near one never sends it elsewhere.
 */
export function geodeIn(c: CaveChunk, spots: readonly CaveSpot[], wild: (x: number, y: number, z: number) => boolean): Geode | null {
  const h = (n: number): number => hash01(c.cx, n, c.cz, 9500);
  if (h(0) > GEODE.chance) return null;
  const wide = CHUNK_SIZE_XZ - 2 * GEODE.edge;
  for (let k = 0; k < GEODE.tries; k++) {
    const x = c.cx * CHUNK_SIZE_XZ + GEODE.edge + Math.floor(h(10 + k) * wide), z = c.cz * CHUNK_SIZE_XZ + GEODE.edge + Math.floor(h(50 + k) * wide);
    // The deepest floor of that column.
    const s = spots.filter((o) => o.x === x && o.z === z).sort((a, b) => a.floor - b.floor)[0];
    if (!s || s.cover < GEODE.cover || s.roof - s.floor < GEODE.high || s.dayDown > GEODE.dark) continue;
    // Anywhere over it: the floor itself may have been dug lower.
    let old = false;
    for (let y = s.floor + 1; y < s.roof && !old; y += 1) old = wild(x, y, z);
    if (!old) continue;
    const at = settle(c, x, s.floor + 0.7, z, -1);
    if (!at || at.ny < 0.86) continue;
    const own = h(3);
    return { id: `${c.cx},${c.cz}`, x: at.x, y: at.y, z: at.z, size: GEODE.size[0] + (GEODE.size[1] - GEODE.size[0]) * h(2), turn: h(4) * Math.PI * 2, own, light: lightOf(s.dayDown, s.glowDown) };
  }
  return null;
}

export const geodesKey = (seed: number, worldType: string): string => `vc-geodes-v1-${seed}:${worldType}`;
interface SavedGeode { id: string; gen: number }
/** One that was opened, or null when it cannot be read or lay in an older land. */
export const readGeode = (s: Partial<SavedGeode>): SavedGeode | null => (typeof s.id === 'string' && /^-?\d+,-?\d+$/.test(s.id) && s.gen === GEN_VERSION ? { id: s.id, gen: s.gen } : null);
const opened = new SavedList<SavedGeode>(geodesKey, readGeode, 2000);

/** One as it lies in the world now. */
export interface LyingGeode extends Geode {
  /** Blows it has taken. */
  hit: number;
  /** When it came open, on the clock of the picture; long ago if it was found so; null while it is whole. */
  openAt: number | null;
}

export const useGeodes = create<{ list: readonly LyingGeode[] }>(() => ({ list: [] }));

const up = new THREE.Vector3(0, 1, 0);
const sound = (kind: 'hollow' | 'crystal', loudness = 1): void => { window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind, loudness } })); };
const CHIPS: Record<ReturnType<typeof colourOf>, string> = { violet: '#8f62d0', honey: '#d9983a', clear: '#dfe8ec' };

class Geodes {
  private told = -1e9;
  get all(): readonly LyingGeode[] { return useGeodes.getState().list; }
  byId(id: string): LyingGeode | undefined { return this.all.find((g) => g.id === id); }

  bind(seed: number, worldType: string): () => void {
    const release = opened.bind(seed, worldType);
    // Those that were found before this world's list was read.
    useGeodes.setState((s) => ({ list: s.list.map((g) => ({ ...g, openAt: opened.all.some((o) => o.id === g.id) ? -1e3 : null })) }));
    return () => { release(); useGeodes.setState({ list: [] }); };
  }

  /** A chunk was looked through (again): this lies in it. */
  lies(id: string, geode: Geode | null): void {
    const was = this.byId(id);
    if (!was && !geode) return;
    const rest = this.all.filter((g) => g.id !== id);
    useGeodes.setState({ list: geode ? [...rest, { ...geode, hit: was?.hit ?? 0, openAt: was ? was.openAt : opened.all.some((o) => o.id === id) ? -1e3 : null }] : rest });
  }

  /** Out of reach: its chunk is forgotten. */
  forget(id: string): void { if (this.byId(id)) useGeodes.setState({ list: this.all.filter((g) => g.id !== id) }); }

  /** The rock under them was dug away or built up: they lie where there is ground now. */
  settle(id: string): void {
    const g = this.byId(id);
    if (!g) return;
    const y = floorAt(g.x, g.y, g.z);
    if (y !== null && Math.abs(y - g.y) > 0.02) useGeodes.setState({ list: this.all.map((o) => (o === g ? { ...g, y } : o)) });
  }

  /** A blow at `at`; `opens`: with an edge hard enough. True when it did something. */
  strike(g: LyingGeode, at: THREE.Vector3, from: THREE.Vector3, opens: boolean): boolean {
    if (g.openAt !== null) { sound('crystal', 0.4); return false; }
    sound('hollow', opens ? 1 : 0.8);
    emitImpact({ position: at, direction: from, kind: 'stone', color: '#9a8c7c', strength: opens ? 1 : 0.35, floorY: g.y });
    if (!opens) {
      if (performance.now() - this.told > 12000) { this.told = performance.now(); tellInTurn('It rings hollow, and the edge slips off. A pick with bronze would open it'); }
      return false;
    }
    const hit = g.hit + 1, open = hit >= GEODE.blows;
    useGeodes.setState({ list: this.all.map((o) => (o.id === g.id ? { ...g, hit, openAt: open ? (sharedUniforms.uTime.value as number) : null } : o)) });
    if (!open) return true;
    opened.set([...opened.all, { id: g.id, gen: GEN_VERSION }]);
    opened.write();
    sound('crystal');
    emitImpact({ position: new THREE.Vector3(g.x, g.y + g.size, g.z), direction: up, kind: 'stone', color: CHIPS[colourOf(g.own)], strength: 1.3, floorY: g.y });
    const n = crystalsIn(g);
    gain('crystal', n);
    window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: inWords(`${n} crystals. The rest stays, and glitters`) } }));
    return true;
  }
}
export const geodes = new Geodes();
if (typeof window !== 'undefined') (window as unknown as { __geodes?: unknown }).__geodes = geodes;

/** The floor under a place: from a little over it down, as far as it may fall (metres). */
export const floorAt = (x: number, y: number, z: number, reach = 7): number | null => {
  let last = terrainRuntime.densityAtWorld(x, y + 0.9, z);
  if (last === null || last > ISO_LEVEL) return null;
  for (let s = 0.7; s >= -reach; s -= 0.2) {
    const here = terrainRuntime.densityAtWorld(x, y + s, z);
    if (here === null) return null;
    if (here > ISO_LEVEL) return y + s + 0.2 * (here - ISO_LEVEL) / (here - last);
    last = here;
  }
  return null;
};
