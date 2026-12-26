import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { SNOW_ON_GLSL, WINTER_GLSL, uWinter, winterAt } from '@features/terrain/logic/winterMap';
import { ROOF_THICKNESS } from '@/state/LogStore';

/**
 * The snow on a roof board: a soft layer a hand deep, thinner at eave and ridge.
 * Its lumps hang on the place in the world, so the boards of one roof carry one
 * blanket between them; none stays on a steep one. It lies on whichever side of the board faces up.
 */
const DEEP = 0.13;
/** How far it leans out over the end of the board (m). */
const OVER = 0.05;
/** And under its neighbour's: one blanket, no joints (m). */
const LAP = 0.03;

const VERTEX = /* glsl */ `
  attribute float aEnd; // metres to the nearer end
  varying vec3 vAt;
  varying vec3 vFacing;
  ${WINTER_GLSL}
  ${SNOW_ON_GLSL}
  float winter;
  /** Where little fell it lies in patches: below the board's face there is none. */
  float deep(vec2 xz, float end) {
    float lump = snowLumps(xz * 1.1) * 0.65 + snowLumps(xz * 2.9 + 7.0) * 0.35, bare = max(0.0, 1.0 - winter * 1.2) * 0.75;
    float lies = smoothstep(bare * 1.2 - 0.2, bare + 0.02, lump);
    return (lies - 1.0) * 0.03 + lies * mix(0.35, 1.0, winter) * ${DEEP.toFixed(2)} * (0.5 + 0.8 * lump) * mix(0.45, 1.0, smoothstep(0.0, 0.22, end + (lump - 0.5) * 0.12));
  }
  void main() {
    vec3 out1 = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    float up = out1.y < 0.0 ? -1.0 : 1.0, top = step(0.0, position.z);
    winter = winterAt(modelMatrix[3].xz) * smoothstep(0.25, 0.5, abs(out1.y));
    vec3 flat1 = vec3(position.xy, up * ${(ROOF_THICKNESS / 2).toFixed(4)});
    vec2 xz = (modelMatrix * vec4(flat1, 1.0)).xz;
    float h = deep(xz, aEnd);
    // Its lower rim draws in a little, so that the edge is round.
    csm_Position = winter < 0.05 ? vec3(0.0) : vec3(position.x, position.y * (1.0 - (1.0 - top) * 0.02), flat1.z + up * (top > 0.5 ? h : min(h, 0.0) - 0.004));
    vec3 n = mat3(modelMatrix) * normal;
    if (abs(normal.z) > 0.5) {
      vec2 e = vec2(0.06, 0.0);
      vec2 slope = vec2(deep(xz + e.xy, aEnd) - deep(xz - e.xy, aEnd), deep(xz + e.yx, aEnd) - deep(xz - e.yx, aEnd)) / 0.12;
      n = out1 * up - vec3(slope.x, 0.0, slope.y);
      // Over the edge it bends down.
      n += mat3(modelMatrix) * vec3(0.0, sign(position.y) * (1.0 - smoothstep(0.0, 0.16, aEnd)) * 0.9, 0.0);
    } else n = normalize(n) + out1 * up * 0.5;
    vFacing = normalize(n);
    csm_Normal = normalize(transpose(mat3(modelMatrix)) * vFacing);
    vAt = (modelMatrix * vec4(csm_Position, 1.0)).xyz;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec3 vAt;
  varying vec3 vFacing;
  ${SNOW_ON_GLSL}
  void main() {
    float grain = snowHash(floor(vAt.xz * 160.0));
    csm_DiffuseColor = vec4(SNOW_ON_THINGS * mix(0.96, 1.02, grain), 1.0);
    csm_Roughness = 0.82;
    csm_FragNormal = normalize((viewMatrix * vec4(normalize(vFacing), 0.0)).xyz);
  }
`;

let shared: THREE.Material | null = null;
const material = (): THREE.Material => (shared ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, metalness: 0, uniforms: { uWinter },
}));

export const RoofSnow: React.FC<{ length: number; halfWidth: number; x: number; z: number }> = ({ length, halfWidth, x, z }) => {
  const cold = useMemo(() => winterAt(x, z) > 0.02, [x, z]);
  const geometry = useMemo(() => {
    if (!cold) return null;
    const long = length + OVER * 2, g = new THREE.BoxGeometry(halfWidth * 2 + LAP * 2, long, 1, 5, Math.max(8, Math.round(long / 0.09)), 1);
    const at = g.getAttribute('position'), end = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) end[i] = long / 2 - Math.abs(at.getY(i));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    return g;
  }, [cold, length, halfWidth]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  return geometry && <mesh geometry={geometry} material={material()} receiveShadow />;
};
