import { drawn } from '@core/render/drawn';
import { WATER_LEVEL } from '@/constants';
import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { useEnvironmentStore } from '@/state/EnvironmentStore';
import { useWeatherStore } from '@/state/WeatherStore';

/**
 * Falling snow: flakes in a box round the eye, each at home in the world (the
 * box wraps, the flakes do not come along), so that one walks through them.
 * They sway, drift with the wind and gather in clumps; all of it in the
 * shader. Of one brightness, as snow is: pale before dark trees, dark before a
 * bright sky. Solid to the picture like the bubbles under water (they tell where
 * they were a frame ago, or each draws a streak at night), and see-through by a
 * grain that changes every frame. None falls under a roof one stands under (`RainFX` looks up).
 */
const COUNT = 30000;
/** The box: across and high (m). */
const WIDE = 24, HIGH = 13;

const VERT = /* glsl */ `
  attribute vec4 aFlake; // where in the box, 0..1; w its own number
  uniform float uTime;
  uniform float uTimeLast;
  uniform vec3 uCam;
  uniform float uClear;
  uniform float uSnowfall;
  uniform float uPixel;
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  // How far a flake has come by then: with the wind, down, and swaying.
  vec3 wentBy(float time, float own, float falls) {
    float turn = own * 6.2831853;
    return vec3(0.92, 0.0, 0.38) * time * 0.55 - vec3(0.0, time * falls, 0.0)
      + vec3(sin(time * mix(0.7, 1.7, fract(own * 3.3)) + turn), 0.0, cos(time * mix(0.6, 1.5, fract(own * 9.1)) + turn * 3.0)) * 0.16;
  }
  void main() {
    vec3 box = vec3(${WIDE.toFixed(1)}, ${HIGH.toFixed(1)}, ${WIDE.toFixed(1)});
    float own = aFlake.w;
    // Big clumps come down faster than single crystals.
    float big = pow(fract(own * 17.31), 5.0);
    float falls = mix(0.75, 1.5, fract(own * 5.7)) + big * 0.5;
    vec3 went = wentBy(uTime, own, falls), at = mod(aFlake.xyz * box + went - uCam, box) - box * 0.5;
    vec3 base = uCam + at;
    vec3 toward = uCam - base;
    float away = length(toward);
    float flat_ = length(at.xz);
    // Smaller than a pixel: drawn one pixel wide and fainter instead.
    float real = mix(0.006, 0.012, fract(own * 11.7)) + big * 0.014, wide = max(real, away * uPixel * 0.75);
    vec3 look = toward / max(away, 0.001);
    vec3 side = normalize(vec3(look.z, 0.0, -look.x) + vec3(1e-4, 0.0, 0.0)), up = cross(look, side);
    csm_Position = base + (side * position.x + up * position.y) * wide * 2.0;
    csm_PositionLast = csm_Position - went + wentBy(uTimeLast, own, falls);
    csm_Normal = look;
    float shown = step(fract(own * 7.31), uSnowfall);
    float cleared = uClear * (1.0 - smoothstep(2.6, 3.6, flat_));
    vA = shown * (1.0 - cleared) * smoothstep(0.35, 1.1, away) * (1.0 - smoothstep(${(WIDE * 0.36).toFixed(2)}, ${(WIDE * 0.5).toFixed(2)}, flat_))
       * (1.0 - smoothstep(${(HIGH * 0.36).toFixed(2)}, ${(HIGH * 0.5).toFixed(2)}, abs(at.y))) * min(1.0, real / wide);
    vQ = position.xy * 2.0;
    vOwn = own;
    // None under the sea's level: they would fall on through the water.
    if (vA < 0.004 || csm_Position.y < ${WATER_LEVEL.toFixed(2)}) csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0);
  }
`;

const FRAG = /* glsl */ `
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  uniform vec3 uTint;
  void main() {
    // A ragged little heap of crystals, no disc.
    float a = atan(vQ.y, vQ.x + 1e-5), edge = 0.78 + 0.13 * sin(a * 3.0 + vOwn * 40.0) + 0.09 * sin(a * 5.0 - vOwn * 70.0);
    float k = (1.0 - smoothstep(edge * 0.35, edge, length(vQ))) * vA;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
    if (grain > k * 0.98 - 0.004) discard;
    csm_DiffuseColor = vec4(0.0, 0.0, 0.0, 1.0);
    csm_Emissive = uTint;
  }
`;

export const SnowFX: React.FC = () => {
  const { mesh, uniforms } = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry(), flakes = new Float32Array(COUNT * 4);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < flakes.length; i++) flakes[i] = Math.random();
    geo.setAttribute('aFlake', new THREE.InstancedBufferAttribute(flakes, 4));
    geo.instanceCount = COUNT;
    const own = {
      uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uCam: { value: new THREE.Vector3() }, uClear: { value: 0 },
      uSnowfall: { value: 0 }, uPixel: { value: 0.002 }, uTint: { value: new THREE.Color() },
    };
    const m = new THREE.Mesh(geo, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERT, fragmentShader: FRAG, uniforms: own, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.name = 'snowfall';
    return { mesh: m, uniforms: own };
  }, []);

  useFrame((state, delta) => {
    const { undergroundBlend: cave, underwaterBlend: wet } = useEnvironmentStore.getState(), falling = wet > 0.5 ? 0 : sharedUniforms.uSnowfall.value * (1 - THREE.MathUtils.smoothstep(cave, 0.2, 0.5));
    mesh.visible = falling > 0.01;
    // A light shower is still thick with flakes: what is rare in rain is plenty in snow.
    uniforms.uSnowfall.value = Math.sqrt(falling);
    uniforms.uCam.value.copy(state.camera.position);
    const lens = state.camera as THREE.PerspectiveCamera;
    uniforms.uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(lens.fov / 2))) / (state.size.height * state.viewport.dpr * drawn.share);
    const top = sharedUniforms.uSkyTop.value, low = sharedUniforms.uSkyBottom.value;
    uniforms.uTint.value.setRGB((top.r + low.r) * 0.5, (top.g + low.g) * 0.5, (top.b + low.b) * 0.5).multiplyScalar(1.9);
    uniforms.uClear.value += ((useWeatherStore.getState().sheltered ? 1 : 0) - uniforms.uClear.value) * Math.min(1, delta * 4);
  });

  return <primitive object={mesh} />;
};
