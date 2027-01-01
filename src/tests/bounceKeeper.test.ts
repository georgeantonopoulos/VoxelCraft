import { describe, expect, it } from 'vitest';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { BounceKeeper } from '@features/environment/logic/bounceKeeper';
import { TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';

interface Inside { lands: Map<string, { stamp: number }>; landOf(cx: number, cz: number): { stamp: number } | null }

describe('what the bounced light keeps of the land', () => {
  it('lets land go that was left behind, and keeps what is still there', () => {
    const keeper = new BounceKeeper(), inside = keeper as unknown as Inside, size = TOTAL_SIZE_XZ * TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
    const density = new Float32Array(size), material = new Uint8Array(size);
    for (let cx = 0; cx < 12; cx++) { terrainRuntime.registerChunk(`${cx},0`, cx, 0, density, material); inside.landOf(cx, 0); }
    const kept = inside.lands.get('11,0')!.stamp;
    for (let cx = 0; cx < 9; cx++) terrainRuntime.unregisterChunk(`${cx},0`);
    keeper.forgetLand();
    expect([...inside.lands.keys()]).toEqual(['9,0', '10,0', '11,0']);
    expect(inside.landOf(11, 0)!.stamp).toBe(kept);
    for (let cx = 9; cx < 12; cx++) terrainRuntime.unregisterChunk(`${cx},0`);
  });
});
