import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '@features/terrain/logic/BiomeManager';
import { brooks, type Brook } from '@features/terrain/logic/brooks';
import { seekMouths } from '@features/terrain/logic/caveMouths';
import { tunnelAt } from '@features/terrain/logic/terrainService';
import { drawTile, homes, type Tile } from './land';

seekMouths(tunnelAt);

export type MapMessage =
  | { type: 'CONFIGURE'; payload: { seed: number; worldType: WorldType; found: [string, readonly Brook[]][]; shut: string[]; runs: string[]; left: { x: number; z: number }[] } }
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
    for (const [k, list] of msg.payload.found) brooks.found.set(k, list);
    brooks.shut = new Set(msg.payload.shut);
    brooks.runs = new Set(msg.payload.runs);
    homes.spots = msg.payload.left;
    return;
  }
  const { x, z } = msg.payload;
  try { post({ x, z, tile: drawTile(x, z) }); } catch (err) { post({ x, z, tile: { lines: [], pictures: [], dabs: [] }, error: String(err) }); }
};
