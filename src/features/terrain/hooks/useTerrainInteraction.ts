import { ruleOf } from '@features/building/logic/pieces';
/**
 * useTerrainInteraction.ts
 *
 * Hook that handles all terrain interaction logic (dig, build, chop, smash).
 * Extracted from VoxelTerrain.tsx to improve maintainability and reduce
 * the main component's complexity.
 *
 * This hook:
 * - Listens to interaction state from InputStore
 * - Performs raycasts against terrain and entities
 * - Modifies chunk data for terrain deformation
 * - Triggers visual effects (particles, falling trees)
 * - Handles tree damage and destruction
 */

import { intoBag, outOfBag, poured } from '@features/kiln/bag';
import { blowTo, strength } from '@features/kiln/kiln';
import { geodes } from '@features/caves/geodes';
import { kilns } from '@features/kiln/kilns';
import { hearthsBuilt } from '@features/hearth/hearths';
import { wallOf } from '@features/hearth/hearth';
import { bleed } from '@features/making/resin';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';

import { useInputStore } from '@/state/InputStore';
import { useInventoryStore } from '@state/InventoryStore';
import { useWorldStore } from '@state/WorldStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { useEntityHistoryStore } from '@/state/EntityHistoryStore';

import { MATERIAL_HARDNESS, TerrainService } from '@features/terrain/logic/terrainService';
import { biteOf, clearOfBody, isSoft, powerIn } from '@features/terrain/logic/digging';
import { tellOnce } from '@features/making/atHand';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { metadataDB } from '@state/MetadataDB';
import { simulationManager } from '@features/flora/logic/SimulationManager';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { getToolCapabilities } from '@features/interaction/logic/ToolCapabilities';
import { emitSpark } from '@features/interaction/components/SparkSystem';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { fallenTreeBodies, type FelledTree } from '@state/FelledTreeStore';
import { useLogStore } from '@/state/LogStore';
import { logBodies } from '@features/building/components/Log';
import { shedSnow } from '@features/flora/logic/snowShed';
import { emitImpact, type ImpactKind } from '@features/interaction/components/ImpactFX';
import { getTreeName, TreeType } from '@features/terrain/logic/VegetationConfig';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';

import {
  getMaterialColor,
  sampleMaterialAtWorldPoint,
  oreAtWorldPoint,
  isTerrainCollider,
  rayHitsGeneratedGroundPickup,
  buildChunkLocalHotspots,
} from '@features/terrain/logic/raycastUtils';

import { CHUNK_SIZE_XZ, PAD } from '@/constants';
import { MaterialType, ChunkState, ItemType } from '@/types';

// Audio System
import { getRandomDigSound } from '@core/audio';
import { treeVariant } from '@features/flora/logic/treeInstance';
import { saveGroundPickup } from '@state/WorldDB';
import { treeRecordIndex, addFelledStumps } from '@state/pickupKeys';
import { digForCopper } from '@features/building/copperFinds';

// Helper to get leaf color for tree type (matches TreeLayer.tsx colors)
function getLeafColorForTreeType(treeType: number): string {
  switch (treeType) {
    case TreeType.OAK: return '#4CAF50';
    case TreeType.PINE: return '#1B5E20';
    case TreeType.PALM: return '#8BC34A';
    case TreeType.ACACIA: return '#CDDC39';
    case TreeType.CACTUS: return '#7f8c5a';
    case TreeType.GUM: return '#7d8c63';
    case TreeType.JUNGLE: return '#2E7D32';
    default: return '#4CAF50'; // Default green
  }
}

// ============================================================================
// Types
// ============================================================================

/** How far a hand-held strike reaches (knapping stones on the ground). */
const STRIKE_REACH = 4.5;
/** Press-to-contact time of the first-person swing (FirstPersonTools SWING_*). */
export const STRIKE_CONTACT_MS = 140;

/** Make the tree rooted at (x, y, z) shudder (TreeLayer TREE_HIT_GLSL). */
const shudderTree = (x: number, y: number, z: number) => {
  shedSnow(x, y + 3.2, z, y + 0.02, 2.4, 9);
  sharedUniforms.uTreeHitPos.value.set(x, y, z);
  sharedUniforms.uTreeHitTime.value = sharedUniforms.uTime.value;
};

/**
 * Where an axe meets a trunk: on the bark facing the striker, at about
 * chest height (chips used to burst from the tree's centre line).
 */
const trunkStrikePoint = (x: number, y: number, z: number, from: THREE.Vector3): THREE.Vector3 => {
  const dx = from.x - x, dz = from.z - z;
  const d = Math.hypot(dx, dz) || 1;
  const h = THREE.MathUtils.clamp(from.y - 0.45 - y, 0.5, 2.0);
  return new THREE.Vector3(x + (dx / d) * 0.32, y + h, z + (dz / d) * 0.32);
};

export type ParticleKind = 'debris' | 'spark';

export interface ParticleState {
  burstId: number;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  color: string;
  kind: ParticleKind;
  active: boolean;
  /** What flies off (ImpactFX). Defaults: spark -> stone, debris -> earth. */
  fx?: ImpactKind;
  /** 0.5 tap .. 1 strike .. 2 breaking. */
  strength?: number;
}

/** Fragments a dug or struck terrain material throws. */
/** When the shovel was last told that rock is not for it. */
let toldRock = -1e9, toldClay = -1e9;

export const impactKindForMaterial = (mat: MaterialType): ImpactKind => {
  switch (mat) {
    case MaterialType.SAND:
    case MaterialType.RED_SAND:
      return 'sand';
    case MaterialType.SNOW:
    case MaterialType.ICE:
      return 'snow';
    case MaterialType.STONE:
    case MaterialType.BEDROCK:
    case MaterialType.MOSSY_STONE:
    case MaterialType.OBSIDIAN:
    case MaterialType.GLOW_STONE:
    case MaterialType.TERRACOTTA:
      return 'stone';
    default:
      return 'earth';
  }
};

/** Away from the axe; straight ahead when standing right against the trunk. */
const fellingWay = (from: { x: number; z: number }, x: number, z: number, facing: THREE.Vector3): THREE.Vector3 => {
  const way = new THREE.Vector3(x - from.x, 0, z - from.z);
  if (way.lengthSq() < 0.01) way.set(facing.x, 0, facing.z);
  return way.lengthSq() < 1e-6 ? new THREE.Vector3(1, 0, 0) : way.normalize();
};

export interface InteractionCallbacks {
  /** Called to trigger particle effects */
  onParticle: (state: Partial<ParticleState> & { burstId?: number | 'increment' }) => void;
  /** Called when a tree is felled */
  onTreeFall: (tree: FelledTree) => void;
  /** Called when a leaf is hit (for pickup effect) */
  onLeafHit: (position: THREE.Vector3, color?: string) => void;
  /** Called to queue a chunk version increment for re-render */
  queueVersionIncrement: (key: string) => void;
  /** Called to queue a chunk remesh */
  queueRemesh: (key: string) => void;
  /** Reference to chunk data map for raycasting */
  chunkDataRef: React.RefObject<Map<string, ChunkState>>;
}

export interface InteractionConfig {
  /** Current build material */
  buildMat: MaterialType;
  /** Setter for build material (auto-switch on dig) */
  setBuildMat: (mat: MaterialType) => void;
  /** Ref to track manual material selection timeout */
  manualBuildMatUntilMs: React.RefObject<number>;
}

// ============================================================================
// Hook
// ============================================================================

export function useTerrainInteraction(
  callbacks: InteractionCallbacks,
  config: InteractionConfig
): void {
  const { camera } = useThree();
  const { world, rapier } = useRapier();

  const action = useInputStore(s => s.interactionAction);
  const isInteracting = action !== null;

  const { buildMat, setBuildMat, manualBuildMatUntilMs } = config;
  const {
    onParticle,
    onTreeFall,
    onLeafHit,
    queueVersionIncrement,
    queueRemesh,
    chunkDataRef,
  } = callbacks;

  // Track particle burst ID internally to ensure increment
  const particleBurstId = useRef(0);

  // Track last sound timestamp to prevent duplicate sounds
  const lastSoundTimestamp = useRef<number>(0);

  const emitParticle = (opts: Omit<ParticleState, 'burstId' | 'active'>) => {
    particleBurstId.current++;
    onParticle({
      ...opts,
      burstId: particleBurstId.current,
      active: true,
    });
  };

  /**
   * A stone gives way: a burst of chips and dust, and 2-3 flakes that pop off
   * away from the striker (not straight up), low enough to land close by.
   */
  const knapShards = (at: THREE.Vector3, strikeDir: THREE.Vector3) => {
    emitImpact({ position: at, direction: new THREE.Vector3(strikeDir.x, 0.6, strikeDir.z), kind: 'stone', color: '#8a867c', strength: 2, floorY: at.y - 0.1 });
    emitSpark(at);
    playSound('rock_hit', { pitch: 0.8, volume: 1.0 });
    useEntityHistoryStore.getState().setTargetEntity(null);
    const physicsStore = usePhysicsItemStore.getState();
    const count = 2 + (Math.random() < 0.5 ? 1 : 0);
    const flat = new THREE.Vector3(strikeDir.x, 0, strikeDir.z);
    if (flat.lengthSq() < 1e-6) flat.set(1, 0, 0);
    flat.normalize();
    for (let i = 0; i < count; i++) {
      const a = (i / count - 0.5) * 2.2 + (Math.random() - 0.5) * 0.5; // fan across the strike
      const dx = flat.x * Math.cos(a) - flat.z * Math.sin(a);
      const dz = flat.x * Math.sin(a) + flat.z * Math.cos(a);
      const speed = 1.2 + Math.random() * 0.9;
      physicsStore.spawnItem(ItemType.SHARD, [at.x + dx * 0.12, at.y + 0.25, at.z + dz * 0.12], [
        dx * speed,
        1.8 + Math.random() * 1.0,
        dz * speed
      ]);
    }
  };

  // Helper to play sounds via AudioManager with throttling
  // Note: pitch is playbackRate (1.0 = normal, 0.5 = half speed, 2.0 = double speed)
  // Saw strokes and log splitting: synthesised in the ambience engine (AudioManager routes the event).
  const woodwork = (kind: 'saw' | 'sawDone' | 'split' | 'splitDone') =>
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind } }));

  const playSound = (soundId: string, options?: { pitch?: number; volume?: number }) => {
    const now = performance.now();
    const timeSinceLastSound = now - lastSoundTimestamp.current;

    // Throttle: only play if more than 100ms has passed since last sound
    if (timeSinceLastSound < 100) {
      return;
    }

    lastSoundTimestamp.current = now;
    window.dispatchEvent(new CustomEvent('vc-audio-play', {
      detail: { soundId, options }
    }));
  };

  // One strike per press. The effect also re-ran when the auto-picked build
  // material changed mid-press, digging a second time.
  const handledPress = useRef<string | null>(null);
  const pendingStrikes = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(() => () => {
    pendingStrikes.current.forEach(clearTimeout);
    pendingStrikes.current.clear();
  }, []);

  useEffect(() => {
    if (!isInteracting || !action) {
      handledPress.current = null;
      return;
    }
    if (handledPress.current === action) return;
    handledPress.current = action;

    // Strikes land when the swing makes contact (FirstPersonTools), not on the
    // press; the aim is read at contact. Building places immediately.
    const strike = () => {
    const origin = camera.position.clone();
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const maxRayDistance = 16.0;

    const ray = new rapier.Ray(origin, direction);

    // NOTE: Flora pickup is handled by the Q hotkey (single-target ray pickup).
    // DIG should not "vacuum" multiple flora items into inventory.

    const terrainHit = world.castRay(ray, maxRayDistance, true, undefined, undefined, undefined, undefined, isTerrainCollider);

    // 0.5 CHECK FOR PHYSICS ITEM INTERACTION (TREES, STONES)
    if (action === 'DIG' || action === 'CHOP' || action === 'SMASH' || action === 'SAW') {
      // Filter out terrain colliders - we want to hit physics items (trees, stones, etc.)
      const physicsHit = world.castRay(ray, maxRayDistance, true, undefined, undefined, undefined, undefined, (collider) => {
        const userData = collider.parent()?.userData as any;
        // Tagged bodies only (physics items, flora trees), never terrain. The
        // ray starts inside the player's own untagged capsule: accepting
        // untagged bodies made every strike hit the player, so a stone lying
        // on the ground could never be knapped.
        return !!userData?.type && userData.type !== 'terrain';
      });
      if (physicsHit && physicsHit.collider) {
        const parent = physicsHit.collider.parent();
        const userData = parent?.userData as any;

        if (parent && userData) {
          // --- FLORA TREE ---
          if (userData.type === 'flora_tree') {
            // Skip physics tree hit if terrain is closer - let terrain-based proximity detection
            // find the correct nearest tree instead of hitting background trees
            const physicsDistance = (physicsHit as any).timeOfImpact ?? Infinity;
            if (terrainHit && terrainHit.timeOfImpact < physicsDistance) {
              // Terrain is closer, skip physics path and fall through to terrain-based tree check
            } else {
              if (userData.part === 'leaf') {
                const hitPoint = ray.pointAt((physicsHit as any).timeOfImpact ?? 0);
                // Get tree type from chunk data for proper leaf color
                const { chunkKey: leafChunkKey, treeIndex: leafTreeIndex } = userData;
                const leafChunk = chunkDataManager.getChunk(leafChunkKey);
                const leafTreeType = leafChunk?.treePositions?.[leafTreeIndex + 3] ?? 0;
                onLeafHit(new THREE.Vector3(hitPoint.x, hitPoint.y, hitPoint.z), getLeafColorForTreeType(leafTreeType));
                return;
              }

              // Tree Damage Logic (from physics hit)
            const { chunkKey, treeIndex } = userData;
            const chunk = chunkDataManager.getChunk(chunkKey);
            if (chunk && chunk.treePositions) {
              const posIdx = treeIndex;
              const x = chunk.treePositions[posIdx] + chunk.cx * CHUNK_SIZE_XZ;
              const y = chunk.treePositions[posIdx + 1];
              const z = chunk.treePositions[posIdx + 2] + chunk.cz * CHUNK_SIZE_XZ;
              const type = chunk.treePositions[posIdx + 3];

              const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
              const selectedItem = inventorySlots[selectedSlotIndex];
              const currentTool = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
                ? customTools[selectedItem as string]
                : (selectedItem as ItemType);
              const capabilities = getToolCapabilities(currentTool);

              // Guard: Only tools with canChop capability can damage trees
              if (!capabilities.canChop) {
                playSound('wood_hit', { pitch: 1.5 });
                return;
              }

              // Seed/Scale Logic (same as terrain-hit path)
              const seed = chunk.treePositions[posIdx] * 12.9898 + chunk.treePositions[posIdx + 2] * 78.233;
              const scale = 0.8 + Math.abs(seed % 0.4);
              const radius = scale * 0.35;
              const maxHealth = Math.floor(radius * 60);
              const woodDamage = capabilities.woodDamage;
              const treeLabel = getTreeName(type as TreeType);

              const treeId = `${chunkKey}-${posIdx}`;
              const damageStore = useEntityHistoryStore.getState();
              const currentHealth = damageStore.damageEntity(treeId, woodDamage, maxHealth, treeLabel);

              // Visuals
              const woodPos = trunkStrikePoint(x, y, z, origin);
              bleed(type, x, z, woodPos);
              shudderTree(x, y, z);
              const woodDir = origin.clone().sub(woodPos).normalize();
              emitParticle({
                pos: woodPos,
                dir: woodDir,
                kind: 'debris',
                fx: 'wood',
                color: '#a88760'
              });
              playSound('wood_hit', { pitch: 0.5 });

              if (currentHealth <= 0) {
                // Remove tree
                const positions = chunk.treePositions;
                const newCount = (positions.length / 5) - 1;
                const newPositions = new Float32Array(newCount * 5);
                let destIdx = 0;
                for (let j = 0; j < positions.length; j += 5) {
                  if (j === posIdx) continue;
                  newPositions[destIdx++] = positions[j];
                  newPositions[destIdx++] = positions[j + 1];
                  newPositions[destIdx++] = positions[j + 2];
                  newPositions[destIdx++] = positions[j + 3];
                  newPositions[destIdx++] = positions[j + 4];
                }

                // Persist the felled tree (by position) so it stays gone after reloads.
                saveGroundPickup(chunk.cx, chunk.cz, 'tree', treeRecordIndex(positions[posIdx], positions[posIdx + 2]));

                // Clear treeInstanceBatches to force TreeLayer to recompute from treePositions
                // The tree leaves its stump behind.
                const felledStumps = addFelledStumps(chunk.felledStumps, Array.from(positions.subarray(posIdx, posIdx + 5)));
                const updatedChunk = { ...chunk, treePositions: newPositions, treeInstanceBatches: undefined, felledStumps, visualVersion: chunk.visualVersion + 1 };
                chunkDataRef.current?.set(chunkKey, updatedChunk);
                chunkDataManager.replaceChunk(chunkKey, updatedChunk);
                chunkDataManager.markDirty(chunkKey);
                queueVersionIncrement(chunkKey);

                // Spawn Falling Tree
                onTreeFall({
                  id: `${chunkKey}-${posIdx}-${Date.now()}`,
                  position: new THREE.Vector3(x, y, z),
                  type,
                  seed,
                  scale: positions[posIdx + 4],
                  variant: treeVariant(type, positions[posIdx], positions[posIdx + 2]),
                  push: fellingWay(origin, x, z, direction),
                });
              }
            }
            return;
            } // end else (physics tree is closer)
          }

          // --- FELLED TREE --- a saw cuts it into logs; anything else just thunks.
          if (userData.type === 'fallen_tree' && ((physicsHit as any).timeOfImpact ?? Infinity) <= STRIKE_REACH) {
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
            const held = inventorySlots[selectedSlotIndex];
            const tool = (typeof held === 'string' && held.startsWith('tool_')) ? customTools[held as string] : (held as ItemType);
            const caps = getToolCapabilities(tool);
            const raw = ray.pointAt((physicsHit as any).timeOfImpact ?? 0);
            const at = new THREE.Vector3(raw.x, raw.y, raw.z);
            const away = direction.clone().multiplyScalar(-1).setY(0.6);
            if (!caps.canSaw) {
              emitImpact({ position: at, direction: away, kind: 'wood', color: '#a88760', strength: 0.4 });
              playSound('wood_hit', { pitch: 0.8 });
              window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: false } }));
              return;
            }
            const trunk = fallenTreeBodies.get(userData.id);
            const maxHealth = Math.round(6 * (trunk?.scale ?? 1)) + 2;
            const h = useEntityHistoryStore.getState().damageEntity(`felled-${userData.id}`, 2, maxHealth, 'Felled tree');
            // Sawdust: fine pale wood that drifts down, plus a few curls.
            emitImpact({ position: at, direction: away, kind: 'sand', color: '#dcc49a', strength: 1.3, floorY: at.y - 0.6 });
            emitImpact({ position: at, direction: away, kind: 'wood', color: '#cdb088', strength: 0.4, floorY: at.y - 0.6 });
            woodwork('saw');
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: true } }));
            if (h <= 0) {
              useEntityHistoryStore.getState().setTargetEntity(null);
              window.dispatchEvent(new CustomEvent('vc-tree-sawn', { detail: { id: userData.id } }));
              woodwork('sawDone');
            }
            return;
          }

          // --- LOOSE LOG --- a saw cuts it in half; an axe splits a log into two planks.
          if (userData.type === 'log' && ((physicsHit as any).timeOfImpact ?? Infinity) <= STRIKE_REACH) {
            const logs = useLogStore.getState();
            const log = logs.logs[userData.id];
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
            const held = inventorySlots[selectedSlotIndex];
            const tool = (typeof held === 'string' && held.startsWith('tool_')) ? customTools[held as string] : (held as ItemType);
            const caps = getToolCapabilities(tool);
            const raw = ray.pointAt((physicsHit as any).timeOfImpact ?? 0);
            const at = new THREE.Vector3(raw.x, raw.y, raw.z);
            const away = direction.clone().multiplyScalar(-1).setY(0.7);
            // A saw cuts a loose log, plank, post or roof board in half (short
            // bench legs before there is a bench to cut them on).
            if (log && log.state === 'loose' && ruleOf(log.kind).sawn && caps.canSaw && !caps.canChop) {
              if (log.length < 0.9) {
                emitImpact({ position: at, direction: away, kind: 'wood', color: '#a88760', strength: 0.3 });
                window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Too short to saw in half' } }));
                return;
              }
              const h = useEntityHistoryStore.getState().damageEntity(`saw-${log.id}`, 2, 6, 'Sawing');
              emitImpact({ position: at, direction: away, kind: 'sand', color: '#dcc49a', strength: 1.0, floorY: at.y - 0.5 });
              woodwork('saw');
              window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: true } }));
              if (h <= 0) {
                useEntityHistoryStore.getState().setTargetEntity(null);
                const live = logBodies.get(log.id);
                const body = live && live.isValid() ? live : undefined;
                const t = body ? body.translation() : { x: log.position[0], y: log.position[1], z: log.position[2] };
                const r = body ? body.rotation() : { x: log.rotation[0], y: log.rotation[1], z: log.rotation[2], w: log.rotation[3] };
                const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
                const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
                // The -Y half is turned end for end, so a notch it keeps sits at its +Y end.
                const flipped = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
                const half = log.length / 2 - 0.01;
                const notchesOf = (upper: boolean) => (log.notches === 'both' || (log.notches === 'one' && upper) ? 'one' as const : 'none' as const);
                logs.removeLog(log.id);
                logs.addLogs([1, -1].map((s, i) => {
                  const p = new THREE.Vector3(t.x, t.y, t.z).addScaledVector(axis, s * (log.length / 4 + 0.01));
                  const rot = s > 0 ? q : flipped;
                  return {
                    ...log,
                    id: `${log.id}_h${i}`,
                    position: [p.x, p.y + 0.03, p.z] as [number, number, number],
                    rotation: [rot.x, rot.y, rot.z, rot.w] as [number, number, number, number],
                    length: half,
                    notches: log.kind === 'log' || !log.kind ? notchesOf(s > 0) : undefined,
                  };
                }));
                woodwork('sawDone');
              }
              return;
            }
            if (!log || log.state !== 'loose' || (log.kind ?? 'log') !== 'log' || (log.notches ?? 'none') !== 'none' || !caps.canChop) {
              emitImpact({ position: at, direction: away, kind: 'wood', color: '#a88760', strength: 0.3 });
              playSound('wood_hit', { pitch: 0.9, volume: 0.5 });
              return;
            }
            const h = useEntityHistoryStore.getState().damageEntity(`split-${log.id}`, caps.woodDamage, 10, 'Log');
            emitImpact({ position: at, direction: away, kind: 'wood', color: '#c9ab80', strength: 1.1, floorY: at.y - 0.4 });
            playSound('wood_hit', { pitch: 0.95 + Math.random() * 0.1 });
            if (h > 0) woodwork('split');
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: true } }));
            if (h <= 0) {
              useEntityHistoryStore.getState().setTargetEntity(null);
              // Two boards lying flat along the log's line, side by side.
              const live = logBodies.get(log.id);
              const body = live && live.isValid() ? live : undefined;
              const t = body ? body.translation() : { x: log.position[0], y: log.position[1], z: log.position[2] };
              const r = body ? body.rotation() : { x: log.rotation[0], y: log.rotation[1], z: log.rotation[2], w: log.rotation[3] };
              const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
              axis.y = 0;
              if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
              axis.normalize();
              const up = new THREE.Vector3(0, 1, 0);
              const side = new THREE.Vector3().crossVectors(axis, up).normalize();
              const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, axis, up));
              const half = log.radius * 0.9;
              logs.removeLog(log.id);
              logs.addLogs([-1, 1].map((k, i) => ({
                id: `${log.id}_p${i}`,
                position: [t.x + side.x * k * (half + 0.02), t.y + 0.05, t.z + side.z * k * (half + 0.02)] as [number, number, number],
                rotation: [q.x, q.y, q.z, q.w] as [number, number, number, number],
                length: log.length, radius: half, bark: log.bark, state: 'loose' as const, kind: 'plank' as const,
              })));
              woodwork('splitDone');
            }
            return;
          }

          /** A small stone lying nearer, which this blow can break (0.7 below takes it). */
          const looseStoneBefore = (far: number): boolean => {
            if (action !== 'SMASH' && action !== 'DIG') return false;
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState(), held = inventorySlots[selectedSlotIndex];
            const tool = typeof held === 'string' && held.startsWith('tool_') ? customTools[held as string] : (held as ItemType);
            if (getToolCapabilities(tool).stoneDamage <= 0) return false;
            const lying = rayHitsGeneratedGroundPickup(chunkDataRef.current!, origin, direction, STRIKE_REACH, 0.55);
            return lying?.array === 'rockPositions' && lying.position.distanceTo(origin) < far;
          };
          // --- GREAT STONES --- they ring, throw sparks and stay; the ground behind them is not reached.
          const reached = (physicsHit as any).timeOfImpact ?? Infinity;
          if ((userData.type === 'large_rock' || userData.type === 'standing_stone') && reached <= STRIKE_REACH && reached < (terrainHit?.timeOfImpact ?? Infinity)
            && !looseStoneBefore(reached)) {
            const raw = ray.pointAt(reached), at = new THREE.Vector3(raw.x, raw.y, raw.z);
            emitSpark(at);
            emitParticle({ pos: at, dir: direction.clone().multiplyScalar(-1), kind: 'debris', fx: 'stone', color: '#8a867c' });
            playSound('rock_hit', { pitch: 0.85 });
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: false } }));
            return;
          }

          // --- A GEODE --- rings hollow, and only bronze opens it.
          if (userData.type === 'geode' && reached <= STRIKE_REACH && reached < (terrainHit?.timeOfImpact ?? Infinity)) {
            const geode = geodes.byId(userData.id), raw = ray.pointAt(reached), at = new THREE.Vector3(raw.x, raw.y, raw.z);
            if (!geode) return;
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState(), held = inventorySlots[selectedSlotIndex];
            const tool = getToolCapabilities(typeof held === 'string' && held.startsWith('tool_') ? customTools[held as string] : (held as ItemType));
            const ok = geodes.strike(geode, at, direction.clone().multiplyScalar(-1), !!tool.opens);
            if (!ok) emitSpark(at);
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok } }));
            return;
          }

          // --- A KILN --- stands many blows; the ground behind it is not reached.
          if (userData.type === 'kiln' && reached <= STRIKE_REACH && reached < (terrainHit?.timeOfImpact ?? Infinity)) {
            const kiln = kilns.byId(userData.id), raw = ray.pointAt(reached), at = new THREE.Vector3(raw.x, raw.y, raw.z);
            if (!kiln) return;
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState(), held = inventorySlots[selectedSlotIndex];
            const damage = blowTo(getToolCapabilities(typeof held === 'string' && held.startsWith('tool_') ? customTools[held as string] : (held as ItemType)));
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: damage > 0 } }));
            if (damage <= 0) {
              playSound('rock_hit', { pitch: 0.7 });
              if (performance.now() - toldClay > 15000) {
                toldClay = performance.now();
                window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'The baked clay is too hard for this. A pickaxe or a stone breaks it' } }));
              }
              return;
            }
            emitParticle({ pos: at, dir: direction.clone().multiplyScalar(-1), kind: 'debris', fx: 'earth', color: '#7a6852' });
            playSound(getRandomDigSound(), { pitch: 0.8 });
            // A round laid on it since the last blow has mended it: its wall counts anew.
            if (useEntityHistoryStore.getState().damageEntity(`${kiln.id}-${kiln.state.built}`, damage, strength(kiln.state), 'Kiln') <= 0) { useEntityHistoryStore.getState().setTargetEntity(null); kilns.breakDown(kiln); }
            return;
          }

          // --- A HEARTH --- comes down like a kiln, and gives its stones back.
          if (userData.type === 'hearth' && reached <= STRIKE_REACH && reached < (terrainHit?.timeOfImpact ?? Infinity)) {
            const hearth = hearthsBuilt.byId(userData.id), raw = ray.pointAt(reached), at = new THREE.Vector3(raw.x, raw.y, raw.z);
            if (!hearth) return;
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState(), held = inventorySlots[selectedSlotIndex];
            const damage = blowTo(getToolCapabilities(typeof held === 'string' && held.startsWith('tool_') ? customTools[held as string] : (held as ItemType)));
            window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: damage > 0 } }));
            emitSpark(at);
            playSound('rock_hit', { pitch: damage > 0 ? 0.9 : 0.7 });
            if (damage > 0 && useEntityHistoryStore.getState().damageEntity(`${hearth.id}-${hearth.state.built}`, damage, wallOf(hearth.state), 'Hearth') <= 0) { useEntityHistoryStore.getState().setTargetEntity(null); hearthsBuilt.breakDown(hearth); }
            return;
          }

          // --- STONE PHYSICS ITEM --- (within arm's reach)
          if (userData.type === ItemType.STONE && ((physicsHit as any).timeOfImpact ?? Infinity) <= STRIKE_REACH) {
            const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
            const selectedItem = inventorySlots[selectedSlotIndex];
            const currentTool = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
              ? customTools[selectedItem as string]
              : (selectedItem as ItemType);
            const capabilities = getToolCapabilities(currentTool);

            const hitPointRaw = ray.pointAt((physicsHit as any).timeOfImpact ?? 0);
            const hitPoint = new THREE.Vector3(hitPointRaw.x, hitPointRaw.y, hitPointRaw.z);

            // Logic: All interaction has logic
            // Sharp tools (shards) break stone into shards.
            // Blunt tools (stones) generate sparks.
            const damage = capabilities.stoneDamage > 0 ? capabilities.stoneDamage : (selectedItem === ItemType.STONE ? 2.5 : 0);

            if (damage > 0) {
              const damageStore = useEntityHistoryStore.getState();
              const stoneId = userData.id;
              const h = damageStore.damageEntity(stoneId, damage, 10, 'Stone');

              // Visuals
              if (capabilities.canSmash || selectedItem === ItemType.STONE) {
                emitSpark(hitPoint);
              }

              // Play rock-on-rock impact sound
              playSound('rock_hit', { pitch: 1.2 });

              emitParticle({
                pos: hitPoint,
                dir: direction.clone().multiplyScalar(-1),
                kind: 'debris',
                fx: 'stone',
                color: '#8a867c'
              });

              if (h <= 0) {
                // Break!
                const physicsStore = usePhysicsItemStore.getState();
                physicsStore.removeItem(stoneId);
                knapShards(hitPoint, direction);
              }
              return;
            }
            // What does nothing to a stone (a shovel) goes on to the ground it lies on.
          }
        }
      }

      // 0.7 CHECK FOR NATURAL ROCK INTERACTION (GENERATED GROUND PICKUPS)
      if (action === 'SMASH' || action === 'DIG') {
        const groundHit = rayHitsGeneratedGroundPickup(chunkDataRef.current!, origin, direction, STRIKE_REACH, 0.55);
        if (groundHit && groundHit.array === 'rockPositions') {
          const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
          const selectedItem = inventorySlots[selectedSlotIndex];
          const currentTool = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
            ? customTools[selectedItem as string]
            : (selectedItem as ItemType);
          const capabilities = getToolCapabilities(currentTool);

          if (capabilities.stoneDamage > 0) {
            const rockId = `natural-rock-${groundHit.key}-${groundHit.index}`;
            const damageStore = useEntityHistoryStore.getState();
            const h = damageStore.damageEntity(rockId, capabilities.stoneDamage, 10, 'Stone');

            const hitPoint = groundHit.position;
            emitSpark(hitPoint);

            // Play rock-on-rock impact sound
            playSound('rock_hit', { pitch: 1.2 });

            emitParticle({
              pos: hitPoint,
              dir: direction.clone().multiplyScalar(-1),
              kind: 'debris',
              fx: 'stone',
              color: '#8a867c'
            });

            if (h <= 0) {
              // Break Natural Rock!
              const removeGround = (hit: typeof groundHit) => {
                const chunk = chunkDataManager.getChunk(hit.key);
                const positions = chunk?.[hit.array];
                if (!chunk || !positions || positions.length < 8) return;
                const next = new Float32Array(positions);

                // Synchronize visuals for optimized layers
                let updatedVisuals: Partial<ChunkState> = {};
                const variant = next[hit.index + 6];
                const seed = next[hit.index + 7];
                // Also store the local position for more reliable matching
                const hitX = next[hit.index + 0];
                const hitY = next[hit.index + 1];
                const hitZ = next[hit.index + 2];

                const updateBuffer = (buf: Float32Array | undefined) => {
                  if (!buf) return undefined;
                  const nb = new Float32Array(buf);
                  // Visual buffer has stride 7: x, y, z, nx, ny, nz, seed
                  for (let i = 0; i < nb.length; i += 7) {
                    // Match by both seed AND position for reliability
                    const seedMatch = Math.abs(nb[i + 6] - seed) < 0.001;
                    const posMatch = Math.abs(nb[i] - hitX) < 0.1 &&
                                     Math.abs(nb[i + 1] - hitY) < 0.1 &&
                                     Math.abs(nb[i + 2] - hitZ) < 0.1;
                    if (seedMatch && posMatch) {
                      nb[i + 1] = -10000;
                      break;
                    }
                  }
                  return nb;
                };

                if (variant as RockVariant !== undefined && chunk.rockDataBuckets) {
                  const v = variant as RockVariant;
                  updatedVisuals.rockDataBuckets = {
                    ...chunk.rockDataBuckets,
                    [v]: updateBuffer(chunk.rockDataBuckets[v])!
                  };
                }

                next[hit.index + 1] = -10000;
                const updatedChunk = { ...chunk, ...updatedVisuals, [hit.array]: next, visualVersion: (chunk.visualVersion ?? 0) + 1 };
                chunkDataRef.current?.set(hit.key, updatedChunk);
                chunkDataManager.replaceChunk(hit.key, updatedChunk);
                chunkDataManager.markDirty(hit.key);
                queueVersionIncrement(hit.key);
                useWorldStore.getState().setRockHotspots(hit.key, buildChunkLocalHotspots(chunk.cx, chunk.cz, next));
              };

              removeGround(groundHit);
              knapShards(hitPoint, direction);
            }
            return;
          }
        }
      }
    }

    // A saw only cuts felled trunks; it never digs the ground.
    if (action === 'SAW') return;

    if (terrainHit) {
      const rapierHitPoint = ray.pointAt(terrainHit.timeOfImpact);
      const impactPoint = new THREE.Vector3(rapierHitPoint.x, rapierHitPoint.y, rapierHitPoint.z);
      // Sample slightly inside the surface so particles/build reflect what we actually hit.
      const samplePoint = impactPoint.clone().addScaledVector(direction, 0.2);
      const sampledMat = sampleMaterialAtWorldPoint(chunkDataRef.current!, samplePoint);
      const struckOre = oreAtWorldPoint(chunkDataRef.current!, samplePoint); // before the blow takes it away

      let isNearTree = false;

      // Check for Tree/Vegetation Interaction BEFORE modifying terrain
      if (action === 'DIG' || action === 'CHOP' || action === 'SMASH') {
        const hitX = impactPoint.x;
        const hitZ = impactPoint.z;
        const cx = Math.floor(hitX / CHUNK_SIZE_XZ);
        const cz = Math.floor(hitZ / CHUNK_SIZE_XZ);

        // Check current and neighbor chunks (in case we hit near border)
        const checkKeys = [
          `${cx},${cz}`,
          `${cx + 1},${cz}`, `${cx - 1},${cz}`,
          `${cx},${cz + 1}`, `${cx},${cz - 1}`
        ];

        let anyFloraHit = false;

        for (const key of checkKeys) {
          const chunk = chunkDataManager.getChunk(key);
          if (!chunk) continue;

          const chunkOriginX = chunk.cx * CHUNK_SIZE_XZ;
          const chunkOriginZ = chunk.cz * CHUNK_SIZE_XZ;

          // Use a slightly larger radius for trees to ensure we catch them
          // DIG_RADIUS is typically 2-3 units.
          // Root anchoring: the ground directly under a tree is not dug away. Only the roots at the trunk
          // stop a pickaxe (1.1 m); an axe may land further off and still hit the tree.
          const reach = action === 'DIG' ? 1.1 : 2;

          // 1. Generated lumina flora pickup uses Q (single-target ray pickup).
          // Keeping DIG from deleting it avoids "vacuum" pickup and accidental multi-removals.

          // 2. Check Trees
          if (chunk.treePositions) {
            const positions = chunk.treePositions;
            const hitIndices: number[] = [];
            let treeSoundPlayed = false; // Prevent multiple tree hit sounds per interaction

            for (let i = 0; i < positions.length; i += 5) {
              const x = positions[i] + chunkOriginX;
              const y = positions[i + 1];
              const z = positions[i + 2] + chunkOriginZ;
              const type = positions[i + 3];

              // Check distance from impact point to tree base
              const dx = impactPoint.x - x;
              const dz = impactPoint.z - z;
              const dy = impactPoint.y - y;

              // If tree is within dig radius OR if we hit the trunk directly
              // Tree trunk radius ~0.5, Dig Radius ~2.5
              const distSq = dx * dx + dz * dz + (dy > 0 && dy < 4.0 ? 0 : dy * dy); // Ignore Y diff if within trunk height

              if (distSq < reach * reach) {
                isNearTree = true;

                // AAA FIX: Tree Cutting Logic (All interaction has logic)
                const treeId = `${key}-${i}`;
                const { hasAxe, inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
                const selectedItem = inventorySlots[selectedSlotIndex];

                // Check capabilities
                const currentTool = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
                  ? customTools[selectedItem as string]
                  : (selectedItem as ItemType);
                const capabilities = getToolCapabilities(currentTool);

                // Guard: Only tools with canChop capability can damage trees
                // Non-chopping tools can still shake/interact but deal no damage
                if (!capabilities.canChop) {
                  // SMASH/SHAKE Animation for non-chopping tools
                  const leafPos = new THREE.Vector3(x, y + 2.5 + Math.random() * 2, z);
                  const leafColor = getLeafColorForTreeType(type);
                  // Leaves shaken loose drift down to the tree's foot.
                  shudderTree(x, y, z);
                  emitImpact({ position: leafPos, direction: new THREE.Vector3(0, -1, 0), kind: 'leaf', color: leafColor, strength: 1.3, floorY: y + 0.02 });
                  if (!treeSoundPlayed) {
                    playSound('wood_hit', { pitch: 0.85 });
                    treeSoundPlayed = true;
                  }
                  anyFloraHit = true;
                  continue;
                }

                // Radius/Scale Logic to determine health
                const seed = positions[i] * 12.9898 + positions[i + 2] * 78.233;
                const scale = 0.8 + Math.abs(seed % 0.4);
                const radius = scale * 0.35;
                const maxHealth = Math.floor(radius * 60); // e.g. 20-40 health
                const woodDamage = capabilities.woodDamage;
                const treeLabel = getTreeName(type as TreeType);

                const damageStore = useEntityHistoryStore.getState();
                const currentHealth = damageStore.damageEntity(treeId, woodDamage, maxHealth, treeLabel);

                // Check if felled
                if (currentHealth <= 0) {
                  hitIndices.push(i);

                  // Spawn Falling Tree
                  onTreeFall({
                    id: `${key}-${i}-${Date.now()}`,
                    position: new THREE.Vector3(x, y, z),
                    type,
                    seed,
                    scale: positions[i + 4],
                    variant: treeVariant(type, positions[i], positions[i + 2]),
                    push: fellingWay(origin, x, z, direction),
                  });
                  continue;
                }

                // Not dead yet: Shake or Hit?
                const isChopAction = (hasAxe && selectedItem === ItemType.AXE) || capabilities.canChop;

                if (!isChopAction && (capabilities.canSmash || action === 'SMASH')) {
                  // SMASH/SHAKE Animation
                  const leafPos = new THREE.Vector3(x, y + 2.5 + Math.random() * 2, z);
                  const leafColor = getLeafColorForTreeType(type);
                  // Leaves shaken loose drift down to the tree's foot.
                  shudderTree(x, y, z);
                  emitImpact({ position: leafPos, direction: new THREE.Vector3(0, -1, 0), kind: 'leaf', color: leafColor, strength: 1.3, floorY: y + 0.02 });
                  if (!treeSoundPlayed) {
                    playSound('wood_hit', { pitch: 0.85 });
                    treeSoundPlayed = true;
                  }
                  anyFloraHit = true;
                } else {
                  // CHOP Animation
                  const woodPos = trunkStrikePoint(x, y, z, origin);
                  bleed(type, x, z, woodPos);
                  shudderTree(x, y, z);
                  const woodDir = origin.clone().sub(woodPos).normalize();
                  emitParticle({
                    pos: woodPos,
                    dir: woodDir,
                    kind: 'debris',
                    fx: 'wood',
                    color: '#a88760'
                  });
                  setTimeout(() => onParticle({ active: false }), 120);
                  if (!treeSoundPlayed) {
                    playSound('wood_hit', { pitch: 0.5 });
                    treeSoundPlayed = true;
                  }
                  anyFloraHit = true;
                }
              }
            }

            if (hitIndices.length > 0) {
              anyFloraHit = true;
              // Remove trees from chunk (filter out hit indices)
              const newCount = (positions.length / 5) - hitIndices.length;
              const newPositions = new Float32Array(newCount * 5);
              let destIdx = 0;
              let currentHitIdx = 0;
              hitIndices.sort((a, b) => a - b); // Ensure sorted

              for (let i = 0; i < positions.length; i += 5) {
                if (currentHitIdx < hitIndices.length && i === hitIndices[currentHitIdx]) {
                  currentHitIdx++;
                  continue;
                }
                newPositions[destIdx] = positions[i];
                newPositions[destIdx + 1] = positions[i + 1];
                newPositions[destIdx + 2] = positions[i + 2];
                newPositions[destIdx + 3] = positions[i + 3];
                newPositions[destIdx + 4] = positions[i + 4];
                destIdx += 5;
              }

              // Persist felled trees (by position) so they stay gone after reloads.
              for (const idx of hitIndices) {
                saveGroundPickup(chunk.cx, chunk.cz, 'tree', treeRecordIndex(positions[idx], positions[idx + 2]));
              }

              // Clear treeInstanceBatches to force TreeLayer to recompute from treePositions
              const felledStumps = addFelledStumps(chunk.felledStumps, hitIndices.flatMap((idx) => Array.from(positions.subarray(idx, idx + 5))));
              const updatedChunk = { ...chunk, treePositions: newPositions, treeInstanceBatches: undefined, felledStumps, visualVersion: chunk.visualVersion + 1 };
              chunkDataRef.current?.set(key, updatedChunk);
              chunkDataManager.replaceChunk(key, updatedChunk);
              chunkDataManager.markDirty(key);
              queueVersionIncrement(key);
            }
          }

        }

        if (anyFloraHit) {
          setTimeout(() => onParticle({ active: false }), 100);
          return; // Stop processing (don't dig ground if we hit flora)
        }
      }

      const dist = origin.distanceTo(impactPoint);

      // AAA FIX: Interaction Distance limit
      if (dist > 4.5) return;

      // AAA FIX: Root Anchoring Block
      if (isNearTree && action === 'DIG') {
        // Play a "thud" to indicate blocking
        playSound('wood_hit', { pitch: 0.5 });
        window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: false, color: '#555555' } }));
        return;
      }

      const particlePos = impactPoint.clone().addScaledVector(direction, -0.08);
      const particleDir = direction.clone().multiplyScalar(-1);
      const { inventorySlots, selectedSlotIndex, customTools } = useInventoryStore.getState();
      const selectedItem = inventorySlots[selectedSlotIndex];
      const currentTool = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
        ? customTools[selectedItem as string]
        : (selectedItem as ItemType);
      const capabilities = getToolCapabilities(currentTool);

      // Smart build: if user hasn't manually selected a material recently, build what you're looking at.
      const nowMs = Date.now();
      const allowAutoMat = nowMs > manualBuildMatUntilMs.current;
      // Earth does not stay where the feet are: hardly any of the scoop would lie there.
      if (action === 'BUILD' && currentTool === ItemType.BAG && direction.y < 0 && Math.hypot(impactPoint.x - origin.x, impactPoint.z - origin.z) < 0.85) {
        window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Not on your own feet. Look a step ahead' } }));
        return;
      }
      const pouring = action === 'BUILD' && currentTool === ItemType.BAG ? outOfBag(sampledMat) : undefined;
      if (pouring === null) return;
      const effectiveBuildMat = pouring ??
        (action === 'BUILD' && allowAutoMat && buildMat === MaterialType.STONE && sampledMat !== MaterialType.AIR && sampledMat !== MaterialType.WATER
          ? sampledMat
          : buildMat);
      const filling = action === 'BUILD', radius = TerrainService.SCOOP_RADIUS;
      // One blow takes this much of soft ground; rock less (`scoop`).
      const bite = filling ? 0.5 : biteOf(powerIn(capabilities.digs, capabilities.digPower, sampledMat), MATERIAL_HARDNESS[sampledMat] ?? 1,
        (t) => terrainRuntime.isSolidAtWorld(impactPoint.x + direction.x * t, impactPoint.y + direction.y * t, impactPoint.z + direction.z * t) !== true);
      // The ball stands before the face when digging and behind it when filling.
      const hitPoint = impactPoint.clone().addScaledVector(direction, (filling ? -1 : 1) * (bite - radius));
      // Water goes on the ground, not into it.
      if (filling && effectiveBuildMat === MaterialType.WATER) hitPoint.copy(impactPoint).addScaledVector(direction, -0.4);
      const keepOff = clearOfBody(origin);
      // Every chunk that keeps a copy of a voxel the blow can change, its margin included.
      const reach = TerrainService.SCOOP_REACH + PAD;

      const minWx = hitPoint.x - reach;
      const maxWx = hitPoint.x + reach;
      const minWz = hitPoint.z - reach;
      const maxWz = hitPoint.z + reach;

      const minCx = Math.floor(minWx / CHUNK_SIZE_XZ);
      const maxCx = Math.floor(maxWx / CHUNK_SIZE_XZ);
      const minCz = Math.floor(minWz / CHUNK_SIZE_XZ);
      const maxCz = Math.floor(maxWz / CHUNK_SIZE_XZ);

      let anyModified = false;
      let primaryMat = MaterialType.DIRT;
      const affectedChunks: string[] = [];
      const touchedVoxels = new Map<string, number[]>();

      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = `${cx},${cz}`;
          const chunk = chunkDataManager.getChunk(key);
          if (chunk) {
            const localX = hitPoint.x - (cx * CHUNK_SIZE_XZ);
            const localY = hitPoint.y;
            const localZ = hitPoint.z - (cz * CHUNK_SIZE_XZ);

            const metadata = metadataDB.getChunk(key);
            const isPlacingWater = action === 'BUILD' && effectiveBuildMat === MaterialType.WATER;

            const modified = isPlacingWater
              ? TerrainService.paintLiquid(
                chunk.density,
                chunk.material,
                metadata?.wetness,
                { x: localX, y: localY, z: localZ },
                radius,
                MaterialType.WATER
              )
              : bite > 0 && TerrainService.scoop(chunk.density, chunk.material, metadata?.wetness, { x: localX, y: localY, z: localZ }, bite, cx, cz,
                filling ? { material: effectiveBuildMat, keepOff } : undefined, capabilities.digs === 'soft' ? isSoft : undefined);

            if (modified) {
              anyModified = true;
              affectedChunks.push(key);
              touchedVoxels.set(key, TerrainService.brushVoxelIndices({ x: localX, y: localY, z: localZ }, radius));

              if (Math.abs(hitPoint.x - ((cx + 0.5) * CHUNK_SIZE_XZ)) < CHUNK_SIZE_XZ / 2 &&
                Math.abs(hitPoint.z - ((cz + 0.5) * CHUNK_SIZE_XZ)) < CHUNK_SIZE_XZ / 2) {
                if (action === 'BUILD') primaryMat = effectiveBuildMat;
                else primaryMat = sampledMat;
              }
            }
          }
        }
      }

      if (anyModified) {
        // Mark dirty WITH the touched voxel indices: persistence only saves tracked
        // voxels, and without indices no dig/build was ever written to IndexedDB.
        affectedChunks.forEach(key => chunkDataManager.markDirty(key, touchedVoxels.get(key)));

        // Trigger version updates for all affected chunks to re-render
        affectedChunks.forEach(key => queueVersionIncrement(key));
        // Play Dig Sound
        if (action === 'DIG') {
          playSound(getRandomDigSound());
        } else {
          // Building sound - Use random dig sound pitched down
          playSound(getRandomDigSound(), { pitch: 0.85 });
        }

        affectedChunks.forEach(key => {
          const chunk = chunkDataManager.getChunk(key);
          const metadata = metadataDB.getChunk(key);
          if (chunk && metadata) {
            // Increment terrainVersion BEFORE queueing remesh so the version check works
            chunk.terrainVersion = (chunk.terrainVersion ?? 0) + 1;

            simulationManager.addChunk(key, chunk.cx, chunk.cz, chunk.material, metadata.wetness, metadata.mossiness);
            queueRemesh(key);
          }
        });

        if (action === 'DIG') intoBag(sampledMat);
        if (pouring) poured(pouring);
        // Auto-switch build material to whatever we just dug (unless user manually picked recently).
        if (action === 'DIG' && allowAutoMat && sampledMat !== MaterialType.AIR && sampledMat !== MaterialType.WATER) {
          setBuildMat(sampledMat);
        }

        // Turf digs up as earth clods with a few green tufts (not green chips).
        const turf = action === 'DIG' && (primaryMat === MaterialType.GRASS || primaryMat === MaterialType.JUNGLE_GRASS);
        emitParticle({
          pos: particlePos,
          dir: particleDir,
          kind: 'debris',
          fx: turf ? 'earth' : impactKindForMaterial(primaryMat),
          color: turf ? getMaterialColor(MaterialType.DIRT) : getMaterialColor(primaryMat),
          // Digs are seen from a couple of metres: a fuller burst than a tap.
          strength: action === 'DIG' ? 1.6 : 1,
        });
        if (turf) {
          emitImpact({ position: particlePos, direction: particleDir, kind: 'leaf', color: getMaterialColor(primaryMat), strength: 0.7, floorY: particlePos.y - 0.2 });
        }
        // Copper hides in veins in the rock a few metres down. A pick asks even where earth is nearest: the green may lie just behind it.
        if (action === 'DIG' && capabilities.digs === 'rock') {
          digForCopper(samplePoint, struckOre, TerrainService.landOver(samplePoint.x, samplePoint.z), particlePos, particleDir);
        }
        if (action === 'DIG' && capabilities.digs === 'rock' && isSoft(sampledMat)) tellOnce('shovel', 'A pickaxe is for rock. A shovel goes through earth twice as fast: two sticks and two handfuls of fibre, on the stump');
        // Let the burst breathe a bit longer so it actually reads as impact.
        setTimeout(() => onParticle({ active: false }), 140);
        window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: true, color: getMaterialColor(primaryMat) } }));
      } else if (!anyModified && action === 'DIG') {
        // Tried to dig but nothing changed -> Indestructible (Bedrock)
        if (terrainHit) {
          // Play rock hit sound with random pitch variation
          playSound('rock_hit', { pitch: 0.9 + Math.random() * 0.2 });
          if (capabilities.digs === 'soft' && !isSoft(sampledMat) && performance.now() - toldRock > 15000) {
            toldRock = performance.now();
            window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'The shovel does not bite on rock. A pickaxe does' } }));
          }

          // AAA FIX: Visual Feedback for Invincible Blocks
          emitParticle({
            pos: particlePos,
            dir: particleDir,
            kind: 'spark',
            color: '#bbbbbb'
          });
          setTimeout(() => onParticle({ active: false }), 140);
          window.dispatchEvent(new CustomEvent('tool-impact', { detail: { action, ok: false, color: '#555555' } }));
        }
      }
    }
    };

    if (action === 'BUILD') {
      strike();
      return;
    }
    const timer = setTimeout(() => {
      pendingStrikes.current.delete(timer);
      strike();
    }, STRIKE_CONTACT_MS);
    pendingStrikes.current.add(timer);
  }, [isInteracting, action, camera, world, rapier, buildMat]);
}
