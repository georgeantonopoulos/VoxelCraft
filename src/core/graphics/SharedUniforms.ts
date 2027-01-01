import * as THREE from 'three';

/**
 * Shared uniforms that can be accessed by any material to avoid
 * hundreds of redundant useFrame calls for time/lighting.
 *
 * These uniforms are updated once per frame by VoxelTerrain.tsx via updateSharedUniforms().
 * Materials reference these directly instead of receiving values via props.
 */
export const sharedUniforms = {
    uTime: { value: 0 },
    /** uTime of the frame before: where things in the wind were (csm_PositionLast). */
    uTimeLast: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunDirection: { value: new THREE.Vector3(0, 1, 0) }, // Unified name
    uFogColor: { value: new THREE.Color('#87CEEB') },
    uFogNear: { value: 23 },
    uFogFar: { value: 85 },
    uShaderFogStrength: { value: 0.9 },
    uShaderFogEnabled: { value: 0.0 },
    uHeightFogEnabled: { value: 1.0 },
    uHeightFogStrength: { value: 0.35 },
    uHeightFogRange: { value: 50.0 },
    uHeightFogOffset: { value: 4.0 },
    uTriplanarDetail: { value: 1.0 },
    uWetnessEnabled: { value: 1.0 },
    uMossEnabled: { value: 1.0 },
    uRoughnessMin: { value: 0.0 },

    // Material debug/visual settings
    uWeightsView: { value: 0 },               // 0=off, 1=snow, 2=grass, 3=snowMinusGrass, 4=dominant

    // Biome-aware fog uniforms (interpolated from camera position)
    uBiomeFogDensityMul: { value: 1.0 },      // Multiplier for fog density
    uBiomeFogHeightMul: { value: 1.0 },       // Multiplier for height fog
    uBiomeFogTint: { value: new THREE.Vector3(0, 0, 0) },  // RGB tint offset
    uBiomeFogAerial: { value: 0.25 },         // Aerial perspective strength
    uBiomeFogEnabled: { value: 1.0 },         // Toggle for biome fog effects

    // Fragment normal perturbation (Phase 1 AAA terrain improvement)
    // Now uses cheap triplanar-derived detail (no extra texture samples)
    uFragmentNormalStrength: { value: 0.6 },  // 0.0=off, 0.4-0.7=good, 1.0=strong
    uFragmentNormalScale: { value: 0.5 },     // Intensity multiplier (0.3-0.7 typical)

    // Global Illumination (voxel light grid)
    uGIEnabled: { value: 1.0 },               // Toggle for GI (0 = off, 1 = on)
    uGIIntensity: { value: 1.0 },             // GI multiplier: baked open-sky light is ~1.0, so 1.0 = neutral albedo

    // Color grading (in-shader, not post-processing)
    uTerrainSaturation: { value: 1.1 },       // 1.0=neutral, >1=more saturated, <1=desaturated

    // Keeper's glow (AmbientController): soft light around the camera in caves / deep night.
    // Weather (WeatherDirector): 0 clear .. 1 fully overcast / raining.
    uOvercast: { value: 0 },
    /** 1 while the eye itself is in water (a dry cellar below the sea's level is not). */
    uEyeWet: { value: 0 },
    uRain: { value: 0 },
    /** What falls as snow instead: 0 none .. 1 thick. It wets nothing. */
    uSnowfall: { value: 0 },
    // Sky dome gradient (SkyDomeRefLink), so water can reflect the real sky.
    uSkyTop: { value: new THREE.Color('#87CEEB') },
    uSkyBottom: { value: new THREE.Color('#bcd4de') },
    /** Light of the sun (or moon) on a surface facing it, clouds included (AtmosphereManager). */
    uKeyLight: { value: new THREE.Color(1, 1, 1) },
    // Last tree struck (TreeLayer shudders the tree whose base is here).
    uTreeHitPos: { value: new THREE.Vector3(0, -9999, 0) },
    uTreeHitTime: { value: -100 },
    // The player's body among the leaves (BrushDirector): its middle, and w how much it stirs them; and a frame ago.
    uBrush: { value: new THREE.Vector4(0, -9999, 0, 0) },
    uBrushLast: { value: new THREE.Vector4(0, -9999, 0, 0) },
    /** How brightly animals' eyes answer the light you carry in the dark. */
    uEyeshine: { value: 0.0 },
    uPlayerGlow: { value: 0.0 },
    uPlayerGlowReach: { value: 1.0 },
    uPlayerGlowColor: { value: new THREE.Color('#d8e6cf') },
};

export interface SharedUniformUpdateParams {
    sunDir?: THREE.Vector3;
    fogColor?: THREE.Color;
    fogNear?: number;
    fogFar?: number;
    shaderFogEnabled?: boolean;
    shaderFogStrength?: number;
    heightFogEnabled?: boolean;
    heightFogStrength?: number;
    heightFogRange?: number;
    heightFogOffset?: number;
    triplanarDetail?: number;
    wetnessEnabled?: boolean;
    mossEnabled?: boolean;
    roughnessMin?: number;
    weightsView?: number;
    // Biome fog parameters
    biomeFogDensityMul?: number;
    biomeFogHeightMul?: number;
    biomeFogTint?: THREE.Vector3;
    biomeFogAerial?: number;
    biomeFogEnabled?: boolean;
    // Fragment normal perturbation
    fragmentNormalStrength?: number;
    fragmentNormalScale?: number;
    // Global Illumination
    giEnabled?: boolean;
    giIntensity?: number;
    // Color grading
    terrainSaturation?: number;
}

/**
 * Update these uniforms once per frame from a central location (e.g. VoxelTerrain.tsx)
 */
export const updateSharedUniforms = (state: { clock: THREE.Clock }, params?: SharedUniformUpdateParams) => {
    sharedUniforms.uTimeLast.value = sharedUniforms.uTime.value;
    sharedUniforms.uTime.value = state.clock.getElapsedTime();
    if (!params) return;

    if (params.sunDir) {
        sharedUniforms.uSunDir.value.copy(params.sunDir);
        sharedUniforms.uSunDirection.value.copy(params.sunDir);
    }
    if (params.fogColor) sharedUniforms.uFogColor.value.copy(params.fogColor);
    if (params.fogNear !== undefined) sharedUniforms.uFogNear.value = params.fogNear;
    if (params.fogFar !== undefined) sharedUniforms.uFogFar.value = params.fogFar;
    if (params.shaderFogEnabled !== undefined) sharedUniforms.uShaderFogEnabled.value = params.shaderFogEnabled ? 1.0 : 0.0;
    if (params.shaderFogStrength !== undefined) sharedUniforms.uShaderFogStrength.value = params.shaderFogStrength;
    if (params.heightFogEnabled !== undefined) sharedUniforms.uHeightFogEnabled.value = params.heightFogEnabled ? 1.0 : 0.0;
    if (params.heightFogStrength !== undefined) sharedUniforms.uHeightFogStrength.value = params.heightFogStrength;
    if (params.heightFogRange !== undefined) sharedUniforms.uHeightFogRange.value = params.heightFogRange;
    if (params.heightFogOffset !== undefined) sharedUniforms.uHeightFogOffset.value = params.heightFogOffset;
    if (params.triplanarDetail !== undefined) sharedUniforms.uTriplanarDetail.value = params.triplanarDetail;
    if (params.wetnessEnabled !== undefined) sharedUniforms.uWetnessEnabled.value = params.wetnessEnabled ? 1.0 : 0.0;
    if (params.mossEnabled !== undefined) sharedUniforms.uMossEnabled.value = params.mossEnabled ? 1.0 : 0.0;
    if (params.roughnessMin !== undefined) sharedUniforms.uRoughnessMin.value = params.roughnessMin;
    if (params.weightsView !== undefined) sharedUniforms.uWeightsView.value = terrainViewOverride ?? params.weightsView;

    // Biome fog parameters
    if (params.biomeFogDensityMul !== undefined) sharedUniforms.uBiomeFogDensityMul.value = params.biomeFogDensityMul;
    if (params.biomeFogHeightMul !== undefined) sharedUniforms.uBiomeFogHeightMul.value = params.biomeFogHeightMul;
    if (params.biomeFogTint) sharedUniforms.uBiomeFogTint.value.copy(params.biomeFogTint);
    if (params.biomeFogAerial !== undefined) sharedUniforms.uBiomeFogAerial.value = params.biomeFogAerial;
    if (params.biomeFogEnabled !== undefined) sharedUniforms.uBiomeFogEnabled.value = params.biomeFogEnabled ? 1.0 : 0.0;

    // Fragment normal perturbation
    if (params.fragmentNormalStrength !== undefined) sharedUniforms.uFragmentNormalStrength.value = params.fragmentNormalStrength;
    if (params.fragmentNormalScale !== undefined) sharedUniforms.uFragmentNormalScale.value = params.fragmentNormalScale;

    // Global Illumination
    if (params.giEnabled !== undefined) sharedUniforms.uGIEnabled.value = params.giEnabled ? 1.0 : 0.0;
    if (params.giIntensity !== undefined) sharedUniforms.uGIIntensity.value = params.giIntensity;

    // Color grading
    if (params.terrainSaturation !== undefined) sharedUniforms.uTerrainSaturation.value = params.terrainSaturation;

};

/**
 * Debug: window.__terrainView(n) forces a terrain debug view (null restores):
 * 1 snow, 2 grass, 3 snow-grass, 4 dominant channel,
 * 5 baked GI light, 6 albedo (unlit), 7 shading normal (world).
 * Views 5-7 are emissive-only so scene lighting does not alter them.
 */
let terrainViewOverride: number | null = null;
if (typeof window !== 'undefined') {
  (window as unknown as { __terrainView?: (n: number | null) => void }).__terrainView = (n) => {
    terrainViewOverride = n;
    if (n !== null) sharedUniforms.uWeightsView.value = n;
  };
}
