import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { LogData } from '@/state/LogStore';
import { across, cornerOf, heldBy, logsFor, poling, pushAt, RAFT, sizeOf, wayOf } from '@features/raft/raft';
import { AGAINST_WATER, cutUp, floatStep } from '@features/terrain/logic/buoyancy';

const log = (id: string, x: number, z = 0, more: Partial<LogData> = {}): LogData => ({ id, kind: 'log', state: 'loose', length: 3, radius: 0.2, bark: '#5b4a38', position: [x, 0, z], rotation: [0, 0, 0, 1], ...more });
const FOUR = [0, 1, 2, 3].map(() => ({ length: 3, radius: 0.2, bark: '#5b4a38' }));

describe('what a raft is made of', () => {
  it('takes the log looked at and the three nearest that are free and long enough', () => {
    const all = [log('a', 0), log('b', 1), log('far', 3), log('c', 2), log('d', 2.5), log('built', 0.5, 0, { state: 'placed' }), log('short', 0.3, 0, { length: 1 }), log('board', 0.4, 0, { kind: 'plank' }), log('gone', 9)];
    expect(logsFor(all[0], all).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(logsFor(all[6], all)).toEqual([]);
    expect(logsFor(log('alone', 50), all)).toHaveLength(1);
  });
  it('lays them side by side, touching nothing', () => {
    const logs = [0.2, 0.15, 0.25, 0.2].map((radius) => ({ length: 3, radius, bark: '' })), x = across(logs);
    for (let i = 1; i < 4; i++) expect(x[i] - x[i - 1]).toBeCloseTo(logs[i].radius + logs[i - 1].radius + RAFT.gap, 6);
    expect(sizeOf(logs).half).toBeCloseTo((1.6 + RAFT.gap * 3) / 2, 6);
  });
  it('lies flat along the log looked at, even one that stood', () => {
    for (const axis of [new THREE.Vector3(1, 0.5, 1), new THREE.Vector3(0, 1, 0)]) {
      const q = wayOf(axis);
      expect(new THREE.Vector3(0, 0, 1).applyQuaternion(q).y).toBeCloseTo(1, 5);
    }
  });
});

describe('poling', () => {
  it('pushes in the middle of a stroke, and half as much over all of it', () => {
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += pushAt(i / 1000) / 1000;
    expect(sum).toBeCloseTo(0.5, 2);
    expect(pushAt(0.05)).toBe(0);
    expect(pushAt(0.95)).toBe(0);
  });
  it('goes backwards with the other end first, without turning round', () => {
    const back = poling({ x: 0, z: 1 }, 0, -1, 0.5, false);
    expect(back.z).toBeLessThan(-1);
    expect(Math.abs(back.turn)).toBeLessThan(1e-6);
  });
  it('is weaker where the pole finds no ground', () => {
    expect(poling({ x: 0, z: 1 }, 0, 1, 0.5, true).z).toBeLessThan(poling({ x: 0, z: 1 }, 0, 1, 0.5, false).z);
  });
});

describe('on the water', () => {
  beforeAll(() => RAPIER.init());
  const afloat = (seconds: number, want: [number, number] | null, flow = 0) => {
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), dt = 1 / 60;
    const q = wayOf(new THREE.Vector3(0, 0, 1)), size = sizeOf(FOUR);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.3, 0).setRotation(q).setLinearDamping(0.1).setAngularDamping(0.6).setUserData({ type: 'raft', id: 'r' }));
    across(FOUR).forEach((x, i) => world.createCollider(RAPIER.ColliderDesc.cylinder(FOUR[i].length / 2, FOUR[i].radius).setTranslation(x, 0, size.deck - FOUR[i].radius), body));
    world.step();
    const pieces = cutUp(body), axis = new THREE.Vector3(), turn = new THREE.Quaternion(), feet = new THREE.Vector3();
    let fastest = 0;
    for (let t = 0; t < seconds; t += dt) {
      const r = body.rotation(), p = body.translation(), m = body.mass();
      turn.set(r.x, r.y, r.z, r.w);
      axis.set(0, 1, 0).applyQuaternion(turn);
      feet.set(0, 0, size.deck).applyQuaternion(turn).add(new THREE.Vector3(p.x, p.y, p.z));
      body.applyImpulseAtPoint({ x: 0, y: -RAFT.rider * 20 * dt, z: 0 }, feet, true);
      if (want) {
        const push = poling(axis, want[0], want[1], t / RAFT.stroke, false), w = body.angvel();
        body.applyImpulse({ x: push.x * m * dt, y: 0, z: push.z * m * dt }, true);
        body.setAngvel({ x: w.x, y: w.y + (push.turn - w.y) * Math.min(1, dt * 14), z: w.z }, true);
      }
      floatStep(body, pieces, AGAINST_WATER.raft, 20, dt, () => ({ surface: 0, vx: flow, vz: 0 }));
      world.step();
      const v = body.linvel();
      fastest = Math.max(fastest, Math.hypot(v.x, v.z));
    }
    const p = body.translation(), v = body.linvel(), r = body.rotation();
    return { p, v, axis: new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)), up: new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).y, deck: p.y + size.deck, fastest };
  };
  it('carries somebody level and with dry feet', () => {
    const { deck, up } = afloat(10, null);
    expect(deck).toBeGreaterThan(0.06);
    expect(deck).toBeLessThan(0.25);
    expect(up).toBeGreaterThan(0.995);
  });
  it('drifts with the river', () => {
    const { v } = afloat(12, null, 0.8);
    expect(v.x).toBeGreaterThan(0.6);
  });
  it('is held by its pole in the current, and swings round behind it', () => {
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), dt = 1 / 60, size = sizeOf(FOUR), [cx, cy] = cornerOf(size);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setRotation(wayOf(new THREE.Vector3(0, 0, 1))).setLinearDamping(0.1).setAngularDamping(0.6).setUserData({ type: 'raft', id: 'r' }));
    across(FOUR).forEach((x, i) => world.createCollider(RAPIER.ColliderDesc.cylinder(FOUR[i].length / 2, FOUR[i].radius).setTranslation(x, 0, 0), body));
    world.step();
    const pieces = cutUp(body), corner = () => { const p = body.translation(), q = body.rotation(); return new THREE.Vector3(cx, cy, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).add(p); };
    const stake = corner();
    let worst = 0;
    for (let t = 0; t < 40; t += dt) {
      const at = corner(), v = body.velocityAtPoint(at), pull = heldBy(stake.x - at.x, stake.z - at.z, v.x, v.z), m = body.mass() * dt * 0.5;
      worst = Math.max(worst, Math.hypot(stake.x - at.x, stake.z - at.z));
      body.applyImpulseAtPoint({ x: pull.x * m, y: 0, z: pull.z * m }, at, true);
      floatStep(body, pieces, AGAINST_WATER.raft, 20, dt, () => ({ surface: 0, vx: 0.8, vz: 0 }));
      world.step();
    }
    expect(worst).toBeLessThan(0.6);
    const v = body.linvel(), q = body.rotation();
    expect(Math.hypot(v.x, v.z)).toBeLessThan(0.1);
    expect(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).x)).toBeGreaterThan(0.8);
  });
  it('is poled about as fast as one walks, and turns to where one wants to go', () => {
    const ahead = afloat(12, [0, 1]);
    expect(ahead.p.z).toBeGreaterThan(14);
    expect(ahead.fastest).toBeLessThan(5);
    const turned = afloat(14, [1, 0.05]);
    expect(Math.abs(turned.axis.x)).toBeGreaterThan(0.95);
    expect(turned.p.x).toBeGreaterThan(8);
    expect(turned.up).toBeGreaterThan(0.98);
  });
});
