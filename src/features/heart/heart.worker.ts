import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { findHeart, type HeartPlace } from './heartPlace';
import { shapeHeart, type HeartShape } from './heartShape';

export interface HeartAsk { seed: number | undefined; worldType: WorldType; /** Where it was found before. */ place: HeartPlace | null; taken: { x: number; z: number }[] }
/** Always sent, or the asker waits forever. */
export interface HeartReply { place: HeartPlace | null; shape: HeartShape | null; error?: string }

self.onmessage = ({ data }: MessageEvent<HeartAsk>) => {
  const reply: HeartReply = { place: null, shape: null };
  try {
    if (data.seed !== undefined) { BiomeManager.reinitialize(data.seed); initializeNoise(data.seed); }
    BiomeManager.setWorldType(data.worldType);
    const place = data.place ?? findHeart(data.taken);
    if (place) {
      const { x, y, z } = place;
      reply.shape = shapeHeart(x * 31 + z * 17, (dx, dz) => Math.max(-4, Math.min(4, TerrainService.getHeightAt(x + dx, z + dz) - y)));
      reply.place = place;
    }
  } catch (err) { reply.error = String(err); }
  const s = reply.shape, arrays = s ? [s.near, s.far, s.leaves, s.bole].flatMap((part) => Object.values(part) as (Float32Array | Uint32Array)[]) : [];
  (self as unknown as { postMessage(m: HeartReply, move: Transferable[]): void }).postMessage(reply, arrays.map((a) => a.buffer as ArrayBuffer));
};
