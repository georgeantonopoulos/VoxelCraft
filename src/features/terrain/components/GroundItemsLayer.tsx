import React, { useMemo, useRef, useLayoutEffect, useEffect } from 'react';
import * as THREE from 'three';
import { MESH_Y_OFFSET, CHUNK_SIZE_Y } from '@/constants';
import { InstancedRigidBodies, InstancedRigidBodyProps } from '@react-three/rapier';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { STICK_SHADER, ROCK_SHADER } from '@core/graphics/GroundItemShaders';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import {
  createStoneGeometry,
  createGroundStickGeometry,
  createLargeRockGeometry,
  ITEM_COLORS,
  STONE_MATERIALS,
} from '@core/items/ItemGeometry';

// Material pool for ground items (sticks, rocks)
const groundItemMaterialPool: Record<string, THREE.Material> = {};

const getGroundItemMaterial = (shader: any, color: string, roughness: number, isInstanced: boolean) => {
  const key = `${shader === STICK_SHADER ? 'stick' : 'rock'}-${color}-${roughness}-${isInstanced}`;
  if (groundItemMaterialPool[key]) return groundItemMaterialPool[key];

  // Build material config with both vertex and fragment shaders
  const config: any = {
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: shader.vertex,
    uniforms: {
      ...sharedUniforms,
      uInstancing: { value: isInstanced },
      uSeed: { value: 0 },
      uHeight: { value: 1.0 },
      uSpin: { value: 1 },
      uNoiseTexture: { value: getNoiseTexture() },
      uColor: { value: new THREE.Color(color) },
      uDisplacementStrength: { value: shader === ROCK_SHADER ? 0.15 : 0.0 },
    },
    color: color,
    roughness: roughness,
    metalness: 0.0,
    toneMapped: false,
    side: THREE.DoubleSide,
  };

  // Add fragment shader if present for rich material detail
  if (shader.fragment) {
    config.fragmentShader = shader.fragment;
  }

  groundItemMaterialPool[key] = new (CustomShaderMaterial as any)(config);

  return groundItemMaterialPool[key];
};

const LARGE_ROCK_STRIDE = 6; // x, y, z, radius, variant, seed

const isHiddenY = (y: number): boolean => y < -9999;

export const GroundItemsLayer: React.FC<{
  drySticks?: Float32Array;
  jungleSticks?: Float32Array;
  rockDataBuckets?: Record<number, Float32Array>;
  largeRockData?: Float32Array;
  collidersEnabled: boolean;
}> = React.memo(({ drySticks, jungleSticks, rockDataBuckets, largeRockData, collidersEnabled }) => {
  // 1. Large Rocks (still need InstancedRigidBodies, so we must make the objects)
  const largeRockInstanceGroups = useMemo(() => {
    if (!largeRockData) return new Map<RockVariant, InstancedRigidBodyProps[]>();
    const groups = new Map<RockVariant, InstancedRigidBodyProps[]>();
    for (let i = 0; i < largeRockData.length; i += LARGE_ROCK_STRIDE) {
      const y = largeRockData[i + 1];
      if (isHiddenY(y)) continue;
      const variant = largeRockData[i + 4] as RockVariant;
      if (!groups.has(variant)) groups.set(variant, []);
      const target = groups.get(variant)!;

      const x = largeRockData[i + 0];
      const z = largeRockData[i + 2];
      const radius = largeRockData[i + 3];
      const seed = largeRockData[i + 5];
      const yaw = (seed % 1) * Math.PI * 2;

      target.push({
        key: `large-rock-${variant}-${i}`,
        position: [x, y, z],
        rotation: [0, yaw, 0],
        scale: [radius, radius, radius],
        userData: { type: 'large_rock', variant }
      });
    }
    return groups;
  }, [largeRockData]);

  // Shared Geometries - using unified factory from ItemGeometry.ts
  // Note: Stick geometry for instancing needs normalized scale (1,1,1 base)
  // The actual dimensions are applied via instance transforms
  const stickGeometry = useMemo(() => {
    // For instanced ground items, we use a unit cylinder that gets scaled per-instance
    // This differs from UniversalTool which uses the actual stick dimensions directly
    return createGroundStickGeometry();
  }, []);
  const largeRockGeometry = useMemo(() => createLargeRockGeometry(), []);

  // Rock materials using unified color palette from ItemGeometry.ts
  const rockMats = useMemo(() => {
    // Map RockVariant enum to StoneVariant and get materials
    return new Map<RockVariant, { color: string, roughness: number }>([
      [RockVariant.MOUNTAIN, { color: ITEM_COLORS.stone.mountain, roughness: STONE_MATERIALS.mountain.roughness }],
      [RockVariant.CAVE, { color: ITEM_COLORS.stone.cave, roughness: STONE_MATERIALS.cave.roughness }],
      [RockVariant.BEACH, { color: ITEM_COLORS.stone.beach, roughness: STONE_MATERIALS.beach.roughness }],
      [RockVariant.MOSSY, { color: ITEM_COLORS.stone.mossy, roughness: STONE_MATERIALS.mossy.roughness }]
    ]);
  }, []);

  return (
    <group>
      {drySticks && drySticks.length > 0 && (
        <GroundItemBatch geometry={stickGeometry} data={drySticks} color={ITEM_COLORS.stick.default} shader={STICK_SHADER} />
      )}
      {jungleSticks && jungleSticks.length > 0 && (
        <GroundItemBatch geometry={stickGeometry} data={jungleSticks} color={ITEM_COLORS.stick.jungle} shader={STICK_SHADER} />
      )}

      {rockDataBuckets && Object.entries(rockDataBuckets).map(([vStr, data]) => {
        const variant = parseInt(vStr) as RockVariant;
        const config = rockMats.get(variant);
        if (!config || !data || data.length === 0) return null;
        return (
          <GroundItemBatch
            key={`rocks-${variant}`}
            geometry={createStoneGeometry(false, variant + 1)}
            data={data}
            color={config.color}
            roughness={config.roughness}
            shader={ROCK_SHADER}
          />
        );
      })}

      {collidersEnabled && Array.from(largeRockInstanceGroups.entries()).map(([variant, instances]) => {
        const config = rockMats.get(variant);
        if (!config) return null;
        const material = getGroundItemMaterial(ROCK_SHADER, config.color, config.roughness, false);
        return (
          <InstancedRigidBodies key={`large-rocks-${variant}`} instances={instances} type="fixed" colliders="ball">
            <instancedMesh
              args={[largeRockGeometry, material, instances.length]}
              castShadow
              receiveShadow
              frustumCulled={true}
              material={material}
            />
          </InstancedRigidBodies>
        );
      })}
    </group>
  );
});

const GroundItemBatch: React.FC<{
  geometry: THREE.BufferGeometry;
  data: Float32Array;
  color: string;
  roughness?: number;
  shader: any;
}> = ({ geometry, data, color, roughness = 0.9, shader }) => {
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

  const material = useMemo(() => getGroundItemMaterial(shader, color, roughness, true), [shader, color, roughness]);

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
