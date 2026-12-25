import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { DAY_FRACTION, START_PHASE, calculateOrbitAngle } from '@core/graphics/celestial';
import { isTired, SLEEP, sleepAt, untilMorning } from '@features/rest/night';
import type { LogData } from '@/state/LogStore';
import { BED_SIZE } from '@features/building/logic/pieces';
import { settle } from '@features/rest/sit';
import { computePlacement, type SnapInput } from '@features/building/logic/buildSnap';
import { feetOf, furnitureInSight } from '@features/building/logic/furniture';
import { isHeld, supportedSet } from '@features/building/logic/support';
import { settleLogs } from '@features/building/logic/settleLogs';
import { lyingQuat } from '@features/building/logic/pieceFrame';
import { applyCut, BED_FIBRE, cutsFor, missingFor } from '@features/building/logic/carpentry';

const SPEED = 0.0087 / 2, TURN = Math.PI * 2;
/** The sky's time at a share of the day and night (0 sunrise .. DAY_FRACTION sunset .. 1). */
const at = (phase: number, day = 1) => ((phase - START_PHASE + day) * TURN) / SPEED;
const height = (t: number) => Math.cos(calculateOrbitAngle(t, SPEED));

const bed = (p: Partial<LogData> = {}): LogData => ({
  id: 'bed', kind: 'bed', state: 'carried', length: BED_SIZE.length, radius: BED_SIZE.halfWidth, bark: '#5b4a38', position: [0, 0, 0], rotation: [0, 0, 0, 1], ...p,
});
const q4 = (q: THREE.Quaternion): [number, number, number, number] => [q.x, q.y, q.z, q.w];
const place = (over: Partial<SnapInput> = {}) => computePlacement({
  carried: bed(), mode: 'level', point: new THREE.Vector3(0, 0, -2.5), normal: new THREE.Vector3(0, 1, 0),
  view: new THREE.Vector3(0, -0.5, -1).normalize(), eye: new THREE.Vector3(0, 1.6, 0), placed: [], benches: [], groundAt: () => 0, ...over,
});
const set = (over: Partial<SnapInput> = {}): LogData => {
  const p = place(over);
  return bed({ state: 'placed', position: [p.position.x, p.position.y, p.position.z], rotation: q4(p.rotation), feet: p.feet });
};
const log = (id: string, x: number, y: number, z: number, along: THREE.Vector3, length = 3): LogData => ({ id, kind: 'log', state: 'placed', length, radius: 0.2, bark: '#5b4a38', position: [x, y, z], rotation: q4(lyingQuat(along)) });

describe('a night in bed', () => {
  it('begins when the sun is low, not in the middle of the day or just after waking', () => {
    for (const phase of [0.06, 0.2, 0.4, 0.6]) expect(isTired(at(phase), SPEED)).toBe(false);
    for (const phase of [DAY_FRACTION * 0.95, DAY_FRACTION + 0.01, 0.9, 0.99]) expect(isTired(at(phase), SPEED)).toBe(true);
  });
  it('ends in the next morning, the sun up, whenever it began', () => {
    for (const phase of [DAY_FRACTION * 0.95, 0.85, 0.999]) {
      const t = at(phase), woken = t + untilMorning(t, SPEED);
      expect(woken).toBeGreaterThan(t);
      expect(woken - t).toBeLessThan(0.35 * TURN / SPEED);
      expect(height(woken)).toBeGreaterThan(0.15);
      expect(height(woken)).toBeLessThan(0.35);
      expect(isTired(woken, SPEED)).toBe(false);
    }
  });
  it('the sky only moves behind shut eyes, all the way, and one is up again at the end', () => {
    for (let age = 0; age <= SLEEP.up; age += 0.05) {
      const s = sleepAt(age);
      if (s.night > 0 && s.night < 1) expect(s.shut).toBe(true);
    }
    expect(sleepAt(SLEEP.open)).toMatchObject({ night: 1, shut: false, lying: 1 });
    expect(sleepAt(SLEEP.up)).toMatchObject({ lying: 0, over: true });
  });
});

describe('the bed as a thing', () => {
  it('is made from a log and dry grass', () => {
    const trunk = { ...log('t', 0, 0, 0, new THREE.Vector3(1, 0, 0), 2.4) };
    const cut = cutsFor(trunk).find((c) => c.id === 'bed')!;
    const tools = { axe: true, saw: true }, none = { hinges: 0, glass: 0, fibre: 0 };
    expect(missingFor(cut, trunk, tools, none)).toMatch(/fibre/);
    expect(missingFor(cut, trunk, tools, { ...none, fibre: BED_FIBRE })).toBeNull();
    const made = applyCut(trunk, cut);
    expect(made.pieces).toEqual([expect.objectContaining({ kind: 'bed', length: BED_SIZE.length, radius: BED_SIZE.halfWidth })]);
    expect(made.materials).toEqual({ fibre: -BED_FIBRE });
  });
  it('stands level on a slope, on its own four feet, and is found by a look', () => {
    const groundAt = (x: number, z: number) => x * 0.15 + z * 0.1;
    const made = set({ groundAt, point: new THREE.Vector3(0, -0.25, -2.5) });
    for (const foot of feetOf(made)) expect(foot.y).toBeCloseTo(groundAt(foot.x, foot.z) - 0.03, 5);
    expect(isHeld(made, [], groundAt)).toBe(true);
    const eye = new THREE.Vector3(0, 1.6, 0);
    expect(furnitureInSight([made], eye, new THREE.Vector3(...made.position).sub(eye).normalize(), 4)?.piece.id).toBe('bed');
  });
  it('held into a wall it comes to stand along it, not through it', () => {
    const X = new THREE.Vector3(1, 0, 0);
    const wall = [0.17, 0.55, 0.93].map((y, k) => log(`w${k}`, 0, y, -2.7, X));
    const p = place({ placed: wall, point: new THREE.Vector3(0, 0, -2.45) });
    expect(p.valid).toBe(true);
    expect(p.position.z - BED_SIZE.halfWidth).toBeGreaterThanOrEqual(-2.5 - 1e-6);
    expect(p.position.z - BED_SIZE.halfWidth).toBeLessThan(-2.3);
  });
  it('fits the room of a small cabin from its doorway', () => {
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), walls: LogData[] = [];
    for (const y of [0.17, 0.55, 0.93]) walls.push(log(`n${y}`, 0, y, -1.25, X), log(`w${y}`, -1.25, y, 0, Z), log(`e${y}`, 1.25, y, 0, Z));
    for (const aim of [-0.4, 0, 0.4]) expect(place({ placed: walls, eye: new THREE.Vector3(0, 1.6, 0.9), point: new THREE.Vector3(aim, 0, -0.7) }).valid).toBe(true);
  });
  it('carries no wall, and finds its feet again on a new land', () => {
    const made = set();
    const beam = log('beam', 0, BED_SIZE.height + 0.2, -2.5, new THREE.Vector3(1, 0, 0), 1.5);
    expect([...supportedSet([made, beam], () => 0)]).toEqual(['bed']);
    const [moved] = settleLogs([made], () => 3);
    expect(moved.position[1] - BED_SIZE.height / 2).toBeCloseTo(3, 0);
  });
});

describe('table and stools', () => {
  it('a long log gives two stools and goes on being a log', () => {
    const trunk = log('t', 0, 0, 0, new THREE.Vector3(1, 0, 0), 2.4), short = { ...trunk, length: 0.9 };
    const cut = cutsFor(trunk).find((c) => c.id === 'stools')!;
    expect(applyCut(trunk, cut).pieces.map((p) => p.kind)).toEqual(['stool', 'stool', 'log']);
    expect(applyCut(short, cut).pieces.map((p) => p.kind)).toEqual(['stool', 'stool']);
  });
  it('one sits down and gets up again all the way', () => {
    let down = 0;
    for (let i = 0; i < 60; i++) down = settle(down, true, 1 / 60);
    expect(down).toBe(1);
    for (let i = 0; i < 60; i++) down = settle(down, false, 1 / 60);
    expect(down).toBe(0);
  });
});
