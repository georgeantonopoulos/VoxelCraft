import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { shutHere } from '@/state/openMouths';
import { useFrame, useThree } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { WATER_LEVEL } from '@/constants';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { createFarTreeGeometry, createFarTreeMaterial, getFarTreeSheet } from '@features/flora/trees/farTrees';
import { beforeWater, createFarWaterMaterial } from '../materials/WaterMaterial';
import type { WorldType } from '../logic/BiomeManager';
import { FAR_TILE, healTile, type FarTile } from '../logic/farLand';
import { healedLand } from '../logic/healedLand';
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
  void main() {
    vTint = aTint;
    vBiomeId = aBiome;
    vUp = normal;
    vAt = position;
    csm_Position = vAt;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uRain;
  varying vec4 vTint;
  varying vec3 vAt;
  varying vec3 vUp;
  varying float vBiomeId;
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
    Meadow m = meadowAt(vAt.xz, vBiomeId);
    vec3 sward = farSward(m, vAt.xz);
    vec3 bare = vTint.rgb * mix(0.72, 1.22, a) * mix(0.84, 1.12, b) * mix(1.0, farMottle(vAt.xz), 0.45);
    // The border between turf and bare ground wanders instead of following the grid.
    float turf = smoothstep(0.35, 0.65, vTint.a + (a - 0.5) * 0.5 * step(0.02, vTint.a) * step(vTint.a, 0.98));
    csm_DiffuseColor = vec4(mix(bare, sward, turf) * mix(1.0, 0.6, uRain * 0.7), 1.0);
    csm_Roughness = mix(0.92, 0.6, uRain * 0.6);
    csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  }
`;

interface Slot { step: number; meshes: THREE.Mesh[]; /** Greens what woken hollows gave life; none where no hollow drained the ground. */ heal: (() => void) | null }
/** Seconds between looks at the far ground while a hollow's life spreads. */
const HEAL_EVERY = 15;

const dropSlot = (slot: Slot): void => slot.meshes.forEach((mesh) => {
  mesh.removeFromParent();
  if (mesh.geometry !== waterSquare) mesh.geometry.dispose();
});

/** One tile of sea. */
const waterSquare = new THREE.PlaneGeometry(FAR_TILE, FAR_TILE).rotateX(-Math.PI / 2).translate(FAR_TILE / 2, 0, FAR_TILE / 2);

const tileKey = (x: number, z: number): string => `${x},${z}`;

export const FarLand: React.FC<{ seed?: number; worldType: WorldType }> = ({ seed, worldType }) => {
  const gl = useThree((s) => s.gl);
  const group = useRef<THREE.Group>(null);
  const [treeMaterial, setTreeMaterial] = useState<THREE.Material | null>(null);

  const material = useMemo(() => litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, metalness: 0,
    uniforms: { uGround: { value: groundAtlas.texture }, uMeadowMap: { value: getMeadowMap() }, uRain: sharedUniforms.uRain },
  }), []);
  useEffect(() => () => material.dispose(), [material]);
  const water = useMemo(() => createFarWaterMaterial(), []);
  useEffect(() => () => water.dispose(), [water]);

  useEffect(() => {
    let gone = false;
    void getFarTreeSheet(gl).then((sheet) => { if (!gone) setTreeMaterial(createFarTreeMaterial(sheet, true)); });
    return () => { gone = true; };
  }, [gl]);
  useEffect(() => () => { treeMaterial?.dispose(); }, [treeMaterial]);

  const work = useMemo(() => ({ slots: new Map<string, Slot>(), asked: new Map<string, number>(), inFlight: 0, tile: '', worker: null as Worker | null, healed: -1, healWait: 0, healing: false, queue: [] as { x: number; z: number; d: number }[] }), []);

  useEffect(() => {
    if (!treeMaterial) return;
    const worker = new Worker(new URL('../workers/farLand.worker.ts', import.meta.url), { type: 'module' });
    work.worker = worker;
    worker.postMessage({ type: 'CONFIGURE', payload: { seed, worldType, shut: shutHere() } });
    worker.onmessage = (e: MessageEvent<FarLandReply>) => {
      const { request, tile, error } = e.data;
      work.inFlight--;
      const key = tileKey(request.tx, request.tz);
      if (error) { console.error('[FarLand]', error); return; }
      if (!tile || !group.current || work.asked.get(key) !== request.step) return;
      const old = work.slots.get(key);
      if (old) dropSlot(old);
      work.slots.set(key, build(tile, request.step));
    };
    const build = (tile: FarTile, step: number): Slot => {
      const lifeAt = (x: number, z: number) => healedLand.at(x, z), drained = healTile(tile, lifeAt);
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
      const meshes: THREE.Mesh[] = [ground];
      if (tile.trees.length > 0) {
        const trees = new THREE.Mesh(createFarTreeGeometry(tile.trees), treeMaterial);
        trees.castShadow = trees.receiveShadow = true;
        trees.userData.cost = 'far trees';
        trees.renderOrder = DRAW_ORDER.farTrees;
        group.current?.add(trees);
        meshes.push(trees);
      }
      if (tile.minY < WATER_LEVEL) {
        const sea = new THREE.Mesh(waterSquare, water);
        sea.position.set(tile.positions[0], WATER_LEVEL, tile.positions[2]);
        sea.userData.cost = 'far water';
        sea.onBeforeRender = beforeWater;
        sea.renderOrder = DRAW_ORDER.farWater;
        group.current?.add(sea);
        meshes.push(sea);
      }
      return { step, meshes, heal: drained ? () => { healTile(tile, lifeAt); g.getAttribute('aTint').needsUpdate = true; } : null };
    };
    return () => {
      worker.terminate();
      work.worker = null;
      work.slots.forEach(dropSlot);
      work.slots.clear();
      work.asked.clear();
      work.queue = [];
      work.inFlight = 0;
      work.tile = '';
    };
  }, [seed, worldType, material, water, treeMaterial, work]);

  useFrame(({ camera }, delta) => {
    if (!work.worker) return;
    work.healWait -= delta;
    if (work.healed !== healedLand.version || work.healWait < 0) {
      // Once more after the last has come to rest, however long ago that was.
      const spreading = healedLand.spreading().length > 0;
      if (work.healed !== healedLand.version || spreading || work.healing) work.slots.forEach((slot) => slot.heal?.());
      work.healing = spreading;
      work.healed = healedLand.version; work.healWait = HEAL_EVERY;
    }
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
        dropSlot(slot);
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
