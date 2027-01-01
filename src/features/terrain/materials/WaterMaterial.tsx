import { uStands } from '../logic/standing';
import * as THREE from 'three';
import { shaderMaterial, type UniformMaterial } from '@core/render/materials';
import React, { useEffect, useMemo } from 'react';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { waterRippleUniform } from '@core/graphics/waterRipples';
import { sceneBehind } from '@core/render/sceneBehind';
import { skyUniforms } from '@core/render/skyRenderer';
import { waterWaves } from '@core/render/waterWaves';
import { computeRiverFlow, FLOW_GRID } from '@features/terrain/logic/waterFlow';
import { liveUniforms } from '@features/water/liveWater';
import { beachMap } from '../logic/beachMap';
import { groundAtlas } from '../logic/groundAtlas';
import { WATER_FRAGMENT, WATER_VERTEX } from '../shaders/waterShader';

/**
 * Water surface material (the shader is in shaders/waterShader.ts).
 *
 * One material per water chunk, all sharing one compiled program: each has the
 * chunk's own seabed heights, so the shoreline follows the real ground instead
 * of the voxel grid, and its river current. Everything else is shared.
 */

const SEABED_SIZE = CHUNK_SIZE_XZ;
/** Heightmap sentinel for columns without a surface (treated as deep water). */
const NO_SURFACE = -900;

const sharedDebugMode = { value: 0 };

/** Stands where a chunk has no map of its own: with nothing there three.js builds a different program, mid-walk. */
const noMap = (): THREE.Texture => (blank ??= (() => {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})());
let blank: THREE.Texture | null = null;

const createWaterMaterial = (uniforms: Record<string, THREE.IUniform>, far: boolean, brook = false): UniformMaterial => {
  const material = shaderMaterial({
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    defines: far ? { FAR_WATER: '' } : brook ? { BROOK: '' } : {},
    transparent: true, // drawn after everything solid: it looks through to it
    side: THREE.DoubleSide,
    uniforms: {
      ...skyUniforms,
      ...sceneBehind.uniforms,
      uStands,
      uTime: sharedUniforms.uTime,
      uRain: sharedUniforms.uRain,
      uOvercast: sharedUniforms.uOvercast,
      uEyeWet: sharedUniforms.uEyeWet,
      uKeyLight: sharedUniforms.uKeyLight,
      uSkyTop: sharedUniforms.uSkyTop,
      uNoiseTexture: { value: getNoiseTexture() },
      uWaves: { value: waterWaves.target.texture },
      uDebugMode: sharedDebugMode,
      ...uniforms,
    },
  });
  return material;
};

/** `onBeforeRender` of every mesh of water: takes the copy its shader looks through. On the mesh, because the renderer never calls a material's. */
export const beforeWater: THREE.Object3D['onBeforeRender'] = (renderer, _scene, camera) => sceneBehind.capture(renderer, camera);

const createChunkWaterMaterial = (seabed: THREE.Texture | null, flow: THREE.Texture | null, stones: THREE.Texture | null = null): UniformMaterial => createWaterMaterial({
  uChunkSize: { value: CHUNK_SIZE_XZ },
  uRipples: waterRippleUniform,
  uFlow: { value: flow ?? noMap() },
  uHasFlow: { value: flow ? 1 : 0 },
  uSeabed: { value: seabed ?? noMap() },
  uHasSeabed: { value: seabed ? 1 : 0 },
  uBeach: { value: beachMap.texture },
  uGround: { value: groundAtlas.texture },
  ...liveUniforms,
  ...(stones ? { uStones: { value: stones } } : {}),
}, false, !!stones);

/** The water of one brook (Brooks.tsx), with the map of the stones in it. */
export const createBrookMaterial = (stones: THREE.Texture): UniformMaterial => createChunkWaterMaterial(null, null, stones);

/** Water beyond the loaded chunks (FarLand). */
export const createFarWaterMaterial = (): UniformMaterial => createWaterMaterial({ uGround: { value: groundAtlas.texture }, uBeach: { value: beachMap.texture } }, true);

/** Seabed (surface height, world Y) texture from the chunk's 32x32 height map. */
export const createSeabedTexture = (heights: Float32Array | undefined): THREE.DataTexture | null => {
  if (!heights || heights.length !== SEABED_SIZE * SEABED_SIZE) return null;
  const half = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    // Columns without a surface count as deep water (keeps filtering sane).
    const h = heights[i] < NO_SURFACE ? WATER_LEVEL - 40 : heights[i];
    half[i] = THREE.DataUtils.toHalfFloat(h);
  }
  // Half float: linear filtering is core in WebGL2 (32-bit float needs an extension).
  const tex = new THREE.DataTexture(half, SEABED_SIZE, SEABED_SIZE, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
};

/** River current (and in alpha the silt it carries) for a chunk, or null when no river runs through it. */
export const createFlowTexture = (cx: number, cz: number): THREE.DataTexture | null => {
  const silt = new Float32Array(FLOW_GRID * FLOW_GRID), flow = computeRiverFlow(cx, cz, silt);
  const data = new Uint8Array(FLOW_GRID * FLOW_GRID * 4);
  let any = false;
  for (let i = 0; i < FLOW_GRID * FLOW_GRID; i++) {
    const strength = flow[i * 3 + 2];
    if (strength > 0.01 || silt[i] > 0.01) any = true;
    data[i * 4] = Math.round((flow[i * 3] * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((flow[i * 3 + 1] * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round(strength * 255);
    data[i * 4 + 3] = Math.round(silt[i] * 255);
  }
  if (!any) return null;
  const tex = new THREE.DataTexture(data, FLOW_GRID, FLOW_GRID, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
};

// Debug: window.__waterDebug(1) shows water depth as greyscale, 4 the waves' slopes (blue: river current), 5 the live water (red: height, green and blue: slope), 0 = normal.
if (typeof window !== 'undefined') {
  (window as unknown as { __waterDebug?: (mode: number) => void }).__waterDebug = (mode: number) => {
    sharedDebugMode.value = mode;
  };
}

export interface WaterMaterialProps {
  /** Chunk surface heights (world Y, 32x32), i.e. chunk.waterBedTex. */
  seabedHeights?: Float32Array;
  /** Chunk coordinates, for the river current. */
  cx: number;
  cz: number;
}

export const WaterMaterial: React.FC<WaterMaterialProps> = React.memo(({ seabedHeights, cx, cz }) => {
  const seabed = useMemo(() => createSeabedTexture(seabedHeights), [seabedHeights]);
  const flow = useMemo(() => createFlowTexture(cx, cz), [cx, cz]);
  const material = useMemo(() => createChunkWaterMaterial(seabed, flow), [seabed, flow]);

  useEffect(() => () => {
    material.dispose();
  }, [material]);
  useEffect(() => () => { seabed?.dispose(); }, [seabed]);
  useEffect(() => () => { flow?.dispose(); }, [flow]);

  return <primitive object={material} attach="material" />;
});
