import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { IN_SUN } from '@core/graphics/scans';
import { ITEM_COLORS } from '@core/items/ItemGeometry';
import { nuggetGeometry } from '@features/building/logic/nuggetGeometry';
import { limb } from '@features/making/forageShapes';
import { cordMaterial, cordOf, winding } from '@features/making/cord';
import { CAGE_FOOT, HOOK } from '@features/making/makings';

/** Glass of sand and wood ash, the lamp made of it, and the woven bag the sand comes in. */

const once = <T,>(make: () => T): (() => T) => { let made: T | null = null; return () => (made ??= make()); };

/** Forest glass: green from the ash, streaked, full of small bubbles; clear when looked through, pale where one looks along it. */
const GLASS_SHADER = {
  vertex: /* glsl */ `
    varying vec3 vAt;
    varying vec3 vFacing;
    varying vec3 vWorld;
    void main() {
      vAt = position;
      vFacing = normalize(mat3(modelMatrix) * normal);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      csm_Position = position;
      csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform vec3 uAir;
    uniform float uThick;
    uniform float uDeep;
    uniform float uTaken;
    uniform float uSize;
    uniform float uMirror;
    varying vec3 vAt;
    varying vec3 vFacing;
    varying vec3 vWorld;
    void main() {
      vec3 p = vAt * uSize;
      vec3 n = normalize(vFacing), eye = normalize(cameraPosition - vWorld);
      float along = 1.0 - abs(dot(n, eye)), rim = along * along * along;
      float streak = texture(uNoiseTexture, vec3(p.x * 4.0, p.y * 1.1, p.z * 4.0)).r;
      // A flat pane mirrors what is before it, bent where it was blown uneven.
      float wave = texture(uNoiseTexture, p * vec3(0.24, 0.11, 0.24) + 0.37).g - 0.5;
      float bubbles = smoothstep(0.70, 0.76, texture(uNoiseTexture, p * 11.0).g);
      vec3 body = mix(vec3(0.16, 0.30, 0.17), vec3(0.34, 0.46, 0.27), streak);
      body = mix(body, mix(vec3(0.05, 0.19, 0.06), vec3(0.30, 0.50, 0.26), rim + 0.35 * streak), 1.0 - uDeep);
      csm_DiffuseColor = vec4(body * uDeep * uTaken, clamp(uThick + 0.62 * rim + 0.10 * (streak - 0.5) + 0.28 * bubbles, 0.05, 0.96));
      csm_Roughness = 0.07;
      csm_Metalness = 0.0;
      // What it mirrors: the open air above, the dim ground below.
      float up = reflect(-eye, n).y + uMirror * wave * 0.7, sheen = uMirror * (0.3 + 0.7 * rim) * smoothstep(-0.3, 0.55, up);
      csm_DiffuseColor.a = min(0.96, csm_DiffuseColor.a + 0.5 * sheen);
      vec3 air = mix(uAir, vec3(dot(uAir, vec3(0.3, 0.6, 0.1))), 0.55 * uMirror);
      csm_Emissive = air * uDeep * (0.04 + 0.75 * rim + 1.5 * sheen) * mix(0.25, 1.0, smoothstep(-0.2, 0.5, up)) * mix(vec3(0.75, 1.0, 0.8), vec3(1.0), rim);
    }
  `,
};
const glass = (thick: number, size: number, deep: number, side: THREE.Side, mirror = 0): THREE.Material => litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: GLASS_SHADER.vertex, fragmentShader: GLASS_SHADER.fragment,
  uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uAir: sharedUniforms.uFogColor, uThick: { value: thick }, uSize: { value: size }, uMirror: { value: mirror }, uDeep: { value: deep }, uTaken: { value: deep < 1 ? 1 : 0.22 } },
  metalness: 0, transparent: true, depthWrite: false, side,
}) as THREE.Material;
const pane = once(() => glass(0.13, 6, 1, THREE.DoubleSide)), solid = once(() => glass(0.80, 1, 0.42, THREE.FrontSide));

/** A pane blown flat and cut: thin, faintly green, never quite even. */
export const windowGlass = once(() => glass(0.09, 2.2, 1, THREE.DoubleSide, 0.7));

const lumps = once(() => [nuggetGeometry(2.2), nuggetGeometry(6.4), nuggetGeometry(9.7)]);
/** Lumps as they come out of the pan. */
export const GlassLumps: React.FC = () => (
  <>
    <mesh geometry={lumps()[0]} material={solid()} scale={[0.062, 0.038, 0.05]} rotation={[0, 0.4, 0]} />
    <mesh geometry={lumps()[1]} material={solid()} scale={[0.037, 0.026, 0.034]} position={[0.074, -0.012, 0.03]} rotation={[0.2, 1.3, 0.1]} />
    <mesh geometry={lumps()[2]} material={solid()} scale={[0.026, 0.018, 0.022]} position={[-0.052, -0.02, 0.054]} rotation={[0.1, 2.2, 0]} />
  </>
);

// --- The lamp -----------------------------------------------------------------

/** Where its flame burns from, about its middle (m). */
export const LAMP_FLAME = -0.066;
const lathe = (profile: [number, number][], uneven: number): THREE.BufferGeometry => {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 40), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i)), k = 1 + uneven * (Math.sin(a * 2 + p.getY(i) * 9) + 0.6 * Math.sin(a * 3 + 1.3 + p.getY(i) * 17));
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
};
/** Drawn up from a gather: a belly, a neck, a lip folded out. */
const chimney = once(() => lathe([[0.05, -0.078], [0.063, -0.055], [0.069, -0.025], [0.066, 0.01], [0.054, 0.045], [0.044, 0.07], [0.0425, 0.09], [0.047, 0.104], [0.05, 0.108], [0.047, 0.106]], 0.014));
const dish = once(() => lathe([[0.001, -CAGE_FOOT], [0.054, -CAGE_FOOT], [0.066, -0.1], [0.07, -0.083], [0.064, -0.076], [0.055, -0.078], [0.046, -0.086], [0.001, -0.088]], 0.01));
const resin = once(() => lathe([[0.046, -0.084], [0.02, -0.079], [0.001, -0.076]], 0.01));
const CLAY = once(() => new THREE.MeshStandardMaterial({ color: new THREE.Color('#7a5638').multiplyScalar(IN_SUN), roughness: 0.9 }));
const RESIN = once(() => new THREE.MeshStandardMaterial({ color: '#6b3b0d', roughness: 0.3, emissive: '#5a1f02', emissiveIntensity: 0.5 }));
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const cords = once(() => {
  const side = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return cordOf([v(0.071 * c, -0.088, 0.071 * s), v(0.078 * c, -0.03, 0.078 * s), v(0.066 * c, 0.05, 0.066 * s), v(0.056 * c, 0.092, 0.056 * s), v(0.03 * c, 0.15, 0.03 * s), v(0, HOOK, 0)], 0.0024); };
  return [winding(0.07, -0.094, 2, 0.0028), winding(0.0465, 0.082, 3, 0.0026), ...[0.4, 0.4 + (Math.PI * 2) / 3, 0.4 + (Math.PI * 4) / 3].map(side)];
});
/** A clay dish of resin under a glass, slung in cord. The flame is put in where it burns. */
export const GlassLampMesh: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <group>
    <mesh geometry={dish()} material={CLAY()} castShadow receiveShadow />
    <mesh geometry={resin()} material={RESIN()} />
    {cords().map((g, i) => <mesh key={i} geometry={g} material={cordMaterial()} castShadow />)}
    {children}
    <mesh geometry={chimney()} material={pane()} renderOrder={3} />
  </group>
);

// --- The bag ------------------------------------------------------------------

/** Plaited of flat strips of fibre: over one, under one, each a little apart from the next. */
const WEAVE_SHADER = {
  vertex: /* glsl */ `
    varying vec2 vWeave;
    varying vec3 vAt;
    varying vec3 vFacing;
    varying vec3 vWorld;
    void main() {
      vWeave = uv;
      vAt = position;
      vFacing = normalize(mat3(modelMatrix) * normal);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      csm_Position = position;
      csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform vec3 uTint;
    varying vec2 vWeave;
    varying vec3 vAt;
    varying vec3 vFacing;
    varying vec3 vWorld;
    // Height of the plait: a strip bulges where it lies on top and dives between two others.
    float plait(vec2 p) {
      vec2 cell = floor(p), f = p - cell - 0.5;
      float over = mod(cell.x + cell.y, 2.0);
      vec2 q = over > 0.5 ? f : f.yx;
      return (1.0 - 3.2 * q.x * q.x) * (0.72 + 0.28 * cos(q.y * 3.1));
    }
    void main() {
      vec2 p = vWeave * vec2(66.0, 44.0);
      p += (vec2(texture(uNoiseTexture, vAt * 3.0).r, texture(uNoiseTexture, vAt * 3.0 + 0.5).g) - 0.5) * 0.7;
      float h = plait(p);
      vec2 cell = floor(p);
      float own = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.55);
      float over = mod(cell.x + cell.y, 2.0);
      vec2 g = over > 0.5 ? p : p.yx;
      float fibre = texture(uNoiseTexture, vec3(g.x * 1.9, g.y * 0.11, own)).b;
      float soil = smoothstep(0.35, 0.75, texture(uNoiseTexture, vAt * 2.2 + 0.3).r + (0.05 - vAt.y) * 1.4);
      vec3 straw = uTint * mix(0.72, 1.18, own) * mix(0.66, 1.22, fibre);
      csm_DiffuseColor = vec4(mix(straw, straw * vec3(0.50, 0.43, 0.36), soil * 0.75) * mix(0.30, 1.0, smoothstep(0.05, 0.55, h)), 1.0);
      csm_Roughness = 0.9;
      csm_Metalness = 0.0;
      csm_AO = 0.6 * (1.0 - smoothstep(0.0, 0.5, h));
      // The slope of the plait, read off the picture and laid along the surface.
      vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), n = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
      vec3 r1 = cross(dy, n), r2 = cross(n, dx);
      float det = dot(dx, r1);
      vec3 slope = (r1 * dFdx(h) + r2 * dFdy(h)) * sign(det) / max(abs(det), 1e-9);
      float steep = length(slope);
      slope *= 0.0020 * min(1.0, 460.0 / max(steep, 1e-3));
      csm_FragNormal = normalize((viewMatrix * vec4(normalize(n - slope), 0.0)).xyz);
    }
  `,
};
const weave = once(() => litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: WEAVE_SHADER.vertex, fragmentShader: WEAVE_SHADER.fragment,
  uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uTint: { value: new THREE.Color(ITEM_COLORS.rope).multiplyScalar(IN_SUN * 1.5) } }, metalness: 0, side: THREE.DoubleSide,
}) as THREE.Material);
/** Heavy below, slumped to a side, gathered by its cord to a ruffled mouth. */
const sack = once(() => {
  const profile: [number, number][] = [[0.001, -0.125], [0.06, -0.126], [0.1, -0.112], [0.118, -0.075], [0.12, -0.03], [0.108, 0.02], [0.082, 0.062], [0.05, 0.09], [0.041, 0.1], [0.047, 0.114], [0.062, 0.134], [0.072, 0.146]];
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(44), 64), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getX(i), p.getZ(i)), high = THREE.MathUtils.smoothstep(y, 0.0, 0.1), low = 1 - high;
    // Pleats run down from the cord; what lies in it pushes the belly out unevenly.
    const k = 1 + high * 0.13 * Math.sin(a * 11 + Math.sin(a * 3) * 1.2) + low * (0.05 * Math.sin(a * 2 + 0.7) + 0.035 * Math.sin(a * 3 + y * 20) + 0.02 * Math.sin(a * 5 + y * 31));
    p.setXYZ(i, p.getX(i) * k + high * 0.012, y + low * 0.006 * Math.sin(a * 2 + 2), p.getZ(i) * k * 0.86);
  }
  // Around where the first and last column of points meet there is one normal, or it shows a seam.
  g.computeVertexNormals();
  const n = g.attributes.normal, rows = 45;
  for (let r = 0; r < rows; r++) { const e = p.count - rows + r; const m = new THREE.Vector3(n.getX(r) + n.getX(e), n.getY(r) + n.getY(e), n.getZ(r) + n.getZ(e)).normalize(); n.setXYZ(r, m.x, m.y, m.z); n.setXYZ(e, m.x, m.y, m.z); }
  return g;
});
const drawn = once(() => [winding(0.0485, 0.094, 3, 0.0042), cordOf([v(0.05, 0.1, 0.012), v(0.08, 0.09, 0.05), v(0.085, 0.045, 0.085), v(0.075, 0.0, 0.1), v(0.08, -0.03, 0.104)], 0.0036), cordOf([v(0.046, 0.1, 0.018), v(0.06, 0.095, 0.06), v(0.05, 0.05, 0.088), v(0.043, 0.02, 0.104)], 0.0036)]);
export const BagMesh: React.FC = () => (
  <group>
    <mesh geometry={sack()} material={weave()} castShadow receiveShadow />
    {drawn().map((g, i) => <mesh key={i} geometry={g} material={cordMaterial()} castShadow receiveShadow />)}
  </group>
);

// --- Heaps, for the pictures of what the pouch holds ------------------------------

const heap = (seed: number, clods: number): THREE.BufferGeometry => {
  // Rings round the top, so that its edge is a line and no staircase.
  const rings = 34, round = 84, place: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j < round; j++) {
    const a = (j / round) * Math.PI * 2, t = i / rings, x = Math.cos(a), z = Math.sin(a);
    const edge = 0.88 + 0.07 * Math.sin(a * 3 + seed) + 0.04 * Math.sin(a * 7 + seed * 2), r = t * edge;
    const rough = Math.sin(x * r * 23 + seed) * Math.sin(z * r * 19 + seed * 3) * 0.5 + Math.sin(x * r * 47 + z * r * 31) * 0.3;
    place.push(x * r * 0.085, 0.058 * Math.pow(1 - t, 0.85) + clods * rough * Math.min(1, (1 - t) * 4), z * r * 0.085);
    if (i < rings) { const p = i * round + j, q = i * round + ((j + 1) % round); index.push(p, q, p + round, q, q + round, p + round); }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  out.setIndex(index);
  out.computeVertexNormals();
  return out;
};
const HEAP = /* glsl */ `
  uniform highp sampler3D uNoiseTexture;
  uniform vec3 uLight;
  uniform vec3 uDark;
  varying vec3 vAt;
  void main() {
    float grain = texture(uNoiseTexture, vAt * 95.0).r, broad = texture(uNoiseTexture, vAt * 9.0).g, fleck = texture(uNoiseTexture, vAt * 60.0 + 0.4).b;
    csm_DiffuseColor = vec4(mix(uDark, uLight, clamp(grain * 0.9 + broad * 0.6 - 0.25, 0.0, 1.0)) * mix(1.0, 0.45, smoothstep(0.68, 0.74, fleck)), 1.0);
    csm_Roughness = 0.95;
    csm_Metalness = 0.0;
  }
`;
const HEAP_VERT = /* glsl */ `
  varying vec3 vAt;
  void main() { vAt = position; csm_Position = position; csm_Normal = normal; }
`;
const Heap: React.FC<{ light: string; dark: string; clods: number; seed: number }> = ({ light, dark, clods, seed }) => {
  const g = useMemo(() => heap(seed, clods), [seed, clods]);
  const m = useMemo(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: HEAP_VERT, fragmentShader: HEAP, uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uLight: { value: new THREE.Color(light) }, uDark: { value: new THREE.Color(dark) } }, metalness: 0 }) as THREE.Material, [light, dark]);
  useEffect(() => () => { g.dispose(); m.dispose(); }, [g, m]);
  return <mesh geometry={g} material={m} castShadow receiveShadow />;
};
const straws = once(() => [0, 1, 2].map((i) => { const a = i * 2.3; return limb([v(Math.cos(a) * 0.01, 0.045, Math.sin(a) * 0.01), v(Math.cos(a) * 0.035, 0.045, Math.sin(a) * 0.035), v(Math.cos(a) * 0.062, 0.03, Math.sin(a) * 0.062)], () => 0.0011, 8, 5); }));
export const SandHeap: React.FC = () => <Heap light="#e0c896" dark="#a88c5e" clods={0.0012} seed={1.7} />;
export const EarthHeap: React.FC = () => <><Heap light="#7d5c3e" dark="#3d2a1b" clods={0.005} seed={4.2} />{straws().map((g, i) => <mesh key={i} geometry={g} material={cordMaterial()} />)}</>;
