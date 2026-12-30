import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { useLogStore, type LogData } from '@/state/LogStore';
import { applyCut, cutsFor } from '@features/building/logic/carpentry';
import { computePlacement, type Placement } from '@features/building/logic/buildSnap';
import { basisQuat, frameOf, lyingQuat, uprightQuat } from '@features/building/logic/pieceFrame';
import { STAIRS } from '@features/building/logic/pieces';
import { stepsOf, walkOf } from '@features/building/logic/stairs';
import { isHeld, supportedSet } from '@features/building/logic/support';

const q4 = (q: THREE.Quaternion): LogData['rotation'] => [q.x, q.y, q.z, q.w];
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
let n = 0;
const piece = (p: Partial<LogData>): LogData => ({ id: `s${n++}`, position: [0, 0, 0], rotation: [0, 0, 0, 1], length: 3, radius: 0.2, bark: '#5b4a38', state: 'placed', kind: 'log', ...p });
const OWN = { length: STAIRS.own * STAIRS.run, radius: STAIRS.halfWidth, rise: STAIRS.own };
const carried = piece({ kind: 'stairs', state: 'carried', ...OWN });

/** A floor of boards 3 m by 3 m on four posts and two beams, its top at `top`. */
const deck = (top: number): LogData[] => {
  const beam = top - 0.05 - 0.2;
  return [
    ...[-1.2, 1.2].flatMap((x) => [-1.2, 1.2].map((z) => piece({ kind: 'post', radius: 0.12, length: beam - 0.2, position: [x, (beam - 0.2) / 2, z], rotation: q4(uprightQuat(X)) }))),
    ...[-1.2, 1.2].map((x) => piece({ position: [x, beam, 0], rotation: q4(lyingQuat(Z)) })),
    ...Array.from({ length: 11 }, (_, k) => piece({ kind: 'plank', radius: 0.135, position: [0, top - 0.025, -1.36 + k * 0.272], rotation: q4(lyingQuat(X)) })),
  ];
};
const aim = (placed: LogData[], target: LogData, point: [number, number, number], normal: THREE.Vector3, eye: [number, number, number], ground: (x: number, z: number) => number = () => 0): Placement => {
  const p = new THREE.Vector3(...point), e = new THREE.Vector3(...eye);
  return computePlacement({ carried, mode: 'flat', point: p, normal, target, eye: e, view: p.clone().sub(e).normalize(), placed, benches: [], groundAt: ground });
};
const set = (p: Placement): LogData => ({ ...carried, ...p.size, state: 'placed', position: p.position.toArray(), rotation: q4(p.rotation) });
const endsOf = (l: LogData) => { const f = frameOf(l), at = (y: number, z: number) => f.center.clone().addScaledVector(f.axis, y).addScaledVector(f.normal, z); return { foot: at(-l.length / 2, -l.rise! / 2), head: at(l.length / 2, l.rise! / 2) }; };

describe('stairs', () => {
  it('lead from the edge of a floor to the ground, whichever board of it is looked at', () => {
    const d = deck(2.2);
    for (const board of [d[16], d[14]]) {
      const p = aim(d, board, [0.1, 2.2, board.position[2]], Y, [0.1, 3.8, 0.2]);
      expect(p.valid).toBe(true);
      const { foot, head } = endsOf(set(p));
      expect(head.y).toBeCloseTo(2.2, 2); expect(head.z).toBeCloseTo(1.495, 1);
      expect(foot.y).toBeCloseTo(0, 1); expect(foot.z).toBeGreaterThan(4);
    }
  });
  it('come towards who stands below, from a beam or a post as well', () => {
    const d = deck(2.2);
    for (const [target, at] of [[d[5], [1.4, 1.95, 0.2]], [d[3], [1.32, 1, 1.2]]] as const) {
      const p = aim(d, target, [...at], X, [4, 1.6, 0.5]);
      expect(p.valid).toBe(true);
      const { foot, head } = endsOf(set(p));
      expect(head.y).toBeCloseTo(2.2, 2); expect(head.x).toBeGreaterThan(1.39); expect(head.x).toBeLessThan(1.52);
      expect(foot.x).toBeGreaterThan(4);
    }
  });
  it('are as long as the slope asks, and stand on a lower floor', () => {
    const d = deck(2.2), down = aim(d, d[5], [1.4, 1.95, 0], X, [4, 1, 0], (x) => -0.2 * Math.max(0, x - 1.4)), up = aim(d, d[5], [1.4, 1.95, 0], X, [4, 1.6, 0], (x) => 0.25 * Math.max(0, x - 1.4));
    const a = endsOf(set(down)), b = endsOf(set(up));
    expect(a.foot.y).toBeCloseTo(-0.2 * (a.foot.x - 1.4), 1); expect(b.foot.y).toBeCloseTo(0.25 * (b.foot.x - 1.4), 1);
    expect(down.size!.rise!).toBeGreaterThan(2.7); expect(up.size!.rise!).toBeLessThan(1.8);
    const low = Array.from({ length: 12 }, (_, k) => piece({ kind: 'plank', radius: 0.135, position: [3.2, 0.475, -1.5 + k * 0.272], rotation: q4(lyingQuat(X)) }));
    expect(endsOf(set(aim([...d, ...low], d[5], [1.4, 1.95, 0], X, [4, 1.6, 0]))).foot.y).toBeCloseTo(0.5, 1);
  });
  it('do not hang half over the end of a floor', () => {
    const d = deck(1.5), p = aim(d, d[16], [1.4, 1.5, 1.36], Y, [1.2, 3.1, 0.2]);
    expect(p.valid).toBe(true);
    expect(p.position.x).toBeLessThan(1.5 - STAIRS.halfWidth * 0.85);
  });
  it('come down through a hole in the floor, to who stands under it', () => {
    // A long floor whose boards are cut short over a strip 1.1 m wide.
    const wide = (z: number) => z > 0.3 && z < 1.4, d = Array.from({ length: 16 }, (_, k) => -2 + k * 0.272).flatMap((z) => (wide(z)
      ? [piece({ kind: 'plank', radius: 0.135, length: 1.6, position: [-2.2, 2.175, z], rotation: q4(lyingQuat(X)) })]
      : [piece({ kind: 'plank', radius: 0.135, length: 6, position: [0, 2.175, z], rotation: q4(lyingQuat(X)) })]));
    const short = d.find((l) => l.length < 2 && l.position[2] > 0.7)!, p = aim(d, short, [-1.5, 2.15, short.position[2]], Y.clone().negate(), [0.6, 1.6, 0.85]);
    expect(p.valid).toBe(true);
    const { foot, head } = endsOf(set(p));
    expect(head.x).toBeCloseTo(-1.4, 1); expect(foot.x).toBeGreaterThan(1.2); expect(foot.y).toBeCloseTo(0, 1);
  });
  it('go nowhere without a floor, too high up, or through a wall', () => {
    expect(aim([], undefined as unknown as LogData, [0, 0, 0], Y, [0, 1.6, 2]).valid).toBe(false);
    const high = deck(4);
    expect(aim(high, high[5], [1.4, 3.75, 0], X, [4, 1.6, 0]).valid).toBe(false);
    const d = deck(2.2), wall = [0.2, 0.6, 1, 1.4, 1.8, 2.2].map((y) => piece({ position: [2.4, y, 0], rotation: q4(lyingQuat(Z)) }));
    expect(aim([...d, ...wall], d[5], [1.4, 1.95, 0], X, [2, 1.6, 0]).valid).toBe(false);
  });
  it('are held by the floor and the ground, hold nothing, and fall with either', () => {
    const d = deck(2.2), s = set(aim(d, d[5], [1.4, 1.95, 0], X, [4, 1.6, 0])), ground = () => 0;
    expect(supportedSet([...d, s], ground).has(s.id)).toBe(true);
    expect(isHeld(s, d, () => -3)).toBe(false);
    expect(isHeld(s, [], ground)).toBe(false);
    const on = piece({ kind: 'post', length: 1, radius: 0.1, position: [s.position[0], s.position[1] + 0.6, 0], rotation: q4(uprightQuat(X)) });
    expect(isHeld(on, [s], () => -9)).toBe(false);
  });
  it('are never steeper than one can walk, with steps of one height', () => {
    for (let rise = STAIRS.least; rise <= STAIRS.most; rise += 0.13) {
      const { count, high, deep } = stepsOf(rise * STAIRS.run, rise), w = walkOf(rise * STAIRS.run, rise);
      expect(count * high).toBeCloseTo(rise, 6);
      expect(high).toBeGreaterThan(0.14); expect(high).toBeLessThan(0.24); expect(deep).toBeGreaterThan(0.17);
      expect(Math.cos(Math.atan2(w.head[1] - w.foot[1], w.head[0] - w.foot[0]))).toBeGreaterThan(0.7);
    }
  });
  it('are cut from a log, and in the arms again they are as they left the bench', () => {
    const log = piece({ length: 3, state: 'placed' }), cut = cutsFor(log).find((c) => c.id === 'stairs')!, [made] = applyCut(log, cut).pieces;
    expect(made).toMatchObject({ kind: 'stairs', ...OWN });
    const { addLogs, pickUp } = useLogStore.getState();
    addLogs([piece({ id: 'flight', kind: 'stairs', length: 2.75, radius: STAIRS.halfWidth, rise: 2.2 })]);
    expect(pickUp('flight')).toBe(true);
    expect(useLogStore.getState().logs.flight).toMatchObject(OWN);
    const back = piece({ kind: 'stairs', ...OWN });
    expect(applyCut(back, cutsFor(back)[0]).pieces.map((p) => p.kind)).toEqual(['plank', 'plank', 'plank']);
  });
  it('a leaning roof board is no floor', () => {
    const roof = piece({ kind: 'roof', radius: 0.12, length: 2, position: [0, 2, 0], rotation: q4(basisQuat(Z, new THREE.Vector3(-0.8, 0.6, 0))) });
    expect(aim([roof], roof, [0, 2.05, 0], new THREE.Vector3(0.6, 0.8, 0), [2, 1.6, 0]).valid).toBe(false);
  });
});
