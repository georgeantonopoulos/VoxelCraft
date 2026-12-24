import { writeFileSync } from 'node:fs';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { initializeNoise } from '@core/math/noise';
import { WATER_LEVEL } from '@/constants';

/** node land-map.js <out.ppm> [seed] [metres per pixel] [centre x] [centre z] [land] [size] : the land from above, lit from the north-west. */
const [out, seed = '1337', mpp = '2', cx = '0', cz = '0', land = 'DEFAULT', size = '900'] = process.argv.slice(2);
initializeNoise(Number(seed)); // as the game does
BiomeManager.reinitialize(Number(seed));
BiomeManager.setWorldType(WorldType[land as keyof typeof WorldType]);
const N = Number(size), s = Number(mpp), x0 = Number(cx) - (N * s) / 2, z0 = Number(cz) - (N * s) / 2;
const H = new Float32Array((N + 1) * (N + 1));
const B: string[] = new Array((N + 1) * (N + 1));
const t0 = performance.now();
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const c = columnInfo(x0 + i * s, z0 + j * s), k = i + j * (N + 1);
  H[k] = c.height;
  B[k] = c.groveMod.useBarrenMaterial ? 'GROVE' : BiomeManager.getBiomeFromMetrics(c.climate.temp, c.climate.humid, c.climate.continent, c.climate.erosion, c.height);
}
const ms = performance.now() - t0;
const COL: Record<string, number[]> = { PLAINS: [165, 165, 90], THE_GROVE: [95, 135, 60], JUNGLE: [40, 95, 40], SAVANNA: [185, 150, 85], RED_DESERT: [195, 105, 65], DESERT: [215, 185, 120], SNOW: [235, 238, 245], ICE_SPIKES: [180, 215, 235], MOUNTAINS: [140, 135, 128], BEACH: [225, 205, 150], GROVE: [120, 85, 55] };
const px = Buffer.alloc(N * N * 3);
let lo = 1e9, hi = -1e9, wet = 0;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = i + j * (N + 1), h = H[k], dx = (H[k + 1] - h) / s, dz = (H[k + N + 1] - h) / s;
  lo = Math.min(lo, h); hi = Math.max(hi, h);
  const light = Math.max(0.15, (0.62 + 0.55 * (dx + dz)) / Math.hypot(1, dx, dz)) * 1.35;
  let c = COL[B[k]] ?? [255, 0, 255];
  if (h < WATER_LEVEL) { wet++; const d = Math.min(1, (WATER_LEVEL - h) / 14); c = [60 - 40 * d, 120 - 65 * d, 150 - 50 * d]; }
  else c = c.map((v) => v * light);
  for (let q = 0; q < 3; q++) px[(i + j * N) * 3 + q] = Math.max(0, Math.min(255, c[q]));
}
writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${N} ${N}\n255\n`), px]));
console.log(JSON.stringify({ seed, land, lo: +lo.toFixed(1), hi: +hi.toFixed(1), water: +(wet / N / N).toFixed(2), usPerColumn: +((ms * 1000) / (N * N)).toFixed(2) }));
