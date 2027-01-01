import { crowds, troop } from '@core/render/crowd';
import { ballOf, chunkCorner, placedAt, reachOf } from '@core/render/troops';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CHUNK_SIZE_XZ } from '@/constants';
import { useRapier } from '@react-three/rapier';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';
import { litMaterial } from '@core/render/materials';
import { SMALL_THINGS, STICK_SHADER, ROCK_SHADER } from '@core/graphics/GroundItemShaders';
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

type Corner = readonly [number, number, number];

const isHiddenY = (y: number): boolean => y < -9999;

export const GroundItemsLayer: React.FC<{
  drySticks?: Float32Array;
  jungleSticks?: Float32Array;
  rockDataBuckets?: Record<number, Float32Array>;
  largeRockData?: Float32Array;
  collidersEnabled: boolean;
  chunkKey: string;
  /** Where the chunk's corner lies; worked out from its key. */
  corner?: Corner;
}> = React.memo(({ drySticks, jungleSticks, rockDataBuckets, largeRockData, collidersEnabled, chunkKey, corner }) => {
  const at = useMemo(() => corner ?? chunkCorner(chunkKey), [corner, chunkKey]);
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
      {!!drySticks?.length && <GroundItemBatch kind="dry" geometry={stickGeometry} data={drySticks} look={DRY_BRANCH} at={at} />}
      {!!jungleSticks?.length && <GroundItemBatch kind="damp" geometry={stickGeometry} data={jungleSticks} look={DAMP_BRANCH} at={at} />}

      {rockDataBuckets && Object.entries(rockDataBuckets).map(([key, data]) => {
        const variant = Number(key) as RockVariant;
        if (!data?.length) return null;
        return (
          <GroundItemBatch
            key={`rocks-${variant}`}
            kind={`rocks-${variant}`}
            at={at}
            geometry={createStoneGeometry(false, variant + 1, true)}
            data={data}
            look={{ stone: { color: STONE_COLOR[variant], moss: MOSS_ON[variant], zoom: 0.7, instanced: true, vary: true, earthed: 1 } }}
          />
        );
      })}

      {boulders.map((group) => <Boulders key={`${group.variant}-${group.shape}`} {...group} at={at} />)}
    </group>
  );
});

const BOULDER_LOOK = (variant: RockVariant): Look => ({ stone: { color: STONE_COLOR[variant], moss: Math.max(0.25, MOSS_ON[variant]), zoom: 2.2 } });

const Boulders: React.FC<{ variant: RockVariant; shape: number; places: THREE.Matrix4[]; at: Corner }> = ({ variant, shape, places, at }) => {
  useEffect(() => {
    const geometry = createLargeRockGeometry(shape), rows = new Float32Array(places.length * 16);
    places.forEach((place, i) => place.toArray(rows, i * 16));
    const placed = placedAt(rows, at), reach = reachOf(geometry);
    return crowds.join(`boulder:${variant}:${shape}`, () => ({ layout: 'matrix', cost: 'boulders', parts: [{ geometry, material: getGroundItemMaterial(BOULDER_LOOK(variant)) }] }),
      troop(placed, 16, (i, out, o) => ballOf(placed, i * 16, reach, out, o)));
  }, [places, variant, shape, at]);
  return null;
};

const LYING = { aInstancePos: 3, aInstanceNormal: 3, aSeed: 1 };
/** No stick or stone reaches further from where it lies (m). */
const LYING_REACH = 1.2;

const GroundItemBatch: React.FC<{ kind: string; geometry: THREE.BufferGeometry; data: Float32Array; look: Look; at: Corner }> = ({ kind, geometry, data, look, at }) => {
  useEffect(() => {
    const rows = data.slice();
    for (let i = 0; i < rows.length; i += 7) { rows[i] += at[0]; rows[i + 1] += at[1]; rows[i + 2] += at[2]; }
    return crowds.join(`lying:${kind}`, () => ({ within: () => [0, SMALL_THINGS], layout: LYING, cost: 'stones and sticks', parts: [{ geometry, material: getGroundItemMaterial(look) }] }),
      troop(rows, 7, (i, out, o) => { out[o] = rows[i * 7]; out[o + 1] = rows[i * 7 + 1]; out[o + 2] = rows[i * 7 + 2]; out[o + 3] = LYING_REACH; }));
    // The look goes with the kind.
  }, [kind, geometry, data, at]);
  return null;
};
