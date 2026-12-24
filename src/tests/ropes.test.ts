import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ItemType, type CustomTool } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { ropes, ropesKey, useRopeHands, type Around } from '@features/rope/ropes';

const kept = new Map<string, string>();
vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true });

/** Level ground at 0, and from x = 6 on a terrace 5 m higher. */
const around = (over: Partial<Around> = {}): Around => ({
  density: (x, y) => THREE.MathUtils.clamp(0.5 + Math.min(Math.max(0 - y, Math.min(5 - y, x - 6)), 2) * 0.5, 0, 1),
  soft: () => false, loose: () => false, upright: () => false, strike: () => null, knows: () => true, ...over,
});
const hook: CustomTool = { id: 'tool_hook', baseType: ItemType.STICK, attachments: { side_left: ItemType.SHARD, tail: ItemType.ROPE } } as CustomTool;
const eye = new THREE.Vector3(0, 1.7, 0);
const pass = (seconds: number, until?: () => boolean) => { for (let t = 0; t < seconds && !until?.(); t += 1 / 60) ropes.step(1 / 60, false); };
const inPack = () => Object.keys(useInventoryStore.getState().customTools);
const up = new THREE.Vector3(7, 6, 0).normalize();

/** Stands at the foot of the face with the hook, throws it and waits for it to lie. */
const throwIt = (dir = up) => { ropes.throw(hook, eye.clone(), dir); pass(8, () => ropes.all[0]?.state === 'lying'); return ropes.all[0]; };

let release = () => {};
beforeEach(() => {
  release();
  kept.clear();
  for (const id of inPack()) useInventoryStore.getState().removeCustomTool(id);
  release = ropes.bind(1, 'DEFAULT');
  ropes.around = around();
  ropes.body.set(0, 0.95, 0);
  ropes.hand.set(0.1, 1.4, 0);
  useInventoryStore.getState().addCustomTool(hook);
});

describe('a hook and its rope', () => {
  it('goes over the edge, is pulled tight against it and holds', () => {
    const r = throwIt();
    expect(inPack()).toEqual([]);
    expect(r.state).toBe('lying');
    expect(r.at.x).toBeGreaterThan(6);
    expect(r.at.y).toBeGreaterThan(4.5);
    expect(useRopeHands.getState().hands).toBe('thrown');
    expect(ropes.use(eye, up)).toBe(true);
    pass(6, () => r.state === 'held');
    expect(r.state).toBe('held');
    expect(r.hold).toBe('edge');
    expect(ropes.climber.line).not.toBeNull();
    expect(useRopeHands.getState().hands).toBe('gripped');
  });

  it('slides off sand and comes back to the pack', () => {
    ropes.around = around({ loose: () => true });
    throwIt();
    ropes.use(eye, up);
    pass(9, () => ropes.all.length === 0);
    expect(ropes.all.length).toBe(0);
    expect(inPack()).toEqual([hook.id]);
  });

  it('stays where it was left, over a reload too, and is taken hold of again', () => {
    const r = throwIt();
    ropes.use(eye, up);
    pass(6, () => r.state === 'held');
    ropes.use(eye, up);
    expect(ropes.climber.line).toBeNull();
    pass(10);
    const at = r.at.clone();
    release();
    expect(kept.get(ropesKey(1, 'DEFAULT'))).toContain(hook.id);
    release = ropes.bind(1, 'DEFAULT');
    pass(8);
    const again = ropes.all[0];
    expect(again.state).toBe('held');
    expect(again.at.distanceTo(at)).toBeLessThan(0.01);
    expect(inPack()).toEqual([]);
    // Looked at from the foot, where it hangs.
    const near = again.body.at.reduce((a, b) => (Math.abs(b.y - 1.2) < Math.abs(a.y - 1.2) ? b : a));
    ropes.body.set(near.x - 1, 0.95, near.z);
    const from = new THREE.Vector3(near.x - 1, 1.6, near.z);
    expect(ropes.use(from, near.clone().sub(from).normalize())).toBe(true);
    expect(ropes.climber.line).not.toBeNull();
  });

  it('falls when what it holds on to is dug away, and lies there to be picked up', () => {
    const r = throwIt();
    ropes.use(eye, up);
    pass(6, () => r.state === 'held');
    ropes.around = around({ density: (_x, y) => THREE.MathUtils.clamp(0.5 - y * 0.5, 0, 1) });
    pass(9, () => r.state === 'loose');
    expect(r.state).toBe('loose');
    expect(r.at.y).toBeLessThan(0.5);
    expect(ropes.climber.line).toBeNull();
    ropes.takeBack(r);
    pass(6, () => ropes.all.length === 0);
    expect(inPack()).toEqual([hook.id]);
  });

  it('is in the pack again after a reload when it was not holding', () => {
    throwIt();
    release();
    release = ropes.bind(1, 'DEFAULT');
    expect(ropes.all.length).toBe(0);
    pass(0.1);
    expect(inPack()).toEqual([hook.id]);
  });
});
