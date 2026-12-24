import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import type { ColliderDesc, RigidBody, World } from '@dimforge/rapier3d-compat';

/**
 * Collision for things that never move (ground, trees), built a few
 * milliseconds per frame. A chunk's ground alone takes 20-50 ms: built in one
 * go it was a hitch at every chunk the player walked into.
 */

/** Spent per frame on shapes nobody is waiting for. */
const BUDGET_MS = 2.5;

/** One solid thing: what it is (read back from ray hits), where, and its shapes, each made when its turn comes. */
export interface StaticThing {
  userData: { type: string } & Record<string, unknown>;
  at: readonly [number, number, number];
  shapes: Iterable<() => ColliderDesc>;
}

interface Job { things: Iterator<StaticThing>; shapes: Iterator<() => ColliderDesc> | null; body: RigidBody | null; bodies: RigidBody[]; gone: boolean; done: () => void }
type Rapier = ReturnType<typeof useRapier>['rapier'];

const jobs: Job[] = [];

/** Bodies that stand complete, by the `key` they carry (a chunk's ground): being asked for is not yet being there. */
const complete = new Map<string, number>();
const count = (bodies: RigidBody[], by: number) => bodies.forEach((b) => {
  const key = (b.userData as { type: string; key?: string } | undefined);
  if (key?.type !== 'terrain' || !key.key) return;
  const n = (complete.get(key.key) ?? 0) + by;
  if (n > 0) complete.set(key.key, n); else complete.delete(key.key);
});
/** Whether solid things are still waiting for their turn. */
export const stillBuilding = (): boolean => jobs.length > 0;
/** Whether the ground of a chunk is solid to the physics right now. */
export const standsSolid = (key: string): boolean => complete.has(key);

/** Adds one shape; false when nothing is left to add. */
const advance = (job: Job, world: World, rapier: Rapier): boolean => {
  for (;;) {
    const shape = job.shapes?.next();
    if (shape && !shape.done) { world.createCollider(shape.value(), job.body!); return true; }
    const thing = job.things.next();
    if (thing.done) return false;
    const { at: [x, y, z], userData, shapes } = thing.value;
    job.body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(x, y, z));
    job.body.userData = userData;
    job.bodies.push(job.body);
    job.shapes = shapes[Symbol.iterator]();
  }
};

/** Mount once inside <Physics>. */
export const StaticBuilder: React.FC = () => {
  const { world, rapier } = useRapier();
  useFrame(() => {
    const until = performance.now() + BUDGET_MS;
    while (jobs.length && performance.now() < until) {
      const job = jobs[0];
      if (!job.gone && advance(job, world, rapier)) continue;
      jobs.shift();
      if (!job.gone) job.done();
    }
  });
  useEffect(() => () => { jobs.length = 0; }, [world]);
  return null;
};

interface StaticOptions {
  /** Someone may be standing there: build it now, whatever it takes. */
  urgent?: boolean;
  /** Keep the old shapes until the new ones are complete (ground being dug), instead of dropping them first. */
  hold?: boolean;
}

/** Keeps `things()` solid while mounted; null takes them away. Rebuilt when `deps` change. */
export const useStaticBodies = (things: (() => Iterable<StaticThing>) | null, deps: React.DependencyList, { urgent = false, hold = false }: StaticOptions = {}): void => {
  const { world, rapier } = useRapier();
  const standing = useRef<RigidBody[]>([]);
  const waiting = useRef<Job | null>(null);
  const clear = (bodies: RigidBody[]) => bodies.splice(0).forEach((b) => { if (b.isValid()) world.removeRigidBody(b); });

  const retire = () => { count(standing.current, -1); clear(standing.current); };

  useEffect(() => {
    if (!things) { retire(); return; }
    if (!hold) retire();
    const job: Job = {
      things: things()[Symbol.iterator](), shapes: null, body: null, bodies: [], gone: false,
      done: () => { retire(); standing.current = job.bodies; count(job.bodies, 1); waiting.current = null; },
    };
    if (urgent) {
      while (advance(job, world, rapier));
      job.done();
      return;
    }
    waiting.current = job;
    jobs.push(job);
    return () => {
      // Overtaken before it was finished: what stood before it still stands.
      if (waiting.current !== job) return;
      job.gone = true;
      waiting.current = null;
      clear(job.bodies);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, rapier, !things, ...deps]);

  // The player has come close while it was still in the queue.
  useEffect(() => {
    const job = waiting.current;
    if (!urgent || !job) return;
    while (advance(job, world, rapier));
    job.gone = true;
    job.done();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urgent]);

  useEffect(() => () => retire(), [world]); // eslint-disable-line react-hooks/exhaustive-deps
};

/** Cuts a mesh into square tiles of whole triangles, so that no single shape takes long to build. */
export function* tiles(positions: Float32Array, indices: Uint32Array, size: number): Generator<{ positions: Float32Array; indices: Uint32Array }> {
  const piles = new Map<number, number[]>();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const x = Math.floor((positions[a] + positions[b] + positions[c]) / (3 * size));
    const z = Math.floor((positions[a + 2] + positions[b + 2] + positions[c + 2]) / (3 * size));
    const key = (x + 512) * 1024 + z + 512;
    const pile = piles.get(key);
    if (pile) pile.push(i); else piles.set(key, [i]);
  }
  const place = new Int32Array(positions.length / 3).fill(-1);
  for (const pile of piles.values()) {
    const index = new Uint32Array(pile.length * 3), used: number[] = [];
    pile.forEach((from, n) => {
      for (let k = 0; k < 3; k++) {
        const v = indices[from + k];
        if (place[v] < 0) { place[v] = used.length; used.push(v); }
        index[n * 3 + k] = place[v];
      }
    });
    const own = new Float32Array(used.length * 3);
    used.forEach((v, n) => { own.set(positions.subarray(v * 3, v * 3 + 3), n * 3); place[v] = -1; });
    yield { positions: own, indices: index };
  }
}
