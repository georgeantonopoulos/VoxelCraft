import { crowds } from '@core/render/crowd';
import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { shutHere } from '@/state/openMouths';
import { useFrame, useThree } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { WATER_LEVEL } from '@/constants';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { CARD_ROWS, cardTroop, createFarTreeMaterial, farTreeQuad, getFarTreeSheet } from '@features/flora/trees/farTrees';
import { beforeWater, createFarWaterMaterial } from '../materials/WaterMaterial';
import type { WorldType } from '../logic/BiomeManager';
import { FAR_TILE, healTile, type FarTile } from '../logic/farLand';
import { healedLand } from '../logic/healedLand';
import { GROUND_ATLAS_GLSL, groundAtlas } from '../logic/groundAtlas';
import { getMeadowMap } from '../logic/meadowMap';
import { MEADOW_TINT_GLSL } from '../shaders/meadowTint';
import { ROCK_GLSL } from '../shaders/rock';
import { getNoiseTexture } from '@core/memory/sharedResources';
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
  uniform highp sampler3D uNoiseTexture;
  ${ROCK_GLSL}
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
    // Steep ground is rock (farLand.ts): its beds, stains and largest blocks, as they are close by.
    float steep = sqrt(max(1.0 - N.y * N.y, 0.0)) / max(N.y, 0.05);
    float rock = clamp((steep - 0.7) / 0.45, 0.0, 1.0);
    if (rock > 0.01) {
      float y = bedLevel(vAt), hard = smoothstep(0.40, 0.60, bedAt(vAt, y));
      vec3 face = bare * bedTone(vAt, y, hard) / 0.55 * mix(1.0, 0.55, rockStain(vAt) * 0.7);
      vec3 n = N; float open = 1.0;
      broken(vec3(vAt.x, y, vAt.z) + (texture(uNoiseTexture, vAt * 0.03).rgb - 0.5) * vec3(3.0, 1.2, 3.0), N, vec3(8.0, 2.6, 7.0), 0.8 * (1.0 - smoothstep(260.0, 520.0, dist)), texture(uNoiseTexture, vAt * 0.045 + 0.6).g, face, n, open);
      bare = mix(bare, face * mix(1.0, open, 0.5), rock);
      N = normalize(mix(N, n, rock));
    }
    // The border between turf and bare ground wanders instead of following the grid.
    float turf = smoothstep(0.35, 0.65, vTint.a + (a - 0.5) * 0.5 * step(0.02, vTint.a) * step(vTint.a, 0.98));
    csm_DiffuseColor = vec4(mix(bare, sward, turf) * mix(1.0, 0.6, uRain * 0.7), 1.0);
    csm_Roughness = mix(0.92, 0.6, uRain * 0.6);
    csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  }
`;

interface Slot { step: number; tile: FarTile; leave: () => void; /** Greens what woken hollows gave life; none where no hollow drained the ground. */ heal: (() => void) | null }
/** Seconds between looks at the far ground while a hollow's life spreads. */
const HEAL_EVERY = 15;
/** So many tiles along each side are drawn as one piece of land. */
const PIECE = 4;

/** One geometry of all these tiles. */
const joined = (tiles: FarTile[]): THREE.BufferGeometry => {
  const verts = tiles.reduce((n, t) => n + t.biome.length, 0), corners = tiles.reduce((n, t) => n + t.indices.length, 0);
  const position = new Float32Array(verts * 3), normal = new Float32Array(verts * 3), tint = new Float32Array(verts * 4), biome = new Float32Array(verts), index = new Uint32Array(corners);
  let v = 0, c = 0;
  for (const t of tiles) {
    position.set(t.positions, v * 3); normal.set(t.normals, v * 3); tint.set(t.tint, v * 4); biome.set(t.biome, v);
    for (let i = 0; i < t.indices.length; i++) index[c + i] = t.indices[i] + v;
    v += t.biome.length; c += t.indices.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4));
  g.setAttribute('aBiome', new THREE.BufferAttribute(biome, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
};

/** The sea over all tiles that reach under its level. */
const seaOver = (tiles: FarTile[]): THREE.BufferGeometry => {
  const position = new Float32Array(tiles.length * 12), normal = new Float32Array(tiles.length * 12), uv = new Float32Array(tiles.length * 8), index = new Uint32Array(tiles.length * 6);
  tiles.forEach((t, n) => {
    const x = t.positions[0], z = t.positions[2];
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b], k) => {
      position.set([x + a * FAR_TILE, WATER_LEVEL, z + b * FAR_TILE], n * 12 + k * 3);
      normal.set([0, 1, 0], n * 12 + k * 3);
      uv.set([a, 1 - b], n * 8 + k * 2);
    });
    index.set([0, 2, 1, 2, 3, 1].map((k) => k + n * 4), n * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
};

const pieceKey = (key: string): string => key.split(',').map((n) => Math.floor(Number(n) / PIECE)).join(',');
const tileKey = (x: number, z: number): string => `${x},${z}`;

export const FarLand: React.FC<{ seed?: number; worldType: WorldType }> = ({ seed, worldType }) => {
  const gl = useThree((s) => s.gl);
  const group = useRef<THREE.Group>(null);
  const [treeMaterial, setTreeMaterial] = useState<THREE.Material | null>(null);

  const material = useMemo(() => litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, metalness: 0,
    uniforms: { uGround: { value: groundAtlas.texture }, uMeadowMap: { value: getMeadowMap() }, uRain: sharedUniforms.uRain, uNoiseTexture: { value: getNoiseTexture() } },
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

  const work = useMemo(() => ({ slots: new Map<string, Slot>(), asked: new Map<string, number>(), inFlight: 0, tile: '', worker: null as Worker | null, healed: -1, healWait: 0, healing: false, pieces: new Map<string, THREE.Mesh>(), stale: new Set<string>(), sea: null as THREE.Mesh | null, seaStale: false, seaWait: 0, queue: [] as { x: number; z: number; d: number }[] }), []);

  useEffect(() => {
    if (!treeMaterial) return;
    const worker = new Worker(new URL('../workers/farLand.worker.ts', import.meta.url), { type: 'module' });
    work.worker = worker;
    worker.postMessage({ type: 'CONFIGURE', payload: { seed, worldType, shut: shutHere() } });
    worker.onmessage = (e: MessageEvent<FarLandReply>) => {
      const { request, tile, error } = e.data;
      work.inFlight--;
      const key = tileKey(request.tx, request.tz);
      if (error) { console.error('[FarLand]', error); work.asked.delete(key); return; }
      if (!tile || !group.current || work.asked.get(key) !== request.step) return;
      const old = work.slots.get(key);
      old?.leave();
      work.slots.set(key, build(key, tile, request.step));
    };
    const build = (key: string, tile: FarTile, step: number): Slot => {
      const lifeAt = (x: number, z: number) => healedLand.at(x, z), drained = healTile(tile, lifeAt);
      const { trees } = tile;
      work.stale.add(pieceKey(key));
      work.seaStale = true;
      const leave = trees.length === 0 ? () => {} : crowds.join('cards far', () => ({ layout: CARD_ROWS, cost: 'far trees', parts: [{ geometry: farTreeQuad, material: treeMaterial, order: DRAW_ORDER.farTrees }] }), cardTroop(trees));
      return { step, tile, leave, heal: drained ? () => { healTile(tile, lifeAt); work.stale.add(pieceKey(key)); } : null };
    };
    return () => {
      worker.terminate();
      work.worker = null;
      work.slots.forEach((slot) => slot.leave());
      work.slots.clear();
      [...work.pieces.values(), ...(work.sea ? [work.sea] : [])].forEach((m) => { m.removeFromParent(); m.geometry.dispose(); });
      work.pieces.clear();
      work.stale.clear();
      work.sea = null;
      crowds.drop('cards far');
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
        slot.leave();
        work.stale.add(pieceKey(key));
        work.seaStale = true;
        work.slots.delete(key);
        work.asked.delete(key);
      });
    }
    // One piece a frame, and while tiles keep coming in only when no more are on their way to it.
    for (const key of work.stale) {
      const tiles: FarTile[] = [];
      let waits = false;
      const [bx, bz] = key.split(',').map(Number);
      for (let z = bz * PIECE; z < (bz + 1) * PIECE; z++) for (let x = bx * PIECE; x < (bx + 1) * PIECE; x++) {
        const slot = work.slots.get(tileKey(x, z)), asked = work.asked.get(tileKey(x, z));
        if (slot) tiles.push(slot.tile);
        waits ||= asked !== undefined && asked !== slot?.step;
      }
      if (waits) continue;
      work.stale.delete(key);
      let piece = work.pieces.get(key);
      piece?.geometry.dispose();
      if (!tiles.length) { piece?.removeFromParent(); work.pieces.delete(key); break; }
      if (!piece) {
        work.pieces.set(key, piece = new THREE.Mesh(undefined, material));
        piece.receiveShadow = true;
        piece.userData.cost = 'far land';
        piece.renderOrder = DRAW_ORDER.farLand;
        group.current?.add(piece);
      }
      piece.geometry = joined(tiles);
      break;
    }
    // While land keeps coming in, twice a second is often enough.
    work.seaWait -= delta;
    if (work.seaStale && (work.inFlight === 0 || work.seaWait <= 0)) {
      work.seaWait = 0.5;
      work.seaStale = false;
      const wet = [...work.slots.values()].map((slot) => slot.tile).filter((tile) => tile.minY < WATER_LEVEL);
      work.sea?.geometry.dispose();
      if (!work.sea) {
        work.sea = new THREE.Mesh(undefined, water);
        work.sea.frustumCulled = false;
        work.sea.userData.cost = 'far water';
        work.sea.onBeforeRender = beforeWater;
        work.sea.renderOrder = DRAW_ORDER.farWater;
        group.current?.add(work.sea);
      }
      work.sea.visible = wet.length > 0;
      work.sea.geometry = seaOver(wet);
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
