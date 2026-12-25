import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ItemType } from '@/types';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { bindWorldObjects, worldObjectsKey } from '@state/worldObjectsPersistence';

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  physicsItemBodies.clear();
  usePhysicsItemStore.setState({ items: [] });
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) }, setInterval: () => 0, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
});
const items = () => usePhysicsItemStore.getState().items;

describe('things left in a world', () => {
  it('come back lying the way they lay', () => {
    const close = bindWorldObjects('DEFAULT', 1);
    usePhysicsItemStore.getState().spawnItem(ItemType.STICK, [0, 5, 0], [0, 0, 0], undefined, 'a');
    physicsItemBodies.set('a', () => ({ isValid: () => true, translation: () => ({ x: 1, y: 2, z: 3 }), rotation: () => ({ x: 0.5, y: 0.5, z: 0.5, w: 0.5 }) }) as never);
    close();
    usePhysicsItemStore.setState({ items: [] });
    bindWorldObjects('DEFAULT', 1)();
    expect(items()[0]).toMatchObject({ position: [1, 2, 3], rotation: [0.5, 0.5, 0.5, 0.5] });
  });
  it('from an older save sticks lie flat, unless they were planted', () => {
    const at = { type: ItemType.STICK, position: [0, 1, 0], velocity: [0, 0, 0] };
    kept.set(worldObjectsKey('DEFAULT', 1), JSON.stringify({ items: [{ ...at, id: 'a' }, { ...at, id: 'b', isPlanted: true }, { ...at, id: 'c', type: ItemType.STONE }], entities: [] }));
    bindWorldObjects('DEFAULT', 1)();
    const [a, b, c] = items();
    expect(a.rotation?.[0]).toBeCloseTo(Math.SQRT1_2);
    expect(b.rotation).toBeUndefined();
    expect(c.rotation).toBeUndefined();
  });
});
