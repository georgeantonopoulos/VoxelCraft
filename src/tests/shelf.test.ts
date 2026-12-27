import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import { computePlacement, type SnapInput } from '@features/building/logic/buildSnap';
import { applyCut, cutsFor } from '@features/building/logic/carpentry';
import { frameOf, lyingQuat, uprightQuat } from '@features/building/logic/pieceFrame';
import { SHELF_THICKNESS } from '@features/building/logic/pieces';
import { settleLogs } from '@features/building/logic/settleLogs';
import { supportedSet } from '@features/building/logic/support';

const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const q4 = (q: THREE.Quaternion): LogData['rotation'] => [q.x, q.y, q.z, q.w];
const piece = (p: Partial<LogData>): LogData => ({ id: 'p', kind: 'log', state: 'placed', length: 3, radius: 0.2, bark: '#5b4a38', position: [0, 0, 0], rotation: [0, 0, 0, 1], ...p });
/** A wall of logs along X, its inner side at z = -2.5. */
const wall = (n = 6): LogData[] => Array.from({ length: n }, (_, k) => piece({ id: `w${k}`, position: [0, 0.18 + k * 0.4, -2.7], rotation: q4(lyingQuat(X)) }));
const shelf = (p: Partial<LogData> = {}) => piece({ id: 'shelf', kind: 'shelf', state: 'carried', length: 1.2, radius: 0.13, ...p });
const hang = (placed: LogData[], target: LogData | undefined, over: Partial<SnapInput> = {}, carried = shelf()) => computePlacement({
  carried, mode: 'flat', point: new THREE.Vector3(0.2, 1.3, -2.5), normal: Z.clone(), view: new THREE.Vector3(0, 0, -1), eye: new THREE.Vector3(0, 1.6, 0), target, placed, benches: [], groundAt: () => 0, ...over,
});
const set = (p: ReturnType<typeof hang>, over: Partial<LogData> = {}) => shelf({ state: 'placed', position: [p.position.x, p.position.y, p.position.z], rotation: q4(p.rotation), ...over });

describe('a shelf', () => {
  it('is cut from a plank; a long one leaves a board', () => {
    const board = piece({ kind: 'plank', length: 2.4, radius: 0.12 });
    const cut = cutsFor(board).find((c) => c.id === 'shelf')!;
    expect(applyCut(board, cut).pieces.map((p) => [p.kind, +p.length.toFixed(2)])).toEqual([['shelf', 1.2], ['plank', 1.2]]);
    expect(applyCut({ ...board, length: 0.9 }, cut).pieces).toHaveLength(1);
  });
  it('hangs level on the side of a log wall, its back to it, and stays', () => {
    const logs = wall(), p = hang(logs, logs[3]), made = set(p), f = frameOf(made);
    expect(p.valid).toBe(true);
    expect(f.normal.y).toBeCloseTo(1);
    expect(f.width.z).toBeCloseTo(1); // out into the room
    expect(p.position.z - made.radius).toBeCloseTo(-2.5);
    expect(p.position.y).toBeCloseTo(1.3);
    expect(supportedSet([...logs, made], () => 0).has('shelf') || supportedSet([...logs, made], (_x, _z, y) => (y < 0.5 ? 0 : null)).has('shelf')).toBe(true);
  });
  it('does not stand out over the end of the wall, and goes with the wall', () => {
    const logs = wall(), p = hang(logs, logs[3], { point: new THREE.Vector3(1.45, 1.3, -2.5) });
    expect(p.position.x).toBeCloseTo(0.9);
    const ground = (_x: number, _z: number, y: number) => (y < 0.5 ? 0 : null);
    expect(supportedSet([...logs, set(p)], ground).has('shelf')).toBe(true);
    // The logs behind it taken out.
    expect(supportedSet([...logs.slice(0, 2), set(p)], ground).has('shelf')).toBe(false);
  });
  it('hangs on standing planks and on a post, on either side', () => {
    const board = piece({ id: 'b', kind: 'plank', length: 2.4, radius: 0.12, position: [0, 1.2, -2.7], rotation: q4(uprightQuat(X)) });
    expect(hang([board], board).position.z - 0.13).toBeCloseTo(-2.67);
    expect(hang([board], board, { normal: Z.clone().negate() }).position.z + 0.13).toBeCloseTo(-2.73);
    const post = piece({ id: 'o', kind: 'post', length: 2, radius: 0.12, position: [0, 1, -2.7], rotation: q4(uprightQuat(X)) });
    const p = hang([post], post);
    expect(p).toMatchObject({ valid: true });
    expect(p.position.x).toBeCloseTo(0);
    expect(supportedSet([post, set(p)], (_x, _z, y) => (y < 0.5 ? 0 : null)).has('shelf')).toBe(true);
  });
  it('not in the air, on the ground, on top of a log or on its sawn end', () => {
    const logs = wall();
    expect(hang(logs, undefined).valid).toBe(false);
    expect(hang(logs, logs[5], { normal: new THREE.Vector3(0, 1, 0) }).valid).toBe(false);
    expect(hang(logs, logs[3], { normal: X.clone() }).valid).toBe(false);
  });
  it('a second one beside it hangs level, and not through it', () => {
    const logs = wall(), short = shelf({ length: 0.7 });
    const first = { ...set(hang(logs, logs[3], { point: new THREE.Vector3(-0.9, 1.3, -2.5) }, short), { length: 0.7 }), id: 'one' };
    const second = hang([...logs, first], logs[3], { point: new THREE.Vector3(0.5, 1.37, -2.5) }, short);
    expect(second.position.y).toBeCloseTo(1.3);
    expect(second.valid).toBe(true);
    expect(hang([...logs, first], logs[3], { point: new THREE.Vector3(-0.7, 1.33, -2.5) }, short).valid).toBe(false);
  });
  it('moves with its wall onto a new land', () => {
    const logs = wall(), made = set(hang(logs, logs[3])), moved = settleLogs([...logs, made], () => 5);
    const by = (id: string) => moved.find((l) => l.id === id)!.position[1];
    expect(by('shelf') - by('w0')).toBeCloseTo(made.position[1] - logs[0].position[1]);
    expect(SHELF_THICKNESS).toBeLessThan(0.05);
  });
});
