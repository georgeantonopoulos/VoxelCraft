import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { BODY } from '@features/hearth/hearth';
import { roomIn } from '@features/hearth/room';
import { useLogStore, type LogData } from '@/state/LogStore';

describe('a place for it', async () => {
  await RAPIER.init();
  const eyeAt = new THREE.Vector3(0, 1.6, 3), fire = new THREE.Vector3(0, 0, 0);
  const upright = new THREE.Quaternion(), lying = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  /** A land that rises toward +X at `slope`, with things on it. */
  const land = (things: { type?: string; at: [number, number, number]; half: [number, number, number] }[], slope = 0) => {
    const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slope);
    const ground = w.createRigidBody(RAPIER.RigidBodyDesc.fixed().setRotation(tilt)); ground.userData = { type: 'terrain' };
    w.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 20).setTranslation(0, -0.5, 0), ground);
    for (const t of things) { const b = w.createRigidBody((t.type === 'door' ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.fixed()).setTranslation(...t.at)); b.userData = { type: t.type === 'door' ? 'log' : t.type ?? 'log' }; w.createCollider(RAPIER.ColliderDesc.cuboid(...t.half), b); }
    w.step();
    return roomIn(w, RAPIER);
  };
  const piece = (over: Partial<LogData>, q: THREE.Quaternion): LogData => ({ id: Math.random().toString(36), length: 3, radius: 0.15, bark: 'oak', state: 'placed', position: [0, 0.2, -1], rotation: q.toArray() as [number, number, number, number], ...over });
  beforeEach(() => useLogStore.setState({ logs: {} }));
  const clear = (seat: { at: THREE.Vector3 }, at: number[], half: number[]) => Math.abs(seat.at.x - at[0]) >= BODY.wide + half[0] || seat.at.z - at[2] - half[2] >= -BODY.behind || at[2] - half[2] - seat.at.z >= BODY.front;

  it('stays by its fire where there is room, and stands clear of walls, posts, their ends, doors and trunks', () => {
    expect(land([]).seat(fire, eyeAt)).toMatchObject({ at: { x: 0, z: 0 } });
    for (const t of [
      { at: [0, 1, -0.55], half: [2, 1, 0.12] }, { at: [0.55, 1, -0.35], half: [0.1, 1, 0.1] }, { at: [1.1, 1, -0.45], half: [1, 1, 0.12] },
      { type: 'door', at: [-0.7, 1, -0.4], half: [0.4, 1, 0.04] }, { type: 'flora_tree', at: [-0.7, 1, 0.3], half: [0.2, 2, 0.2] },
    ] as const) {
      const seat = land([{ ...t, at: [...t.at], half: [...t.half] }]).seat(fire, eyeAt);
      expect(typeof seat, JSON.stringify(t)).toBe('object');
      if (typeof seat === 'object') { expect(clear(seat, [...t.at], [...t.half]), JSON.stringify([t, seat.at])).toBe(true); expect(Math.hypot(seat.at.x, seat.at.z)).toBeLessThan(0.95); }
    }
  });
  it('says so where there is none, and never goes through a wall to find it', () => {
    expect(land([{ at: [0, 1, -0.5], half: [2, 1, 0.1] }, { at: [0, 1, 0.5], half: [2, 1, 0.1] }]).seat(fire, eyeAt)).toMatch(/no room/);
    const seat = land([{ at: [0, 1, -0.36], half: [3, 1, 0.02] }]).seat(fire, eyeAt);
    expect(typeof seat === 'object' && seat.at.z).toBeGreaterThan(0);
  });
  it('comes down with the ground where it is moved aside, and refuses a steep slope', () => {
    const seat = land([{ at: [0.6, 1, 0], half: [0.1, 1, 2] }], 0.2).seat(fire, eyeAt);
    expect(typeof seat).toBe('object');
    if (typeof seat === 'object') { expect(seat.at.x).toBeLessThan(-0.3); expect(seat.at.y).toBeCloseTo(seat.at.x * Math.tan(0.2), 1); }
    expect(land([], 0.6).seat(fire, eyeAt)).toMatch(/steep/);
  });
  it('is square to a wall, whatever stands or lies about in the room', () => {
    const turned = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a).multiply(lying);
    const wall = piece({ kind: 'log', position: [0, 0.4, -2] }, lying);
    const near = [piece({ kind: 'table', position: [0.8, 0.7, 0.5] }, turned(0.6)), piece({ kind: 'plank', position: [0, 0.05, 0.3] }, turned(0.9)), piece({ kind: 'log', position: [0, 3, 0] }, turned(0.5))];
    useLogStore.setState({ logs: Object.fromEntries([wall, ...near].map((l) => [l.id, l])) });
    const seat = land([]).seat(fire, new THREE.Vector3(0.6, 1.6, 3));
    expect(typeof seat === 'object' && Math.abs(Math.sin(2 * seat.turn))).toBeLessThan(1e-6);
    // A wall of standing boards says it too.
    const board = piece({ kind: 'plank', position: [0, 1, -1.5] }, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3).multiply(upright));
    useLogStore.setState({ logs: { [board.id]: board } });
    const by = land([]).seat(fire, eyeAt);
    expect(typeof by === 'object' && Math.abs(Math.sin(2 * (by.turn - 0.3)))).toBeLessThan(1e-6);
  });
});
