import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useEnvironmentStore } from '@/state/EnvironmentStore';
import { WATER_LEVEL } from '@/constants';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { litMaterial } from '@core/render/materials';

/**
 * Air under water: what the swimmer breathes out, a handful of bubbles every few
 * seconds, and the cloud of them a dive takes down. Each leaves with a push that
 * the water soon stops, then climbs at the pace of its size, winding as it goes.
 * They are solid to the picture (they tell where they were a frame ago, or one
 * bubble leaves a string of ghosts) and see-through by a grain that changes every frame.
 */
const MAX = 256;
/** Seconds between breaths, bubbles in one, and how long one is let out (s). */
const BREATH = { every: [3.6, 5.2], count: [9, 16], out: 0.9 } as const;
/** Fastest a dive is taken for (m/s), and bubbles for each m/s of it. */
const DIVE = { from: 2, per: 11, most: 110 };

const VERTEX = /* glsl */ `
  attribute vec4 aFrom;  // where it left, w: when
  attribute vec4 aPush;  // the push it left with (m/s), w: its radius (m)
  uniform float uTime;
  uniform float uTimeLast;
  uniform float uTop;
  varying vec3 vOut;
  varying vec3 vAt;

  vec3 placeAt(float age) {
    float own = fract(aFrom.w * 7.31 + aPush.x * 13.7) * 6.283, slowed = (1.0 - exp(-3.5 * age)) / 3.5;
    float climb = 0.2 + 22.0 * aPush.w, turn = age * (7.0 - 250.0 * aPush.w) + own, wide = (0.004 + 1.6 * aPush.w) * (1.0 - exp(-2.0 * age));
    return aFrom.xyz + aPush.xyz * slowed + vec3(cos(turn) * wide, climb * age, sin(turn * 0.83) * wide);
  }
  void main() {
    float age = uTime - aFrom.w, before = max(uTimeLast - aFrom.w, 0.0);
    vec3 at = placeAt(max(age, 0.0));
    float left = uTop - at.y;
    if (age < 0.0 || age > 14.0 || left < aPush.w || aPush.w <= 0.0) {
      csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0);
    } else {
      // The larger, the flatter; and never quite still.
      float flat1 = clamp(aPush.w * 60.0, 0.0, 0.42), shiver = sin(age * 23.0 + aFrom.w * 50.0) * 0.4 * flat1;
      vec3 shape = position * aPush.w * smoothstep(0.0, 0.12, age) * vec3(1.0 + flat1 * 0.5 + shiver * 0.3, 1.0 - flat1, 1.0 + flat1 * 0.5 - shiver * 0.3);
      csm_Position = at + shape;
      csm_PositionLast = placeAt(before) + shape;
    }
    vOut = normalize(position); vAt = csm_Position;
    csm_Normal = vOut;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uSkyTop;
  varying vec3 vOut;
  varying vec3 vAt;
  void main() {
    vec3 n = normalize(vOut);
    float facing = abs(dot(n, normalize(cameraPosition - vAt)));
    // Through its middle you see the water behind; its rim mirrors the light from above.
    float solid = mix(0.95, 0.14, smoothstep(0.25, 0.8, facing));
    float light = smoothstep(0.55, 0.9, n.y);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
    if (grain > max(solid, light)) discard;
    csm_DiffuseColor = vec4(vec3(0.35), 1.0);
    csm_Emissive = uSkyTop * (0.12 + 0.5 * smoothstep(-0.2, 0.9, n.y) + 0.9 * light);
  }
`;

const between = (a: number, b: number): number => a + (b - a) * Math.random();

export const BubbleSystem: React.FC = () => {
  const { mesh, from, push } = useMemo(() => {
    const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.IcosahedronGeometry(1, 2) as unknown as THREE.InstancedBufferGeometry);
    const from = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), push = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    geometry.setAttribute('aFrom', from); geometry.setAttribute('aPush', push);
    geometry.instanceCount = MAX;
    const material = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, roughness: 0.15, metalness: 0,
      uniforms: { uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uSkyTop: sharedUniforms.uSkyTop, uTop: { value: WATER_LEVEL } },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, from, push };
  }, []);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }, [mesh]);

  const state = useRef({ next: 0, breath: 0, wet: false, y: 0, spot: new THREE.Vector3(), turn: new THREE.Vector3() });
  useFrame(({ camera }, delta) => {
    const s = state.current, now = sharedUniforms.uTime.value as number, wet = useEnvironmentStore.getState().isUnderwater;
    const falling = (s.y - camera.position.y) / Math.max(delta, 0.001);
    s.y = camera.position.y;
    /** `at` and `speed` as the eye sees them: right, up, back. */
    const let1 = (at: [number, number, number], speed: [number, number, number], size: number, when: number): void => {
      s.spot.set(...at).applyQuaternion(camera.quaternion).add(camera.position);
      s.turn.set(...speed).applyQuaternion(camera.quaternion);
      from.setXYZW(s.next, s.spot.x, s.spot.y, s.spot.z, when);
      push.setXYZW(s.next, s.turn.x, s.turn.y, s.turn.z, size);
      s.next = (s.next + 1) % MAX;
    };
    let n = 0;
    if (wet && !s.wet) {
      if (falling > DIVE.from) for (n = Math.min(DIVE.most, Math.round(falling * DIVE.per)); n > 0; n--) {
        let1([between(-0.7, 0.7), between(-0.5, 0.3), between(-1.1, -0.35)], [between(-0.5, 0.5), between(-1.5, 0.2), between(-0.5, 0.3)], 0.0015 + 0.006 * Math.random() ** 3, now + Math.random() * 0.15);
      }
      s.breath = now + 1.6;
      from.needsUpdate = push.needsUpdate = true;
    } else if (wet && now > s.breath) {
      s.breath = now + between(...BREATH.every);
      // Out of both corners of the mouth, so they climb beside the view and not through its middle.
      for (n = Math.round(between(...BREATH.count)); n > 0; n--) {
        const side = Math.random() < 0.5 ? -1 : 1;
        let1([side * between(0.05, 0.1), -0.17, -0.2], [side * between(0.25, 0.7), between(-0.25, 0.1), between(-0.9, -0.3)], 0.0012 + 0.0055 * Math.random() ** 2, now + Math.random() * BREATH.out);
      }
      from.needsUpdate = push.needsUpdate = true;
    }
    s.wet = wet;
  });
  return <primitive object={mesh} />;
};
