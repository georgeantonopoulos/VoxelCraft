import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GEN_VERSION } from '@/constants';
import { MOST_FELLED, readFelled, saveFelled, useFelledTreeStore, type FelledTree } from '@state/FelledTreeStore';

const tree = (id: string, lies?: FelledTree['lies']): FelledTree => ({
  id, position: new THREE.Vector3(12.5, 20, -7), type: 0, seed: 331.2, scale: 1.1, variant: 2, push: new THREE.Vector3(1, 0, 0), lies,
});

describe('felled trees in a save', () => {
  it('come back where they lay', () => {
    const lies: NonNullable<FelledTree['lies']> = { p: [12.6, 20.4, -7.1], q: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
    const [back] = readFelled(JSON.parse(JSON.stringify(saveFelled([tree('a', lies)]))));
    expect(back.position.toArray()).toEqual([12.5, 20, -7]);
    expect(back.lies!.p).toEqual(lies.p);
    back.lies!.q.forEach((v, i) => expect(v).toBeCloseTo(lies.q[i], 3));
  });

  it('one that was still falling falls again', () => {
    expect(readFelled(JSON.parse(JSON.stringify(saveFelled([tree('a')]))))[0].lies).toBeUndefined();
  });

  it('are let go when the land has changed, or when the save makes no sense', () => {
    const saved = saveFelled([tree('a')]);
    expect(readFelled({ ...saved, gen: GEN_VERSION - 1 })).toEqual([]);
    for (const bad of [null, 'x', {}, { gen: GEN_VERSION, trees: [null, { id: 'b' }, { ...saved.trees[0], at: [1, null, 3] }] }]) expect(readFelled(bad)).toEqual([]);
  });

  it('the oldest makes way when there are too many', () => {
    const { fell } = useFelledTreeStore.getState();
    for (let i = 0; i <= MOST_FELLED; i++) fell(tree(`t${i}`));
    const { trees } = useFelledTreeStore.getState();
    expect(trees.length).toBe(MOST_FELLED);
    expect(trees[0].id).toBe('t1');
    useFelledTreeStore.setState({ trees: [] });
  });
});
