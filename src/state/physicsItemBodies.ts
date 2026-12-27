import type { RapierRigidBody } from '@react-three/rapier';

/**
 * Live physics bodies of dropped/thrown items by item id, for saving where
 * they lie. Stores a getter, not a body: planting a stick (or anchoring a
 * stone) remounts its RigidBody, and calling translation() on the removed
 * body panicked inside Rapier, poisoning the physics world (the game froze
 * after placing a second stick). The getter always reads the mounted body.
 */
export const physicsItemBodies = new Map<string, () => RapierRigidBody | null>();

/** Where a loose thing lies now. Its record keeps the place it was let go at. */
export const liesAt = (it: { id: string; position: readonly [number, number, number] }): { x: number; y: number; z: number } => {
  const body = physicsItemBodies.get(it.id)?.();
  return body?.isValid() ? body.translation() : { x: it.position[0], y: it.position[1], z: it.position[2] };
};

// For checks, in the built game too.
if (typeof window !== 'undefined') (window as unknown as { __itemBodies?: typeof physicsItemBodies }).__itemBodies = physicsItemBodies;
