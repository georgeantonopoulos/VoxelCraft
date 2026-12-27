import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { furnitureOf } from '@features/building/logic/pieces';
import { usePlayerInput } from '@features/player/usePlayerInput';
import { useLogStore } from '@/state/LogStore';
import { getUp, settle, useSitStore } from './sit';
import { isAsleep } from './sleep';

/** A sitter's eye over the seat (m). */
const EYE = 0.74;
/** Carried off further than this from the seat, one no longer sits on it (m). */
const FAR = 4.5;

/** Takes the eye down to the stool and back. Mounted after the Player, whose eye it moves. */
export const SitDirector: React.FC = () => {
  const { camera } = useThree();
  const input = usePlayerInput();
  const down = useRef(0);
  const at = useRef(new THREE.Vector3()), goal = useRef(new THREE.Vector3());

  // Another world is entered on one's feet.
  useEffect(() => {
    // For checks, in the built game too.
    (window as unknown as { __sit?: unknown }).__sit = { seat: () => useSitStore.getState().seat?.id ?? null, down: () => down.current };
    return () => useSitStore.setState({ seat: null });
  }, []);

  useFrame((_, dt) => {
    const { seat } = useSitStore.getState();
    if (!seat && down.current === 0) return;
    if (seat) {
      const now = useLogStore.getState().logs[seat.id], keys = input();
      goal.current.set(seat.position[0], seat.position[1] + (furnitureOf(seat.kind)?.height ?? 0) / 2 + EYE, seat.position[2]);
      if (now?.state !== 'placed' || keys.move.x || keys.move.z || keys.jump || isAsleep() || camera.position.distanceTo(goal.current) > FAR) getUp();
      // From one stool to the next one slides over.
      else if (down.current > 0) at.current.lerp(goal.current, 1 - Math.exp(-dt * 6));
      else at.current.copy(goal.current);
    }
    down.current = settle(down.current, !!seat, Math.min(dt, 0.1));
    camera.position.lerp(at.current, THREE.MathUtils.smootherstep(down.current, 0, 1));
  });
  return null;
};
