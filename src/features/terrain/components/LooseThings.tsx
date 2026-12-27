import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { standsSolid, stillBuilding } from '@core/physics/staticBodies';
import { playerState } from '@core/player/PlayerState';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import type { Water } from '../logic/buoyancy';
import { backOnTop, landOf, LooseBodies, type Surroundings } from '../logic/looseBodies';
import { terrainRuntime } from '../logic/TerrainRuntime';
import { TerrainService } from '../logic/terrainService';
import { BiomeManager, WorldType } from '../logic/BiomeManager';
import { useLogStore } from '@state/LogStore';
import { rafts } from '@features/raft/rafts';
import { RiverCurrent } from '../logic/waterFlow';

/** Water further than this from the player stands still (m): what floats there keeps its place until they are back. */
const REACH = 70;

const gone = new Set<string>(), sunk = new Set<string>();
const adrift = (): boolean => BiomeManager.getWorldType() === WorldType.SKY_ISLANDS;
const away = (x: number, z: number): number => Math.hypot(x - playerState.x, z - playerState.z);
const keyAt = (x: number, z: number): string => `${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`;

const surroundings = (river: RiverCurrent): Surroundings => {
  const spot: Water = { surface: null, vx: 0, vz: 0 };
  return {
    solid: (x, z) => standsSolid(keyAt(x, z)),
    // Between the islands, and under them, there is air.
    ...landOf(terrainRuntime, (x, z) => (adrift() ? -Infinity : TerrainService.getHeightAt(x, z))),
    building: stillBuilding,
    // Items look after themselves (PhysicsItem). A log over the edge of an island is gone; anywhere else it never should
    // have come down here, and is put back on the ground.
    lost: (body) => {
      const u = body.userData as { type?: string; id?: string };
      if ((u.type !== 'log' && u.type !== 'raft') || !u.id) return;
      if (adrift()) { (u.type === 'raft' ? sunk : gone).add(u.id); return; }
      backOnTop(body, terrainRuntime, (x, z) => TerrainService.getHeightAt(x, z));
    },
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
  // Taken away between frames, never while the bodies are being gone through.
  useFrame(() => { if (gone.size) { useLogStore.getState().removeLogs([...gone]); gone.clear(); } if (sunk.size) { sunk.forEach((id) => rafts.lost(id)); sunk.clear(); } });
  return null;
};
