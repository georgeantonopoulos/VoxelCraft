import { STANDS_GLSL, uStands } from '../logic/standing';
import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { BURN_GLSL, burnUniform } from '@core/graphics/burns';
import { useSettingsStore } from '@state/SettingsStore';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { getMeadowMap } from '../logic/meadowMap';
import { swardWear, WEAR_GLSL } from '../logic/swardWear';
import { SHADE_GLSL, SHADED_HEIGHT, woodShade } from '../logic/woodShade';
import { MEADOW_TINT_GLSL } from '../shaders/meadowTint';

/**
 * All the grass in the world: square patches of blades around the camera, drawn
 * in three rings that trade blade count for blade width with distance. Only
 * patches in view are submitted. The ground itself comes from the ground atlas.
 */
interface Ring {
  /** Patch edge (m); patches of this ring are used between `from` and `to` metres. */
  patch: number;
  from: number;
  to: number;
  /** Blades per square metre and blade width (m) at the near and far edge. */
  dense: [number, number];
  width: [number, number];
  /** Segments along a blade. */
  rows: number;
  maxPatches: number;
}

const RINGS: Ring[] = [
  { patch: 2, from: 0, to: 15, dense: [900, 330], width: [0.0040, 0.0082], rows: 4, maxPatches: 260 },
  { patch: 4, from: 15, to: 42, dense: [330, 90], width: [0.0082, 0.022], rows: 2, maxPatches: 420 },
  { patch: 8, from: 42, to: 104, dense: [90, 22], width: [0.022, 0.066], rows: 1, maxPatches: 640 },
];

const VERTEX = /* glsl */ `
  #define SWAYS
  ${STANDS_GLSL}
  ${GROUND_ATLAS_GLSL}
  ${MEADOW_TINT_GLSL}
  ${BURN_GLSL}
  ${WEAR_GLSL}
  ${SHADE_GLSL}
  attribute vec4 aBlade;   // xy place in the patch 0..1, zw random
  attribute vec3 aPatch;   // xz corner of the patch, y quarter turns
  uniform float uTime;
  uniform float uTimeLast;
  uniform float uPatch;
  uniform vec2 uRange;
  uniform vec2 uDense;     // share of blades kept at the near and far edge
  uniform vec2 uWidth;
  uniform float uRain;
  varying float vT;
  varying float vSide;
  varying vec3 vBladeColor;
  varying vec3 vBladeN;
  varying float vGi;
  varying float vStalk;
  varying float vDepthIn;
  varying float vFlat;

  vec4 h42(vec2 p) {
    vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }

  // Wind: gusts roll over the field; the tips flutter.
  vec2 windAt(vec2 xz, vec4 r, vec2 dir, float time) {
    float gust = textureLod(uMeadowMap, (xz - vec2(0.92, 0.38) * time * 7.0) / 256.0, 1.0).a;
    gust = smoothstep(0.35, 0.95, gust);
    float flutter = sin(time * (3.2 + r.y * 2.6) + r.x * 30.0 + xz.x * 0.7) * (0.06 + 0.16 * gust);
    return vec2(0.92, 0.38) * (0.10 + 0.75 * gust) + dir.yx * flutter;
  }

  // A blade is an arc: it starts upright and bends over. xy how far over, z how far up, for a blade one unit long.
  vec3 arcOf(vec2 bend, float t) {
    float bl = length(bend);
    float a = min(bl * 1.05, 1.9);
    float c = a < 0.02 ? 0.0 : (1.0 - cos(a * t)) / a;
    return vec3(bend / max(bl, 1e-3) * c, a < 0.02 ? t : sin(a * t) / a);
  }

  void main() {
    vec2 q = aBlade.xy - 0.5;
    int turn = int(aPatch.y + 0.5);
    if (turn == 1) q = vec2(-q.y, q.x); else if (turn == 2) q = -q; else if (turn == 3) q = vec2(q.y, -q.x);
    vec2 xz = aPatch.xz + (q + 0.5) * uPatch;
    vec4 r = h42(floor(xz * 331.0) + 17.0);
    vec3 up;
    float biome;
    vec4 g = groundAt(xz, r.zw, up, biome);
    vec2 toCam = xz - cameraPosition.xz;
    float dist = length(toCam);

    // Thin out with distance, widening what is left, so rings meet unseen.
    float k = clamp((dist - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
    float keep = mix(uDense.x, uDense.y, k);
    float grow = (1.0 - smoothstep(keep - 0.08, keep, aBlade.z)) * step(0.5, g.w);
    grow *= smoothstep(mix(0.08, 0.6, r.x), mix(0.35, 0.95, r.x), g.y);
    grow *= smoothstep(r.y * 0.6, r.y * 0.6 + 0.4, standsHere(xz) * (1.0 - smoothstep(86.0, 103.0, dist))); // goes with the ground it stands on, and before its ring ends
    grow *= 1.0 - burnAt(vec3(xz.x, g.x, xz.y), r.y - 0.5);
    // Too steep to hold turf.
    grow *= smoothstep(0.48, 0.66, up.y + (r.y - 0.5) * 0.16);

    // In a wood it stands in thin tufts, with fallen leaves between them, and leaves the foot of a trunk to moss.
    vec2 wood = shadeAt(xz + (r.zw - 0.5) * 0.8);
    float tuft = wood.x > 0.02 ? tuftAt(xz) : 1.0;
    grow *= 1.0 - step(fract(r.x * 5.77 + r.w), wood.x * mix(0.94, 0.30, tuft));
    grow *= 1.0 - step(fract(r.y * 7.31 + r.z), wood.y * 0.85);
    // None in a brook or on its trodden bank; long and green just beyond.
    float brook = brookAt(xz);
    grow *= 1.0 - smoothstep(0.33, 0.45, brook + (r.w - 0.5) * 0.16);
    float lush = smoothstep(0.02, 0.25, brook);

    vT = position.y; vSide = position.x; vGi = g.z; vStalk = 0.0; vDepthIn = 0.0; vFlat = 0.0;
    vBladeColor = vec3(0.0); vBladeN = up;
    if (grow < 0.02) {
      csm_Position = vec3(0.0, -9999.0, 0.0);
      csm_PositionLast = csm_Position;
      csm_Normal = vec3(0.0, 1.0, 0.0);
    } else {
      Meadow m = meadowAt(xz, biome);
      m.height *= mix(1.0, mix(${(SHADED_HEIGHT * 0.65).toFixed(3)}, ${(SHADED_HEIGHT * 1.15).toFixed(3)}, tuft), wood.x);
      m.height *= 1.0 + 0.45 * lush; m.dry *= 1.0 - 0.9 * lush;
      m.seed *= 1.0 - wood.x; m.dry *= 1.0 - 0.7 * wood.x;
      m.tip = mix(m.tip, m.tip * vec3(0.72, 0.92, 0.78), wood.x);
      // The last of it round a sleeping hollow is short, bleached straw; where life comes back it is young and green.
      float dying = bakedAt(xz).y * (1.0 - smoothstep(0.45, 0.97, g.y + (r.w - 0.5) * 0.2)) * (1.0 - smoothstep(0.0, 0.12, lifeAt(xz)));
      m.dry = mix(m.dry, 1.0, dying); m.height *= 1.0 - 0.35 * dying; m.seed *= 1.0 - dying;
      float t = position.y;
      float kind = r.w;
      // Sward: tussocks of long grass among short turf.
      float len = m.height * mix(0.6, 1.25, r.y * r.y) * grow;
      float lean = mix(0.35, 1.35, r.z) * mix(0.8, 1.25, uRain);
      float stalk = step(1.0 - m.seed, kind);
      vStalk = stalk;
      if (stalk > 0.5) { len *= 1.75; lean *= 0.45; }
      // Eaten: short, each blade bitten at its own height. Trodden: it lies the way the feet went.
      vec4 worn = wearAt(xz + (r.xy - 0.5) * 0.3);
      float flat01 = smoothstep(0.0, 0.6, worn.y);
      vFlat = max(worn.x, flat01);
      len *= 1.0 - worn.x * mix(0.55, 0.85, r.x) * (stalk > 0.5 ? 1.12 : 1.0);
      float ang = r.x * 6.2831853;
      vec2 dir = vec2(cos(ang), sin(ang));

      vec2 wind = windAt(xz, r, dir, uTime);

      // Step aside for the walker.
      vec2 away = toCam;
      float ad = max(length(away), 0.02);
      float press = (1.0 - smoothstep(0.15, 0.75, ad)) * step(abs(cameraPosition.y - g.x - 1.2), 1.6);
      vec2 pushed = away / ad * press * 2.2 + dir * lean + (worn.zw + dir * 0.3) * flat01 * mix(0.9, 1.7, r.y);
      wind *= 1.0 - 0.7 * flat01;
      float low = 1.0 - mix(0.55, 0.88, r.x) * flat01;

      vec2 bend = pushed + wind;
      float bl = length(bend);
      float a = min(bl * 1.05, 1.9);
      vec2 bd = bend / max(bl, 1e-3);
      vec3 along = normalize(vec3(bd.x * sin(a * t), cos(a * t) * low, bd.y * sin(a * t)) + 1e-4);
      vec3 base = vec3(xz.x, g.x - 0.02 - (1.0 - up.y) * 0.1, xz.y);
      vec3 rise = normalize(mix(vec3(0.0, 1.0, 0.0), up, 0.45));
      vec3 arc = arcOf(bend, t), arcLast = arc;
      // Where it was a frame ago, or it drags a pale trail through the picture. Too small to see far off.
      if (uRange.x < 40.0) arcLast = arcOf(pushed + windAt(xz, r, dir, uTimeLast) * (1.0 - 0.7 * flat01), t);
      arc.z *= low; arcLast.z *= low;
      vec3 p = base + rise * (arc.z * len) + vec3(arc.x, 0.0, arc.y) * len;

      vec3 side = normalize(vec3(-bd.y, 0.0, bd.x) + 1e-4);
      // Turn blades partly to the eye: edge-on blades vanish and shimmer.
      vec3 eye = normalize(cameraPosition - base);
      vec3 face = normalize(cross(along, eye) + 1e-4);
      if (dot(face, side) < 0.0) face = -face;
      side = normalize(mix(side, face, 0.35 + 0.4 * smoothstep(8.0, 40.0, dist)));
      float w = mix(uWidth.x, uWidth.y, k) * mix(0.75, 1.3, r.y);
      float prof = (1.0 - t * t) * mix(0.75, 1.0, smoothstep(0.0, 0.25, t));
      if (stalk > 0.5) prof = 0.28 + 1.25 * smoothstep(0.62, 0.78, t) * (1.0 - smoothstep(0.86, 1.0, t));
      p += side * (position.x * w * prof);

      vec3 n = normalize(cross(side, along));
      if (dot(n, eye) < 0.0) n = -n;
      n = normalize(n + side * position.x * 0.55);
      // Up close each blade catches light by itself; far away the field does.
      vBladeN = normalize(mix(n, up, mix(0.5, 0.86, smoothstep(6.0, 45.0, dist))));

      vec3 col = mix(m.root, m.tip, smoothstep(0.05, 1.0, t));
      float dry = step(1.0 - m.dry, fract(r.z * 7.13));
      col = mix(col, m.straw * mix(0.7, 1.1, t), dry * mix(0.5, 0.95, t));
      col = mix(col, m.straw * mix(0.8, 1.15, smoothstep(0.6, 0.9, t)), stalk * smoothstep(0.25, 0.7, t));
      vBladeColor = col * mix(0.78, 1.2, r.y);
      vDepthIn = len;
      csm_Position = p;
      csm_PositionLast = p - rise * ((arc.z - arcLast.z) * len) - vec3(arc.x - arcLast.x, 0.0, arc.y - arcLast.y) * len;
      csm_Normal = vBladeN;
    }
  }
`;

const FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  varying float vT;
  varying float vSide;
  varying vec3 vBladeColor;
  varying vec3 vBladeN;
  varying float vGi;
  varying float vStalk;
  varying float vDepthIn;
  varying float vFlat;
  // Sunlight through the blade (used by the light loop, core/render/airAndSun.ts).
  #define LEAF_TRANSMIT (vBladeColor * vec3(1.25, 1.35, 0.55) * smoothstep(0.1, 0.8, vT) * 0.9)
  void main() {
    csm_FragNormal = normalize((viewMatrix * vec4(vBladeN, 0.0)).xyz);
    // Down in the sward little light arrives.
    float deep = mix(mix(0.30, 0.6, vFlat), 1.0, smoothstep(0.0, 0.75, vT));
    vec3 col = vBladeColor * mix(deep, 1.0, 0.25);
    col *= 1.0 - 0.18 * (1.0 - abs(vSide)); // mid rib
    csm_DiffuseColor = vec4(col, 1.0);
    csm_AO = 1.0 - deep * vGi;
    csm_Roughness = 0.62;
    csm_Metalness = 0.0;
  }
`;

/** One patch: blades at jittered-grid places, shuffled so any prefix is an even, thinner patch. */
function createPatch(ring: Ring): THREE.BufferGeometry {
  const blades = Math.round(ring.dense[0] * ring.patch * ring.patch);
  const vertsPer = ring.rows * 2 + 1;
  const pos = new Float32Array(blades * vertsPer * 3);
  const blade = new Float32Array(blades * vertsPer * 4);
  const index = new Uint32Array(blades * (ring.rows * 2 - 1) * 3);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let v = 0;
  let ix = 0;
  for (let b = 0; b < blades; b++) {
    // R2 sequence: every prefix covers the patch evenly.
    const x = (0.5 + b * 0.7548776662 + rnd() * 0.02) % 1;
    const z = (0.5 + b * 0.569840291 + rnd() * 0.02) % 1;
    const rank = (b + 0.5) / blades;
    const r2 = rnd();
    const first = v;
    for (let row = 0; row <= ring.rows; row++) {
      const t = row / ring.rows;
      for (const side of row === ring.rows ? [0] : [-1, 1]) {
        pos.set([side, t, 0], v * 3);
        blade.set([x, z, rank, r2], v * 4);
        v++;
      }
    }
    for (let row = 0; row < ring.rows - 1; row++) {
      const a = first + row * 2;
      index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], ix);
      ix += 6;
    }
    const a = first + (ring.rows - 1) * 2;
    index.set([a, a + 1, a + 2], ix);
    ix += 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).fill(0.577), 3));
  g.setAttribute('aBlade', new THREE.BufferAttribute(blade, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/**
 * A ring is drawn in a few distance steps. They share the patch, but each step
 * submits only the blades still standing at its near edge: blades are ordered by
 * rank, so a shorter draw range is an even, thinner sward.
 */
const STEPS = 5;

function createStep(patch: THREE.BufferGeometry, ring: Ring): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'aBlade']) g.setAttribute(name, patch.getAttribute(name));
  g.setIndex(patch.getIndex());
  const patches = new THREE.InstancedBufferAttribute(new Float32Array(ring.maxPatches * 3), 3);
  patches.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPatch', patches);
  g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

const makeMaterial = (ring: Ring) => litMaterial({
  baseMaterial: THREE.MeshStandardMaterial,
  vertexShader: VERTEX,
  fragmentShader: FRAGMENT,
  side: THREE.DoubleSide,
  roughness: 0.62,
  metalness: 0,
  uniforms: {
    uStands,
    uGround: { value: groundAtlas.texture },
    uMeadowMap: { value: getMeadowMap() },
    uTime: sharedUniforms.uTime,
    uTimeLast: sharedUniforms.uTimeLast,
    uBurns: burnUniform,
    uWear: { value: swardWear.texture },
    uShade: { value: woodShade.texture },
    uRain: sharedUniforms.uRain,
    uPatch: { value: ring.patch },
    uRange: { value: new THREE.Vector2(ring.from, ring.to) },
    uDense: { value: new THREE.Vector2(1, ring.dense[1] / ring.dense[0]) },
    uWidth: { value: new THREE.Vector2(...ring.width) },
  },
});

const patchTurn = (i: number, j: number) => Math.abs(Math.imul(i * 73856093 ^ j * 19349663, 0x5bd1e995) >>> 13) % 4;

export const GrassField: React.FC = () => {
  const density = useSettingsStore((s) => s.grassDensity);
  const rings = useMemo(() => RINGS.map((ring, r) => {
    const patch = createPatch(ring);
    const material = makeMaterial(ring);
    const steps = Array.from({ length: STEPS }, () => {
      const geometry = createStep(patch, ring);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.cost = `grass ${ring.to} m`;
      mesh.renderOrder = [DRAW_ORDER.grassNear, DRAW_ORDER.grassMiddle, DRAW_ORDER.grassFar][r];
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      return { geometry, mesh };
    });
    return { ring, steps, material };
  }), []);
  const tools = useMemo(() => ({ frustum: new THREE.Frustum(), matrix: new THREE.Matrix4(), sphere: new THREE.Sphere() }), []);

  useEffect(() => () => rings.forEach((r) => { r.steps.forEach((s) => s.geometry.dispose()); r.material.dispose(); }), [rings]);

  // Fewer blades on lighter presets; what is left grows a little wider.
  useEffect(() => {
    const share = THREE.MathUtils.clamp(density, 0.2, 1);
    for (const { ring, steps, material } of rings) {
      steps.forEach(({ geometry }, i) => {
        const dense = THREE.MathUtils.lerp(ring.dense[0], ring.dense[1], i / STEPS);
        geometry.setDrawRange(0, Math.ceil(dense * ring.patch * ring.patch * share) * (ring.rows * 2 - 1) * 3);
      });
      const wide = Math.pow(share, -0.6);
      (material as unknown as { uniforms: Record<string, THREE.IUniform> }).uniforms.uDense.value.set(share, share * ring.dense[1] / ring.dense[0]);
      (material as unknown as { uniforms: Record<string, THREE.IUniform> }).uniforms.uWidth.value.set(ring.width[0] * wide, ring.width[1] * wide);
    }
  }, [density, rings]);

  useFrame(({ camera }) => {
    const { frustum, matrix, sphere } = tools;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cx = camera.position.x;
    const cz = camera.position.z;
    const ground = groundAtlas.data;
    for (const { ring, steps } of rings) {
      const { patch, from, to, maxPatches } = ring;
      const outs = steps.map((s) => (s.geometry.getAttribute('aPatch') as THREE.InstancedBufferAttribute).array as Float32Array);
      const counts = steps.map(() => 0);
      const i0 = Math.floor((cx - to) / patch), i1 = Math.floor((cx + to) / patch);
      const j0 = Math.floor((cz - to) / patch), j1 = Math.floor((cz + to) / patch);
      const half = patch / 2;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          // Rings hand over per patch of the coarser grid, so no square is drawn twice or missed.
          const px = i * patch, pz = j * patch;
          if (!inRing(px + half, pz + half, cx, cz, from, to, patch)) continue;
          let lo = Infinity, hi = -Infinity, cover = 0;
          const stepBy = patch / 2;
          for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) {
            const o = groundAtlas.at(px + a * stepBy, pz + b * stepBy);
            if (o < 0) continue;
            const h = ground[o];
            if (h < lo) lo = h;
            if (h > hi) hi = h;
            cover += ground[o + 1];
          }
          if (cover <= 0) continue;
          sphere.center.set(px + half, (lo + hi) / 2, pz + half);
          sphere.radius = Math.hypot(half * 1.42, (hi - lo) / 2 + 1);
          if (!frustum.intersectsSphere(sphere)) continue;
          const nearest = Math.hypot(px + half - cx, pz + half - cz) - half * 1.42;
          const step = THREE.MathUtils.clamp(Math.floor(((nearest - from) / (to - from)) * STEPS), 0, STEPS - 1);
          const n = counts[step];
          if (n >= maxPatches) continue;
          outs[step][n * 3] = px;
          outs[step][n * 3 + 1] = patchTurn(i, j);
          outs[step][n * 3 + 2] = pz;
          counts[step] = n + 1;
        }
      }
      steps.forEach(({ geometry, mesh }, i) => {
        geometry.instanceCount = counts[i];
        mesh.layers.mask = counts[i] > 0 ? 1 : 0;
        const attr = geometry.getAttribute('aPatch') as THREE.InstancedBufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, counts[i] * 3);
        attr.needsUpdate = true;
      });
    }
  });

  return <>{rings.flatMap((r) => r.steps).map((s, i) => <primitive key={i} object={s.mesh} />)}</>;
};

/** Which ring a place belongs to, decided on an 8 m grid shared by all rings. */
function inRing(x: number, z: number, cx: number, cz: number, from: number, to: number, patch: number): boolean {
  // Squares are assigned by the centre of the coarser patch that borders each ring.
  const at = (size: number) => Math.hypot((Math.floor(x / size) + 0.5) * size - cx, (Math.floor(z / size) + 0.5) * size - cz);
  const inner = from > 0 ? at(patch) : Infinity;
  const outer = at(patch * 2);
  const farEdge = to > 100 ? at(patch) : outer;
  return inner >= from && farEdge < to;
}
