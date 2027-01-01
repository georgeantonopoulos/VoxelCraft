import * as THREE from 'three';
import { getMeadowMap } from '@features/terrain/logic/meadowMap';
import { tracks } from '@features/terrain/logic/tracks';
import { swardWear } from '@features/terrain/logic/swardWear';
import { woodShade } from '@features/terrain/logic/woodShade';
import { beachMap } from '@features/terrain/logic/beachMap';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import React, { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { litMaterial, type UniformMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from './SharedUniforms';
import { uStands } from '@features/terrain/logic/standing';
import { burnUniform } from './burns';
import { getTerrainTextureArrays } from './pbr/TerrainTextureArrays';

import { triplanarVertexShader as vertexShader, triplanarFragmentShader as fragmentShader } from './TriplanarShader';

// Shared material instance to avoid redundant shader compilation/patching per chunk.
type TerrainMaterial = UniformMaterial & Partial<Pick<THREE.MeshStandardMaterial, 'fog' | 'wireframe'>>;
let shared: { whole: TerrainMaterial; edge: TerrainMaterial } | null = null;
let noiseTextureInitialized = false;

const PLACEHOLDER_NOISE_3D = (() => {
  const data = new Uint8Array([255, 255, 255, 255]);
  const tex = new THREE.Data3DTexture(data, 1, 1, 1);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.needsUpdate = true;
  return tex;
})();

/**
 * Creates the shared terrain material singleton.
 *
 * All uniform values come from sharedUniforms, which are updated once per frame
 * by VoxelTerrain.tsx via updateSharedUniforms(). This eliminates prop drilling
 * and redundant uniform updates.
 */
/** `whole` for chunks close by; `edge` for those that give way to the far land somewhere (`standing.ts`): leaving pixels out costs more. */
export const terrainMaterials = (): { whole: TerrainMaterial; edge: TerrainMaterial } => {
  if (shared) return shared;

  // PBR texture arrays start as flat palette colours and fill in as layers are
  // synthesised (workers) or read from the IndexedDB cache.
  const pbr = getTerrainTextureArrays();

  // Material-specific uniforms (colors, textures) that don't change per-frame
  const materialUniforms = {
    uPbrA: { value: pbr.albedoHeight },
    uPbrB: { value: pbr.normalRoughAO },
    uPbrScale: { value: pbr.scales },
    uNoiseTexture: { value: PLACEHOLDER_NOISE_3D },
    uGround: { value: groundAtlas.texture },
    uMeadowMap: { value: getMeadowMap() },
    uWear: { value: swardWear.texture },
    uTracks: { value: tracks.texture },
    uShade: { value: woodShade.texture },
    uBeach: { value: beachMap.texture },
    uColorStone: { value: new THREE.Color('#888c8d') },
    uColorGrass: { value: new THREE.Color('#41a024') },
    uColorDirt: { value: new THREE.Color('#755339') },
    uColorSand: { value: new THREE.Color('#ebd89f') },
    uColorSnow: { value: new THREE.Color('#ffffff') },
    uColorWater: { value: new THREE.Color('#0099ff') },
    uColorClay: { value: new THREE.Color('#a67b5b') },
    uColorMoss: { value: new THREE.Color('#4a6b2f') },
    uColorBedrock: { value: new THREE.Color('#2a2a2a') },
    uColorRedSand: { value: new THREE.Color('#d45d35') },
    uColorTerracotta: { value: new THREE.Color('#9e5e45') },
    uColorIce: { value: new THREE.Color('#a3d9ff') },
    uColorJungleGrass: { value: new THREE.Color('#2e8b1d') },
    uColorGlowStone: { value: new THREE.Color('#00e5ff') },
    uColorObsidian: { value: new THREE.Color('#0a0814') },
    uOpacity: { value: 1 },
    uMacroStrength: { value: 1.0 },
    uCavityStrength: { value: 1.0 },
    uWindDirXZ: { value: new THREE.Vector2(0.85, 0.25) },
    uNormalStrength: { value: 1.0 },
    uWaterLevel: { value: 4.5 },
    // Note: GI uniforms (uGIEnabled, uGIIntensity) come from sharedUniforms
    // and are updated via updateSharedUniforms() in VoxelTerrain
  };

  // Merge with sharedUniforms - these are updated by VoxelTerrain each frame
  const uniforms = {
    ...sharedUniforms,
    uBurns: burnUniform,
    uStands,
    ...materialUniforms,
  };

  const make = (defines: Record<string, string>): TerrainMaterial => litMaterial({
    defines,
    baseMaterial: THREE.MeshStandardMaterial,
    roughness: 0.9,
    metalness: 0.0,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide,
    vertexShader: vertexShader,
    fragmentShader: fragmentShader,
    uniforms: uniforms,
    shadow: {}, // the text does not move the ground
  });

  return (shared = { whole: make({}), edge: make({ EDGE: '' }) });
};

/**
 * Props that affect material properties (not uniforms).
 * These cannot be in sharedUniforms because they're THREE.Material properties.
 */
export interface TriplanarMaterialProps {
  /** Enable Three.js scene fog on this material */
  threeFogEnabled?: boolean;
  /** Enable polygon offset for z-fighting prevention */
  polygonOffsetEnabled?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  /** Render as wireframe */
  wireframe?: boolean;
}

/**
 * Triplanar terrain material component.
 *
 * Most rendering settings (fog, wetness, moss, triplanar detail, etc.) are now
 * controlled via sharedUniforms, which VoxelTerrain.tsx updates once per frame.
 * This component only handles:
 * 1. Lazy noise texture initialization
 * 2. Material properties that aren't uniforms (wireframe, polygonOffset, fog flag)
 */
export const TriplanarMaterial: React.FC<TriplanarMaterialProps> = React.memo(({
  threeFogEnabled = true,
  polygonOffsetEnabled = false,
  polygonOffsetFactor = -1.0,
  polygonOffsetUnits = -1.0,
  wireframe = false,
}) => {
  const mats = useMemo(() => terrainMaterials(), []), mat = mats.whole;

  useFrame((state) => {
    if (!mat) return;

    // Lazy initialization of noise texture (only runs once)
    if (!noiseTextureInitialized) {
      const uniforms = (mat as any).uniforms;
      if (uniforms.uNoiseTexture.value === PLACEHOLDER_NOISE_3D) {
        uniforms.uNoiseTexture.value = getNoiseTexture();
        noiseTextureInitialized = true;
      }
    }

    // Update material properties that can't be uniforms
    // These are inexpensive property assignments, not uniform uploads
    for (const m of [mats.whole, mats.edge]) {
      m.polygonOffset = polygonOffsetEnabled;
      m.polygonOffsetFactor = polygonOffsetFactor;
      m.polygonOffsetUnits = polygonOffsetUnits;
      m.wireframe = wireframe;
      m.fog = threeFogEnabled;
    }

    // Sync fog color from scene (if scene fog exists)
    if (state.scene.fog && (state.scene.fog as any).color) {
      const uniforms = (mat as any).uniforms;
      uniforms.uFogColor.value.copy((state.scene.fog as any).color);
    }
  });

  return <primitive object={mat} attach="material" />;
});
