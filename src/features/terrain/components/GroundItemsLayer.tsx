import React, { useMemo, useRef, useLayoutEffect, useEffect } from 'react';
import * as THREE from 'three';
import { MESH_Y_OFFSET, CHUNK_SIZE_XZ, CHUNK_SIZE_Y } from '@/constants';
import { useRapier } from '@react-three/rapier';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';
import { litMaterial } from '@core/render/materials';
import { STICK_SHADER, ROCK_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms, woodUniforms, type StoneLook, type WoodLook } from '@core/graphics/scans';
import {
  createStoneGeometry,
  createGroundStickGeometry,
  createLargeRockGeometry,
  ITEM_COLORS,
} from '@core/items/ItemGeometry';

// Material pool for ground items (sticks, rocks)
const groundItemMaterialPool: Record<string, THREE.Material> = {};
type Look = { wood: WoodLook } | { stone: StoneLook };

const getGroundItemMaterial = (look: Look): THREE.Material => {
  const shader = 'wood' in look ? STICK_SHADER : ROCK_SHADER;
  return groundItemMaterialPool[JSON.stringify(look)] ??= litMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: shader.vertex,
    fragmentShader: shader.fragment,
    uniforms: 'wood' in look ? woodUniforms(look.wood) : stoneUniforms(look.stone),
    metalness: 0,
    side: THREE.DoubleSide,
  });
};

/** Fallen branches still wear their bark, finer than a trunk's. */
const DRY_BRANCH: Look = { wood: { skin: 'oak', color: ITEM_COLORS.stick.dry, spin: true, instanced: true, zoom: 0.3 } };
const DAMP_BRANCH: Look = { wood: { skin: 'jungle', color: ITEM_COLORS.stick.jungle, spin: true, instanced: true, zoom: 0.35 } };
const MOSS_ON: Record<RockVariant, number> = { [RockVariant.MOUNTAIN]: 0.35, [RockVariant.CAVE]: 0, [RockVariant.BEACH]: 0, [RockVariant.MOSSY]: 1 };

const STONE_COLOR: Record<RockVariant, string> = {
  [RockVariant.MOUNTAIN]: ITEM_COLORS.stone.mountain,
  [RockVariant.CAVE]: ITEM_COLORS.stone.cave,
  [RockVariant.BEACH]: ITEM_COLORS.stone.beach,
  [RockVariant.MOSSY]: ITEM_COLORS.stone.mossy,
};
const BOULDER_SHAPES = 4;
const UP = new THREE.Vector3(0, 1, 0);

const LARGE_ROCK_STRIDE = 6; // x, y, z, radius, variant, seed

const isHiddenY = (y: number): boolean => y < -9999;

export const GroundItemsLayer: React.FC<{
  drySticks?: Float32Array;
  jungleSticks?: Float32Array;
  rockDataBuckets?: Record<number, Float32Array>;
  largeRockData?: Float32Array;
  collidersEnabled: boolean;
  chunkKey: string;
}> = React.memo(({ drySticks, jungleSticks, rockDataBuckets, largeRockData, collidersEnabled, chunkKey }) => {
  // Boulders: drawn as soon as the land is, solid once somebody can reach them.
  const boulders = useMemo(() => {
    const groups = new Map<string, { variant: RockVariant; shape: number; places: THREE.Matrix4[] }>();
    for (let i = 0; i < (largeRockData?.length ?? 0); i += LARGE_ROCK_STRIDE) {
      const [x, y, z, radius, variant, seed] = largeRockData!.subarray(i, i + LARGE_ROCK_STRIDE);
      if (isHiddenY(y)) continue;
      const shape = Math.floor(Math.abs(seed * 7.13) % BOULDER_SHAPES);
      const key = `${variant}-${shape}`;
      if (!groups.has(key)) groups.set(key, { variant, shape, places: [] });
      const wide = 0.88 + ((seed * 3.7) % 1) * 0.24;
      groups.get(key)!.places.push(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(UP, (seed % 1) * Math.PI * 2),
        new THREE.Vector3(radius * wide, radius, radius * (2 - wide)),
      ));
    }
    return [...groups.values()];
  }, [largeRockData]);

  const { rapier } = useRapier();
  useStaticBodies(collidersEnabled && boulders.length ? function* (): Generator<StaticThing> {
    const [cx, cz] = chunkKey.split(',').map(Number);
    for (const { variant, shape, places } of boulders) {
      const points = createLargeRockGeometry(shape, true).attributes.position.array as Float32Array;
      yield {
        userData: { type: 'large_rock', variant },
        at: [cx * CHUNK_SIZE_XZ, 0, cz * CHUNK_SIZE_XZ],
        shapes: places.map((place) => () => {
          const own = new Float32Array(points.length), v = new THREE.Vector3();
          for (let i = 0; i < points.length; i += 3) v.fromArray(points, i).applyMatrix4(place).toArray(own, i);
          return rapier.ColliderDesc.convexHull(own)!;
        }),
      };
    }
  } : null, [boulders, chunkKey]);

  // Shared Geometries - using unified factory from ItemGeometry.ts
  // Note: Stick geometry for instancing needs normalized scale (1,1,1 base)
  // The actual dimensions are applied via instance transforms
  const stickGeometry = useMemo(() => {
    // For instanced ground items, we use a unit cylinder that gets scaled per-instance
    // This differs from UniversalTool which uses the actual stick dimensions directly
    return createGroundStickGeometry();
  }, []);
  return (
    <group>
      {!!drySticks?.length && <GroundItemBatch geometry={stickGeometry} data={drySticks} material={getGroundItemMaterial(DRY_BRANCH)} />}
      {!!jungleSticks?.length && <GroundItemBatch geometry={stickGeometry} data={jungleSticks} material={getGroundItemMaterial(DAMP_BRANCH)} />}

      {rockDataBuckets && Object.entries(rockDataBuckets).map(([key, data]) => {
        const variant = Number(key) as RockVariant;
        if (!data?.length) return null;
        return (
          <GroundItemBatch
            key={`rocks-${variant}`}
            geometry={createStoneGeometry(false, variant + 1, true)}
            data={data}
            material={getGroundItemMaterial({ stone: { color: STONE_COLOR[variant], moss: MOSS_ON[variant], zoom: 0.7, instanced: true, vary: true, earthed: 1 } })}
          />
        );
      })}

      {boulders.map((group) => <Boulders key={`${group.variant}-${group.shape}`} {...group} />)}
    </group>
  );
});

const Boulders: React.FC<{ variant: RockVariant; shape: number; places: THREE.Matrix4[] }> = ({ variant, shape, places }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = createLargeRockGeometry(shape);
  const material = getGroundItemMaterial({ stone: { color: STONE_COLOR[variant], moss: Math.max(0.25, MOSS_ON[variant]), zoom: 2.2 } });
  useLayoutEffect(() => {
    places.forEach((place, i) => mesh.current?.setMatrixAt(i, place));
    if (mesh.current) { mesh.current.instanceMatrix.needsUpdate = true; mesh.current.computeBoundingSphere(); }
  }, [places]);
  return <instancedMesh ref={mesh} args={[geometry, material, places.length]} castShadow receiveShadow />;
};

const GroundItemBatch: React.FC<{
  geometry: THREE.BufferGeometry;
  data: Float32Array;
  material: THREE.Material;
}> = ({ geometry, data, material }) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = data.length / 7;

  const instGeo = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index;
    g.attributes.position = geometry.attributes.position;
    g.attributes.normal = geometry.attributes.normal;
    g.attributes.uv = geometry.attributes.uv;

    // Conservative bounds covering the whole chunk column. The old -40..40 Y box
    // culled sticks/rocks on high terrain (surface reaches ~85).
    const minY = MESH_Y_OFFSET - 5;
    const maxY = MESH_Y_OFFSET + CHUNK_SIZE_Y + 5;
    g.boundingBox = new THREE.Box3(
      new THREE.Vector3(-2, minY, -2),
      new THREE.Vector3(34, maxY, 34)
    );
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }, [geometry]);

  useLayoutEffect(() => {
    if (!meshRef.current) return;
    const interleaved = new THREE.InstancedInterleavedBuffer(data, 7);
    instGeo.instanceCount = data.length / 7;
    instGeo.setAttribute('aInstancePos', new THREE.InterleavedBufferAttribute(interleaved, 3, 0));
    instGeo.setAttribute('aInstanceNormal', new THREE.InterleavedBufferAttribute(interleaved, 3, 3));
    instGeo.setAttribute('aSeed', new THREE.InterleavedBufferAttribute(interleaved, 1, 6));

    // Ensure the mesh knows the count has changed if it's already mounted
    if (meshRef.current) {
      meshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [data, instGeo]);

  useEffect(() => {
    return () => {
      instGeo.dispose();
    };
  }, [instGeo]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[instGeo, material, count]}
      castShadow
      receiveShadow
      frustumCulled={true}
      material={material}
    />
  );
};
