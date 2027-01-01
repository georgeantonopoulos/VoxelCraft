import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import { litMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { setBurn, updateBurns } from '@core/graphics/burns';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { Coals, FireAir, flickerAt } from '@features/interaction/components/Campfire';
import { FireSound } from '@features/interaction/components/FireSound';
import { TorchFlame } from '@features/interaction/components/TorchFlame';
import { KILN_SHADER } from './kilnShader';
import { MOUTH, PAN, panGeometry, wallGeometry, withState } from './kilnShape';
import { KILN_RADIUS, ROUND_TOP, alight, closed } from './kiln';
import { kilns, useKilns, type Kiln } from './kilns';

/** Kilns as they stand in the world: clay, coals, flames, smoke, light, and what lies in the pan. */

const material = (() => {
  let m: THREE.Material | null = null;
  return () => (m ??= litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, vertexShader: KILN_SHADER.vertex, fragmentShader: KILN_SHADER.fragment,
    uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uTime: sharedUniforms.uTime }, metalness: 0,
  }) as THREE.Material);
})();

/** Heat, fire, melted, damp, and whether metal lies in the pan. */
type Look = readonly [number, number, number, number, number?];

/** Clay and pan. `look` is asked every frame, and so is `full`: whether anything lies in the pan. */
export const KilnBody: React.FC<{ rounds: number; look: () => Look; full: () => boolean }> = ({ rounds, look, full }) => {
  const wall = useMemo(() => withState(wallGeometry(rounds)), [rounds]);
  const pan = useMemo(() => withState(panGeometry()), []);
  const inPan = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const [heat, fire, melted, damp, metal = 0] = look();
    for (const { state } of [wall, pan]) {
      const now = [heat, fire, melted, state === pan.state ? metal : damp];
      if (now.every((v, i) => Math.abs(state.array[i] - v) < 0.004)) continue;
      state.set(now);
      state.needsUpdate = true;
    }
    if (inPan.current) inPan.current.visible = full();
  });
  return (
    <>
      <mesh geometry={wall.geometry} material={material()} castShadow receiveShadow />
      <mesh ref={inPan} geometry={pan.geometry} material={material()} position={[0, PAN.y, PAN.z]} receiveShadow />
    </>
  );
};

/** While the wall is open the flames stand over its rim. Closed, they lick about inside. */
const OPEN = [{ at: [0, 0.1, 0], w: 0.62, h: 1.18 }, { at: [0.12, 0.07, 0.06], w: 0.46, h: 0.85 }, { at: [-0.13, 0.07, -0.04], w: 0.44, h: 0.76 }] as const;
const CLOSED = [{ at: [0.02, 0.08, 0.02], w: 0.42, h: 0.46 }, { at: [-0.13, 0.07, 0.16], w: 0.26, h: 0.34 }, { at: [0.15, 0.07, 0.1], w: 0.28, h: 0.38 }] as const;
/** Seconds until fresh clay has dried. */
const DRIES = 50;

const One: React.FC<{ kiln: Kiln }> = ({ kiln }) => {
  const { state: s, at, id } = kiln, shut = closed(s);
  const light = useRef<VirtualPointLight>(null), slow = useRef(1);
  const [burns, setBurns] = useState(alight(s)), [roars, setRoars] = useState(false);
  const look = useMemo(() => (): Look => [s.heat, alight(s) ? 1 : 0.12, s.glass > 0 || s.bronze > 0 ? 1 : s.melt, Math.max(0, 1 - kiln.fresh / DRIES), s.ore > 0 || s.bronze > 0 ? 1 : 0], [s, kiln]);
  const full = useMemo(() => () => s.sand + s.glass + s.ore + s.bronze > 0, [s]);
  useEffect(() => { setBurn(id, new THREE.Vector4(at.x, at.y, at.z, 1.0)); return () => setBurn(id, null); }, [id, at]);
  useFrame(({ clock, camera }, delta) => {
    const on = alight(s), hard = on && shut && s.heat > 0.55;
    if (on !== burns) setBurns(on);
    if (hard !== roars) setRoars(hard);
    if (light.current) light.current.intensity = (on ? 0.4 * (1 + s.heat) : 0.2 * s.heat) * flickerAt(clock.elapsedTime);
    if ((slow.current += delta) > 0.5) { slow.current = 0; updateBurns(camera.position); }
  });
  const top = ROUND_TOP[s.built as 1 | 2 | 3], belly = Math.min(top, 0.72);
  const data = useMemo(() => ({ type: 'kiln', id }), [id]);
  return (
    <RigidBody type="fixed" colliders={false} position={at} rotation={[0, kiln.turn, 0]} userData={data} friction={0.9}>
      <CylinderCollider args={[belly / 2 + 0.1, KILN_RADIUS - 0.03]} position={[0, belly / 2 - 0.1, 0]} />
      {shut && <CylinderCollider args={[0.2, 0.46]} position={[0, 0.9, 0]} />}
      <KilnBody rounds={s.built} look={look} full={full} />
      <Coals low={!burns} />
      {burns && (shut ? CLOSED : OPEN).map((f, i) => <TorchFlame key={i} position={[f.at[0], f.at[1], f.at[2]]} width={f.w} height={f.h} phase={i * 5.17 + 2.3} />)}
      {roars && <TorchFlame position={[0, top - 0.03, 0]} width={0.2} height={0.34} phase={9.1} />}
      {burns && <group position={[0, shut ? 0.75 : 0, 0]}><FireAir /></group>}
      {burns && <FireSound />}
      <PooledPointLight ref={light} position={shut ? [0, MOUTH.spring + 0.22, KILN_RADIUS + 0.45] : [0, 0.7, 0]} color="#ffa040" intensity={0} distance={9} decay={2} />
    </RigidBody>
  );
};

const STILL = (): Look => [0.4, 1, 0.3, 0.2], YES = (): boolean => true, NO = (): boolean => false;
/** One of each shape, for the warm-up. */
export const KilnSample: React.FC = () => <>{[1, 2, 3].map((r) => <KilnBody key={r} rounds={r} look={STILL} full={YES} />)}<Coals low /></>;

/** One that burns, for its picture. */
const BURNS = (): Look => [0.75, 1, 0, 0];
export const KilnSmall: React.FC = () => <><KilnBody rounds={3} look={BURNS} full={NO} /><Coals /></>;

/** Keeps the world's kilns burning, and draws them. */
export const KilnLayer: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useKilns((s) => s.list);
  useEffect(() => kilns.bind(seed, worldType), [seed, worldType]);
  useFrame((_, delta) => kilns.step(Math.min(delta, 0.25)));
  // A new round of wall is a new body: whoever stands there is met by it as it is now.
  return <>{list.map((k) => <One key={`${k.id}-${k.state.built}`} kiln={k} />)}</>;
};
