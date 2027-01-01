import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { BallCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { playerState } from '@core/player/PlayerState';
import { inView } from '@features/grove/journal';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { tellOnce } from '@features/making/atHand';
import { withState } from '@features/kiln/kilnShape';
import { GEODE, floorAt, geodes, useGeodes, type LyingGeode } from './geodes';
import { geodeHalf } from './geodeShape';
import { geodeMaterial } from './geodeLook';

/** Geodes as they lie in the caves, whole or in their two halves. */

/** Drawn within this (m). */
const SEEN = 38;
const halves = (() => { let made: Record<1 | -1, THREE.BufferGeometry> | null = null; return () => (made ??= { 1: geodeHalf(1), [-1]: geodeHalf(-1) } as Record<1 | -1, THREE.BufferGeometry>); })();

/** How far over a half lies, 0 whole .. 1, `t` seconds after the last blow: it falls, and rocks a little on its round back. */
export const fallen = (t: number): number => {
  const k = t / GEODE.falls;
  if (k <= 0) return 0;
  return k < 1 ? k * k * (1.9 - 0.9 * k) : 1 - 0.075 * Math.sin((k - 1) * 7.5) * Math.exp(-(k - 1) * 2.6);
};

const Half: React.FC<{ side: 1 | -1; geode: LyingGeode; /** How much lower the ground is where it comes to lie. */ drop: number }> = ({ side, geode: g, drop }) => {
  const { geometry, state } = useMemo(() => withState(halves()[side]), [side]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => { state.set([g.own, g.hit / GEODE.blows, g.light, 0]); state.needsUpdate = true; }, [state, g]);
  const ref = useRef<THREE.Mesh>(null), at = useRef([-1, 0]);
  useFrame(() => {
    const k = g.openAt === null ? 0 : fallen((sharedUniforms.uTime.value as number) - g.openAt);
    if (!ref.current || (k === at.current[0] && drop === at.current[1])) return;
    at.current = [k, drop];
    // It rolls on its back: as far to the side as the turn unrolls of it.
    ref.current.rotation.z = -side * GEODE.turns * k;
    ref.current.position.set(side * GEODE.turns * k * 0.86 + side * 0.04 * k, (-drop / g.size - 0.07) * k, 0);
  });
  return <mesh ref={ref} geometry={geometry} material={geodeMaterial()} castShadow receiveShadow />;
};

const look = new THREE.Vector3(), place3 = new THREE.Vector3();
/** No rock between: it lies in this cave, not in the next. */
const inSight = (eye: THREE.Vector3, at: THREE.Vector3, size: number): boolean => {
  const way = at.distanceTo(eye) - size;
  for (let s = 0.3; s < way; s += 0.3) { const k = s / (way + size); if (terrainRuntime.isSolidAtWorld(eye.x + (at.x - eye.x) * k, eye.y + (at.y - eye.y) * k, eye.z + (at.z - eye.z) * k)) return false; }
  return true;
};

/** It lies a little way in the ground. */
const SUNK = 0.8;
const One: React.FC<{ geode: LyingGeode }> = ({ geode: g }) => {
  const group = useRef<THREE.Group>(null), open = g.openAt !== null, data = useMemo(() => ({ type: 'geode', id: g.id }), [g.id]);
  // Its halves are solid once they lie there and nobody stands where they came down.
  const [lain, setLain] = useState(false);
  useFrame(({ camera }) => {
    if (open && !lain && (sharedUniforms.uTime.value as number) - g.openAt! > GEODE.falls) {
      const clear = ([1, -1] as const).every((side) => { const far = side * g.size * (GEODE.turns * 0.9 + 0.12); return Math.hypot(playerState.x - g.x - Math.cos(g.turn) * far, playerState.z - g.z + Math.sin(g.turn) * far) > g.size * 0.85 + 0.45 || Math.abs(playerState.y - g.y) > 2.5; });
      if (clear) setLain(true);
    }
    if (!group.current) return;
    const away = camera.position.distanceTo(group.current.position);
    group.current.visible = away < SEEN;
    if (away < 4 && !open && inView(camera.position, camera.getWorldDirection(look), place3.set(g.x, g.y + g.size, g.z), 4, 0.9) && inSight(camera.position, place3, g.size)) tellOnce('geode', 'A round stone with a rind like clay, and light for its size. Strike it');
  });
  const drops = useMemo(() => ([1, -1] as const).map((side) => {
    if (!open) return 0;
    const far = side * GEODE.turns * g.size * 0.9, y = floorAt(g.x + Math.cos(g.turn) * far, g.y, g.z - Math.sin(g.turn) * far, 0.8);
    return y === null ? 0 : Math.max(-0.3, Math.min(0.5, g.y - y));
  }), [open, g]);
  const place: [number, number, number] = [g.x, g.y + g.size * SUNK, g.z];
  return (
    <>
      <group ref={group} position={place} rotation={[0, g.turn, 0]} scale={g.size}>
        <Half side={1} geode={g} drop={drops[0]} /><Half side={-1} geode={g} drop={drops[1]} />
      </group>
      {(!open || lain) && <RigidBody key={open ? 'open' : 'whole'} type="fixed" colliders={false} position={place} rotation={[0, g.turn, 0]} userData={data}>
        {open ? ([1, -1] as const).map((side, i) => (
          <CylinderCollider key={side} args={[g.size * 0.24, g.size * 0.78]} position={[side * g.size * (GEODE.turns * 0.9 + 0.12), -drops[i] - g.size * 0.38, 0]} rotation={[0, 0, side * (GEODE.turns - Math.PI / 2)]} />
        )) : <BallCollider args={[g.size * 0.92]} />}
      </RigidBody>}
    </>
  );
};

export const Geodes: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useGeodes((s) => s.list);
  useEffect(() => geodes.bind(seed, worldType), [seed, worldType]);
  return <>{list.map((g) => <One key={g.id} geode={g} />)}</>;
};

const SAMPLE: LyingGeode = { id: 'sample', x: 0, y: 0, z: 0, size: 0.4, turn: 0, own: 0.3, light: 1, hit: 1, openAt: null };
/** For the warm-up. */
export const GeodeSample: React.FC = () => <group scale={0.4}><Half side={1} geode={SAMPLE} drop={0} /></group>;
