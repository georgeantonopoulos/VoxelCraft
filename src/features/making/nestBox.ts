import * as THREE from 'three';
import { ItemType } from '@/types';
import { useWorldStore, type EntityData } from '@/state/WorldStore';
import { WATER_LEVEL } from '@/constants';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { healedLand } from '@features/terrain/logic/healedLand';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { NEST, stageOf, type NestBox } from '@features/creatures/wildlife/nesting';
import { FLAT_ROOM, HOOK } from './makings';

/** The nest box as a thing (metres; its picture is NestBoxMesh.tsx): half its width, depth, height, thickness of its boards, how far its roof falls, its hole and the peg below it. */
export const NESTBOX = { half: 0.085, deep: 0.17, tall: 0.27, board: 0.014, slope: 0.045, hole: { y: 0.035, r: 0.031 }, peg: { y: -0.026, long: 0.06 } } as const;
/** How high a box must hang, so that no fox reaches it (m). */
const HIGH = 1.3;
/** Its middle, from where the thing hangs: up, and out from the wall. */
export const NEST_AT = { up: HOOK, out: NESTBOX.deep / 2 - FLAT_ROOM } as const;

const BARE = new Set(['SNOW', 'ICE_SPIKES', 'DESERT', 'RED_DESERT']);

export type Clear = (from: THREE.Vector3, way: THREE.Vector3, reach: number) => number;
/** Why a box cannot hang there (`at`: where the thing would be; `clear` says how far the air is free from a place that way, m; `wood` the same of boughs as they are drawn). */
export const badPlace = (at: THREE.Vector3, facing: THREE.Quaternion, clear: Clear, wood: Clear = clear): string | null => {
  const way = new THREE.Vector3(0, 0, 1).applyQuaternion(facing), from = at.clone().addScaledVector(way, NESTBOX.deep + 0.08); from.y += NEST_AT.up;
  if (clear(from, new THREE.Vector3(0, -1, 0), HIGH) < HIGH) return 'Hang it higher, where no fox can reach it';
  // Its own room first: up both of its edges, from a little below it to over its roof, close to the wall and further out.
  const side = new THREE.Vector3(way.z, 0, -way.x), up = new THREE.Vector3(0, 1, 0), tall = NESTBOX.tall + 0.16;
  for (const s of [-1, 0, 1]) for (const out of [0.6, 1.05]) {
    const foot = at.clone().addScaledVector(way, NESTBOX.deep * out).addScaledVector(side, s * (NESTBOX.half + 0.02)); foot.y += NEST_AT.up - tall / 2;
    if (clear(foot, up, tall) < tall || wood(foot, up, tall) < tall) return 'There is no room for it here. Try a little higher, lower or to the side';
  }
  if (clear(from, way, 2.2) < 2.2 || wood(from, way, 0.7) < 0.7) return 'Something stands before the hole. Birds need a clear way in';
  // A roof over it is no harm; a room is, with walls on every side.
  const room = from.clone().addScaledVector(way, 1);
  if (clear(room, up, 6) < 6 && [way, side, side.clone().negate()].every((to) => clear(room, to, 9) < 9)) return 'Birds do not come indoors. Hang it on a trunk or an outside wall';
  return null;
};

/** Why no small bird lives where that box hangs; null when they do. */
const noHome = (at: THREE.Vector3): string | null => {
  if (TerrainService.getHeightAt(at.x, at.z) > at.y + 4) return 'No bird comes down here. Hang the box under the open sky';
  if (BARE.has(BiomeManager.getBiomeAt(at.x, at.z)) && healedLand.at(at.x, at.z) < 0.3) return 'No songbird lives in this land. Hang the box where there are trees and grass';
  // They look for grass and food on dry ground close by; over a river that is its bank.
  for (let k = 0; k < 16; k++) if (TerrainService.getHeightAt(at.x + Math.sin(k * 0.785) * (k < 8 ? 7 : 14), at.z + Math.cos(k * 0.785) * (k < 8 ? 7 : 14)) > WATER_LEVEL + 0.3) return null;
  return 'There is only water around it. Birds need grass close by';
};
/** Why no pair will come to a box that hangs there; null when one will. */
export const noPair = (at: THREE.Vector3): string | null => {
  const none = noHome(at);
  if (none) return none;
  for (const e of useWorldStore.getState().entities.values()) if (e.type === ItemType.NESTBOX && e.position !== at && e.position.distanceTo(at) > 0.01 && e.position.distanceTo(at) < NEST.own) return 'Another box hangs close by. Each pair wants a dozen steps to itself';
  return null;
};

/** Of two that hang too close only the first one hung is lived in. */
const alone = (e: EntityData, all: EntityData[]): boolean => all.every((o) => o === e || o.position.distanceTo(e.position) >= NEST.own || (e.nest !== undefined ? o.nest === undefined || o.nest >= e.nest : o.nest === undefined && all.indexOf(e) < all.indexOf(o)));

const Z = new THREE.Vector3();
export const boxOf = (e: EntityData): NestBox => {
  Z.set(0, 0, 1); if (e.rotation) Z.applyQuaternion(e.rotation);
  const out = NEST_AT.out + NESTBOX.deep / 2 + NESTBOX.peg.long * 0.62;
  return { id: e.id, x: e.position.x + Z.x * out, y: e.position.y + NEST_AT.up + NESTBOX.peg.y + 0.006, z: e.position.z + Z.z * out, ox: Z.x, oz: Z.z, began: e.nest };
};
/** Every box birds may live in. The land about a box may heal, so it is looked at again now and then. */
let from: unknown = null, asked = 0, boxes: NestBox[] = [];
export const nestBoxes = (now = Date.now()): NestBox[] => {
  const { entities } = useWorldStore.getState();
  if (entities === from && Math.abs(now - asked) < 15000) return boxes;
  from = entities; asked = now;
  const all = [...entities.values()].filter((e) => e.type === ItemType.NESTBOX);
  return boxes = all.filter((e) => alone(e, all) && !noHome(e.position)).map(boxOf);
};
/** Test mode may let the days of a nest go by faster (ms ahead of the clock). */
export const nestClock = { ahead: 0 };
/** What a pair left behind once its young have flown. */
export const LEFT = { feather: 3, fibre: 1 } as const;
/** Of a box somebody wants to take down: lived in, left with an old nest in it, or empty. */
export const nestIn = (e: EntityData, now = Date.now() + nestClock.ahead): 'lived' | 'old' | null => (e.nest === undefined ? null : stageOf(e.nest, now) === 'done' ? 'old' : 'lived');
export const setNest = (id: string, nest: number | undefined): void => {
  const world = useWorldStore.getState(), e = world.entities.get(id);
  if (e) world.addEntity({ ...e, nest });
};
