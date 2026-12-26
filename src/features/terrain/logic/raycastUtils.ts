/**
 * raycastUtils.ts
 *
 * Pure utility functions for ray intersection tests against terrain entities.
 * These are used by the interaction system to determine what the player is looking at.
 *
 * All functions are stateless and operate on provided data structures.
 */

import * as THREE from 'three';
import type { Collider } from '@dimforge/rapier3d-compat';
import { CHUNK_SIZE_XZ, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, MESH_Y_OFFSET, ISO_LEVEL } from '@/constants';
import { COPPER_ROCK } from '@features/building/logic/copperVeins';
import { MaterialType, ChunkState, ItemType } from '@/types';
import { useWorldStore, FloraHotspot, GroundHotspot } from '@state/WorldStore';

// ============================================================================
// Types
// ============================================================================

export type GroundPickupArrayKey = 'stickPositions' | 'rockPositions';

export interface LuminaHit {
  key: string;
  index: number;
  t: number;
  position: THREE.Vector3;
}

export interface GroundHit {
  key: string;
  array: GroundPickupArrayKey;
  index: number;
  t: number;
  position: THREE.Vector3;
}

export interface TorchHit {
  id: string;
  t: number;
  position: THREE.Vector3;
}

// ============================================================================
// Material Utilities
// ============================================================================

/**
 * Get a display color for a material type (used for particles).
 */
export const getMaterialColor = (matId: number): string => {
  switch (matId) {
    case MaterialType.SNOW: return '#ffffff';
    case MaterialType.STONE: return '#666670';
    case MaterialType.BEDROCK: return '#222222';
    case MaterialType.SAND: return '#dcd0a0';
    case MaterialType.DIRT: return '#5d4037';
    case MaterialType.GRASS: return '#6c8038';
    case MaterialType.CLAY: return '#a67b5b';
    case MaterialType.WATER: return '#6ec2f7';
    case MaterialType.MOSSY_STONE: return '#646a55';
    default: return '#888888';
  }
};

/**
 * The nearest solid point of the grid within `reach` (m) that `take` says yes to. Materials stand on the corners of the
 * grid like the densities: reading only the lower corner called ceilings, and walls that face the lower side, air.
 */
const nearestSolid = (chunk: ChunkState, p: THREE.Vector3, reach: number, take: (m: MaterialType) => boolean): MaterialType | null => {
  const hx = p.x - chunk.cx * CHUNK_SIZE_XZ + PAD, hy = p.y - MESH_Y_OFFSET + PAD, hz = p.z - chunk.cz * CHUNK_SIZE_XZ + PAD;
  const from = (h: number) => Math.max(0, Math.ceil(h - reach));
  const to = (h: number, size: number) => Math.min(size - 1, Math.floor(h + reach));
  let best: MaterialType | null = null, bestAt = reach;
  for (let z = from(hz); z <= to(hz, TOTAL_SIZE_XZ); z++) for (let y = from(hy); y <= to(hy, TOTAL_SIZE_Y); y++) for (let x = from(hx); x <= to(hx, TOTAL_SIZE_XZ); x++) {
    const d = Math.hypot(x - hx, y - hy, z - hz), i = x + (y + z * TOTAL_SIZE_Y) * TOTAL_SIZE_XZ;
    if (d > bestAt || chunk.density[i] <= ISO_LEVEL || !take(chunk.material[i])) continue;
    best = chunk.material[i];
    bestAt = d;
  }
  return best;
};

const chunkAt = (chunks: Map<string, ChunkState>, p: THREE.Vector3) => chunks.get(`${Math.floor(p.x / CHUNK_SIZE_XZ)},${Math.floor(p.z / CHUNK_SIZE_XZ)}`);

/** What the land is made of at a point of the world: its nearest solid piece, or air. For chips, building and how hard a blow finds it. */
export const sampleMaterialAtWorldPoint = (chunks: Map<string, ChunkState>, p: THREE.Vector3): MaterialType => {
  const chunk = chunkAt(chunks, p);
  return chunk ? nearestSolid(chunk, p, 1.75, () => true) ?? MaterialType.AIR : MaterialType.DIRT;
};

/**
 * The rock a blow is judged by when it looks for copper. The green on a face is painted by all the rock within reach of the
 * mesher's blend, so copper's rock close behind a patch of earth counts too.
 */
export const oreAtWorldPoint = (chunks: Map<string, ChunkState>, p: THREE.Vector3): MaterialType => {
  const chunk = chunkAt(chunks, p);
  return (chunk && nearestSolid(chunk, p, 2.5, (m) => COPPER_ROCK.has(m))) ?? sampleMaterialAtWorldPoint(chunks, p);
};

// ============================================================================
// Collider Type Checks
// ============================================================================

/**
 * Check if a Rapier collider belongs to terrain.
 */
export const isTerrainCollider = (collider: Collider): boolean => {
  const parent = collider.parent();
  const userData = parent?.userData as { type?: string } | undefined;
  return userData?.type === 'terrain';
};

/**
 * Check if a Rapier collider belongs to a physics item (pickaxe, shard, etc).
 */
export const isPhysicsItemCollider = (collider: Collider): boolean => {
  const parent = collider.parent();
  const userData = parent?.userData as { type?: string } | undefined;
  // PhysicsItems have ItemType enum values in userData.type
  return Object.values(ItemType).includes(userData?.type as ItemType);
};

// ============================================================================
// Ray Hit Tests
// ============================================================================

/**
 * Test ray against placed flora entities (from WorldStore).
 * Returns the ID of the closest hit flora, or null.
 */
export const rayHitsFlora = (
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  floraRadius = 0.6
): string | null => {
  const state = useWorldStore.getState();
  let closestId: string | null = null;
  let closestT = maxDist + 1;
  const tmp = new THREE.Vector3();
  const proj = new THREE.Vector3();

  // Iterate over placed flora
  for (const flora of state.entities.values()) {
    if (flora.type !== ItemType.FLORA) continue;

    // Use the live physics position if available, otherwise fall back to initial spawn position
    const currentPos = flora.bodyRef?.current
      ? flora.bodyRef.current.translation()
      : flora.position;

    // Rapier translation returns {x,y,z}, ensure it's Vector3-like
    tmp.set(currentPos.x, currentPos.y, currentPos.z).sub(origin);

    const t = tmp.dot(dir);
    if (t < 0 || t > maxDist) continue; // Behind camera or too far
    proj.copy(dir).multiplyScalar(t);
    tmp.sub(proj);
    const distSq = tmp.lengthSq();
    if (distSq <= floraRadius * floraRadius && t < closestT) {
      closestT = t;
      closestId = flora.id;
    }
  }

  return closestId;
};

/**
 * Test ray against placed torches (from WorldStore).
 * Returns hit info with position and distance, or null.
 */
export const rayHitsTorch = (
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  torchRadius = 0.55
): TorchHit | null => {
  const state = useWorldStore.getState();
  let closest: TorchHit | null = null;
  let closestT = maxDist + 1;
  const tmp = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const p = new THREE.Vector3();

  for (const ent of state.entities.values()) {
    if (ent.type !== ItemType.TORCH) continue;
    p.copy(ent.position);
    tmp.copy(p).sub(origin);
    const t = tmp.dot(dir);
    if (t < 0 || t > maxDist) continue;
    if (t >= closestT) continue;
    proj.copy(dir).multiplyScalar(t);
    tmp.sub(proj);
    const distSq = tmp.lengthSq();
    if (distSq <= torchRadius * torchRadius) {
      closestT = t;
      closest = { id: ent.id, t, position: p.clone() };
    }
  }

  return closest;
};

/**
 * Ray-hit test against generated lumina flora (chunk `floraPositions`).
 * Returns the closest hit along the ray (single-target pickup).
 */
export const rayHitsGeneratedLuminaFlora = (
  chunks: Map<string, ChunkState>,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  floraRadius = 0.55
): LuminaHit | null => {
  const tmp = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const hitPos = new THREE.Vector3();

  const minCx = Math.floor((origin.x - maxDist) / CHUNK_SIZE_XZ);
  const maxCx = Math.floor((origin.x + maxDist) / CHUNK_SIZE_XZ);
  const minCz = Math.floor((origin.z - maxDist) / CHUNK_SIZE_XZ);
  const maxCz = Math.floor((origin.z + maxDist) / CHUNK_SIZE_XZ);

  let best: LuminaHit | null = null;
  let bestT = maxDist + 1;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const key = `${cx},${cz}`;
      const chunk = chunks.get(key);
      if (!chunk?.floraPositions || chunk.floraPositions.length === 0) continue;

      const positions = chunk.floraPositions;
      for (let i = 0; i < positions.length; i += 4) {
        // Positions are already world space; do not add chunk origin again.
        if (positions[i + 1] < -9999) continue;
        hitPos.set(positions[i], positions[i + 1], positions[i + 2]);
        tmp.copy(hitPos).sub(origin);
        const t = tmp.dot(dir);
        if (t < 0 || t > maxDist) continue;
        if (t >= bestT) continue;
        proj.copy(dir).multiplyScalar(t);
        tmp.sub(proj);
        const distSq = tmp.lengthSq();
        if (distSq <= floraRadius * floraRadius) {
          bestT = t;
          best = { key, index: i, t, position: hitPos.clone() };
        }
      }
    }
  }

  return best;
};

/**
 * Ray-hit test against generated ground pickups (sticks + stones).
 * Data is chunk-local in XZ (chunk group space) but world-space in Y.
 */
export const rayHitsGeneratedGroundPickup = (
  chunks: Map<string, ChunkState>,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  radius = 0.55
): GroundHit | null => {
  const tmp = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const hitPos = new THREE.Vector3();

  const minCx = Math.floor((origin.x - maxDist) / CHUNK_SIZE_XZ);
  const maxCx = Math.floor((origin.x + maxDist) / CHUNK_SIZE_XZ);
  const minCz = Math.floor((origin.z - maxDist) / CHUNK_SIZE_XZ);
  const maxCz = Math.floor((origin.z + maxDist) / CHUNK_SIZE_XZ);

  let best: GroundHit | null = null;
  let bestScore = Infinity;

  const consider = (key: string, array: GroundPickupArrayKey, data: Float32Array) => {
    const chunk = chunks.get(key);
    if (!chunk) return;
    const originX = chunk.cx * CHUNK_SIZE_XZ;
    const originZ = chunk.cz * CHUNK_SIZE_XZ;

    // stride 8: x, y, z, nx, ny, nz, variant, seed
    for (let i = 0; i < data.length; i += 8) {
      const wy = data[i + 1];
      if (wy < -9999) continue;
      const wx = originX + data[i + 0];
      const wz = originZ + data[i + 2];
      hitPos.set(wx, wy, wz);
      tmp.copy(hitPos).sub(origin);
      const t = tmp.dot(dir);
      if (t < 0 || t > maxDist) continue;
      proj.copy(dir).multiplyScalar(t);
      tmp.sub(proj);
      const distSq = tmp.lengthSq();
      // The one looked at, not the first one near the line of sight.
      const score = distSq / (radius * radius) + (t / maxDist) * 0.35;
      if (distSq <= radius * radius && score < bestScore) {
        bestScore = score;
        best = { key, array, index: i, t, position: hitPos.clone() };
      }
    }
  };

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const key = `${cx},${cz}`;
      const chunk = chunks.get(key);
      if (!chunk) continue;
      if (chunk.stickPositions && chunk.stickPositions.length > 0) consider(key, 'stickPositions', chunk.stickPositions);
      if (chunk.rockPositions && chunk.rockPositions.length > 0) consider(key, 'rockPositions', chunk.rockPositions);
    }
  }

  return best;
};

// ============================================================================
// Hotspot Builders
// ============================================================================

/**
 * Build flora hotspots from floraPositions array.
 * Hotspots are used for proximity-based effects like fireflies.
 */
export const buildFloraHotspots = (positions: Float32Array | undefined): FloraHotspot[] => {
  if (!positions || positions.length === 0) return [];
  const hotspots: FloraHotspot[] = [];
  for (let i = 0; i < positions.length; i += 4) {
    if (positions[i + 1] < -9999) continue;
    hotspots.push({ x: positions[i], z: positions[i + 2] });
  }
  return hotspots;
};

/**
 * Build ground hotspots from stick/rock position arrays.
 * Converts chunk-local coordinates to world coordinates.
 */
export const buildChunkLocalHotspots = (cx: number, cz: number, positions: Float32Array | undefined): GroundHotspot[] => {
  if (!positions || positions.length === 0) return [];
  const originX = cx * CHUNK_SIZE_XZ;
  const originZ = cz * CHUNK_SIZE_XZ;
  const hotspots: GroundHotspot[] = [];
  for (let i = 0; i < positions.length; i += 8) {
    if (positions[i + 1] < -9999) continue;
    hotspots.push({ x: originX + positions[i], z: originZ + positions[i + 2] });
  }
  return hotspots;
};
