import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { createBladeGeometry } from '@core/items/ItemGeometry';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { WORKS } from '../logic/smithing';
import { sheetGeometry } from '@features/making/bell';
import { nuggetGeometry } from '../logic/nuggetGeometry';
import { smithing, smithingAt, tellItGlows, tellOfSmithing } from '../smithy';

/**
 * Copper in a campfire: two to four nuggets among the coals, going from brown to a
 * soft orange glow, then beaten flat on the stone in front of the player.
 * Always there, too small to see until it is wanted, so its shader is ready.
 */

const LUMP = new THREE.Vector3(0.05, 0.041, 0.044), STRAP = new THREE.Vector3(0.028, 0.0055, 0.085);
/** After so many blows three nuggets are one piece; four are one sheet, which is then folded up. */
const JOINED = 3, SHEETED = 5;
/** Three on their way to that. */
const PART = new THREE.Vector3(0.034, 0.0062, 0.088);
const made = (() => {
  let it: { shapes: THREE.BufferGeometry[]; blade: THREE.BufferGeometry; metal: THREE.Material & { uniforms: Record<string, THREE.IUniform> } } | null = null;
  return () => (it ??= {
    shapes: [nuggetGeometry(1.3), nuggetGeometry(4.1), nuggetGeometry(2.6), nuggetGeometry(5.7)],
    blade: createBladeGeometry(),
    metal: litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms() }) as never,
  });
})();

/** `stones`: angle and top of each stone of the ring, `ring` its radius. */
export const CopperInFire: React.FC<{ fire?: string; stones: { angle: number; top: number }[]; ring: number }> = ({ fire, stones, ring }) => {
  const group = useRef<THREE.Group>(null), lumps = useRef<(THREE.Mesh | null)[]>([]), blade = useRef<THREE.Mesh>(null), bell = useRef<THREE.Mesh>(null);
  const told = useRef(false), timer = useRef(0), out = useRef(0);
  const scratch = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => { if (fire) smithing.leave(fire); }, [fire]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const mine = !!fire && smithing.fire === fire;
    if (!mine) {
      g.scale.setScalar(1e-4);
      out.current = 0;
      if (!fire || told.current || (timer.current += delta) < 0.5) return;
      timer.current = 0;
      const m = useMaterialsStore.getState();
      if (m.copper < (m.hinges > 0 ? WORKS.blade.copper : WORKS.hinges.copper) || smithing.fire) return;
      if (g.getWorldPosition(scratch).distanceTo(state.camera.position) > 3.4) return;
      told.current = true;
      tellOfSmithing();
      return;
    }
    if (smithing.warm(Math.min(delta, 0.1))) tellItGlows();
    made().metal.uniforms.uHot.value = smithing.heat;
    // Among the coals until the first blow, then on the stone nearest to where it was laid.
    out.current = Math.min(1, out.current + (smithing.blows > 0 ? delta / 0.16 : 0));
    const near = stones.reduce((a, b) => (Math.cos(b.angle - smithing.side) > Math.cos(a.angle - smithing.side) ? b : a));
    const r = THREE.MathUtils.lerp(ring * 0.5, ring, out.current), { beaten } = smithing, many = smithing.work !== 'hinges', four = smithing.work === 'bell';
    g.scale.setScalar(1);
    g.position.set(Math.cos(near.angle) * r, THREE.MathUtils.lerp(0.075, near.top, out.current), Math.sin(near.angle) * r);
    g.rotation.y = -near.angle;
    // Three become one under the hammer: short and thick at first, then drawn out.
    const joined = smithing.work === 'blade' ? (smithing.blows - JOINED) / (WORKS.blade.blows - 1 - JOINED) : -1;
    const folded = four ? (smithing.blows - SHEETED) / (WORKS.bell.blows - 1 - SHEETED) : -1;
    if (bell.current) {
      // Mouth down on the stone, a wide low bowl that is drawn in and up.
      if (folded < 0) bell.current.scale.setScalar(1e-4);
      else bell.current.scale.set(1.35 - 0.35 * folded, 0.2 + 0.8 * folded, 1.7 - 0.7 * folded);
      bell.current.position.set(0, 0.092 * bell.current.scale.y, 0);
    }
    if (blade.current) {
      if (joined < 0) blade.current.scale.setScalar(1e-4); // never hidden: its shader is ready
      else blade.current.scale.set(0.95 - 0.1 * joined, 0.68 + 0.2 * joined, 2.6 - 1.4 * joined);
      blade.current.position.set(0.018, 0.014 + 0.007 * blade.current.scale.z, 0);
    }
    lumps.current.forEach((m, i) => {
      if (!m) return;
      m.visible = i < smithing.copper && joined < 0 && folded < 0;
      m.scale.lerpVectors(LUMP, many ? PART : STRAP, beaten);
      if (i >= 2) m.position.set(0, m.scale.y * 0.9 + 0.045 * (1 - beaten), (i === 2 ? 1 : -1) * THREE.MathUtils.lerp(four ? 0.042 : 0.02, 0.008, beaten)); // on top of the first two
      else m.position.set((i ? 1 : -1) * THREE.MathUtils.lerp(0.047, many ? 0.024 : 0.047, beaten), m.scale.y * 0.9, (i ? 0.012 : -0.01) * (1 - beaten));
      m.rotation.y = (i ? 0.5 : -0.7) * (1 - beaten) + (i >= 2 ? 0 : i ? 0.08 : -0.05);
    });
    g.getWorldPosition(smithingAt);
  });

  return (
    <group ref={group} scale={1e-4}>
      {made().shapes.map((shape, i) => <mesh key={i} ref={(m) => { lumps.current[i] = m; }} geometry={shape} material={made().metal} castShadow receiveShadow />)}
      <mesh ref={blade} geometry={made().blade} material={made().metal} rotation={[-Math.PI / 2, 0, 0.12]} scale={1e-4} castShadow receiveShadow />
      <mesh ref={bell} geometry={sheetGeometry()} material={made().metal} scale={1e-4} castShadow receiveShadow />
    </group>
  );
};
