import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3 } from '@core/math/shapeNoise';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { litMaterial, type UniformMaterial } from '@core/render/materials';

/** Loose earth: the heap over something just planted, and the clod that comes up with a root. */
const lump = (seed: number, r: number, rough: number, detail: number): THREE.BufferGeometry => {
  const ball = new THREE.IcosahedronGeometry(1, detail);
  ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
  const g = mergeVertices(ball, 1e-4), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = r * (1 + (fbm3(x * 1.7 + seed, y * 1.7, z * 1.7, 4, 3) - 0.5) * rough);
    p.setXYZ(i, x * n, y * n, z * n);
  }
  return g;
};

/** A low heap a hand has pressed together, about 0.4 m across, crumbs lying round it. */
export const heapShape = (seed: number): THREE.BufferGeometry => {
  const rings = 26, round = 60, place: number[] = [], index: number[] = [], parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j < round; j++) {
    const a = (j / round) * Math.PI * 2, t = i / rings, x = Math.cos(a), z = Math.sin(a);
    const edge = 0.19 * (0.85 + 0.3 * fbm3(x * 1.3 + seed, 1, z * 1.3, 2, 2)), r = t * edge, clod = fbm3(x * r * 34 + seed, 3, z * r * 34, 5, 4) - 0.5;
    // Down under the ground at its edge, a little hollow where the thumb was.
    place.push(x * r, 0.042 * (1 - t * t) ** 1.4 - 0.016 * Math.exp(-((t / 0.2) ** 2)) - 0.03 * t ** 6 + clod * 0.052 * (1 - t ** 4), z * r);
    if (i < rings) { const p = i * round + j, q = i * round + ((j + 1) % round); index.push(p, q, p + round, q, q + round, p + round); }
  }
  const mound = new THREE.BufferGeometry();
  mound.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  mound.setIndex(index);
  parts.push(mound);
  for (let k = 0; k < 54; k++) {
    const a = k * 2.39996 + seed, far = 0.07 + 0.17 * ((k * 0.618) % 1), r = 0.005 + 0.011 * ((k * 0.377 + seed) % 1) ** 2;
    parts.push(lump(seed + k, r, 1.1, 1).translate(Math.cos(a) * far, 0.034 * Math.max(0, 1 - (far / 0.19) ** 2) + r * 0.3, Math.sin(a) * far));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
};

/** Earth held together by roots, hanging under a flower that was lifted. */
export const clodShape = (): THREE.BufferGeometry => {
  const g = mergeGeometries([lump(3, 0.036, 0.75, 7).scale(1, 0.86, 1), ...Array.from({ length: 9 }, (_, k) => lump(k + 9, 0.006 + 0.005 * ((k * 0.618) % 1), 1, 1).translate(Math.cos(k * 2.4) * 0.03, -0.012 + 0.02 * Math.sin(k * 1.7), Math.sin(k * 2.4) * 0.03))])!;
  g.computeVertexNormals();
  return g;
};

const VERTEX = /* glsl */ `
  varying vec3 vOwn;
  void main() { vOwn = position; csm_Position = position; csm_Normal = normal; }
`;
const FRAGMENT = /* glsl */ `
  uniform highp sampler3D uNoiseTexture;
  uniform float uRain;
  varying vec3 vOwn;
  void main() {
    float broad = texture(uNoiseTexture, vOwn * 4.0).r, mid = texture(uNoiseTexture, vOwn * 17.0 + 0.3).g, fine = texture(uNoiseTexture, vOwn * 52.0 + 0.6).r;
    vec3 col = mix(vec3(0.022, 0.013, 0.008), vec3(0.098, 0.062, 0.036), smoothstep(0.25, 0.75, broad * 0.3 + mid * 0.35 + fine * 0.35));
    // Threads of root and bits of straw.
    col = mix(col, vec3(0.20, 0.15, 0.09), smoothstep(0.70, 0.76, texture(uNoiseTexture, vOwn * vec3(70.0, 24.0, 30.0) + 0.1).b) * 0.6);
    csm_DiffuseColor = vec4(col * mix(1.0, 0.6, uRain), 1.0);
    csm_AO = 0.75 * (1.0 - smoothstep(0.30, 0.55, mid * 0.5 + fine * 0.5));
    csm_Roughness = mix(0.96, 0.6, uRain);
    csm_Metalness = 0.0;
  }
`;
let material: UniformMaterial | null = null;
export const soilMaterial = (): UniformMaterial => (material ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, metalness: 0,
  uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uRain: sharedUniforms.uRain },
}));
