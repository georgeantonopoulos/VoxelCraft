import * as THREE from 'three';
import { create } from 'zustand';
import { CHUNK_SIZE_XZ, GEN_VERSION, ISO_LEVEL } from '@/constants';
import { SavedList } from '@/state/savedList';
import { hash01 } from '@core/math/noise';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { gain, inWords } from '@features/making/atHand';
import { playerState } from '@core/player/PlayerState';
import { leftIn } from '@/state/openMouths';
import { tellInTurn } from '@features/grove/FieldNotes';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { lightOf, settle } from './caveGrowth';
import type { CaveChunk, CaveSpot } from './caveSpots';

/**
 * Geodes: round, knobbly stones on the floors of the deepest caves, hollow and
 * lined with crystals. Only a pick with an edge of bronze opens one; everything
 * else slips off with a hollow ring. Things on the land, never a change of it.
 * Which chunk has one, and where, hangs on the seed and the cave alone. Once found
 * it is saved where it lay, and one that was opened stays open.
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
    return { ...makeOf(c.cx, c.cz), x: at.x, y: at.y, z: at.z, light: lightOf(s.dayDown, s.glowDown) };
  }
  return null;
}
/** What it is like hangs on its chunk alone. */
const makeOf = (cx: number, cz: number): Pick<Geode, 'id' | 'size' | 'turn' | 'own'> => {
  const h = (n: number): number => hash01(cx, n, cz, 9500);
  return { id: `${cx},${cz}`, size: GEODE.size[0] + (GEODE.size[1] - GEODE.size[0]) * h(2), turn: h(4) * Math.PI * 2, own: h(3) };
};

export const geodesKey = (seed: number, worldType: string): string => `vc-geodes-v1-${seed}:${worldType}`;
/**
 * One that was found, where it lay then: pouring earth over it must not send it elsewhere. `at` is null
 * where the player had already settled when it was found: there is none, for good.
 */
export interface MetGeode { id: string; gen: number; at: [number, number, number] | null; light: number; open: boolean }
/** Null when it cannot be read or lay in an older land. */
export const readGeode = (s: Partial<MetGeode>): MetGeode | null => {
  if (typeof s.id !== 'string' || !/^-?\d+,-?\d+$/.test(s.id) || s.gen !== GEN_VERSION) return null;
  if (s.at !== null && !(Array.isArray(s.at) && s.at.length === 3 && s.at.every(Number.isFinite))) return null;
  return { id: s.id, gen: s.gen, at: s.at, light: Number.isFinite(s.light) ? s.light! : 0, open: s.open === true };
};
const met = new SavedList<MetGeode>(geodesKey, readGeode, 6000);
/** None comes to lie so near (m) anything of the player's, to the side and up or down: a house on the land above is not in its way. */
const CLEAR = 2.5, CLEAR_UP = 4;
export const inTheWay = (g: Pick<Geode, 'x' | 'y' | 'z'>, left: readonly { x: number; y?: number; z: number }[]): boolean => left.some((s) => s.y !== undefined && Math.abs(s.y - g.y) < CLEAR_UP && Math.hypot(s.x - g.x, s.z - g.z) < CLEAR);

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
  private world: { seed: number; type: string } | null = null;
  get all(): readonly LyingGeode[] { return useGeodes.getState().list; }
  byId(id: string): LyingGeode | undefined { return this.all.find((g) => g.id === id); }

  bind(seed: number, worldType: string): () => void {
    const release = met.bind(seed, worldType);
    this.world = { seed, type: worldType };
    return () => { release(); this.world = null; useGeodes.setState({ list: [] }); };
  }

  /** A chunk was looked through: what lies in it is where it lay when it was first found. `fresh` looks for one. */
  look(cx: number, cz: number, fresh: () => Geode | null): void {
    if (!this.world) return;
    const id = `${cx},${cz}`;
    let was = met.all.find((m) => m.id === id);
    if (!was) {
      const g = fresh();
      if (!g) { this.lies(id, null); return; }
      // Somebody stands right there: not now, and nothing is settled.
      if (inTheWay(g, [playerState])) { this.lies(id, null); return; }
      const taken = inTheWay(g, leftIn(this.world.type, this.world.seed));
      was = { id, gen: GEN_VERSION, at: taken ? null : [g.x, g.y, g.z], light: g.light, open: false };
      met.set([...met.all, was]);
    }
    this.lies(id, was.at && { ...makeOf(cx, cz), x: was.at[0], y: was.at[1], z: was.at[2], light: was.light });
    this.settle(id);
  }

  /** This lies in a chunk now. */
  lies(id: string, geode: Geode | null): void {
    const was = this.byId(id);
    if (!was && !geode) return;
    const rest = this.all.filter((g) => g.id !== id);
    useGeodes.setState({ list: geode ? [...rest, { ...geode, hit: was?.hit ?? 0, openAt: was ? was.openAt : met.all.some((o) => o.id === id && o.open) ? -1e3 : null }] : rest });
  }

  /** Out of reach: its chunk is forgotten. */
  forget(id: string): void { if (this.byId(id)) useGeodes.setState({ list: this.all.filter((g) => g.id !== id) }); }

  /** The rock under them was dug away or built up: they lie where there is ground now. */
  settle(id: string): void {
    const g = this.byId(id);
    if (!g) return;
    const y = floorAt(g.x, g.y, g.z);
    // An open one is looked at again in any case: the ground may be gone under one half only.
    if (g.openAt !== null || (y !== null && Math.abs(y - g.y) > 0.02)) useGeodes.setState({ list: this.all.map((o) => (o === g ? { ...g, y: y ?? g.y } : o)) });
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
    met.set([...met.all.filter((m) => m.id !== g.id), { id: g.id, gen: GEN_VERSION, at: [g.x, g.y, g.z], light: g.light, open: true }]);
    met.write();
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
export const floorAt = (x: number, y: number, z: number, reach = 40): number | null => {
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
