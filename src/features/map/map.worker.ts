import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '@features/terrain/logic/BiomeManager';
import { drawTile, type Tile } from './land';

export type MapMessage =
  | { type: 'CONFIGURE'; payload: { seed: number; worldType: WorldType } }
  | { type: 'TILE'; payload: { x: number; z: number } };
/** Always sent, or the sheet would wait for it forever. */
export interface MapReply { x: number; z: number; tile: Tile; error?: string }

const post = (m: MapReply): void => (self as unknown as { postMessage(m: MapReply): void }).postMessage(m);

self.onmessage = (e: MessageEvent<MapMessage>) => {
  const msg = e.data;
  if (msg.type === 'CONFIGURE') {
    BiomeManager.reinitialize(msg.payload.seed);
    initializeNoise(msg.payload.seed);
    BiomeManager.setWorldType(msg.payload.worldType);
    return;
  }
  const { x, z } = msg.payload;
  try { post({ x, z, tile: drawTile(x, z) }); } catch (err) { post({ x, z, tile: { lines: [], pictures: [], dabs: [] }, error: String(err) }); }
};
