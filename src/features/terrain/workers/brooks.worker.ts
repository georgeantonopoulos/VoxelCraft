import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '../logic/BiomeManager';
import { findBrooks, type Brook } from '../logic/brooks';
import { awayFrom, mouthsAt, seekMouths } from '../logic/caveMouths';
import { tunnelAt } from '../logic/terrainService';

export type BrooksMessage =
  | { type: 'CONFIGURE'; payload: { seed?: number; worldType: WorldType } }
  | { type: 'LOOK'; payload: { x: number; z: number } };
/** The answer to a LOOK: always sent, or the asker waits forever. */
export interface BrooksReply { x: number; z: number; brooks: Brook[]; error?: string }

seekMouths(tunnelAt);
const atMouth = (x: number, z: number): boolean => mouthsAt(x, z).some((m) => awayFrom(m, x, z) < 8);

self.onmessage = (e: MessageEvent<BrooksMessage>) => {
  const msg = e.data;
  if (msg.type === 'CONFIGURE') {
    if (msg.payload.seed !== undefined) {
      BiomeManager.reinitialize(msg.payload.seed);
      initializeNoise(msg.payload.seed);
    }
    BiomeManager.setWorldType(msg.payload.worldType);
    return;
  }
  const { x, z } = msg.payload, reply: BrooksReply = { x, z, brooks: [] };
  try { reply.brooks = findBrooks(x, z, atMouth); } catch (err) { reply.error = String(err); }
  (self as unknown as { postMessage(m: BrooksReply): void }).postMessage(reply);
};
