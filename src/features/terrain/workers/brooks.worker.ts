import { initializeNoise } from '@core/math/noise';
import { BiomeManager, type WorldType } from '../logic/BiomeManager';
import { bedOfBrook, type BrookBed } from '../logic/brookBed';
import { findBrooks, type Brook } from '../logic/brooks';
import { seekMouths } from '../logic/caveMouths';
import { tunnelAt } from '../logic/terrainService';

export type BrooksMessage =
  | { type: 'CONFIGURE'; payload: { seed?: number; worldType: WorldType } }
  | { type: 'LOOK'; payload: { x: number; z: number } }
  | { type: 'BEDS'; payload: { brooks: Brook[] } };
/** The answer to each LOOK and each BEDS, in the order they were asked: always sent, or the asker waits forever. */
export type BrooksReply =
  | { type: 'LOOK'; x: number; z: number; brooks: Brook[]; error?: string }
  | { type: 'BEDS'; /** One for each brook asked about; none after an error. */ beds: BrookBed[]; error?: string };

seekMouths(tunnelAt);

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
  const send = (m: BrooksReply) => (self as unknown as { postMessage(m: BrooksReply): void }).postMessage(m);
  if (msg.type === 'BEDS') {
    const reply: BrooksReply = { type: 'BEDS', beds: [] };
    try { reply.beds = msg.payload.brooks.map(bedOfBrook); } catch (err) { reply.beds = []; reply.error = String(err); }
    return send(reply);
  }
  const { x, z } = msg.payload, reply: BrooksReply = { type: 'LOOK', x, z, brooks: [] };
  try { reply.brooks = findBrooks(x, z); } catch (err) { reply.error = String(err); }
  send(reply);
};
