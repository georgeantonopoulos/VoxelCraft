import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { lastStood, playerState } from '@core/player/PlayerState';
import { groundAtlas } from '../logic/groundAtlas';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { swardWear } from '../logic/swardWear';
import { woodShade } from '../logic/woodShade';

const treesOf = (cx: number, cz: number) => chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;

/** The walker's own feet on the grass, the shade of the trees on it, and the passing of time over it. Mounted once per world. */
export const SwardWearDirector: React.FC = () => {
  const last = useRef<{ x: number; z: number; steps: number } | null>(null);
  useEffect(() => () => { swardWear.clear(); woodShade.clear(); }, []);

  useFrame((_s, delta) => {
    const dt = Math.min(delta, 0.1), { x, y, z } = playerState, was = last.current;
    swardWear.follow(x, z);
    const dx = was ? x - was.x : 0, dz = was ? z - was.z : 0, moved = Math.hypot(dx, dz), o = groundAtlas.at(x, z);
    const standing = was !== null && lastStood.steps !== was.steps;
    // On the grass itself: not in a cave under it, on a floor over it or in the air; a jump across the map is no walk.
    if (standing && moved > 0.004 && moved < 2 && o >= 0 && Math.abs(y - groundAtlas.data[o] - 0.9) < 0.6) {
      // One pass leaves a trail; walking it again and again makes a path. By the metre, not by the second.
      const flat = swardWear.at(x, z).trodden;
      swardWear.tread(x, z, dx, dz, 0.12, moved * (flat < 0.34 ? 1.1 : 0.12), 0.95);
    }
    last.current = { x, z, steps: lastStood.steps };
    swardWear.update(dt);
    woodShade.update(x, z, dt, treesOf);
  });
  return null;
};
