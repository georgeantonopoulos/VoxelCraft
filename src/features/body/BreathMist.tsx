import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { shaderMaterial } from '@core/render/materials';
import { spriteCloud } from '@core/render/sprites';

/** One's own breath in cold air: a few soft puffs that leave the mouth, open up and are gone. */
const PUFFS = 24, EACH = 4, LASTS = 1.9;

const VERTEX = /* glsl */ `
  attribute vec4 aFrom; // where it left, w: when
  attribute vec4 aPush; // the push it left with (m/s), w: how thick
  uniform float uTime;
  uniform float uViewScale;
  varying float vA;
  void main() {
    float k = clamp((uTime - aFrom.w) / ${LASTS.toFixed(1)}, 0.0, 1.0), age = k * ${LASTS.toFixed(1)};
    vec3 at = aFrom.xyz + aPush.xyz * (1.0 - exp(-2.4 * age)) / 2.4 + vec3(0.0, 0.05 * age * age, 0.0);
    vec4 mv = modelViewMatrix * vec4(at, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.05 + 0.34 * sqrt(k)) * uViewScale / max(-mv.z, 0.1);
    vA = uTime < aFrom.w || k >= 1.0 ? 0.0 : aPush.w * smoothstep(0.0, 0.12, k) * (1.0 - k) * (1.0 - k);
  }
`;
const FRAGMENT = /* glsl */ `
  uniform float uLight;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-d * d * 2.2) * (1.0 - smoothstep(0.55, 1.0, d)) * vA;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vec3(0.86, 0.9, 0.94) * uLight, a);
  }
`;

let wanted = 0;
/** Breathes out once; `thick` 0..1. */
export const puff = (thick: number): void => { wanted = thick; };

export const BreathMist: React.FC = () => {
  const { cloud, material, from, push } = useMemo(() => {
    const material = shaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { uTime: sharedUniforms.uTime, uViewScale: { value: 800 }, uLight: { value: 1 } }, transparent: true, depthWrite: false,
    });
    const cloud = spriteCloud({ position: new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3), aFrom: new THREE.BufferAttribute(new Float32Array(PUFFS * 4).fill(-99), 4), aPush: new THREE.BufferAttribute(new Float32Array(PUFFS * 4), 4) }, material);
    return { cloud, material, from: cloud.geometry.getAttribute('aFrom') as THREE.BufferAttribute, push: cloud.geometry.getAttribute('aPush') as THREE.BufferAttribute };
  }, []);
  useEffect(() => () => { cloud.geometry.dispose(); material.dispose(); }, [cloud, material]);
  const work = useMemo(() => ({ next: 0, at: new THREE.Vector3(), go: new THREE.Vector3() }), []);

  useFrame(({ camera, size, gl }) => {
    const u = material.uniforms, fog = sharedUniforms.uFogColor.value as THREE.Color;
    u.uViewScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov) / 2));
    u.uLight.value = THREE.MathUtils.clamp((fog.r * 0.2126 + fog.g * 0.7152 + fog.b * 0.0722) * 1.5, 0.05, 1);
    if (wanted <= 0) return;
    const now = sharedUniforms.uTime.value as number;
    for (let i = 0; i < EACH; i++) {
      // Below the middle of the view, where a mouth would be.
      work.at.set((Math.random() - 0.5) * 0.05, -0.2, -0.32).applyQuaternion(camera.quaternion).add(camera.position);
      work.go.set((Math.random() - 0.5) * 0.25, -0.02 + Math.random() * 0.16, -0.75 - Math.random() * 0.35).applyQuaternion(camera.quaternion);
      from.setXYZW(work.next, work.at.x, work.at.y, work.at.z, now + i * 0.11);
      push.setXYZW(work.next, work.go.x, work.go.y, work.go.z, 0.16 * wanted);
      work.next = (work.next + 1) % PUFFS;
    }
    from.needsUpdate = push.needsUpdate = true;
    wanted = 0;
  });
  return <primitive object={cloud} />;
};
