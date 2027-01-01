import { floorAt, geodes } from '@features/caves/geodes';
import { RiverCurrent } from '@features/terrain/logic/waterFlow';
import { standing } from '@features/creatures/wildlife/trout';
import type { Group, WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { YOUNG } from '@features/creatures/wildlife/young';
import type { Agent } from '@features/creatures/wildlife/wildlifeSim';
import { bedOfBrook } from '@features/terrain/logic/brookBed';
import { findBrooks, STRIDE } from '@features/terrain/logic/brooks';
import { mouthsNear } from '@features/terrain/logic/caveMouths';
import { tunnelAt } from '@features/terrain/logic/terrainService';
import { useCommandStore } from '@/state/CommandStore';
import * as THREE from 'three';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { beachAt } from '@features/terrain/logic/beaches';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { rollTreeCell, TREE_CELL } from '@features/terrain/logic/treePlacement';
import { findHeart } from '@features/heart/heartPlace';
import { findRing, treesRound, type StoneRing } from '@features/terrain/logic/stoneRings';
import { findNearestGroveCenter } from '@features/grove/hollowSense';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { CHUNK_SIZE_XZ, GEN_VERSION, WATER_LEVEL } from '@/constants';
import { sownFlowers } from '@features/flora/flowers/sownFlowers';
import { youngTrees } from '@features/flora/trees/youngTrees';
import { useLogStore, type LogData } from '@/state/LogStore';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';
import { ItemType } from '@/types';
import { useWorldStore } from '@/state/WorldStore';
import { newKiln } from '@features/kiln/kiln';
import { chimneyFor, newHearth } from '@features/hearth/hearth';
import { Hearth, hearthsBuilt, useHearths } from '@features/hearth/hearths';
import { Kiln, kilns, useKilns } from '@features/kiln/kilns';
import { HOOK, type ForageKind } from '@features/making/makings';
import { lyingQuat, uprightQuat } from '@features/building/logic/pieceFrame';
import type { WeatherPhase } from '@/state/WeatherStore';
import type { VcTestApi } from './TestHarness';
import { buildLogHut } from './buildHut';
import { logBodies } from '@features/building/components/Log';
import { physicsItemBodies } from '@/state/physicsItemBodies';

/**
 * Named starting situations for test mode (`?test=<name>`). A scenario picks
 * the world, seed, time and weather, where to stand (from pure world
 * functions, before any chunk loads, so the terrain streams in around it),
 * what to carry, and an optional setup that runs once the scene is ready.
 * URL parameters override every default.
 */
export interface SpawnSpot {
  x: number;
  z: number;
  /** Radians; 0 looks down -Z. */
  yaw?: number;
  pitch?: number;
}

export interface Scenario {
  description: string;
  world?: WorldType;
  seed?: number;
  /** Hour of day (see orbitAngleForHour). */
  time?: number;
  weather?: WeatherPhase;
  give?: string[];
  spawn?: () => SpawnSpot | null;
  setup?: (t: VcTestApi) => Promise<void> | void;
}

/** Seed used when neither the scenario nor the URL names one. */
export const DEFAULT_TEST_SEED = 1337;
const ORIGIN = 16;

/** Yaw that looks from (x, z) toward (tx, tz). */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** First spot outward from the origin (rings of `step` m) where `test` returns a result. */
function searchOut<T>(maxR: number, step: number, test: (x: number, z: number) => T | null, from: [number, number] = [ORIGIN, ORIGIN]): T | null {
  for (let r = 0; r <= maxR; r += step) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const hit = test(Math.round(from[0] + Math.cos(a) * r), Math.round(from[1] + Math.sin(a) * r));
      if (hit) return hit;
    }
  }
  return null;
}

/** A view over the land from (x, z): the direction whose ground falls away most (never into a hillside). */
export const openViewYaw = (x: number, z: number): number => {
  let best = 0, bestScore = Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    let score = 0;
    for (const d of [8, 18, 30, 45]) score += TerrainService.getHeightAt(x + dx * d, z + dz * d);
    if (score < bestScore) { bestScore = score; best = yawToward(x, z, x + dx, z + dz); }
  }
  return best;
};

const DIRS = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2);

/** Dry land a little above the water line with open water ahead. */
const shoreSpot = (riverOnly: boolean, fits?: (x: number, z: number) => boolean): SpawnSpot | null =>
  searchOut(riverOnly ? 1200 : 3600, riverOnly ? 6 : 12, (x, z) => {
    if (!riverOnly && BiomeManager.getClimate(x, z).continent > 0.2) return null; // inland: only rivers here
    const h = TerrainService.getHeightAt(x, z);
    if (h < WATER_LEVEL + 0.6 || h > WATER_LEVEL + 3 || (fits && !fits(x, z))) return null;
    for (const a of DIRS) {
      const dx = Math.cos(a), dz = Math.sin(a);
      const wx = x + dx * 12, wz = z + dz * 12;
      if (TerrainService.getHeightAt(wx, wz) > WATER_LEVEL - 1.2) continue;
      if (TerrainService.getHeightAt(x + dx * 24, z + dz * 24) > WATER_LEVEL - 0.5) continue;
      const there = columnInfo(wx, wz);
      if (riverOnly ? Math.abs(there.river) > there.riverHalf : Math.abs(there.river) < 90 || columnInfo(x + dx * 140, z + dz * 140).height > WATER_LEVEL - 3) continue;
      return { x, z, yaw: yawToward(x, z, wx, wz), pitch: -0.18 };
    }
    return null;
  });

/** The kinds of the trees that stand within `reach` metres. */
const treesNear = (x: number, z: number, reach: number): TreeType[] => {
  const out: TreeType[] = [], c = (v: number) => Math.floor(v / TREE_CELL);
  for (let i = c(x - reach); i <= c(x + reach); i++) for (let k = c(z - reach); k <= c(z + reach); k++) {
    const t = rollTreeCell(i * TREE_CELL, k * TREE_CELL);
    if (t && Math.hypot(i * TREE_CELL + t.offX - x, k * TREE_CELL + t.offZ - z) < reach) out.push(t.kind);
  }
  return out;
};

/** Open ground at (x, z) from which (tx, tz) can be seen: no tree within a few metres, no rise in between. */
const sees = (x: number, z: number, tx: number, tz: number, eye = 2): boolean => {
  const y0 = columnInfo(x, z).height + eye, y1 = columnInfo(tx, tz).height + 1;
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    if (columnInfo(x + (tx - x) * t, z + (tz - z) * t).height > y0 + (y1 - y0) * t) return false;
  }
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    if (rollTreeCell(Math.floor(x / TREE_CELL + i) * TREE_CELL - 2, Math.floor(z / TREE_CELL + j) * TREE_CELL - 2)) return false;
  }
  return true;
};

/** Loaded-chunk hollow nearest to (x, z): world position (Y is the stump base). */
const nearestLoadedHollow = (x: number, z: number): THREE.Vector3 | null => {
  let best: THREE.Vector3 | null = null;
  let bestD = Infinity;
  for (const key of chunkDataManager.getLoadedKeys()) {
    const chunk = chunkDataManager.getChunk(key);
    const packed = chunk?.rootHollowPositions;
    if (!chunk || !packed) continue;
    for (let i = 0; i + 5 < packed.length; i += 6) {
      const hx = packed[i] + chunk.cx * CHUNK_SIZE_XZ;
      const hz = packed[i + 2] + chunk.cz * CHUNK_SIZE_XZ;
      const d = (hx - x) ** 2 + (hz - z) ** 2;
      if (d < bestD) { bestD = d; best = new THREE.Vector3(hx, packed[i + 1], hz); }
    }
  }
  return best;
};

/** The nearest level place without a trunk or a bough to build into. */
const clearOfTrees = (from: { x: number; z: number }): { x: number; z: number } => {
  const trees: [number, number][] = [];
  for (const key of chunkDataManager.getLoadedKeys()) {
    const chunk = chunkDataManager.getChunk(key), tp = chunk?.treePositions;
    if (chunk && tp) for (let i = 0; i + 4 < tp.length; i += 5) trees.push([tp[i] + chunk.cx * CHUNK_SIZE_XZ, tp[i + 2] + chunk.cz * CHUNK_SIZE_XZ]);
  }
  let best = { x: from.x, z: from.z }, bestScore = Infinity;
  for (let dx = -28; dx <= 28; dx += 2) for (let dz = -28; dz <= 28; dz += 2) {
    const x = from.x + dx, z = from.z + dz, near = Math.min(20, ...trees.map(([tx, tz]) => Math.hypot(tx - x, tz - z)));
    const hs = [[0, 0], [-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6], [0, 1.6], [0, -1.6]].map(([a, b]) => TerrainService.getHeightAt(x + a, z + b));
    const slope = Math.max(...hs) - Math.min(...hs);
    if (Math.min(...hs) < WATER_LEVEL + 1.5) continue;
    const score = slope * 20 + Math.max(0, 7 - near) * 4 + Math.hypot(dx, dz) * 0.05;
    if (score < bestScore) { bestScore = score; best = { x, z }; }
  }
  return best;
};

/** Level ground five metres and a half from a boulder that lies on the land, or null: none about. */
const besideBoulder = (from: { x: number; z: number }): { x: number; z: number; rock: { x: number; z: number } } | null => {
  let best: { x: number; z: number; rock: { x: number; z: number } } | null = null, bestScore = 1.6;
  for (const key of chunkDataManager.getLoadedKeys()) {
    const chunk = chunkDataManager.getChunk(key), rocks = chunk?.largeRockPositions;
    if (chunk && rocks) for (let i = 0; i + 5 < rocks.length; i += 6) { // x, y, z, radius, variant, seed
      const rock = { x: rocks[i] + chunk.cx * CHUNK_SIZE_XZ, z: rocks[i + 2] + chunk.cz * CHUNK_SIZE_XZ };
      if (Math.hypot(rock.x - from.x, rock.z - from.z) > 75 || Math.abs(rocks[i + 1] - TerrainService.getHeightAt(rock.x, rock.z)) > 1.2) continue; // most lie in caves
      for (const a of DIRS) {
        const x = rock.x + Math.cos(a) * 5.5, z = rock.z + Math.sin(a) * 5.5, h = TerrainService.getHeightAt(x, z);
        if (h < WATER_LEVEL + 1) continue;
        const score = Math.max(...DIRS.map((b) => Math.abs(TerrainService.getHeightAt(x + Math.cos(b) * 6, z + Math.sin(b) * 6) - h)));
        if (score < bestScore) { bestScore = score; best = { x, z, rock }; }
      }
    }
  }
  return best;
};

/** The open spot with the most loaded trees within 10 m (trees are stride 5, chunk-local x, y, z). */
const densestTrees = (x: number, z: number): { x: number; z: number } | null => {
  const trees: [number, number][] = [];
  for (const key of chunkDataManager.getLoadedKeys()) {
    const chunk = chunkDataManager.getChunk(key);
    const tp = chunk?.treePositions;
    if (!chunk || !tp) continue;
    for (let i = 0; i + 4 < tp.length; i += 5) trees.push([tp[i] + chunk.cx * CHUNK_SIZE_XZ, tp[i + 2] + chunk.cz * CHUNK_SIZE_XZ]);
  }
  let best: { x: number; z: number } | null = null, bestN = 0;
  for (let gx = x - 64; gx <= x + 64; gx += 4) {
    for (let gz = z - 64; gz <= z + 64; gz += 4) {
      let n = 0, blocked = false;
      for (const [tx, tz] of trees) {
        const d = (tx - gx) ** 2 + (tz - gz) ** 2;
        if (d < 2.5 ** 2) { blocked = true; break; } // not inside a trunk
        if (d < 100) n++;
      }
      if (!blocked && n > bestN && TerrainService.getHeightAt(gx, gz) > WATER_LEVEL + 0.5) { bestN = n; best = { x: gx, z: gz }; }
    }
  }
  return best;
};

/**
 * An air pocket under solid rock near (x, z): a column with at least 4 m of
 * rock overhead, then 2.5 m of air, then a floor. Needs the chunks loaded.
 */
const findCaveNear = (x: number, z: number): THREE.Vector3 | null => {
  for (let r = 0; r <= 40; r += 2) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 2));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const cx = Math.round(x + Math.cos(a) * r), cz = Math.round(z + Math.sin(a) * r);
      const top = TerrainService.getHeightAt(cx, cz);
      let rock = 0, air = 0;
      for (let y = Math.floor(top) - 1; y > top - 60; y--) {
        const solid = terrainRuntime.isSolidAtWorld(cx + 0.5, y + 0.5, cz + 0.5);
        if (solid == null) break;
        if (solid) {
          if (air >= 3 && rock >= 4) return new THREE.Vector3(cx + 0.5, y + 1 + 0.9, cz + 0.5);
          rock += 1; air = 0;
        } else if (rock >= 4) {
          air += 1;
        }
      }
    }
  }
  return null;
};

/** Offsets from the player: forward along the view, right across it. */
const frameAt = (t: VcTestApi) => {
  const p = t.player();
  const yaw = t.camera().yaw;
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const at = (f: number, r: number) => new THREE.Vector3(p.x, 0, p.z).addScaledVector(fwd, f).addScaledVector(right, r);
  return { fwd, right, at };
};

/** One animal in front of the camera: metres ahead and to the right, turned by `turn` radians from facing away. */
interface Cast { who: string; /** Metres per second, straight ahead. */ speed?: number; ahead: number; right?: number; turn?: number; state?: string; up?: number; pose?: object }
type Hold = (list: { kind: string; x: number; z: number; yaw: number; state?: string; pose: object }[]) => void;

/** Stand animals still in front of the camera (steps: `__animals([{ who: 'stag', ahead: 3 }])`). */
const placeAnimals = (t: VcTestApi, cast: Cast[]): void => {
  const { at, fwd } = frameAt(t);
  const life = (window as unknown as { __wildlife?: { hold: Hold; groups: { members: { y: number }[] }[] } }).__wildlife;
  if (!life) throw new Error('no wildlife in this scene');
  life.hold(cast.map(({ who, speed = 0, ahead, right = 0, turn = 1.9, state = 'alert', pose = {} }) => {
    const p = at(ahead, right);
    const kind = who === 'doe' || who === 'stag' || who === 'fawn' ? 'deer' : who === 'piglet' ? 'boar' : who.replace(/^(butterfly|bird).*/, '$1');
    const yaw = Math.atan2(fwd.x, fwd.z) + turn;
    return { kind, x: p.x, z: p.z, yaw, state, pose: { amp: 0, head: 0, species: who, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, ...pose } };
  }));
  cast.forEach((c, i) => { if (c.up !== undefined) life.groups[i].members[0].y = t.player().y + c.up; });
};

/** A mother and her young, living on from there. Whoever stands nearer than they like has them run. */
const placeFamily = (t: VcTestApi, kind: 'deer' | 'boar', metres: number, count: number, right: number): void => {
  const { at, fwd } = frameAt(t), yaw = Math.atan2(fwd.x, fwd.z) - Math.PI / 2, Y = YOUNG[kind]!;
  const life = (window as unknown as { __wildlife?: { hold: Hold; release: () => void; groups: { members: Partial<Agent>[]; timer: number; tires?: number }[] } }).__wildlife;
  if (!life) throw new Error('no wildlife in this scene');
  life.hold(Array.from({ length: count + 1 }, (_, i) => { const p = i ? at(metres - 0.8 + (i % 2) * 0.5, right - 0.8 + i * 0.55) : at(metres, right); return { kind, x: p.x, z: p.z, yaw, state: 'graze', pose: { species: i ? Y.species : Y.of, seed: (i * 0.37 + 0.2) % 1 } }; }));
  const [g] = life.groups;
  g.members = life.groups.flatMap((o) => o.members);
  for (const a of g.members.slice(1)) a.mother = g.members[0] as Agent;
  life.groups.length = 1;
  life.release();
  Object.assign(g, { timer: 300, tires: 999 });
};

/** A pack across the view, on its way from left to right, and living on from there. */
const placePack = (t: VcTestApi, metres: number, state: string, count: number, right: number): void => {
  const { at, fwd } = frameAt(t), yaw = Math.atan2(fwd.x, fwd.z) - Math.PI / 2;
  const life = (window as unknown as { __wildlife?: { hold: Hold; release: () => void; groups: { members: object[]; tx: number; tz: number; timer: number; hunger?: number }[] } }).__wildlife;
  if (!life) throw new Error('no wildlife in this scene');
  life.hold(Array.from({ length: count }, (_, i) => { const p = at(metres, right - i * 2.1); return { kind: 'wolf', x: p.x, z: p.z, yaw, state, pose: { species: 'wolf', seed: (i * 0.37 + 0.2) % 1 } }; }));
  const [pack] = life.groups, to = at(metres, 40);
  pack.members = life.groups.flatMap((g) => g.members);
  life.groups.length = 1;
  life.release();
  Object.assign(pack, { tx: to.x, tz: to.z, timer: 60, hunger: 0 });
};

const q4 = (q: THREE.Quaternion): [number, number, number, number] => [q.x, q.y, q.z, q.w];

export const SCENARIOS: Record<string, Scenario> = {
  meadow: {
    description: 'Default world at the usual spawn, mid-morning, clear.',
  },
  forest: {
    description: 'Standing among the densest trees near spawn (leaf shading, sticks).',
    give: ['axe'],
    // Head for the leafiest land nearby, then into the thickest trees that actually grew.
    spawn: () => {
      let best: SpawnSpot | null = null, bestCover = 0;
      searchOut(700, 16, (x, z) => {
        if (TerrainService.getHeightAt(x, z) < WATER_LEVEL + 2) return null;
        const c = BiomeManager.getGround(x, z).climate;
        const cover = BiomeManager.getTreeCover(c.temp, c.humid, c.erosion, BiomeManager.getBiomeAt(x, z));
        if (cover > bestCover) { bestCover = cover; best = { x, z }; }
        return null;
      });
      return best;
    },
    setup: async (t) => {
      const p = t.player();
      const spot = densestTrees(p.x, p.z);
      if (spot && Math.hypot(spot.x - p.x, spot.z - p.z) > 3) await t.goto(spot.x, spot.z);
    },
  },
  animals: {
    description: 'Open level ground with a stag, two does and a hare standing in front (`__animals([...])` places others).',
    spawn: () => searchOut(900, 8, (x, z) => {
      const h = TerrainService.getHeightAt(x, z);
      if (h < WATER_LEVEL + 2 || BiomeManager.getBiomeAt(x, z) === 'BEACH') return null;
      const c = BiomeManager.getGround(x, z).climate;
      if (BiomeManager.getTreeCover(c.temp, c.humid, c.erosion, BiomeManager.getBiomeAt(x, z)) > 0.25) return null;
      for (const a of DIRS) for (const d of [3, 6, 9]) if (Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) - h) > 0.09 * d + 0.15) return null;
      return { x, z, yaw: openViewYaw(x, z) };
    }),
    setup: async (t) => {
      (window as unknown as { __animals: (cast: Cast[]) => void }).__animals = (cast) => placeAnimals(t, cast);
      await t.wait(1200); // their files
      placeAnimals(t, [{ who: 'stag', ahead: 5.5, right: -1.2, turn: 1.8 }, { who: 'doe', ahead: 6.5, right: 2, turn: -2.1, state: 'graze' }, { who: 'doe', ahead: 9, right: 0.6, turn: 1.2 }, { who: 'hare', ahead: 2.6, right: 0.9, turn: 2.2 }]);
      await t.wait(800);
    },
  },
  family: {
    description: 'Open ground, a doe with her fawn 26 m off, living (`__family(\'boar\', metres, count)` for a sow and piglets).',
    spawn: () => SCENARIOS.animals.spawn!() as SpawnSpot | null,
    setup: async (t) => {
      const put = (kind: 'deer' | 'boar' = 'deer', metres = 26, count = YOUNG[kind]!.litter[1], right = 0) => placeFamily(t, kind, metres, count, right);
      (window as unknown as { __family: typeof put }).__family = put;
      await t.wait(1200); // their files
      put();
      await t.wait(1500);
    },
  },
  friends: {
    description: 'Open ground, berries and roast fish in the pack, a doe 12 m ahead with another behind it (`__animals`, then `__wildlife.release()` for others).',
    give: ['berries:9', 'roast:9', 'whistle'],
    spawn: () => SCENARIOS.animals.spawn!() as SpawnSpot | null,
    setup: async (t) => {
      (window as unknown as { __animals: (cast: Cast[]) => void }).__animals = (cast) => placeAnimals(t, cast);
      await t.wait(1200);
      placeAnimals(t, [{ who: 'doe', ahead: 12, right: 0.5, turn: 1.2, state: 'graze' }, { who: 'doe', ahead: 17, right: 4, turn: -2, state: 'graze' }]);
      (window as unknown as { __wildlife: { release: () => void } }).__wildlife.release();
    },
  },
  yard: {
    description: 'Open ground with walls of logs, corners to run into and a boulder (`check-animals.mjs` drives animals through it). `__yard` is its middle.',
    spawn: () => searchOut(1400, 8, (x, z) => {
      const h = TerrainService.getHeightAt(x, z);
      if (h < WATER_LEVEL + 2 || BiomeManager.getBiomeAt(x, z) === 'BEACH') return null;
      for (const a of DIRS) for (const d of [4, 8, 12]) if (Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) - h) > 0.07 * d + 0.2) return null;
      return { x, z, yaw: openViewYaw(x, z) };
    }),
    setup: async (t) => {
      const by = besideBoulder(t.player()), c = by ?? clearOfTrees(t.player()), logs: LogData[] = [];
      // A wall of three metres from (x, z), its way in degrees, five logs high.
      const wall = (dx: number, dz: number, way: number) => {
        const a = THREE.MathUtils.degToRad(way), along = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), q = lyingQuat(along), x = c.x + dx, z = c.z + dz;
        if (by && Math.hypot(by.rock.x - x, by.rock.z - z) < 3) return;
        const low = Math.min(...[-1.4, 0, 1.4].map((k) => t.groundAt(x + along.x * k, z + along.z * k)));
        for (let i = 0; i < 5; i++) logs.push({ id: `yard-${logs.length}`, kind: 'log', state: 'placed', length: 3, radius: 0.2, bark: '#5b4a38', position: [x, low + 0.15 + i * 0.38, z], rotation: q4(q) });
      };
      for (const [dx, dz, way] of [[-4.5, 0, 0], [-4.5, 3, 0], [-3, 4.6, 90], [4.5, 1, 20], [5, -2, 0], [0, -6, 90], [3, -6.2, 80], [1, 7, 60], [-7, -5, 45]]) wall(dx, dz, way);
      useLogStore.getState().addLogs(logs);
      (window as unknown as { __yard: object }).__yard = c;
      await t.goto(c.x, c.z);
      await t.wait(600);
    },
  },
  shore: {
    description: 'On a low shore looking out over open water.',
    spawn: () => shoreSpot(false),
  },
  pebbles: {
    description: 'On a pebble beach by open water. `__beach.at(x, z)` says what kind a beach is.',
    spawn: () => shoreSpot(false, (x, z) => { const b = beachAt(x, z); return b.pebble > 0.9 && b.sea > 0.9; }),
  },
  river: {
    description: 'On a river bank looking across the water (current, ripples).',
    spawn: () => shoreSpot(true),
  },
  gums: {
    description: 'Among the river gums on a bank, looking over the water.',
    spawn: () => shoreSpot(true, (x, z) => !treesNear(x, z, 3).length && treesNear(x, z, 20).filter((k) => k === TreeType.GUM).length >= 4),
  },
  brook: {
    description: 'Beside a brook, a third of the way up from its mouth, looking up along it.',
    spawn: () => {
      const found = [[0, 0], [-1, 0], [0, -1], [-1, -1]].flatMap(([x, z]) => findBrooks(x, z));
      const p = found.sort((a, b) => b.points.length - a.points.length)[0]?.points;
      if (!p) return null;
      const n = p.length / STRIDE, at = (i: number) => ({ x: p[i * STRIDE], z: p[i * STRIDE + 1] });
      // On the bank, and not in a tree.
      const stand = (i: number): SpawnSpot => {
        const a = at(i), b = at(i - 9), yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        return { x: a.x + Math.cos(yaw) * 2.6, z: a.z - Math.sin(yaw) * 2.6, yaw: yaw + 0.25, pitch: -0.32 };
      };
      const from = Math.floor(n * 0.66);
      for (let i = from; i > n * 0.3 && i > 9; i--) { const s = stand(i); if (!treesNear(s.x, s.z, 3.5).length) return s; }
      return stand(from);
    },
  },
  falls: {
    description: 'Below the highest fall of a brook near by, looking up at it. `__falls()` lists them all.',
    spawn: () => {
      const all = [[0, 0], [-1, 0], [0, -1], [-1, -1]].flatMap(([x, z]) => findBrooks(x, z)).flatMap((b) => bedOfBrook(b).ledges).sort((a, b) => b.drop * b.half - a.drop * a.half);
      for (const l of all) for (const s of [1, -1]) {
        const x = l.x + l.dx * 3.4 - l.dz * 1.3 * s, z = l.z + l.dz * 3.4 + l.dx * 1.3 * s;
        if (!treesNear(x, z, 2.5).length) return { x, z, yaw: Math.atan2(-(l.x - x), -(l.z - z)), pitch: -0.3 };
      }
      return null;
    },
  },
  afloat: {
    description: 'On a river bank; logs, boards, sticks, an axe head and stones have just been dropped in. `__afloat()` tells where each is now.',
    // At the water's edge: down the bank from the river scene.
    spawn: () => {
      const s = shoreSpot(true);
      if (!s) return null;
      const dx = -Math.sin(s.yaw ?? 0), dz = -Math.cos(s.yaw ?? 0);
      let { x, z } = s;
      for (let i = 0; i < 40 && TerrainService.getHeightAt(x + dx * 0.4, z + dz * 0.4) > WATER_LEVEL + 0.25; i++) { x += dx * 0.4; z += dz * 0.4; }
      return { ...s, x, z, pitch: -0.3 };
    },
    setup: (t) => {
      const { fwd, right, at } = frameAt(t), bark = '#5b4a38', y = WATER_LEVEL + 1.6;
      const piece = (id: string, kind: LogData['kind'], length: number, radius: number, d: number, side: number, rotation: LogData['rotation']): LogData => {
        const p = at(d, side);
        return { id, kind, state: 'loose', length, radius, bark, position: [p.x, y, p.z], rotation };
      };
      useLogStore.getState().addLogs([
        piece('afloat-log', 'log', 3, 0.2, 5, 0, q4(lyingQuat(fwd))),
        piece('afloat-upright', 'log', 2.4, 0.16, 7, 2.5, q4(uprightQuat(fwd))),
        piece('afloat-plank', 'plank', 1.8, 0.13, 4.4, -2.2, q4(lyingQuat(right))),
      ]);
      const things = usePhysicsItemStore.getState();
      ([[ItemType.STICK, 3.4, 1.4], [ItemType.STICK, 4, 2.4], [ItemType.STONE, 3, 0.6], [ItemType.AXE, 4, -0.9], [ItemType.FLORA, 3.2, -0.6]] as const)
        .forEach(([type, d, side], i) => { const p = at(d, side); things.spawnItem(type, [p.x, y, p.z], [0, 0, 0], undefined, `afloat-${type}-${i}`); });
      (window as unknown as { __afloat?: () => Record<string, number[]> }).__afloat = () => {
        const out: Record<string, number[]> = {};
        const tell = (id: string, b: { isValid(): boolean; translation(): { x: number; y: number; z: number } } | null | undefined) => { if (id.startsWith('afloat') && b?.isValid()) { const v = b.translation(); out[id] = [v.x, v.y - WATER_LEVEL, v.z].map((n) => Math.round(n * 100) / 100); } };
        logBodies.forEach((b, id) => tell(id, b));
        physicsItemBodies.forEach((get, id) => tell(id, get()));
        return out;
      };
      const mid = at(5, 0);
      t.lookAt(mid.x, WATER_LEVEL, mid.z);
    },
  },
  pike: {
    description: 'Under water in the river, a pike a little way ahead and a school of fish beyond it. `__pike(metres, fishMetres)` puts them down again.',
    spawn: () => shoreSpot(true),
    setup: async (t) => {
      const { at } = frameAt(t), floor = (x: number, z: number) => TerrainService.getHeightAt(x, z);
      // The deepest water off this bank, and from there the way that stays deepest.
      let mid = at(12, 0), way = 0, most = 0;
      for (let d = 8; d < 30; d += 2) { const p = at(d, 0); if (floor(p.x, p.z) < floor(mid.x, mid.z)) mid = p; }
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2, deep = Math.min(...[2, 4, 6, 8].map((r) => WATER_LEVEL - floor(mid.x + Math.sin(a) * r, mid.z + Math.cos(a) * r)));
        if (deep > most) { most = deep; way = a; }
      }
      t.fly(true);
      t.teleport(mid.x, Math.max(floor(mid.x, mid.z) + 1.1, WATER_LEVEL - 2.4), mid.z);
      await t.wait(1500);
      t.lookAt(mid.x + Math.sin(way) * 6, Math.max(floor(mid.x, mid.z) + 0.9, WATER_LEVEL - 2.4), mid.z + Math.cos(way) * 6);
      await t.frames(3);
      const put = (metres = 4, fishMetres = 8) => {
        const f = frameAt(t), life = (window as unknown as { __wildlife?: { hold: Hold; release: () => void; groups: { kind: string; timer: number; hunger?: number; leave?: number; members: { x: number; y: number; z: number }[] }[] } }).__wildlife;
        if (!life) throw new Error('no wildlife in this scene');
        const yaw = Math.atan2(f.fwd.x, f.fwd.z), a = f.at(metres, -0.6);
        life.hold([{ kind: 'pike', x: a.x, z: a.z, yaw: yaw + 1.3, state: 'lurk', pose: {} }, ...Array.from({ length: 4 }, (_, i) => { const p = f.at(fishMetres + i * 0.35, (i % 2) * 0.5 + 1); return { kind: 'fish', x: p.x, z: p.z, yaw: yaw + 1.6, state: 'swim', pose: { seed: (i * 0.37 + 0.2) % 1 } }; })]);
        const school = life.groups.filter((g) => g.kind === 'fish'), [pike] = life.groups;
        school[0].members = school.flatMap((g) => g.members);
        for (const m of [...school[0].members, ...pike.members]) m.y = Math.max(floor(m.x, m.z) + 0.5, WATER_LEVEL - 2.2);
        life.groups.splice(0, life.groups.length, pike, school[0]);
        Object.assign(pike, { timer: 60, hunger: 1, leave: 3 });
      };
      (window as unknown as { __pike: typeof put }).__pike = put;
      put();
    },
  },
  frogs: {
    description: 'On a river bank, five frogs sitting before you. `__frogs.all`, `.song = 1` makes them sing, `.hold = true` stops them, `__frogsHere(metres)` puts them down again.',
    spawn: () => shoreSpot(true, (x, z) => !treesNear(x, z, 3).length),
    setup: async (t) => {
      type Debug = { all: unknown[]; put: (x: number, z: number, yaw?: number) => { x: number; z: number }; seat: (x: number, z: number) => boolean };
      const frogs = (window as unknown as { __frogs?: Debug }).__frogs;
      if (!frogs) return;
      const p = t.player();
      let first: { x: number; z: number } | null = null;
      for (let d = 3; d < 26 && !first; d += 0.5) for (let i = 0; i < 40 && !first; i++) { const a = (i / 40) * Math.PI * 2, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d; if (frogs.seat(x, z)) first = { x, z }; }
      if (!first) return;
      const at = first, l = Math.hypot(p.x - at.x, p.z - at.z);
      const put = (metres = 1.6) => {
        frogs.all.length = 0;
        for (let i = 0, n = 0; i < 300 && n < 5; i++) { const x = at.x + (Math.random() - 0.5) * 2.4, z = at.z + (Math.random() - 0.5) * 2.4; if (frogs.seat(x, z)) { frogs.put(x, z, Math.random() * 6.28); n++; } }
        t.teleport(at.x + ((p.x - at.x) / l) * metres, TerrainService.getHeightAt(at.x + ((p.x - at.x) / l) * metres, at.z + ((p.z - at.z) / l) * metres) + 1.2, at.z + ((p.z - at.z) / l) * metres);
      };
      (window as unknown as { __frogsHere: typeof put }).__frogsHere = put;
      put(4);
      await t.settle();
      put(4);
      t.lookAt(at.x, TerrainService.getHeightAt(at.x, at.z), at.z);
    },
  },
  demoiselles: {
    description: 'On a river bank by day, a rod in hand, five demoiselles on the flowers before you. `__demoiselles.all`, `.put(x, z, male)`, `.hold = true` stops them, `await __demoiselleHere(metres)` goes up to one.',
    spawn: () => shoreSpot(true, (x, z) => !treesNear(x, z, 3).length),
    setup: async (t) => {
      type One = { x: number; y: number; z: number; left: number };
      type Debug = { all: One[]; put: (x: number, z: number, male?: boolean) => One | null };
      const flies = (window as unknown as { __demoiselles?: Debug }).__demoiselles;
      if (!flies) return;
      const p = t.player();
      flies.all.length = 0;
      for (let d = 2; d < 28 && flies.all.length < 5; d += 0.5) for (let i = 0; i < 24 && flies.all.length < 5; i++) {
        const a = (i / 24) * Math.PI * 2, by = flies.all[0], x = by ? by.x + Math.sin(a) * 2 : p.x + Math.sin(a) * d, z = by ? by.z + Math.cos(a) * 2 : p.z + Math.cos(a) * d;
        flies.put(x, z, flies.all.length !== 1);
      }
      const here = async (metres = 1.4): Promise<One | undefined> => {
        const f = flies.all[0]; if (!f) return undefined;
        // From the land's side, so that the water lies behind it.
        let best = 0, most = -99;
        for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, h = TerrainService.getHeightAt(f.x + Math.sin(a) * metres, f.z + Math.cos(a) * metres) - TerrainService.getHeightAt(f.x - Math.sin(a) * 3, f.z - Math.cos(a) * 3); if (h > most) { most = h; best = a; } }
        const x = f.x + Math.sin(best) * metres, z = f.z + Math.cos(best) * metres;
        t.teleport(x, TerrainService.getHeightAt(x, z) + 1.2, z);
        await t.wait(500);
        t.lookAt(f.x, f.y, f.z);
        return f;
      };
      (window as unknown as { __demoiselleHere: typeof here }).__demoiselleHere = here;
      await here(1.6);
    },
  },
  trout: {
    description: 'On a river bank, two trout living in their places before it (`__trout()` = where they are, `__trout(metres)` puts them down again).',
    spawn: () => shoreSpot(true, (x, z) => !treesNear(x, z, 3).length),
    setup: async (t) => {
      const life = (window as unknown as { __wildlife?: { hold: Hold; release: () => void; groups: Group[] } }).__wildlife;
      if (!life) throw new Error('no wildlife in this scene');
      const river = new RiverCurrent(), pull = { vx: 0, vz: 0 };
      const world = { groundAt: (x: number, z: number) => TerrainService.getHeightAt(x, z), waterAt: (x: number, z: number) => (TerrainService.getHeightAt(x, z) < WATER_LEVEL ? WATER_LEVEL : null), current: (x: number, z: number) => { river.at(x, z, pull); return { x: pull.vx, z: pull.vz }; } } as unknown as WildlifeWorld;
      const put = (metres?: number) => {
        if (metres !== undefined) {
          // The best places within a cast, from where one stands.
          const f = frameAt(t), found: { x: number; z: number; worth: number }[] = [];
          for (let side = -5; side <= 5; side += 0.5) for (let d = metres - 1.5; d <= metres + 1.5; d += 0.5) { const p = f.at(d, side); found.push({ x: p.x, z: p.z, worth: standing(p.x, p.z, world) }); }
          found.sort((a, b) => b.worth - a.worth);
          const a = found[0], b = found.find((o) => Math.hypot(o.x - a.x, o.z - a.z) > 2.5) ?? a;
          life.hold([a, b].map((p) => { const c = world.current!(p.x, p.z); return { kind: 'trout', x: p.x, z: p.z, yaw: Math.atan2(-c.x, -c.z), state: 'swim', pose: {} }; }));
          for (const g of life.groups) for (const m of g.members) { m.y = world.groundAt(m.x, m.z) + 0.5; m.home = { x: m.x, z: m.z }; }
          life.release();
        }
        return life.groups.filter((g) => g.kind === 'trout').flatMap((g) => g.members).map((m) => ({ x: m.x, y: m.y, z: m.z, yaw: m.yaw, home: m.home, acts: m.acts, rose: m.rose, lured: m.lured, wait: m.wait, v: Math.hypot(m.vx, m.vz) }));
      };
      (window as unknown as { __trout: typeof put }).__trout = put;
      // As near as there is water for them.
      for (const metres of [7, 10, 13, 16, 19]) { const [a] = put(metres); if (standing(a.x, a.z, world) > 0) { t.lookAt(a.x, WATER_LEVEL, a.z); break; } }
    },
  },
  heart: {
    description: 'Before the great dead tree. `__heart.hollows(7)`, `.light(0..6)`, `.skip()` play its waking.',
    spawn: () => {
      const at = findHeart();
      if (!at) return null;
      // From where no tree and no rise stands before it.
      let least = Infinity, best = { x: at.x, z: at.z + 36 };
      for (let i = 0; i < 24; i++) {
        const x = at.x + Math.cos(i * 0.2618) * 36, z = at.z + Math.sin(i * 0.2618) * 36, h = TerrainService.getHeightAt(x, z);
        let hidden = h < WATER_LEVEL + 1 ? 99 : Math.abs(h - at.y);
        for (const t of [0.5, 0.7, 0.85, 1]) hidden += 6 * treesRound(at.x + (x - at.x) * t, at.z + (z - at.z) * t, 6, 9) + Math.max(0, TerrainService.getHeightAt(at.x + (x - at.x) * t, at.z + (z - at.z) * t) - h - 1) * 3;
        if (hidden < least) { least = hidden; best = { x, z }; }
      }
      return { ...best, yaw: yawToward(best.x, best.z, at.x, at.z), pitch: 0.2 };
    },
  },
  stones: {
    description: 'By the nearest ring of standing stones, looking across it.',
    spawn: () => {
      let best: StoneRing | null = null;
      for (let r = 0; r < 4 && !best; r++) for (let z = -r - 1; z <= r; z++) for (let x = -r - 1; x <= r; x++) {
        const ring = findRing(x, z);
        if (ring && (!best || Math.hypot(ring.x, ring.z) < Math.hypot(best.x, best.z))) best = ring;
      }
      if (!best) return null;
      const x = best.x - 4, z = best.z + best.radius + 8;
      return { x, z, yaw: yawToward(x, z, best.x + 1, best.z), pitch: 0.02 };
    },
  },
  cliff: {
    description: 'At the grassy foot of the nearest steep face of 6 to 10 m with level ground above it, a climbing hook in hand.',
    give: ['hook'],
    spawn: () => searchOut(1400, 8, (x, z) => {
      const h = (px: number, pz: number) => TerrainService.getHeightAt(px, pz), foot = h(x, z);
      if (foot < WATER_LEVEL + 1.5 || foot > 42) return null;
      for (let k = 0; k < 8; k++) {
        const dx = Math.sin((k * Math.PI) / 4), dz = Math.cos((k * Math.PI) / 4);
        /** Height above the foot, `d` metres towards the face and `s` along it. */
        const up = (d: number, s = 0) => h(x + dx * d + dz * s, z + dz * d - dx * s) - foot, top = up(7);
        if (top < 6 || top > 10 || Math.abs(up(10) - top) > 1.6 || Math.abs(up(-3)) > 1.2 || up(1.5) > 1.6) continue;
        // The same face to both sides.
        if ([-3, 3].some((s) => Math.abs(up(0, s)) > 1.5 || Math.abs(up(7, s) - top) > 1.8)) continue;
        // Too steep to walk up.
        if (Math.max(...[1.5, 2.5, 3.5, 4.5, 5.5].map((d) => up(d + 1) - up(d))) > 1.6) return { x: x - dx * 3, z: z - dz * 3, yaw: yawToward(x, z, x + dx, z + dz), pitch: 0.4 };
      }
      return null;
    }),
    setup: (t) => { t.select(9); },
  },
  valley: {
    description: 'High on a valley side, looking down to the river and along it.',
    spawn: () => searchOut(2400, 14, (x, z) => {
      const c = columnInfo(x, z);
      if (c.height < 26 || c.height > 48 || Math.abs(c.river) > 170 || c.climate.continent < 0.08) return null;
      for (const a of DIRS) {
        const tx = x + Math.cos(a) * 130, tz = z + Math.sin(a) * 130;
        const there = columnInfo(tx, tz);
        if (Math.abs(there.river) < there.riverHalf && there.climate.continent > 0.02 && sees(x, z, tx, tz)) return { x, z, yaw: yawToward(x, z, tx, tz), pitch: -0.12 };
      }
      return null;
    }),
  },
  mountain: {
    description: 'On an open shoulder, looking across at a summit.',
    spawn: () => searchOut(3000, 24, (x, z) => {
      const c = columnInfo(x, z);
      if (c.height > 50 || c.height < 20 || c.climate.continent < 0) return null;
      if (Math.hypot(columnInfo(x + 2, z).height - c.height, columnInfo(x, z + 2).height - c.height) > 0.8) return null; // somewhere to stand
      for (const a of DIRS) for (const d of [90, 120, 150]) {
        const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
        if (columnInfo(tx, tz).height < Math.max(58, c.height + 18) || !sees(x, z, tx, tz, 4)) continue;
        // The way across is open: no trees over the first stretch.
        const open = [10, 18, 26, 34, 42, 52].every((e) => !rollTreeCell(
          Math.floor((x + Math.cos(a) * e) / TREE_CELL) * TREE_CELL - 2,
          Math.floor((z + Math.sin(a) * e) / TREE_CELL) * TREE_CELL - 2));
        if (open) return { x, z, yaw: yawToward(x, z, tx, tz), pitch: 0.06 };
      }
      return null;
    }),
  },
  mouth: {
    description: 'Before the nearest cave mouth, looking in (&which=1 for the next one; window.__mouth says which it is).',
    spawn: () => {
      const n = Number(new URLSearchParams(window.location.search).get('which') ?? 0);
      const m = mouthsNear(-900, -900, 900, 900, tunnelAt).sort((p, q) => Math.hypot(p.x, p.z) - Math.hypot(q.x, q.z))[n];
      if (!m) return null;
      (window as unknown as { __mouth?: typeof m }).__mouth = m;
      const x = m.x - m.inX * 11, z = m.z - m.inZ * 11;
      return { x, z, yaw: yawToward(x, z, m.x, m.z), pitch: 0.04 };
    },
    time: 11,
  },
  headland: {
    description: 'On the coast, looking across the water at a cliff.',
    spawn: () => searchOut(3000, 12, (x, z) => {
      const h = columnInfo(x, z).height;
      if (h < WATER_LEVEL + 0.8 || h > WATER_LEVEL + 14) return null;
      for (const a of DIRS) {
        const dx = Math.cos(a), dz = Math.sin(a);
        if (columnInfo(x + dx * 60, z + dz * 60).height > WATER_LEVEL - 1) continue;
        for (let d = 80; d < 150; d += 6) {
          if (columnInfo(x + dx * d, z + dz * d).height > WATER_LEVEL) {
            const tx = x + dx * (d + 14), tz = z + dz * (d + 14);
            if (columnInfo(tx, tz).height > WATER_LEVEL + 17 && sees(x, z, x + dx * d, z + dz * d)) return { x, z, yaw: yawToward(x, z, tx, tz), pitch: -0.02 };
            break;
          }
        }
      }
      return null;
    }),
  },
  hollow: {
    description: 'A dormant Root Hollow a few metres ahead.',
    spawn: () => {
      const g = findNearestGroveCenter(ORIGIN, ORIGIN, 1200, 16);
      if (!g) return null;
      // Stand back toward the origin so the hollow is in front.
      const d = Math.hypot(ORIGIN - g.x, ORIGIN - g.z) || 1;
      const x = g.x + ((ORIGIN - g.x) / d) * 14, z = g.z + ((ORIGIN - g.z) / d) * 14;
      return { x, z, yaw: yawToward(x, z, g.x, g.z) };
    },
    setup: (t) => {
      const p = t.player();
      const h = nearestLoadedHollow(p.x, p.z);
      if (h) t.lookAt(h.x, h.y + 1.2, h.z);
    },
  },
  cave: {
    description: 'Underground in the nearest cave pocket (GI darkness, keeper glow).',
    give: ['torch:3'],
    setup: async (t) => {
      const p = t.player();
      const spot = findCaveNear(p.x, p.z);
      if (!spot) throw new Error('no cave pocket within 40 m of spawn');
      t.teleport(spot.x, spot.y, spot.z);
      await t.settle();
    },
  },
  bats: {
    description: 'Under the nearest roost of bats by day, a torch in the pack (`__roost(\'crack\')` goes up to where they come out).',
    give: ['torch:3'],
    time: 14,
    setup: async (t) => {
      interface Roost { colony: { x: number; y: number; z: number; crack: number; way: { x: number; y: number; z: number }[] } | null }
      const life = (window as unknown as { __caves: { known: Map<string, Roost> } }).__caves;
      const p = t.player(), nearest = () => [...life.known.values()].flatMap((k) => (k.colony ? [k.colony] : [])).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      // The first cave with bats is found some seconds after the land is there.
      for (let i = 0; i < 60 && !nearest(); i++) await t.wait(250);
      const c = nearest();
      if (!c) throw new Error('no bats near the start');
      const go = async (where: 'roost' | 'crack' | 'over' = 'roost') => {
        if (where === 'crack') {
          const at = c.way[c.crack >= 0 ? c.crack : c.way.length - 1];
          await t.goto(at.x + 1.8, at.z + 3.4);
          t.lookAt(at.x, at.y + 0.3, at.z);
          return;
        }
        // Standing over it, looking down into the slot.
        if (where === 'over' && c.crack >= 0) {
          const at = c.way[c.crack];
          await t.goto(at.x + 6, at.z);
          t.fly(true);
          t.teleport(at.x + 0.5, at.y + 1.1, at.z + 0.7);
          await t.wait(700);
          t.lookAt(at.x, at.y, at.z);
          return;
        }
        // On the floor under them, a step to the side.
        for (const r of [1.6, 1.1, 0.5]) for (let k = 0; k < 12; k++) {
          const x = c.x + Math.cos(k * 0.5236) * r, z = c.z + Math.sin(k * 0.5236) * r;
          let y = c.y - 0.8;
          if (terrainRuntime.isSolidAtWorld(x, y, z) !== false) continue;
          while (y > c.y - 14 && terrainRuntime.isSolidAtWorld(x, y, z) === false) y -= 0.1;
          t.teleport(x, y + 1.1, z);
          await t.settle();
          t.lookAt(c.x, c.y, c.z);
          return;
        }
      };
      (window as unknown as { __roost: typeof go }).__roost = go;
      await go();
    },
  },
  geode: {
    description: 'Before the nearest geode in a deep cave, a bronze pick and a torch in the pack (__geodes.all, `await __atGeode(n, metres)` goes to the n-th).',
    give: ['torch:3'],
    time: 14,
    setup: async (t) => {
      const p = t.player();
      for (let i = 0; i < 80 && !geodes.all.length; i++) await t.wait(250);
      const go = async (n = 0, away = 1.9): Promise<void> => {
        const g = [...geodes.all].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[n];
        if (!g) throw new Error('no geode near the start');
        // Where the halves will open to, if there is room.
        for (const r of [away, away * 0.75]) for (let k = 0; k < 16; k++) {
          const a = g.turn + Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.39, x = g.x + Math.cos(a) * r, z = g.z - Math.sin(a) * r, y = floorAt(x, g.y + 0.3, z, 2);
          if (y === null || terrainRuntime.isSolidAtWorld(x, y + 1.7, z) !== false) continue;
          t.fly(true);
          t.teleport(x, y + 1.0, z);
          await t.settle();
          t.fly(false);
          await t.wait(500);
          t.lookAt(g.x, g.y + g.size * 0.7, g.z);
          return;
        }
        throw new Error('no room beside the geode');
      };
      (window as unknown as { __atGeode: typeof go }).__atGeode = go;
      await go();
    },
  },
  crack: {
    description: 'Standing over the split rock the bats come out of, looking down into it.',
    time: 14,
    setup: async (t) => {
      await SCENARIOS.bats.setup?.(t);
      await (window as unknown as { __roost: (where: string) => Promise<void> }).__roost('over');
    },
  },
  night: {
    description: 'The usual spawn at night with a torch.',
    time: 23,
    give: ['torch:3'],
  },
  lights: {
    description: 'A clear night after the fifth hollow, looking up at one of the wandering lights (__wanderers.get()).',
    time: 1,
    setup: async (t) => {
      const lights = (window as unknown as { __wanderers: { set: (n: number) => void; get: () => { x: number; y: number; z: number; light: number }[] } }).__wanderers;
      lights.set(3);
      const p = t.player();
      for (let i = 0; i < 60; i++) {
        const l = lights.get().find((o) => o.light > 0.4);
        if (l) { t.lookAt(p.x + l.x * 100, p.y + l.y * 100, p.z + l.z * 100); return; }
        await new Promise((r) => { setTimeout(r, 250); });
      }
    },
  },
  visitor: {
    description: 'Open ground on a clear night after the tenth hollow, the great shell in hand, looking at a wandering light. __visitor.hold(seconds) stops a visit, .now() says how far it is.',
    time: 1,
    spawn: () => searchOut(600, 8, (x, z) => TerrainService.getHeightAt(x, z) > WATER_LEVEL + 2 && !treesNear(x, z, 34).length ? { x, z, yaw: 0, pitch: 0.4 } : null),
    give: ['conch:1'],
    setup: async (t) => {
      (window as unknown as { __visitor: { awake: (n: number) => void } }).__visitor.awake(10);
      await SCENARIOS.lights.setup?.(t);
    },
  },
  conch: {
    description: 'A sea beach with a great shell lying before the feet.',
    spawn: () => shoreSpot(false, (x, z) => beachAt(x, z).sea > 0.9),
    setup: async (t) => {
      const p = t.player(), lay = (window as unknown as { __forage: { lay: (kind: string, x: number, z: number, turn: number) => void } }).__forage.lay;
      const [x, z] = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [p.x + Math.cos(k * 0.785) * 1.7, p.z + Math.sin(k * 0.785) * 1.7]).sort((a, b) => TerrainService.getHeightAt(b[0], b[1]) - TerrainService.getHeightAt(a[0], a[1]))[0];
      lay('conch', x, z, 0.6);
      t.lookAt(x, t.groundAt(x, z), z);
      await t.wait(900);
    },
  },
  making: {
    description: 'What is made of finds: a chime and a firefly cage under a beam, a way marker, a torch coated with resin; finds before them (more with __forage.lay)',
    time: 16,
    spawn: () => searchOut(400, 6, (x, z) => (BiomeManager.getBiomeAt(x, z) === 'THE_GROVE' || BiomeManager.getBiomeAt(x, z) === 'PLAINS') && TerrainService.getHeightAt(x, z) > WATER_LEVEL + 2
      && DIRS.every((a) => Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * 3, z + Math.sin(a) * 3) - TerrainService.getHeightAt(x, z)) < 0.35) && sees(x, z, x, z - 5) ? { x, z, yaw: 0, pitch: -0.12 } : null),
    setup: async (t) => {
      const p = t.player(), at = (dx: number, dz: number): [number, number, number] => [p.x + dx, t.groundAt(p.x + dx, p.z + dz), p.z + dz];
      const ground = Math.max(at(-1.1, -3)[1], at(1.1, -3)[1]), up = uprightQuat(new THREE.Vector3(1, 0, 0)), bark = '#5b4a38';
      const post = (id: string, dx: number): LogData => ({ id, kind: 'post', state: 'placed', length: 2.4, radius: 0.12, bark, position: [p.x + dx, ground + 1.1, p.z - 3], rotation: [up.x, up.y, up.z, up.w] });
      const beam = lyingQuat(new THREE.Vector3(1, 0, 0));
      useLogStore.getState().addLogs([post('mk-a', -1.1), post('mk-b', 1.1), { id: 'mk-beam', kind: 'log', state: 'placed', length: 2.9, radius: 0.13, bark, position: [p.x, ground + 2.43, p.z - 3], rotation: [beam.x, beam.y, beam.z, beam.w] }]);
      const world = useWorldStore.getState(), turn = new THREE.Quaternion(), low = ground + 2.3 - HOOK;
      world.addEntity({ id: 'mk-chime', type: ItemType.CHIME, position: new THREE.Vector3(p.x - 0.45, low, p.z - 3), rotation: turn.clone(), held: 'under' });
      world.addEntity({ id: 'mk-cage', type: ItemType.LANTERN, position: new THREE.Vector3(p.x + 0.4, low, p.z - 3), rotation: turn.clone(), held: 'under' });
      world.addEntity({ id: 'mk-marker', type: ItemType.MARKER, position: new THREE.Vector3(...at(-1.9, -2.6)), rotation: turn.clone(), held: 'ground' });
      world.addEntity({ id: 'mk-pitch', type: ItemType.PITCH, position: new THREE.Vector3(...at(1.9, -2.7)), rotation: turn.clone(), held: 'ground' });
      const { __forage } = window as unknown as { __forage?: { lay: (kind: ForageKind, x: number, z: number, turn?: number, over?: boolean) => void } };
      __forage?.lay('feather', p.x - 0.5, p.z - 1.7, 0.5); __forage?.lay('antler', p.x + 0.35, p.z - 2.0, 0.4);
      __forage?.lay('shell', p.x - 0.1, p.z - 1.5, 1.2); __forage?.lay('shell', p.x + 0.08, p.z - 1.42, 2.6, true);
      await t.wait(1500);
    },
  },
  garden: {
    description: 'A garden before a wall of logs: a bed of flowers set by hand, oaks and pines planted one minute to an hour ago, brambles from new to bearing. Acorn, cone, berries, flowers and a shovel in the pack',
    time: 15.5,
    give: ['shovel', 'acorn:5', 'pinecone:3', 'berries:4', 'poppy:3', 'daisy:3'],
    spawn: () => searchOut(400, 6, (x, z) => (BiomeManager.getBiomeAt(x, z) === 'THE_GROVE' || BiomeManager.getBiomeAt(x, z) === 'PLAINS') && TerrainService.getHeightAt(x, z) > WATER_LEVEL + 2
      && DIRS.every((a) => Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * 5, z + Math.sin(a) * 5) - TerrainService.getHeightAt(x, z)) < 0.5) && sees(x, z, x, z - 6) ? { x, z, yaw: 0, pitch: -0.2 } : null),
    setup: async (t) => {
      const p = t.player(), y = (dx: number, dz: number) => t.groundAt(p.x + dx, p.z + dz), now = Date.now(), minute = 60_000;
      const along = lyingQuat(new THREE.Vector3(1, 0, 0)), low = Math.max(y(-2, -5), y(0, -5), y(2, -5));
      if (!useLogStore.getState().logs['gd-0']) useLogStore.getState().addLogs([0, 1, 2].map((k): LogData => ({ id: `gd-${k}`, kind: 'log', state: 'placed', length: 4.4, radius: 0.16, bark: '#5b4a38', position: [p.x, low + 0.12 + k * 0.32, p.z - 5], rotation: [along.x, along.y, along.z, along.w] })));
      const flowers = (['poppy', 'cornflower', 'daisy', 'knapweed', 'buttercup'] as const).flatMap((kind, k) => Array.from({ length: 4 }, (_, i) => ({ kind, dx: -1.75 + k * 0.72 + (i % 2) * 0.3 + 0.07 * Math.sin(k * 5 + i * 3), dz: -4.45 + Math.floor(i / 2) * 0.36 + 0.06 * Math.sin(k * 3 + i * 7) })));
      sownFlowers.load([
        ...flowers.map((f) => ({ x: p.x + f.dx, z: p.z + f.dz, kind: f.kind, born: now - 60 * minute, hand: now - 2 * minute, y: y(f.dx, f.dz), gen: GEN_VERSION })),
        ...[0.3, 4, 8, 13].map((m, k) => ({ x: p.x + 3.3 + k * 1.0, z: p.z - 4.4 + k * 0.8, kind: 'bramble', born: now - m * minute, hand: now - m * minute, y: y(3.3 + k * 1.0, -4.4 + k * 0.8), gen: GEN_VERSION })),
      ]);
      youngTrees.kept.load([[0, 1], [0, 5], [0, 15], [0, 58], [1, 1], [1, 5], [1, 15], [1, 58]].map(([type, m], k) => {
        const dx = -3.4 - (k % 4) * 1.75, dz = k < 4 ? -4.8 : -2.6;
        return { x: Math.round((p.x + dx) * 16) / 16, y: y(dx, dz), z: Math.round((p.z + dz) * 16) / 16, type, born: now - m * minute, hand: now - m * minute, gen: GEN_VERSION };
      }));
      await t.wait(2500);
    },
  },
  kiln: {
    description: 'Three kilns side by side: one round of wall, two, and a closed one that burns white hot with sand in it (the kiln in the middle of the view is the closed one). A bag of sand and earth, sticks.',
    time: 17.5,
    give: ['bag', 'sand:6', 'earth:6', 'stick:6', 'shovel'],
    spawn: () => searchOut(400, 6, (x, z) => (BiomeManager.getBiomeAt(x, z) === 'THE_GROVE' || BiomeManager.getBiomeAt(x, z) === 'PLAINS') && TerrainService.getHeightAt(x, z) > WATER_LEVEL + 2
      && DIRS.every((a) => Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * 4, z + Math.sin(a) * 4) - TerrainService.getHeightAt(x, z)) < 0.4) && sees(x, z, x, z - 5) ? { x, z, yaw: 0, pitch: -0.24 } : null),
    setup: async (t) => {
      const p = t.player(), at = (dx: number, dz: number) => new THREE.Vector3(p.x + dx, t.groundAt(p.x + dx, p.z + dz), p.z + dz);
      const { all } = kilns;
      if (!all.length) useKilns.setState({ list: [
        new Kiln('k-one', at(-2.1, -3.4), 0.5, { ...newKiln(), built: 1 }), new Kiln('k-two', at(2.2, -3.6), -0.5, { ...newKiln(), built: 2, heat: 0.3 }),
        new Kiln('k-hot', at(0, -2.9), 0.15, { built: 3, fuel: 400, heat: 1, sand: 4, melt: 0.3, glass: 0, ore: 0, bronze: 0 }),
      ] });
      await t.wait(1200);
    },
  },
  home: {
    description: 'The log cabin with a finished hearth in it, its chimney up through the roof, seen from inside; `__home` is the hearth. Go out of the door (south) to see its smoke.',
    time: 17.8,
    give: ['stone:16', 'stick:8'],
    spawn: () => SCENARIOS.hut.spawn!(),
    setup: async (t) => {
      (window as unknown as { __animals: (cast: Cast[]) => void }).__animals = (cast) => placeAnimals(t, cast);
      const center = clearOfTrees(t.player());
      await buildLogHut(t, center);
      const y = t.groundAt(center.x, center.z), at = new THREE.Vector3(center.x, y, center.z - 0.45);
      const home = new Hearth('h-home', at, 0, { ...newHearth(), built: 3, fuel: 1200, top: chimneyFor(3.1)!, roof: 3.1 });
      useHearths.setState({ list: [home] });
      (window as unknown as { __home: Hearth }).__home = home;
      // Instead of it a plain campfire, a step from the wall, for whoever wants to lay the stones.
      (window as unknown as { __homeFire: () => void }).__homeFire = () => { useHearths.setState({ list: [] }); usePhysicsItemStore.getState().spawnItem(ItemType.FIRE, [center.x + 0.1, y + 0.05, center.z - 0.35], [0, 0, 0]); };
      useCommandStore.setState({ flying: false });
      // Down from the roof: a walk ends on whatever is highest there.
      t.teleport(center.x + 0.35, y + 1.2, center.z + 0.95);
      await t.wait(600);
      t.lookAt(at.x, y + 0.7, at.z);
      await t.wait(1500);
    },
  },
  hearth: {
    description: 'A finished hearth that burns, straight ahead in the open; the two rounds before it on either side. Stones, sticks and a pickaxe in the pack. `__hearths`.',
    time: 18.2,
    give: ['stone:16', 'stick:8', 'pickaxe'],
    spawn: () => searchOut(400, 6, (x, z) => (BiomeManager.getBiomeAt(x, z) === 'THE_GROVE' || BiomeManager.getBiomeAt(x, z) === 'PLAINS') && TerrainService.getHeightAt(x, z) > WATER_LEVEL + 2
      && DIRS.every((a) => Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * 4, z + Math.sin(a) * 4) - TerrainService.getHeightAt(x, z)) < 0.4) && sees(x, z, x, z - 5) ? { x, z, yaw: 0, pitch: -0.05 } : null),
    setup: async (t) => {
      const p = t.player(), at = (dx: number, dz: number) => new THREE.Vector3(p.x + dx, t.groundAt(p.x + dx, p.z + dz), p.z + dz);
      (window as unknown as { __animals: (cast: Cast[]) => void }).__animals = (cast) => placeAnimals(t, cast);
      if (!hearthsBuilt.all.length) useHearths.setState({ list: [
        new Hearth('h-one', at(-2.5, -4), 0.35, newHearth()), new Hearth('h-two', at(2.5, -4), -0.35, { ...newHearth(), built: 2 }),
        new Hearth('h-done', at(0, -4), 0, { ...newHearth(), built: 3, fuel: 900 }),
      ] });
      await t.wait(1500);
    },
  },
  fire: {
    description: 'A campfire two steps ahead at dusk, a torch in hand.',
    time: 20.2,
    give: ['torch:3'],
    spawn: () => searchOut(160, 4, (x, z) => {
      const h = TerrainService.getHeightAt(x, z);
      if (h < WATER_LEVEL + 2.5) return null;
      for (let i = 0; i < 8; i++) if (Math.abs(TerrainService.getHeightAt(x + Math.cos(i * 0.785) * 3, z + Math.sin(i * 0.785) * 3) - h) > 0.35) return null;
      return { x, z, yaw: openViewYaw(x, z) };
    }),
    setup: async (t) => {
      const { at } = frameAt(t);
      const c = at(2.0, 0.1), y = t.groundAt(c.x, c.z);
      usePhysicsItemStore.getState().spawnItem(ItemType.FIRE, [c.x, y + 0.05, c.z], [0, 0, 0]);
      t.lookAt(c.x, y + 0.25, c.z);
      t.select(4); // the torch
      await t.wait(1200);
    },
  },
  rain: {
    description: 'The usual spawn in steady rain.',
    weather: 'rain',
  },
  carpentry: {
    description: 'A workbench ahead with a log on it, loose logs and planks beside it, saw and axe in hand.',
    give: ['saw', 'flintaxe', 'copper:4'],
    setup: async (t) => {
      const { fwd, right, at } = frameAt(t);
      const ground = (v: THREE.Vector3) => t.groundAt(v.x, v.z);
      const c = at(2.4, 0);
      const g = ground(c);
      const bark = '#5b4a38';
      const topId = 'test-bench-top';
      const pieces: LogData[] = [
        { id: 'test-bench-leg-a', kind: 'plank', state: 'placed', length: 0.8, radius: 0.12, bark,
          position: [c.x - right.x * 0.45, g + 0.4, c.z - right.z * 0.45], rotation: q4(uprightQuat(fwd)) },
        { id: 'test-bench-leg-b', kind: 'plank', state: 'placed', length: 0.8, radius: 0.12, bark,
          position: [c.x + right.x * 0.45, g + 0.4, c.z + right.z * 0.45], rotation: q4(uprightQuat(fwd)) },
        { id: topId, kind: 'plank', state: 'placed', length: 1.3, radius: 0.13, bark,
          position: [c.x, g + 0.83, c.z], rotation: q4(lyingQuat(right)) },
        // A short log waiting on the bench (right click the bench to shape it).
        { id: 'test-bench-work', kind: 'log', state: 'placed', onBench: topId, length: 1.2, radius: 0.12, bark,
          position: [c.x, g + 0.86 + 0.12, c.z], rotation: q4(lyingQuat(right)) },
      ];
      // Loose stock to the right of the bench.
      for (let i = 0; i < 2; i++) {
        const p = at(1.2 + i * 0.5, 2.2);
        pieces.push({ id: `test-log-${i}`, kind: 'log', state: 'loose', length: 3, radius: 0.16, bark,
          position: [p.x, ground(p) + 0.25, p.z], rotation: q4(lyingQuat(fwd)) });
      }
      for (let i = 0; i < 3; i++) {
        const p = at(1.0 + i * 0.3, -2.0);
        pieces.push({ id: `test-plank-${i}`, kind: 'plank', state: 'loose', length: 1.8, radius: 0.13, bark,
          position: [p.x, ground(p) + 0.1 + i * 0.07, p.z], rotation: q4(lyingQuat(fwd)) });
      }
      useLogStore.getState().addLogs(pieces);
      t.lookAt(c.x, g + 0.7, c.z);
    },
  },
  workbench: {
    description: 'Flat ground with loose half planks and two short logs ahead, saw and axe given, empty hands: build a workbench from scratch.',
    time: 11,
    give: ['saw', 'flintaxe'],
    spawn: () => searchOut(400, 4, (x, z) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const h = TerrainService.getHeightAt(x + i, z + j);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      return lo > WATER_LEVEL + 2 && hi - lo < 0.35 ? { x, z } : null;
    }),
    setup: async (t) => {
      const { fwd, right, at } = frameAt(t);
      const bark = '#5b4a38';
      const pieces: LogData[] = [];
      for (let i = 0; i < 3; i++) {
        const p = at(1.6, -1.2 + i * 0.35);
        pieces.push({ id: `wb-plank-${i}`, kind: 'plank', state: 'loose', length: 1.48, radius: 0.13, bark,
          position: [p.x, t.groundAt(p.x, p.z) + 0.15, p.z], rotation: q4(lyingQuat(fwd)) });
      }
      for (let i = 0; i < 2; i++) {
        const p = at(1.8, 1.0 + i * 0.6);
        pieces.push({ id: `wb-log-${i}`, kind: 'log', state: 'loose', length: 1.2, radius: 0.17, bark,
          position: [p.x, t.groundAt(p.x, p.z) + 0.25, p.z], rotation: q4(lyingQuat(fwd)) });
      }
      useLogStore.getState().addLogs(pieces);
      t.select(1);
      await t.wait(1500);
      // Live physics positions of loose pieces (they settle after spawning): window.__live(id).
      (window as unknown as { __live?: (id: string) => number[] | null }).__live = (id) => {
        const dbg = (window as unknown as { __vcDebug?: { collidersNear: (x: number, y: number, z: number, r: number) => { owner?: { id?: string }; at: number[] }[] } }).__vcDebug;
        const l = useLogStore.getState().logs[id];
        if (!l || !dbg) return null;
        return dbg.collidersNear(l.position[0], l.position[1], l.position[2], 3).find((c) => c.owner?.id === id)?.at ?? null;
      };
      const mid = at(2.6, 0);
      (window as unknown as { __wb?: unknown }).__wb = { fwd: [fwd.x, fwd.z], right: [right.x, right.z], site: [mid.x, mid.z] };
      t.lookAt(mid.x, t.groundAt(mid.x, mid.z), mid.z);
    },
  },
  owl: {
    description: 'At the edge of a wood at dusk, a tawny owl on a bough before you, living (`__owl(metres)` puts it on one that far off; `__wildlife.unseen(true)` and it minds nobody; `--time 11` and it sleeps).',
    time: 18.6,
    setup: async (t) => {
      const life = (window as unknown as { __wildlife?: { hold: Hold; release: () => void; roosts: (x: number, z: number, n?: number) => { x: number; y: number; z: number; yaw: number }[]; groups: Group[] } }).__wildlife;
      if (!life) throw new Error('no wildlife in this scene');
      const put = (metres = 11) => {
        const { at } = frameAt(t), p = at(metres, 0), me = t.player();
        const seats = [0, 6, 12].flatMap((d) => [-8, 0, 8].flatMap((s) => { const q = at(metres + d, s); return life.roosts(q.x, q.z, 10); }));
        const [seat] = seats.filter((s) => s.y - TerrainService.getHeightAt(s.x, s.z) > 2.6 && Math.hypot(s.x - me.x, s.z - me.z) > 6).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) + a.y - Math.hypot(b.x - p.x, b.z - p.z) - b.y);
        if (!seat) throw new Error('no bough here');
        life.hold([{ kind: 'owl', x: seat.x, z: seat.z, yaw: seat.yaw, state: 'ground', pose: { species: 'owl', y: seat.y, sat: true, spot: { ...seat, high: true } } }]);
        life.release();
        const g = life.groups.find((o) => o.kind === 'owl')!;
        Object.assign(g, { timer: 30, sure: 1 });
        t.lookAt(seat.x, seat.y + 0.2, seat.z);
        return seat;
      };
      (window as unknown as { __owl: typeof put }).__owl = put;
      await t.wait(1200); // its file
      put();
      await t.wait(1500);
    },
  },
  wolves: {
    description: 'Snow country at dusk, a pack of wolves some way off (`__wildlife.summary()`; `__pack(metres)` puts them down again, `state` as wished).',
    world: WorldType.FROZEN,
    time: 17.6,
    spawn: () => searchOut(1400, 10, (x, z) => {
      const h = TerrainService.getHeightAt(x, z);
      if (h < WATER_LEVEL + 3 || BiomeManager.getGround(x, z).climate.temp > -0.64 || BiomeManager.getBiomeAt(x, z) !== 'SNOW') return null;
      const yaw = openViewYaw(x, z);
      for (const d of [8, 16, 26, 38]) for (const s of [-0.25, 0, 0.25]) {
        const y = TerrainService.getHeightAt(x - Math.sin(yaw + s) * d, z - Math.cos(yaw + s) * d);
        if (y > h + 1 || y < h - 0.16 * d || y < WATER_LEVEL + 1) return null;
      }
      // A clearing: no tree near, nor between here and the pack.
      const tree = (wx: number, wz: number) => rollTreeCell(Math.floor(wx / TREE_CELL) * TREE_CELL - 2, Math.floor(wz / TREE_CELL) * TREE_CELL - 2) !== null;
      for (let d = 0; d <= 32; d += 4) for (const s of d < 8 ? DIRS : [-0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45]) if (tree(x - Math.sin(yaw + s) * d, z - Math.cos(yaw + s) * d)) return null;
      return { x, z, yaw };
    }),
    setup: async (t) => {
      const put = (metres = 30, state = 'walk', count = 4, right = -4) => placePack(t, metres, state, count, right);
      (window as unknown as { __pack: typeof put }).__pack = put;
      await t.wait(1200); // their files
      put();
      await t.wait(4000);
    },
  },
  desert: {
    description: 'Sand under an open sky, a cactus a few steps ahead (window.__cactus: where it stands), others and the hills behind.',
    time: 9.5,
    // Far from the start: the nearest desert of this land.
    spawn: () => searchOut(500, 5, (x, z) => {
      const cell = rollTreeCell(Math.floor(x / TREE_CELL) * TREE_CELL - 2, Math.floor(z / TREE_CELL) * TREE_CELL - 2);
      if (cell?.kind !== TreeType.CACTUS || TerrainService.getHeightAt(x, z) < WATER_LEVEL + 2) return null;
      const here = TerrainService.getHeightAt(x, z);
      if (DIRS.some((a) => [4, 9].some((r) => Math.abs(TerrainService.getHeightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) - here) > r * 0.22))) return null;
      const yaw = openViewYaw(x, z);
      return { x: Math.round(x + Math.sin(yaw) * 7), z: Math.round(z + Math.cos(yaw) * 7), yaw };
    }, [-1100, -3420]),
    setup: (t) => {
      const p = t.player();
      let best: { x: number; y: number; z: number } | null = null, near = Infinity;
      for (const key of chunkDataManager.getLoadedKeys()) {
        const c = chunkDataManager.getChunk(key), all = c?.treePositions;
        if (c && all) for (let i = 0; i < all.length; i += 5) {
          if (all[i + 3] !== TreeType.CACTUS) continue;
          const at = { x: c.cx * CHUNK_SIZE_XZ + all[i], y: all[i + 1], z: c.cz * CHUNK_SIZE_XZ + all[i + 2] };
          const d = Math.hypot(at.x - p.x, at.z - p.z);
          if (d < near && d > 3) { near = d; best = at; }
        }
      }
      (window as unknown as { __cactus: unknown }).__cactus = best;
      if (best) t.lookAt(best.x, best.y + 1.6, best.z);
    },
  },
  hut: {
    description: 'A notched log cabin built through the real placement path on the flattest dry ground near spawn, seen from its doorway side. Ids on window.__hut.',
    time: 11,
    give: ['saw', 'flintaxe'],
    spawn: () => searchOut(400, 4, (x, z) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const h = TerrainService.getHeightAt(x + i, z + j);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      return lo > WATER_LEVEL + 2 && hi - lo < 0.3 ? { x, z } : null;
    }),
    setup: async (t) => {
      const center = clearOfTrees(t.player());
      await buildLogHut(t, center);
      // Stop flying, then stand outside the doorway (south).
      useCommandStore.setState({ flying: false });
      await t.goto(center.x + 0.6, center.z + 4.2);
      t.lookAt(center.x, t.groundAt(center.x, center.z) + 1.2, center.z);
    },
  },
  sky: {
    description: 'Sky Archipelago: standing on a floating island.',
    world: WorldType.SKY_ISLANDS,
  },
};

export const scenarioNames = (): string[] => Object.keys(SCENARIOS);
