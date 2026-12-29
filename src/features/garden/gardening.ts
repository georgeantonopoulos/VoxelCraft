import * as THREE from 'three';
import { create } from 'zustand';
import type { useRapier } from '@react-three/rapier';
import { GEN_VERSION, ISO_LEVEL, WATER_LEVEL } from '@/constants';
import { ItemType, MaterialType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { burntAt } from '@core/graphics/burns';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { besidePiece } from '@features/building/logic/beside';
import { groundUnder, headOf, meadowFlowers, type Flower } from '@features/flora/flowers/meadowFlowers';
import { sownFlowers } from '@features/flora/flowers/sownFlowers';
import { youngTrees } from '@features/flora/trees/youngTrees';
import { tellInTurn } from '@features/grove/FieldNotes';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { tellOnce } from '@features/making/atHand';
import type { MadeItem } from '@features/making/makings';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { brooks } from '@features/terrain/logic/brooks';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { swardWear } from '@features/terrain/logic/swardWear';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { GARDEN, LIFTED, REFUSED, SEEDS, climateRefuses, isFlowerItem, isSeed, itemOf, plantsBerries, soilRefuses, type FlowerItem, type Refusal, type Soil } from './garden';

/** The hand in the garden: what it looks at, what it presses in, what it takes up. The rules are `garden.ts`. */
type Physics = ReturnType<typeof useRapier>;

/** Whether what is in the hand would be planted where one looks: for the touch button. */
export const useGardenAim = create<{ plants: boolean }>(() => ({ plants: false }));

const SOILS: Partial<Record<MaterialType, Soil>> = {
  [MaterialType.GRASS]: 'turf', [MaterialType.JUNGLE_GRASS]: 'turf', [MaterialType.DIRT]: 'earth', [MaterialType.SNOW]: 'snow',
};
/** What the land is made of here: its nearest solid corner, as the mesh shows it. */
const soilAt = (p: THREE.Vector3): Soil => {
  let best = MaterialType.AIR, least = Infinity;
  for (let k = 0; k < 8; k++) {
    const x = Math.floor(p.x) + (k & 1), y = Math.floor(p.y) + ((k >> 1) & 1), z = Math.floor(p.z) + (k >> 2), d = Math.hypot(x - p.x, y - p.y, z - p.z);
    if (d < least && (terrainRuntime.densityAtWorld(x, y, z) ?? 0) > ISO_LEVEL) { least = d; best = terrainRuntime.getMaterialAtWorld(x, y, z) ?? MaterialType.AIR; }
  }
  return SOILS[best] ?? 'hard';
};

export interface SoilAhead { at: THREE.Vector3; soil: Soil; level: number }
/** The ground looked at within reach; null when something else is before it. */
export const soilAhead = (world: Physics['world'], rapier: Physics['rapier'], eye: THREE.Vector3, dir: THREE.Vector3): SoilAhead | null => {
  const hit = world.castRayAndGetNormal(new rapier.Ray(eye, dir), GARDEN.reach, true, undefined, undefined, undefined, undefined,
    (c) => ['terrain', 'log', 'standing_stone', 'flora_tree', 'fallen_tree'].includes((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
  if (!hit || (hit.collider.parent()?.userData as { type?: string } | undefined)?.type !== 'terrain') return null;
  const at = eye.clone().addScaledVector(dir, hit.timeOfImpact);
  return { at, soil: soilAt(at), level: hit.normal.y };
};

/** What speaks against planting this here. */
const refuses = (item: MadeItem, { at, soil, level }: SoilAhead): Refusal | null => {
  const g = groundUnder(groundAtlas, at.x, at.z), pine = item === ItemType.CONE;
  if (soilRefuses(soil, pine)) return 'hard';
  if (level < GARDEN.level) return 'steep';
  if (!g || Math.abs(g.y - at.y) > 0.8) return 'dark';
  if (isSeed(item)) return climateRefuses(item, BiomeManager.getGround(at.x, at.z).climate.temp) ?? youngTrees.refuses(SEEDS[item].tree, at.x, at.z);
  if (g.y < WATER_LEVEL + 0.15 || brooks.at(at.x, at.z) > 0.35) return 'wet';
  if (g.slope > 0.85) return 'steep';
  if (burntAt(at.x, g.y, at.z)) return 'burnt';
  const beside = (reach: number) => Object.values(useLogStore.getState().logs).some((l) => l.state === 'placed' && Math.abs(l.position[1] - at.y) < 1.6 && Math.abs(l.position[0] - at.x) < 6 && Math.abs(l.position[2] - at.z) < 6 && besidePiece(l, at.x, at.z) < reach);
  if (isFlowerItem(item)) return beside(0.12) ? 'built' : meadowFlowers.near(at.x, at.z, GARDEN.flowerRoom).length ? 'crowded' : null;
  if (beside(0.45)) return 'built';
  return sownFlowers.all.some((s) => s.kind === 'bramble' && Math.hypot(s.x - at.x, s.z - at.z) < GARDEN.bushRoom) ? 'crowded' : null;
};

/** Seconds from the hand going down until it presses. */
const PRESS = 0.16;
let last = -1e9;

/** Right click with something that grows. False when this click means something else (berries are eaten). */
export const plantInHand = (item: ItemType, world: Physics['world'], rapier: Physics['rapier'], eye: THREE.Vector3, dir: THREE.Vector3): boolean => {
  const berries = item === ItemType.BERRIES;
  if (!berries && !isSeed(item) && !isFlowerItem(item)) return false;
  const ahead = soilAhead(world, rapier, eye, dir);
  if (!ahead || (berries && !plantsBerries(ahead.soil))) return false;
  const now = performance.now();
  if (now - last < 350) return true;
  last = now;
  const why = refuses(item, ahead);
  if (why) { tellInTurn(REFUSED[why]); return true; }
  window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'DIG' } }));
  window.setTimeout(() => {
    const pack = useInventoryStore.getState(), { x, z } = ahead.at;
    if (pack.getItemCount(item) < 1 || refuses(item, ahead)) return;
    const y = groundUnder(groundAtlas, x, z)?.y ?? ahead.at.y;
    if (isSeed(item)) {
      if (youngTrees.plant(SEEDS[item].tree, x, z)) return;
      swardWear.graze(x, z, GARDEN.weeded, 1);
      tellOnce('planted', 'It comes up within a minute, and rain makes it grow faster. Deer like young leaves: a fence keeps them off');
    } else {
      swardWear.graze(x, z, berries ? GARDEN.underBush : GARDEN.bed, 1);
      sownFlowers.set(isFlowerItem(item) ? LIFTED[item] : 'bramble', x, z, y, GEN_VERSION, !berries);
      if (berries) tellOnce('planted-bush', 'A bush comes up here, and bears when it is grown. Rain helps it');
      else tellOnce('planted-flower', 'It stays here now. Butterflies will find it');
    }
    pack.removeItem(item as MadeItem, 1);
    const from = new THREE.Vector3(x, y + 0.05, z);
    emitImpact({ position: from, direction: new THREE.Vector3(0, 1, 0), kind: 'earth', color: '#5d432e', strength: 0.32, dust: false, floorY: y });
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'soil', loudness: 1 } }));
  }, PRESS * 1000);
  return true;
};

export interface FlowerAhead { flower: Flower; item: FlowerItem; at: THREE.Vector3; t: number; off: number }
/** How close to its stem or head one has to look (m): heads nod in the wind. */
const NEAR_STEM = 0.13;
/** The flower looked at that lets itself be taken up. */
export const flowerAhead = (eye: THREE.Vector3, dir: THREE.Vector3, reach = 2.7): FlowerAhead | null => {
  let best: FlowerAhead | null = null;
  const p = new THREE.Vector3();
  for (const flower of meadowFlowers.near(eye.x, eye.z, reach)) {
    const item = itemOf(flower.kind);
    if (!item || flower.age < 1) continue;
    const head = headOf(flower, sharedUniforms.uTime.value, sharedUniforms.uRain.value);
    for (const up of [1, 0.75, 0.5]) {
      const t = p.set(flower.x + (head.x - flower.x) * up * up, flower.y + (head.y - flower.y) * up, flower.z + (head.z - flower.z) * up * up).sub(eye).dot(dir);
      if (t < 0.2 || t > reach) continue;
      const off = p.addScaledVector(dir, -t).length();
      if (off < (best?.off ?? NEAR_STEM)) best = { flower, item, at: new THREE.Vector3(head.x, head.y, head.z), t, off };
    }
  }
  return best && meadowFlowers.stands(best.flower) ? best : null;
};

/** It comes out of the ground, earth and all. */
export const liftFlower = ({ flower }: FlowerAhead): void => {
  meadowFlowers.lift(flower);
  emitImpact({ position: new THREE.Vector3(flower.x, flower.y + 0.05, flower.z), direction: new THREE.Vector3(0, 1, 0), kind: 'earth', color: '#5d432e', strength: 0.25, dust: false, floorY: flower.y });
  window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'soil', loudness: 0.6 } }));
};

if (typeof window !== 'undefined') Object.assign((window as unknown as { __flowers?: object }).__flowers ?? {}, { head: (f: Flower) => headOf(f, sharedUniforms.uTime.value, sharedUniforms.uRain.value) });
