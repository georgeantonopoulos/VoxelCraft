import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '../logic/BiomeManager';
import { findRing, RING, type StoneRing } from '../logic/stoneRings';
import { shapeStone, type StoneShape } from '../logic/stoneShape';

export type StoneRingsMessage =
  | { type: 'CONFIGURE'; payload: { seed?: number; worldType: WorldType } }
  | { type: 'SHAPES' }
  | { type: 'LOOK'; payload: { x: number; z: number } };
/** A shape, or the answer to a LOOK: always sent, or the asker waits forever. */
export type StoneRingsReply = { made: StoneShape } | StoneRingsFound;
interface StoneRingsFound { x: number; z: number; ring: StoneRing | null; error?: string }

const post = (m: StoneRingsReply): void => (self as unknown as { postMessage(m: StoneRingsReply): void }).postMessage(m);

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
  if (msg.type === 'SHAPES') {
    for (const detail of ['far', 'near'] as const) for (let shape = 0; shape < RING.shapes; shape++) post({ made: shapeStone(shape, detail) });
    return;
  }
  const { x, z } = msg.payload, reply: StoneRingsFound = { x, z, ring: null };
  try { reply.ring = findRing(x, z); } catch (err) { reply.error = String(err); }
  post(reply);
};
