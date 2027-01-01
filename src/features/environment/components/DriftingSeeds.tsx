import { drawn } from '@core/render/drawn';
import { WATER_LEVEL } from '@/constants';
import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { playerState } from '@core/player/PlayerState';
import { useEnvironmentStore } from '@/state/EnvironmentStore';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { GROUND_ATLAS_GLSL, groundAtlas } from '@features/terrain/logic/groundAtlas';
import { SHADE_GLSL, woodShade } from '@features/terrain/logic/woodShade';
import { AIRBORNE, seedsInAir } from '../logic/airborne';

/**
 * Seeds adrift on their tufts of hair: they go with the wind that runs through the grass, so one sees which way it carries what
 * animals smell. Made like the falling snow: at home in the world in a box that wraps round the eye, solid to the picture, and
 * they tell where they were a frame ago. They belong to the ground, not to the eye: each floats over the ground at its own place,
 * many under trees and few in the open, and who stands or flies high above the land has none about them.
 */
const COUNT = 700;
const WIDE = 26, HIGH = 5;

const VERT = /* glsl */ `
  attribute vec4 aSeedAt; // where in the box, 0..1; w its own number
  uniform float uTime;
  uniform float uTimeLast;
  uniform vec3 uCam;
  uniform float uShare;
  uniform float uPixel;
  uniform float uOpen; // how much of it there is away from trees
  ${GROUND_ATLAS_GLSL}
  ${SHADE_GLSL}
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  // How far it has come by then: with the wind, now faster now slower, bobbing, never far down.
  vec3 wentBy(float time, float own) {
    float turn = own * 6.2831853, pace = mix(0.8, 1.35, fract(own * 5.7));
    float along = time * pace + sin(time * 0.43 + turn) * 0.7 + sin(time * 1.1 + turn * 3.0) * 0.16;
    return vec3(0.924, 0.0, 0.382) * along
      + vec3(-0.382, 0.0, 0.924) * sin(time * 0.31 + turn * 2.0) * 0.45
      + vec3(0.0, sin(time * mix(0.5, 0.9, fract(own * 3.3)) + turn) * 0.28 + sin(time * 1.7 + turn * 5.0) * 0.05, 0.0);
  }
  void main() {
    float own = aSeedAt.w;
    vec3 box = vec3(${WIDE.toFixed(1)}, ${HIGH.toFixed(1)}, ${WIDE.toFixed(1)});
    vec3 went = wentBy(uTime, own), middle = vec3(uCam.x, ${(HIGH * 0.5).toFixed(2)}, uCam.z);
    vec3 at = mod(aSeedAt.xyz * box + went - middle, box) - box * 0.5;
    vec3 base = middle + at;
    // Over the ground there, blended between its texels, or they would hop from one to the next.
    vec2 c = base.xz - 0.5, f = fract(c);
    ivec2 i = ivec2(floor(c));
    float a0 = groundTexel(i).x, b0 = groundTexel(i + ivec2(1, 0)).x, a1 = groundTexel(i + ivec2(0, 1)).x, b1 = groundTexel(i + ivec2(1, 1)).x;
    float known = step(-900.0, min(min(a0, b0), min(a1, b1)));
    base.y += mix(mix(a0, b0, f.x), mix(a1, b1, f.x), f.y);
    float wood = mix(uOpen, 1.0, smoothstep(0.06, 0.45, shadeAt(base.xz).x));
    vec3 toward = uCam - base;
    float away = length(toward), flat_ = length(at.xz);
    float real = mix(0.018, 0.028, fract(own * 11.7)), wide = max(real, away * uPixel * 1.3);
    vec3 look = toward / max(away, 0.001);
    vec3 side = normalize(vec3(look.z, 0.0, -look.x) + vec3(1e-4, 0.0, 0.0)), up = cross(look, side);
    // It swings under its tuft.
    float lean = sin(uTime * mix(0.8, 1.6, fract(own * 9.1)) + own * 40.0) * 0.35;
    vec2 q = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * position.xy;
    csm_Position = base + (side * q.x + up * q.y) * wide * 2.0;
    csm_PositionLast = csm_Position - went + wentBy(uTimeLast, own);
    csm_Normal = look;
    vA = known * step(fract(own * 7.31), uShare * wood) * smoothstep(1.0, 2.4, away) * (1.0 - smoothstep(${(WIDE * 0.36).toFixed(2)}, ${(WIDE * 0.5).toFixed(2)}, flat_))
       * (1.0 - smoothstep(${(HIGH * 0.38).toFixed(2)}, ${(HIGH * 0.5).toFixed(2)}, abs(at.y))) * sqrt(min(1.0, real / wide));
    vQ = position.xy * 2.0;
    vOwn = own;
    if (vA < 0.004 || csm_Position.y < ${(WATER_LEVEL + 0.05).toFixed(2)}) csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0);
  }
`;

const FRAG = /* glsl */ `
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  uniform vec3 uTint;
  void main() {
    // A fan of fine hairs above, a thin stalk, and the seed at its foot.
    vec2 q = vQ - vec2(0.0, -0.05);
    float r = length(q), a = atan(q.x, q.y + 1e-5), open = 1.0 - smoothstep(1.35, 1.6, abs(a));
    float hairs = pow(0.5 + 0.5 * cos(a * 13.0 + vOwn * 9.0), 2.0) * 0.5 + 0.5;
    float tuft = open * hairs * (1.0 - smoothstep(0.7, 0.95, r)) * smoothstep(0.0, 0.25, r);
    float stalk = (1.0 - smoothstep(0.03, 0.09, abs(vQ.x))) * step(-0.8, vQ.y) * step(vQ.y, 0.0);
    float seed = 1.0 - smoothstep(0.08, 0.15, length((vQ - vec2(0.0, -0.8)) * vec2(1.6, 0.8)));
    float k = max(max(tuft, stalk * 0.8), seed) * vA;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
    if (grain > k * 0.98 - 0.004) discard;
    csm_DiffuseColor = vec4(0.0, 0.0, 0.0, 1.0);
    csm_Emissive = uTint * mix(1.0, 0.3, seed);
  }
`;

export const DriftingSeeds: React.FC = () => {
  const { mesh, uniforms } = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(COUNT * 4);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geo.setAttribute('aSeedAt', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = COUNT;
    const own = {
      uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uCam: { value: new THREE.Vector3() },
      uShare: { value: 0 }, uPixel: { value: 0.002 }, uOpen: { value: AIRBORNE.open },
      uGround: { value: groundAtlas.texture }, uShade: { value: woodShade.texture }, uTint: { value: new THREE.Color() },
    };
    const m = new THREE.Mesh(geo, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERT, fragmentShader: FRAG, uniforms: own, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.name = 'seeds';
    return { mesh: m, uniforms: own };
  }, []);
  const asked = useRef({ left: 0, biome: 'PLAINS' as ReturnType<typeof BiomeManager.getBiomeAt> });

  useFrame((state, delta) => {
    const now = asked.current, { undergroundBlend: cave, underwaterBlend: wet } = useEnvironmentStore.getState(), eye = state.camera.position;
    if ((now.left -= delta) < 0) { now.left = 0.5; now.biome = BiomeManager.getBiomeAt(eye.x, eye.z); }
    const wants = seedsInAir(now.biome, playerState.low, Math.max(sharedUniforms.uRain.value, sharedUniforms.uSnowfall.value), Math.max(cave, wet));
    uniforms.uShare.value += (wants - uniforms.uShare.value) * Math.min(1, delta / AIRBORNE.follows);
    mesh.visible = uniforms.uShare.value > 0.004;
    uniforms.uCam.value.copy(eye);
    uniforms.uOpen.value += ((playerState.low ? AIRBORNE.openLow : AIRBORNE.open) - uniforms.uOpen.value) * Math.min(1, delta / AIRBORNE.follows);
    const lens = state.camera as THREE.PerspectiveCamera;
    uniforms.uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(lens.fov / 2))) / (state.size.height * state.viewport.dpr * drawn.share);
    const top = sharedUniforms.uSkyTop.value, low = sharedUniforms.uSkyBottom.value;
    uniforms.uTint.value.setRGB((top.r + low.r) * 0.5, (top.g + low.g) * 0.5, (top.b + low.b) * 0.5).multiplyScalar(0.9 + 1.5 * THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.05, 0.3)); // (the eye opens at dusk: as bright as by day they are stars)
  });

  return <primitive object={mesh} />;
};
