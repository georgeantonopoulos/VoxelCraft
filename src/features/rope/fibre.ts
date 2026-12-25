import { CHUNK_SIZE_XZ } from '@/constants';
import { bleed } from '@features/making/resin';
import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { swardWear } from '@features/terrain/logic/swardWear';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { ROPE } from './rope';
import { byTouch, tellOfRope } from './ropes';

/**
 * Fibre for a rope: a flint cuts a handful of long grass, or strips one from
 * the bark of a tree. The grass is short there until it has grown back.
 */

/** Grass thinner than this, or eaten shorter, gives no handful. */
const LONG = 0.35, SHORT = 0.45;
/** Handfuls a tree gives. */
const PER_TREE = 3;
const stripped = new Map<string, number>();

const got = (at: THREE.Vector3, kind: 'leaf' | 'wood'): void => {
  const mats = useMaterialsStore.getState();
  mats.add('fibre', 1);
  emitImpact({ position: at, direction: new THREE.Vector3(0, 1, 0), kind, color: kind === 'leaf' ? '#7d8f45' : '#8a6c45', strength: 0.5, dust: false });
  window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'leaves', loudness: 0.9 } }));
  window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name: 'Fibre', color: '#b59a68', amount: 1 } }));
  if (mats.fibre + 1 === ROPE.fibre) tellOfRope('twist', `Enough for a rope. Take a stick in hand and ${byTouch() ? 'tap Craft' : 'press C'} to twist it`);
};

/** How far (m) from the ground's height a blow still meets the grass on it: below that it lands in a cave under the meadow. */
const NEAR_GROUND = 1.5;

/** Long grass that can still be cut stands here; `y` is where the ground is met. */
export const longGrass = (x: number, y: number, z: number): boolean => {
  const o = groundAtlas.at(x, z);
  return o >= 0 && Math.abs(groundAtlas.data[o] - y) < NEAR_GROUND && groundAtlas.data[o + 1] > LONG && swardWear.at(x, z).eaten < SHORT;
};

/** The flint comes down on the ground here. */
export const cutGrass = (at: THREE.Vector3): boolean => {
  if (!longGrass(at.x, at.y, at.z)) return false;
  swardWear.graze(at.x, at.z, 0.4, 0.85);
  got(at.clone().add(new THREE.Vector3(0, 0.15, 0)), 'leaf');
  return true;
};

/** The flint comes down on a tree. */
export const stripBark = (tree: { chunkKey?: string; treeIndex?: number }, at: THREE.Vector3): boolean => {
  const all = tree.chunkKey ? chunkDataManager.getChunk(tree.chunkKey)?.treePositions : undefined, i = tree.treeIndex ?? -1;
  if (!all || i < 0 || i + 3 >= all.length || all[i + 3] === TreeType.CACTUS) return false;
  const [cx, cz] = tree.chunkKey!.split(',').map(Number);
  // By its place: the numbers move up when a tree is felled.
  if (bleed(all[i + 3], cx * CHUNK_SIZE_XZ + all[i], cz * CHUNK_SIZE_XZ + all[i + 2], at)) {
    window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 1.5, volume: 0.4 } } }));
    return true;
  }
  const key = `${tree.chunkKey} ${all[i].toFixed(1)} ${all[i + 2].toFixed(1)}`, taken = stripped.get(key) ?? 0;
  window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 1.5, volume: 0.4 } } }));
  if (taken >= PER_TREE) {
    window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'This bark is stripped. Another tree has more' } }));
    return false;
  }
  stripped.set(key, taken + 1);
  got(at, 'wood');
  return true;
};
