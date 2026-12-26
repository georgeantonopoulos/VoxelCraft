import { describe, it, expect, vi } from 'vitest';
import { chunkMeshPropsEqual, type ChunkMeshProps } from '@features/terrain/components/ChunkMesh';
import type { ChunkState } from '@/types';

vi.mock('@features/terrain/materials/WaterMaterial', () => ({ WaterMaterial: () => null })); // it draws its waves at once, with the renderer

/**
 * Regression: chunks that stream in outside the collider radius get
 * colliderEnabled later. The memo comparison ignored that flip, so the chunk
 * never mounted its physics body and the player fell through visible ground.
 */
describe('ChunkMesh memo comparison', () => {
  const chunk = { key: '1,2', visualVersion: 0 } as unknown as ChunkState;
  const base: ChunkMeshProps = { chunk, terrainVersion: 3, visualVersion: 0, lodLevel: 1, colliderEnabled: false };

  it('re-renders when the collider is switched on (same chunk object, same versions)', () => {
    expect(chunkMeshPropsEqual(base, { ...base, colliderEnabled: true })).toBe(false);
  });

  it('re-renders when the chunk was brought up to date in place: the first blow in it has to show', () => {
    const dug = { ...chunk, visualVersion: 1 } as ChunkState; // the very object that was drawn before
    expect(chunkMeshPropsEqual({ ...base, chunk: dug }, { ...base, chunk: dug, visualVersion: 1 })).toBe(false);
  });

  it('still skips re-renders when nothing relevant changed', () => {
    expect(chunkMeshPropsEqual(base, { ...base })).toBe(true);
  });
});
