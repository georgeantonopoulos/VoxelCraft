import { drawn } from '@core/render/drawn';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_LEVEL } from '@/constants';
import { useEnvironmentStore } from '@/state/EnvironmentStore';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { litMaterial } from '@core/render/materials';
import { RiverCurrent } from '@features/terrain/logic/waterFlow';

/**
 * What hangs in the water when one's eyes are under it: specks of leaf and
 * silt that go with the current and sink a little, bright where the sun comes
 * down. A box of them round the eye that wraps, as the snow does (`SnowFX`),
 * and drawn like it: solid to the picture, seen through by a changing grain.
 */
const COUNT = 2600;
/** The box: across and high (m). */
const WIDE = 11, HIGH = 6;

const VERT = /* glsl */ `
  attribute vec4 aMote; // where in the box, 0..1; w its own number
  uniform float uTime;
  uniform float uTimeLast;
  uniform vec3 uCam;
  uniform vec3 uWent;
  uniform vec3 uWentLast;
  uniform float uPixel;
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  vec3 stray(float time, float own) {
    float turn = own * 6.2831853;
    return vec3(sin(time * mix(0.15, 0.5, fract(own * 3.3)) + turn), sin(time * mix(0.2, 0.45, fract(own * 6.7)) + turn * 5.0) * 0.6, cos(time * mix(0.15, 0.45, fract(own * 9.1)) + turn * 3.0)) * 0.14;
  }
  void main() {
    vec3 box = vec3(${WIDE.toFixed(1)}, ${HIGH.toFixed(1)}, ${WIDE.toFixed(1)});
    float own = aMote.w;
    vec3 went = uWent + stray(uTime, own), at = mod(aMote.xyz * box + went - uCam, box) - box * 0.5;
    vec3 base = uCam + at, toward = -at;
    float away = length(toward);
    // Smaller than a pixel: drawn one pixel wide and fainter instead.
    float real = mix(0.0012, 0.0032, fract(own * 11.7)) + pow(fract(own * 17.31), 9.0) * 0.006, wide = max(real, away * uPixel * 0.75);
    vec3 look = toward / max(away, 0.001);
    vec3 side = normalize(vec3(look.z, 0.0, -look.x) + vec3(1e-4, 0.0, 0.0)), up = cross(look, side);
    csm_Position = base + (side * position.x + up * position.y) * wide * 2.0;
    csm_PositionLast = csm_Position - went + uWentLast + stray(uTimeLast, own);
    csm_Normal = look;
    vA = smoothstep(0.25, 0.8, away) * (1.0 - smoothstep(${(WIDE * 0.34).toFixed(2)}, ${(WIDE * 0.5).toFixed(2)}, length(at.xz)))
       * (1.0 - smoothstep(${(HIGH * 0.34).toFixed(2)}, ${(HIGH * 0.5).toFixed(2)}, abs(at.y))) * min(1.0, real / wide);
    vQ = position.xy * 2.0;
    vOwn = own;
    if (vA < 0.01 || base.y > ${(WATER_LEVEL - 0.03).toFixed(2)}) csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0);
  }
`;

const FRAG = /* glsl */ `
  varying vec2 vQ;
  varying float vA;
  varying float vOwn;
  uniform vec3 uTint;
  void main() {
    // Shreds of all shapes, most of them longer than wide.
    float turn = vOwn * 40.0, c = cos(turn), s = sin(turn);
    vec2 q = vec2(c * vQ.x + s * vQ.y, (c * vQ.y - s * vQ.x) * mix(1.0, 2.4, fract(vOwn * 23.0)));
    float k = (1.0 - smoothstep(0.35, 0.95, length(q))) * vA;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
    if (grain > k * 0.98 - 0.004) discard;
    csm_DiffuseColor = vec4(0.0, 0.0, 0.0, 1.0);
    csm_Emissive = uTint * mix(vec3(1.0, 0.92, 0.70), vec3(0.75, 0.95, 0.62), fract(vOwn * 7.7)) * mix(0.35, 1.0, fract(vOwn * 13.0));
  }
`;

const current = new RiverCurrent(), pull = { vx: 0, vz: 0 };

export const Motes: React.FC = () => {
  const { mesh, uniforms } = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry(), motes = new Float32Array(COUNT * 4);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < motes.length; i++) motes[i] = Math.random();
    geo.setAttribute('aMote', new THREE.InstancedBufferAttribute(motes, 4));
    geo.instanceCount = COUNT;
    const own = {
      uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uCam: { value: new THREE.Vector3() },
      uWent: { value: new THREE.Vector3() }, uWentLast: { value: new THREE.Vector3() }, uPixel: { value: 0.002 }, uTint: { value: new THREE.Color() },
    };
    const m = new THREE.Mesh(geo, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERT, fragmentShader: FRAG, uniforms: own, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.name = 'motes';
    return { mesh: m, uniforms: own };
  }, []);

  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); }, [mesh]);

  useFrame((state, delta) => {
    mesh.visible = useEnvironmentStore.getState().underwaterBlend > 0.5;
    if (!mesh.visible) return;
    const { uCam, uWent, uWentLast, uTint, uPixel } = uniforms, eye = state.camera.position, dt = Math.min(delta, 0.1);
    uCam.value.copy(eye);
    current.at(eye.x, eye.z, pull);
    uWentLast.value.copy(uWent.value);
    // Kept small, a whole box at a time: the shader's numbers are coarse far out.
    uWent.value.x += pull.vx * dt; uWent.value.y -= 0.012 * dt; uWent.value.z += pull.vz * dt;
    for (const [k, size] of [['x', WIDE], ['y', HIGH], ['z', WIDE]] as const) {
      const over = Math.trunc(uWent.value[k] / size) * size;
      uWent.value[k] -= over; uWentLast.value[k] -= over;
    }
    const lens = state.camera as THREE.PerspectiveCamera;
    uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(lens.fov / 2))) / (state.size.height * state.viewport.dpr * drawn.share);
    const key = sharedUniforms.uKeyLight.value, sky = sharedUniforms.uSkyTop.value, sun = 0.22 * (1 - 0.8 * sharedUniforms.uOvercast.value);
    uTint.value.setRGB(key.r * sun + sky.r * 0.6, key.g * sun + sky.g * 0.6, key.b * sun + sky.b * 0.6);
  });

  return <primitive object={mesh} />;
};
