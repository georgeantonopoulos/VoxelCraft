import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { nuggetGeometry } from '../logic/nuggetGeometry';

/**
 * A nugget knocked out of the rock: it springs from the face towards the
 * player, hangs there just long enough to be seen, and drops into the pouch
 * at the lower right of the view. Always there, too small to see until it is
 * wanted, so its shader is ready.
 */

export interface NuggetOut { at: THREE.Vector3; dir: THREE.Vector3 }
export const showNugget = (detail: NuggetOut): void => { window.dispatchEvent(new CustomEvent('vc-copper-nugget', { detail })); };

/** Two blows can each knock one out before the first is home. */
const POOL = 3;
const SIZE = new THREE.Vector3(0.044, 0.035, 0.038);
/** Seconds out of the rock, and from there into the pouch. */
const OUT = 0.5, HOME = 0.42;
const POUCH = new THREE.Vector3(0.28, -0.62, -0.6);

interface Flight { age: number; from: THREE.Vector3; mid: THREE.Vector3 }

export const NuggetFlight: React.FC = () => {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const flights = useMemo<Flight[]>(() => Array.from({ length: POOL }, () => ({ age: Infinity, from: new THREE.Vector3(), mid: new THREE.Vector3() })), []);
  const made = useMemo(() => ({
    shapes: [nuggetGeometry(1.3), nuggetGeometry(4.1), nuggetGeometry(2.6)],
    metal: litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms() }),
    to: new THREE.Vector3(),
  }), []);
  useEffect(() => () => { made.shapes.forEach((s) => s.dispose()); made.metal.dispose(); }, [made]);

  useEffect(() => {
    const on = (e: Event) => {
      const { at, dir } = (e as CustomEvent<NuggetOut>).detail;
      const f = flights.reduce((a, b) => (b.age > a.age ? b : a)); // the one longest home
      f.age = 0;
      f.from.copy(at);
      f.mid.copy(at).addScaledVector(dir, 0.45);
      f.mid.y += 0.12;
    };
    window.addEventListener('vc-copper-nugget', on);
    return () => window.removeEventListener('vc-copper-nugget', on);
  }, [flights]);

  useFrame(({ camera }, delta) => {
    flights.forEach((f, i) => {
      const m = meshes.current[i];
      if (!m || f.age === Infinity) return;
      f.age += Math.min(delta, 0.05);
      if (f.age >= OUT + HOME) { f.age = Infinity; m.scale.setScalar(1e-4); return; }
      m.scale.copy(SIZE);
      m.rotation.set(f.age * 5 + i, f.age * 7, i);
      const u = Math.min(1, f.age / OUT), out = 1 - (1 - u) ** 3;
      m.position.lerpVectors(f.from, f.mid, out);
      if (f.age > OUT) {
        const t = (f.age - OUT) / HOME;
        made.to.copy(POUCH).applyMatrix4(camera.matrixWorld);
        m.position.lerpVectors(f.mid, made.to, t * t * (3 - 2 * t));
      }
    });
  });

  return <>{flights.map((_, i) => <mesh key={i} ref={(m) => { meshes.current[i] = m; }} geometry={made.shapes[i]} material={made.metal} scale={1e-4} frustumCulled={false} />)}</>;
};
