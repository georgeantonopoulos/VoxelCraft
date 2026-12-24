import { expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));

vi.stubGlobal('window', { location: { search: '' }, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true, matchMedia: () => ({ matches: false }) });
const { cutGrass } = await import('@features/rope/fibre');
const { groundAtlas } = await import('@features/terrain/logic/groundAtlas');
const { useMaterialsStore } = await import('@/state/MaterialsStore');

it('a flint cuts the grass it meets, not the grass on the meadow over a cave', () => {
  const N = 32 * 32;
  groundAtlas.write(0, 0, { height: new Float32Array(N).fill(20), cover: new Uint8Array(N).fill(255), biome: new Uint8Array(N).fill(1) } as never);
  const had = useMaterialsStore.getState().fibre;
  expect(cutGrass(new THREE.Vector3(8, 9, 8))).toBe(false);
  expect(useMaterialsStore.getState().fibre).toBe(had);
  expect(cutGrass(new THREE.Vector3(8, 20.2, 8))).toBe(true);
  expect(useMaterialsStore.getState().fibre).toBe(had + 1);
});
