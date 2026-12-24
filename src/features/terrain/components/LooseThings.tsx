import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import { CHUNK_SIZE_XZ, LOD_DISTANCE_PHYSICS, WATER_LEVEL } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { playerState } from '@core/player/PlayerState';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { AGAINST_WATER, cutUp, floatStep, type Piece, type Water } from '../logic/buoyancy';
import { farGroundStep } from '../logic/farGround';
import { terrainRuntime } from '../logic/TerrainRuntime';
import { RiverCurrent } from '../logic/waterFlow';

/** Water further than this from the player stands still (m): what floats there keeps its place until they are back. */
const REACH = 70;

/** Whether the land under a place is solid to the physics: it is only close to the player. */
const solidAt = (x: number, z: number): boolean => {
  const chunk = chunkDataManager.getChunk(`${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`);
  return !!chunk && (chunk.colliderEnabled ?? true) && (chunk.lodLevel ?? 0) <= LOD_DISTANCE_PHYSICS;
};
const density = (x: number, y: number, z: number) => terrainRuntime.densityAtWorld(x, y, z);

interface Loose { pieces: Piece[]; reach: number; /** Half its thinnest side. */ thin: number; under: number; stir: number; /** How long it has hardly moved (s). */ still: number }

/**
 * What the world does to everything loose (logs, boards, sticks, plants, tools, stones and
 * felled trees, found by the kind their body carries, `AGAINST_WATER`): water carries it, and
 * land too far off to be solid to the physics still holds it up. Mounted once per world.
 */
export const LooseThings: React.FC = () => {
  const { world } = useRapier();
  const known = useRef(new Map<number, Loose & { body: RigidBody }>());
  const river = useRef(new RiverCurrent());
  useEffect(() => () => { known.current.clear(); river.current.clear(); }, [world]);

  useBeforePhysicsStep((w) => {
    const dt = w.timestep, gravity = -w.gravity.y, spot: Water = { surface: null, vx: 0, vz: 0 };
    const water = (x: number, z: number): Water => {
      spot.surface = terrainRuntime.getSeaSurfaceYAtWorld(x, z);
      spot.vx = spot.vz = 0;
      if (spot.surface !== null) river.current.at(x, z, spot);
      return spot;
    };
    w.bodies.forEach((body) => {
      if (!body.isDynamic() || !body.isEnabled()) return;
      const kind = (body.userData as { type?: string } | undefined)?.type, against = AGAINST_WATER[kind as keyof typeof AGAINST_WATER];
      if (against === undefined) return;
      const t = body.translation();
      let a = known.current.get(body.handle);
      if (!a || a.body !== body) {
        const pieces = cutUp(body);
        if (!pieces.length) return;
        a = { body, pieces, under: 0, stir: 0, still: 0, thin: Math.min(...pieces[0].half.map((h) => Math.hypot(...h))), reach: Math.max(...pieces.map((p) => Math.hypot(p.x, p.y, p.z) + Math.hypot(...p.half[0]) + Math.hypot(...p.half[1]) + Math.hypot(...p.half[2]))) };
        known.current.set(body.handle, a);
      }
      // Round things never quite stop on a slope: what hardly moves lies still.
      const v = body.linvel();
      a.still = a.under === 0 && v.x * v.x + v.y * v.y + v.z * v.z < 0.05 ? a.still + dt : 0;
      if (a.still > 1.2 && !body.isSleeping()) { body.setLinvel({ x: 0, y: 0, z: 0 }, false); body.setAngvel({ x: 0, y: 0, z: 0 }, false); body.sleep(); a.still = 0; }
      if (!body.isSleeping() && !solidAt(t.x, t.z)) farGroundStep(body, a.thin, dt, density);
      if (Math.hypot(t.x - playerState.x, t.z - playerState.z) > REACH) return;
      if (t.y - a.reach > WATER_LEVEL) { a.under = 0; return; }
      // Lying still on the bed, or on the shore: leave it asleep.
      if (body.isSleeping() && (against > 1 || a.under < 0.05)) return;
      const under = floatStep(body, a.pieces, against, gravity, dt, water);
      // Going in: rings and a splash after its size and speed. Moving through: a ring now and then.
      if (a.under === 0 && under > 0 && v.y < -1) {
        const strength = Math.min(2.2, (-v.y / 7) * (0.6 + Math.min(1.4, a.reach * 0.6)));
        addWaterRipple(t.x, t.z, 0.6 + strength);
        emitImpact({ position: new THREE.Vector3(t.x, WATER_LEVEL, t.z), kind: 'water', color: '#d6e4e2', strength, floorY: WATER_LEVEL });
        const near = 1 - Math.hypot(t.x - playerState.x, t.z - playerState.z) / 45;
        if (near > 0) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'plunge', depth: Math.min(1.6, strength), loudness: near * Math.min(1, 0.35 + a.reach * 0.35) } }));
      }
      a.under = under;
      a.stir -= dt * Math.hypot(v.x, v.y * 2, v.z);
      if (under > 0 && under < 0.98 && a.stir < 0) { a.stir = 0.9; addWaterRipple(t.x, t.z, 0.25); }
    });
    // Bodies that are gone (picked up, sawn) are forgotten when their number is given to another.
    if (known.current.size > 400) known.current.clear();
  });
  return null;
};
