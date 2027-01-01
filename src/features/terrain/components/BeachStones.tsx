import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_LEVEL } from '@/constants';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import { useSettingsStore } from '@state/SettingsStore';
import { BEACH_MAP_GLSL, beachMap } from '../logic/beachMap';
import { BIOME_IDS } from '../logic/biomeIds';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { SWASH_GLSL } from '../shaders/swash';
import { brooks } from '../logic/brooks';
import { SHADE_GLSL, woodShade } from '../logic/woodShade';

/**
 * Sea-worn stones close by, each a thing of its own, lying among the ones the
 * ground shows (beachGround in TriplanarShader): many on a pebble beach, small at
 * the water and larger above it, and hardly any on sand, where flat pale shells
 * lie along the line the tide left. Brooks have theirs, a few of them large. Drawn like the fallen leaves: squares round
 * the camera, the ground read in the shader. They lie still.
 */
const PATCH = 2, PER_METRE = 34, NEAR = 5, FAR = 15;
/** Above the water (m) they lie from, and up to. */
const LOW = -0.9, HIGH = 3.4;

const VERTEX = /* glsl */ `
  ${GROUND_ATLAS_GLSL}
  ${BEACH_MAP_GLSL}
  ${SWASH_GLSL}
  ${SHADE_GLSL}
  attribute vec4 aStone;   // xy place in the patch 0..1, z rank, w random
  attribute vec3 aPatch;   // xz corner of the patch, y quarter turns
  uniform float uShare;
  uniform float uTime;
  varying vec3 vStoneColor;
  varying vec3 vStoneN;
  varying vec3 vOnStone;
  varying vec3 vWetGi;     // x wet, y shine, z daylight

  vec4 h42(vec2 p) {
    vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }

  void main() {
    vec2 q = aStone.xy - 0.5;
    int turn = int(aPatch.y + 0.5);
    if (turn == 1) q = vec2(-q.y, q.x); else if (turn == 2) q = -q; else if (turn == 3) q = vec2(q.y, -q.x);
    vec2 xz = aPatch.xz + (q + 0.5) * ${PATCH.toFixed(1)};
    vec4 r = h42(floor(xz * 331.0) + 17.0), r2 = h42(floor(xz * 331.0) + 91.0);
    vec3 up;
    float biome;
    vec4 g = groundAt(xz, vec2(0.0), up, biome);
    float dist = length(xz - cameraPosition.xz), h = g.x - ${WATER_LEVEL.toFixed(2)};
    vec4 kind = beachAt(xz);
    float patches = surfNoise(xz * 0.23 + 9.0);

    // On a pebble beach, or a shell or a lone stone near the tide line.
    float stony = clamp(kind.x * 1.15 + (patches - 0.5) * 0.9 * smoothstep(0.03, 0.35, kind.x), 0.0, 1.0) * (1.0 - smoothstep(2.0, ${HIGH.toFixed(1)}, h + (patches - 0.5) * 2.0));
    float line = (h - 0.34 - (surfNoise(xz * 0.35) - 0.5) * 0.22) / 0.10, tide = exp(-line * line) * kind.w;
    float strewn = (0.008 + 0.10 * tide) * smoothstep(0.02, 0.2, h);
    float lone = step(stony * 0.8, r.y); // not one of the pebbles' own
    float there = step(r.y, max(stony * 0.8, strewn + stony * 0.8)) * step(${LOW.toFixed(1)}, h) * step(abs(biome - ${BIOME_IDS.BEACH.toFixed(1)}), 0.5) * step(g.y, 0.05) * step(0.5, g.w) * smoothstep(0.62, 0.8, up.y) * step(0.3, g.z);
    // In a brook and at its edge, in heaps where the water left them.
    float brook = brookAt(xz), inBrook = smoothstep(0.38, 0.52, brook + (r2.x - 0.5) * 0.12);
    float laid = step(r.y, inBrook * mix(0.12, 0.75, smoothstep(0.4, 0.65, surfNoise(xz * 0.9 + 3.0)))) * step(0.3, h) * step(0.5, g.w) * step(0.3, g.z);
    float ofBrook = step(0.5, laid) * (1.0 - step(0.5, there));
    // At a river's edge and under its shallows, as the ground shows them (TriplanarShader).
    float margin = smoothstep(-0.8, -0.35, h) * (1.0 - smoothstep(0.02, 0.22, h + (surfNoise(xz * 0.9) - 0.5) * 0.3)) * (1.0 - smoothstep(0.02, 0.2, kind.w));
    float river = step(r.y, margin * mix(0.05, 0.6, smoothstep(0.35, 0.65, surfNoise(xz * 0.45 + 2.0)))) * step(0.5, g.w) * step(0.3, g.z) * (1.0 - step(0.5, max(there, laid)));
    ofBrook = max(ofBrook, river);
    there = max(max(there, laid), river);
    there *= step(aStone.z, uShare * mix(1.0, 0.5, smoothstep(5.0, ${FAR.toFixed(1)}, dist)));
    there *= 1.0 - smoothstep(${(FAR - 5).toFixed(1)}, ${(FAR - 0.5).toFixed(1)}, dist + r.z * 2.0);

    vStoneColor = vec3(0.0); vStoneN = up; vOnStone = position; vWetGi = vec3(0.0, 0.0, g.z);
    if (there < 0.05) {
      csm_Position = vec3(0.0, -9999.0, 0.0);
      csm_Normal = vec3(0.0, 1.0, 0.0);
    } else {
      float shell = lone * step(0.42, r2.w) * (1.0 - kind.x) * (1.0 - ofBrook);
      // Small at the water, larger up the beach; now and then a big one.
      float size = mix(0.016, 0.034, clamp(h * 0.55 + 0.35 * r.z, 0.0, 1.0)) * mix(0.7, 1.35, r.w) * (1.0 + 0.9 * step(0.94, r2.x)) * there;
      if (ofBrook > 0.5) size = mix(0.018, 0.05, r.w * r.w) * (1.0 + 2.4 * step(0.93, r2.x)) * there;
      vec3 dims = vec3(1.0, mix(0.42, 0.72, r2.y), mix(0.62, 0.95, r2.z)) * size;
      if (shell > 0.5) dims = vec3(0.021, 0.006, 0.017) * mix(0.6, 1.25, r.w) * there;
      // Not a perfect egg: each worn its own way.
      vec3 p = position;
      p *= 1.0 + 0.11 * sin(p.x * 2.1 + r.z * 40.0) + 0.09 * sin(p.z * 2.7 + r2.x * 40.0) + 0.06 * sin(p.y * 3.1 + r.w * 40.0);
      vec3 stood = normalize(up + vec3(r2.y - 0.5, 0.0, r2.w - 0.5) * 0.5);
      float ang = r2.x * 6.2831853;
      vec3 along = normalize(cross(vec3(cos(ang), 0.0, sin(ang)), stood));
      vec3 side = cross(along, stood); // right-handed, or the stones are inside out
      float sunk = mix(0.05, 0.5, r2.z) * dims.y;
      csm_Position = vec3(xz.x, g.x - 0.004, xz.y) + up * sunk + along * p.x * dims.x + stood * p.y * dims.y + side * p.z * dims.z;
      vec3 n = position / dims;
      vStoneN = normalize(along * n.x + stood * n.y + side * n.z);
      csm_Normal = vStoneN;

      vec3 slate = vec3(0.108, 0.110, 0.104), grey = vec3(0.235, 0.232, 0.215), buff = vec3(0.330, 0.255, 0.165), white = vec3(0.520, 0.490, 0.430), rust = vec3(0.205, 0.132, 0.090);
      float pick = r.z + (kind.y - 0.5) * 0.28;
      vStoneColor = pick < 0.24 ? slate : (pick < 0.56 ? grey : (pick < 0.83 ? buff : (pick < 0.96 ? white : rust)));
      vStoneColor *= mix(0.75, 1.2, r2.y);
      if (shell > 0.5) vStoneColor = mix(vec3(0.62, 0.55, 0.46), vec3(0.48, 0.30, 0.23), step(0.72, r2.x)) * mix(0.8, 1.1, r2.y);
      vOnStone = position * (shell > 0.5 ? 9.0 : 1.0) + r.xyz * 7.0;
      float damp = 1.0 - mix(smoothstep(0.02, 0.08, h), smoothstep(0.17, 0.25, h), kind.w), shine = 0.0;
      if (h > -0.1 && h < 0.34) { shine = swashAt(xz, h, uTime, kind.w).z; damp = max(damp, shine); }
      if (ofBrook > 0.5) { damp = 1.0 - smoothstep(0.055, 0.10, sunk + dims.y * 0.6) * 0.8; if (river > 0.5) damp = 1.0 - smoothstep(0.01, 0.05, h + sunk + dims.y); shine = 0.25 * damp; vStoneColor *= vec3(0.80, 0.76, 0.66); }
      vWetGi = vec3(damp, shine, g.z);
    }
  }
`;

/** The stone itself, wet or dry; BrookStones are made of it too. */
export const STONE_FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  uniform sampler3D uNoiseTexture;
  varying vec3 vStoneColor;
  varying vec3 vStoneN;
  varying vec3 vOnStone;
  varying vec3 vWetGi;
  void main() {
    csm_FragNormal = normalize((viewMatrix * vec4(vStoneN, 0.0)).xyz);
    float grain = texture(uNoiseTexture, vOnStone * 0.31).b, cloud = texture(uNoiseTexture, vOnStone * 0.052).r;
    // A pale vein goes straight through one stone in a few, a little bent, wider and thinner on its way.
    float bent = texture(uNoiseTexture, vOnStone * 0.05 + 0.4).g - 0.5, wide = texture(uNoiseTexture, vOnStone * 0.12 + 0.7).r;
    float vein = 1.0 - smoothstep(0.0, 0.004 + 0.022 * smoothstep(0.4, 0.75, wide), abs(fract(dot(vOnStone, vec3(0.082, 0.061, 0.049)) + bent * 0.22) - 0.5));
    vec3 col = vStoneColor * mix(0.78, 1.22, grain) * mix(0.8, 1.2, cloud);
    col = mix(col, col * 1.7 + 0.06, vein * 0.45);
    col *= mix(1.0, 0.52, vWetGi.x);
    float under = smoothstep(-0.5, 0.35, vStoneN.y); // sky reaches little of the side that lies in the others' shade
    csm_DiffuseColor = vec4(col * mix(0.5, 1.0, under), 1.0);
    csm_AO = 1.0 - 0.95 * vWetGi.z * mix(0.35, 1.0, under);
    csm_Roughness = mix(0.78, 0.26, max(vWetGi.x * 0.55, vWetGi.y));
    csm_Metalness = 0.0;
  }
`;

/** One square of stones; shuffled, so any first part of them is an even, thinner square. */
function createPatch(detail: number): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, detail), corners = ball.getAttribute('position');
  // Corners shared between faces: half the work, and round.
  const shape: number[] = [], faces: number[] = [], known = new Map<string, number>();
  for (let i = 0; i < corners.count; i++) {
    const c = [corners.getX(i), corners.getY(i), corners.getZ(i)], key = c.map((v) => v.toFixed(4)).join();
    let at = known.get(key);
    if (at === undefined) { at = shape.length / 3; known.set(key, at); shape.push(...c); }
    faces.push(at);
  }
  ball.dispose();
  const stones = PER_METRE * PATCH * PATCH, points = shape.length / 3;
  const pos = new Float32Array(stones * shape.length), stone = new Float32Array(stones * points * 4), index = new Uint16Array(stones * faces.length);
  let seed = 23;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let b = 0; b < stones; b++) {
    const own = [(0.5 + b * 0.7548776662 + rnd() * 0.16) % 1, (0.5 + b * 0.569840291 + rnd() * 0.16) % 1, (b + 0.5) / stones, rnd()];
    pos.set(shape, b * shape.length);
    for (let i = 0; i < points; i++) stone.set(own, (b * points + i) * 4);
    for (let i = 0; i < faces.length; i++) index[b * faces.length + i] = b * points + faces[i];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(pos.slice(), 3));
  g.setAttribute('aStone', new THREE.BufferAttribute(stone, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

const ROOM = Math.ceil(((FAR + PATCH) * 2 / PATCH) ** 2);

export const BeachStones: React.FC = () => {
  const share = useSettingsStore((s) => s.grassDensity);
  const { sets, material } = useMemo(() => {
    const material = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: STONE_FRAGMENT, roughness: 0.78, metalness: 0,
      uniforms: { uGround: { value: groundAtlas.texture }, uBeach: { value: beachMap.texture }, uShade: { value: woodShade.texture }, uNoiseTexture: { value: getNoiseTexture() }, uTime: sharedUniforms.uTime, uShare: { value: 1 } },
    });
    const sets = [1, 0].map((detail) => {
      const patch = createPatch(detail), geometry = new THREE.InstancedBufferGeometry();
      for (const name of ['position', 'normal', 'aStone']) geometry.setAttribute(name, patch.getAttribute(name));
      geometry.setIndex(patch.getIndex());
      const at = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3);
      geometry.setAttribute('aPatch', at);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      geometry.instanceCount = 1;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.cost = 'beach stones';
      mesh.renderOrder = DRAW_ORDER.grassMiddle;
      mesh.frustumCulled = false; mesh.receiveShadow = true;
      return { geometry, mesh, at };
    });
    return { sets, material };
  }, []);
  const tools = useMemo(() => ({ frustum: new THREE.Frustum(), matrix: new THREE.Matrix4(), sphere: new THREE.Sphere(), counts: [0, 0] }), []);
  useEffect(() => () => { sets.forEach((s) => s.geometry.dispose()); material.dispose(); }, [sets, material]);
  useEffect(() => { (material as unknown as { uniforms: Record<string, THREE.IUniform<number>> }).uniforms.uShare.value = THREE.MathUtils.clamp(share, 0.4, 1); }, [material, share]);

  useFrame(({ camera }) => {
    const { frustum, matrix, sphere, counts } = tools, { x, y, z } = camera.position;
    counts.fill(0);
    const brook = brooks.near(x, z, FAR) !== null;
    if (brook || (y < WATER_LEVEL + HIGH + FAR && y > WATER_LEVEL - 6)) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const c0 = Math.floor((x - FAR) / PATCH), c1 = Math.floor((x + FAR) / PATCH), d0 = Math.floor((z - FAR) / PATCH), d1 = Math.floor((z + FAR) / PATCH);
      for (let j = d0; j <= d1; j++) for (let i = c0; i <= c1; i++) {
        const px = i * PATCH, pz = j * PATCH, mx = px + PATCH / 2, mz = pz + PATCH / 2, away = Math.hypot(mx - x, mz - z);
        if (away > FAR + PATCH) continue;
        let lo = Infinity, hi = -Infinity, beach = false;
        for (let a = 0; a <= PATCH; a++) for (let b = 0; b <= PATCH; b++) {
          const o = groundAtlas.at(px + a, pz + b);
          if (o < 0) continue;
          lo = Math.min(lo, groundAtlas.data[o]); hi = Math.max(hi, groundAtlas.data[o]);
          beach ||= groundAtlas.biome(o) === BIOME_IDS.BEACH;
        }
        const river = lo < WATER_LEVEL + 0.35 && hi > WATER_LEVEL - 0.8;
        if (!river && (!beach || hi < WATER_LEVEL + LOW || lo > WATER_LEVEL + HIGH) && !(brook && hi > lo - 1 && brooks.near(mx, mz, PATCH) !== null)) continue;
        sphere.center.set(mx, (lo + hi) / 2, mz); sphere.radius = Math.hypot(PATCH * 0.75, (hi - lo) / 2 + 0.1);
        if (!frustum.intersectsSphere(sphere)) continue;
        const set = away < NEAR ? 0 : 1, n = counts[set];
        if (n >= ROOM) continue;
        (sets[set].at.array as Float32Array).set([px, Math.abs(Math.imul(i * 73856093 ^ j * 19349663, 0x5bd1e995) >>> 13) % 4, pz], n * 3);
        counts[set] = n + 1;
      }
    }
    sets.forEach(({ geometry, mesh, at }, k) => {
      geometry.instanceCount = Math.max(1, counts[k]);
      mesh.visible = counts[k] > 0; // (not its layers: the warm-up makes things visible, or the first beach would build the shader)
      if (!counts[k]) return;
      at.clearUpdateRanges(); at.addUpdateRange(0, counts[k] * 3); at.needsUpdate = true;
    });
  });

  return <>{sets.map((s, i) => <primitive key={i} object={s.mesh} />)}</>;
};
