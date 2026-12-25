import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { shaderMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { TerrainService } from '@features/terrain/logic/terrainService';
import type { HeartPlace } from './heartPlace';

/** How far off the light of a hollow is first seen coming over the land (m), and the length of one piece of its way. */
const FAR = 150, STEP = 2.2, STRANDS = 3;

const VERT = /* glsl */ `
  attribute vec3 aAlong;  // which way the thread runs here
  attribute vec3 aThread; // metres from the root, side (-1, 1), which strand
  varying vec3 vThread;
  varying float vFar;
  void main() {
    vThread = aThread;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 along = mat3(modelViewMatrix) * aAlong;
    vec3 across = cross(mv.xyz, along);
    // Never thinner than a line of the picture, however far.
    mv.xyz += across / max(length(across), 1e-4) * aThread.y * max(0.045, -mv.z * 0.0022);
    vFar = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uShine;
  uniform float uHead;  // how far from the root its front still is (m)
  uniform float uStays; // how much of it is left once it has arrived
  varying vec3 vThread;
  varying float vFar;
  void main() {
    float core = exp(-vThread.y * vThread.y * 5.0);
    float behind = vThread.x - uHead; // it comes from afar: what is farther out has been passed
    float crest = exp(-max(behind, 0.0) * 0.16) * smoothstep(-1.2, 0.0, behind);
    float beads = 0.55 + 0.45 * sin(vThread.x * 0.7 + uTime * 2.4 + vThread.z * 2.1);
    float rest = step(0.0, behind) * uStays * beads * (1.0 - smoothstep(25.0, 140.0, vThread.x));
    float a = core * (crest * 1.5 * smoothstep(0.2, 3.0, uHead) + rest * 0.4) * smoothstep(0.0, 2.5, vThread.x) * (1.0 - smoothstep(125.0, 150.0, vThread.x)) * smoothstep(0.3, 1.6, vFar);
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(vec3(0.123, 0.791, 0.687), vec3(0.75, 1.0, 0.95), core * crest * 0.6) * a * 1.5 * uShine, a * uShine);
  }
`;

/**
 * The light a woken hollow sends to one root of the Heart: a few thin threads low
 * over the ground, from the way the hollow lies. `head` moves it (0 far off .. 1 at
 * the root), written each frame by the tree.
 */
export const HeartThread: React.FC<{ at: HeartPlace; /** The tip of the root. */ to: readonly [number, number, number]; /** Bearing the light comes from (radians, x = cos). */ from: number; head: { value: number }; /** 0..1: the tree is awake, and needs none of it any more. */ spent: { value: number }; shine: { value: number } }> = ({ at, to, from, head, spent, shine }) => {
  const geometry = useMemo(() => {
    const pos: number[] = [], along: number[] = [], thread: number[] = [], index: number[] = [];
    const out = Math.atan2(to[2], to[0]), turn = Math.atan2(Math.sin(from - out), Math.cos(from - out)), n = Math.round(FAR / STEP);
    // The way itself, once: out along the root, then round toward the hollow.
    const way: THREE.Vector3[] = [new THREE.Vector3(...to)];
    for (let i = 1; i <= n; i++) {
      const t = i / n, a = out + turn * Math.min(1, t * 2.2), last = way[i - 1], x = last.x + Math.cos(a) * STEP, z = last.z + Math.sin(a) * STEP;
      way.push(new THREE.Vector3(x, TerrainService.getHeightAt(at.x + x, at.z + z) - at.y, z));
    }
    for (let s = 0; s < STRANDS; s++) {
      const first = pos.length / 3, points = way.map((p, i) => {
        const before = way[Math.max(0, i - 1)], after = way[Math.min(n, i + 1)], dx = after.x - before.x, dz = after.z - before.z, l = Math.hypot(dx, dz) || 1;
        const wide = Math.min(1, i / 4), off = Math.sin(i * 0.55 + s * 2.1) * 0.5 * wide, up = 0.12 + (0.32 + 0.22 * Math.sin(i * 0.42 + s * 2.6)) * wide;
        // Over whatever rises between two of its points.
        return new THREE.Vector3(p.x - (dz / l) * off, Math.max(p.y, (before.y + after.y) / 2) + up, p.z + (dx / l) * off);
      });
      points.forEach((p, i) => {
        const d = points[Math.min(n, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
        for (const side of [-1, 1]) { pos.push(p.x, p.y, p.z); along.push(d.x, d.y, d.z); thread.push(i * STEP, side, s); }
        if (i < n) { const k = first + i * 2; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 3));
    g.setAttribute('aThread', new THREE.Float32BufferAttribute(thread, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }, [at, to, from]);
  const material = useMemo(() => shaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: sharedUniforms.uTime, uHead: { value: FAR }, uStays: { value: 0 }, uShine: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false, fleeting: true,
  }), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    material.uniforms.uHead.value = FAR * (1 - head.value) - 0.01;
    material.uniforms.uShine.value = 0.35 + 0.65 * shine.value;
    material.uniforms.uStays.value = THREE.MathUtils.smoothstep(head.value, 0.2, 1) * (1 - THREE.MathUtils.smoothstep(spent.value, 0.3, 0.9));
  });
  return <mesh geometry={geometry} material={material} userData={{ cost: 'the Heart' }} />;
};
