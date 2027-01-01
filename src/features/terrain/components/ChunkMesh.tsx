import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useRef, useMemo, useEffect, useLayoutEffect } from 'react';
import * as THREE from 'three';
import { packAttributes } from '@core/render/packAttributes';
import { useRapier } from '@react-three/rapier';
import { tiles, useStaticBodies } from '@core/physics/staticBodies';
import { TriplanarMaterial, terrainMaterials } from '@core/graphics/TriplanarMaterial';
import { standing } from '../logic/standing';
import { beforeWater, WaterMaterial } from '@features/terrain/materials/WaterMaterial';
import {
  VOXEL_SCALE, CHUNK_SIZE_XZ,
  LOD_DISTANCE_PHYSICS, LOD_DISTANCE_TREES_ANY
} from '@/constants';
import { ChunkState } from '@/types';
import { groundAtlas } from '../logic/groundAtlas';
import { TreeLayer } from './TreeLayer';
import { FelledStumpLayer } from './FelledStumpLayer';
import { LuminaLayer } from './LuminaLayer';
import { GroundItemsLayer } from './GroundItemsLayer';

/** Extra bounding radius for water wave displacement (world units). */
const WATER_BOUNDS_MARGIN = 3;

// Debug flag to completely disable terrain colliders - use ?nocolliders URL param
const collidersDisabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nocolliders');

/** The ground is cut into tiles this wide (metres): about a millisecond each to build. */
const GROUND_TILE = 8;

/**
 * ChunkMesh props - simplified after sharedUniforms refactor.
 *
 * Most terrain material settings (fog, wetness, moss, triplanar detail, etc.) are now
 * controlled via sharedUniforms in SharedUniforms.ts, updated once per frame by VoxelTerrain.
 * This eliminates prop drilling for ~15 uniform-related settings.
 *
 * Remaining props are either:
 * - Chunk-specific data (chunk, terrainVersion, lodLevel)
 * - Material properties that can't be uniforms (wireframe, polygonOffset, threeFog)
 * - Debug modes (chunkTint)
 */
export interface ChunkMeshProps {
  chunk: ChunkState;
  terrainVersion: number; // Passed as primitive to bypass object reference mutation issues
  lodLevel?: number;
  /** chunk.visualVersion as a primitive: a dug chunk is brought up to date in place, so read from `chunk` before and after were always the same, and the first blow in every chunk stayed unseen. */
  visualVersion: number;
  /** chunk.colliderEnabled as a primitive: the memo comparison must see it flip (see chunkMeshPropsEqual). */
  colliderEnabled?: boolean;
  // Material properties (not uniforms - must be passed to TriplanarMaterial)
  terrainThreeFogEnabled?: boolean;
  terrainPolygonOffsetEnabled?: boolean;
  terrainPolygonOffsetFactor?: number;
  terrainPolygonOffsetUnits?: number;
  terrainWireframeEnabled?: boolean;
  // Debug modes
  terrainChunkTintEnabled?: boolean;
}

export const ChunkMesh: React.FC<ChunkMeshProps> = React.memo(({
  chunk,
  terrainVersion,
  lodLevel = 0,
  colliderEnabled: chunkColliderEnabled = true,
  // Material properties (passed to TriplanarMaterial)
  terrainThreeFogEnabled = true,
  terrainPolygonOffsetEnabled = false,
  terrainPolygonOffsetFactor = -1.0,
  terrainPolygonOffsetUnits = -1.0,
  terrainWireframeEnabled = false,
  // Debug modes
  terrainChunkTintEnabled = false,
}) => {
  const meshRef = useRef<THREE.Mesh>(null), waterRef = useRef<THREE.Mesh>(null);

  const normalsMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.has('normals');
  }, []);

  const [showLayers, setShowLayers] = React.useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShowLayers(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // Track if this is an update (for debug logging)
  const prevVersion = useRef(chunk.terrainVersion);
  prevVersion.current = chunk.terrainVersion;

  const terrainGeometry = useMemo(() => {
    if (!chunk.meshPositions?.length || !chunk.meshIndices?.length) return null;
    const start = performance.now();

    // DEBUG: Log when geometry is recreated due to terrain modification
    // if (chunk.terrainVersion && chunk.terrainVersion > 1) {
    //   console.log(`[ChunkMesh] Recreating geometry for ${chunk.key}: ${chunk.meshPositions.length / 3} verts, ver=${chunk.terrainVersion}`);
    // }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(chunk.meshPositions, 3));

    if (chunk.meshNormals) geom.setAttribute('normal', new THREE.BufferAttribute(chunk.meshNormals, 3));

    const ensureAttribute = (data: Float32Array | undefined, name: string, itemSize: number) => {
      if (data && data.length > 0) {
        geom.setAttribute(name, new THREE.BufferAttribute(data, itemSize));
      }
    };

    ensureAttribute(chunk.meshMatWeightsA, 'aMatWeightsA', 4);
    ensureAttribute(chunk.meshMatWeightsB, 'aMatWeightsB', 4);
    ensureAttribute(chunk.meshMatWeightsC, 'aMatWeightsC', 4);
    ensureAttribute(chunk.meshMatWeightsD, 'aMatWeightsD', 4);
    ensureAttribute(chunk.meshWetness, 'aVoxelWetness', 1);
    ensureAttribute(chunk.meshMossiness, 'aVoxelMossiness', 1);
    ensureAttribute(chunk.meshCavity, 'aVoxelCavity', 1);
    ensureAttribute(chunk.meshLightColors, 'aLightColor', 4);  // Per-vertex GI light, and copper
    ensureAttribute(chunk.meshBaseHumidity, 'aBaseHumidity', 1);  // Per-vertex base humidity

    packAttributes(geom);
    geom.setIndex(new THREE.BufferAttribute(chunk.meshIndices, 1));

    // Fixed chunk-volume sphere (no per-vertex computeBoundingSphere pass, whose
    // result used to be overwritten anyway). Centre (16, 29, 16) = middle of the
    // chunk column; radius 70 reaches its farthest corner (~68).
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(16, 29, 16), 70);

    const duration = performance.now() - start;
    if (duration > 10) {
      console.warn(`[ChunkMesh] Geometry creation took ${duration.toFixed(1)}ms for ${chunk.key}`);
    }

    return geom;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunk, chunk.visualVersion, terrainVersion]);

  const waterGeometry = useMemo(() => {
    if (!chunk.meshWaterPositions?.length || !chunk.meshWaterIndices?.length) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(chunk.meshWaterPositions, 3));
    geom.setIndex(new THREE.BufferAttribute(chunk.meshWaterIndices, 1));
    geom.computeVertexNormals();

    // Real bounds (+ margin for wave displacement) so off-screen water chunks are
    // culled; previously an infinite sphere + frustumCulled={false} drew every
    // transparent water sheet every frame.
    geom.computeBoundingSphere();
    if (geom.boundingSphere) geom.boundingSphere.radius += WATER_BOUNDS_MARGIN;

    return geom;
  }, [chunk.meshWaterPositions, chunk.meshWaterIndices]);

  const chunkTintColor = useMemo(() => {
    const c = new THREE.Color();
    const hash = (chunk.cx * 391 + chunk.cz * 727) % 360;
    const hue = hash / 360;
    c.setHSL(hue, 0.65, 0.55);
    return c;
  }, [chunk.cx, chunk.cz]);


  // Solid ground. Where the player is, or starts, it cannot wait its turn.
  const { rapier } = useRapier();
  const colliderEnabled = !collidersDisabled && lodLevel <= LOD_DISTANCE_PHYSICS && chunkColliderEnabled;
  const { colliderPositions, colliderIndices, colliderHeightfield } = chunk;
  const heights = chunk.isHeightfield && colliderHeightfield?.length ? colliderHeightfield : null;
  const solid = colliderEnabled && (heights || (colliderPositions && colliderIndices));
  useStaticBodies(solid ? () => [{
    userData: { type: 'terrain', key: chunk.key },
    at: [chunk.cx * CHUNK_SIZE_XZ, 0, chunk.cz * CHUNK_SIZE_XZ],
    shapes: heights
      // Rapier takes SUBDIVISION counts: nrows/ncols cells with (n+1)^2 heights.
      // Passing 33 with 33*33 heights panicked the WASM ("unreachable").
      ? [() => rapier.ColliderDesc.heightfield(CHUNK_SIZE_XZ, CHUNK_SIZE_XZ, heights, { x: CHUNK_SIZE_XZ, y: 1, z: CHUNK_SIZE_XZ })
          .setTranslation(CHUNK_SIZE_XZ * 0.5, 0, CHUNK_SIZE_XZ * 0.5)]
      : (function* () {
          for (const t of tiles(colliderPositions!, colliderIndices!, GROUND_TILE)) yield Object.assign(() => rapier.ColliderDesc.trimesh(t.positions, t.indices), { id: t.id });
        })(),
  // Keyed on colliderVersion: material-only remeshes (moss, wetness) keep the collider.
  }] : null, [chunk.key, chunk.colliderVersion ?? 0], { urgent: lodLevel === 0 || chunk.spawnedAt === 0, hold: true });

  // Tell the ground atlas what this column looks like (grass and plants read it).
  useEffect(() => {
    if (!chunk.grassHeightTex || !chunk.grassMaterialTex || !chunk.grassBiomeTex || !chunk.grassCaveTex) return;
    groundAtlas.write(chunk.cx, chunk.cz, {
      height: chunk.grassHeightTex, cover: chunk.grassMaterialTex, biome: chunk.grassBiomeTex, open: chunk.grassCaveTex, lightGrid: chunk.lightGrid,
    });
  }, [chunk.cx, chunk.cz, chunk.grassHeightTex, chunk.grassMaterialTex, chunk.grassBiomeTex, chunk.grassCaveTex, chunk.lightGrid]);
  useEffect(() => () => groundAtlas.clear(chunk.cx, chunk.cz), [chunk.cx, chunk.cz]);

  // Each by itself: the water was thrown away, still in the picture, whenever the ground was made anew.
  useEffect(() => () => terrainGeometry?.dispose(), [terrainGeometry]);
  useEffect(() => () => waterGeometry?.dispose(), [waterGeometry]);

  // Takes the place of the far land little by little.
  const plain = normalsMode || terrainChunkTintEnabled, hasGround = !!terrainGeometry, hasWater = !!waterGeometry;
  // Before it is first drawn, or it would stand there whole for one picture.
  useLayoutEffect(() => standing.come(chunk.key, chunk.cx, chunk.cz, { ground: meshRef.current, water: waterRef.current, ...(plain ? {} : terrainMaterials()) }), [chunk.key, chunk.cx, chunk.cz, plain, hasGround, hasWater]);

  if (!terrainGeometry && !waterGeometry) return null;

  return (
    <group position={[chunk.cx * CHUNK_SIZE_XZ, 0, chunk.cz * CHUNK_SIZE_XZ]} frustumCulled={false}>
      {terrainGeometry && (
        <mesh
          ref={meshRef}
          userData={{ type: 'terrain', key: chunk.key }}
          renderOrder={DRAW_ORDER.terrain}
          scale={[VOXEL_SCALE, VOXEL_SCALE, VOXEL_SCALE]}
          castShadow
          receiveShadow
          frustumCulled
          geometry={terrainGeometry}
        >
          {normalsMode ? (
            <meshNormalMaterial />
          ) : terrainChunkTintEnabled ? (
            <meshBasicMaterial color={chunkTintColor} wireframe={terrainWireframeEnabled} />
          ) : (
            <TriplanarMaterial
              threeFogEnabled={terrainThreeFogEnabled}
              polygonOffsetEnabled={terrainPolygonOffsetEnabled}
              polygonOffsetFactor={terrainPolygonOffsetFactor}
              polygonOffsetUnits={terrainPolygonOffsetUnits}
              wireframe={terrainWireframeEnabled}
            />
          )}
        </mesh>
      )}

      {waterGeometry && (
        <mesh
          ref={waterRef}
          geometry={waterGeometry}
          scale={[VOXEL_SCALE, VOXEL_SCALE, VOXEL_SCALE]}
          renderOrder={DRAW_ORDER.water}
          onBeforeRender={beforeWater}
        >
          {/* Seabed heights give the shader true water depth (shoreline, colour, foam). */}
          <WaterMaterial seabedHeights={chunk.waterBedTex} cx={chunk.cx} cz={chunk.cz} />
        </mesh>
      )}

      {showLayers && (
        <>

          {chunk.treePositions && chunk.treePositions.length > 0 && (
            <TreeLayer
              data={chunk.treePositions}
              treeInstanceBatches={chunk.treeInstanceBatches}
              collidersEnabled={colliderEnabled}
              chunkKey={chunk.key}
            />
          )}

          {lodLevel <= LOD_DISTANCE_TREES_ANY && chunk.felledStumps && chunk.felledStumps.length > 0 && (
            <FelledStumpLayer data={chunk.felledStumps} collidersEnabled={colliderEnabled} />
          )}

          {(chunk.drySticks?.length || chunk.jungleSticks?.length || chunk.rockDataBuckets || chunk.largeRockPositions?.length) ? (
            <GroundItemsLayer
              drySticks={chunk.drySticks}
              jungleSticks={chunk.jungleSticks}
              rockDataBuckets={chunk.rockDataBuckets}
              largeRockData={chunk.largeRockPositions}
              chunkKey={chunk.key}
              collidersEnabled={colliderEnabled}
            />
          ) : null}

          {chunk.floraPositions && chunk.floraPositions.length > 0 && (
            <LuminaLayer
              data={chunk.floraPositions}
              lightPositions={chunk.lightPositions}
              collidersEnabled={colliderEnabled}
              simplified={lodLevel > 1}
            />
          )}
        </>
      )}
    </group>
  );
}, chunkMeshPropsEqual);

/**
 * React.memo comparison for ChunkMesh: true when props are equal (skip the re-render).
 *
 * Compare PRIMITIVE props, not fields of `chunk`: chunk objects are sometimes
 * mutated in place (lodLevel), so prev/next can be the same object.
 * colliderEnabled must be compared: it flips on after load for chunks that
 * streamed in outside the collider radius. Ignoring it left those chunks
 * rendered with no physics body, and the player fell through them.
 */
export function chunkMeshPropsEqual(prevProps: ChunkMeshProps, nextProps: ChunkMeshProps): boolean {
  if (prevProps.terrainVersion !== nextProps.terrainVersion) return false;
  if (prevProps.visualVersion !== nextProps.visualVersion) return false;
  if (prevProps.lodLevel !== nextProps.lodLevel) return false;
  if (prevProps.colliderEnabled !== nextProps.colliderEnabled) return false;
  if (prevProps.chunk.key !== nextProps.chunk.key) return false;

  // Material property changes (these are the only remaining props that affect rendering)
  return prevProps.terrainWireframeEnabled === nextProps.terrainWireframeEnabled &&
    prevProps.terrainChunkTintEnabled === nextProps.terrainChunkTintEnabled &&
    prevProps.terrainThreeFogEnabled === nextProps.terrainThreeFogEnabled &&
    prevProps.terrainPolygonOffsetEnabled === nextProps.terrainPolygonOffsetEnabled;
}
