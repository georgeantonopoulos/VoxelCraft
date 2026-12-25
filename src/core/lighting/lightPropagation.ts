/**
 * Voxel-based Light Propagation System
 *
 * Generates a low-resolution 3D light grid for global illumination.
 * Each cell in the grid represents LIGHT_CELL_SIZE^3 voxels and stores
 * RGB light color accumulated from sky light and point light sources.
 *
 * The algorithm:
 * 1. Seed sky light from above (traces down, attenuates through solid)
 * 2. Seed point lights (torches, Lumina) at their positions
 * 3. Flood-fill propagate light through the grid
 * 4. Light is blocked/attenuated by solid voxels
 *
 * The resulting grid is sampled in the terrain shader to provide
 * indirect/ambient lighting that responds to the environment.
 */

import {
  TOTAL_SIZE_XZ,
  TOTAL_SIZE_Y,
  PAD,
  ISO_LEVEL,
  LIGHT_CELL_SIZE,
  LIGHT_GRID_SIZE_XZ,
  LIGHT_GRID_SIZE_Y,
  LIGHT_PROPAGATION_ITERATIONS,
  LIGHT_FALLOFF,
  SKY_LIGHT_ATTENUATION,
  MESH_Y_OFFSET
} from '@/constants';

// Light source types
export interface LightSource {
  x: number;  // Local chunk position (0-31)
  y: number;  // World Y position
  z: number;  // Local chunk position (0-31)
  r: number;  // Red 0-1
  g: number;  // Green 0-1
  b: number;  // Blue 0-1
  intensity: number; // Light strength
  radius: number; // Falloff radius in voxels
}

/** How far the glow of a Lumina plant reaches (m). */
export const LUMINA_REACH = 12;

/** Haze light rising under floating islands, relative to the sky from above. */
const HAZE_FROM_BELOW = 0.55;

// Sun/sky light configuration
export interface SkyLightConfig {
  r: number;
  g: number;
  b: number;
  intensity: number; // 0-1, based on time of day
}

// 6-direction neighbors for flood fill
const NEIGHBORS: [number, number, number][] = [
  [-1, 0, 0], [1, 0, 0],  // X axis
  [0, -1, 0], [0, 1, 0],  // Y axis
  [0, 0, -1], [0, 0, 1]   // Z axis
];

/**
 * Get the average density of a light cell from the voxel density field.
 * Used to determine how much light is blocked by solid material.
 */
function getCellOcclusion(
  density: Float32Array,
  cellX: number,
  cellY: number,
  cellZ: number
): number {
  // Sample center of the cell
  const voxelX = cellX * LIGHT_CELL_SIZE + LIGHT_CELL_SIZE / 2 + PAD;
  const voxelY = cellY * LIGHT_CELL_SIZE + LIGHT_CELL_SIZE / 2 + PAD;
  const voxelZ = cellZ * LIGHT_CELL_SIZE + LIGHT_CELL_SIZE / 2 + PAD;

  // Clamp to valid range
  const x = Math.min(Math.max(Math.floor(voxelX), 0), TOTAL_SIZE_XZ - 1);
  const y = Math.min(Math.max(Math.floor(voxelY), 0), TOTAL_SIZE_Y - 1);
  const z = Math.min(Math.max(Math.floor(voxelZ), 0), TOTAL_SIZE_XZ - 1);

  const idx = x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
  const d = density[idx] || 0;

  // Convert density to occlusion (0 = air/transparent, 1 = solid/opaque)
  // Density > ISO_LEVEL means solid
  return d > ISO_LEVEL ? Math.min((d - ISO_LEVEL) * 2, 1.0) : 0;
}

/**
 * Convert 3D grid coordinates to flat array index
 */
function gridIndex(x: number, y: number, z: number): number {
  return x + y * LIGHT_GRID_SIZE_XZ + z * LIGHT_GRID_SIZE_XZ * LIGHT_GRID_SIZE_Y;
}

/**
 * Check if grid coordinates are within bounds
 */
function inBounds(x: number, y: number, z: number): boolean {
  return x >= 0 && x < LIGHT_GRID_SIZE_XZ &&
         y >= 0 && y < LIGHT_GRID_SIZE_Y &&
         z >= 0 && z < LIGHT_GRID_SIZE_XZ;
}

/**
 * Generate the light grid for a chunk.
 *
 * @param density - The chunk's voxel density field
 * @param pointLights - Array of point light sources (torches, Lumina, etc.)
 * @param skyLight - Sky/sun light configuration
 * @returns Uint8Array of RGBA values for the 3D light texture
 */
export function generateLightGrid(
  density: Float32Array,
  pointLights: LightSource[],
  skyLight: SkyLightConfig
): Uint8Array {
  const gridSize = LIGHT_GRID_SIZE_XZ * LIGHT_GRID_SIZE_Y * LIGHT_GRID_SIZE_XZ;

  // Working buffer in float for accumulation (RGB per cell)
  const lightR = new Float32Array(gridSize);
  const lightG = new Float32Array(gridSize);
  const lightB = new Float32Array(gridSize);

  // Pre-compute occlusion grid (cached for propagation)
  const occlusion = new Float32Array(gridSize);
  for (let z = 0; z < LIGHT_GRID_SIZE_XZ; z++) {
    for (let y = 0; y < LIGHT_GRID_SIZE_Y; y++) {
      for (let x = 0; x < LIGHT_GRID_SIZE_XZ; x++) {
        occlusion[gridIndex(x, y, z)] = getCellOcclusion(density, x, y, z);
      }
    }
  }

  // ========================================
  // Step 1: Seed sky light from above
  // ========================================
  for (let z = 0; z < LIGHT_GRID_SIZE_XZ; z++) {
    for (let x = 0; x < LIGHT_GRID_SIZE_XZ; x++) {
      let skyR = skyLight.r * skyLight.intensity;
      let skyG = skyLight.g * skyLight.intensity;
      let skyB = skyLight.b * skyLight.intensity;

      for (let y = LIGHT_GRID_SIZE_Y - 1; y >= 0; y--) {
        const idx = gridIndex(x, y, z);
        const occ = occlusion[idx];

        // Add sky contribution to this cell
        lightR[idx] += skyR;
        lightG[idx] += skyG;
        lightB[idx] += skyB;

        // Attenuate for next cell below
        // Open air passes sky light unchanged; solid cells retain only
        // SKY_LIGHT_ATTENUATION of it. (Previously air cells attenuated by 0.7 each,
        // so ground brightness depended on how much empty sky sat above it and
        // most surfaces below y~20 baked to ~0 light.)
        const transmission = 1 - occ;
        const attenuation = transmission + (1 - transmission) * SKY_LIGHT_ATTENUATION;
        skyR *= attenuation;
        skyG *= attenuation;
        skyB *= attenuation;

        // Stop if light is negligible
        if (skyR + skyG + skyB < 0.01) break;
      }
    }
  }

  // ========================================
  // Step 1b: Haze light from below
  // ========================================
  // Where a column is open air at the very bottom of the chunk (floating
  // islands above an endless haze), the haze lights the undersides: without
  // this every island was lit only from above and read as a black cave from
  // below. Solid-bottomed columns (every grounded world) get nothing here.
  for (let z = 0; z < LIGHT_GRID_SIZE_XZ; z++) {
    for (let x = 0; x < LIGHT_GRID_SIZE_XZ; x++) {
      if (occlusion[gridIndex(x, 0, z)] > 0.05) continue;
      let hR = skyLight.r * skyLight.intensity * HAZE_FROM_BELOW;
      let hG = skyLight.g * skyLight.intensity * HAZE_FROM_BELOW;
      let hB = skyLight.b * skyLight.intensity * HAZE_FROM_BELOW * 1.08;
      for (let y = 0; y < LIGHT_GRID_SIZE_Y; y++) {
        const idx = gridIndex(x, y, z);
        const occ = occlusion[idx];
        lightR[idx] += hR;
        lightG[idx] += hG;
        lightB[idx] += hB;
        const transmission = 1 - occ;
        const attenuation = transmission + (1 - transmission) * SKY_LIGHT_ATTENUATION;
        hR *= attenuation; hG *= attenuation; hB *= attenuation;
        if (hR + hG + hB < 0.01) break;
      }
    }
  }

  // ========================================
  // Step 2: Seed point lights
  // ========================================
  for (const light of pointLights) {
    // Convert world position to grid cell
    const cellX = Math.floor(light.x / LIGHT_CELL_SIZE);
    const cellY = Math.floor((light.y - MESH_Y_OFFSET) / LIGHT_CELL_SIZE);
    const cellZ = Math.floor(light.z / LIGHT_CELL_SIZE);

    // Add light (a plant just over the border shines in too) to surrounding cells based on radius
    const cellRadius = Math.ceil(light.radius / LIGHT_CELL_SIZE);

    for (let dz = -cellRadius; dz <= cellRadius; dz++) {
      for (let dy = -cellRadius; dy <= cellRadius; dy++) {
        for (let dx = -cellRadius; dx <= cellRadius; dx++) {
          const nx = cellX + dx;
          const ny = cellY + dy;
          const nz = cellZ + dz;

          if (!inBounds(nx, ny, nz)) continue;

          // Distance falloff (in cells)
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > cellRadius) continue;

          // Inverse square falloff, clamped
          const falloff = Math.max(0, 1 - (dist / cellRadius));
          const contribution = falloff * falloff * light.intensity;

          const idx = gridIndex(nx, ny, nz);

          // Check if path to light is occluded
          const occ = occlusion[idx];
          const transmission = 1 - occ * 0.5; // Partial transmission even through solid

          lightR[idx] += light.r * contribution * transmission;
          lightG[idx] += light.g * contribution * transmission;
          lightB[idx] += light.b * contribution * transmission;
        }
      }
    }
  }

  // ========================================
  // Step 3: Flood-fill propagation
  // ========================================
  for (let iter = 0; iter < LIGHT_PROPAGATION_ITERATIONS; iter++) {
    // Copy current state
    const prevR = new Float32Array(lightR);
    const prevG = new Float32Array(lightG);
    const prevB = new Float32Array(lightB);

    for (let z = 0; z < LIGHT_GRID_SIZE_XZ; z++) {
      for (let y = 0; y < LIGHT_GRID_SIZE_Y; y++) {
        for (let x = 0; x < LIGHT_GRID_SIZE_XZ; x++) {
          const idx = gridIndex(x, y, z);
          const occ = occlusion[idx];

          // Skip heavily occluded cells
          if (occ > 0.9) continue;

          let sumR = 0, sumG = 0, sumB = 0;
          let count = 0;

          // Sample neighbors
          for (const [dx, dy, dz] of NEIGHBORS) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;

            if (!inBounds(nx, ny, nz)) continue;

            const nidx = gridIndex(nx, ny, nz);
            const neighborOcc = occlusion[nidx];

            // Light transmission through neighbor
            const transmission = 1 - neighborOcc * 0.7;
            if (transmission < 0.1) continue;

            sumR += prevR[nidx] * transmission;
            sumG += prevG[nidx] * transmission;
            sumB += prevB[nidx] * transmission;
            count++;
          }

          if (count > 0) {
            // Add fraction of neighbor light (spread)
            const spread = LIGHT_FALLOFF * (1 - occ * 0.5) / count;
            lightR[idx] += sumR * spread * 0.15;
            lightG[idx] += sumG * spread * 0.15;
            lightB[idx] += sumB * spread * 0.15;
          }
        }
      }
    }
  }

  // ========================================
  // Step 4: Convert to Uint8 RGBA output
  // ========================================
  const output = new Uint8Array(gridSize * 4);

  for (let i = 0; i < gridSize; i++) {
    const r = lightR[i];
    const g = lightG[i];
    const b = lightB[i];

    // Simple Reinhard tone mapping per channel
    output[i * 4 + 0] = Math.min(255, Math.floor((r / (1 + r)) * 255 * 2));
    output[i * 4 + 1] = Math.min(255, Math.floor((g / (1 + g)) * 255 * 2));
    output[i * 4 + 2] = Math.min(255, Math.floor((b / (1 + b)) * 255 * 2));
    output[i * 4 + 3] = 255; // Full alpha
  }

  return output;
}

/**
 * Extract point light sources from flora positions array.
 * Lumina flora emit cyan light.
 */
export function extractLuminaLights(
  floraPositions: Float32Array,
  chunkOriginX: number = 0,
  chunkOriginZ: number = 0
): LightSource[] {
  const lights: LightSource[] = [];
  const stride = 4; // x, y, z, type

  // floraPositions are world-space; light sources are chunk-local in XZ.
  // (Without the origin, every chunk except (0,0) discarded all its lights.)
  for (let i = 0; i < floraPositions.length; i += stride) {
    const x = floraPositions[i] - chunkOriginX;
    const y = floraPositions[i + 1];
    const z = floraPositions[i + 2] - chunkOriginZ;

    // Skip invalid positions
    if (y < -9999) continue;

    lights.push({
      x,
      y,
      z,
      r: 0.0,   // Cyan color
      g: 0.9,
      b: 1.0,
      intensity: 0.8,
      radius: LUMINA_REACH
    });
  }

  return lights;
}

/**
 * Get default sky light based on sun height.
 */
export function getSkyLightConfig(sunNormalizedHeight: number): SkyLightConfig {
  if (sunNormalizedHeight < -0.15) {
    // Night - very dim blue
    return { r: 0.1, g: 0.1, b: 0.2, intensity: 0.15 };
  } else if (sunNormalizedHeight < 0.0) {
    // Sunrise/sunset transition
    const t = (sunNormalizedHeight + 0.15) / 0.15;
    return {
      r: 0.1 + t * 0.9,
      g: 0.1 + t * 0.5,
      b: 0.2 + t * 0.3,
      intensity: 0.15 + t * 0.35
    };
  } else if (sunNormalizedHeight < 0.3) {
    // Golden hour
    const t = sunNormalizedHeight / 0.3;
    return {
      r: 1.0,
      g: 0.6 + t * 0.35,
      b: 0.5 + t * 0.45,
      intensity: 0.5 + t * 0.3
    };
  } else {
    // Full daylight - warm white
    return { r: 1.0, g: 0.95, b: 0.9, intensity: 0.8 };
  }
}

/** What the walls of a cave throw back of a lamp's light. */
const LAMP_SPREAD = 1.6;

/** Light at a place in the chunk: x and z in metres from its corner, y in voxels above its bottom. RGB, 0 to 1. */
export type LightSampler = (x: number, y: number, z: number) => [number, number, number];

/** Sky light down a flat sheet of columns (or a single one), spread within the sheet as `generateLightGrid` spreads it within the chunk. */
function lightSheet(density: Float32Array, at: { x: number; z: number }[], sky: SkyLightConfig): { light: Float32Array; occ: Float32Array } {
  const n = at.length, Y = LIGHT_GRID_SIZE_Y, occ = new Float32Array(n * Y), light = new Float32Array(n * Y);
  at.forEach(({ x, z }, i) => {
    for (let y = 0; y < Y; y++) {
      const vy = Math.min(y * LIGHT_CELL_SIZE + LIGHT_CELL_SIZE / 2 + PAD, TOTAL_SIZE_Y - 1);
      const d = density[x + PAD + vy * TOTAL_SIZE_XZ + (z + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y];
      occ[i + y * n] = d > ISO_LEVEL ? Math.min((d - ISO_LEVEL) * 2, 1) : 0;
    }
    let down = sky.intensity;
    for (let y = Y - 1; y >= 0 && down > 0.003; y--) { light[i + y * n] += down; down *= 1 - occ[i + y * n] * (1 - SKY_LIGHT_ATTENUATION); }
    if (occ[i] > 0.05) return;
    let up = sky.intensity * HAZE_FROM_BELOW;
    for (let y = 0; y < Y && up > 0.003; y++) { light[i + y * n] += up; up *= 1 - occ[i + y * n] * (1 - SKY_LIGHT_ATTENUATION); }
  });
  for (let k = 0; k < LIGHT_PROPAGATION_ITERATIONS; k++) {
    const prev = light.slice();
    for (let y = 0; y < Y; y++) for (let i = 0; i < n; i++) {
      const o = i + y * n;
      if (occ[o] > 0.9) continue;
      let sum = 0, count = 0;
      const take = (q: number) => { const t = 1 - occ[q] * 0.7; sum += prev[q] * t; count++; };
      if (i > 0) take(o - 1);
      if (i < n - 1) take(o + 1);
      if (y > 0) take(o - n);
      if (y < Y - 1) take(o + n);
      if (count) light[o] += (sum / count) * LIGHT_FALLOFF * (1 - occ[o] * 0.5) * 0.15;
    }
  }
  return { light, occ };
}

/**
 * Reads the light grid smoothly, and so that two chunks agree where they meet. A chunk knows nothing of the sky over
 * its neighbour: a pit across a border was bright on one side and black on the other, with a straight line between,
 * like a hole in the wall. On the border itself the light therefore comes only from the columns that stand on it,
 * which both chunks hold; within half a cell it passes over into the chunk's own. `lamps` (glowing plants, those of the
 * neighbours too: `lampsInReach`) are not read from the grid but worked out at the very place, the same from both sides.
 */
export function lightSampler(grid: Uint8Array, density: Float32Array, sky: SkyLightConfig, lamps: readonly LightSource[] = []): LightSampler {
  const N = LIGHT_GRID_SIZE_XZ, Y = LIGHT_GRID_SIZE_Y, C = LIGHT_CELL_SIZE, size = N * C, M = N + 2;
  // Knots along x and z: the border, the middles of the cells, the other border.
  const middles = Array.from({ length: N }, (_, i) => i * C + C / 2);
  const own = [sky.r, sky.g, sky.b], out = new Float32Array(M * Y * M * 3);
  // How much a knot has a say: what lies in solid ground says little, or every wall would be darkened by the rock behind it.
  const say = new Float32Array(M * Y * M);
  if (lamps.length) grid = generateLightGrid(density, [], sky); // the sky's share alone
  const put = (i: number, y: number, k: number, v: number, occ: number) => {
    say[i + y * M + k * M * Y] = 1.02 - occ;
    for (let c = 0; c < 3; c++) { const l = v * own[c]; out[(i + y * M + k * M * Y) * 3 + c] = Math.min(1, (l / (1 + l)) * 2); }
  };
  for (let k = 0; k < N; k++) for (let y = 0; y < Y; y++) for (let i = 0; i < N; i++) {
    const o = i + 1 + y * M + (k + 1) * M * Y;
    say[o] = 1.02 - getCellOcclusion(density, i, y, k);
    for (let c = 0; c < 3; c++) out[o * 3 + c] = grid[(i + y * N + k * N * Y) * 4 + c] / 255;
  }
  for (const [knot, edge] of [[0, 0], [M - 1, size]]) {
    const alongZ = lightSheet(density, middles.map((z) => ({ x: edge, z })), sky), alongX = lightSheet(density, middles.map((x) => ({ x, z: edge })), sky);
    for (let y = 0; y < Y; y++) for (let i = 0; i < N; i++) { const o = i + y * N; put(knot, y, i + 1, alongZ.light[o], alongZ.occ[o]); put(i + 1, y, knot, alongX.light[o], alongX.occ[o]); }
    for (const [other, far] of [[0, 0], [M - 1, size]]) {
      const corner = lightSheet(density, [{ x: edge, z: far }], sky);
      for (let y = 0; y < Y; y++) put(knot, y, other, corner.light[y], corner.occ[y]);
    }
  }
  const knot = (v: number): [number, number] => {
    if (v <= 0) return [0, 0];
    if (v >= size) return [M - 2, 1];
    if (v < C / 2) return [0, v / (C / 2)];
    if (v >= size - C / 2) return [M - 2, (v - size + C / 2) / (C / 2)];
    const q = v / C + 0.5, i = Math.floor(q);
    return [i, q - i];
  };
  return (x, y, z) => {
    const [i, fx] = knot(x), [k, fz] = knot(z), q = Math.max(0, Math.min(Y - 1.001, y / C - 0.5)), j = Math.floor(q), fy = q - j;
    const rgb: [number, number, number] = [0, 0, 0];
    let all = 0;
    for (let n = 0; n < 8; n++) {
      const at = i + (n & 1) + (j + (n >> 1 & 1)) * M + (k + (n >> 2)) * M * Y;
      const w = (n & 1 ? fx : 1 - fx) * (n & 2 ? fy : 1 - fy) * (n & 4 ? fz : 1 - fz) * say[at];
      if (!w) continue;
      all += w;
      for (let c = 0; c < 3; c++) rgb[c] += out[at * 3 + c] * w;
    }
    rgb[0] /= all; rgb[1] /= all; rgb[2] /= all;
    const glow = [0, 0, 0];
    for (const l of lamps) {
      const dx = l.x - x, dy = l.y - MESH_Y_OFFSET - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= l.radius * l.radius) continue;
      const near = (1 - Math.sqrt(d2) / l.radius) ** 2 * l.intensity * LAMP_SPREAD;
      glow[0] += l.r * near; glow[1] += l.g * near; glow[2] += l.b * near;
    }
    for (let c = 0; c < 3; c++) if (glow[c] > 0) rgb[c] = Math.min(1, rgb[c] + (glow[c] / (1 + glow[c])) * 2);
    return rgb;
  };
}
