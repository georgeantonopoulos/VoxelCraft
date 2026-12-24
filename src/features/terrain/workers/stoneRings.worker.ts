import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '../logic/BiomeManager';
import { findRing, type StoneRing } from '../logic/stoneRings';

export type StoneRingsMessage =
  | { type: 'CONFIGURE'; payload: { seed?: number; worldType: WorldType } }
  | { type: 'LOOK'; payload: { x: number; z: number } };
/** Always sent, or the asker waits forever. */
export interface StoneRingsReply { x: number; z: number; ring: StoneRing | null; error?: string }

self.onmessage = (e: MessageEvent<StoneRingsMessage>) => {
  const msg = e.data;
  if (msg.type === 'CONFIGURE') {
    if (msg.payload.seed !== undefined) {
      BiomeManager.reinitialize(msg.payload.seed);
      initializeNoise(msg.payload.seed);
    }
    BiomeManager.setWorldType(msg.payload.worldType);
    return;
  }
  const { x, z } = msg.payload, reply: StoneRingsReply = { x, z, ring: null };
  try { reply.ring = findRing(x, z); } catch (err) { reply.error = String(err); }
  (self as unknown as { postMessage(m: StoneRingsReply): void }).postMessage(reply);
};
