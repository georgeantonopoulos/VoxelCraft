import React, { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { forageMaterial } from '@features/making/forageShapes';
import { cordMaterial, cordOf, winding } from '@features/making/cord';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Bough, ForageMesh, barkMaterial } from '@features/making/MadeMeshes';
import { ITEM_DIMENSIONS, createStickGeometry } from '@core/items/ItemGeometry';
import { berriesShape, fishShape, mushroomShape } from './foodShapes';
import { rodTip } from './rodTip';

const once = <T,>(make: () => T): (() => T) => { let made: T | null = null; return () => (made ??= make()); };
const berries = once(berriesShape), fish = once(fishShape), mushroom = once(mushroomShape);

export const BerriesMesh: React.FC = () => <mesh geometry={berries()} material={forageMaterial('berries')} castShadow receiveShadow />;
export const FishMesh: React.FC<{ roast?: boolean }> = ({ roast }) => <mesh geometry={fish()} material={forageMaterial(roast ? 'roast' : 'fish')} castShadow receiveShadow />;

/** On a stick, as they came off the fire. */
export const SkewerMesh: React.FC = () => (
  <group>
    <group position={[0, -0.06, 0]}><Bough length={0.62} thick={0.42} /></group>
    {[0.02, 0.115, 0.205].map((y, i) => (
      <group key={y} position={[0, y, 0]} rotation={[i * 0.12 - 0.1, i * 2.2, i * 0.1 - 0.1]} scale={1.05 - i * 0.08}>
        <mesh geometry={mushroom()} material={forageMaterial('cooked')} position={[0, -0.045, 0]} castShadow receiveShadow />
      </group>
    ))}
  </group>
);
export const RoastMesh: React.FC = () => (
  <group>
    <group position={[0, -0.08, 0]}><Bough length={0.7} thick={0.42} /></group>
    {/* The stick goes in at the mouth and out before the tail. */}
    <group position={[0.004, 0.13, 0.004]} rotation={[0, 0, -Math.PI / 2 + 0.06]}><FishMesh roast /></group>
  </group>
);

/** Metres from the foot of the rod to its tip. */
export const ROD = 1.5;
const HAND = 0.45;
/** A young stem: thumb-thick in the hand, thin as a twig at the tip, a little bent. Its foot HAND below the middle of the hand. */
const pole = once(() => {
  const g = createStickGeometry(false).clone(), p = g.attributes.position as THREE.BufferAttribute, tall = ITEM_DIMENSIONS.stick.height;
  for (let i = 0; i < p.count; i++) { const u = p.getY(i) / tall + 0.5, w = 0.46 - 0.33 * u; p.setXYZ(i, p.getX(i) * w, u * ROD - HAND, p.getZ(i) * w); }
  g.computeVertexNormals();
  return g;
});
const wound = once(() => mergeGeometries([
  winding(0.0165, 0.02, 9, 0.0024), winding(0.0062, ROD - HAND - 0.03, 4, 0.0016),
  // Along the rod, a little slack.
  cordOf([[0.017, 0.06], [0.021, 0.3], [0.014, 0.55], [0.014, 0.8], [0.006, ROD - HAND - 0.02]].map(([x, y]) => new THREE.Vector3(x, y, 0.004)), 0.0013, 5),
])!);
const hangs = once(() => cordOf([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.002, -0.09, 0), new THREE.Vector3(0, -0.18, 0)], 0.0013, 5));
const at = new THREE.Vector3(), turn = new THREE.Quaternion();
/** Where the line leaves it is told to `FishingLine`; with the line in, the feather hangs from the tip. */
export const RodMesh: React.FC = () => {
  const tip = useRef<THREE.Group>(null), feather = useRef<THREE.Group>(null);
  useFrame(({ camera, clock }) => {
    const g = tip.current, f = feather.current;
    if (!g || !f) return;
    g.getWorldPosition(at);
    const inHand = at.distanceTo(camera.position) < 2.5;
    if (inHand) { rodTip.at.copy(camera.worldToLocal(at)); rodTip.seen = performance.now(); }
    f.visible = !(inHand && rodTip.out);
    // It hangs straight down however the rod is held.
    g.getWorldQuaternion(turn).invert();
    f.quaternion.copy(turn);
    f.rotateZ(Math.sin(clock.elapsedTime * 2.1) * 0.07);
  });
  return (
    <group position={[0, -ROD / 2 + HAND, 0]}>
      <mesh geometry={pole()} material={barkMaterial()} castShadow receiveShadow />
      <mesh geometry={wound()} material={cordMaterial()} castShadow receiveShadow />
      <group ref={tip} position={[0, ROD - HAND - 0.01, 0]}>
        <group ref={feather}>
          <mesh geometry={hangs()} material={cordMaterial()} castShadow />
          <group position={[0, -0.25, 0]} rotation={[0, 0.6, -Math.PI / 2]}><group rotation={[Math.PI / 2, 0, 0]}><ForageMesh kind="feather" scale={0.62} /></group></group>
        </group>
      </group>
    </group>
  );
};
