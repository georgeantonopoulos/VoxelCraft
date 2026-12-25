import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '../logic/BiomeManager';
import { seekMouths, shutMouths } from '../logic/caveMouths';
import { tunnelAt } from '../logic/terrainService';
import { buildFarTile, type FarTile } from '../logic/farLand';

export interface FarTileRequest { tx: number; tz: number; step: number; trees: boolean }
export type FarLandMessage =
  | { type: 'CONFIGURE'; payload: { seed?: number; worldType: WorldType; shut: readonly string[] | 'all' } }
  | { type: 'TILE'; payload: FarTileRequest };
export type FarLandReply = { type: 'TILE' | 'ERROR'; request: FarTileRequest; tile?: FarTile; error?: string };

const post = (reply: FarLandReply, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(reply, transfer);

seekMouths(tunnelAt);
self.onmessage = (e: MessageEvent<FarLandMessage>) => {
  const msg = e.data;
  if (msg.type === 'CONFIGURE') {
    if (msg.payload.seed !== undefined) {
      BiomeManager.reinitialize(msg.payload.seed);
      initializeNoise(msg.payload.seed);
    }
    BiomeManager.setWorldType(msg.payload.worldType);
    shutMouths(msg.payload.shut);
    return;
  }
  const request = msg.payload;
  try {
    const tile = buildFarTile(request.tx, request.tz, request.step, request.trees);
    post({ type: 'TILE', request, tile }, [tile.positions.buffer, tile.normals.buffer, tile.tint.buffer, tile.biome.buffer, tile.indices.buffer, tile.trees.buffer]);
  } catch (err) {
    // Always answer, or the asker waits forever.
    post({ type: 'ERROR', request, error: String(err) });
  }
};
