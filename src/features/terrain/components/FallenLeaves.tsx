import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import { BURN_GLSL, burnUniform } from '@core/graphics/burns';
import { useSettingsStore } from '@state/SettingsStore';
import { LEAF_FALL_GLSL } from '../logic/fallenLeaves';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { getMeadowMap } from '../logic/meadowMap';
import { swardWear, WEAR_GLSL } from '../logic/swardWear';
import { SHADE_GLSL, woodShade } from '../logic/woodShade';
import { MEADOW_TINT_GLSL } from '../shaders/meadowTint';

/**
 * Last year's leaves on the floor of a wood, each one a thing of its own: dry,
 * curled, lying on the next. They lie where the ground shows leaves
 * (TriplanarShader, `litterOf`), so the painted ones take over with distance.
 * Drawn like the grass: squares round the camera, the ground read in the shader.
 */
const PATCH = 2, PER_METRE = 150, NEAR = 7, FAR = 19;
/** Rows along a leaf: place, half width. An oak's lobes close by, a plain slip further off. */
const OUTLINES = [
  [[0, 0.03], [0.14, 0.17], [0.27, 0.36], [0.37, 0.22], [0.52, 0.5], [0.63, 0.28], [0.8, 0.38], [0.92, 0.2], [1, 0.03]],
  [[0, 0.03], [0.52, 0.42], [1, 0.05]],
];

const VERTEX = /* glsl */ `
  ${GROUND_ATLAS_GLSL}
  ${MEADOW_TINT_GLSL}
  ${BURN_GLSL}
  ${WEAR_GLSL}
  ${SHADE_GLSL}
  ${LEAF_FALL_GLSL}
  attribute vec4 aLeaf;    // xy place in the patch 0..1, z rank, w random
  attribute vec3 aPatch;   // xz corner of the patch, y quarter turns
  uniform float uShare;
  varying vec3 vLeafColor;
  varying vec3 vLeafN;
  varying vec2 vOnLeaf;
  varying float vGi;

  vec4 h42(vec2 p) {
    vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }

  void main() {
    vec2 q = aLeaf.xy - 0.5;
    int turn = int(aPatch.y + 0.5);
    if (turn == 1) q = vec2(-q.y, q.x); else if (turn == 2) q = -q; else if (turn == 3) q = vec2(q.y, -q.x);
    vec2 xz = aPatch.xz + (q + 0.5) * ${PATCH.toFixed(1)};
    vec4 r = h42(floor(xz * 331.0) + 17.0), r2 = h42(floor(xz * 331.0) + 91.0);
    vec3 up;
    float biome;
    vec4 g = groundAt(xz, r.zw, up, biome);
    float dist = length(xz - cameraPosition.xz);

    vec2 wood = shadeAt(xz);
    float lies = litterOf(wood.x, tuftAt(xz), r.x) * step(0.5, g.w) * smoothstep(0.3, 0.6, g.y);
    lies *= leafFall(biome) * (1.0 - 0.6 * wood.y) * smoothstep(0.45, 0.68, up.y); // as steep as turf holds
    lies *= 1.0 - smoothstep(0.42, 0.5, brookAt(xz)); // the water takes them
    float grow = step(r.y, lies) * step(aLeaf.z, uShare * mix(1.0, 0.45, smoothstep(6.0, ${FAR.toFixed(1)}, dist)));
    grow *= 1.0 - smoothstep(${(FAR - 5).toFixed(1)}, ${(FAR - 0.5).toFixed(1)}, dist + r.z * 2.0);
    grow *= 1.0 - burnAt(vec3(xz.x, g.x, xz.y), r.y - 0.5);

    vLeafColor = vec3(0.0); vLeafN = up; vOnLeaf = position.xy; vGi = g.z;
    if (grow < 0.02) {
      csm_Position = vec3(0.0, -9999.0, 0.0);
      csm_Normal = vec3(0.0, 1.0, 0.0);
    } else {
      // Feet press them flat, and push them on a little.
      vec4 worn = wearAt(xz);
      float crisp = 1.0 - 0.75 * smoothstep(0.1, 0.7, worn.y);
      float size = mix(0.055, 0.105, r.w * r.w) * mix(0.4, 1.0, grow);
      float ang = r2.x * 6.2831853;
      vec3 n = normalize(up + vec3(r2.y - 0.5, 0.0, r2.z - 0.5) * 0.7 * crisp);
      vec3 along = normalize(cross(vec3(cos(ang), 0.0, sin(ang)), n));
      vec3 side = cross(n, along);
      // Dry leaves curl: cupped or arched, most of all at the tip.
      float a = position.y - 0.5, c = position.x;
      float cup = (r2.w - 0.35) * 1.5 * crisp, roll = mix(0.25, 1.15, r.z) * (r2.y > 0.3 ? 1.0 : -0.8) * crisp;
      float h = cup * a * a + roll * c * c + max(0.0, -cup) * 0.25 + max(0.0, -roll) * 0.16;
      float across = 1.0 - 0.35 * abs(roll) * abs(c);
      vec3 base = vec3(xz.x, g.x, xz.y) + vec3(worn.z, 0.0, worn.w) * worn.y * 0.08 * r2.z;
      csm_Position = base + up * (0.004 + 0.012 * r2.z * crisp) + (along * a + side * c * across + n * h) * size;
      vLeafN = normalize(n - along * (2.0 * cup * a) - side * (2.0 * roll * c));
      csm_Normal = vLeafN;
      vec3 tan3 = vec3(0.190, 0.098, 0.060), dark = vec3(0.075, 0.037, 0.026), ochre = vec3(0.225, 0.105, 0.042), pale = vec3(0.255, 0.170, 0.122);
      vLeafColor = mix(mix(tan3, dark, smoothstep(0.25, 0.75, r2.z)), mix(ochre, pale, step(0.5, r2.x)), step(0.8, r2.w)) * mix(0.75, 1.15, r.w);
    }
  }
`;

const FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  varying vec3 vLeafColor;
  varying vec3 vLeafN;
  varying vec2 vOnLeaf;
  varying float vGi;
  #define LEAF_TRANSMIT (vLeafColor * vec3(0.55, 0.42, 0.25))
  void main() {
    csm_FragNormal = normalize((viewMatrix * vec4(vLeafN, 0.0)).xyz);
    // The rib, and veins running out from it to the tip.
    float c = abs(vOnLeaf.x), soft = fwidth(vOnLeaf.x) + 0.012;
    float rib = 1.0 - smoothstep(0.008, 0.008 + soft, c);
    float vein = abs(fract((vOnLeaf.y - c * 0.8) * 6.0) - 0.5) * 2.0;
    vec3 col = vLeafColor * mix(0.84, 1.08, vein * smoothstep(0.5, 0.08, fwidth(vOnLeaf.y) * 6.0) + 0.3);
    col = mix(col, vLeafColor * 1.35, rib * 0.6);
    csm_DiffuseColor = vec4(col, 1.0);
    csm_AO = 1.0 - 0.72 * vGi;
    csm_Roughness = 0.78;
    csm_Metalness = 0.0;
  }
`;

/** One square of leaves; shuffled, so any first part of them is an even, thinner square. */
function createPatch(outline: number[][]): THREE.BufferGeometry {
  const leaves = PER_METRE * PATCH * PATCH, pos: number[] = [], leaf: number[] = [], index: number[] = [];
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let b = 0; b < leaves; b++) {
    const x = (0.5 + b * 0.7548776662 + rnd() * 0.09) % 1, z = (0.5 + b * 0.569840291 + rnd() * 0.09) % 1, own = rnd(), first = pos.length / 3;
    for (const [u, half] of outline) for (const s of [-1, 0, 1]) { pos.push(s * half, u, 0); leaf.push(x, z, (b + 0.5) / leaves, own); }
    for (let row = 0; row < outline.length - 1; row++) for (const s of [0, 1]) {
      const a = first + row * 3 + s;
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0.577), 3));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 4));
  g.setIndex(index);
  return g;
}

const ROOM = Math.ceil(((FAR + PATCH) * 2 / PATCH) ** 2);

export const FallenLeaves: React.FC = () => {
  const share = useSettingsStore((s) => s.grassDensity);
  const { sets, material } = useMemo(() => {
    const material = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, roughness: 0.78, metalness: 0,
      uniforms: {
        uGround: { value: groundAtlas.texture }, uMeadowMap: { value: getMeadowMap() }, uBurns: burnUniform, uWear: { value: swardWear.texture }, uShade: { value: woodShade.texture }, uShare: { value: 1 },
      },
    });
    const sets = OUTLINES.map((outline) => {
      const patch = createPatch(outline), geometry = new THREE.InstancedBufferGeometry();
      for (const name of ['position', 'normal', 'aLeaf']) geometry.setAttribute(name, patch.getAttribute(name));
      geometry.setIndex(patch.getIndex());
      const at = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3);
      geometry.setAttribute('aPatch', at);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      geometry.instanceCount = 1;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.cost = 'fallen leaves';
      mesh.renderOrder = DRAW_ORDER.grassMiddle;
      mesh.frustumCulled = false; mesh.receiveShadow = true;
      return { geometry, mesh, at };
    });
    return { sets, material };
  }, []);
  const tools = useMemo(() => ({ frustum: new THREE.Frustum(), matrix: new THREE.Matrix4(), sphere: new THREE.Sphere(), counts: [0, 0] }), []);
  useEffect(() => () => { sets.forEach((s) => s.geometry.dispose()); material.dispose(); }, [sets, material]);
  useEffect(() => { (material as unknown as { uniforms: Record<string, THREE.IUniform<number>> }).uniforms.uShare.value = THREE.MathUtils.clamp(share, 0.35, 1); }, [material, share]);

  useFrame(({ camera }) => {
    const { frustum, matrix, sphere, counts } = tools, { x, z } = camera.position;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    counts.fill(0);
    const c0 = Math.floor((x - FAR) / PATCH), c1 = Math.floor((x + FAR) / PATCH), d0 = Math.floor((z - FAR) / PATCH), d1 = Math.floor((z + FAR) / PATCH);
    for (let j = d0; j <= d1; j++) for (let i = c0; i <= c1; i++) {
      const px = i * PATCH, pz = j * PATCH, mx = px + PATCH / 2, mz = pz + PATCH / 2, away = Math.hypot(mx - x, mz - z);
      if (away > FAR + PATCH || Math.max(woodShade.at(mx, mz), woodShade.at(px, pz), woodShade.at(px + PATCH, pz + PATCH), woodShade.at(px + PATCH, pz), woodShade.at(px, pz + PATCH)) < 0.05) continue;
      let lo = Infinity, hi = -Infinity;
      for (let a = 0; a <= PATCH; a++) for (let b = 0; b <= PATCH; b++) {
        const o = groundAtlas.at(px + a, pz + b);
        if (o < 0) continue;
        lo = Math.min(lo, groundAtlas.data[o]); hi = Math.max(hi, groundAtlas.data[o]);
      }
      if (hi < lo) continue;
      sphere.center.set(mx, (lo + hi) / 2, mz); sphere.radius = Math.hypot(PATCH * 0.75, (hi - lo) / 2 + 0.2);
      if (!frustum.intersectsSphere(sphere)) continue;
      const set = away < NEAR ? 0 : 1, n = counts[set];
      if (n >= ROOM) continue;
      (sets[set].at.array as Float32Array).set([px, Math.abs(Math.imul(i * 73856093 ^ j * 19349663, 0x5bd1e995) >>> 13) % 4, pz], n * 3);
      counts[set] = n + 1;
    }
    sets.forEach(({ geometry, mesh, at }, k) => {
      geometry.instanceCount = Math.max(1, counts[k]);
      mesh.visible = counts[k] > 0; // (not its layers: the warm-up makes things visible, or the first wood would build the shader)
      if (!counts[k]) return;
      at.clearUpdateRanges(); at.addUpdateRange(0, counts[k] * 3); at.needsUpdate = true;
    });
  });

  return <>{sets.map((s, i) => <primitive key={i} object={s.mesh} />)}</>;
};
