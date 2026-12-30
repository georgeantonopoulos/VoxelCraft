import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { ItemType } from '@/types';
import { useCraftingStore } from '@/state/CraftingStore';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { isSketchbookOpen } from '@/state/SketchbookStore';
import { drawnMap } from '@features/map/drawnMap';
import { tellOnce } from '@features/making/atHand';
import { isAsleep } from '@features/rest/sleep';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { WorldType } from '@features/terrain/logic/BiomeManager';
import { GLASS, Sightline, glass, lensOf, lifted, lower, powerAt, useGlass } from './spyglass';

const eye = new THREE.Vector3(), dir = new THREE.Vector3();
const height = (x: number, z: number): number => columnInfo(x, z).height;

/** Lifts the glass to the eye and takes it down; what it rests on goes onto the map. Mounted after the Player, whose eye it looks through. */
export const SpyglassDirector: React.FC<{ worldType: WorldType }> = ({ worldType }) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const { world, rapier } = useRapier();
  const look = useRef<{ line: Sightline; held: number; drawn: boolean } | null>(null);

  useEffect(() => {
    const fov = camera.fov;
    return () => {
      Object.assign(glass, { raised: 0, power: 1 });
      lower();
      camera.fov = fov;
      camera.updateProjectionMatrix();
    };
  }, [camera]);
  const bare = useRef(0);

  useFrame((_, delta) => {
    const { up } = useGlass.getState();
    if (!up && glass.raised === 0) return;
    if (up) {
      const pack = useInventoryStore.getState(), p = camera.position;
      if (pack.inventorySlots[pack.selectedSlotIndex] !== ItemType.SPYGLASS || useLogStore.getState().carried.length || useCraftingStore.getState().isOpen
        || isSketchbookOpen() || isAsleep() || terrainRuntime.depthOfEye(p.x, p.y, p.z) > 0) lower();
    }
    if (glass.raised === 0) bare.current = camera.fov;
    glass.raised = lifted(glass.raised, useGlass.getState().up, Math.min(delta, 0.05));
    const power = powerAt(glass.raised);
    if (power !== glass.power) {
      glass.power = power;
      camera.fov = lensOf(bare.current, power);
      camera.updateProjectionMatrix();
    }
    if (glass.raised < 1 || worldType === WorldType.SKY_ISLANDS) { look.current = null; return; }

    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);
    const l = look.current;
    if (!l || l.line.dir.x * dir.x + l.line.dir.y * dir.y + l.line.dir.z * dir.z < GLASS.still) {
      look.current = { line: new Sightline(eye.clone(), dir.clone()), held: 0, drawn: false };
      return;
    }
    l.held += delta;
    l.line.step(height);
    if (l.drawn || !l.line.done || l.held < GLASS.rest) return;
    l.drawn = true;
    const at = l.line.at;
    if (!at) return;
    // A trunk or a wall close by is in the way of the land behind it.
    const hit = world.castRay(new rapier.Ray(eye, dir), Math.min(60, at.far - 4), true, undefined, undefined, undefined, undefined, (c) => {
      const type = (c.parent()?.userData as { type?: string } | undefined)?.type;
      return !!type && type !== 'player';
    });
    if (!hit && drawnMap.glimpse(at.x, at.z, GLASS.round)) tellOnce('glass-map', 'Land you rest the glass on is drawn onto your map');
  });
  return null;
};
