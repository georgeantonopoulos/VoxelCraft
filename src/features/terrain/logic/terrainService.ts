
import { CHUNK_SIZE_XZ, CHUNK_SIZE_Y, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, WATER_LEVEL, ISO_LEVEL, MESH_Y_OFFSET, BED_TOP, SNAP_EPSILON } from '@/constants';
import { noise as noise3D, hash01, noiseToUniform } from '@core/math/noise';
import { MaterialType, ChunkMetadata } from '@/types';
import { BiomeManager, getCaveSettings, WorldType } from './BiomeManager';
import { columnInfo, ColumnInfo, MAX_SURFACE_Y, overhangFade } from './terrainShape';

import { RockVariant } from './GroundItemKinds';

export const MATERIAL_HARDNESS: Record<number, number> = {
    [MaterialType.DIRT]: 1.0,
    [MaterialType.GRASS]: 1.0,
    [MaterialType.SAND]: 1.0,
    [MaterialType.RED_SAND]: 1.0,
    [MaterialType.CLAY]: 0.8,
    [MaterialType.MOSSY_STONE]: 0.4,
    [MaterialType.STONE]: 0.3,
    [MaterialType.TERRACOTTA]: 0.3,
    [MaterialType.OBSIDIAN]: 0.1,
    [MaterialType.GLOW_STONE]: 0.2,
    [MaterialType.BEDROCK]: 0.0,
    [MaterialType.SNOW]: 0.8,
    [MaterialType.ICE]: 0.5,
    [MaterialType.JUNGLE_GRASS]: 1.0,
    [MaterialType.WATER]: 1.0,
    [MaterialType.AIR]: 1.0
};
import { TreeType } from './VegetationConfig';
import { MAX_TREES_PER_CHUNK, TREE_CELL, rollTreeCell, treeRank, treeScale, treeSink, treeSlopeLimit, treeVariety } from './treePlacement';
import { ChunkModification } from '@/state/WorldDB';
import { SCOOP_RADIUS } from './digging';
import { awayFrom, floorUnder, inTheWayOf, mouthsAt, mouthsNear, passageAt, rocksAt, type CaveAt, type CaveMouth } from './caveMouths';

/** Within a few metres of a river's edge. */
const isRiverBank = (x: number, z: number): boolean => {
    const c = columnInfo(x, z);
    return Math.abs(c.river) < c.riverHalf * 1.6 + 4;
};

// Helper to find surface height at specific world coordinates
// Helper to find surface height at specific world coordinates
// Returns a Signed Distance Field (SDF) approximation
// Negative = Inside Cave (Air), Positive = Outside Cave (Solid)
const smoothstep01 = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};

/**
 * Cave styles, blended by climate. Each voxel used to take its biome's cave
 * settings, and the styles sample noise at different scales, so under every
 * biome border tunnels ended in a flat wall where one style met the next.
 * Now each style's SDF is computed where it has weight and the SDFs are
 * blended, so tunnels flow across borders.
 */
export interface CaveStyleWeights { grass: number; desert: number; cold: number }

const CAVE_STYLES = {
    grass: getCaveSettings('THE_GROVE'),  // winding tunnels
    desert: getCaveSettings('DESERT'),    // broad, slow galleries
    cold: getCaveSettings('SNOW'),        // tight, twisting fissures (snow, ice, mountains)
};

/** Cave style weights for a column from its climate (sum to 1). */
export function caveStyleWeights(temp: number, humid: number, erosion: number): CaveStyleWeights {
    const e01 = (erosion + 1) / 2;
    let cold = Math.max(smoothstep01(-0.3, -0.7, temp), smoothstep01(0.7, 0.8, e01));
    let desert = smoothstep01(0.3, 0.7, temp) * smoothstep01(-0.3, -0.7, humid) * (1 - cold);
    const sum = cold + desert;
    if (sum > 1) { cold /= sum; desert /= sum; }
    return { grass: Math.max(0, 1 - cold - desert), desert, cold };
}

function caveStyleSdf(warpX: number, wy: number, warpZ: number, st: { scale: number; threshold: number; frequency: number }): number {
    // Tube algorithm: distance from the zero-crossing of two independent noise fields.
    const noiseA = noise3D(warpX * st.scale, wy * st.scale * 1.5 * st.frequency, warpZ * st.scale);
    const noiseB = noise3D((warpX + 123.45) * st.scale, (wy + 123.45) * st.scale * 1.5 * st.frequency, (warpZ + 123.45) * st.scale);
    const tunnelVal = Math.sqrt(noiseA * noiseA + noiseB * noiseB);
    // (val - threshold) is negative inside; x50 converts noise units to density units.
    return (tunnelVal - st.threshold) * 50.0;
}

function getCavernModifier(wx: number, wy: number, wz: number, w: CaveStyleWeights): number {
    const warpStrength = 4.0;
    const warpX = wx + noise3D(wx * 0.01, wy * 0.01, wz * 0.01) * warpStrength;
    const warpZ = wz + noise3D(wx * 0.01 + 100, wy * 0.01, wz * 0.01) * warpStrength;
    let sdf = 0;
    if (w.grass > 0.001) sdf += w.grass * caveStyleSdf(warpX, wy, warpZ, CAVE_STYLES.grass);
    if (w.desert > 0.001) sdf += w.desert * caveStyleSdf(warpX, wy, warpZ, CAVE_STYLES.desert);
    if (w.cold > 0.001) sdf += w.cold * caveStyleSdf(warpX, wy, warpZ, CAVE_STYLES.cold);
    return sdf;
}

/** Cave SDF at a world point for a given climate (exported for continuity tests). */
export function caveSdfAt(wx: number, wy: number, wz: number, temp: number, humid: number, erosion: number): number {
    return getCavernModifier(wx, wy, wz, caveStyleWeights(temp, humid, erosion));
}

// The world currently uses a single vertical chunk stack. If the computed surface height goes
// above the top of the chunk volume, the column can become "all solid" and the surface won't
// be extracted by the mesher. Keep a small margin for overhang noise near the surface.
/** Overhang-noise evaluation band around the column surface (see generateChunk). */
const OVERHANG_BAND_ABOVE = 8;
const OVERHANG_BAND_BELOW = 24;

/** treePositions stride: x, y, z, type, scale. */
const TREE_STRIDE = 5;


/** The tunnels as `caveMouths` asks for them. */
export const tunnelAt: CaveAt = (x, y, z, c) => caveSdfAt(x, y, z, c.temp, c.humid, c.erosion);

export class TerrainService {

    /**
     * Topmost walkable island surface over a Sky Archipelago column, or null
     * when the column is open void. Same density as generateChunk's sky branch.
     */
    static skyIslandTop(wx: number, wz: number): number | null {
        const islandCenterY = 40, islandHeight = 30;
        const densityAt = (y: number) => {
            const grad = 1.0 - Math.abs(y - islandCenterY) / islandHeight;
            if (grad < 0) return -100;
            return noise3D(wx * 0.05, y * 0.05, wz * 0.05) + grad * 2.0 - 1.0;
        };
        let prev = densityAt(islandCenterY + islandHeight + 1);
        for (let y = islandCenterY + islandHeight; y >= islandCenterY - islandHeight; y--) {
            const d = densityAt(y);
            if (d > ISO_LEVEL && prev <= ISO_LEVEL) {
                // Interpolate the crossing between y and y + 1.
                return y + (d - ISO_LEVEL) / (d - prev);
            }
            prev = d;
        }
        return null;
    }

    /**
     * How high the land stands over a point, asked a few steps up the slope as well: in the face of a
     * cliff there is rock behind and above, though the sky is open straight overhead. By the metre,
     * and no further than `enough`.
     */
    static landOver(wx: number, wz: number, enough = Infinity, heightAt: (x: number, z: number) => number = TerrainService.getHeightAt): number {
        const x = Math.floor(wx) + 0.5, z = Math.floor(wz) + 0.5, d = 3;
        let top = heightAt(x, z);
        for (const [dx, dz] of [[d, 0], [-d, 0], [0, d], [0, -d]]) if (top < enough) top = Math.max(top, heightAt(x + dx, z + dz));
        return top;
    }

    // Helper to find surface height at specific world coordinates
    // Now delegates to BiomeManager's parameter system
    // IMPORTANT: Must apply Sacred Grove terrain flattening to match generateChunk()
    static getHeightAt(wx: number, wz: number): number {
        const biome = BiomeManager.getBiomeAt(wx, wz);
        if (biome === 'SKY_ISLANDS') {
            // The top of the highest island over this column (the fixed island
            // centre put spawns and creatures inside or between the islands).
            return TerrainService.skyIslandTop(wx, wz) ?? 40;
        }

        // Same column model as generateChunk (terrainShape.ts).
        const { height: h, groveMod: sacredGroveMod } = columnInfo(wx, wz);

        // generateChunk adds an overhang term (|overhang| <= ~6.3) to the density,
        // which moves the real surface by several voxels. Solve for the topmost
        // ISO crossing of the same density (caves ignored) so creatures, fireflies
        // and spawns sit on the actual ground instead of floating or buried.
        const overhangMul = 6 * sacredGroveMod.overhangMultiplier;
        // The ground before a cave mouth is cut down to its floor.
        const mouths = mouthsAt(wx, wz);
        const densityAt = (y: number) => {
            const land = h + noise3D(wx * 0.06, y * 0.08, wz * 0.06) * overhangMul * overhangFade(y, h);
            let d = land - y;
            for (const m of mouths) d = Math.min(d, ISO_LEVEL + passageAt(m, wx, y, wz, land));
            return d;
        };
        const top = Math.ceil(h + OVERHANG_BAND_ABOVE);
        let prevD = densityAt(top);
        for (let y = top - 1; y >= Math.floor(h - OVERHANG_BAND_ABOVE - (mouths.length ? 6 : 0)); y--) {
            const d = densityAt(y);
            if (d > ISO_LEVEL && prevD <= ISO_LEVEL) {
                return y + (d - ISO_LEVEL) / (d - prevD);
            }
            prevD = d;
        }
        return h;
    }

    static generateChunk(cx: number, cz: number, modifications: ChunkModification[] = []): {
        density: Float32Array,
        material: Uint8Array,
        metadata: ChunkMetadata,
        floraPositions: Float32Array, // Lumina flora (collectibles) in caverns
        treePositions: Float32Array,  // Surface trees
        stickPositions: Float32Array, // Surface sticks (collectibles) near trees
        rockPositions: Float32Array,  // Stones (collectibles) on ground (surface/caves)
        largeRockPositions: Float32Array, // Large rocks (non-pickup) with collision
        rootHollowPositions: Float32Array,
        fireflyPositions: Float32Array, // Ambient fireflies (surface swarms)
        mouths: CaveMouth[] // Cave mouths that touch this chunk
    } {
        const sizeX = TOTAL_SIZE_XZ;
        const sizeY = TOTAL_SIZE_Y;
        const sizeZ = TOTAL_SIZE_XZ;

        const density = new Float32Array(sizeX * sizeY * sizeZ);
        const material = new Uint8Array(sizeX * sizeY * sizeZ);
        const wetness = new Uint8Array(sizeX * sizeY * sizeZ);
        const mossiness = new Uint8Array(sizeX * sizeY * sizeZ);
        // Topsoil a voxel would carry if it turned out to be the exposed surface
        // (set where the depth rule gave it subsoil instead; 0 = none).
        const topsoil = new Uint8Array(sizeX * sizeY * sizeZ);
        const floraCandidates: number[] = []; // Cavern lumina flora
        const treeCandidates: number[] = [];  // Surface trees
        const stickCandidates: number[] = []; // Surface sticks (collectible)
        const rockCandidates: number[] = []; // Stones (collectible)
        const largeRockCandidates: number[] = []; // Large rocks (non-pickup)
        const rootHollowCandidates: number[] = [];
        const fireflyCandidates: number[] = []; // Surface firefly motes (clustered swarms)

        const worldOffsetX = cx * CHUNK_SIZE_XZ;
        const worldOffsetZ = cz * CHUNK_SIZE_XZ;

        // NOTE: Avoid large generation-time hysteresis around ISO_LEVEL.
        // A big band can move the surface differently per chunk and create real cracks at borders.
        // If we need to avoid exact-ISO degenerates, use a tiny deterministic nudge instead.
        const ISO_NUDGE = 0.0001;

        // Column surface heights on a grid one cell wider than the chunk, so every
        // column also knows its slope (steep ground exposes bare rock).
        const mouths = mouthsNear(worldOffsetX - PAD, worldOffsetZ - PAD, worldOffsetX + CHUNK_SIZE_XZ + PAD, worldOffsetZ + CHUNK_SIZE_XZ + PAD, tunnelAt);
        const GRID = sizeX + 2;
        const gridInfo: ColumnInfo[] = new Array(GRID * GRID);
        for (let gz = 0; gz < GRID; gz++) {
            for (let gx = 0; gx < GRID; gx++) {
                gridInfo[gx + gz * GRID] = columnInfo(gx - 1 - PAD + worldOffsetX, gz - 1 - PAD + worldOffsetZ);
            }
        }

        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                // Column Setup
                const wx = (x - PAD) + worldOffsetX;
                const wz = (z - PAD) + worldOffsetZ;

                const col = gridInfo[(x + 1) + (z + 1) * GRID];
                const climate = col.climate;
                // Sacred Groves are flat, barren clearings where Root Hollows spawn.
                const sacredGroveMod = col.groveMod;
                const colSurfaceHeight = col.height;
                const colSlope = Math.hypot(
                    gridInfo[(x + 2) + (z + 1) * GRID].height - gridInfo[x + (z + 1) * GRID].height,
                    gridInfo[(x + 1) + (z + 2) * GRID].height - gridInfo[(x + 1) + z * GRID].height
                ) * 0.5;
                // 0 on gentle ground, 1 on cliffs (~50 degrees and up).
                const colRockiness = sacredGroveMod.useBarrenMaterial ? 0 : Math.min(1, Math.max(0, (colSlope - 0.85) / 0.5));
                const colNormBreach = (noise3D(wx * 0.005, 0, wz * 0.005) + 1) * 0.5;
                const colCaveStyle = caveStyleWeights(climate.temp, climate.humid, climate.erosion);
                // Overhang noise can only change a decision within this band around the
                // surface: |overhang| <= ~6.3, so above the band d < ISO regardless, and
                // below it every threshold (crust 4, soil <= 9, lumina 15) is already
                // exceeded. Outside the band overhang is treated as 0 (sign/material exact).
                const cliffBandTop = colSurfaceHeight + OVERHANG_BAND_ABOVE;
                const cliffBandBottom = colSurfaceHeight - OVERHANG_BAND_BELOW;

                for (let y = 0; y < sizeY; y++) {
                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    const wy = (y - PAD) + MESH_Y_OFFSET;

                    // AAA FIX: Value-Based Biome Dithering
                    // Dither varies with Y to hide transition seams in 3D
                    const DITHER_AMP = 0.05;
                    const ditherNoise = noise3D(wx * 0.1, wy * 0.1, wz * 0.1);

                    // (columnInfo has already cooled the air with height.)
                    const ditheredTemp = climate.temp + ditherNoise * DITHER_AMP;
                    const ditheredHumid = climate.humid + ditherNoise * DITHER_AMP;

                    // IMPORTANT:
                    // Biome selection must include continentalness/erosion intercepts (e.g. BEACH),
                    // otherwise shoreline materials never switch to sand.
                    // We keep the existing Y-dithered temp/humid for 3D seam hiding, while using
                    // column-constant continent/erosion to keep coastlines coherent.
                    const biome = BiomeManager.getBiomeFromMetrics(
                        ditheredTemp,
                        ditheredHumid,
                        climate.continent,
                        climate.erosion,
                        colSurfaceHeight
                    );

                    let d = 0;
                    let surfaceHeight = 0;
                    let isSkyIsland = (biome === 'SKY_ISLANDS');

                    // Initialize overhang to avoid ReferenceError
                    let overhang = 0;
                    // Metres to the wall of a cave mouth.
                    let wall = Infinity;

                    if (isSkyIsland) {
                        // --- Sky Archipelago Logic ---
                        const islandCenterY = 40;
                        const islandHeight = 30; // Radius roughly

                        const n3d = noise3D(wx * 0.05, wy * 0.05, wz * 0.05);
                        // Gradient: 1.0 at center, 0.0 at edges
                        const distY = Math.abs(wy - islandCenterY);
                        const grad = 1.0 - (distY / islandHeight);

                        // If grad is negative, we are far away
                        if (grad < 0) {
                            d = -100;
                        } else {
                            d = n3d + (grad * 2.0) - 1.0;
                        }

                        // Hard bottom limit
                        if (wy < -10) d = -100;

                        // Fake "Surface Height"
                        surfaceHeight = islandCenterY;
                    } else {
                        // --- Standard Terrain Logic ---

                        // Domain-warped height (column-constant, computed above)
                        surfaceHeight = colSurfaceHeight;

                        // Cliff/Overhang noise (only where it can matter, see cliffBand*)
                        const cliffNoise = (wy <= cliffBandTop && wy >= cliffBandBottom)
                            ? noise3D(wx * 0.06, wy * 0.08, wz * 0.06)
                            : 0;
                        // Apply Sacred Grove flattening to overhangs
                        overhang = cliffNoise * 6 * sacredGroveMod.overhangMultiplier * overhangFade(wy, surfaceHeight);

                        d = surfaceHeight - wy + overhang;

                        // --- NEW CAVE LOGIC (SDF) ---
                        // Only calc caves if we are somewhat near ground or deep?
                        // Optimization: Skip cave calc if d is huge (sky) or tiny (deep underground bedrock)?
                        // No, deep underground needs caves.
                        // Congruent Breach Logic
                        const settings = getCaveSettings(biome);
                        const normBreach = colNormBreach;

                        let crustThickness = 4.0;
                        const isSteep = (cliffNoise > 0.4);
                        const isBreachZone = (normBreach < settings.surfaceBreachChance);

                        if (isSteep || isBreachZone) {
                            crustThickness = 0.5;
                        }

                        // SDF BLENDING:
                        // Only allow caves to affect the density if we're below the crust threshold.
                        // For surface breaches (thin crust), also require the cave to be large enough
                        // to create a player-sized opening. This prevents tiny "pinhole" cave openings
                        // that cause mesh artifacts and look unnatural.
                        const MIN_SURFACE_CAVE_SIZE = -12; // Cave SDF must be this negative (~1.2 voxels into cave)
                        const isBelowCrust = d > crustThickness;
                        const isNearSurface = d < 3.0; // Within 3 voxels of surface

                        // Apply cave if: below crust AND (either deep enough OR cave is large)
                        // The cave SDF (4 noise lookups) is only needed below the crust.
                        if (isBelowCrust) {
                            const caveMod = getCavernModifier(wx, wy, wz, colCaveStyle);
                            const isLargeCave = caveMod < MIN_SURFACE_CAVE_SIZE;
                            if (!isNearSurface || isLargeCave) {
                                d = Math.min(d, caveMod);
                            }
                        }

                        // Where caves open to the sky.
                        for (const m of mouths) d = Math.max(d, ISO_LEVEL + Math.min(floorUnder(m, wx, wy, wz), surfaceHeight + overhang - wy));
                        for (const m of mouths) wall = Math.min(wall, passageAt(m, wx, wy, wz, surfaceHeight + overhang));
                        d = Math.min(d, ISO_LEVEL + wall);

                        // Bedrock
                        if (wy <= MESH_Y_OFFSET) d += 100.0;
                        else if (wy <= MESH_Y_OFFSET + 3) d += 20.0;
                    }

                    // --- GEN HYSTERESIS ---
                    // Keep the SDF continuous across chunks. Use a tiny deterministic nudge so both
                    // sides of a chunk border make the same decision for the same (wx,wy,wz).
                    if (Math.abs(d - ISO_LEVEL) < ISO_NUDGE) {
                        // Integer-ish hash (deterministic, cheap, stable across workers)
                        const seed = ((wx * 73856093) ^ (wy * 19349663) ^ (wz * 83492791)) | 0;
                        d = ISO_LEVEL + ((seed & 1) === 0 ? -ISO_NUDGE : ISO_NUDGE);
                    }

                    density[idx] = d;

                    // NOTE: Root Hollow placement moved to post-pass (Section 3.65)
                    // to ensure only 1 per Sacred Grove and proper surface detection

                    // --- 3. Material Generation ---

                    if (d > ISO_LEVEL) { // If solid
                        // --- Lumina Depths Logic (Deep Underground) ---
                        // Only applies if we are deep relative to the world AND deep relative to the local surface
                        const depthFromSurface = (surfaceHeight + overhang) - wy;

                        if (wy < -20 && !isSkyIsland && depthFromSurface > 15.0) {
                            const luminaNoise = noise3D(wx * 0.05, wy * 0.05, wz * 0.05);
                            const veinNoise = noise3D(wx * 0.15, wy * 0.15, wz * 0.15);

                            // FIX: Ensure bedrock exists at the bottom even in Lumina Depths
                            if (wy <= BED_TOP) {
                                material[idx] = MaterialType.BEDROCK;
                            } else if (luminaNoise > 0.0) {
                                material[idx] = MaterialType.OBSIDIAN;
                                if (veinNoise > 0.6) {
                                    material[idx] = MaterialType.GLOW_STONE;
                                }
                            } else {
                                material[idx] = MaterialType.STONE;
                            }

                        } else if (isSkyIsland) {
                            // A soil profile: grass on every top open to the sky, a
                            // little earth under it, rock on the sides and undersides
                            // (with moss). Random 3D blotches put grass on cliff faces
                            // and left the tops bare grey rock.
                            const skyD = (y2: number) => {
                                const g2 = 1.0 - Math.abs(y2 - 40) / 30;
                                return g2 < 0 ? -100 : noise3D(wx * 0.05, y2 * 0.05, wz * 0.05) + g2 * 2.0 - 1.0;
                            };
                            if (skyD(wy + 1) <= ISO_LEVEL) {
                                material[idx] = MaterialType.GRASS;
                            } else if (skyD(wy + 2) <= ISO_LEVEL || skyD(wy + 3) <= ISO_LEVEL) {
                                material[idx] = MaterialType.DIRT;
                            } else {
                                material[idx] = noise3D(wx * 0.12, wy * 0.12, wz * 0.12) > 0.3 ? MaterialType.MOSSY_STONE : MaterialType.STONE;
                            }
                        } else {
                            // --- Standard Surface & Cavern Materials ---
                            // Sacred Grove Override: drained, dry earth (not orange sand):
                            // quiet to look at, and as soil it can green again (humidity).
                            const biomeMat = sacredGroveMod.useBarrenMaterial
                                ? MaterialType.DIRT
                                : BiomeManager.getGroundCover(biome, ditheredTemp, colSlope, ditherNoise);

                            const soilNoise = noise3D(wx * 0.1, wy * 0.1, wz * 0.1);
                            const soilDepth = 6.0 + soilNoise * 3.0; // depth of surface soil
                            const depth = (surfaceHeight + overhang) - wy;

                            if (wy <= BED_TOP) {
                                material[idx] = MaterialType.BEDROCK;
                            } else if (wall < 2.4 + soilNoise * 1.4) {
                                // A cave opens where rock comes out of the land.
                                material[idx] = BiomeManager.getUndergroundMaterials(biome).primary;
                            } else if (wall < 4 + soilNoise * 1.4 && (biomeMat === MaterialType.GRASS || biomeMat === MaterialType.JUNGLE_GRASS)) {
                                // Trodden earth between it and the turf.
                                material[idx] = MaterialType.DIRT;
                            } else if (depth > soilDepth) {
                                // --- UNDERGROUND / CAVERN WALLS ---
                                const { primary, secondary } = BiomeManager.getUndergroundMaterials(biome);
                                const matNoise = noise3D(wx * 0.08, wy * 0.08, wz * 0.08);
                                if (matNoise > 0.4) {
                                    material[idx] = secondary;
                                } else {
                                    material[idx] = primary;
                                }

                            } else {
                                // --- SURFACE SOIL ---
                                if (colRockiness > 0 && colRockiness + soilNoise * 0.25 > 0.5) {
                                    // Steep slopes and cliffs shed soil (and snow): bare rock.
                                    material[idx] = BiomeManager.getUndergroundMaterials(biome).primary;
                                } else if (sacredGroveMod.useBarrenMaterial) {
                                    // Sacred Grove: drained dry earth over stone.
                                    material[idx] = MaterialType.DIRT;
                                    if (depth > 2.5) { material[idx] = MaterialType.STONE; topsoil[idx] = MaterialType.DIRT; }
                                } else if (biome === 'BEACH') {
                                    // Beaches need a thicker sand cap than deserts for smooth meshing:
                                    // material weights are neighborhood-splatted, so a 1-2 voxel cap often
                                    // blends away into dirt/stone and becomes visually "green" at the shore.
                                    const sandDepth = 6.0 + soilNoise * 2.0; // 6..8 voxels
                                    material[idx] = MaterialType.SAND;
                                    if (depth > sandDepth) { material[idx] = MaterialType.STONE; topsoil[idx] = MaterialType.SAND; }
                                } else if (biomeMat === MaterialType.SAND || biomeMat === MaterialType.RED_SAND) {
                                    material[idx] = biomeMat;
                                    if (depth > 2) {
                                        material[idx] = (biomeMat === MaterialType.SAND) ? MaterialType.STONE : MaterialType.TERRACOTTA;
                                        topsoil[idx] = biomeMat;
                                    }
                                } else if (biomeMat === MaterialType.SNOW || biomeMat === MaterialType.ICE) {
                                    material[idx] = biomeMat;
                                } else {
                                    if (depth < 1.5) {
                                        material[idx] = biomeMat;
                                    } else {
                                        material[idx] = MaterialType.DIRT;
                                        topsoil[idx] = biomeMat;
                                    }
                                }
                            }
                        }
                    } else {
                        // --- Air (Water is filled in a post-pass) ---
                        // IMPORTANT:
                        // We avoid "fill every air voxel below sea level" here because it floods sealed caves.
                        // Instead, we place sea-level water in a post-pass that only fills columns that are
                        // vertically open to the sky at sea level.
                        material[idx] = MaterialType.AIR;

                    }
                }
            }
        }

        // --- 3.2 Topsoil on the real exposed surface (Post-Pass) ---
        // "depth" above is surfaceHeight + overhang - wy, and the overhang noise
        // changes (and fades out) with height, so the top solid voxel of a column
        // can come out 2+ m "deep" and get subsoil: dirt lines and blocky dirt
        // patches in grass, stone specks in sand. The top two solid voxels under
        // the column's first air get their topsoil back.
        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                const colBase = x + z * sizeX * sizeY;
                let run = -1;
                for (let y = sizeY - 1; y >= 0; y--) {
                    const idx = colBase + y * sizeX;
                    if (density[idx] <= ISO_LEVEL) { if (run >= 0) break; continue; }
                    run++;
                    if (run >= 2) break;
                    if (topsoil[idx] !== 0) material[idx] = topsoil[idx];
                }
            }
        }

        // --- 3.25 Sea-level water fill (Post-Pass) ---
        // Fill only columns that are open to the sky at sea level to avoid flooding sealed caves.
        // This is an intentionally simple rule for V1 (no dynamic fluid sim yet).
        //
        // Grid worldY = (yIndex - PAD) + MESH_Y_OFFSET  =>  yIndex = worldY - MESH_Y_OFFSET + PAD.
        const seaGridYRaw = Math.floor(WATER_LEVEL - MESH_Y_OFFSET) + PAD;
        const seaGridY = Math.max(PAD, Math.min(sizeY - PAD - 2, seaGridYRaw));

        for (let z = 0; z < sizeZ; z++) {
            for (let x = 0; x < sizeX; x++) {
                const wx = (x - PAD) + worldOffsetX;
                const wz = (z - PAD) + worldOffsetZ;

                // No oceans for sky islands.
                const columnBiome = BiomeManager.getBiomeAt(wx, wz);
                if (columnBiome === 'SKY_ISLANDS') continue;

                const waterMat = (columnBiome === 'SNOW' || columnBiome === 'ICE_SPIKES')
                    ? MaterialType.ICE
                    : MaterialType.WATER;

                // 1) Must be vertically open to the sky above sea level (prevents flooding under overhangs).
                // We check from sea level + 1 to avoid self-shadowing or tiny ground-level details.
                let skyVisible = true;
                for (let y = sizeY - 2; y > seaGridY; y--) {
                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    if (density[idx] > ISO_LEVEL) {
                        skyVisible = false;
                        break;
                    }
                }
                if (!skyVisible) continue;

                // 2) Mark all SUBMERGED solid voxels as wet.
                // We scan from the top of the water down. Any solid we find becomes 
                // part of the seabed and must be wet so caustics render correctly.
                let topSolidY = -1;
                for (let y = seaGridY; y >= 0; y--) {
                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    if (density[idx] > ISO_LEVEL) {
                        if (topSolidY < 0) topSolidY = y;
                        wetness[idx] = 255;
                        // Stop tagging after a few blocks of depth to avoid darkening the entire deep earth,
                        // which can cause interpolation weirdness on vertical shafts.
                        if (y < topSolidY - 4) break;
                    }
                }
                if (topSolidY < 0) continue;

                // 3) Fill air from just above the surface up to sea level.
                for (let y = topSolidY + 1; y <= seaGridY; y++) {
                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    if (density[idx] <= ISO_LEVEL && material[idx] === MaterialType.AIR) {
                        material[idx] = waterMat;
                        wetness[idx] = 255;
                    }
                }
            }
        }

        // --- 3.5 Flora Generation (Post-Pass) ---
        // Place flora in Lumina Depths (deep underground) on restricted materials.
        // Lumina grows on dark floors. Grounded worlds: the glowstone/obsidian
        // floors of the Lumina Depths. Floating islands have no depths (so the
        // Sky Archipelago had no flora and no hollow could be restored): there it
        // grows on floors roofed over by another island, anywhere in the island band.
        const skyWorld = BiomeManager.getWorldType() === WorldType.SKY_ISLANDS;
        const cavernMinWorldY = skyWorld ? 10 : -40; // Bottom of chunk
        const cavernMaxWorldY = skyWorld ? 70 : -20; // Start of Lumina Depths
        const roofedOver = (idx: number) => {
            for (let k = 3; k <= 10; k++) {
                const a = idx + k * sizeX;
                if (a < density.length && density[a] > ISO_LEVEL) return true;
            }
            return false;
        };
        // ...and open to the side (a gap under an overhang the player can walk
        // into, not a sealed air bubble inside the rock).
        const openSideways = (idx: number) => {
            const lx = idx % sizeX, lz = Math.floor(idx / (sizeX * sizeY));
            let open = 0;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                let clear = true;
                for (let k = 1; k <= 5; k++) {
                    const x2 = lx + dx * k, z2 = lz + dz * k;
                    if (x2 < 0 || z2 < 0 || x2 >= sizeX || z2 >= sizeZ) { clear = false; break; }
                    const j = idx + dx * k + dz * k * sizeX * sizeY + sizeX; // one voxel up: head height
                    if (density[j] > ISO_LEVEL) { clear = false; break; }
                }
                if (clear) open++;
            }
            return open >= 2;
        };
        const isLuminaFloor = (idx: number, idxBelow: number) => skyWorld
            ? material[idxBelow] !== MaterialType.WATER && roofedOver(idx) && openSideways(idx)
            : material[idxBelow] === MaterialType.GLOW_STONE || material[idxBelow] === MaterialType.OBSIDIAN;
        const cavernMinY = Math.max(1, Math.floor(cavernMinWorldY - MESH_Y_OFFSET + PAD));
        const cavernMaxY = Math.min(sizeY - 3, Math.ceil(cavernMaxWorldY - MESH_Y_OFFSET + PAD));
        const maxFloraPerChunk = 60;
        let floraPlaced = 0;

        // Cluster centres sit on a WORLD-aligned 3-voxel grid and only inside this
        // chunk's own columns [PAD, PAD+32). The old padded, chunk-relative grid
        // overlapped the neighbour's, so ~19% of flora (and their lights) were
        // generated twice across borders.
        const FLORA_GRID = 3;
        const firstAligned = (offset: number) => PAD + ((((-offset) % FLORA_GRID) + FLORA_GRID) % FLORA_GRID);
        for (let z = firstAligned(worldOffsetZ); z < PAD + CHUNK_SIZE_XZ && floraPlaced < maxFloraPerChunk; z += FLORA_GRID) {
            for (let x = firstAligned(worldOffsetX); x < PAD + CHUNK_SIZE_XZ && floraPlaced < maxFloraPerChunk; x += FLORA_GRID) {
                const wx = (x - PAD) + worldOffsetX;
                const wz = (z - PAD) + worldOffsetZ;

                // Removed Biome Check: Lumina caverns exist everywhere deep down.
                // Removed Cluster Noise: We want to spawn wherever the material exists.

                // Find a cavern floor within the target band (air with solid below and headroom above)
                let centerFloorWy = Number.NEGATIVE_INFINITY;
                let foundCenter = false;
                let centerYIndex = -1;

                // Scan the column for a valid floor
                for (let y = cavernMaxY; y >= cavernMinY; y--) {
                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    const idxBelow = idx - sizeX;
                    const idxAbove = idx + sizeX;
                    const idxAbove2 = idx + sizeX * 2;

                    // Safety bounds
                    if (idxAbove2 >= density.length || idxBelow < 0) continue;

                    // Check: Air at Y, Solid at Y-1, Air at Y+1, Air at Y+2 (Headroom)
                    if (density[idx] <= ISO_LEVEL && density[idxBelow] > ISO_LEVEL && density[idxAbove] <= ISO_LEVEL && density[idxAbove2] <= ISO_LEVEL) {

                        // Strict Material Check for Center Finding
                        if (isLuminaFloor(idx, idxBelow)) {
                            // Interpolate for smoother placement on the floor
                            const dAir = density[idx];
                            const dSolid = density[idxBelow];
                            const t = (ISO_LEVEL - dSolid) / (dAir - dSolid);
                            centerFloorWy = (y - PAD - 1 + t) + MESH_Y_OFFSET;
                            centerYIndex = y;
                            foundCenter = true;
                            break; // Stop at first valid floor from top of band
                        }
                    }
                }

                if (!foundCenter) continue;
                // Roofed island floors are common: only some grow a cluster.
                if (skyWorld && hash01(wx, centerFloorWy, wz, 5501) > 0.3) continue;

                // Use position hash for deterministic clustering
                const seed = Math.abs(noise3D(wx * 1.31, centerFloorWy * 0.77, wz * 1.91));
                const clusterCount = 2 + Math.floor(seed * 4); // 2..6 per cluster (slightly reduced for density control)
                const spread = 2.0 + seed * 2.5; // Compact spread

                for (let i = 0; i < clusterCount && floraPlaced < maxFloraPerChunk; i++) {
                    const angle = seed * 12.9898 + i * 1.3;
                    const r = spread * (0.2 + ((i + 1) / (clusterCount + 1)));
                    const offX = Math.sin(angle) * r;
                    const offZ = Math.cos(angle) * r;

                    const candLocalX = x + offX;
                    const candLocalZ = z + offZ;

                    // Keep members in this chunk's own columns only (one owner per position).
                    if (candLocalX < PAD || candLocalX >= PAD + CHUNK_SIZE_XZ || candLocalZ < PAD || candLocalZ >= PAD + CHUNK_SIZE_XZ) continue;

                    // SNAP TO GROUND: Raycast at the candidate position
                    // We search around the center Y index +/- 3 blocks to handle slopes
                    let flowerY = Number.NEGATIVE_INFINITY;
                    let foundGround = false;

                    const ix = Math.floor(candLocalX);
                    const iz = Math.floor(candLocalZ);

                    const searchRange = 5;
                    const startY = Math.min(sizeY - 3, centerYIndex + searchRange); // Ensure headroom check stays within bounds
                    const endY = Math.max(1, centerYIndex - searchRange);

                    for (let fy = startY; fy >= endY; fy--) {
                        const idx = ix + fy * sizeX + iz * sizeX * sizeY;
                        const idxBelow = idx - sizeX;
                        const idxAbove = idx + sizeX; // 1 block headroom check

                        // Bounds safety
                        if (idxAbove >= density.length) continue;

                        // Simple check: Air at Y, Solid Y-1, Air Y+1 
                        // (Relaxed headroom check for cluster members - 1 block air above is enough for small flora)
                        if (density[idx] <= ISO_LEVEL && density[idxBelow] > ISO_LEVEL && density[idxAbove] <= ISO_LEVEL) {

                            // STRICT MATERIAL CHECK FOR INDIVIDUAL FLORA
                            if (isLuminaFloor(idx, idxBelow)) {
                                const dAir = density[idx];
                                const dSolid = density[idxBelow];
                                const t = (ISO_LEVEL - dSolid) / (dAir - dSolid);
                                flowerY = (fy - PAD - 1 + t) + MESH_Y_OFFSET;
                                foundGround = true;
                                break;
                            }
                        }
                    }

                    if (foundGround) {
                        floraCandidates.push(
                            (candLocalX - PAD) + worldOffsetX,
                            flowerY - 0.05, // reduced sink to -0.05 to avoid hiding inside mesh
                            (candLocalZ - PAD) + worldOffsetZ,
                            0
                        );
                        floraPlaced++;
                    }
                }
            }
        }

        // --- 3.6 Tree Generation (Surface Pass) ---
        // Restores original surface tree placement (separate from lumina flora).
        // AAA FIX: Use Jittered Grid Sampling (4x4) to keep physics count sane.
        const TREE_GRID_SIZE = TREE_CELL;
        // All accepted trees first, then thinned evenly if over the cap (stopping
        // at the cap in row order left the far rows of dense chunks bare).
        const treeAccepted: { entry: number[]; rank: number }[] = [];

        for (let z = 0; z < sizeZ - TREE_GRID_SIZE; z += TREE_GRID_SIZE) {
            for (let x = 0; x < sizeX - TREE_GRID_SIZE; x += TREE_GRID_SIZE) {
                // Determine world position for noise/biome lookups
                const cellWx = (x - PAD) + worldOffsetX;
                const cellWz = (z - PAD) + worldOffsetZ;

                // 1. The roll for this cell (shared with the far forest)
                const cell = rollTreeCell(cellWx, cellWz);
                if (!cell) continue;
                const { biome, kind: treeType, hash: cellHash, offX, offZ } = cell;

                // 2. Jittered Position within the grid cell
                const localX = x + offX;
                const localZ = z + offZ;
                const wx = (localX - PAD) + worldOffsetX;
                const wz = (localZ - PAD) + worldOffsetZ;

                // Sacred Grove Check: No trees in barren zones (Root Hollows grow there instead)
                const treeSacredGroveInfo = BiomeManager.getSacredGroveInfo(wx, wz);
                if (treeSacredGroveInfo.inGrove) continue;

                // 3. Find Surface and Check Constraints (Slope, Material, Water)
                let surfaceY = -1;
                let normalY = 1.0;
                let groundMaterial = MaterialType.AIR;

                // Scan from top down at the integer grid point
                const ix = Math.floor(localX);
                const iz = Math.floor(localZ);

                for (let y = sizeY - 2; y >= 2; y--) {
                    const idx = ix + y * sizeX + iz * sizeX * sizeY;
                    if (density[idx] > ISO_LEVEL) {
                        const wy = (y - PAD) + MESH_Y_OFFSET;
                        if (wy < MESH_Y_OFFSET + 5) break; // Too deep

                        // Slope Check: Only do this once per candidate
                        // Clamped neighbours: raw idx +/- 1 wrapped rows at the grid edge.
                        const xL = Math.max(0, ix - 1), xR = Math.min(sizeX - 1, ix + 1);
                        const zB = Math.max(0, iz - 1), zF = Math.min(sizeZ - 1, iz + 1);
                        const rowBase = y * sizeX;
                        const dL = density[xL + rowBase + iz * sizeX * sizeY] || 0;
                        const dR = density[xR + rowBase + iz * sizeX * sizeY] || 0;
                        const dU = density[idx + sizeX] || 0;
                        const dD = density[idx - sizeX] || 0;
                        const dF = density[ix + rowBase + zF * sizeX * sizeY] || 0;
                        const dB = density[ix + rowBase + zB * sizeX * sizeY] || 0;

                        const nx = -(dR - dL);
                        const ny = -(dU - dD);
                        const nz = -(dF - dB);
                        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
                        normalY = len > 0.0001 ? ny / len : 1.0;

                        // Surface Interpolation
                        const dAbove = density[idx + sizeX];
                        const t = (ISO_LEVEL - density[idx]) / (dAbove - density[idx]);
                        surfaceY = y + t;
                        groundMaterial = material[idx];
                        break;
                    }
                }

                if (surfaceY > 0) {
                    const wy = (surfaceY - PAD) + MESH_Y_OFFSET;

                    // Constraints
                    if (wy <= WATER_LEVEL + 0.5) continue; // Further from water
                    if (mouths.some((m) => inTheWayOf(m, wx, wz, wy))) continue;

                    if (normalY < treeSlopeLimit(biome)) continue;

                    if (groundMaterial === MaterialType.BEDROCK || groundMaterial === MaterialType.WATER) continue;
                    if (biome !== 'MOUNTAINS' && groundMaterial === MaterialType.STONE && cellHash < 0.8) continue;

                    // 4. Variety & Placement
                    // Uniform so "> 0.95" (e.g. beach palms) means 5%, not ~never.
                    const hash = treeVariety(wx, wy, wz);
                    const baseScale = treeScale(biome, hash) * cell.size;

                    // Anchoring sink: compensate for Surface Nets mesh shift on slopes
                    // Base sink (0.15) keeps tree trunk partially underground
                    // Slope component (0.75) matches slopeSinkFactor used by ground items
                    const sink = treeSink(normalY);

                    treeAccepted.push({
                        entry: [(localX - PAD), wy - sink, (localZ - PAD), treeType, baseScale],
                        rank: treeRank(wx, wz),
                    });
                }
            }
        }

        if (treeAccepted.length > MAX_TREES_PER_CHUNK) {
            treeAccepted.sort((a, b) => a.rank - b.rank);
            treeAccepted.length = MAX_TREES_PER_CHUNK;
        }
        for (const t of treeAccepted) treeCandidates.push(...t.entry);

        // --- Helper Functions for Surface Detection ---
        // These are used by Root Hollow, Stick, and Rock placement
        const clampi = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
        const idx3 = (ix: number, iy: number, iz: number) => ix + iy * sizeX + iz * sizeX * sizeY;

        const normalAt = (ix: number, iy: number, iz: number): [number, number, number] => {
            const x0 = clampi(ix - 1, 0, sizeX - 1);
            const x1 = clampi(ix + 1, 0, sizeX - 1);
            const y0 = clampi(iy - 1, 0, sizeY - 1);
            const y1 = clampi(iy + 1, 0, sizeY - 1);
            const z0 = clampi(iz - 1, 0, sizeZ - 1);
            const z1 = clampi(iz + 1, 0, sizeZ - 1);

            const dx = density[idx3(x1, iy, iz)] - density[idx3(x0, iy, iz)];
            const dy = density[idx3(ix, y1, iz)] - density[idx3(ix, y0, iz)];
            const dz = density[idx3(ix, iy, z1)] - density[idx3(ix, iy, z0)];

            let nx = dx;
            let ny = dy;
            let nz = dz;
            const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
            if (len < 1e-6) return [0, 1, 0];
            nx /= len; ny /= len; nz /= len;
            // Prefer "upward" normals for ground alignment.
            if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
            return [nx, ny, nz];
        };

        // Surface Nets mesh uses edge averaging which shifts vertices downward on slopes.
        // Pure vertical interpolation overestimates height on slopes.
        // This sink factor compensates: steeper slopes (lower ny) need more sink.
        const slopeSinkFactor = (ny: number): number => {
            // On flat ground (ny=1): sink = 0
            // On 45° slope (ny≈0.707): sink ≈ 0.22
            // On steep slope (ny=0.5): sink ≈ 0.38
            const slopeFactor = 1.0 - ny;
            return slopeFactor * 0.75;
        };

        const findTopSurfaceAtLocalXZ = (localX: number, localZ: number): { worldY: number; normal: [number, number, number]; matBelow: number } | null => {
            const ix = clampi(Math.floor(localX) + PAD, 0, sizeX - 1);
            const iz = clampi(Math.floor(localZ) + PAD, 0, sizeZ - 1);
            for (let y = sizeY - 2; y >= 1; y--) {
                const idx = idx3(ix, y, iz);
                if (density[idx] > ISO_LEVEL) {
                    const idxAbove = idx3(ix, y + 1, iz);
                    // Ensure we are at a solid->air boundary (actual exposed surface),
                    // otherwise we can "hit" interior solids under overhangs and place items inside rock.
                    if (density[idxAbove] > ISO_LEVEL) continue;
                    const dSolid = density[idx];
                    const dAir = density[idxAbove];
                    const t = (ISO_LEVEL - dSolid) / (dAir - dSolid);
                    const n = normalAt(ix, y, iz);
                    // Apply slope-aware sink to match Surface Nets mesh positioning
                    const sink = slopeSinkFactor(n[1]);
                    const worldY = (y - PAD + t) + MESH_Y_OFFSET - sink;
                    const matBelow = material[idx] ?? MaterialType.DIRT;
                    return { worldY, normal: n, matBelow };
                }
            }
            return null;
        };

        const findGroundNear = (
            localX: number,
            localZ: number,
            centerYIndex: number,
            searchRange: number,
            requireHeadroomCells: number
        ): { worldY: number; normal: [number, number, number]; matBelow: number } | null => {
            const ix = clampi(Math.floor(localX) + PAD, 0, sizeX - 1);
            const iz = clampi(Math.floor(localZ) + PAD, 0, sizeZ - 1);
            const startY = clampi(centerYIndex + searchRange, 2, sizeY - 3);
            const endY = clampi(centerYIndex - searchRange, 1, sizeY - 4);

            for (let fy = startY; fy >= endY; fy--) {
                const idxAir = idx3(ix, fy, iz);
                const idxBelow = idx3(ix, fy - 1, iz);
                if (density[idxAir] > ISO_LEVEL) continue;
                if (density[idxBelow] <= ISO_LEVEL) continue;

                let headroomOk = true;
                for (let k = 0; k < requireHeadroomCells; k++) {
                    const iy = fy + k;
                    if (iy >= sizeY) { headroomOk = false; break; }
                    const idxHr = idx3(ix, iy, iz);
                    if (density[idxHr] > ISO_LEVEL) { headroomOk = false; break; }
                }
                if (!headroomOk) continue;

                const dAir = density[idxAir];
                const dSolid = density[idxBelow];
                const t = (ISO_LEVEL - dSolid) / (dAir - dSolid);
                const n = normalAt(ix, fy - 1, iz);
                // Apply slope-aware sink to match Surface Nets mesh positioning
                const sink = slopeSinkFactor(n[1]);
                const worldY = (fy - PAD - 1 + t) + MESH_Y_OFFSET - sink;
                const matBelow = material[idxBelow] ?? MaterialType.DIRT;
                return { worldY, normal: n, matBelow };
            }

            return null;
        };

        // --- 3.65 Root Hollow Generation (Sacred Grove Centers) ---
        // Root Hollows spawn at the center of Sacred Grove clearings.
        //
        // CROSS-CHUNK COORDINATION: To ensure exactly ONE Root Hollow per grove center, 
        // we use a Local Maximum Detection approach:
        // 1. Each 8x8 sample point checks if it's at the "peak" of the grove noise.
        // 2. We compare the current point's intensity against its neighbors.
        // 3. Only the local peak point (the absolute center) places a hollow.
        // This ensures consistency across chunk boundaries without random offsets.
        const ROOT_HOLLOW_SAMPLE_GRID = 8; // Sample every 8 blocks within chunk

        // Scan the chunk for Sacred Grove centers
        for (let gz = PAD; gz < sizeZ - PAD; gz += ROOT_HOLLOW_SAMPLE_GRID) {
            for (let gx = PAD; gx < sizeX - PAD; gx += ROOT_HOLLOW_SAMPLE_GRID) {
                const wx = (gx - PAD) + worldOffsetX;
                const wz = (gz - PAD) + worldOffsetZ;

                // Check if this location is at the CENTER of a Sacred Grove
                const groveInfo = BiomeManager.getSacredGroveInfo(wx, wz);
                if (!groveInfo.isCenter) continue;

                // --- LOCAL MAXIMUM DETECTION ---
                // Only place if this point is a peak compared to neighbors 
                // (prevents clusters of hollows at the center).
                const step = ROOT_HOLLOW_SAMPLE_GRID;
                const iC = groveInfo.intensity;
                const iN = BiomeManager.getSacredGroveInfo(wx, wz + step).intensity;
                const iS = BiomeManager.getSacredGroveInfo(wx, wz - step).intensity;
                const iE = BiomeManager.getSacredGroveInfo(wx + step, wz).intensity;
                const iW = BiomeManager.getSacredGroveInfo(wx - step, wz).intensity;

                if (iC < iN || iC < iS || iC < iE || iC < iW) continue;

                // Find the surface at this position
                const surface = findTopSurfaceAtLocalXZ(gx - PAD, gz - PAD);
                if (!surface) continue;

                // Must be above water
                if (surface.worldY <= WATER_LEVEL + 1.0) continue;

                // Relaxed flatness check: ny > 0.7 (~45 degrees) - Sacred Groves flatten terrain
                const [nx, ny, nz] = surface.normal;
                if (ny < 0.7) continue;

                // Must be on appropriate material
                const mat = surface.matBelow;
                const validMat = mat === MaterialType.RED_SAND ||
                                 mat === MaterialType.TERRACOTTA ||
                                 mat === MaterialType.GRASS ||
                                 mat === MaterialType.DIRT;
                if (!validMat) continue;

                // Place the Root Hollow
                rootHollowCandidates.push(
                    gx - PAD,
                    // RootHollow component has embedOffset=0.3, so add that here to place stump at surface level
                    surface.worldY + 0.3,
                    gz - PAD,
                    nx, ny, nz
                );
            }
        }

        // --- 3.7 Firefly Generation (Surface Pass) ---
        // Fireflies are generated as small swarms and persisted per-chunk (so they don't "regenerate"
        // or jump around as the player crosses streaming boundaries).
        //
        // Placement heuristics:
        // - Bias swarms near trees (looks intentional and "alive").
        // - Add a few "valley" swarms where local height is below nearby terrain.
        //
        // Data layout: stride 4 in WORLD SPACE: x, y, z, seed
        // (seed drives blink/drift in the renderer so we don't need per-frame CPU updates).
        // Placement randomness: uniform world-space hash (see noise.ts hash01).

        const spawnSwarm = (centerX: number, centerZ: number, baseHeightOffset: number, seedSalt: number) => {
            const surfaceY = TerrainService.getHeightAt(centerX, centerZ);
            // Don't spawn fireflies inside oceans/lakes.
            if (surfaceY <= WATER_LEVEL + 0.25) return;

            const swarmSeed = hash01(centerX, surfaceY, centerZ, seedSalt);
            const moteCount = 10 + Math.floor(hash01(centerX, surfaceY, centerZ, seedSalt + 1) * 9); // 10..18
            const radius = 2.25 + hash01(centerX, surfaceY, centerZ, seedSalt + 2) * 3.75; // 2.25..6.0

            for (let i = 0; i < moteCount; i++) {
                const u = hash01(centerX, surfaceY, centerZ, seedSalt + 10 + i * 3);
                const v = hash01(centerX, surfaceY, centerZ, seedSalt + 11 + i * 3);
                const w = hash01(centerX, surfaceY, centerZ, seedSalt + 12 + i * 3);

                const angle = u * Math.PI * 2;
                // `sqrt` makes the distribution denser toward the center (reads as a swarm).
                const r = Math.sqrt(v) * radius;
                const wx = centerX + Math.cos(angle) * r;
                const wz = centerZ + Math.sin(angle) * r;

                const ySurface = TerrainService.getHeightAt(wx, wz);
                if (ySurface <= WATER_LEVEL + 0.25) continue;

                // Keep them close to the ground; stable per mote.
                const heightOffset = baseHeightOffset + w * 1.35; // ~0.6..2.0
                const wy = ySurface + heightOffset;

                // Per-mote seed used for blink/drift. Keep in [0..1] for convenience.
                const seed = (swarmSeed * 0.7) + hash01(wx, wy, wz, seedSalt + 99) * 0.3;
                fireflyCandidates.push(wx, wy, wz, seed);
            }
        };

        // 1) Tree-biased swarms: sample a subset of the generated tree placements.
        // Limit per-chunk to keep draw cost and worker time predictable.
        let treeSwarms = 0;
        const MAX_TREE_SWARMS = 4;
        for (let i = 0; i < treeCandidates.length && treeSwarms < MAX_TREE_SWARMS; i += TREE_STRIDE) {
            const tx = treeCandidates[i + 0] + worldOffsetX;
            const tz = treeCandidates[i + 2] + worldOffsetZ;
            const biome = BiomeManager.getBiomeAt(tx, tz);

            // Rough biome gate: only bother in biomes that actually want fireflies.
            // (Keep this local; we intentionally don't import renderer helpers here.)
            if (biome !== 'THE_GROVE' && biome !== 'JUNGLE' && biome !== 'PLAINS' && biome !== 'MOUNTAINS' && biome !== 'BEACH') {
                continue;
            }

            const p = hash01(tx, 0, tz, 701);
            // Not every tree gets a swarm; makes them feel like "pockets".
            if (p < 0.75) continue;

            spawnSwarm(tx, tz, 0.65, 800 + treeSwarms * 37);
            treeSwarms++;
        }

        // 2) Valley swarms: a few tests per chunk, looking for spots below nearby terrain.
        // This reads as "low points" like shallow dips and streambeds.
        let valleySwarms = 0;
        const MAX_VALLEY_SWARMS = 3;
        const SAMPLE_STEP = 10;
        for (let z = 0; z < CHUNK_SIZE_XZ && valleySwarms < MAX_VALLEY_SWARMS; z += SAMPLE_STEP) {
            for (let x = 0; x < CHUNK_SIZE_XZ && valleySwarms < MAX_VALLEY_SWARMS; x += SAMPLE_STEP) {
                const wx = worldOffsetX + x;
                const wz = worldOffsetZ + z;

                const biome = BiomeManager.getBiomeAt(wx, wz);
                if (biome !== 'THE_GROVE' && biome !== 'JUNGLE' && biome !== 'PLAINS' && biome !== 'MOUNTAINS' && biome !== 'BEACH') {
                    continue;
                }

                const centerH = TerrainService.getHeightAt(wx, wz);
                if (centerH <= WATER_LEVEL + 0.25) continue;

                const s = 6;
                const hN = TerrainService.getHeightAt(wx, wz - s);
                const hS = TerrainService.getHeightAt(wx, wz + s);
                const hE = TerrainService.getHeightAt(wx + s, wz);
                const hW = TerrainService.getHeightAt(wx - s, wz);
                const avg = (hN + hS + hE + hW) * 0.25;

                // Require a meaningful dip, but not a canyon.
                const dip = avg - centerH;
                if (dip < 1.4 || dip > 10.0) continue;

                // Thin by noise so we don't overpopulate every valley candidate.
                const p = hash01(wx, centerH, wz, 911);
                if (p < 0.72) continue;

                spawnSwarm(wx, wz, 0.55, 1200 + valleySwarms * 41);
                valleySwarms++;
            }
        }

        // What fell from the rock face over a cave mouth lies at its foot. Settled on the land as it was made:
        // on dug ground, one that found no room at first would turn up in what was built there since.
        const lowestUnder = (lx: number, lz: number, r: number): [number, number] => {
            let low = Infinity, high = -Infinity;
            for (let s = 0; s < 9; s++) {
                const out = s ? r * 0.8 : 0, a = (s / 8) * Math.PI * 2;
                const top = findTopSurfaceAtLocalXZ(lx + Math.cos(a) * out, lz + Math.sin(a) * out);
                if (top) { low = Math.min(low, top.worldY); high = Math.max(high, top.worldY); }
            }
            return [low, high];
        };
        const fallenRocks: [number, number, number, number, RockVariant, number][] = [];
        for (const m of mouths) {
            for (const { x, z, r, seed } of rocksAt(m)) {
                const lx = x - worldOffsetX, lz = z - worldOffsetZ;
                if (lx < 0 || lz < 0 || lx >= CHUNK_SIZE_XZ || lz >= CHUNK_SIZE_XZ) continue;
                const [low, high] = lowestUnder(lx, lz, r);
                if (high - low > r * 2 || low < WATER_LEVEL) continue;
                let clear = true;
                for (let t = 0; t < treeCandidates.length; t += TREE_STRIDE) if (Math.hypot(treeCandidates[t] - lx, treeCandidates[t + 2] - lz) < r + 1.2) clear = false;
                const { climate } = columnInfo(x, z), dry = climate.temp > 0.45 && climate.humid < -0.1;
                if (clear) fallenRocks.push([lx, low + 0.05, lz, r, dry ? RockVariant.MOUNTAIN : RockVariant.MOSSY, seed]);
            }
        }

        // --- 4. Apply Persistence Modifications ---
        if (modifications && modifications.length > 0) {
            for (const mod of modifications) {
                if (mod.voxelIndex >= 0 && mod.voxelIndex < density.length) {
                    density[mod.voxelIndex] = mod.density;
                    material[mod.voxelIndex] = mod.material;
                }
            }
        }

        // --- 5. Ground Item Generation (Sticks + Stones/Rocks) ---
        // These are lightweight, deterministic, per-chunk ground pickups meant to add "foraging" loops.
        // - Sticks: biased toward tree-dense biomes and placed near tree bases.
        // - Stones: placed on rocky surfaces (mountains), on beaches, and on cave floors.
        // - Large rocks: rare, non-pickup obstacles with collision (mountains + caves).
        //
        // Data layout (chunk-local XZ, world-space Y):
        // - stickPositions: stride 8: x, y, z, nx, ny, nz, variant, seed
        // - rockPositions:  stride 8: x, y, z, nx, ny, nz, variant, seed
        // - largeRockPositions: stride 6: x, y, z, radius, variant, seed
        const hash01p = hash01;

        const isSoilMaterial = (m: number): boolean => (
            m === MaterialType.GRASS || m === MaterialType.JUNGLE_GRASS || m === MaterialType.DIRT || m === MaterialType.MOSSY_STONE
        );
        const isRockyMaterial = (m: number): boolean => (
            m === MaterialType.STONE ||
            m === MaterialType.MOSSY_STONE ||
            m === MaterialType.TERRACOTTA ||
            m === MaterialType.OBSIDIAN ||
            m === MaterialType.GLOW_STONE
        );

        const MAX_STICKS = 40;
        const MAX_PICKUP_ROCKS = 18;
        const MAX_LARGE_ROCKS = 3;

        // 5.1 Sticks: fallen wood under trees, by tree kind (they were limited to
        // oak/jungle biomes, so the Frozen Wastes, savanna and mountains had no
        // sticks at all and the first quest could not start there). Trees are
        // visited in a seeded random order so the stick cap thins evenly.
        const STICKS_BY_TREE: Partial<Record<number, { factor: number; attempts: number }>> = {
            [TreeType.JUNGLE]: { factor: 1.0, attempts: 3 },
            [TreeType.OAK]: { factor: 0.85, attempts: 3 },
            [TreeType.ACACIA]: { factor: 0.8, attempts: 2 },
            [TreeType.PINE]: { factor: 0.7, attempts: 2 },
            [TreeType.PALM]: { factor: 0.5, attempts: 2 },
            [TreeType.GUM]: { factor: 0.85, attempts: 3 },
        };
        const treeOrder = Array.from({ length: treeCandidates.length / TREE_STRIDE }, (_, k) => k * TREE_STRIDE)
            .map((i) => ({ i, r: hash01p(treeCandidates[i] + worldOffsetX, 0, treeCandidates[i + 2] + worldOffsetZ, 3099) }))
            .sort((a, b) => a.r - b.r)
            .map((o) => o.i);
        for (const i of treeOrder) {
            if (stickCandidates.length / 8 >= MAX_STICKS) break;
            const txLocal = treeCandidates[i + 0];
            const tyWorld = treeCandidates[i + 1];
            const tzLocal = treeCandidates[i + 2];

            const txWorld = txLocal + worldOffsetX;
            const tzWorld = tzLocal + worldOffsetZ;
            const biome = BiomeManager.getBiomeAt(txWorld, tzWorld);

            const kind = STICKS_BY_TREE[treeCandidates[i + 3]];
            if (!kind) continue; // cacti drop no wood
            const biomeFactor = kind.factor;
            const attempts = kind.attempts;

            const spawnP = hash01p(txWorld, tyWorld, tzWorld, 3101);
            if (spawnP > biomeFactor * 0.65) continue;

            const centerYIdx = clampi(Math.floor((tyWorld + 0.2 - MESH_Y_OFFSET) + PAD), 2, sizeY - 3);

            // Tree trunk base radius is ~0.6 units. Ensure sticks spawn outside trunk
            // with a safety margin to avoid visual occlusion.
            const MIN_STICK_RADIUS = 1.0; // minimum distance from tree center
            const MAX_STICK_RADIUS = 2.5; // maximum scatter radius

            for (let a = 0; a < attempts && stickCandidates.length / 8 < MAX_STICKS; a++) {
                const u = hash01p(txWorld, tyWorld, tzWorld, 3120 + a * 7);
                const v = hash01p(txWorld, tyWorld, tzWorld, 3121 + a * 7);
                const w = hash01p(txWorld, tyWorld, tzWorld, 3122 + a * 7);

                const angle = u * Math.PI * 2;
                const r = MIN_STICK_RADIUS + v * (MAX_STICK_RADIUS - MIN_STICK_RADIUS);
                const lx = txLocal + Math.cos(angle) * r;
                const lz = tzLocal + Math.sin(angle) * r;

                // Outside the padded grid findGroundNear would clamp to the edge column
                // and place the stick at the wrong height.
                if (lx < -PAD || lz < -PAD || lx >= CHUNK_SIZE_XZ + PAD || lz >= CHUNK_SIZE_XZ + PAD) continue;
                const hit = findGroundNear(lx, lz, centerYIdx, 6, 1);
                if (!hit) continue;
                if (hit.worldY <= WATER_LEVEL + 0.15) continue;

                const variant = biome === 'JUNGLE' ? 1 : 0;
                stickCandidates.push(
                    lx,
                    hit.worldY + 0.05,
                    lz,
                    hit.normal[0], hit.normal[1], hit.normal[2],
                    variant,
                    w
                );
            }
        }

        // 5.2 Surface rocks, placed as small composed groups rather than an even
        // scatter (an even scatter read as polka dots on open dunes and fields):
        // - beaches: a few stones along the tide line,
        // - river banks: cobbles the water rolled down and dropped,
        // - meadows/forest: now and then a mossy boulder with stones at its foot,
        // - mountains/rocky heights: tumbled stones, sometimes around a boulder.
        // Group centres stay 3 m inside the chunk so every stone lies on this
        // chunk's padded grid.
        const GOLDEN_ANGLE = 2.39996;
        for (let c = 0; c < 3 && rockCandidates.length / 8 < MAX_PICKUP_ROCKS; c++) {
            const cxLocal = 3 + hash01p(worldOffsetX, 0, worldOffsetZ, 4200 + c * 7) * (CHUNK_SIZE_XZ - 6);
            const czLocal = 3 + hash01p(worldOffsetX, 0, worldOffsetZ, 4201 + c * 7) * (CHUNK_SIZE_XZ - 6);
            const wx = worldOffsetX + cxLocal;
            const wz = worldOffsetZ + czLocal;

            const centre = findTopSurfaceAtLocalXZ(cxLocal, czLocal);
            if (!centre) continue;
            if (centre.worldY <= WATER_LEVEL + 0.15) continue;
            // Sacred Grove Check: No ground items in barren zones
            if (BiomeManager.getSacredGroveInfo(wx, wz).inGrove) continue;

            const biome = BiomeManager.getBiomeAt(wx, wz);
            const mat = centre.matBelow;
            let chance = 0;
            let minStones = 2, maxStones = 4;
            let boulderChance = 0;
            let variant: RockVariant = RockVariant.MOUNTAIN;

            if (biome === 'BEACH') {
                // Only near the waterline, where the sea would leave them.
                if (centre.worldY < WATER_LEVEL + 2.5) chance = 0.45;
                minStones = 3; maxStones = 5;
                variant = RockVariant.BEACH;
            } else if ((biome === 'MOUNTAINS' || biome === 'ICE_SPIKES') && isRockyMaterial(mat)) {
                chance = 0.5; boulderChance = 0.3; maxStones = 5;
                variant = mat === MaterialType.MOSSY_STONE ? RockVariant.MOSSY : RockVariant.MOUNTAIN;
            } else if (isRockyMaterial(mat) && centre.worldY > 24) {
                chance = 0.25; boulderChance = 0.2;
                variant = mat === MaterialType.MOSSY_STONE ? RockVariant.MOSSY : RockVariant.MOUNTAIN;
            } else if (isSoilMaterial(mat) && centre.worldY < WATER_LEVEL + 3 && isRiverBank(wx, wz)) {
                chance = 0.7; boulderChance = 0.12; minStones = 3; maxStones = 5;
                variant = RockVariant.BEACH;
            } else if (isSoilMaterial(mat)) {
                // Field stones keep the early "gather stones" step close at hand.
                chance = 0.32; boulderChance = 0.35; minStones = 2; maxStones = 3;
                variant = (biome === 'JUNGLE' || biome === 'THE_GROVE' || biome === 'PLAINS') ? RockVariant.MOSSY : RockVariant.MOUNTAIN;
            }
            if (chance <= 0) continue;
            const p = hash01p(wx, centre.worldY, wz, 4220);
            if (p > chance) continue;

            let wantsBoulder = largeRockCandidates.length / 6 < MAX_LARGE_ROCKS
                && hash01p(wx, centre.worldY, wz, 4250) < boulderChance;
            // A boulder never grows through a tree trunk.
            for (let t = 0; wantsBoulder && t < treeCandidates.length; t += TREE_STRIDE) {
                const dx = treeCandidates[t] - cxLocal, dz = treeCandidates[t + 2] - czLocal;
                if (dx * dx + dz * dz < 12.0) wantsBoulder = false;
            }
            let innerRadius = 0.35;
            if (wantsBoulder) {
                const radius = 0.9 + hash01p(wx, centre.worldY, wz, 4251) * 1.4; // ~0.9..2.3
                // Rest it on the lowest ground under its footprint: set at the
                // centre height, a boulder on a slope hung its downhill edge in
                // the air. Its flat underside sits ~0.3 r below its origin, so
                // it beds into the uphill side instead. Too steep: no boulder.
                let lowY = centre.worldY, highY = centre.worldY;
                for (let s = 0; s < 8; s++) {
                    const a = (s / 8) * Math.PI * 2;
                    const ring = findTopSurfaceAtLocalXZ(cxLocal + Math.cos(a) * radius * 0.9, czLocal + Math.sin(a) * radius * 0.9);
                    if (!ring) continue;
                    lowY = Math.min(lowY, ring.worldY);
                    highY = Math.max(highY, ring.worldY);
                }
                if (highY - lowY < radius * 1.3) {
                    largeRockCandidates.push(cxLocal, lowY + 0.05, czLocal, radius, variant, p);
                    innerRadius = radius * 0.75;
                }
            }

            const count = minStones + Math.floor(hash01p(wx, centre.worldY, wz, 4223) * (maxStones - minStones + 1));
            const startAngle = hash01p(wx, centre.worldY, wz, 4224) * Math.PI * 2;
            for (let k = 0; k < count && rockCandidates.length / 8 < MAX_PICKUP_ROCKS; k++) {
                // Golden-angle spiral with jitter: close together, never on a grid.
                const ang = startAngle + k * GOLDEN_ANGLE + (hash01p(wx, k, wz, 4225) - 0.5) * 0.6;
                const rad = innerRadius + 0.25 + Math.sqrt(k + 0.5) * 0.5 * (0.7 + hash01p(wx, k, wz, 4226) * 0.6);
                const lx = cxLocal + Math.cos(ang) * rad;
                const lz = czLocal + Math.sin(ang) * rad;
                const top = findTopSurfaceAtLocalXZ(lx, lz);
                if (!top) continue;
                if (top.worldY <= WATER_LEVEL + 0.15) continue;
                if (Math.abs(top.worldY - centre.worldY) > 2.0) continue; // not across a ledge
                if (mouths.some((m) => awayFrom(m, lx + worldOffsetX, lz + worldOffsetZ) < 4)) continue; // the floor of a cave mouth bends more than a column tells
                rockCandidates.push(
                    lx,
                    top.worldY + 0.05,
                    lz,
                    top.normal[0], top.normal[1], top.normal[2],
                    variant,
                    hash01p(wx, k, wz, 4227)
                );
            }
        }

        // 5.3 Cave rocks (on cave floors, near rock material)
        for (let i = 0; i < 26 && rockCandidates.length / 8 < MAX_PICKUP_ROCKS; i++) {
            const u = hash01p(worldOffsetX, -101, worldOffsetZ, 5200 + i * 3);
            const v = hash01p(worldOffsetX, -101, worldOffsetZ, 5201 + i * 3);
            const lx = u * CHUNK_SIZE_XZ;
            const lz = v * CHUNK_SIZE_XZ;
            const wx = worldOffsetX + lx;
            const wz = worldOffsetZ + lz;

            // Find the top surface so we can look for a floor below it (skip shallow overhangs).
            const top = findTopSurfaceAtLocalXZ(lx, lz);
            if (!top) continue;
            const surfaceYIdx = clampi(Math.floor((top.worldY - MESH_Y_OFFSET) + PAD), 2, sizeY - 3);

            // Search for a deeper floor (air cell with solid below) well below the surface.
            // The scan runs top-down and returns the first floor it meets, so it must
            // START below the surface (it used to start above it and always found the
            // surface itself, which the depth check then rejected: zero cave rocks).
            const minDepthCells = 12;
            const scanRange = 18;
            const center = surfaceYIdx - minDepthCells - scanRange;
            const floor = findGroundNear(lx, lz, center, scanRange, 2);
            if (!floor) continue;

            // Must be meaningfully underground and on/near rock.
            if (floor.worldY > top.worldY - 8) continue;
            if (!isRockyMaterial(floor.matBelow)) continue;

            const p = hash01p(wx, floor.worldY, wz, 5230);
            if (p > 0.35) continue;

            const variant = floor.matBelow === MaterialType.MOSSY_STONE ? RockVariant.MOSSY : RockVariant.CAVE;
            rockCandidates.push(
                lx + (hash01p(wx, floor.worldY, wz, 5231) - 0.5) * 0.85,
                floor.worldY + 0.05,
                lz + (hash01p(wx, floor.worldY, wz, 5232) - 0.5) * 0.85,
                floor.normal[0], floor.normal[1], floor.normal[2],
                variant,
                p
            );

            // Very rare large cave boulder (ensure headroom).
            if (largeRockCandidates.length / 6 < MAX_LARGE_ROCKS) {
                const bigP = hash01p(wx, floor.worldY, wz, 5260);
                if (bigP < 0.045) {
                    const radius = 1.0 + hash01p(wx, floor.worldY, wz, 5261) * 1.6; // ~1.0..2.6
                    largeRockCandidates.push(
                        lx + (hash01p(wx, floor.worldY, wz, 5262) - 0.5) * 1.0,
                        floor.worldY + 0.05,
                        lz + (hash01p(wx, floor.worldY, wz, 5263) - 0.5) * 1.0,
                        radius,
                        variant,
                        bigP
                    );
                }
            }
        }

        // 5.4 The rocks at a cave mouth: added last, so that nothing else shifts for them; sunk with ground that was dug from under them.
        for (const [lx, y, lz, r, variant, seed] of fallenRocks) {
            largeRockCandidates.push(lx, Math.min(y, (findTopSurfaceAtLocalXZ(lx, lz)?.worldY ?? y) + 0.05), lz, r, variant, seed);
        }

        const metadata: ChunkMetadata = {
            wetness,
            mossiness
        };

        return {
            density,
            material,
            metadata,
            mouths,
            floraPositions: new Float32Array(floraCandidates),
            treePositions: new Float32Array(treeCandidates),
            stickPositions: new Float32Array(stickCandidates),
            rockPositions: new Float32Array(rockCandidates),
            largeRockPositions: new Float32Array(largeRockCandidates),
            rootHollowPositions: new Float32Array(rootHollowCandidates),
            fireflyPositions: new Float32Array(fireflyCandidates)
        };
    }

    // Helper to cluster lights for performance (run in worker)
    static computeLightClusters(floraPositions: Float32Array): Float32Array {
        const positions: number[] = [];
        const CLUSTER_RADIUS_SQ = 5.0 * 5.0;

        for (let i = 0; i < floraPositions.length; i += 4) {
            const x = floraPositions[i];
            const y = floraPositions[i + 1];
            const z = floraPositions[i + 2];

            // Check if close to any existing light
            let found = false;
            // Iterate backwards for better locality? No, simple scan is fine for < 50 lights
            for (let j = 0; j < positions.length; j += 3) {
                const lx = positions[j];
                const ly = positions[j + 1];
                const lz = positions[j + 2];
                const distSq = (x - lx) ** 2 + (y - ly) ** 2 + (z - lz) ** 2;

                if (distSq < CLUSTER_RADIUS_SQ) {
                    found = true;
                    break;
                }
            }

            if (!found) {
                // Add new light center (slightly raised)
                positions.push(x, y + 1.5, z);
            }
        }
        return new Float32Array(positions);
    }

    static modifyChunk(
        density: Float32Array,
        materialData: Uint8Array,
        localPoint: { x: number, y: number, z: number },
        radius: number,
        delta: number,
        brushMaterial?: MaterialType,
        cx?: number,
        cz?: number
    ): boolean;
    static modifyChunk(
        density: Float32Array,
        materialData: Uint8Array,
        wetness: Uint8Array | undefined,
        localPoint: { x: number, y: number, z: number },
        radius: number,
        delta: number,
        brushMaterial?: MaterialType,
        cx?: number,
        cz?: number
    ): boolean;
    static modifyChunk(
        density: Float32Array,
        materialData: Uint8Array,
        wetnessOrPoint: Uint8Array | { x: number, y: number, z: number } | undefined,
        localPointOrRadius: { x: number, y: number, z: number } | number,
        radiusOrDelta: number,
        deltaOrMaterial?: number | MaterialType,
        brushMaterial: MaterialType = MaterialType.DIRT,
        cx: number = 0, // World Chunk coords for noise consistency
        cz: number = 0
    ): boolean {
        const isLocalPoint = (value: unknown): value is { x: number, y: number, z: number } => {
            if (!value || typeof value !== 'object') return false;
            const candidate = value as { x?: unknown; y?: unknown; z?: unknown };
            return typeof candidate.x === 'number'
                && typeof candidate.y === 'number'
                && typeof candidate.z === 'number';
        };

        // Back-compat: allow signature without the wetness param (density, material, point, radius, delta, ...)
        let wetness: Uint8Array | undefined;
        let localPoint: { x: number, y: number, z: number };
        let radius: number;
        let delta: number;
        let finalBrushMaterial: MaterialType;
        let finalCx: number;
        let finalCz: number;

        if (isLocalPoint(wetnessOrPoint) && typeof localPointOrRadius === 'number') {
            wetness = undefined;
            localPoint = wetnessOrPoint;
            radius = localPointOrRadius;
            delta = radiusOrDelta;
            finalBrushMaterial = (typeof deltaOrMaterial === 'number' ? deltaOrMaterial : MaterialType.DIRT) as MaterialType;
            finalCx = typeof brushMaterial === 'number' ? brushMaterial : 0;
            finalCz = typeof cx === 'number' ? cx : 0;
        } else {
            wetness = wetnessOrPoint as Uint8Array | undefined;
            if (!isLocalPoint(localPointOrRadius)) return false;
            localPoint = localPointOrRadius;
            radius = radiusOrDelta;
            if (typeof deltaOrMaterial !== 'number') return false;
            delta = deltaOrMaterial;
            finalBrushMaterial = brushMaterial;
            finalCx = cx;
            finalCz = cz;
        }
        const sizeX = TOTAL_SIZE_XZ;
        const sizeY = TOTAL_SIZE_Y;
        const sizeZ = TOTAL_SIZE_XZ;

        const hx = localPoint.x + PAD;
        const hy = localPoint.y - MESH_Y_OFFSET + PAD;
        const hz = localPoint.z + PAD;

        const rSq = radius * radius;
        // Optimization: Pre-calculate world offset
        const worldOffsetX = finalCx * CHUNK_SIZE_XZ - PAD; // -PAD because loop x includes PAD
        const worldOffsetZ = finalCz * CHUNK_SIZE_XZ - PAD;

        const iRad = Math.ceil(radius + 1.0); // Slightly larger for noise
        const minX = Math.max(0, Math.floor(hx - iRad));
        const maxX = Math.min(sizeX - 1, Math.ceil(hx + iRad));
        const minY = Math.max(0, Math.floor(hy - iRad));
        const maxY = Math.min(sizeY - 1, Math.ceil(hy + iRad));
        const minZ = Math.max(0, Math.floor(hz - iRad));
        const maxZ = Math.min(sizeZ - 1, Math.ceil(hz + iRad));

        let modified = false;

        for (let z = minZ; z <= maxZ; z++) {
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                    const dx = x - hx;
                    const dy = y - hy;
                    const dz = z - hz;
                    let distSq = dx * dx + dy * dy + dz * dz;

                    // --- NOISE JITTER ---
                    // "Chipped" look for digging
                    if (delta < 0) { // Only when digging
                        const wx = x + worldOffsetX;
                        const wy = y - PAD + MESH_Y_OFFSET;
                        const wz = z + worldOffsetZ;
                        const jitter = noise3D(wx * 0.8, wy * 0.8, wz * 0.8) * 0.3; // +/- 0.3 units
                        // Effectively modifies the distance check
                        // If jitter is positive, we think we are closer (digs more).
                        // If negative, we think we are further (digs less).
                        // We apply it to the distance check threshold, or modify distSq?
                        // Modifying radius check is easier:
                        // dist < radius + jitter
                        // But here we rely on distSq.
                        // Let's modify the calculated distance
                        const dist = Math.sqrt(distSq);
                        const effectiveDist = dist - jitter; // "Rough" distance
                        // Overwrite distSq with effective squared (approx)
                        // Or just use effectiveDist for the check
                        if (effectiveDist < radius) {
                            distSq = effectiveDist * effectiveDist; // Update for falloff calc
                        } else {
                            continue; // Skip
                        }
                    } else if (distSq >= rSq) {
                        continue;
                    }

                    const idx = x + y * sizeX + z * sizeX * sizeY;
                    const dist = Math.sqrt(distSq);
                    const t = dist / radius;
                    const falloff = Math.pow(1.0 - t, 3);

                    // --- HARDNESS LOGIC ---
                    let hardness = 1.0;
                    if (delta < 0) { // Only apply hardness when digging
                        const mat = materialData[idx];
                        hardness = MATERIAL_HARDNESS[mat] ?? 1.0;
                        // Min impact so play still feels *some* response
                        if (hardness < 0.1 && hardness > 0) hardness = 0.1;
                    }

                    const strength = falloff * delta * hardness;
                    const oldDensity = density[idx];

                    density[idx] += strength;

                    if (Math.abs(density[idx] - ISO_LEVEL) < SNAP_EPSILON) {
                        density[idx] = (delta < 0) ? ISO_LEVEL - SNAP_EPSILON : ISO_LEVEL + SNAP_EPSILON;
                    }

                    if (delta > 0 && density[idx] > ISO_LEVEL) {
                        if (oldDensity <= ISO_LEVEL) {
                            materialData[idx] = finalBrushMaterial;
                        }
                    }
                    if (delta < 0 && density[idx] <= ISO_LEVEL) {
                        materialData[idx] = MaterialType.AIR;
                    }

                    // --- UNDERWATER WETNESS FIX ---
                    // If we modify density or material below sea level, ensure wetness is updated.
                    // This prevents the "texture disappearance" where caustics vanish in newly dug areas.
                    if (wetness && ((y - PAD) + MESH_Y_OFFSET <= WATER_LEVEL + 0.5)) {
                        wetness[idx] = 255;
                    }

                    if (density[idx] > 20.0) density[idx] = 20.0;
                    if (density[idx] < -20.0) density[idx] = -20.0;
                    modified = true;
                }
            }
        }
        return modified;
    }

    /**
     * Paint a liquid material into empty space within a spherical brush.
     * This does NOT alter density, so it will not create new terrain surface geometry.
     *
     * Intended for V1 water placement:
     * - Player can place water into air without needing a full fluid simulation.
     * - Water rendering is handled by the water surface mesher (separate mesh).
     *
     * @param density - Chunk density field (padded)
     * @param materialData - Chunk material field (padded)
     * @param wetness - Optional wetness metadata layer (padded). If provided, painted water sets wetness to 255.
     * @param localPoint - Chunk-local point (x,z relative to chunk origin, y in world-space)
     * @param radius - Brush radius
     * @param liquidMaterial - Material to paint (WATER or ICE)
     */
    /**
     * Padded-grid voxel indices a brush edit (modifyChunk / paintLiquid) can touch.
     * Mirrors modifyChunk's bounding box (+1 margin), so persisting these indices
     * captures every changed voxel. Unchanged voxels in the box are harmless to
     * persist: they store their current value.
     */
    static readonly SCOOP_RADIUS = SCOOP_RADIUS;
    /** How far from its middle a scoop can change the land (m). */
    static readonly SCOOP_REACH = SCOOP_RADIUS + 1.4;

    /**
     * Digs a clean bowl (`fill`: heaps a mound) at a chunk-local point: the land is cut to the distance from a ball,
     * so nothing is hollowed out behind the face and no paper-thin crust is left. The ball reaches `bite` metres past
     * the face it is set against; hard rock gives way less. The same answer in every chunk that holds the voxel.
     */
    static scoop(
        density: Float32Array, material: Uint8Array, wetness: Uint8Array | undefined,
        at: { x: number, y: number, z: number }, bite: number, cx: number, cz: number,
        fill?: { material: MaterialType; keepOff: (x: number, y: number, z: number) => number },
        /** Only this ground gives way: a shovel leaves the rock beside the earth standing. */
        gives?: (material: MaterialType) => boolean,
    ): boolean {
        const R = TerrainService.SCOOP_RADIUS, reach = R + 1.3;
        const hx = at.x + PAD, hy = at.y - MESH_Y_OFFSET + PAD, hz = at.z + PAD;
        const from = (h: number) => Math.max(0, Math.floor(h - reach));
        const to = (h: number, size: number) => Math.min(size - 1, Math.ceil(h + reach));
        let modified = false;
        for (let z = from(hz); z <= to(hz, TOTAL_SIZE_XZ); z++) for (let y = from(hy); y <= to(hy, TOTAL_SIZE_Y); y++) for (let x = from(hx); x <= to(hx, TOTAL_SIZE_XZ); x++) {
            const wx = x - PAD + cx * CHUNK_SIZE_XZ, wy = y - PAD + MESH_Y_OFFSET, wz = z - PAD + cz * CHUNK_SIZE_XZ;
            const dist = Math.hypot(x - hx, y - hy, z - hz) - noise3D(wx * 0.8, wy * 0.8, wz * 0.8) * 0.08;
            if (dist > reach) continue;
            const idx = x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y, old = density[idx];
            let next: number;
            if (fill) next = Math.max(old, ISO_LEVEL + Math.min(R - dist, fill.keepOff(wx, wy, wz)));
            else {
                const hardness = old > ISO_LEVEL ? MATERIAL_HARDNESS[material[idx]] ?? 1 : 1;
                if (hardness <= 0 || (gives && old > ISO_LEVEL && !gives(material[idx]))) continue;
                next = Math.min(old, ISO_LEVEL + dist - (R - bite * (1 - Math.sqrt(hardness))));
            }
            if (Math.abs(next - ISO_LEVEL) < 0.001) next = ISO_LEVEL + (fill ? 0.001 : -0.001);
            if (next === old) continue;
            density[idx] = next;
            if (fill && next > ISO_LEVEL && old <= ISO_LEVEL) material[idx] = fill.material;
            if (!fill && next <= ISO_LEVEL) material[idx] = MaterialType.AIR;
            // The turf is cut: bare earth under and around the hole.
            else if (!fill && (material[idx] === MaterialType.GRASS || material[idx] === MaterialType.JUNGLE_GRASS)) material[idx] = MaterialType.DIRT;
            // Keeps the light on the bed right in what is newly dug under the water.
            if (wetness && wy <= WATER_LEVEL + 0.5) wetness[idx] = 255;
            modified = true;
        }
        return modified;
    }

    static brushVoxelIndices(localPoint: { x: number, y: number, z: number }, radius: number): number[] {
        const hx = localPoint.x + PAD;
        const hy = localPoint.y - MESH_Y_OFFSET + PAD;
        const hz = localPoint.z + PAD;
        const iRad = Math.ceil(radius + 2.0);
        const minX = Math.max(0, Math.floor(hx - iRad)), maxX = Math.min(TOTAL_SIZE_XZ - 1, Math.ceil(hx + iRad));
        const minY = Math.max(0, Math.floor(hy - iRad)), maxY = Math.min(TOTAL_SIZE_Y - 1, Math.ceil(hy + iRad));
        const minZ = Math.max(0, Math.floor(hz - iRad)), maxZ = Math.min(TOTAL_SIZE_XZ - 1, Math.ceil(hz + iRad));
        const out: number[] = [];
        for (let z = minZ; z <= maxZ; z++) {
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                    out.push(x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y);
                }
            }
        }
        return out;
    }

    static paintLiquid(
        density: Float32Array,
        materialData: Uint8Array,
        wetness: Uint8Array | undefined,
        localPoint: { x: number, y: number, z: number },
        radius: number,
        liquidMaterial: MaterialType = MaterialType.WATER
    ): boolean {
        const sizeX = TOTAL_SIZE_XZ;
        const sizeY = TOTAL_SIZE_Y;
        const sizeZ = TOTAL_SIZE_XZ;

        const hx = localPoint.x + PAD;
        const hy = localPoint.y - MESH_Y_OFFSET + PAD;
        const hz = localPoint.z + PAD;

        const rSq = radius * radius;
        const iRad = Math.ceil(radius + 0.5);
        const minX = Math.max(0, Math.floor(hx - iRad));
        const maxX = Math.min(sizeX - 1, Math.ceil(hx + iRad));
        const minY = Math.max(0, Math.floor(hy - iRad));
        const maxY = Math.min(sizeY - 1, Math.ceil(hy + iRad));
        const minZ = Math.max(0, Math.floor(hz - iRad));
        const maxZ = Math.min(sizeZ - 1, Math.ceil(hz + iRad));

        let modified = false;

        for (let z = minZ; z <= maxZ; z++) {
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                    const dx = x - hx;
                    const dy = y - hy;
                    const dz = z - hz;
                    const distSq = dx * dx + dy * dy + dz * dz;
                    if (distSq >= rSq) continue;

                    const idx = x + y * sizeX + z * sizeX * sizeY;

                    // Only paint into air-space (no density edits).
                    if (density[idx] <= ISO_LEVEL && materialData[idx] === MaterialType.AIR) {
                        materialData[idx] = liquidMaterial;
                        if (wetness) wetness[idx] = 255;
                        modified = true;
                    }
                }
            }
        }

        return modified;
    }
}
