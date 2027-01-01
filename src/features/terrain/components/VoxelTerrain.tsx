import { ForageMesh } from '@features/making/MadeMeshes';
import React, { useEffect, useRef, useState, useMemo, startTransition, useLayoutEffect, useCallback } from 'react';
import * as THREE from 'three';
import { shutHere } from '@/state/openMouths';
import { learnMouths } from '../logic/caveMouths';
import { useThree, useFrame } from '@react-three/fiber';
import { metadataDB } from '@state/MetadataDB';
import { simulationManager, SimUpdate } from '@features/flora/logic/SimulationManager';
import { useInventoryStore } from '@state/InventoryStore';
import { useInputStore } from '@/state/InputStore';
import { useWorldStore, FloraHotspot, GroundHotspot } from '@state/WorldStore';
import { focusOf } from '@core/render/focus';
import { standing } from '../logic/standing';
import { CHUNK_SIZE_XZ, RENDER_DISTANCE, ISO_LEVEL } from '@/constants';
import { MaterialType, ChunkState, ItemType } from '@/types';
import { ChunkMesh } from '@features/terrain/components/ChunkMesh';
import { FarLand } from './FarLand';
import { HeartTree } from '@features/heart/HeartTree';
import { Brooks } from './Brooks';
import { StoneRings } from './StoneRings';
import { ChunkTreeCards } from './ChunkTreeCards';
import { FallenLeaves } from './FallenLeaves';
import { DriftingLeaves } from './DriftingLeaves';
import { BeachStones } from './BeachStones';
import { GrassField } from './GrassField';
import { FlowerField } from '@features/flora/flowers/FlowerField';
import { SwardWearDirector } from './SwardWearDirector';
import { BrushDirector } from '@features/flora/components/BrushDirector';
import { LooseThings } from './LooseThings';
import { YoungTreeField } from './YoungTreeField';
import { GardenField } from '@features/garden/GardenField';
import { woodShade } from '../logic/woodShade';
import { youngTrees } from '@features/flora/trees/youngTrees';
import { emitGroveEvent } from '@features/grove/groveEvents';
import { RootHollow } from '@features/flora/components/RootHollow';
import { StumpLayer } from '@features/terrain/components/StumpLayer';
import { lampsInReach, lampsKey } from '@features/terrain/logic/lampsInReach';
import { NuggetFlight } from '@features/building/components/NuggetFlight';
import { FallingTree } from '@features/flora/components/FallingTree';
import { fallenTreeBodies, useFelledTreeStore, type FelledTree } from '@state/FelledTreeStore';
import { LogsLayer } from '@features/building/components/Log';
import { useLogStore, type LogData } from '@/state/LogStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { deleteChunkFireflies, setChunkFireflies } from '@features/environment/fireflyRegistry';
import { updateSharedUniforms } from '@core/graphics/SharedUniforms';
import { WorkerPool } from '@core/workers/WorkerPool';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { getGroundPickups, makeWorldKey, setWorldKey } from '@state/WorldDB';
import { filterRemovedTrees, removedTreeEntries, addFelledStumps } from '@state/pickupKeys';
import { BiomeManager, WorldType, getFogSettings, BiomeFogSettings } from '@features/terrain/logic/BiomeManager';

// Extracted modules
import { lyingAfterDig } from '@features/terrain/logic/lying';
import { buildFloraHotspots, buildChunkLocalHotspots } from '@features/terrain/logic/raycastUtils';
import {
  useTerrainInteraction,
  ParticleState,
} from '@features/terrain/hooks/useTerrainInteraction';
import { useItemPickup } from '@features/terrain/hooks/useItemPickup';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { ItemPickupFlight } from '@features/interaction/components/ItemPickupFlight';
import { emitSpark } from '@features/interaction/components/SparkSystem';
import { FindMesh } from '@features/grove/FindsLying';
import type { PickupEffect } from '@features/terrain/hooks/useItemPickup';

/** Shape-changing remeshes dispatched per frame (player edits must feel instant). */
const MAX_SHAPE_REMESH_PER_FRAME = 4;

/**
 * Sawn logs come in two standard lengths, so logs from different trees make
 * even walls: 3 m from most trunks (about 2.1 m of floor inside a hut), 2.4 m
 * from small trees.
 */
const WALL_LOG_LENGTH = 3.0;
const SHORT_WALL_LOG_LENGTH = 2.4;

/**
 * VoxelTerrain props.
 *
 * Most terrain material settings are now managed via sharedUniforms (SharedUniforms.ts).
 * VoxelTerrain receives these props from its parent and updates sharedUniforms once per frame.
 * ChunkMesh no longer receives these as props - it reads directly from sharedUniforms.
 */
interface VoxelTerrainProps {
  sunDirection?: THREE.Vector3;
  initialSpawnPos?: [number, number, number] | null;
  // Uniform-based settings (updated via updateSharedUniforms)
  triplanarDetail?: number;
  terrainShaderFogEnabled?: boolean;
  terrainShaderFogStrength?: number;
  terrainWetnessEnabled?: boolean;
  terrainMossEnabled?: boolean;
  terrainRoughnessMin?: number;
  terrainWeightsView?: string;
  heightFogEnabled?: boolean;
  heightFogStrength?: number;
  heightFogRange?: number;
  heightFogOffset?: number;
  fogNear?: number;
  fogFar?: number;
  biomeFogEnabled?: boolean;
  // Fragment normal perturbation (AAA terrain quality)
  fragmentNormalStrength?: number;
  fragmentNormalScale?: number;
  // Global Illumination settings
  giEnabled?: boolean;
  giIntensity?: number;
  // Color grading
  terrainSaturation?: number;
  // Material properties (passed to ChunkMesh → TriplanarMaterial)
  terrainThreeFogEnabled?: boolean;
  terrainPolygonOffsetEnabled?: boolean;
  terrainPolygonOffsetFactor?: number;
  terrainPolygonOffsetUnits?: number;
  terrainWireframeEnabled?: boolean;
  // Debug modes
  terrainChunkTintEnabled?: boolean;
  // Callbacks and world settings
  onInitialLoad?: () => void;
  worldType: string;
  /** World seed for terrain generation. If not provided, uses default (1337). */
  seed?: number;
}

/** Dug, built up, a tree felled: not as the seed made it any more. */
const landChanged = (key: string): boolean => chunkDataManager.isDirty(key) || !!chunkDataManager.getChunk(key)?.felledStumps?.length;

const FRAME_BUDGET_MS = 4; // ms allocated per frame for processing worker messages

interface RemeshBatch { keys: string[]; versions: Map<string, number>; replies: Map<string, any>; sent: number }
/** Longest that one side of a chunk's edge waits for the other. */
const REMESH_PATIENCE_MS = 250;

export const VoxelTerrain: React.FC<VoxelTerrainProps> = React.memo(({
  sunDirection,
  initialSpawnPos,
  triplanarDetail = 1.0,
  terrainShaderFogEnabled = false,
  terrainShaderFogStrength = 0.9,
  terrainThreeFogEnabled = true,
  terrainWetnessEnabled = true,
  terrainMossEnabled = true,
  terrainRoughnessMin = 0.0,
  terrainPolygonOffsetEnabled = false,
  terrainPolygonOffsetFactor = -1.0,
  terrainPolygonOffsetUnits = -1.0,
  terrainChunkTintEnabled = false,
  terrainWireframeEnabled = false,
  terrainWeightsView = 'off',
  onInitialLoad,
  worldType,
  seed,
  heightFogEnabled = true,
  heightFogStrength = 0.35,
  heightFogRange = 50.0,
  heightFogOffset = 4.0,
  fogNear = 23,
  fogFar = 85,
  biomeFogEnabled = true,
  fragmentNormalStrength = 0.4,
  fragmentNormalScale = 0.35,
  giEnabled = true,
  giIntensity = 5.0,
  terrainSaturation = 1.1,
}) => {
  const action = useInputStore(s => s.interactionAction);
  const isInteracting = action !== null;
  const prevProps = useRef<any>({});
  useEffect(() => {
    const changed = Object.entries({
      action, isInteracting, sunDirection, triplanarDetail,
      terrainShaderFogEnabled, terrainShaderFogStrength, terrainThreeFogEnabled,
      terrainWetnessEnabled, terrainMossEnabled,
      terrainRoughnessMin, terrainPolygonOffsetEnabled, terrainPolygonOffsetFactor,
      terrainPolygonOffsetUnits, terrainChunkTintEnabled, terrainWireframeEnabled,
      terrainWeightsView, worldType
    }).filter(([k, v]) => prevProps.current[k] !== v);

    if (changed.length > 0 && typeof window !== 'undefined') {
      const diag = (window as any).__vcDiagnostics;
      if (diag) {
        diag.lastPropChange = changed.map(([k]) => k).join(', ');
        // console.log('[VoxelTerrain] Props changed:', diag.lastPropChange);
      }
    }
    prevProps.current = {
      action, isInteracting, sunDirection, triplanarDetail,
      terrainShaderFogEnabled, terrainShaderFogStrength, terrainThreeFogEnabled,
      terrainWetnessEnabled, terrainMossEnabled,
      terrainRoughnessMin, terrainPolygonOffsetEnabled, terrainPolygonOffsetFactor,
      terrainPolygonOffsetUnits, terrainChunkTintEnabled, terrainWireframeEnabled,
      terrainWeightsView, worldType
    };
  });

  if (typeof window !== 'undefined') {
    const diag = (window as any).__vcDiagnostics;
    if (diag) diag.terrainRenders = (diag.terrainRenders || 0) + 1;
  }
  const { camera } = useThree();

  // === BIOME FOG STATE ===
  // NOTE: Humidity spreading now uses vertex attributes instead of uniforms
  // The grownTreeDataRef is no longer needed - tree data is broadcast to workers directly

  // Track current biome fog settings with smooth interpolation.
  // We sample the biome at camera position each frame and lerp toward target values.
  const fogBiomeTimer = useRef(0);
  const fogBiome = useRef<ReturnType<typeof BiomeManager.getBiomeAt>>('THE_GROVE');
  const biomeFogState = useRef({
    densityMul: 1.0,
    heightMul: 1.0,
    tintR: 0.0,
    tintG: 0.0,
    tintB: 0.0,
    aerial: 0.45,
  });
  const biomeFogTintVec = useRef(new THREE.Vector3(0, 0, 0));

  const [buildMat, setBuildMat] = useState<MaterialType>(MaterialType.STONE);
  // Track if the user manually picked a build material; when active, we don't auto-switch.
  const manualBuildMatUntilMs = useRef(0);
  const remeshQueue = useRef<Set<string>>(new Set());
  /**
   * Material-only remeshes (simulation moss/wetness, humidity spread): same
   * voxel shape, so the worker skips collider generation and the physics
   * collider is kept. Lower priority than shape changes from player edits.
   */
  const materialRemeshQueue = useRef<Set<string>>(new Set());
  /** Chunks sent off together after a dig, and what has come back of them. */
  const remeshBatches = useRef(new Map<string, RemeshBatch>());
  /** Which version of its shape each chunk shows. */
  const shownShape = useRef(new Map<string, number>());
  /** Which version of its shape each chunk was last sent off with. */
  const sentShape = useRef(new Map<string, number>());
  /** Colours wait while a chunk's new shape is on its way: sent along, they came back too early, went off again, and kept the workers from the next blow. */
  const shapeOnItsWay = (key: string) => remeshQueue.current.has(key) || (sentShape.current.get(key) ?? -1) > (shownShape.current.get(key) ?? -1);
  const initialLoadTriggered = useRef(false);
  // Phased initial loading: start with spawn chunk, expand outward in rings.
  // This prevents queuing all 49 chunks at once and reduces initial frame spikes.
  const initialLoadPhase = useRef(0); // Current ring distance (0 = spawn only, 1 = 3x3, etc.)
  const MAX_INITIAL_PHASE = RENDER_DISTANCE; // Final ring distance

  const streamDebug = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    // Keep streaming logs opt-in even in debug sessions.
    return params.has('debug') && params.has('vcStreamDebug');
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Manual material selection (hotkeys). This temporarily disables smart auto-selection.
      if (e.key === '1') { setBuildMat(MaterialType.DIRT); manualBuildMatUntilMs.current = Date.now() + 15000; }
      if (e.key === '2') { setBuildMat(MaterialType.STONE); manualBuildMatUntilMs.current = Date.now() + 15000; }
      if (e.key === '3') { setBuildMat(MaterialType.WATER); manualBuildMatUntilMs.current = Date.now() + 15000; }
      if (e.key === '4') { setBuildMat(MaterialType.MOSSY_STONE); manualBuildMatUntilMs.current = Date.now() + 15000; }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [chunkVersions, setChunkVersions] = useState<Record<string, number>>({});
  const chunkDataRef = useRef<Map<string, ChunkState>>(new Map());
  const poolRef = useRef<WorkerPool | null>(null);
  const pendingChunks = useRef<Set<string>>(new Set());
  // Queue chunk generation requests so we can throttle how many we send per frame.
  // This spreads out the worker responses and main-thread geometry/collider work.
  const generateQueue = useRef<Array<{ cx: number; cz: number; key: string }>>([]);
  // Buffer worker messages so we can apply them at a controlled cadence (reduces hitching).
  const workerMessageQueue = useRef<Array<{ type: string; payload: any }>>([]);
  const workerMessageHead = useRef(0);

  // === BATCHED VERSION UPDATES ===
  // Instead of calling setChunkVersions multiple times per frame (causing multiple React reconciliations),
  // we queue version updates and flush them once at the end of each frame in useFrame.
  // Additionally, we throttle flushes to 10Hz to reduce React reconciliation overhead.
  const pendingVersionUpdates = useRef<Set<string>>(new Set());
  const pendingVersionRemovals = useRef<Set<string>>(new Set());
  const pendingVersionAdds = useRef<Map<string, number>>(new Map());
  const lastFlushTime = useRef(0);

  // Flush pending version updates in batches to prevent massive React reconciliations.
  // Previously flushed ALL queued updates every 100ms, causing 50-120ms render spikes
  // when many chunks updated together (e.g., during streaming).
  //
  // Now limits batch size: max 4 adds + 4 updates per flush (plus unlimited removals).
  // Remaining items stay queued for next flush, spreading load across frames.
  const flushVersionUpdates = (forceImmediate = false) => {
    if (pendingVersionUpdates.current.size === 0 &&
      pendingVersionRemovals.current.size === 0 &&
      pendingVersionAdds.current.size === 0) {
      return;
    }

    // Throttle to ~15Hz (66ms) for more frequent, smaller batches
    const now = performance.now();
    if (!forceImmediate && now - lastFlushTime.current < 66) {
      return; // Skip this flush, will catch up on next tick
    }
    lastFlushTime.current = now;

    // Limit batch sizes to keep React reconciliation under ~16ms
    // Adds are more expensive (new components) so limit more aggressively
    const MAX_ADDS_PER_FLUSH = 4;
    const MAX_UPDATES_PER_FLUSH = 6;
    // Removals are cheap (just deleting from state) - process all
    const removals = new Set(pendingVersionRemovals.current);
    pendingVersionRemovals.current.clear();

    // Take limited subset of adds
    const adds = new Map<string, number>();
    let addCount = 0;
    for (const [k, v] of pendingVersionAdds.current) {
      if (addCount >= MAX_ADDS_PER_FLUSH) break;
      adds.set(k, v);
      addCount++;
    }
    // Remove processed adds from pending
    adds.forEach((_, k) => pendingVersionAdds.current.delete(k));

    // Take limited subset of updates
    const updates = new Set<string>();
    let updateCount = 0;
    for (const k of pendingVersionUpdates.current) {
      if (updateCount >= MAX_UPDATES_PER_FLUSH) break;
      updates.add(k);
      updateCount++;
    }
    // Remove processed updates from pending
    updates.forEach(k => pendingVersionUpdates.current.delete(k));

    const totalOps = updates.size + removals.size + adds.size;
    if (totalOps === 0) return;

    frameProfiler.trackOperation(`version-flush-${totalOps}`);

    // Safety: Don't remove chunks that are being added in the same flush
    adds.forEach((_, k) => removals.delete(k));

    if (initialLoadTriggered.current) {
      startTransition(() => {
        setChunkVersions(prev => {
          const next = { ...prev };
          removals.forEach(k => { delete next[k]; });
          adds.forEach((v, k) => { next[k] = v; });
          updates.forEach(k => { if (next[k] !== undefined) next[k]++; });
          return next;
        });
      });
    } else {
      // During initial load, apply immediately without transition
      setChunkVersions(prev => {
        const next = { ...prev };
        removals.forEach(k => { delete next[k]; });
        adds.forEach((v, k) => { next[k] = v; });
        updates.forEach(k => { if (next[k] !== undefined) next[k]++; });
        return next;
      });
    }
  };

  // Queue a version increment (will be flushed at end of useFrame)
  const queueVersionIncrement = useCallback((key: string) => {
    if (pendingVersionRemovals.current.has(key)) return;
    pendingVersionUpdates.current.add(key);
  }, []);

  // Queue a chunk removal (will be flushed at end of useFrame)
  const queueVersionRemoval = (key: string) => {
    pendingVersionRemovals.current.add(key);
    pendingVersionUpdates.current.delete(key);
    pendingVersionAdds.current.delete(key);
  };

  // Queue a new chunk add (will be flushed at end of useFrame)
  const queueVersionAdd = (key: string) => {
    pendingVersionRemovals.current.delete(key);
    if (!pendingVersionAdds.current.has(key)) {
      pendingVersionAdds.current.set(key, 1);
    }
  };

  // === MEMORY PRESSURE & GENERATION THROTTLING ===
  // Track how many chunks are currently being generated by workers.
  // If too many are in-flight, pause dispatching new work to prevent memory exhaustion.
  const inFlightGenerations = useRef<Set<string>>(new Set());

  // During initial load, use fewer concurrent generations to reduce frame spikes.
  // Post-load, we can be more aggressive since chunks are processed one at a time via mountQueue.
  const MAX_IN_FLIGHT_INITIAL = 4; // Lower limit during initial load
  const MAX_IN_FLIGHT_NORMAL = 8; // Normal limit after initial load
  // Keep every worker busy with one job plus one queued behind it; the static
  // caps remain as a floor for small pools.
  const getMaxInFlight = () => {
    const perPool = (poolRef.current?.size ?? 4) * 2;
    return Math.max(initialLoadTriggered.current ? MAX_IN_FLIGHT_NORMAL : MAX_IN_FLIGHT_INITIAL, perPool);
  };

  // Memory pressure detection: pause generation if browser signals memory issues.
  // Uses the Performance Memory API where available (Chrome) and allocation failure tracking.
  const memoryPressure = useRef(false);
  const lastMemoryCheck = useRef(0);
  const allocationFailures = useRef(0);
  const MEMORY_CHECK_INTERVAL_MS = 500; // Check memory every 500ms
  const MEMORY_PRESSURE_THRESHOLD_MB = 512; // Pause if less than 512MB estimated available

  // Check if we're under memory pressure
  const checkMemoryPressure = (): boolean => {
    const now = performance.now();
    if (now - lastMemoryCheck.current < MEMORY_CHECK_INTERVAL_MS) {
      return memoryPressure.current;
    }
    lastMemoryCheck.current = now;

    // Method 1: Performance.memory API (Chrome only)
    const perfMemory = (performance as any).memory;
    if (perfMemory) {
      const usedMB = perfMemory.usedJSHeapSize / (1024 * 1024);
      const limitMB = perfMemory.jsHeapSizeLimit / (1024 * 1024);
      const availableMB = limitMB - usedMB;

      if (availableMB < MEMORY_PRESSURE_THRESHOLD_MB) {
        if (!memoryPressure.current) {
          console.warn(`[VoxelTerrain] Memory pressure detected: ${availableMB.toFixed(0)}MB available. Pausing generation.`);
        }
        memoryPressure.current = true;
        return true;
      }
    }

    // Method 2: Allocation failure tracking (cross-browser)
    // If we've seen recent allocation failures, stay in pressure mode
    if (allocationFailures.current > 0) {
      // Gradually decay the failure count
      allocationFailures.current = Math.max(0, allocationFailures.current - 1);
      if (allocationFailures.current > 3) {
        memoryPressure.current = true;
        return true;
      }
    }

    // Clear pressure if we're above threshold and no recent failures
    if (memoryPressure.current) {
      console.log('[VoxelTerrain] Memory pressure cleared. Resuming generation.');
    }
    memoryPressure.current = false;
    return false;
  };

  // Queue for throttled chunk removal to prevent frame spikes when crossing boundaries.
  const removeQueue = useRef<string[]>([]);

  const neededKeysRef = useRef<Set<string>>(new Set());

  // Streaming window: shift the active chunk window slightly in the movement direction so we
  // generate more ahead of the player without increasing total chunk count.
  const hasPrevCamPos = useRef(false);
  const prevCamPos = useRef(new THREE.Vector3());
  const tmpMoveDir = useRef(new THREE.Vector3());
  const streamForward = useRef(new THREE.Vector3(0, 0, 1));
  /** On which sides one more row of chunks is loaded. */
  const ahead = useRef({ x: 0, z: 0 });
  const streamCenter = useRef<{ cx: number; cz: number }>({ cx: 0, cz: 0 });
  const playerChunk = useRef<{ px: number; pz: number }>({ px: 0, pz: 0 });

  // Physics collider enabling is intentionally more conservative than rendering to reduce spikes.
  // Progressive collider loading: start with 3x3 during initial load to prevent falling through adjacent chunks.
  const COLLIDER_RADIUS_INITIAL = 1; // During initial load: 3x3 area so player can walk to adjacent chunks
  const COLLIDER_RADIUS_FULL = 1; // After initial load: 3x3 area (Chebyshev distance)
  const getColliderRadius = () => initialLoadTriggered.current ? COLLIDER_RADIUS_FULL : COLLIDER_RADIUS_INITIAL;
  const colliderEnableQueue = useRef<string[]>([]);
  const colliderEnablePending = useRef<Set<string>>(new Set());
  const lastColliderCenterKey = useRef<string>('');
  /** Which glowing plants each chunk was last coloured by (`lampsKey`). */
  const lampsShown = useRef(new Map<string, number>());
  const lampsAskedAt = useRef(0);

  const [floraPickups, setFloraPickups] = useState<PickupEffect[]>([]);

  const felledTrees = useFelledTreeStore((s) => s.trees);

  // Callbacks for terrain interaction hook
  // Bursts go straight to ImpactFX (an event, no React state): routing them
  // through state re-rendered the whole terrain on every hit.
  const handleParticle = useCallback((state: Partial<ParticleState> & { burstId?: number }) => {
    if (state.active === false || !state.pos) return;
    const kind = state.fx ?? (state.kind === 'spark' ? 'stone' : 'earth');
    emitImpact({
      position: state.pos,
      direction: state.dir,
      kind,
      color: state.color ?? '#8a867c',
      strength: state.strength,
    });
    if (state.kind === 'spark') emitSpark(state.pos);
  }, []);

  const handleTreeFall = useCallback((tree: FelledTree) => {
    useFelledTreeStore.getState().fell(tree);
    emitGroveEvent({ type: 'tree-felled' });
    youngTrees.felled(tree.type, tree.position.x, tree.position.z, undefined, undefined, tree.scale);
    woodShade.witness(tree.position.x, tree.position.z);
  }, []);

  /** Puts a changed copy of a chunk in the place of the one shown. */
  const showChunk = useCallback((key: string, chunk: ChunkState) => {
    if (!chunkDataRef.current.has(key)) return;
    chunkDataRef.current.set(key, chunk);
    chunkDataManager.replaceChunk(key, chunk);
    queueVersionIncrement(key);
  }, [queueVersionIncrement]);

  // A sawn trunk falls apart into logs along its length; the crown sheds its
  // leaves and drops a couple of sticks.
  useEffect(() => {
    const onSawn = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      const entry = id ? fallenTreeBodies.get(id) : undefined;
      if (!id || !entry || !entry.body.isValid()) return; // never touch a removed body (Rapier panics)
      const t = entry.body.translation();
      const r = entry.body.rotation();
      const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
      const origin = new THREE.Vector3(t.x, t.y, t.z);
      const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const scale = entry.scale;
      // Long wall-length logs first (a hut wall is one log long), then
      // whatever is left of the trunk if it is worth carrying.
      const usable = 3.6 * scale;
      const lengths: number[] = [];
      let left = usable;
      const standard = usable >= WALL_LOG_LENGTH + 0.06 ? WALL_LOG_LENGTH : SHORT_WALL_LOG_LENGTH;
      while (left >= standard && lengths.length < 3) { lengths.push(standard); left -= standard + 0.06; }
      if (left >= 0.9 || lengths.length === 0) lengths.push(Math.max(0.9, left));
      const radius = THREE.MathUtils.clamp(0.2 * scale, 0.13, 0.3);
      const logs: LogData[] = [];
      let along = 0.05; // the body starts at the cut
      lengths.forEach((len, i) => {
        const p = origin.clone().addScaledVector(axis, along + len / 2);
        along += len + 0.06;
        logs.push({
          id: `log_${id}_${i}`,
          position: [p.x, p.y + 0.05, p.z],
          rotation: [q.x, q.y, q.z, q.w],
          length: len,
          radius: radius * (1 - i * 0.08),
          bark: entry.bark,
          state: 'loose',
          kind: 'log',
        });
      });
      useLogStore.getState().addLogs(logs);
      const crown = origin.clone().addScaledVector(axis, 4.2 * scale);
      emitImpact({ position: crown, direction: new THREE.Vector3(0, 1, 0), kind: 'leaf', color: '#5d7a3a', strength: 3, floorY: crown.y - 1.5 });
      const physics = usePhysicsItemStore.getState();
      for (let i = 0; i < 2; i++) {
        const p = crown.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.3, (Math.random() - 0.5) * 1.2));
        physics.spawnItem(ItemType.STICK, [p.x, p.y, p.z], [0, 0, 0]);
      }
      useFelledTreeStore.getState().remove(id);
    };
    window.addEventListener('vc-tree-sawn', onSawn);
    return () => window.removeEventListener('vc-tree-sawn', onSawn);
  }, []);

  // Leaves knocked from a crown drift down (they used to fly a coloured
  // octahedron into the camera).
  const handleLeafHit = useCallback((position: THREE.Vector3, color?: string) => {
    emitImpact({ position, direction: new THREE.Vector3(0, -1, 0), kind: 'leaf', color: color || '#5d7a3a', strength: 1.3, floorY: position.y - 3 });
  }, []);

  // Use extracted terrain interaction hook
  useTerrainInteraction(
    {
      onParticle: handleParticle,
      onTreeFall: handleTreeFall,
      onLeafHit: handleLeafHit,
      queueVersionIncrement,
      queueRemesh: (key: string) => remeshQueue.current.add(key),
      chunkDataRef,
    },
    {
      buildMat,
      setBuildMat,
      manualBuildMatUntilMs,
    }
  );

  // Item pickup owns its raycasts, persistence, inventory transaction, and feedback.
  // Keeping it outside this streaming controller prevents unrelated gameplay edits from
  // destabilizing the chunk lifecycle code below.
  useItemPickup({
    chunkDataRef,
    queueVersionIncrement,
    setPickupEffects: setFloraPickups,
  });

  const lastProcessedPlayerChunk = useRef({ px: -999, pz: -999 });

  useEffect(() => {
    simulationManager.start();

    simulationManager.setCallback((updates: SimUpdate[]) => {
      updates.forEach(update => {
        const chunk = chunkDataManager.getChunk(update.key);
        if (chunk && chunkDataRef.current.has(update.key)) {
          // The simulation works on a material snapshot taken when the chunk was
          // (re)added. Copying it wholesale reverted builds/digs made since then.
          // Accept only re-skins (e.g. moss growth) that agree with the current
          // solid/empty state of each voxel.
          const current = chunk.material;
          const density = chunk.density;
          const next = update.material;
          let changed = false;
          for (let i = 0; i < next.length; i++) {
            const m = next[i];
            if (m === current[i]) continue;
            const simSolid = m !== MaterialType.AIR && m !== MaterialType.WATER;
            if (simSolid !== (density[i] > ISO_LEVEL)) continue;
            current[i] = m;
            changed = true;
          }
          if (changed) materialRemeshQueue.current.add(update.key);
        }
      });
    });

    // Terrain worker pool: sized to the machine, load-aware dispatch, and a
    // priority lane so REMESH after digging never waits behind GENERATE jobs.
    const pool = new WorkerPool(() => new Worker(new URL('../workers/terrain.worker.ts', import.meta.url), { type: 'module' }), {
      completionTypes: ['GENERATED', 'REMESHED', 'ERROR'],
    });
    poolRef.current = pool;

    // Send configuration to all workers (including seed for deterministic generation)
    const profileEnabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('profile');
    // Scope persisted edits/pickups to this world (main thread copy; workers set theirs on CONFIGURE).
    setWorldKey(makeWorldKey(seed, worldType));
    pool.postToAll({ type: 'CONFIGURE', payload: { worldType, seed, shut: shutHere(), profile: profileEnabled } });

    // Handle messages from any worker in the pool
    pool.addMessageListener((e) => {
      const msgStart = performance.now();
      // Guard against null messages from crashed workers
      if (!e.data) {
        allocationFailures.current += 5; // Worker crash = severe memory pressure
        console.warn('[VoxelTerrain] Received null message from worker (likely OOM crash)');
        return;
      }

      // Track if this is an error message indicating allocation failure
      if (e.data.type === 'ERROR') {
        const { key, message } = (e.data.payload ?? {}) as { key?: string; message?: string };
        if (key) {
          // Free the slot so streaming can re-request the chunk later.
          inFlightGenerations.current.delete(key);
          pendingChunks.current.delete(key);
          sentShape.current.delete(key);
        }
        if (message && message.toLowerCase().includes('allocation')) allocationFailures.current += 3;
        console.warn('[VoxelTerrain] Worker job failed', key, message);
        return;
      }

      // What was dug goes before land that is still far off.
      if (e.data.type === 'REMESHED' && !e.data.payload.materialOnly) {
        let at = workerMessageHead.current;
        const queue = workerMessageQueue.current;
        while (at < queue.length && queue[at].type === 'REMESHED' && !queue[at].payload.materialOnly) at++;
        queue.splice(at, 0, e.data);
      } else workerMessageQueue.current.push(e.data);
      const msgDuration = performance.now() - msgStart;
      if (msgDuration > 10) {
        console.warn(`[VoxelTerrain] Message handler took ${msgDuration.toFixed(1)}ms for ${e.data.type}`);
      }
    });

    // Listen for worker errors (uncaught exceptions)
    (pool as any).workers?.forEach?.((worker: Worker) => {
      worker.addEventListener('error', (err: ErrorEvent) => {
        if (err.message && err.message.includes('allocation')) {
          allocationFailures.current += 5;
          console.warn('[VoxelTerrain] Worker allocation error:', err.message);
        }
      });
    });

    return () => pool.terminate();
  }, [worldType]);

  // Phase 5: Subscribe to ChunkDataManager events for cleaner separation
  // This centralizes event handling for chunk updates and removals.
  // Note: 'chunk-ready' events are NOT used here because initial load logic
  // requires access to mountQueue and initialLoadTriggered which are refs.
  // Instead, 'chunk-updated' handles remesh completions and 'chunk-dirty' handles
  // player modifications that need re-rendering.
  useEffect(() => {
    // When a chunk is updated (remesh complete, etc.), trigger a re-render
    const unsubUpdated = chunkDataManager.on('chunk-updated', ({ key }) => {
      // Only queue increment if chunk is currently visible (has a version entry)
      // The worker message handler already calls queueVersionIncrement for REMESHED,
      // so this is a fallback for any other update paths.
      if (chunkDataRef.current.has(key)) {
        queueVersionIncrement(key);
      }
    });

    // When a chunk is marked dirty (player modification), ensure it re-renders
    const unsubDirty = chunkDataManager.on('chunk-dirty', ({ key }) => {
      if (chunkDataRef.current.has(key)) {
        // Queue remesh for dirty chunks so terrain modifications are visible
        remeshQueue.current.add(key);
      }
    });

    // Apply persisted ground item pickups when a new chunk is loaded
    // This restores the "picked up" state for sticks, rocks, and flora
    // Runs on every generation (not only first load): regenerated or re-cached chunks
    // otherwise brought picked-up items back, and they could be picked up again.
    const unsubReady = chunkDataManager.on('chunk-generated', async ({ key, chunk: generated }) => {
      try {
        const pickups = await getGroundPickups(generated.cx, generated.cz);
        if (pickups.length === 0) return;

        // Apply to the latest data (the chunk may have changed or unloaded during the DB read).
        const chunk = chunkDataManager.getChunk(key);
        if (!chunk || !chunkDataRef.current.has(key)) return;

        let modified = false;
        const updatedChunk = { ...chunk };

        // Felled trees (keyed by position; see pickupKeys.ts)
        const removedTrees = new Set(pickups.filter(p => p.itemType === 'tree').map(p => p.index));
        if (removedTrees.size > 0 && updatedChunk.treePositions) {
          const filtered = filterRemovedTrees(updatedChunk.treePositions, removedTrees);
          if (filtered !== updatedChunk.treePositions) {
            const stumps = removedTreeEntries(updatedChunk.treePositions, removedTrees), lying = useFelledTreeStore.getState().trees;
            // The trunk that lies there says what tree it was: the kind rolled for the place may have changed since.
            for (let i = 0; i < stumps.length; i += 5) {
              const x = generated.cx * CHUNK_SIZE_XZ + stumps[i], z = generated.cz * CHUNK_SIZE_XZ + stumps[i + 2];
              stumps[i + 3] = lying.find((t) => Math.hypot(t.position.x - x, t.position.z - z) < 0.3)?.type ?? stumps[i + 3];
            }
            updatedChunk.felledStumps = addFelledStumps(updatedChunk.felledStumps, stumps);
            updatedChunk.treePositions = filtered;
            updatedChunk.treeInstanceBatches = undefined; // TreeLayer recomputes from positions
            modified = true;
          }
        }

        for (const pickup of pickups) {
          if (pickup.itemType === 'stick' && updatedChunk.stickPositions) {
            if (pickup.index < updatedChunk.stickPositions.length) {
              const next = new Float32Array(updatedChunk.stickPositions);
              next[pickup.index + 1] = -10000;
              updatedChunk.stickPositions = next;

              // Also update visual buffers
              const variant = next[pickup.index + 6];
              const seed = next[pickup.index + 7];
              const updateVisualBuffer = (buf: Float32Array | undefined) => {
                if (!buf) return buf;
                const nb = new Float32Array(buf);
                for (let i = 0; i < nb.length; i += 7) {
                  if (Math.abs(nb[i + 6] - seed) < 0.001) {
                    nb[i + 1] = -10000;
                    break;
                  }
                }
                return nb;
              };
              if (variant === 0) updatedChunk.drySticks = updateVisualBuffer(updatedChunk.drySticks);
              else updatedChunk.jungleSticks = updateVisualBuffer(updatedChunk.jungleSticks);
              modified = true;
            }
          } else if (pickup.itemType === 'rock' && updatedChunk.rockPositions) {
            if (pickup.index < updatedChunk.rockPositions.length) {
              const next = new Float32Array(updatedChunk.rockPositions);
              next[pickup.index + 1] = -10000;
              updatedChunk.rockPositions = next;

              // Also update visual buffers
              const variant = next[pickup.index + 6];
              const seed = next[pickup.index + 7];
              if (updatedChunk.rockDataBuckets) {
                const buf = updatedChunk.rockDataBuckets[variant];
                if (buf) {
                  const nb = new Float32Array(buf);
                  for (let i = 0; i < nb.length; i += 7) {
                    if (Math.abs(nb[i + 6] - seed) < 0.001) {
                      nb[i + 1] = -10000;
                      break;
                    }
                  }
                  updatedChunk.rockDataBuckets = { ...updatedChunk.rockDataBuckets, [variant]: nb };
                }
              }
              modified = true;
            }
          } else if (pickup.itemType === 'flora' && updatedChunk.floraPositions) {
            if (pickup.index < updatedChunk.floraPositions.length) {
              const next = new Float32Array(updatedChunk.floraPositions);
              next[pickup.index + 1] = -10000;
              updatedChunk.floraPositions = next;
              modified = true;
            }
          }
        }

        if (modified) {
          // Update both local ref and ChunkDataManager
          chunkDataRef.current.set(key, updatedChunk);
          updatedChunk.visualVersion = (chunk.visualVersion ?? 0) + 1; chunkDataManager.replaceChunk(key, updatedChunk);
          queueVersionIncrement(key);

          // Update hotspots
          if (updatedChunk.stickPositions) {
            useWorldStore.getState().setStickHotspots(key, buildChunkLocalHotspots(chunk.cx, chunk.cz, updatedChunk.stickPositions));
          }
          if (updatedChunk.rockPositions) {
            useWorldStore.getState().setRockHotspots(key, buildChunkLocalHotspots(chunk.cx, chunk.cz, updatedChunk.rockPositions));
          }
          if (updatedChunk.floraPositions) {
            useWorldStore.getState().setFloraHotspots(key, buildFloraHotspots(updatedChunk.floraPositions));
          }
        }
      } catch (e) {
        console.warn('[VoxelTerrain] Failed to apply persisted pickups:', e);
      }
    });

    return () => {
      unsubUpdated();
      unsubDirty();
      unsubReady();
    };
  }, []);

  // Save dirty chunks on page hide/unload to persist player modifications
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Use sendBeacon-compatible approach: trigger persistence queue flush
        // Note: saveAllDirty is async but we can't await it here - the debounced
        // persistence should have already saved most changes, this is just a safety net
        chunkDataManager.saveAllDirty();
      }
    };

    const handleBeforeUnload = () => {
      // Synchronous attempt to save (may not complete if page closes too fast)
      chunkDataManager.saveAllDirty();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  // Determine a stable target for initial loading (don't chase moving camera)
  const initialLoadTarget = useMemo(() => {
    if (initialSpawnPos) return { x: initialSpawnPos[0], z: initialSpawnPos[2] };
    return { x: 16, z: 16 }; // Fallback to origin
  }, [initialSpawnPos]);

  useEffect(() => {
    if (initialLoadTriggered.current || !onInitialLoad) return;

    const px = Math.floor(initialLoadTarget.x / CHUNK_SIZE_XZ);
    const pz = Math.floor(initialLoadTarget.z / CHUNK_SIZE_XZ);
    const spawnChunkKey = `${px},${pz}`;
    const essentialKeys = [
      spawnChunkKey, `${px},${pz + 1}`, `${px},${pz - 1}`, `${px + 1},${pz}`, `${px - 1},${pz}`,
      `${px + 1},${pz + 1}`, `${px + 1},${pz - 1}`, `${px - 1},${pz + 1}`, `${px - 1},${pz - 1}`
    ];

    // All essential chunks need terrain data, but only spawn chunk needs collider
    // (progressive collider loading expands radius after initial load)
    const allReady = essentialKeys.every(key => {
      const c = chunkDataManager.getChunk(key);
      if (!c || c.terrainVersion < 0) return false;
      // Only require collider for spawn chunk - player needs to stand on something
      if (key === spawnChunkKey) return c.colliderEnabled;
      return true;
    });

    if (allReady) {
      initialLoadTriggered.current = true;
      // Force collider queue re-evaluation with expanded radius
      // by resetting the last center key - next frame will queue additional colliders
      lastColliderCenterKey.current = '';
      onInitialLoad();
    }
  }, [chunkVersions, onInitialLoad, initialLoadTarget]);

  const mountQueue = useRef<any[]>([]);
  const lodUpdateQueue = useRef<string[]>([]);
  const lastTimeRef = useRef(0);
  const lastLodUpdatePos = useRef(new THREE.Vector2());
  // LOD updates should be infrequent - only when player crosses chunk boundaries
  // Plus a hysteresis buffer to prevent rapid toggling at edges
  const LOD_UPDATE_DISTANCE = CHUNK_SIZE_XZ * 0.5; // Half a chunk = ~16 units
  const LOD_UPDATE_DISTANCE_SQ = LOD_UPDATE_DISTANCE * LOD_UPDATE_DISTANCE;

  // Calculate raw Chebyshev distance in chunk-space
  const getChunkLodDistanceRaw = (cx: number, cz: number, camCx: number, camCz: number) => {
    const dx = Math.max(0, Math.abs(camCx - (cx + 0.5)) - 0.5);
    const dz = Math.max(0, Math.abs(camCz - (cz + 0.5)) - 0.5);
    return Math.max(dx, dz);
  };

  // Convert continuous distance to discrete LOD tier (0-4)
  // This matches the LOD_DISTANCE_* constants in constants.ts
  // Tier 0: < 1 chunk (full quality)
  // Tier 1: 1-2 chunks (simplified trees)
  // Tier 2: 2-3 chunks (reduced vegetation)
  // Tier 3+: beyond (minimal detail)
  const getChunkLodTier = (cx: number, cz: number, camCx: number, camCz: number): number => {
    // Bias the LOD center forward in the player's view direction.
    // This ensures "full LOD" (Tier 0) for the current chunk AND the one in front.
    const axisThreshold = 0.35;
    const forwardX = Math.abs(streamForward.current.x) > axisThreshold ? Math.sign(streamForward.current.x) * 0.5 : 0;
    const forwardZ = Math.abs(streamForward.current.z) > axisThreshold ? Math.sign(streamForward.current.z) * 0.5 : 0;

    const rawDist = getChunkLodDistanceRaw(cx, cz, camCx + forwardX, camCz + forwardZ);
    return Math.floor(rawDist);
  };

  // 3. Process Queues (Throttled)
  useFrame((state, delta) => {
    frameProfiler.tick();
    frameProfiler.begin('terrain-main');
    const frameStart = performance.now();
    if (!state.camera || !poolRef.current) {
      frameProfiler.end('terrain-main');
      return;
    }

    lastTimeRef.current = state.clock.getElapsedTime();

    // One chunk addition per frame to avoid hitches (post-initial-load only)
    // Note: mountQueue only receives items after initialLoadTriggered becomes true
    if (mountQueue.current.length > 0) {
      frameProfiler.trackOperation('chunk-mount');
      const mountStart = performance.now();
      const newChunk = mountQueue.current.shift()!;
      if (!chunkDataRef.current.has(newChunk.key)) {
        chunkDataRef.current.set(newChunk.key, newChunk);
      }
      queueVersionAdd(newChunk.key);
      const mountDuration = performance.now() - mountStart;
      if (mountDuration > 5) {
        console.warn(`[VoxelTerrain] Chunk mount took ${mountDuration.toFixed(1)}ms for ${newChunk.key}`);
      }
    }

    // Throttled LOD updates (process in small batches to avoid massive reconciliation hitches)
    if (lodUpdateQueue.current.length > 0) {
      frameProfiler.trackOperation('lod-batch');
      const lodBatchStart = performance.now();
      const BATCH_SIZE = 4; // Can be larger now since we batch state updates
      const keys = lodUpdateQueue.current.splice(0, BATCH_SIZE);
      const remainingInQueue = lodUpdateQueue.current.length;
      // Use batched version increment instead of direct setState
      keys.forEach(key => {
        if (chunkDataRef.current.has(key)) {
          queueVersionIncrement(key);
        }
      });
      const lodBatchDuration = performance.now() - lodBatchStart;
      if (lodBatchDuration > 5) {
        console.warn(`[VoxelTerrain] LOD batch update took ${lodBatchDuration.toFixed(1)}ms for ${keys.length} chunks (${remainingInQueue} remaining)`);
      }
    }

    // Use spawnPos for initial load to ensure we have a floor, otherwise use camera
    const near = focusOf(camera);
    const streamX = (!initialLoadTriggered.current && initialSpawnPos) ? initialSpawnPos[0] : near.x;
    const streamZ = (!initialLoadTriggered.current && initialSpawnPos) ? initialSpawnPos[2] : near.z;
    const camCx = streamX / CHUNK_SIZE_XZ;
    const camCz = streamZ / CHUNK_SIZE_XZ;

    const px = Math.floor(streamX / CHUNK_SIZE_XZ);
    const pz = Math.floor(streamZ / CHUNK_SIZE_XZ);

    standing.hasFarLand(worldType !== WorldType.SKY_ISLANDS);
    standing.changed = landChanged;
    ahead.current.x = streamCenter.current.cx - playerChunk.current.px;
    ahead.current.z = streamCenter.current.cz - playerChunk.current.pz;
    standing.step(near, delta, ahead.current);

    frameProfiler.begin('terrain-streaming');
    // 1. STREAMING WINDOW & QUEUE UPDATES (Only on chunk crossing)
    const moved = px !== lastProcessedPlayerChunk.current.px || pz !== lastProcessedPlayerChunk.current.pz;

    if (moved) {
      lastProcessedPlayerChunk.current = { px, pz };
      playerChunk.current.px = px;
      playerChunk.current.pz = pz;

      // Update simulation player position
      simulationManager.updatePlayerPosition(px, pz);

      // Update movement direction estimate (world-space) for forward-shifted streaming window.
      if (!hasPrevCamPos.current) {
        prevCamPos.current.copy(near);
        hasPrevCamPos.current = true;
      } else {
        const dx = near.x - prevCamPos.current.x;
        const dz = near.z - prevCamPos.current.z;
        const speedSq = dx * dx + dz * dz;
        // Only update forward vector if we are actually moving (e.g. not in cinematic orbit)
        if (speedSq > 0.0004 && initialLoadTriggered.current) {
          tmpMoveDir.current.set(dx, 0, dz).normalize();
          // Left as long as it comes out: whoever turns round has as much before them as behind at the next border, and the row ahead at the one after.
          streamForward.current.lerp(tmpMoveDir.current, 0.4);
        }
        prevCamPos.current.copy(near);
      }

      const neededKeys = new Set<string>();
      const shift = 1;
      const axisThreshold = 0.35;
      const offsetCx = Math.abs(streamForward.current.x) > axisThreshold ? Math.sign(streamForward.current.x) * shift : 0;
      const offsetCz = Math.abs(streamForward.current.z) > axisThreshold ? Math.sign(streamForward.current.z) * shift : 0;
      const centerCx = px + offsetCx;
      const centerCz = pz + offsetCz;
      streamCenter.current.cx = centerCx;
      streamCenter.current.cz = centerCz;

      // During initial load, use phased loading: expand in rings to reduce burst.
      // After initial load, queue all needed chunks immediately.
      const currentPhase = initialLoadTriggered.current ? RENDER_DISTANCE : initialLoadPhase.current;

      for (let x = -RENDER_DISTANCE; x <= RENDER_DISTANCE; x++) {
        for (let z = -RENDER_DISTANCE; z <= RENDER_DISTANCE; z++) {
          const cx = centerCx + x;
          const cz = centerCz + z;
          const key = `${cx},${cz}`;
          neededKeys.add(key);

          // Calculate Chebyshev distance (ring distance) from center
          const ringDist = Math.max(Math.abs(x), Math.abs(z));

          // Only queue if within current phase and not already pending/loaded
          if (ringDist <= currentPhase && !chunkDataRef.current.has(key) && !pendingChunks.current.has(key)) {
            pendingChunks.current.add(key);
            generateQueue.current.push({ cx, cz, key });
          }
        }
      }
      neededKeysRef.current = neededKeys;

      // Identify unneeded chunks and move to removeQueue
      let removalPushed = false;
      chunkDataRef.current.forEach((_, key) => {
        if (!neededKeys.has(key)) {
          // Check if already in queue to avoid duplicates
          if (!removeQueue.current.includes(key)) {
            removeQueue.current.push(key);
            removalPushed = true;
          }
        }
      });

      if (removalPushed && streamDebug) {
        console.log(`[VoxelTerrain] Pushed ${removeQueue.current.length} chunks to removal queue.`);
      }

      // Rebuild collider enable queue candidates
      const colliderCenterKey = `${px},${pz}`;
      if (colliderCenterKey !== lastColliderCenterKey.current) {
        lastColliderCenterKey.current = colliderCenterKey;

        // Build new candidate set
        const candidates = new Set<string>();
        const addRadius = (cx: number, cz: number, r: number) => {
          for (let dx = -r; dx <= r; dx++) {
            for (let dz = -r; dz <= r; dz++) {
              candidates.add(`${cx + dx},${cz + dz}`);
            }
          }
        };
        const colliderRadius = getColliderRadius();
        addRadius(px, pz, colliderRadius);
        addRadius(px + offsetCx, pz + offsetCz, colliderRadius);

        // Preserve existing queue entries that are still valid candidates,
        // and remove ones that are no longer in range (prevents race condition
        // where queue is cleared while chunks are still being processed)
        const newQueue: string[] = [];
        const newPending = new Set<string>();

        // Keep existing queued items that are still valid
        for (const key of colliderEnableQueue.current) {
          if (candidates.has(key)) {
            newQueue.push(key);
            newPending.add(key);
          }
        }

        // Add new candidates that weren't already queued
        for (const key of candidates) {
          const c = chunkDataManager.getChunk(key);
          if (c && !c.colliderEnabled && !newPending.has(key)) {
            newPending.add(key);
            newQueue.push(key);
          }
        }

        colliderEnableQueue.current = newQueue;
        colliderEnablePending.current = newPending;
      }
    }

    // LOD updates: Only recalculate when player has moved significantly (half a chunk)
    // This prevents the constant LOD thrashing that was killing performance
    const lodDx = streamX - lastLodUpdatePos.current.x;
    const lodDz = streamZ - lastLodUpdatePos.current.y;
    const lodDistSq = lodDx * lodDx + lodDz * lodDz;
    const shouldUpdateLod = lodDistSq >= LOD_UPDATE_DISTANCE_SQ;

    if (shouldUpdateLod) {
      // const lodStart = performance.now();
      lastLodUpdatePos.current.set(streamX, streamZ);

      // Only update chunks whose LOD TIER actually changes (not continuous distance)
      // This massively reduces React state churn
      const toUpdate: string[] = [];

      for (const [key, chunk] of chunkDataRef.current.entries()) {
        const newTier = getChunkLodTier(chunk.cx, chunk.cz, camCx, camCz);
        // Only update if integer tier changed
        if (chunk.lodLevel !== newTier) {
          // Mutate in place to avoid object allocation - React update is batched below
          chunk.lodLevel = newTier;
          toUpdate.push(key);
        }
      }

      // Only trigger React updates if any chunk actually changed tier
      if (toUpdate.length > 0) {
        // Merge with existing queue, avoiding duplicates
        const existingSet = new Set(lodUpdateQueue.current);
        for (const key of toUpdate) {
          if (!existingSet.has(key)) {
            lodUpdateQueue.current.push(key);
          }
        }
        // const lodDuration = performance.now() - lodStart;
        // if (lodDuration > 2 || toUpdate.length > 4) {
        //   console.log(`[VoxelTerrain] LOD tier update: ${toUpdate.length} chunks queued in ${lodDuration.toFixed(1)}ms`);
        // }
      }
    }

    frameProfiler.end('terrain-streaming');
    frameProfiler.begin('terrain-dispatch');
    // 2. THROTTLED GENERATION (with memory pressure awareness)
    // Only dispatch new work if:
    // - Queue has items
    // - Not under memory pressure
    // - Not too many in-flight generations
    const underPressure = checkMemoryPressure();
    const maxInFlight = getMaxInFlight();
    const canGenerate =
      generateQueue.current.length > 0 &&
      !underPressure &&
      inFlightGenerations.current.size < maxInFlight;

    if (canGenerate) {
      // Process multiple chunks per frame when queue is backed up to reduce streaming lag
      // Use adaptive drain rate: more chunks when queue is large, fewer when nearly empty
      const queueSize = generateQueue.current.length;
      const inFlightCount = inFlightGenerations.current.size;
      const availableSlots = maxInFlight - inFlightCount;
      // Drain 1-3 chunks per frame based on backlog, but never exceed available worker slots
      const maxDrain = queueSize > 6 ? 3 : queueSize > 3 ? 2 : 1;
      const chunksToDrain = Math.min(maxDrain, queueSize, availableSlots);

      const centerCx = streamCenter.current.cx;
      const centerCz = streamCenter.current.cz;

      for (let c = 0; c < chunksToDrain; c++) {
        if (generateQueue.current.length === 0) break;

        // Find closest chunk to player (prioritize nearby chunks)
        let bestIndex = 0;
        let bestDist2 = Infinity;

        for (let i = 0; i < generateQueue.current.length; i++) {
          const job = generateQueue.current[i];
          const dx = job.cx - centerCx;
          const dz = job.cz - centerCz;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDist2) {
            bestDist2 = d2;
            bestIndex = i;
          }
        }
        const job = generateQueue.current.splice(bestIndex, 1)[0];

        // Track this generation as in-flight
        inFlightGenerations.current.add(job.key);

        // Least-loaded bulk worker (keeps the priority lane free for remeshes)
        poolRef.current.postBulk({ type: 'GENERATE', payload: { cx: job.cx, cz: job.cz } });
      }
    }

    frameProfiler.end('terrain-dispatch');
    // 3. THROTTLED WORKER MESSAGES (Time-budgeted loop)
    frameProfiler.begin('terrain-worker-msgs');
    const workerThrottleStartTime = performance.now();
    let appliedWorkerMessageThisFrame = false;
    const versionUpdates = new Set<string>();
    const applyRemesh = (payload: any) => {
      const { key, version } = payload;
      // A chunk unloaded while its remesh was in flight must stay unloaded
      // (re-adding it left an invisible, collider-less hole).
      let current = chunkDataRef.current.has(key) ? chunkDataManager.getChunk(key) : undefined;
      if (!current) return;
      const wanted = current.terrainVersion ?? 0, shown = shownShape.current.get(key) ?? 0;
      if (payload.materialOnly) {
        // New colours never go before a new shape: they carry its mesh but not its solid ground.
        if (version < wanted || shapeOnItsWay(key)) { materialRemeshQueue.current.add(key); return; }
      } else {
        if (version < shown) return;
        shownShape.current.set(key, version);
        // Sticks and stones come down with the ground they lay on.
        const fell = lyingAfterDig(current);
        if (fell) chunkDataManager.replaceChunk(key, current = { ...current, ...fell });
      }
      const updatedChunk = {
        ...current,
        ...payload,
        colliderPositions: payload.colliderPositions ?? current.colliderPositions,
        colliderIndices: payload.colliderIndices ?? current.colliderIndices,
        colliderHeightfield: payload.colliderHeightfield ?? current.colliderHeightfield,
        // Counts edits only: a reply that raised it made the reply to the next blow look old.
        terrainVersion: wanted,
        visualVersion: (current.visualVersion ?? 0) + 1,
        // Only shape changes rebuild the physics collider.
        colliderVersion: (current.colliderVersion ?? 0) + (payload.materialOnly ? 0 : 1),
      };
      chunkDataRef.current.set(key, updatedChunk);
      versionUpdates.add(key);
      chunkDataManager.addChunk(key, updatedChunk);
    };

    while (
      workerMessageHead.current < workerMessageQueue.current.length &&
      (performance.now() - workerThrottleStartTime) < FRAME_BUDGET_MS
    ) {
      const msg = workerMessageQueue.current[workerMessageHead.current++];
      appliedWorkerMessageThisFrame = true;

      const { type, payload } = msg as { type: string; payload: any };
      if (type === 'GENERATED') {
        const { key, cx, cz, fireflyPositions, metadata } = payload;
        pendingChunks.current.delete(key);
        inFlightGenerations.current.delete(key);
        if (payload.mouths?.length) learnMouths(payload.mouths);

        if (neededKeysRef.current.has(key)) {
          lampsShown.current.set(key, lampsKey(payload.floraPositions));
          if (metadata) {
            metadataDB.initChunk(key, metadata);
          }

          useWorldStore.getState().setChunkHotspots(
            key,
            payload.floraHotspots,
            payload.stickHotspots,
            payload.rockHotspots
          );

          const dChebyPlayer = Math.max(Math.abs(cx - px), Math.abs(cz - pz));
          const lodLevel = getChunkLodTier(cx, cz, camCx, camCz);
          const colliderEnabled = dChebyPlayer <= getColliderRadius();

          const newChunk: ChunkState = {
            ...payload,
            lodLevel,
            colliderEnabled,
            // Re-wrap collider buffers if they exist (buffers were transferred and are now neutered in worker)
            colliderPositions: payload.colliderPositions ? new Float32Array(payload.colliderPositions) : undefined,
            colliderIndices: payload.colliderIndices ? new Uint32Array(payload.colliderIndices) : undefined,
            colliderHeightfield: payload.colliderHeightfield ? new Float32Array(payload.colliderHeightfield) : undefined,
            terrainVersion: payload.terrainVersion ?? 0,
            visualVersion: payload.visualVersion ?? 0,
            spawnedAt: initialLoadTriggered.current ? (lastTimeRef.current || 0.01) : 0
          };

          setChunkFireflies(key, fireflyPositions);

          // ChunkDataManager owns chunk data. For a chunk the player already modified
          // it merges (keeping edited voxels/pickups), so render and register the
          // canonical result, never the raw worker output.
          const canonical = chunkDataManager.addChunk(key, newChunk, true);
          terrainRuntime.registerChunk(key, cx, cz, canonical.density, canonical.material);
          if (metadata) {
            // Seed the simulation with the player-edited materials, not raw generator output.
            simulationManager.addChunk(key, cx, cz, canonical.material, metadata.wetness, metadata.mossiness);
          }
          chunkDataRef.current.set(key, canonical);
          if (chunkDataManager.isDirty(key)) {
            // Worker meshed unmodified voxels; rebuild the mesh from the edited ones.
            remeshQueue.current.add(key);
          }

          if (!initialLoadTriggered.current) {
            // During initial load, use queueVersionAdd directly for new chunks
            // versionUpdates is only for increments - new chunks need Add, not Increment
            queueVersionAdd(key);

            // On to the next ring once this one really stands. (Counting chunks out and in
            // got stuck when the start moved after the first was asked for: Continue
            // from anywhere far off waited for ever.)
            const { cx: ringX, cz: ringZ } = streamCenter.current, ring = initialLoadPhase.current;
            let standing = true;
            for (let x = -ring; x <= ring && standing; x++) for (let z = -ring; z <= ring; z++) {
              if (!chunkDataRef.current.has(`${ringX + x},${ringZ + z}`)) { standing = false; break; }
            }
            if (standing && ring < MAX_INITIAL_PHASE) {
              initialLoadPhase.current++;
              // Force streaming window re-evaluation next frame by resetting last processed position
              // This ensures the next ring of chunks gets queued
              lastProcessedPlayerChunk.current = { px: -9999, pz: -9999 };
              if (streamDebug) {
                // console.log(`[VoxelTerrain] Advancing to initial load phase ${initialLoadPhase.current}`);
              }
            }
          } else {
            mountQueue.current.push(newChunk);
          }

          // Queue for collider enabling if within collider radius
          // FIX: Always queue chunks within collider radius, not just those "ahead" of the player
          // This prevents the bug where chunks behind/beside the player don't get colliders,
          // causing fall-through when walking backwards or sideways on hills
          if (!colliderEnabled && !colliderEnablePending.current.has(key)) {
            if (dChebyPlayer <= getColliderRadius()) {
              colliderEnablePending.current.add(key);
              colliderEnableQueue.current.push(key);
            }
          }
        }
      } else if (type === 'REMESHED') {
        const batch = payload.materialOnly ? undefined : remeshBatches.current.get(payload.key);
        // The answer to an earlier blow never stands in for this one's, but it is shown: on a slow
        // computer the next blow always came first, and the ground stood still for as long as one dug.
        const version = payload.version ?? 0;
        const meant = !batch || version >= (batch.versions.get(payload.key) ?? 0) ? batch
          : [...remeshBatches.current.values()].find((b) => b.versions.get(payload.key) === version);
        if (meant) meant.replies.set(payload.key, payload); else applyRemesh(payload);
      }
    }
    // What was dug in one blow shows, and turns solid, in one frame on both sides of a chunk's edge.
    for (const batch of new Set(remeshBatches.current.values())) {
      if (batch.replies.size < batch.keys.length && performance.now() - batch.sent < REMESH_PATIENCE_MS) continue;
      batch.keys.forEach((k) => { if (remeshBatches.current.get(k) === batch) remeshBatches.current.delete(k); });
      batch.replies.forEach((payload) => applyRemesh(payload));
    }

    if (versionUpdates.size > 0) {
      frameProfiler.trackOperation(`version-update-${versionUpdates.size}`);
      // Use batched version increment instead of direct setState
      versionUpdates.forEach(k => queueVersionIncrement(k));
    }

    // Garbage collection for workerMessageQueue (only once per frame after the loop)
    if (workerMessageHead.current > 64 && workerMessageHead.current > workerMessageQueue.current.length / 2) {
      frameProfiler.trackOperation('msg-queue-gc');
      workerMessageQueue.current = workerMessageQueue.current.slice(workerMessageHead.current);
      workerMessageHead.current = 0;
    }
    frameProfiler.end('terrain-worker-msgs');

    frameProfiler.begin('terrain-colliders');
    // 4. THROTTLED COLLIDER ENABLES
    // Process colliders per frame to reduce physics activation latency.
    // Use requestIdleCallback for non-critical colliders (distance > 0 from player)
    // to push collider BVH construction to idle time when possible.
    // CRITICAL: Always process the player's current chunk collider even during heavy worker frames
    // to prevent falling through terrain when walking on hills or uneven ground.
    if (colliderEnableQueue.current.length > 0) {
      const keysEnabledSync: string[] = [];

      // Helper to enable a collider
      const enableColliderForKey = (k: string) => {
        const latest = chunkDataManager.getChunk(k);
        if (latest && !latest.colliderEnabled) {
          const updated = { ...latest, colliderEnabled: true };
          chunkDataRef.current.set(k, updated);
          chunkDataManager.addChunk(k, updated); // Keep both in sync
        }
      };

      // First pass: ALWAYS enable player's current chunk collider immediately (critical for physics)
      // This prevents the bug where player falls through terrain on hills
      const playerChunkKey = `${playerChunk.current.px},${playerChunk.current.pz}`;
      const playerChunkQueueIndex = colliderEnableQueue.current.indexOf(playerChunkKey);
      if (playerChunkQueueIndex !== -1) {
        // Remove from queue and enable immediately
        colliderEnableQueue.current.splice(playerChunkQueueIndex, 1);
        colliderEnablePending.current.delete(playerChunkKey);
        const playerChunkData = chunkDataManager.getChunk(playerChunkKey);
        if (playerChunkData && !playerChunkData.colliderEnabled) {
          enableColliderForKey(playerChunkKey);
          keysEnabledSync.push(playerChunkKey);
        }
      }

      // Second pass: Process additional colliders only if we didn't have a heavy worker frame
      if (!appliedWorkerMessageThisFrame && colliderEnableQueue.current.length > 0) {
        // Enable 1 collider per frame max - BVH construction can take 20-50ms even with simplified geometry
        const MAX_COLLIDERS_PER_FRAME = 1;
        const collidersToProcess = Math.min(MAX_COLLIDERS_PER_FRAME, colliderEnableQueue.current.length);

        for (let i = 0; i < collidersToProcess; i++) {
          const key = colliderEnableQueue.current.shift();
          if (!key) break;

          colliderEnablePending.current.delete(key);
          const current = chunkDataManager.getChunk(key);
          if (current && !current.colliderEnabled) {
            // Check if this chunk is directly under the player (critical) or adjacent (can defer)
            const [cxStr, czStr] = key.split(',');
            const cx = parseInt(cxStr);
            const cz = parseInt(czStr);
            const distToPlayer = Math.max(
              Math.abs(cx - playerChunk.current.px),
              Math.abs(cz - playerChunk.current.pz)
            );

            // Critical chunks (distance 0 = player is standing on it): enable immediately
            // Adjacent chunks (distance 1): defer to idle callback if available
            if (distToPlayer === 0 || !initialLoadTriggered.current) {
              // Synchronous enable for player chunk or during initial load
              enableColliderForKey(key);
              keysEnabledSync.push(key);
            } else if (typeof requestIdleCallback !== 'undefined') {
              // Defer to idle time for adjacent chunks
              const deferredKey = key;
              requestIdleCallback(() => {
                enableColliderForKey(deferredKey);
                queueVersionIncrement(deferredKey);
              }, { timeout: 100 });
            } else {
              // Fallback for browsers without requestIdleCallback
              const deferredKey = key;
              setTimeout(() => {
                enableColliderForKey(deferredKey);
                queueVersionIncrement(deferredKey);
              }, 0);
            }
          }
        }
      }

      // Batch update for synchronously enabled colliders using the queue
      if (keysEnabledSync.length > 0) {
        keysEnabledSync.forEach(k => queueVersionIncrement(k));
      }
    }

    frameProfiler.end('terrain-colliders');
    frameProfiler.begin('terrain-removal');
    // 5. THROTTLED CHUNK REMOVAL (Process up to 2 per frame if not already busy)
    if (!appliedWorkerMessageThisFrame && removeQueue.current.length > 0) {
      frameProfiler.trackOperation('chunk-removal');
      const MAX_REMOVALS = 4; // Can be larger now since we batch state updates
      let removedCount = 0;
      const going: string[] = [];

      while (removedCount < MAX_REMOVALS && removeQueue.current.length > 0) {
        const key = removeQueue.current.shift();
        // The player may have walked back before the throttled queue drained.
        if (key && neededKeysRef.current.has(key)) { standing.stay(key); continue; }
        // While it can be seen it first gives way to the far land.
        if (key && !standing.leave(key)) { going.push(key); continue; }
        if (key && chunkDataRef.current.has(key)) {
          simulationManager.removeChunk(key);
          useWorldStore.getState().clearChunkHotspots(key);
          deleteChunkFireflies(key);
          terrainRuntime.unregisterChunk(key);
          metadataDB.removeChunk(key);
          chunkDataRef.current.delete(key);
          shownShape.current.delete(key); sentShape.current.delete(key); remeshBatches.current.delete(key);
          queueVersionRemoval(key);

          // Phase 1: Notify ChunkDataManager chunk is no longer visible
          // Note: ChunkDataManager keeps data in LRU cache, doesn't delete immediately
          chunkDataManager.hideChunk(key);
          removedCount++;
        }
      }
      removeQueue.current.push(...going);
    }

    frameProfiler.end('terrain-removal');
    frameProfiler.begin('terrain-remesh');
    // 6. REMESH REQUESTS
    // Shape changes (digs/builds, dirty regeneration) first; at most one
    // material-only remesh per frame, and only when no shape work is waiting.
    const floraOf = (k: string) => (chunkDataRef.current.has(k) ? chunkDataManager.getChunk(k)?.floraPositions : undefined);
    const dispatchRemesh = (key: string, materialOnly: boolean) => {
      if (!chunkDataRef.current.has(key)) return; // unloaded since it was queued
      const chunk = chunkDataManager.getChunk(key);
      const metadata = metadataDB.getChunk(key);
      if (!chunk || !metadata || !poolRef.current) return;
      const lamps = lampsInReach(chunk.cx, chunk.cz, floraOf);
      lampsShown.current.set(key, lampsKey(lamps));
      poolRef.current.postPriority({
        type: 'REMESH',
        payload: {
          key,
          cx: chunk.cx,
          cz: chunk.cz,
          density: chunk.density,
          material: chunk.material,
          wetness: metadata.wetness,
          mossiness: metadata.mossiness,
          lamps,
          version: chunk.terrainVersion,
          materialOnly,
        }
      });
    };
    // Round the player the glow of plants has to agree from chunk to chunk: whichever was coloured without a plant that has come or gone is coloured again.
    if (performance.now() > lampsAskedAt.current + 400) {
      lampsAskedAt.current = performance.now();
      const px = Math.floor(camera.position.x / CHUNK_SIZE_XZ), pz = Math.floor(camera.position.z / CHUNK_SIZE_XZ);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const key = `${px + dx},${pz + dz}`, shown = lampsShown.current.get(key);
        if (shown !== undefined && chunkDataRef.current.has(key) && shown !== lampsKey(lampsInReach(px + dx, pz + dz, floraOf))) materialRemeshQueue.current.add(key);
      }
    }
    if (remeshQueue.current.size > 0) {
      const iterator = remeshQueue.current.values();
      const batch: RemeshBatch = { keys: [], versions: new Map(), replies: new Map(), sent: performance.now() };
      for (let i = 0; i < MAX_SHAPE_REMESH_PER_FRAME; i++) {
        const key = iterator.next().value as string | undefined;
        if (!key) break;
        if (chunkDataRef.current.has(key) && metadataDB.getChunk(key)) { batch.keys.push(key); batch.versions.set(key, chunkDataManager.getChunk(key)?.terrainVersion ?? 0); remeshBatches.current.set(key, batch); }
        remeshQueue.current.delete(key);
        materialRemeshQueue.current.delete(key); // a shape remesh covers it
        if (chunkDataRef.current.has(key) && metadataDB.getChunk(key)) sentShape.current.set(key, chunkDataManager.getChunk(key)?.terrainVersion ?? 0);
        dispatchRemesh(key, false);
      }
    } else if (materialRemeshQueue.current.size > 0) {
      for (const key of materialRemeshQueue.current) {
        if (shapeOnItsWay(key)) continue;
        materialRemeshQueue.current.delete(key);
        dispatchRemesh(key, true);
        break;
      }
    }

    frameProfiler.end('terrain-remesh');
    // --- Performance Diagnostics ---
    if (typeof window !== 'undefined') {
      const diag = (window as any).__vcDiagnostics || {};
      (window as any).__vcDiagnostics = {
        ...diag,
        chunksLoaded: chunkDataRef.current.size,
        pendingChunks: pendingChunks.current.size,
        generateQueue: generateQueue.current.length,
        workerMessages: workerMessageQueue.current.length - workerMessageHead.current,
        removeQueue: removeQueue.current.length,
        remeshQueue: remeshQueue.current.size,
        shapes: { sent: sentShape.current, shown: shownShape.current },
        colliderQueue: colliderEnableQueue.current.length,
        activeColliders: Array.from(chunkDataRef.current.values()).filter(c => c.colliderEnabled).length,
        terrainFrameTime: Math.max(diag.terrainFrameTime || 0, performance.now() - frameStart),
      };
    }

    // Update central uniforms for instanced layers
    frameProfiler.begin('terrain-uniforms');

    // === BIOME FOG CALCULATION ===
    // Sample biome at camera position and smoothly interpolate fog parameters.
    // This creates smooth transitions as player moves between biomes.
    if (biomeFogEnabled) {
      // The biome under the camera changes slowly: look it up a few times a second.
      fogBiomeTimer.current -= delta;
      if (fogBiomeTimer.current <= 0) {
        fogBiomeTimer.current = 0.25;
        fogBiome.current = BiomeManager.getBiomeAt(camera.position.x, camera.position.z);
      }
      const targetFog = getFogSettings(fogBiome.current);

      // Ease toward the biome's fog over ~4 s whatever the frame rate (a fixed
      // per-frame factor took twice as long at 30 fps as at 60).
      const lerpSpeed = 1 - Math.exp(-Math.min(delta, 0.1) / 1.1);
      const fog = biomeFogState.current;

      fog.densityMul += (targetFog.densityMul - fog.densityMul) * lerpSpeed;
      fog.heightMul += (targetFog.heightFogMul - fog.heightMul) * lerpSpeed;
      fog.tintR += (targetFog.tintR - fog.tintR) * lerpSpeed;
      fog.tintG += (targetFog.tintG - fog.tintG) * lerpSpeed;
      fog.tintB += (targetFog.tintB - fog.tintB) * lerpSpeed;
      fog.aerial += (targetFog.aerialPerspective - fog.aerial) * lerpSpeed;

      biomeFogTintVec.current.set(fog.tintR, fog.tintG, fog.tintB);
    }

    // Convert weightsView string to numeric value for shader
    const weightsViewMap: Record<string, number> = { off: 0, snow: 1, grass: 2, snowMinusGrass: 3, dominant: 4 };

    updateSharedUniforms(state, {
      sunDir: sunDirection,
      fogColor: state.scene.fog instanceof THREE.Fog || state.scene.fog instanceof THREE.FogExp2 ? state.scene.fog.color : undefined,
      fogNear,
      fogFar,
      shaderFogEnabled: terrainShaderFogEnabled,
      shaderFogStrength: terrainShaderFogStrength,
      heightFogEnabled,
      heightFogStrength,
      heightFogRange,
      heightFogOffset,
      triplanarDetail,
      wetnessEnabled: terrainWetnessEnabled,
      mossEnabled: terrainMossEnabled,
      roughnessMin: terrainRoughnessMin,
      weightsView: weightsViewMap[terrainWeightsView] ?? 0,
      // Biome fog parameters
      biomeFogEnabled,
      biomeFogDensityMul: biomeFogState.current.densityMul,
      biomeFogHeightMul: biomeFogState.current.heightMul,
      biomeFogTint: biomeFogTintVec.current,
      biomeFogAerial: biomeFogState.current.aerial,
      // Fragment normal perturbation (AAA terrain quality)
      fragmentNormalStrength,
      fragmentNormalScale,
      // Global Illumination
      giEnabled,
      giIntensity,
      // Color grading
      terrainSaturation,
    });
    frameProfiler.end('terrain-uniforms');

    // Flush all batched version updates at the end of the frame
    // Force immediate during initial load for faster terrain appearance
    flushVersionUpdates(!initialLoadTriggered.current);

    frameProfiler.end('terrain-main');
  });


  // NOTE: Terrain interaction (dig, build, chop, smash) is now handled by
  // the useTerrainInteraction hook called earlier in this component.
  // This reduces component complexity by ~690 lines.
  // See: src/features/terrain/hooks/useTerrainInteraction.ts
  // Track React render phase timing - this runs during the render,
  // so we can see when React itself is taking too long
  const renderStartTime = useRef(0);
  const chunkCount = Object.keys(chunkVersions).length;

  // Mark render start
  renderStartTime.current = performance.now();

  // Track render completion in useLayoutEffect (runs synchronously after render)
  useLayoutEffect(() => {
    const renderTime = performance.now() - renderStartTime.current;
    if (renderTime > 16 && frameProfiler.isEnabled()) {
      frameProfiler.trackOperation(`react-render-${chunkCount}chunks`);
      console.warn(`[VoxelTerrain] React render took ${renderTime.toFixed(1)}ms for ${chunkCount} chunks`);
    }
  });

  return (
    <group>
      <GrassField />
      <FallenLeaves />
      <BeachStones />
      <DriftingLeaves />
      <FlowerField seed={seed} worldType={worldType} />
      <SwardWearDirector key={`${seed}:${worldType}`} />
      <BrushDirector />
      <LooseThings key={`${seed}:${worldType}:water`} />
      <StoneRings seed={seed} worldType={worldType} />
      <Brooks seed={seed} worldType={worldType} />
      <HeartTree seed={seed} worldType={worldType} />
      <YoungTreeField seed={seed} worldType={worldType} showChunk={showChunk} />
      <GardenField />
      {worldType !== WorldType.SKY_ISLANDS && <FarLand seed={seed} worldType={worldType as WorldType} />}
      {Object.keys(chunkVersions).map(key => {
        // Use chunkDataRef instead of chunkDataManager to get NEW object references
        // This ensures React.memo can properly detect changes via reference comparison
        const chunk = chunkDataRef.current.get(key);
        if (!chunk) return null;

        return (
          <React.Fragment key={chunk.key}>
            <ChunkTreeCards cx={chunk.cx} cz={chunk.cz} trees={chunk.treePositions} />
            <ChunkMesh
              key={chunk.key}
              chunk={chunk}
              terrainVersion={chunk.terrainVersion ?? 0}
              visualVersion={chunk.visualVersion ?? 0}
              lodLevel={chunk.lodLevel}
              colliderEnabled={chunk.colliderEnabled ?? true}
              terrainThreeFogEnabled={terrainThreeFogEnabled}
              terrainPolygonOffsetEnabled={terrainPolygonOffsetEnabled}
              terrainPolygonOffsetFactor={terrainPolygonOffsetFactor}
              terrainPolygonOffsetUnits={terrainPolygonOffsetUnits}
              terrainChunkTintEnabled={terrainChunkTintEnabled}
              terrainWireframeEnabled={terrainWireframeEnabled}
            />
            {chunk.rootHollowPositions && chunk.rootHollowPositions.length > 0 && (
              <>
                {/* Instanced rendering for the base meshes (chunk-local XZ, world Y). */}
                <group position={[chunk.cx * CHUNK_SIZE_XZ, 0, chunk.cz * CHUNK_SIZE_XZ]}>
                  <StumpLayer positions={chunk.rootHollowPositions} chunkKey={chunk.key} />
                </group>

                {/* Logic layer for interaction/growth (only active within physics distance) */}
                {chunk.lodLevel <= COLLIDER_RADIUS_FULL && Array.from({ length: chunk.rootHollowPositions.length / 6 }).map((_, i) => (
                  <RootHollow
                    key={`${chunk.key}-root-${i}`}
                    position={[
                      chunk.rootHollowPositions![i * 6] + chunk.cx * CHUNK_SIZE_XZ,
                      chunk.rootHollowPositions![i * 6 + 1],
                      chunk.rootHollowPositions![i * 6 + 2] + chunk.cz * CHUNK_SIZE_XZ
                    ]}
                    normal={[
                      chunk.rootHollowPositions![i * 6 + 3],
                      chunk.rootHollowPositions![i * 6 + 4],
                      chunk.rootHollowPositions![i * 6 + 5]
                    ]}
                  />
                ))}
              </>
            )}
          </React.Fragment>
        );
      })}
      {felledTrees.map(tree => (
        <FallingTree key={tree.id} id={tree.id} position={tree.position} type={tree.type} seed={tree.seed} scale={tree.scale} variant={tree.variant} push={tree.push} lies={tree.lies} />
      ))}
      <LogsLayer />
      <NuggetFlight />
      {floraPickups.map((fx) => (
        <ItemPickupFlight
          key={fx.id}
          id={fx.id}
          from={fx.from}
          item={fx.tool ?? fx.item ?? (fx.find || fx.forage ? ItemType.SHARD : ItemType.STONE)}
          onDone={() => {
            setFloraPickups((prev) => prev.filter((p) => p.id !== fx.id));
          }}
        >{fx.find ? <FindMesh kind={fx.find} /> : fx.forage && <ForageMesh kind={fx.forage} />}</ItemPickupFlight>
      ))}
    </group>
  );
});
