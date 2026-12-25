import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { BENCH_SIZE, CARRY_CAPACITY, loadOf, useLogStore, type LogData } from '@/state/LogStore';
import { useCommandStore, runCommand } from '@/state/CommandStore';
import { boardsForBench } from '@features/building/logic/workbench';
import { furnitureInSight, feetOf } from '@features/building/logic/furniture';
import { computePlacement, type Placement, type SnapInput } from '@features/building/logic/buildSnap';
import { findBenches } from '@features/building/logic/benches';
import { isHeld, supportedSet } from '@features/building/logic/support';
import { settleLogs } from '@features/building/logic/settleLogs';
import { basisQuat, doorFrame, lyingQuat } from '@features/building/logic/pieceFrame';
import { placeModeOf, turnPiece, useBuildModeStore } from '@features/building/buildModeStore';

let n = 0;
const plank = (length = 3, p: Partial<LogData> = {}): LogData => ({
  id: `p${n++}`, kind: 'plank', state: 'carried', length, radius: 0.18, bark: '#5b4a38', position: [0, 0, 0], rotation: [0, 0, 0, 1], ...p,
});
const q4 = (q: THREE.Quaternion): [number, number, number, number] => [q.x, q.y, q.z, q.w];
const place = (over: Partial<SnapInput> = {}): Placement => computePlacement({
  carried: plank(), mode: 'bench', point: new THREE.Vector3(0, 0, -2.5), normal: new THREE.Vector3(0, 1, 0),
  view: new THREE.Vector3(0, -0.5, -1).normalize(), eye: new THREE.Vector3(0, 1.6, 0), placed: [], benches: [], groundAt: () => 0, ...over,
});
const benchFrom = (p: Placement): LogData => ({
  id: 'bench', kind: 'bench', state: 'placed', length: BENCH_SIZE.length, radius: BENCH_SIZE.halfWidth, bark: '#5b4a38',
  position: [p.position.x, p.position.y, p.position.z], rotation: q4(p.rotation), feet: p.feet,
});

describe('a workbench out of the boards in the arms', () => {
  it('one split log is enough, one board of it is not', () => {
    expect(boardsForBench([plank(3), plank(3)])).toHaveLength(2);
    expect(boardsForBench([plank(2.4), plank(2.4)])).toHaveLength(2);
    expect(boardsForBench([plank(1.48), plank(1.48), plank(1.48)])).toHaveLength(3);
    expect(boardsForBench([plank(3)])).toBeNull();
    expect(boardsForBench([plank(3), plank(3, { kind: 'roof' })])).toBeNull();
    expect(boardsForBench([plank(3), plank(3), plank(3)])).toHaveLength(2);
  });

  it('stands level on a slope, every foot on its own ground', () => {
    const groundAt = (x: number, z: number) => x * 0.2 + z * 0.1;
    const p = place({ groundAt, point: new THREE.Vector3(0, -0.25, -2.5) });
    expect(p.valid).toBe(true);
    const made = benchFrom(p);
    for (const foot of feetOf(made)) expect(foot.y).toBeCloseTo(groundAt(foot.x, foot.z) - 0.03, 5);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(p.rotation).y).toBeCloseTo(1, 5);
    expect(isHeld(made, [], groundAt)).toBe(true);
    expect(findBenches([made])[0].top[1]).toBeCloseTo(p.position.y + BENCH_SIZE.height / 2, 5);
  });

  it('is refused on a cliff edge, and steps out of a wall it is aimed into', () => {
    expect(place({ groundAt: (x) => (x > 0 ? 0 : -2) }).valid).toBe(false);
    const wall: LogData = { ...plank(3, { kind: 'log', state: 'placed', radius: 0.2, position: [0, 0.4, -2.5] }), rotation: q4(lyingQuat(new THREE.Vector3(1, 0, 0))) };
    const p = place({ placed: [wall] });
    expect(p.valid).toBe(true);
    expect(Math.abs(p.position.z + 2.5)).toBeGreaterThanOrEqual(0.2 + BENCH_SIZE.halfWidth - 1e-6);
  });

  it('is refused through a thin wall, and stands clear of a board on edge or a door leaf', () => {
    const upright = (x: number, z: number, width: THREE.Vector3, kind: LogData['kind'], radius: number): LogData => ({
      ...plank(2, { kind, state: 'placed', radius, position: [x, 1, z] }), rotation: q4(basisQuat(width, new THREE.Vector3(0, 1, 0))),
    });
    const X = new THREE.Vector3(1, 0, 0);
    const wall = [-0.72, -0.36, 0, 0.36, 0.72].map((x) => upright(x, -0.45, X, 'plank', 0.18));
    for (const h of [0, 0.3, 0.6, 0.9]) expect(place({ placed: wall, point: new THREE.Vector3(0, h, -0.42) }).valid).toBe(false);
    expect(place({ placed: wall.map((l) => ({ ...l, position: [l.position[0], 1, 1] })), point: new THREE.Vector3(0, 0, -0.42) }).valid).toBe(true);
    // Beside a board (its middle at x 0.95) or a leaf: past its edge along the wall, or before or behind it.
    for (const [kind, half] of [['plank', 0.2], ['door', 0.46]] as const) {
      const p = place({ placed: [upright(0.95, -2.5, X, kind, half)] });
      expect(p.valid).toBe(true);
      expect(Math.abs(p.position.x - 0.95) >= half + BENCH_SIZE.length / 2 - 1e-6 || Math.abs(p.position.z + 2.5) >= BENCH_SIZE.halfWidth).toBe(true);
    }
    // An open door is where it has swung to, and leaves its doorway free.
    const door: LogData = { ...upright(0.4, -1.4, X, 'door', 0.46), open: true };
    const into = doorFrame(door).center.z < -1.4 ? 1 : -1;
    expect(place({ placed: [{ ...door, swing: into as 1 | -1 }] }).position.z).not.toBeCloseTo(-2.5, 2);
    const free = place({ placed: [{ ...door, swing: -into as 1 | -1 }] });
    expect(free.valid).toBe(true);
    expect(free.position.z).toBeCloseTo(-2.5, 5);
  });

  it('holds up no wall that stands beside it', () => {
    const made = benchFrom(place());
    const wall = [1, 2, 3].map((k): LogData => ({ ...plank(3, { id: `w${k}`, kind: 'log', state: 'placed', radius: 0.2, position: [0, 0.17 + k * 0.4, -2.5 - BENCH_SIZE.halfWidth - 0.22] }), rotation: q4(lyingQuat(new THREE.Vector3(1, 0, 0))) }));
    expect([...supportedSet([made, ...wall], () => 0)]).toEqual(['bench']);
  });

  it('never stands on the player, however near the look', () => {
    for (const turn of [0, 0.4, 0.8, 1.2]) {
      const view = new THREE.Vector3(Math.sin(turn), -3, -Math.cos(turn)).normalize();
      const p = place({ point: new THREE.Vector3(0, 0, -0.1), view });
      const d = new THREE.Vector3(0, 0, 0).sub(p.position).setY(0);
      const q = p.rotation;
      const x = Math.abs(d.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(q))), y = Math.abs(d.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(q)));
      expect(Math.hypot(Math.max(0, x - BENCH_SIZE.halfWidth), Math.max(0, y - BENCH_SIZE.length / 2))).toBeGreaterThan(0.4);
    }
  });

  it('stands on a laid floor', () => {
    const floor = [-0.6, -0.24, 0.12, 0.48].map((z) => plank(3, { state: 'placed', position: [0, 0.5, -2.5 + z], rotation: q4(lyingQuat(new THREE.Vector3(1, 0, 0))) }));
    const p = place({ placed: floor, point: new THREE.Vector3(0, 0.53, -2.5) });
    expect(p.valid).toBe(true);
    expect(p.position.y).toBeCloseTo(0.53 + BENCH_SIZE.height / 2, 5);
    expect(isHeld(benchFrom(p), floor, () => 0)).toBe(true);
    // One board of it lies a little proud.
    const uneven = floor.map((l, k) => (k === 1 ? { ...l, position: [0, 0.55, l.position[2]] as [number, number, number] } : l));
    expect(place({ placed: uneven, point: new THREE.Vector3(0, 0.53, -2.5) }).valid).toBe(true);
  });

  it('is found by a look between its legs, and takes a log to shape', () => {
    const made = benchFrom(place());
    const eye = new THREE.Vector3(0, 1.0, 0), under = new THREE.Vector3(0, -0.24, -1).normalize();
    const seen = furnitureInSight([made], eye, under, 4)!;
    expect(seen.piece.id).toBe('bench');
    expect(seen.enter).toBeLessThan(seen.leave);
    expect(furnitureInSight([made], eye, new THREE.Vector3(0, 0.3, -1).normalize(), 4)).toBeNull();
    const p = place({ carried: plank(2.4, { kind: 'log', radius: 0.2 }), mode: 'lying', target: made, placed: [made], benches: findBenches([made]) });
    expect(p.onBench).toBe('bench');
    expect(p.position.y).toBeCloseTo(BENCH_SIZE.height + 0.205, 5);
  });

  it('is lost by nobody: a new land sets it on its new ground', () => {
    const [moved] = settleLogs([benchFrom(place())], () => 3);
    expect(moved.position[1] - BENCH_SIZE.height / 2).toBeCloseTo(3, 0);
    // Onto a new slope: legs as long as it asks, and the log on it goes along.
    const old = benchFrom(place());
    const log = plank(2, { id: 'on', kind: 'log', radius: 0.2, state: 'placed', onBench: 'bench', position: [0, BENCH_SIZE.height + 0.2, -2.5], rotation: q4(lyingQuat(new THREE.Vector3(1, 0, 0))) });
    const slope = (_: number, z: number) => 2 + 0.4 * (z + 2.5);
    const [bench, on] = settleLogs([old, log], slope);
    for (const foot of feetOf(bench)) expect(foot.y).toBeCloseTo(slope(foot.x, foot.z) - 0.03, 5);
    expect(on.position[1] - bench.position[1]).toBeCloseTo(log.position[1] - old.position[1], 5);
    expect(loadOf({ kind: 'bench', length: BENCH_SIZE.length })).toBeLessThanOrEqual(CARRY_CAPACITY);
  });
});

describe('what the boards in hand become', () => {
  beforeEach(() => { useLogStore.setState({ logs: {}, carried: [], carriedId: null }); useBuildModeStore.setState({ modes: {} }); });
  const carry = (...pieces: LogData[]) => {
    useLogStore.getState().addLogs(pieces.map((p) => ({ ...p, state: 'loose' as const })));
    pieces.forEach((p) => useLogStore.getState().pickUp(p.id));
  };
  const mode = () => placeModeOf(useLogStore.getState(), useBuildModeStore.getState());

  it('a first workbench is offered as soon as there are boards for it', () => {
    const a = plank(), b = plank();
    carry(a);
    expect(mode()).toBe('flat');
    carry(b);
    expect(mode()).toBe('bench');
  });

  it('with a bench in the world boards are boards, and R still reaches the bench', () => {
    useLogStore.getState().addLogs([benchFrom(place())]);
    carry(plank(), plank());
    const seen = [mode()];
    for (let k = 0; k < 4; k++) { turnPiece(); seen.push(mode()); }
    expect(seen).toEqual(['flat', 'standing', 'pitched', 'bench', 'flat']);
  });
});

describe('commands', () => {
  it('fly switches flying on and off; an unknown word says so', () => {
    useCommandStore.setState({ flying: false });
    runCommand('/fly');
    expect(useCommandStore.getState().flying).toBe(true);
    runCommand(' FLY ');
    expect(useCommandStore.getState().flying).toBe(false);
    expect(runCommand('constructor')).toContain('no command');
    expect(runCommand('/')).toBeNull();
  });
});
