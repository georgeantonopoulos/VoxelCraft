import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { playerState } from '@core/player/PlayerState';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { TreeGeometryFactory } from '../logic/TreeGeometryFactory';
import { shedSnow } from '../logic/snowShed';
import { amongLeaves, leavesRound } from '../logic/foliage';

const treesOf = (cx: number, cz: number) => chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
const crownOf = (type: number, variant: number) => TreeGeometryFactory.crown(type, variant);
/** Debug: `__brush.hold = [x, y, z, stir]` puts a body among the leaves to look at from outside; `at(x, y, z)` how thick they are there. */
const debug = { hold: null as [number, number, number, number] | null, at: (x: number, y: number, z: number) => leavesRound(x, y - FEET, y + HEAD, z, treesOf, crownOf), now: amongLeaves };
/** Metres between rustles, and between leaves that come loose. */
const RUSTLE = 0.75, LOOSE = 6;
/** From the middle of the body to the feet and to over the head. */
const FEET = 0.7, HEAD = 1.0;

/**
 * Leaves and twigs give way to the player and shiver as they pass (treeMaterials.ts bends
 * them round `uBrush`); in thick leaves the walk is a little slower and it rustles.
 * Mounted once per world.
 */
export const BrushDirector: React.FC = () => {
  const s = useRef({ x: 0, y: 0, z: 0, ready: false, shiver: 0, rustle: 0, loose: LOOSE / 2, look: 0, thick: 0 });
  useEffect(() => { (window as unknown as { __brush: typeof debug }).__brush = debug; }, []);
  useEffect(() => () => {
    amongLeaves.thick = 0;
    sharedUniforms.uBrush.value.set(0, -9999, 0, 0); sharedUniforms.uBrushLast.value.set(0, -9999, 0, 0);
  }, []);
  useFrame((_state, delta) => {
    const a = s.current, dt = Math.min(Math.max(delta, 1e-4), 0.1), { x, y, z } = playerState;
    const moved = Math.hypot(x - a.x, y - a.y, z - a.z), jumped = !a.ready || moved > 3;
    if (jumped) sharedUniforms.uBrushLast.value.set(x, y, z, 0); else sharedUniforms.uBrushLast.value.copy(sharedUniforms.uBrush.value);
    const speed = jumped ? 0 : moved / dt;
    a.x = x; a.y = y; a.z = z; a.ready = true;
    // Where the leaves are is asked a few times a second.
    a.look -= dt;
    if (a.look < 0 || jumped) { a.look = 0.09; a.thick = leavesRound(x, y - FEET, y + HEAD, z, treesOf, crownOf); }
    amongLeaves.thick += (a.thick - amongLeaves.thick) * (1 - Math.exp(-dt * 9));
    // Set going by the pace, and a good second to die down.
    const wanted = Math.min(1, speed / 5);
    a.shiver += (wanted - a.shiver) * (1 - Math.exp(-dt * (wanted > a.shiver ? 10 : 1.7)));
    sharedUniforms.uBrush.value.set(x, y, z, a.shiver);
    if (debug.hold) sharedUniforms.uBrush.value.set(...debug.hold);

    if (jumped || amongLeaves.thick < 0.08) return;
    const through = moved * (0.4 + 0.6 * amongLeaves.thick);
    a.rustle += through; a.loose += through;
    if (a.rustle > RUSTLE) {
      a.rustle = 0;
      window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'leaves', loudness: (0.3 + 0.7 * amongLeaves.thick) * Math.min(1, 0.25 + speed / 6) } }));
    }
    if (a.loose > LOOSE) {
      a.loose = Math.random() * LOOSE * 0.5;
      emitImpact({ position: new THREE.Vector3(x + (Math.random() - 0.5), y + 0.6, z + (Math.random() - 0.5)), direction: new THREE.Vector3(0, -1, 0), kind: 'leaf', color: '#5d7a3a', strength: 0.4, floorY: y - 0.85 });
      shedSnow(x, y + 1.4, z, y - 0.85, 0.8, 2);
    }
  });
  return null;
};
