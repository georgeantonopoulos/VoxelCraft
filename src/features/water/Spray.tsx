import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { litMaterial } from '@core/render/materials';
import type { ImpactOptions } from '@features/interaction/components/ImpactFX';
import { FALL, landings, MOST_SPRAY, splashOf, type SprayDrop } from './splash';

/**
 * Drops in the air. Each is drawn as the eye takes it in: drawn out along the way it flies by how far it gets in a
 * hundredth of a second, solid to the picture with a place of its own a frame ago (or it leaves a string of ghosts).
 */
const VERTEX = /* glsl */ `
  attribute vec4 aFrom;  // where it left, w: when
  attribute vec4 aPush;  // the speed it left with (m/s), w: its radius (m)
  uniform float uTime;
  uniform float uTimeLast;
  varying vec3 vOut;
  varying vec3 vAt;
  void main() {
    float age = uTime - aFrom.w, before = max(uTimeLast - aFrom.w, 0.0), whole = 2.0 * aPush.y / ${FALL.toFixed(2)};
    if (age < 0.0 || age > whole || aPush.w <= 0.0) {
      csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0);
      vOut = vec3(0.0, 1.0, 0.0);
    } else {
      vec3 at = aFrom.xyz + aPush.xyz * age - vec3(0.0, ${(FALL / 2).toFixed(3)} * age * age, 0.0);
      vec3 last = aFrom.xyz + aPush.xyz * before - vec3(0.0, ${(FALL / 2).toFixed(3)} * before * before, 0.0);
      vec3 going = aPush.xyz - vec3(0.0, ${FALL.toFixed(2)} * age, 0.0);
      float fast = length(going) + 0.001;
      vec3 way = going / fast;
      vec3 shape = position * aPush.w + way * dot(position, way) * fast * 0.0045;
      csm_Position = at + shape;
      csm_PositionLast = last + shape;
      vOut = normalize(position);
    }
    vAt = csm_Position;
    csm_Normal = vOut;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  varying vec3 vOut;
  varying vec3 vAt;
  void main() {
    vec3 n = normalize(vOut);
    vec3 eye = normalize(cameraPosition - vAt);
    // A drop is a lens that stands the world on its head: bright sky in its lower half, dark ground in its upper, and a
    // rim that mirrors.
    float rim = 1.0 - abs(dot(n, eye));
    float low = smoothstep(0.35, -0.5, n.y);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
    if (grain > 0.30 + 0.65 * max(rim * rim, low)) discard;
    csm_DiffuseColor = vec4(vec3(0.90, 0.93, 0.94), 1.0);
    csm_Emissive = mix(uSkyBottom, uSkyTop, 0.4) * (0.42 + 1.5 * low + 0.7 * rim * rim);
  }
`;

export const Spray: React.FC = () => {
  const { mesh, geometry, from, push, until } = useMemo(() => {
    const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.IcosahedronGeometry(1, 1) as unknown as THREE.InstancedBufferGeometry);
    const from = new THREE.InstancedBufferAttribute(new Float32Array(MOST_SPRAY * 4), 4), push = new THREE.InstancedBufferAttribute(new Float32Array(MOST_SPRAY * 4), 4);
    geometry.setAttribute('aFrom', from); geometry.setAttribute('aPush', push);
    const material = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, roughness: 0.12, metalness: 0,
      uniforms: { uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uSkyTop: sharedUniforms.uSkyTop, uSkyBottom: sharedUniforms.uSkyBottom },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, geometry, from, push, until: { is: 0 } };
  }, []);
  useEffect(() => {
    let next = 0;
    const splash = (e: Event): void => {
      const o = (e as CustomEvent<ImpactOptions>).detail;
      if (o?.kind !== 'water') return;
      throwUp(splashOf(o.position.x, o.position.y, o.position.z, o.strength ?? 1, sharedUniforms.uTime.value as number, o.direction), 14);
    };
    const spray = (e: Event): void => throwUp((e as CustomEvent<SprayDrop[]>).detail, 5);
    const throwUp = (drops: readonly SprayDrop[], ringing: number): void => {
      if (!drops.length) return;
      for (const d of drops) {
        from.setXYZW(next, d.x, d.y, d.z, d.at);
        push.setXYZW(next, d.vx, d.vy, d.vz, d.size);
        until.is = Math.max(until.is, d.at + (2 * d.vy) / FALL + 0.1);
        next = (next + 1) % MOST_SPRAY;
      }
      from.needsUpdate = push.needsUpdate = true;
      landings(drops, sharedUniforms.uTime.value as number, undefined, ringing);
    };
    window.addEventListener('vc-impact', splash);
    window.addEventListener('vc-spray', spray);
    return () => { window.removeEventListener('vc-spray', spray); window.removeEventListener('vc-impact', splash); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); };
  }, [mesh, from, push, until]);
  // With nothing in the air one drop is left, far below: its shader stays built.
  useFrame(() => { geometry.instanceCount = (sharedUniforms.uTime.value as number) < until.is ? MOST_SPRAY : 1; });
  return <primitive object={mesh} />;
};
