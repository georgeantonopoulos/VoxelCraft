import { afterEach, describe, expect, it } from 'vitest';
import { ItemType } from '@/types';
import { flames } from '@features/making/fires';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { physicsItemBodies } from '@state/physicsItemBodies';

type Body = ReturnType<NonNullable<ReturnType<typeof physicsItemBodies.get>>>;
const body = (valid: boolean) => () => ({ isValid: () => valid, translation: () => { if (!valid) throw new Error('a body that is gone'); return { x: 9, y: 1, z: -4 }; } }) as unknown as Body;

describe('a glass lamp that fell from its beam', () => {
  afterEach(() => { physicsItemBodies.clear(); usePhysicsItemStore.setState({ items: [] }); });
  const falls = () => { usePhysicsItemStore.getState().spawnItem(ItemType.GLASSLAMP, [2, 5, 2], [0, 0, 0]); return usePhysicsItemStore.getState().items[0].id; };

  it('burns where it rolled to, not where it hung', () => {
    physicsItemBodies.set(falls(), body(true));
    expect(flames()).toEqual([{ x: 9, y: 1, z: -4 }]);
  });
  it('and where it was let go while it has no body', () => {
    const id = falls();
    expect(flames()).toEqual([{ x: 2, y: 5, z: 2 }]);
    physicsItemBodies.set(id, body(false));
    expect(flames()).toEqual([{ x: 2, y: 5, z: 2 }]);
  });
});
