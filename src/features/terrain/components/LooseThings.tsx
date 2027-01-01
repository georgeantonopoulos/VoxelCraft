import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { standsSolid, stillBuilding } from '@core/physics/staticBodies';
import { playerState } from '@core/player/PlayerState';
import { addWaterRings, addWaterRipple } from '@core/graphics/waterRipples';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { liveWater } from '@features/water/liveWater';
import { throwSpray } from '@features/water/wading';
import { stirs } from '@features/water/stirs';
import { fanOf, told } from '@features/water/skim';
import { tellOnce } from '@features/making/atHand';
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

const side = new THREE.Vector3(), turn = new THREE.Quaternion();
const gone = new Set<string>(), sunk = new Set<string>();
const drift = { vx: 0, vz: 0 };
const adrift = (): boolean => BiomeManager.getWorldType() === WorldType.SKY_ISLANDS;
const away = (x: number, z: number): number => Math.hypot(x - playerState.x, z - playerState.z);
const keyAt = (x: number, z: number): string => `${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`;

/** The most skips of one stone so far: the player's own, whatever land they are in. */
const BEST = 'vc-skims-v1';
const best = (): number => { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } };

const surroundings = (river: RiverCurrent): Surroundings => {
  const ringed = { x: 0, z: 0 };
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
      if (spot.surface !== null) { river.at(x, z, spot); spot.surface += liveWater.heave(x, z); }
      return spot;
    },
    // Rings, drops and a sound after its size and speed.
    splash: (at, fall, reach) => {
      const strength = Math.min(2.2, (fall / 7) * (0.6 + Math.min(1.4, reach * 0.6)));
      addWaterRipple(at.x, at.z, 0.4 + strength * Math.min(1.4, 0.5 + reach * 0.5));
      emitImpact({ position: new THREE.Vector3(at.x, WATER_LEVEL, at.z), kind: 'water', color: '#d6e4e2', strength, floorY: WATER_LEVEL });
      const near = 1 - away(at.x, at.z) / 45;
      if (near > 0) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'plunge', depth: Math.min(1.6, strength), loudness: near * Math.min(1, 0.35 + reach * 0.35) } }));
    },
    // Each touch a white fan, a ring and a slap, smaller and higher as the hops get shorter.
    skipped: (at, times, came) => {
      const strength = Math.min(0.8, 0.22 - came.y * 0.06), near = 1 - away(at.x, at.z) / 60;
      throwSpray(fanOf(at.x, at.y, at.z, came, sharedUniforms.uTime.value));
      // Where it patters out one ring lies in the next: there is room for eight on the water.
      if (times === 1 || Math.hypot(at.x - ringed.x, at.z - ringed.z) > 1) { addWaterRings(at.x, at.z); ringed.x = at.x; ringed.z = at.z; }
      if (near > 0) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'skim', depth: Math.min(1, times / 8), loudness: near * (0.5 + strength * 0.8) } }));
    },
    skimmed: (times, speed) => {
      if (!times) { if (speed > 8) tellOnce('skim', 'Thrown low and flat, a stone skips over the water'); return; }
      const line = told(times, best());
      if (!line) return;
      try { localStorage.setItem(BEST, String(times)); } catch { /* kept nowhere, told again */ }
      window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: line } }));
    },
    // Near by, the water is worked out and feels the body itself (`stir`).
    ripple: (x, z) => { if (away(x, z) > 11) addWaterRipple(x, z, 0.25); },
    stir: (body, under, [hx, hy, hz]) => {
      const t = body.translation();
      if (away(t.x, t.z) > 13) return;
      // Its longest side lies some way along the water; what is left is its girth.
      const q = body.rotation(), long = Math.max(hx, hy, hz), girth = (hx + hy + hz - long) / 2;
      side.set(long === hx ? 1 : 0, long === hy && long !== hx ? 1 : 0, long === hz && long !== hx && long !== hy ? 1 : 0).applyQuaternion(turn.set(q.x, q.y, q.z, q.w)).multiplyScalar(Math.max(0, long - girth));
      const tall = girth + Math.abs(side.y), top = Math.max(0, WATER_LEVEL - t.y - tall);
      stirs.body(`b${body.handle}`, t.x, t.z, under * 2 * tall * Math.exp(-top / 0.2), girth, side.x, side.z);
    },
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
    stirs.clear();
    const current = new RiverCurrent();
    return [new LooseBodies(), current, surroundings(current)] as const;
  }, []);
  useEffect(() => () => { loose.clear(); river.clear(); }, [world, loose, river]);
  useBeforePhysicsStep((w) => loose.step(w, around));
  // Taken away between frames, never while the bodies are being gone through.
  // The water round the player, a step a frame, drifting with the river they are at.
  useFrame(({ gl }, dt) => {
    river.at(playerState.x, playerState.z, drift);
    const wet = terrainRuntime.getSeaSurfaceYAtWorld(playerState.x, playerState.z) !== null;
    liveWater.update(gl, dt, playerState.x, playerState.z, wet ? drift.vx : 0, wet ? drift.vz : 0);
  });
  useFrame(() => { if (gone.size) { useLogStore.getState().removeLogs([...gone]); gone.clear(); } if (sunk.size) { sunk.forEach((id) => rafts.lost(id)); sunk.clear(); } });
  return null;
};
