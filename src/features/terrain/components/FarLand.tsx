import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { WATER_LEVEL } from '@/constants';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { createFarTreeGeometry, createFarTreeMaterials, getFarTreeSheet, type FarTreeMaterials } from '@features/flora/trees/farTrees';
import type { WorldType } from '../logic/BiomeManager';
import { FAR_TILE, type FarTile } from '../logic/farLand';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { getMeadowMap } from '../logic/meadowMap';
import { MEADOW_TINT_GLSL } from '../shaders/meadowTint';
import type { FarLandReply } from '../workers/farLand.worker';

/**
 * The world past the loaded chunks, out to about two kilometres: a coarse
 * height field in square tiles, finer near the player, with the trees that
 * stand on it. Where a real chunk is loaded it steps aside.
 */
const RADIUS = 8;       // tiles
const TREE_RADIUS = 3;  // tiles with single trees
const stepFor = (d: number): number => (d <= 1 ? 4 : d <= 3 ? 8 : 16);

const VERTEX = /* glsl */ `
  attribute vec4 aTint;
  attribute float aBiome;
  varying vec4 vTint;
  varying vec3 vAt;
  varying vec3 vUp;
  varying float vBiomeId;
  varying float vBed;
  void main() {
    vTint = aTint;
    vBiomeId = aBiome;
    vBed = position.y;
    vUp = normal;
    // Land under the sea is drawn as the sea.
    vAt = vec3(position.x, max(position.y, ${WATER_LEVEL.toFixed(2)}), position.z);
    csm_Position = vAt;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uRain;
  uniform float uTime;
  varying vec4 vTint;
  varying vec3 vAt;
  varying vec3 vUp;
  varying float vBiomeId;
  varying float vBed;
  ${AIR_BLOCK_GLSL}
  ${GROUND_ATLAS_GLSL}
  ${MEADOW_TINT_GLSL}
  void main() {
    vec2 off = abs(vAt.xz - airEye.xz);
    // Give way to real ground, but reach two metres under its edge so no gap shows.
    if (max(off.x, off.y) < 124.0) {
      ivec2 p = ivec2(floor(vAt.xz));
      float near = min(min(groundTexel(p + ivec2(2, 0)).x, groundTexel(p - ivec2(2, 0)).x), min(groundTexel(p + ivec2(0, 2)).x, groundTexel(p - ivec2(0, 2)).x));
      if (near > -900.0) discard;
    }
    float dist = length(vAt - cameraPosition);
    vec3 N = normalize(vUp);
    float a = texture(uMeadowMap, vAt.xz / 61.0).g;
    float b = texture(uMeadowMap, vAt.xz / 410.0 + 0.3).r;
    if (vBed < ${WATER_LEVEL.toFixed(2)}) {
      // Far water: sky in it, bed showing through at the edge.
      float depth = ${WATER_LEVEL.toFixed(2)} - vBed;
      vec3 bed = vTint.rgb * exp(-depth * vec3(1.3, 0.55, 0.45));
      vec2 w = vec2(texture(uMeadowMap, vAt.xz / 37.0 + uTime * 0.004).g, texture(uMeadowMap, vAt.zx / 29.0 - uTime * 0.005).b) - 0.5;
      csm_DiffuseColor = vec4(mix(vec3(0.010, 0.030, 0.034), bed * 0.6, exp(-depth * 0.7)), 1.0);
      csm_Roughness = 0.12 + 0.18 * smoothstep(100.0, 900.0, dist);
      csm_FragNormal = normalize((viewMatrix * vec4(normalize(vec3(w.x * 0.12, 1.0, w.y * 0.12)), 0.0)).xyz);
    } else {
      Meadow m = meadowAt(vAt.xz, vBiomeId);
      vec3 sward = farSward(m, vAt.xz);
      vec3 bare = vTint.rgb * mix(0.72, 1.22, a) * mix(0.84, 1.12, b) * mix(1.0, farMottle(vAt.xz), 0.45);
      // The border between turf and bare ground wanders instead of following the grid.
      float turf = smoothstep(0.35, 0.65, vTint.a + (a - 0.5) * 0.5 * step(0.02, vTint.a) * step(vTint.a, 0.98));
      csm_DiffuseColor = vec4(mix(bare, sward, turf) * mix(1.0, 0.6, uRain * 0.7), 1.0);
      csm_Roughness = mix(0.92, 0.6, uRain * 0.6);
      csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  }
`;

interface Slot { step: number; ground: THREE.Mesh; trees: THREE.Mesh | null }

const tileKey = (x: number, z: number): string => `${x},${z}`;

export const FarLand: React.FC<{ seed?: number; worldType: WorldType }> = ({ seed, worldType }) => {
  const gl = useThree((s) => s.gl);
  const group = useRef<THREE.Group>(null);
  const [treeMaterials, setTreeMaterials] = useState<FarTreeMaterials | null>(null);

  const material = useMemo(() => new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, metalness: 0,
    uniforms: { uGround: { value: groundAtlas.texture }, uMeadowMap: { value: getMeadowMap() }, uRain: sharedUniforms.uRain, uTime: sharedUniforms.uTime },
  }), []);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    let gone = false;
    void getFarTreeSheet(gl).then((sheet) => { if (!gone) setTreeMaterials(createFarTreeMaterials(sheet, true)); });
    return () => { gone = true; };
  }, [gl]);
  useEffect(() => () => { treeMaterials?.card.dispose(); treeMaterials?.depth.dispose(); }, [treeMaterials]);

  const work = useMemo(() => ({ slots: new Map<string, Slot>(), asked: new Map<string, number>(), inFlight: 0, tile: '', worker: null as Worker | null, queue: [] as { x: number; z: number; d: number }[] }), []);

  useEffect(() => {
    if (!treeMaterials) return;
    const worker = new Worker(new URL('../workers/farLand.worker.ts', import.meta.url), { type: 'module' });
    work.worker = worker;
    worker.postMessage({ type: 'CONFIGURE', payload: { seed, worldType } });
    const drop = (slot: Slot) => {
      for (const mesh of [slot.ground, slot.trees]) { if (mesh) { mesh.removeFromParent(); mesh.geometry.dispose(); } }
    };
    worker.onmessage = (e: MessageEvent<FarLandReply>) => {
      const { request, tile, error } = e.data;
      work.inFlight--;
      const key = tileKey(request.tx, request.tz);
      if (error) { console.error('[FarLand]', error); return; }
      if (!tile || !group.current || work.asked.get(key) !== request.step) return;
      const old = work.slots.get(key);
      if (old) drop(old);
      work.slots.set(key, build(tile, request.step));
    };
    const build = (tile: FarTile, step: number): Slot => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(tile.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(tile.normals, 3));
      g.setAttribute('aTint', new THREE.BufferAttribute(tile.tint, 4));
      g.setAttribute('aBiome', new THREE.BufferAttribute(tile.biome, 1));
      g.setIndex(new THREE.BufferAttribute(tile.indices, 1));
      g.computeBoundingSphere();
      const ground = new THREE.Mesh(g, material);
      ground.receiveShadow = true;
      ground.userData.cost = 'far land';
      ground.renderOrder = DRAW_ORDER.farLand;
      group.current?.add(ground);
      let trees: THREE.Mesh | null = null;
      if (tile.trees.length > 0) {
        trees = new THREE.Mesh(createFarTreeGeometry(tile.trees), treeMaterials.card);
        trees.customDepthMaterial = treeMaterials.depth;
        trees.castShadow = trees.receiveShadow = true;
        trees.userData.cost = 'far trees';
        trees.renderOrder = DRAW_ORDER.farTrees;
        group.current?.add(trees);
      }
      return { step, ground, trees };
    };
    return () => {
      worker.terminate();
      work.worker = null;
      work.slots.forEach(drop);
      work.slots.clear();
      work.asked.clear();
      work.queue = [];
      work.inFlight = 0;
      work.tile = '';
    };
  }, [seed, worldType, material, treeMaterials, work]);

  useFrame(({ camera }) => {
    if (!work.worker) return;
    const px = Math.floor(camera.position.x / FAR_TILE), pz = Math.floor(camera.position.z / FAR_TILE);
    const here = tileKey(px, pz);
    if (here !== work.tile) {
      work.tile = here;
      work.queue = [];
      for (let dz = -RADIUS; dz <= RADIUS; dz++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dz));
        if (work.asked.get(tileKey(px + dx, pz + dz)) !== stepFor(d)) work.queue.push({ x: px + dx, z: pz + dz, d });
      }
      work.queue.sort((a, b) => b.d - a.d); // nearest last: taken from the end
      work.slots.forEach((slot, key) => {
        const [x, z] = key.split(',').map(Number);
        if (Math.max(Math.abs(x - px), Math.abs(z - pz)) <= RADIUS + 1) return;
        for (const mesh of [slot.ground, slot.trees]) { if (mesh) { mesh.removeFromParent(); mesh.geometry.dispose(); } }
        work.slots.delete(key);
        work.asked.delete(key);
      });
    }
    while (work.inFlight < 3 && work.queue.length > 0) {
      const next = work.queue.pop()!;
      const step = stepFor(next.d);
      work.asked.set(tileKey(next.x, next.z), step);
      work.inFlight++;
      work.worker.postMessage({ type: 'TILE', payload: { tx: next.x, tz: next.z, step, trees: next.d <= TREE_RADIUS } });
    }
    (window as unknown as { __farLand?: unknown }).__farLand = { tiles: work.slots.size, waiting: work.queue.length + work.inFlight };
  });

  return <group ref={group} />;
};
