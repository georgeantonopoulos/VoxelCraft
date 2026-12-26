import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { useLogStore, type LogData } from '@/state/LogStore';
import { applyCut, cutsFor } from '@features/building/logic/carpentry';
import { GABLE, gableAt, outlineOf } from '@features/building/logic/gable';
import { basisQuat, lyingQuat, uprightQuat } from '@features/building/logic/pieceFrame';
import { computePlacement } from '@features/building/logic/buildSnap';
import { isHeld } from '@features/building/logic/support';

const q4 = (q: THREE.Quaternion): [number, number, number, number] => [q.x, q.y, q.z, q.w];
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
let n = 0;
const piece = (p: Partial<LogData>): LogData => ({ id: `g${n++}`, position: [0, 0, 0], rotation: [0, 0, 0, 1], length: 3, radius: 0.2, bark: '#5b4a38', state: 'placed', kind: 'log', ...p });

/** An end wall along x with its top at 2.2, and a roof over it that rises from both sides to the middle. */
const house = (ridge = 1.1) => {
  const wall = piece({ id: 'wall', position: [0, 2, 0], rotation: q4(lyingQuat(X)) }), low = piece({ id: 'low', position: [0, 1.6, 0], rotation: q4(lyingQuat(X)) });
  const sides = [-1.25, 1.25].map((x) => piece({ position: [x, 2.2, 1.3], rotation: q4(lyingQuat(Z)) }));
  const roof = [-1, 1].flatMap((side) => {
    const eave = new THREE.Vector3(side * 1.55, 2.3, 0), top = new THREE.Vector3(0, 2.3 + ridge, 0), axis = top.clone().sub(eave), length = axis.length();
    axis.normalize();
    // Boards side by side along z; the last ends just before the wall.
    return [0.1, 0.34, 0.58].map((z) => {
      const c = eave.clone().lerp(top, 0.5).setZ(z);
      return piece({ kind: 'roof', radius: 0.12, length, position: [c.x, c.y, c.z], rotation: q4(basisQuat(Z, axis)) });
    });
  });
  return { wall, low, sides, roof, all: [wall, low, ...sides, ...roof] };
};

describe('a gable', () => {
  it('takes the outline of what is open between the wall and the roof', () => {
    const h = house();
    for (const [target, at] of [[h.wall, new THREE.Vector3(0.3, 2.1, 0.19)], [h.low, new THREE.Vector3(-0.4, 1.6, 0.2)]] as const) {
      const gap = gableAt(h.all, target, at)!;
      expect(gap.center.x).toBeCloseTo(0, 1);
      expect(gap.center.y - gap.height / 2).toBeCloseTo(2.19, 2);
      // Between the side walls' ends, up to under the ridge.
      expect(gap.halfWidth).toBeGreaterThan(1.03); expect(gap.halfWidth).toBeLessThan(1.09);
      expect(gap.height).toBeGreaterThan(1.1); expect(gap.height).toBeLessThan(1.22);
      expect(gap.peak[0]).toBeCloseTo(0, 1);
      expect(gap.peak[1]).toBeCloseTo(gap.peak[2], 1);
      // Nowhere through the roof, and nowhere far under it.
      for (const [x, y] of outlineOf(gap.height, gap.halfWidth, gap.peak).slice(2)) {
        const under = 2.3 + 1.1 * (1 - Math.abs(x + gap.center.x) / 1.55) - 0.025 * Math.hypot(1, 1.1 / 1.55);
        expect(Math.abs(gap.center.y + y - under)).toBeLessThan(0.05);
      }
    }
  });

  it('closes half of it beside a post, and nothing where there is no roof or another gable', () => {
    const h = house(), post = piece({ kind: 'post', radius: 0.1, length: 1.1, position: [0, 2.75, 0], rotation: q4(uprightQuat(X)) });
    const half = gableAt([...h.all, post], h.wall, new THREE.Vector3(0.5, 2.1, 0.19))!;
    expect(half.center.x).toBeCloseTo(0.58, 1);
    // The house is on the +z side of this wall: the gable faces the other way, and is highest at the post.
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(uprightQuat(half.along)).z).toBeCloseTo(-1, 5);
    expect(half.peak[0]).toBeCloseTo(half.halfWidth, 1);
    expect(half.peak[2]).toBeGreaterThan(half.peak[1] + 0.4);
    expect(gableAt([h.wall, h.low, ...h.sides], h.wall, new THREE.Vector3(0.3, 2.1, 0.19))).toBeNull();
    const p = computePlacement({ carried: piece({ kind: 'gable', state: 'carried', length: GABLE.height, radius: GABLE.halfWidth, peak: GABLE.peak }), mode: 'upright', point: new THREE.Vector3(0.3, 2.1, 0.19), normal: new THREE.Vector3(0, 0, 1), target: h.wall, view: new THREE.Vector3(0, 0, -1), placed: h.all, benches: [], groundAt: () => 0 });
    expect(p.valid).toBe(true);
    const set = piece({ kind: 'gable', ...p.size, position: p.position.toArray(), rotation: q4(p.rotation) });
    expect(isHeld(set, h.all, () => null)).toBe(true);
    expect(gableAt([...h.all, set], h.wall, new THREE.Vector3(0.3, 2.1, 0.19))).toBeNull();
  });

  it('takes no floor for a roof, and pitched planks for one', () => {
    const h = house(), aim = new THREE.Vector3(0.3, 2.1, 0.19), whole = gableAt(h.all, h.wall, aim)!;
    const floor = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((x) => piece({ kind: 'plank', radius: 0.12, position: [x, 0.4, 1.2], rotation: q4(lyingQuat(Z)) }));
    expect(gableAt([...floor, ...h.all], h.wall, aim)!.halfWidth).toBeCloseTo(whole.halfWidth, 5);
    const planks = h.all.map((l) => (l.kind === 'roof' ? { ...l, kind: 'plank' as const } : l));
    for (const x of [0.02, 0.3, 0.9]) {
      const gap = gableAt(planks, h.wall, new THREE.Vector3(x, 2.1, 0.19))!;
      expect(gap.halfWidth).toBeCloseTo(whole.halfWidth, 1);
      expect(new THREE.Vector3(0, 0, 1).applyQuaternion(uprightQuat(gap.along)).z).toBeCloseTo(-1, 5);
    }
  });

  it('stands on a wall of standing boards, and over the joint of two logs', () => {
    const h = house(), whole = gableAt(h.all, h.wall, new THREE.Vector3(0.3, 2.1, 0.19))!, rest = [...h.sides, ...h.roof];
    const boards = Array.from({ length: 13 }, (_, k) => piece({ kind: 'plank', radius: 0.13, length: 2.2, position: [(k - 6) * 0.264, 1.1, 0], rotation: q4(uprightQuat(X)) }));
    const logs = [-0.75, 0.75].map((x) => piece({ length: 1.5, position: [x, 2, 0], rotation: q4(lyingQuat(X)) }));
    for (const wall of [boards, logs]) {
      const all = [...wall, ...rest], gap = gableAt(all, wall[wall.length - 1 >> 1], new THREE.Vector3(wall === boards ? 0 : -0.6, 2.1, 0.1))!;
      expect(gap.halfWidth).toBeCloseTo(whole.halfWidth, 1);
      const set = piece({ kind: 'gable', length: gap.height, radius: gap.halfWidth, peak: gap.peak, position: gap.center.toArray(), rotation: q4(uprightQuat(gap.along)) });
      expect(isHeld(set, wall, () => null)).toBe(true);
    }
  });

  it('is a bundle of boards again in the arms', () => {
    const set = piece({ kind: 'gable', length: 1.5, radius: 1.1, peak: [0, 0.5, 0.5] });
    useLogStore.setState({ logs: { [set.id]: set }, carried: [], carriedId: null });
    expect(useLogStore.getState().pickUp(set.id)).toBe(true);
    expect(useLogStore.getState().logs[set.id]).toMatchObject({ length: GABLE.height, radius: GABLE.halfWidth, peak: GABLE.peak });
  });

  it('follows a wall that runs the other way, its higher side where the roof is', () => {
    const wall = piece({ position: [0, 2, 0], rotation: q4(lyingQuat(Z)) }), axis = new THREE.Vector3(0, 0.5, 1).normalize();
    const roof = piece({ kind: 'roof', radius: 0.12, length: 4, position: [0, 3, 0], rotation: q4(basisQuat(X, axis)) });
    const gap = gableAt([wall, roof], wall, new THREE.Vector3(0.2, 2, 0.1))!;
    const width = new THREE.Vector3(1, 0, 0).applyQuaternion(uprightQuat(gap.along)), [, left, right] = gap.peak;
    expect(right > left).toBe(width.z > 0);
  });

  it('is sawn from a log, one for each end of the house, and comes apart again', () => {
    const log = piece({}), cut = cutsFor(log).find((c) => c.id === 'gable')!, made = applyCut(log, cut).pieces;
    expect(made).toHaveLength(2);
    expect(made[0]).toMatchObject({ kind: 'gable', peak: GABLE.peak });
    expect(applyCut(piece(made[0]), cutsFor(piece(made[0]))[0]).pieces.every((p) => p.kind === 'plank')).toBe(true);
  });
});
