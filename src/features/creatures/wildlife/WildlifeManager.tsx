import { nests, stageOf, type NestNews } from './nesting';
import { CarriedStick, Carried, drawCarried } from './Carried';
import { nestBoxes, nestClock, setNest } from '@features/making/nestBox';
import { flameInHand, flames, hearths } from '@features/making/fires';
import { tellOnce } from '@features/making/atHand';
import { WIND_WAY } from '@features/making/wind';
import { answerCall, hearBell, hearConch } from './called';
import { GIFT } from '@features/grove/gifts';
import { FLOWERS } from '@features/flora/flowers/flowerKinds';
import { headOf, meadowFlowers } from '@features/flora/flowers/meadowFlowers';
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { wildlifeInSight, type Seen } from '@features/grove/FieldNotes';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { BiomeManager, BiomeType } from '@features/terrain/logic/BiomeManager';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { youngTrees } from '@features/flora/trees/youngTrees';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { treeRotationY, treeVariant } from '@features/flora/logic/treeInstance';
import { playerState } from '@core/player/PlayerState';
import { stirs } from '@features/water/stirs';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { gifted, useGroveStore } from '@state/GroveStore';
import { useSettingsStore } from '@state/SettingsStore';
import { PooledPointLight, VirtualPointLight } from '@core/graphics/PointLightPool';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { useCreatureBodies } from '../body/useCreatureBodies';
import {
  Group, GroupKind, PlayerInfo, RootlingState, WildlifeWorld, isApart, makeAgent, swims,
  updateBirds, updateBoars, updateButterflies, updateDeer, updateFish, updateHares, updateRootling,
} from './wildlifeSim';
import { dryWay, NEEDS, spreadAlarm } from './needs';
import { friends } from './friends';
import { threatTo, updateFox } from './hunting';
import { updatePack } from './pack';
import { moverOfYoung, YOUNG } from './young';
import { freeSpot, gapTo, moverOf, type Solid } from './going';
import { depthOver, forget, groundUnder, keepUp, solidsNear, waterOver } from './inTheWay';
import { updatePike } from './pike';
import { AWAKE, awake } from './hours';
import { placeNear, updateTrout } from './trout';
import { scoldOwls, updateOwl } from './owl';
import { joins } from './songbirds';
import { feasts } from './feasts';
import { isIdling } from '@core/graphics/FrameLimiter';
import { HAND, onHand, type Held } from './onHand';
import { hand as holds } from '@features/interaction/logic/pickup';
import { useInventoryStore } from '@state/InventoryStore';
import { ItemType } from '@/types';
import { fishing } from '@features/food/fishingHand';
import { RiverCurrent } from '@features/terrain/logic/waterFlow';
import { addWaterRings } from '@core/graphics/waterRipples';
import { woodShade } from '@features/terrain/logic/woodShade';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import type { Agent } from './wildlifeSim';
import { swardWear } from '@features/terrain/logic/swardWear';
import { Feet, GAITS, tracks } from '@features/terrain/logic/tracks';
import { brooks } from '@features/terrain/logic/brooks';
import { healedLand } from '@features/terrain/logic/healedLand';

/**
 * WildlifeManager: keeps the land around the player alive.
 *
 * Spawns bird flocks, deer herds and fish schools in a ring 35-80 m out, in
 * habitats that suit them, and despawns them beyond ~130 m. Populations grow
 * with world vitality: restoring Root Hollows visibly brings life back.
 * A rootling guide appears when the Lumina compass has a target and leads the
 * player there (reward: essence via the `creaturesGuided` stat).
 *
 * Rendering: animals have skinned bodies and coats (`../body/`); the rootling is
 * drawn the same way.
 */

const scratchFacing = new THREE.Vector3();
const SPAWN_MIN = 35, SPAWN_MAX = 80, DESPAWN = 130;

/** Heights of swimmers a frame ago: who comes through the surface makes rings. */
/** Where the feet are on what is held: so far beyond its middle, over it, and to its right (m). */
const PERCH = { on: 0.035, up: 0.018, right: 0.016 };
const wasAt = new WeakMap<Agent, number>();
/** The water feels animals as it does the player, near enough to be seen (`features/water`). */
const partWater = (id: string, a: Agent, swims: boolean, player: { x: number; z: number }): void => {
  if (a.y > WATER_LEVEL + 1 || Math.hypot(a.x - player.x, a.z - player.z) > 12) return;
  if (swims) {
    const last = wasAt.get(a) ?? a.y, under = WATER_LEVEL - a.y;
    wasAt.set(a, a.y);
    if ((last < WATER_LEVEL) !== (a.y < WATER_LEVEL)) { stirs.drop(a.x, a.z, 0.13, 0.05); emitImpact({ position: new THREE.Vector3(a.x, WATER_LEVEL, a.z), direction: new THREE.Vector3(a.vx, 0, a.vz), kind: 'water', color: '#d6e4e2', strength: last > a.y ? 0.35 : 0.2 }); }
    // Just below the surface its back shows as a bulge that runs along.
    if (under > 0 && under < 0.6) stirs.body(id, a.x, a.z, 0.10 * Math.exp(-under / 0.2), 0.12);
    return;
  }
  const deep = WATER_LEVEL - a.y;
  if (deep > 0.03 && !a.air && waterOver(a.x, a.z) !== null) stirs.body(id, a.x, a.z, Math.min(deep, 0.8), 0.17);
};

interface Kind {
  /** Most animals of this kind at once, and how many keep together. */
  most: number;
  together: [number, number];
  /** Groups around the player when the land is this alive (0..1). */
  groups: (life: number, daylight: number, rain: number) => number;
  /** Small things live closer to the player than the usual ring: nearest, furthest, and where they are let go (metres). */
  ring?: [number, number, number];
  /** How well a place suits it (0..1). */
  suits: (biome: BiomeType, depth: number) => number;
  /** Which body the nth of a group wears (`body/species.ts`). */
  body: (n: number, rand: () => number, others: readonly Agent[]) => string;
  spread: number;
  begins: Group['state'];
  /** Comes from afar to land that has healed, over ground it would not live on. */
  travels?: boolean;
  /** One more group of it around the player there. */
  gathers?: boolean;
  height: (ground: number, rand: () => number) => number;
  live: (g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: () => number) => void;
}

const lands = (share: Partial<Record<BiomeType, number>>) => (biome: BiomeType, depth: number): number => (depth > -0.3 ? 0 : share[biome] ?? 0);
const onGround = (ground: number) => ground;

/**
 * Every kind of wildlife, in one place. Sightings stay rare and small so each
 * one is noticed; a healing land holds a little more.
 */
const KINDS: Record<GroupKind, Kind> = {
  bird: {
    most: 48, together: [3, 6], groups: (life, day) => (day > 0.2 ? Math.max(1, Math.round(2 * life)) : 0),
    suits: lands({ THE_GROVE: 1, JUNGLE: 1, PLAINS: 0.8, SAVANNA: 0.7, BEACH: 0.5, MOUNTAINS: 0.4, SKY_ISLANDS: 0.6 }),
    body: (_n, rand, others) => joins(others.map((o) => o.species), rand), travels: true, gathers: true, spread: 4, begins: 'fly', height: (y, rand) => y + 12 + rand() * 4, live: updateBirds,
  },
  deer: {
    most: 24, together: [1, 3], groups: (life) => Math.max(1, Math.round(2 * life)),
    suits: lands({ THE_GROVE: 1, PLAINS: 1, SAVANNA: 0.6, MOUNTAINS: 0.3, JUNGLE: 0.3, SNOW: 0.45 }),
    body: (n, rand) => (n === 0 && rand() < 0.5 ? 'stag' : 'doe'), travels: true, gathers: true, spread: 8, begins: 'graze', height: onGround, live: updateDeer,
  },
  // It lives in one wood and is known there: never more than one about.
  owl: {
    most: 1, together: [1, 1], groups: () => 1, ring: [26, 70, 120],
    suits: (biome, depth) => (depth > -0.3 ? 0 : ({ THE_GROVE: 0.8, JUNGLE: 0.6, PLAINS: 0.4, MOUNTAINS: 0.35, SNOW: 0.25, SAVANNA: 0.2 } as Partial<Record<BiomeType, number>>)[biome] ?? 0),
    body: () => 'owl', spread: 0, begins: 'fly', height: (y) => y + 8, live: updateOwl,
  },
  hare: {
    most: 12, together: [1, 3], groups: (life) => Math.max(1, Math.round(3 * life)),
    suits: lands({ PLAINS: 1, THE_GROVE: 0.8, SAVANNA: 0.7, MOUNTAINS: 0.4, BEACH: 0.2, SNOW: 0.5, ICE_SPIKES: 0.2 }),
    body: () => 'hare', gathers: true, spread: 6, begins: 'graze', height: onGround, live: updateHares,
  },
  boar: {
    most: 10, together: [2, 4], groups: () => 1,
    suits: lands({ THE_GROVE: 0.8, JUNGLE: 0.7, SAVANNA: 0.35, PLAINS: 0.25, MOUNTAINS: 0.2 }),
    body: () => 'boar', travels: true, spread: 6, begins: 'graze', height: onGround, live: updateBoars,
  },
  fox: {
    most: 2, together: [1, 1], groups: () => 1,
    suits: lands({ THE_GROVE: 0.7, PLAINS: 0.7, SAVANNA: 0.4, MOUNTAINS: 0.5, JUNGLE: 0.3, BEACH: 0.15, SNOW: 0.5, ICE_SPIKES: 0.2 }),
    body: () => 'fox', travels: true, spread: 0, begins: 'graze', height: onGround, live: updateFox,
  },
  // Wide country: they are met far off, and let go further than the rest.
  wolf: {
    most: 5, together: [3, 5], groups: () => 1, ring: [62, 96, 165],
    suits: lands({ SNOW: 0.3, ICE_SPIKES: 0.2, MOUNTAINS: 0.12 }),
    body: () => 'wolf', spread: 5, begins: 'graze', height: onGround, live: updatePack,
  },
  butterfly: {
    most: 24, together: [2, 5], groups: (life, day, rain) => (day > 0.5 && rain < 0.15 ? Math.max(2, Math.round(5 * life)) : 0), ring: [9, 28, 45],
    suits: lands({ THE_GROVE: 1, PLAINS: 1, JUNGLE: 1, SAVANNA: 0.5, SKY_ISLANDS: 0.6 }),
    body: (_n, rand) => ['butterfly', 'butterflyBlue', 'butterflyWhite'][Math.floor(rand() * 3)],
    spread: 5, begins: 'fly', height: (y, rand) => y + 0.6 + rand(), live: updateButterflies,
  },
  fish: {
    most: 48, together: [3, 6], groups: () => 3, suits: (_biome, depth) => (depth > 1.5 ? 1 : 0),
    body: () => 'fish', spread: 4, begins: 'swim', height: () => WATER_LEVEL - 1, live: updateFish,
  },
  // Each keeps a place of its own in the river: where that is, `placeNear` says.
  trout: {
    most: 5, together: [1, 2], groups: () => 3, ring: [16, 55, 90], suits: (_biome, depth) => (depth > 0.9 ? 1 : 0),
    body: () => 'trout', spread: 0, begins: 'swim', height: (y) => y + 0.45, live: updateTrout,
  },
  pike: {
    most: 2, together: [1, 1], groups: () => 1, suits: (_biome, depth) => (depth > 1.8 ? 0.5 : 0),
    body: () => 'pike', spread: 0, begins: 'lurk', height: (y) => y + 0.5, live: updatePike,
  },
};
/** How well a place suits a kind of animal (0..1), healed land aside. */
export const suitsAnimal = (kind: GroupKind, x: number, z: number): number => KINDS[kind].suits(BiomeManager.getBiomeAt(x, z), -1);
const KIND_LIST = Object.entries(KINDS) as [GroupKind, Kind][];

/** The nearest tree big enough to stand under, and a place beside its trunk. */
const findCover: NonNullable<WildlifeWorld['cover']> = (x, z, reach) => {
  let best: { x: number; z: number } | null = null, near = reach;
  const c = (v: number) => Math.floor(v / CHUNK_SIZE_XZ);
  for (let cx = c(x - reach); cx <= c(x + reach); cx++) for (let cz = c(z - reach); cz <= c(z + reach); cz++) {
    const trees = chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
    if (!trees) continue;
    for (let o = 0; o < trees.length; o += 5) {
      const tx = cx * CHUNK_SIZE_XZ + trees[o], tz = cz * CHUNK_SIZE_XZ + trees[o + 2], d = Math.hypot(tx - x, tz - z);
      if (d >= near || trees[o + 4] < 0.8) continue;
      near = d;
      const k = d > 0.1 ? 2.2 / d : 0;
      best = { x: tx + (x - tx) * k, z: tz + (z - tz) * k };
    }
  }
  return best;
};

/** Deer and hares eat grass; boars dig for acorns and roots under the trees. */
const foodAt: NonNullable<WildlifeWorld['food']> = (kind, x, z) => {
  if (kind === 'boar') return findCover(x, z, 7) ? 1 : 0.35;
  const o = groundAtlas.at(x, z), land = BiomeManager.getBiomeAt(x, z);
  const grass = o < 0 ? 0.5 : 0.2 + 0.8 * groundAtlas.data[o + 1] * (1 - swardWear.at(x, z).eaten);
  if (kind === 'bird') return grass * (1 - 0.8 * woodShade.at(x, z)); // how thick it stands: under crowns it is thin
  return land === 'SNOW' || land === 'ICE_SPIKES' ? Math.max(0.45, grass) : grass; // lichen, and mice, under the snow
};

/** How wide a mouth reaches (m), and how much of the grass there it takes in a second. */
const MOUTHS: Partial<Record<GroupKind, { reach: number; rate: number }>> = { deer: { reach: 0.3, rate: 0.13 }, hare: { reach: 0.05, rate: 0.07 } };
const grazeAt: NonNullable<WildlifeWorld['graze']> = (kind, x, z, dt) => {
  const m = MOUTHS[kind];
  if (m) swardWear.graze(x, z, m.reach, m.rate * dt);
  if (kind === 'deer') youngTrees.browse(x, z, dt);
};

/** Hooves and paws leave their tracks in long grass: how wide, and how flat. */
const HOOVES: Partial<Record<GroupKind, { reach: number; most: number; /** How far out a lying body presses the grass (m). */ bed?: number }>> = { deer: { reach: 0.05, most: 0.45, bed: 0.6 }, boar: { reach: 0.15, most: 0.6, bed: 0.65 }, fox: { reach: 0, most: 0.3, bed: 0.3 }, wolf: { reach: 0.05, most: 0.45, bed: 0.55 } };

/** The feet of everyone who walks, by animal. */
const feet = new WeakMap<Agent, Feet>();

/** Fires and torches that burn, and the torch in the player's hand. */
const fireNear: NonNullable<WildlifeWorld['fire']> = (x, z, reach) => {
  let best: { x: number; z: number } | null = null, near = reach;
  for (const f of flames()) { const d = Math.hypot(f.x - x, f.z - z); if (d < near) { near = d; best = { x: f.x, z: f.z }; } }
  return best;
};

const hearthNear: NonNullable<WildlifeWorld['hearth']> = (x, z, reach) => {
  let best: ReturnType<NonNullable<WildlifeWorld['hearth']>> = null, near = reach;
  for (const f of hearths()) { const d = Math.hypot(f.x - x, f.z - z); if (d < near) { near = d; best = f; } }
  return best;
};

/** What is said of a nest, each once. */
const NEST_WORDS: Record<NestNews['kind'], string> = {
  found: 'Two birds have found the nest box. Keep a few steps away and watch',
  moved: 'They have moved in. Now they carry grass to build with',
  hatched: 'The eggs have hatched. Listen: they are fed all day long',
  leaving: 'The young look out. Today they leave the nest',
  flown: 'The nest is empty. Clean the box out with {take}, and another pair will come',
};
/** Answers still on their way. */
const answers = new Set<ReturnType<typeof setTimeout>>();

/** A howl is heard from where the wolf stands; an answer from far away, a while later. */
const heard: NonNullable<WildlifeWorld['voice']> = (what, from, seconds) => {
  const howl = (x: number, y: number, z: number, seed: number, lasts: number) => window.dispatchEvent(new CustomEvent('vc-audio-howl', { detail: { x, y, z, seed, seconds: lasts, away: Math.hypot(x - playerState.x, z - playerState.z) } }));
  if (what === 'bark' || what === 'huff' || what === 'seep' || what === 'cheep' || what === 'chink' || what === 'hoot' || what === 'kewick') { window.dispatchEvent(new CustomEvent('vc-audio-animal', { detail: { what, x: from.x, y: from.y, z: from.z, seed: from.seed } })); return; }
  if (what === 'howl') { howl(from.x, from.y, from.z, from.seed, seconds); return; }
  const way = Math.random() * Math.PI * 2, far = 190 + Math.random() * 60;
  for (let i = 0; i < 3; i++) {
    const one = setTimeout(() => { answers.delete(one); howl(playerState.x + Math.sin(way) * far, playerState.y + 10, playerState.z + Math.cos(way) * far, Math.random(), 3.6 + Math.random() * 1.8); }, 5000 + i * 1500 + Math.random() * 900);
    answers.add(one);
  }
};

/** Up to n places on the boughs of the nearest tree that has any, not all in one spot. */
const seatsNear = (x: number, z: number, n: number, rand: () => number, stout: boolean): { x: number; y: number; z: number; tree: number; yaw: number; root: { x: number; z: number } }[] => {
  const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
  const near: { trees: Float32Array; o: number; ox: number; oz: number; d: number }[] = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const trees = chunkDataManager.getChunk(`${cx + i},${cz + j}`)?.treePositions;
    if (!trees) continue;
    const ox = (cx + i) * CHUNK_SIZE_XZ, oz = (cz + j) * CHUNK_SIZE_XZ;
    for (let o = 0; o < trees.length; o += 5) {
      const d = Math.hypot(ox + trees[o] - x, oz + trees[o + 2] - z);
      if (d < 20) near.push({ trees, o, ox, oz, d });
    }
  }
  near.sort((a, b) => a.d - b.d);
  for (const { trees, o, ox, oz } of near) {
    const [tx, ty, tz, type, scale] = trees.subarray(o, o + 5);
    const seats = TreeGeometryFactory[stout ? 'roosts' : 'perches'](type, treeVariant(type, tx, tz)), each = stout ? 4 : 3;
    if (!seats?.length) continue;
    const turn = treeRotationY(tx, tz), c = Math.cos(turn) * scale, s = Math.sin(turn) * scale;
    const found: ReturnType<typeof seatsNear> = [];
    for (let k = 0; k < 40 && found.length < n; k++) {
      const q = Math.floor(rand() * (seats.length / each)) * each;
      const p = { x: ox + tx + c * seats[q] + s * seats[q + 2], y: ty + seats[q + 1] * scale, z: oz + tz - s * seats[q] + c * seats[q + 2], tree: type, root: { x: ox + tx, z: oz + tz }, yaw: stout ? seats[q + 3] + turn + (rand() < 0.5 ? 1 : -1) * Math.PI / 2 : 0 };
      if (p.y - ty > 1.5 && found.every((f) => Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z) > 0.45)) found.push(p);
    }
    if (found.length) return found;
  }
  return [];
};
/** Whether a tree still stands with its foot here; land that is not loaded says yes. */
const treeAt = (x: number, z: number): boolean => {
  // A foot may stand a little way outside the chunk its tree belongs to.
  for (const cx of new Set([Math.floor((x - 3) / CHUNK_SIZE_XZ), Math.floor((x + 3) / CHUNK_SIZE_XZ)])) for (const cz of new Set([Math.floor((z - 3) / CHUNK_SIZE_XZ), Math.floor((z + 3) / CHUNK_SIZE_XZ)])) {
    const trees = chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
    if (!trees) return true;
    for (let o = 0; o < trees.length; o += 5) if (Math.hypot(cx * CHUNK_SIZE_XZ + trees[o] - x, cz * CHUNK_SIZE_XZ + trees[o + 2] - z) < 0.1) return true;
  }
  return false;
};
const findPerches: NonNullable<WildlifeWorld['perches']> = (x, z, n, rand) => seatsNear(x, z, n, rand, false).map(({ x, y, z, tree }) => ({ x, y, z, tree }));

/** The land as the animals ask it: ground, water and what stands on it come from `inTheWay.ts`. */
const between: Solid[] = [];
/** Whether one sees it: near enough, about where one looks, and neither a trunk nor a rise of the ground before it. */
const inView = (a: Agent, camera: THREE.Camera, world: WildlifeWorld): boolean => {
  const { x, y, z } = camera.position, dx = a.x - x, dz = a.z - z, far = Math.hypot(dx, dz), looks = camera.getWorldDirection(scratchFacing);
  if (far > 42 || far < 1 || dx * looks.x + dz * looks.z < 0.9 * far * Math.hypot(looks.x, looks.z)) return false;
  for (let k = 0.2; k < 0.95; k += 0.15) if (world.groundAt(x + dx * k, z + dz * k) > y + (a.y + 1 - y) * k) return false;
  for (const s of world.solids?.(x + dx / 2, z + dz / 2, far / 2, between) ?? []) {
    const k = ((s.ax - x) * dx + (s.az - z) * dz) / (far * far);
    if (k > 0 && k < 1 && s.top > a.y + 1 && gapTo(s, x + dx * k, z + dz * k) < 0.1) return false;
  }
  return true;
};

function createWorld(): WildlifeWorld {
  return {
    groundAt: groundUnder,
    waterAt: waterOver,
    depthAt: depthOver,
    solids: solidsNear,
    brook: (x, z, reach) => brooks.near(x, z, reach),
    habitat: (kind, x, z) => {
      const depth = WATER_LEVEL - groundUnder(x, z), here = KINDS[kind].suits(BiomeManager.getBiomeAt(x, z), depth);
      const life = here < 1 ? healedLand.at(x, z) : 0;
      return life > 0 ? Math.max(here, life * KINDS[kind].suits('THE_GROVE', depth)) : here; // healed desert or snow is grove
    },
    haven: (x, z, within) => healedLand.haven(x, z, within),
  };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WildlifeManager: React.FC<{ enabled: boolean; seed: number; worldType: string }> = ({ enabled, seed, worldType }) => {

  const { world: physics, rapier } = useRapier();
  useEffect(() => friends.bind(seed, worldType), [seed, worldType]);
  useEffect(() => feasts.bind(seed, worldType), [seed, worldType]);
  useEffect(() => {
    const ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    // The player's own body is about the eye: whoever has no type is nobody's wall.
    friends.blocked = (eye, dir, within) => {
      ray.origin = { x: eye.x, y: eye.y, z: eye.z }; ray.dir = { x: dir.x, y: dir.y, z: dir.z };
      return within > 0 && !!physics.castRay(ray, within, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (c) => !!(c.parent()?.userData as { type?: string } | undefined)?.type);
    };
    return () => { friends.blocked = () => false; };
  }, [physics, rapier]);
  /** A trout has just made a ring near by. */
  const risen = useRef(false);
  const world = useMemo(() => {
    const w = createWorld();
    w.flower = (x, z, reach, rand, like) => {
      const f = meadowFlowers.pick(x, z, reach, rand, like);
      return f && { x: f.x, z: f.z, kind: f.kind, head: () => headOf(f, sharedUniforms.uTime.value, sharedUniforms.uRain.value), stands: () => meadowFlowers.stands(f) };
    };
    w.weed = (x, z) => meadowFlowers.weedAt(x, z);
    const river = new RiverCurrent(), pull = { vx: 0, vz: 0 };
    w.current = (x, z) => { river.at(x, z, pull); return { x: pull.vx, z: pull.vz }; };
    w.lure = () => fishing.lure;
    w.ring = (x, z) => {
      const far = Math.hypot(x - playerState.x, z - playerState.z);
      addWaterRings(x, z);
      if (far < 24) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'tread', depth: 0.1, loudness: 0.3 * (1 - far / 24) } }));
      risen.current = far < 20;
    };
    w.pollinated = (f, rand) => { meadowFlowers.setSeed(f, rand); };
    w.perches = findPerches; w.roosts = (x, z, n, rand) => seatsNear(x, z, n, rand, true); w.treeAt = treeAt; w.plantSeed = (type, x, z) => { youngTrees.sow(type, x, z, 'bird'); }; w.cover = findCover; w.food = foodAt; w.graze = grazeAt; w.wooded = (x, z) => woodShade.at(x, z); w.eaten = (x, z) => swardWear.at(x, z).eaten; w.conditions = { daylight: 1, rain: 0 }; w.fire = fireNear; w.hearth = hearthNear; w.voice = heard; w.wind = WIND_WAY;
    w.sings = (a) => {
      const away = Math.hypot(a.x - playerState.x, a.z - playerState.z), side = Math.sin(Math.atan2(a.x - playerState.x, -(a.z - playerState.z)) + playerState.rotation);
      if (away < 45) window.dispatchEvent(new CustomEvent('vc-audio-bird', { detail: { pan: side * 0.85, night: false, after: 0, loudness: 0.35 + 0.6 / (1 + away / 12) } }));
    };
    // The rootling walks right beside the player: stand it on the real terrain
    // collider (digs included). The 1 m analytic grid sat it up to half a metre
    // into slopes. A hit far above the creature is a roof overhead: ignore it.
    const ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    w.surfaceAt = (x, z, yHint) => {
      ray.origin = { x, y: yHint + 1.5, z };
      const hit = physics.castRay(ray, 4, true, undefined, undefined, undefined, undefined,
        (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
      if (!hit) return null;
      const y = yHint + 1.5 - hit.timeOfImpact;
      return y > yHint + 1.0 ? null : y;
    };
    // What birds could stand on: land, wood, stone, but nothing that is loose, unless it is a log that lies still.
    const firm = (c: { parent: () => { userData?: unknown; isDynamic: () => boolean; linvel: () => { x: number; y: number; z: number } } | null }) => {
      const b = c.parent(), type = (b?.userData as { type?: string } | undefined)?.type;
      if (!b || !type || !b.isDynamic()) return !!b && !!type;
      const v = b.linvel();
      return type === 'log' && Math.hypot(v.x, v.y, v.z) < 0.1;
    };
    const feel = (x: number, y: number, z: number, way: 1 | -1, reach: number) => physics.castRay(new rapier.Ray({ x, y, z }, { x: 0, y: way, z: 0 }), reach, true, undefined, undefined, undefined, undefined, way > 0 ? (c: Parameters<typeof firm>[0]) => firm(c) && (c.parent()?.userData as { type?: string }).type !== 'flora_tree' : firm)?.timeOfImpact ?? null;
    feasts.feel = { down: (x, y, z) => { const d = feel(x, y, z, -1, 0.6); return d === null ? null : y - d; }, roofed: (x, y, z) => feel(x, y + 0.12, z, 1, 14) !== null };
    w.feast = (x, z, reach, who, keep) => feasts.near(x, z, reach, who, keep); w.peck = (id, dt) => feasts.peck(id, dt); w.nerve = () => feasts.nerve;
    return w;
  }, [physics, rapier]);
  /** Which way the eye looked, how fast it turns, and whether the sky is open over it. */
  const holding = useRef({ x: 0, y: 0, z: 1, turning: 0, asks: 0, open: false, up: 0, climbs: 0 });
  const groups = useRef<Group[]>([]);
  world.prey = (x, z, reach, kind = 'hare') => {
    let best: Group['members'][number] | null = null, near = reach;
    for (const g of groups.current) if (g.kind === kind && !g.bond) for (const a of g.members) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < near) { near = d; best = a; }
    }
    return best;
  };
  const lastPlayer = useRef<{ x: number; z: number; speed: number } | null>(null);
  const rand = useMemo(() => mulberry32(0xa11ce), []);
  /** Test mode: only these creatures, standing where they were put. */
  const held = useRef(false);
  const spawnTimer = useRef(0), hinted = useRef(false), unseen = useRef(false);
  const rootling = useRef<RootlingState>({
    active: false, agent: makeAgent(0, 0, 0, 0, rand), mode: 'wait', targetX: 0, targetZ: 0, timer: 0,
  });
  const rootlingCooldown = useRef(8);
  const glowAnchor = useRef<THREE.Group>(null);
  const glowLight = useRef<VirtualPointLight>(null);

  const bodies = useCreatureBodies();
  const carriedMeshes = useRef<THREE.Group>(null);
  const carriedStick = useRef<THREE.Group>(null);
  useEffect(() => () => nests.clear(), [seed, worldType]);

  // What the field notes can see: every animal out now.
  useEffect(() => {
    wildlifeInSight.all = () => {
      const r = rootling.current, out: Seen[] = r.active ? [{ page: 'rootling', state: r.mode, agent: r.agent }] : [];
      for (const g of groups.current) for (const agent of g.members) out.push({ page: g.kind, state: agent.acts ?? g.state, agent, nest: nests.stage(g.nest), scolded: !!g.owl?.ringed && g.owl.scolded > 0 });
      return out;
    };
    return () => { wildlifeInSight.all = () => []; };
  }, []);

  // The whistle: who hears it, comes or answers.
  useEffect(() => {
    const wild = () => groups.current.filter((g) => !isApart(g));
    const blown = () => {
      const daylight = world.conditions?.daylight ?? 1, near = { x: playerState.x, z: playerState.z };
      friends.call(near);
      for (const { who, x, z, away } of answerCall(wild(), near, daylight, suitsAnimal('bird', near.x, near.z), rand)) {
        if (who === 'wolves') continue; // the pack sings for itself (`pack.song`)
        // Left or right of where the player looks.
        const side = Math.sin(Math.atan2(x - near.x, -(z - near.z)) + playerState.rotation);
        window.dispatchEvent(new CustomEvent('vc-audio-bird', { detail: { pan: side * 0.85, night: who === 'owl', after: 1.5 + rand() * 1.1, loudness: 0.75 + 0.6 / (1 + away / 25) } }));
      }
    };
    // The bell: wolves go, and a rootling that has something to show comes at once.
    const rung = (e: Event) => { hearBell(wild(), (e as CustomEvent<{ x: number; y: number; z: number }>).detail, rand, world); rootlingCooldown.current = Math.min(rootlingCooldown.current, 3); };
    window.addEventListener('vc-audio-whistle', blown);
    window.addEventListener('vc-audio-bell', rung);
    const conch = () => hearConch(wild(), playerState, world.conditions?.daylight ?? 1, rand);
    window.addEventListener('vc-audio-conch', conch);
    return () => { window.removeEventListener('vc-audio-whistle', blown); window.removeEventListener('vc-audio-bell', rung); window.removeEventListener('vc-audio-conch', conch); };
  }, [world, rand]);

  useEffect(() => () => {
    forget(); friends.leave();
    answers.forEach(clearTimeout); answers.clear();
  }, [world]);

  // Debug: window.__wildlife.summary() / .groups for locating creatures.
  useEffect(() => {
    const api = {
      groups: groups.current,
      summary: () => groups.current.map((g) => ({ kind: g.kind, state: g.state, aim: g.needs?.aim, thirst: g.needs && +g.needs.thirst.toFixed(2), n: g.members.length, x: Math.round(g.members[0].x), y: Math.round(g.members[0].y), z: Math.round(g.members[0].z) })),
      rootling: () => rootling.current,
      perches: (x: number, z: number, n = 6) => world.perches?.(x, z, n, Math.random) ?? [],
      roosts: (x: number, z: number, n = 6) => world.roosts?.(x, z, n, Math.random) ?? [],
      /** Stand creatures still for pictures (`pose` over the agent's own fields); an empty list lets the world run on. */
      hold: (all: Array<{ kind: Group['kind'] | 'rootling'; x: number; z: number; yaw: number; state?: string; pose?: Partial<Group['members'][number]> }>) => {
        held.current = all.length > 0;
        rootling.current.active = false;
        const list = all.flatMap((c) => {
          if (c.kind !== 'rootling') return [{ ...c, kind: c.kind }];
          Object.assign(rootling.current, { active: true, mode: c.state ?? 'wait', timer: 1e9, agent: Object.assign(makeAgent(c.x, world.groundAt(c.x, c.z), c.z, 0, rand), { yaw: c.yaw, seed: 0.5 }, c.pose, { species: 'rootling' }) });
          return [];
        });
        groups.current = list.map(({ kind, x, z, yaw, state, pose }) => {
          const a = Object.assign(makeAgent(x, world.surfaceAt?.(x, z, world.groundAt(x, z)) ?? world.groundAt(x, z), z, 0, rand), { yaw, seed: 0.5, species: KINDS[kind].body(1, rand, []) }, pose);
          return { kind, state: (state as Group['state'] | undefined) ?? (kind === 'bird' ? 'ground' : KINDS[kind].begins), timer: 1e9, tx: x, ty: a.y, tz: z, members: [a] };
        });
      },
      /** The nest boxes: how far each nest is, and minutes that go by at once. */
      nests: { all: () => nestBoxes().map((b) => ({ ...b, stage: b.began === undefined ? null : stageOf(b.began, Date.now() + nestClock.ahead) })), pass: (minutes: number) => { nestClock.ahead += minutes * 60000; }, birds: () => groups.current.filter((g) => g.nest).flatMap((g) => g.members.map((a) => ({ x: a.x, y: a.y, z: a.z, does: a.acts, sat: !!a.sat }))) },
      /** Nobody minds the player any more, so that one can look at them from close by. */
      unseen: (on: boolean) => { unseen.current = on; },
      /** Let the held creatures live on from where they stand. */
      release: () => { held.current = false; for (const g of groups.current) g.timer = 1; },
    };
    Object.defineProperty(api, 'groups', { get: () => groups.current });
    (window as unknown as { __wildlife?: typeof api }).__wildlife = api;
    return () => { delete (window as unknown as { __wildlife?: typeof api }).__wildlife; };
  }, []);

  useFrame((state, delta) => {
    if (!enabled) return;
    frameProfiler.begin('wildlife');
    const dt = Math.min(delta, 0.05);
    keepUp(dt, playerState.x, playerState.z);
    // Player's horizontal speed (smoothed) so the rootling can keep ahead of them.
    const lp = lastPlayer.current;
    const inst = lp && dt > 0 ? Math.min(40, Math.hypot(playerState.x - lp.x, playerState.z - lp.z) / dt) : 0;
    const playerSpeed = lp ? lp.speed + (inst - lp.speed) * Math.min(1, dt * 5) : 0;
    lastPlayer.current = { x: playerState.x, z: playerState.z, speed: playerSpeed };
    const player = { x: playerState.x, y: playerState.y, z: playerState.z, speed: playerSpeed, softly: (gifted('softStep') ? GIFT.softStep : 1) * friends.calms, low: playerState.low, masked: friends.calms < 1 };
    const daylight = THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.1, 0.15);
    const rain = Math.max(sharedUniforms.uRain.value, sharedUniforms.uSnowfall.value); // snow drives them under trees too
    if (world.conditions) { world.conditions.daylight = daylight; world.conditions.rain = rain; world.conditions.sun = sharedUniforms.uSunDir.value.y; world.conditions.rising = sharedUniforms.uSunDir.value.x < 0; }
    sharedUniforms.uEyeshine.value = THREE.MathUtils.smoothstep(1 - daylight, 0.6, 1) * (flameInHand() ? 6 : 0.5);
    const vitality = useGroveStore.getState().vitality;
    const life = 0.35 + 0.65 * vitality;

    // --- Population management (1 Hz) ---
    if (!held.current) spawnTimer.current -= dt;
    if (spawnTimer.current <= 0) {
      spawnTimer.current = 1;
      const facing = state.camera.getWorldDirection(scratchFacing);
      // Despawn far groups (and birds at night: they roost out of sight).
      groups.current = groups.current.filter((g) => {
        if (isApart(g)) return true; // `friends`, `nests` and `onHand` see to them
        const a = g.members[0];
        const away = Math.hypot(a.x - player.x, a.z - player.z), k = KINDS[g.kind];
        if (g.kind === 'butterfly' && away > 12 && k.groups(life, daylight, rain) === 0) return false; // gone to shelter
        const far = away > (k.ring?.[2] ?? DESPAWN);
        const roost = g.kind === 'bird' && daylight < 0.15 && Math.hypot(a.x - player.x, a.z - player.z) > 40;
        return !far && !roost;
      });
      const count = (k: Group['kind']) => groups.current.filter((g) => g.kind === k && !isApart(g)).length;
      const members = (k: Group['kind']) => groups.current.filter((g) => g.kind === k && !isApart(g)).reduce((n, g) => n + g.members.length, 0);
      const healed = healedLand.haven(player.x, player.z, 30);
      for (const [kind, k] of KIND_LIST) {
        const about = awake(kind, world), usual = k.groups(life, daylight, rain) + (AWAKE[kind] && k.gathers && about > 0.75 ? 1 : 0); // more of them are out at their hours
        if (count(kind) >= usual + (k.gathers && usual > 0 && healed ? 1 : 0)) continue;
        const [nearest, furthest] = k.ring ?? [SPAWN_MIN, SPAWN_MAX];
        const ang = rand() * Math.PI * 2, r = nearest + rand() * (furthest - nearest);
        const x = player.x + Math.cos(ang) * r, z = player.z + Math.sin(ang) * r;
        const travels = k.travels && world.waterAt(x, z) === null && healedLand.haven(x, z, NEEDS.havenReach) ? 0.35 : 0;
        if (rand() > Math.max(world.habitat(kind, x, z), travels)) continue;
        // What walks comes into view from afar, or from behind; it is never suddenly there.
        if ((k.begins === 'graze' || kind === 'owl') && r < 65 && Math.cos(Math.atan2(x - player.x, z - player.z) - Math.atan2(facing.x, facing.z)) > 0.45) continue;
        if (kind === 'owl' && !world.roosts?.(x, z, 1, rand).length) continue; // no tree, no owl
        if (kind === 'butterfly' && rand() > 0.15 && meadowFlowers.near(x, z, 5).filter((f) => FLOWERS[f.kind].heads[1] > 0).length < 4) continue; // they go where the flowers are
        const n = k.together[0] + Math.floor(rand() * (k.together[1] - k.together[0] + 1));
        if (members(kind) + n > k.most) continue;
        const g: Group = { kind, state: k.begins, timer: 2 + rand() * 6, tx: x, ty: world.groundAt(x, z) + 15, tz: z, members: [] };
        for (let i = 0; i < n; i++) {
          let mx = x + (rand() - 0.5) * k.spread, mz = z + (rand() - 0.5) * k.spread;
          if (k.begins === 'graze') {
            // On its feet, on dry ground, and in nothing: where there is no such place, not at all.
            const room = moverOf(kind).room, clear = (p: { x: number; z: number } | null) => !!p && g.members.every((m) => Math.hypot(m.x - p.x, m.z - p.z) > room * 2);
            let spot = freeSpot(world, mx, mz, room + 0.1, 3);
            if (!clear(spot)) spot = freeSpot(world, x + (rand() - 0.5) * 6, z + (rand() - 0.5) * 6, room + 0.1, 4);
            if (!spot || !clear(spot) || !dryWay(x, z, spot.x, spot.z, world)) continue;
            mx = spot.x; mz = spot.z;
          }
          if (kind === 'trout') {
            const place = placeNear(x, z, 8, world, rand, groups.current.filter((o) => o.kind === 'trout').flatMap((o) => o.members).concat(g.members), false);
            if (!place) break;
            // Never suddenly there in clear water before one's eyes.
            const px = place.x - player.x, pz = place.z - player.z;
            if (Math.hypot(px, pz) < 24 && Math.cos(Math.atan2(px, pz) - Math.atan2(facing.x, facing.z)) > 0.45) break;
            mx = place.x; mz = place.z;
          }
          const a = makeAgent(mx, k.height(world.groundAt(mx, mz), rand), mz, groups.current.length, rand);
          a.species = k.body(i, rand, g.members);
          g.members.push(a);
        }
        const Y = YOUNG[kind], [mother] = g.members;
        if (Y && mother?.species === Y.of && rand() < Y.chance) for (let i = Y.litter[0] + Math.floor(rand() * (Y.litter[1] - Y.litter[0] + 1)); i > 0; i--) {
          const spot = freeSpot(world, mother.x + (rand() - 0.5) * 3, mother.z + (rand() - 0.5) * 3, moverOfYoung(kind).room, 2);
          if (spot && dryWay(mother.x, mother.z, spot.x, spot.z, world)) g.members.push(Object.assign(makeAgent(spot.x, world.groundAt(spot.x, spot.z), spot.z, 0, rand), { species: Y.species, mother, yaw: mother.yaw }));
        }
        if (g.members.length) groups.current.push(g);
      }

      // Rootling guide: appears when the Lumina compass has somewhere to go.
      const r = rootling.current;
      rootlingCooldown.current -= 1;
      const compass = useGroveStore.getState().compass;
      if (!r.active && compass && compass.distance > 30 && compass.distance < 400 && rootlingCooldown.current <= 0 && daylight > 0.1) {
        const dir = Math.atan2(compass.x - player.x, compass.z - player.z);
        const spot = freeSpot(world, player.x + Math.sin(dir) * 10, player.z + Math.cos(dir) * 10, 0.4, 3);
        // On ground one can see from here: not up on a cliff.
        if (spot && Math.abs(world.groundAt(spot.x, spot.z) - player.y) < 7) {
          const { x: sx, z: sz } = spot;
          r.agent = makeAgent(sx, world.groundAt(sx, sz), sz, -1, rand);
          r.agent.yaw = dir + Math.PI;
          r.agent.species = 'rootling'; r.agent.air = -1;
          r.active = true; r.mode = 'wait'; r.lost = 0; r.targetX = compass.x; r.targetZ = compass.z;
          rootlingCooldown.current = 90;
        }
      }
      if (r.active && r.mode === 'burrow' && (r.lost ?? 0) > 1) rootlingCooldown.current = Math.min(rootlingCooldown.current, 4); // no way on: it comes up elsewhere
      if (r.active && compass) { r.targetX = compass.x; r.targetZ = compass.z; }
      if (r.active && Math.hypot(r.agent.x - player.x, r.agent.z - player.z) > DESPAWN) r.active = false;
    }

    // --- Behaviour ---
    if (held.current) {
      // Posed animals only keep the speed they were given.
      if (rootling.current.active) { const a = rootling.current.agent; a.x += a.vx * dt; a.z += a.vz * dt; }
      for (const g of groups.current) for (const a of g.members) { a.x += a.vx * dt; a.z += a.vz * dt; if (g.state !== 'fly' && !swims(g.kind) && !a.spot?.high) a.y = world.groundAt(a.x, a.z); }
    } else {
      const eye = state.camera.position, looks = state.camera.getWorldDirection(scratchFacing);
      groups.current = friends.live(groups.current, dt, player, world, rand, (x, z) => { const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz); return d > 90 || (dx * looks.x + dz * looks.z) / Math.max(0.1, d * Math.hypot(looks.x, looks.z)) < 0.25; });
      friends.glance(eye, looks);
      const homes = nestBoxes(), nesting = nests.step(homes, dt, Date.now() + nestClock.ahead, unseen.current ? { ...player, x: player.x + 25 } : player, world, rand);
      groups.current = [...groups.current.filter((g) => !g.nest), ...nesting.groups, ...nesting.free];
      for (const n of nesting.news) {
        if (n.kind === 'moved') setNest(n.box.id, n.box.began);
        if (Math.hypot(n.box.x - player.x, n.box.z - player.z) < 30) tellOnce(`nest-${n.kind}`, NEST_WORDS[n.kind]);
      }
      // Berries held out in a quiet hand, under the open sky.
      const reach = holding.current, way = Math.atan2(looks.x, looks.z), turned = Math.acos(Math.max(-1, Math.min(1, looks.x * reach.x + looks.y * reach.y + looks.z * reach.z))) / Math.max(dt, 1e-3);
      reach.turning += (Math.min(20, turned) - reach.turning) * Math.min(1, dt * 6); reach.x = looks.x; reach.y = looks.y; reach.z = looks.z;
      // Up or down a rope or a ladder is no keeping still either.
      reach.climbs += (Math.min(20, Math.abs(player.y - reach.up) / Math.max(dt, 1e-3)) - reach.climbs) * Math.min(1, dt * 6); reach.up = player.y;
      let hand: Held | null = null;
      if (holds.at.shows === ItemType.BERRIES && !isIdling() && feasts.meals >= HAND.meals) {
        if ((reach.asks -= dt) <= 0) { reach.asks = 1; reach.open = !feasts.feel?.roofed(eye.x, eye.y + 0.3, eye.z); }
        const { x, y, z } = holds.at;
        if (reach.open) hand = { x: x + looks.x * PERCH.on - Math.cos(way) * PERCH.right, y: y + PERCH.up, z: z + looks.z * PERCH.on + Math.sin(way) * PERCH.right, yaw: way + Math.PI };
        tellOnce('birds-hand', 'The small birds know you by now. Hold berries out and keep still: one may come to your hand');
      }
      const guest = onHand.step(groups.current, dt, { player, hand, turning: reach.turning, climbing: reach.climbs, meals: feasts.meals }, world, rand);
      groups.current = guest.groups;
      if (onHand.awaited) { holds.offer = Math.max(holds.offer, 0.9); holds.offerLow = false; }
      if (guest.ate) useInventoryStore.getState().removeItem(ItemType.BERRIES);
      // The one that has been pulled out is no longer in the river.
      if (fishing.caught) { for (const g of groups.current) g.members = g.members.filter((a) => a !== fishing.caught); groups.current = groups.current.filter((g) => g.members.length > 0); fishing.caught = null; }
      if (risen.current) { risen.current = false; tellOnce('trout', 'A trout came up there. With a rod, cast beside its ring, not on top of it'); }
      for (const g of groups.current) if (!isApart(g)) KINDS[g.kind].live(g, dt, threatTo(g, groups.current, unseen.current ? { ...player, x: player.x + 5000 } : player), world, rand);
    }
    for (const g of groups.current) {
      const h = HOOVES[g.kind];
      if (h) for (const a of g.members) if (!a.air) {
        const step = Math.hypot(a.vx, a.vz) * dt;
        if (step > 0.004) swardWear.tread(a.x, a.z, a.vx, a.vz, h.reach, step * 0.8, h.most);
        // Who lies has a bed: pressed flat by the body, it lets one see who is in it, and is still there when they have gone.
        else if (a.low === 1 && h.bed) for (const by of [-0.35, 0.35]) swardWear.tread(a.x + Math.sin(a.yaw) * by, a.z + Math.cos(a.yaw) * by, Math.sin(a.yaw), Math.cos(a.yaw), h.bed, dt * 0.5, 0.92);
      }
      const gait = (GAITS as Partial<Record<GroupKind, (typeof GAITS)[keyof typeof GAITS]>>)[g.kind];
      if (gait) for (const a of g.members) if (!a.mother && (!a.air || g.kind === 'hare')) { // (the young are too light to leave a print)
        let f = feet.get(a);
        if (!f) feet.set(a, f = new Feet(gait));
        f.walk(tracks, a.x, a.y, a.z, Math.hypot(a.vx, a.vz));
      }
    }
    for (const g of groups.current) for (let i = 0; i < g.members.length; i++) partWater(`${g.kind}${groups.current.indexOf(g)}.${i}`, g.members[i], swims(g.kind), player);
    spreadAlarm(groups.current, rand);
    if (!held.current) scoldOwls(groups.current, dt, world, rand);
    // Found out by the nose, in plain sight: how it goes, said once.
    if (!hinted.current && (hinted.current = groups.current.some((g) => g.smells && inView(g.members[0], state.camera, world)))) tellOnce('scent', useSettingsStore.getState().inputMode === 'touch' ? 'The wind took your scent to it. Walk into the wind to get close' : 'The wind took your scent to it. Walk into the wind, crouched with Z, to get close');
    if (!held.current && updateRootling(rootling.current, dt, player, world)) {
      const grove = useGroveStore.getState();
      grove.record('creaturesGuided');
      grove.announce({ kind: 'discovery', title: 'A rootling led you home', detail: 'The Lumina grows stronger' });
    }

    const r = rootling.current;
    bodies.draw(r.active ? [...groups.current, { state: r.mode, members: [r.agent] }] : groups.current, dt, world);
    drawCarried(nests.carried, carriedMeshes.current, bodies.beakOf);
    { const stick = carriedStick.current; if (stick && !(friends.carrier && bodies.inMouth(friends.carrier, stick))) stick.position.set(0, -900, 0); }
    // Its light falls ahead of it, not on itself; by day it is barely there.
    if (glowAnchor.current) glowAnchor.current.position.set(r.agent.x + Math.sin(r.agent.yaw) * 0.75, r.agent.y + 0.75 + (r.agent.air ?? 0), r.agent.z + Math.cos(r.agent.yaw) * 0.75);
    if (glowLight.current) glowLight.current.intensity = r.active ? 0.08 + 0.24 * (1 - daylight) : 0;
    frameProfiler.end('wildlife');
  });

  return (
    <>
      <primitive object={bodies.root} />
      <Carried ref={carriedMeshes} />
      <CarriedStick ref={carriedStick} />
      <group ref={glowAnchor}>
        {/* Constant light count (pooled): dimmed to 0 when no rootling is out. */}
        <PooledPointLight ref={glowLight} color="#8ff7ff" intensity={0} distance={7} decay={2} />
      </group>
    </>
  );
};
