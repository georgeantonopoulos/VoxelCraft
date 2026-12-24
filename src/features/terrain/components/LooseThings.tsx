import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { standsSolid } from '@core/physics/staticBodies';
import { playerState } from '@core/player/PlayerState';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import type { Water } from '../logic/buoyancy';
import { LooseBodies, type Surroundings } from '../logic/looseBodies';
import { terrainRuntime } from '../logic/TerrainRuntime';
import { RiverCurrent } from '../logic/waterFlow';

/** Water further than this from the player stands still (m): what floats there keeps its place until they are back. */
const REACH = 70;

const away = (x: number, z: number): number => Math.hypot(x - playerState.x, z - playerState.z);
const keyAt = (x: number, z: number): string => `${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`;

const surroundings = (river: RiverCurrent): Surroundings => {
  const spot: Water = { surface: null, vx: 0, vz: 0 };
  return {
    solid: (x, z) => standsSolid(keyAt(x, z)),
    known: (x, z) => !!chunkDataManager.getChunk(keyAt(x, z)),
    // Over and under the grid there is only air.
    density: (x, y, z) => terrainRuntime.densityAtWorld(x, y, z) ?? 0,
    waterLevel: WATER_LEVEL,
    near: (x, z) => away(x, z) < REACH,
    water: (x, z) => {
      spot.surface = terrainRuntime.getSeaSurfaceYAtWorld(x, z);
      spot.vx = spot.vz = 0;
      if (spot.surface !== null) river.at(x, z, spot);
      return spot;
    },
    // Rings, drops and a sound after its size and speed.
    splash: (at, fall, reach) => {
      const strength = Math.min(2.2, (fall / 7) * (0.6 + Math.min(1.4, reach * 0.6)));
      addWaterRipple(at.x, at.z, 0.6 + strength);
      emitImpact({ position: new THREE.Vector3(at.x, WATER_LEVEL, at.z), kind: 'water', color: '#d6e4e2', strength, floorY: WATER_LEVEL });
      const near = 1 - away(at.x, at.z) / 45;
      if (near > 0) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'plunge', depth: Math.min(1.6, strength), loudness: near * Math.min(1, 0.35 + reach * 0.35) } }));
    },
    ripple: (x, z) => addWaterRipple(x, z, 0.25),
  };
};

/**
 * What the world does to everything loose (logs, boards, sticks, plants, tools, stones and
 * felled trees, found by the kind their body carries, `AGAINST_WATER`): water carries it, and
 * land too far off to be solid to the physics still holds it up. Rules in `looseBodies.ts`.
 * Mounted once per world.
 */
export const LooseThings: React.FC = () => {
  const { world } = useRapier();
  const [loose, river, around] = useMemo(() => {
    const current = new RiverCurrent();
    return [new LooseBodies(), current, surroundings(current)] as const;
  }, []);
  useEffect(() => () => { loose.clear(); river.clear(); }, [world, loose, river]);
  useBeforePhysicsStep((w) => loose.step(w, around));
  return null;
};
