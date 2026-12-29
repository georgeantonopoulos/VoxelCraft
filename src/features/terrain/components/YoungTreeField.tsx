import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CHUNK_SIZE_XZ, GEN_VERSION } from '@/constants';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { treeRotationY } from '@features/flora/logic/treeInstance';
import { getTreeLeafMaterial, getTreeWoodMaterial } from '@features/flora/trees/treeMaterials';
import { shapeOf, treeSize, youngTrees } from '@features/flora/trees/youngTrees';
import { addFelledStumps, treeRecordIndex } from '@state/pickupKeys';
import type { ChunkState } from '@/types';

/** Different plants of each kind and stage, and how many of one there is room for. */
const VARIANTS = 3, ROOM = 120;
/** Drawn this far (m). */
const FAR = 70;
/** A sapling becomes a tree, and a tree a bigger one, when nobody stands this close (m). */
const UNSEEN = 45;
/** Seconds between looks at them, and between seeds on the wind. */
const EVERY = 2, WIND_EVERY = 45;
/** A tree changes size in steps of this. */
const STEP = 0.05;
/** How far a grown tree is sunk into the ground (as `treeSink` on gentle ground). */
const SUNK = 0.2;

interface Stand { wood: THREE.InstancedMesh; leaves: THREE.InstancedMesh }

/** Draws the trees that are still growing, and hands the grown ones to their chunks. The rules are `youngTrees`. */
export const YoungTreeField: React.FC<{ seed: number; worldType: string; showChunk: (key: string, chunk: ChunkState) => void }> = ({ seed, worldType, showChunk }) => {

  const group = useMemo(() => new THREE.Group(), []);
  const stands = useRef(new Map<string, Stand>());
  useEffect(() => () => {
    // Geometry and materials are shared with every other tree: only the instances are ours.
    for (const s of stands.current.values()) { group.remove(s.wood, s.leaves); s.wood.dispose(); s.leaves.dispose(); }
    stands.current.clear();
  }, [group]);

  // Chunks that have just come in take their trees at once, however near.
  const fresh = useRef(new Set<string>());
  const arrived = useRef(false);
  useEffect(() => { arrived.current = true; return youngTrees.kept.bind(seed, worldType); }, [seed, worldType]);
  useEffect(() => chunkDataManager.on('chunk-generated', ({ key }) => { fresh.current.add(key); }), []);

  const at = useRef({ x: 1e9, z: 1e9, version: -1, wait: 0, wind: 20 });
  useFrame(({ camera }, delta) => {
    const a = at.current, { x, z } = camera.position, now = Date.now();
    a.wait -= delta; a.wind -= delta;
    if (a.wind <= 0) { a.wind = WIND_EVERY * (0.6 + Math.random() * 0.8); blow(x, z); }
    if (a.wait <= 0) { a.wait = EVERY; youngTrees.tend(now); hand(x, z, now); a.version = -1; }
    if (a.version === youngTrees.kept.version && Math.hypot(x - a.x, z - a.z) < 4) return;
    Object.assign(a, { x, z, version: youngTrees.kept.version });
    draw(x, z, now);
  });

  /** A seed from one of the trees around, some way down the wind. */
  const blow = (x: number, z: number) => {
    const key = `${Math.floor(x / CHUNK_SIZE_XZ) + Math.floor(Math.random() * 3) - 1},${Math.floor(z / CHUNK_SIZE_XZ) + Math.floor(Math.random() * 3) - 1}`;
    const chunk = chunkDataManager.getChunk(key), trees = chunk?.treePositions;
    if (!chunk || !trees?.length) return;
    const o = Math.floor(Math.random() * (trees.length / 5)) * 5, far = 4 + Math.random() ** 2 * 22, side = (Math.random() - 0.5) * far * 0.9;
    youngTrees.sow(trees[o + 3], chunk.cx * CHUNK_SIZE_XZ + trees[o] + 0.92 * far - 0.38 * side, chunk.cz * CHUNK_SIZE_XZ + trees[o + 2] + 0.38 * far + 0.92 * side, 'wind');
  };

  /** Grown ones join the trees of their chunk: from then on they are felled, sat in and stood under like any other. */
  const hand = (x: number, z: number, now: number) => {
    const waiting = new Set<string>();
    const byChunk = new Map<string, { trees: number[][]; stumps: number[] }>();
    for (const t of youngTrees.all) {
      const size = t.felled ?? treeSize(t, now), far = Math.hypot(t.x - x, t.z - z);
      if (size === 0) continue;
      const cx = Math.floor(t.x / CHUNK_SIZE_XZ), cz = Math.floor(t.z / CHUNK_SIZE_XZ), key = `${cx},${cz}`;
      if (t.gen !== GEN_VERSION) { if (fresh.current.has(key)) waiting.add(key); continue; } // its new ground is not known yet
      const there = byChunk.get(key) ?? { trees: [], stumps: [] };
      byChunk.set(key, there);
      const row = [t.x - cx * CHUNK_SIZE_XZ, t.y - SUNK, t.z - cz * CHUNK_SIZE_XZ, t.type, Math.round(size / STEP) * STEP];
      if (t.felled) there.stumps.push(...row);
      else if (far > UNSEEN || (far > 2.5 && (arrived.current || fresh.current.has(key)))) // never around whoever stands there
        there.trees.push(row);
    }
    for (const [key, { trees, stumps }] of byChunk) {
      const chunk = chunkDataManager.getChunk(key);
      if (!chunk?.treePositions) continue;
      const list = Array.from(chunk.treePositions);
      let changed = false;
      for (const row of trees) {
        const id = treeRecordIndex(row[0], row[2]);
        let o = 0;
        while (o < list.length && treeRecordIndex(list[o], list[o + 2]) !== id) o += 5;
        if (o >= list.length) list.push(...row);
        else if (row[4] - list[o + 4] > STEP / 2) list[o + 4] = row[4];
        else continue;
        changed = true;
      }
      const felledStumps = addFelledStumps(chunk.felledStumps, stumps);
      if (!changed && felledStumps === chunk.felledStumps) continue;
      showChunk(key, { ...chunk, felledStumps, visualVersion: chunk.visualVersion + 1, ...(changed ? { treePositions: new Float32Array(list), treeInstanceBatches: undefined } : {}) });
    }
    fresh.current = waiting;
    // Until the land has come in around the player, all of it is new.
    if (byChunk.size === 0 || chunkDataManager.getChunk(`${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`)) arrived.current = false;
  };

  const draw = (x: number, z: number, now: number) => {
    for (const s of stands.current.values()) s.wood.count = s.leaves.count = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (const t of youngTrees.all) {
      if (t.felled || t.gen !== GEN_VERSION || Math.hypot(t.x - x, t.z - z) > FAR || inChunk(t.x, t.z)) continue;
      const { stage, scale } = shapeOf(t, now), variant = Math.abs(Math.floor(t.x * 16) * 7 + Math.floor(t.z * 16) * 13) % VARIANTS;
      const key = `${t.type}:${variant}:${stage}`;
      let s = stands.current.get(key);
      if (!s) {
        const shape = TreeGeometryFactory.getYoungGeometry(t.type, variant, stage);
        const make = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number) => {
          const mesh = new THREE.InstancedMesh(geometry, material, ROOM);
          mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = order; mesh.count = 0;
          mesh.userData.cost = 'trees';
          group.add(mesh);
          return mesh;
        };
        s = { wood: make(shape.wood, getTreeWoodMaterial(t.type), DRAW_ORDER.wood), leaves: make(shape.leaves, getTreeLeafMaterial(t.type), DRAW_ORDER.leaves) };
        stands.current.set(key, s);
      }
      if (s.wood.count >= ROOM) continue;
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, treeRotationY(t.x, t.z)), new THREE.Vector3(scale, scale, scale));
      s.wood.setMatrixAt(s.wood.count++, m);
      s.leaves.setMatrixAt(s.leaves.count++, m);
    }
    for (const s of stands.current.values()) {
      s.wood.visible = s.leaves.visible = s.wood.count > 0;
      s.wood.instanceMatrix.needsUpdate = s.leaves.instanceMatrix.needsUpdate = true;
    }
  };

  return <primitive object={group} />;
};

/** Whether the chunk has it among its own trees already. */
const inChunk = (x: number, z: number): boolean => {
  const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ), trees = chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
  if (!trees) return false;
  const id = treeRecordIndex(x - cx * CHUNK_SIZE_XZ, z - cz * CHUNK_SIZE_XZ);
  for (let o = 0; o < trees.length; o += 5) if (treeRecordIndex(trees[o], trees[o + 2]) === id) return true;
  return false;
};
