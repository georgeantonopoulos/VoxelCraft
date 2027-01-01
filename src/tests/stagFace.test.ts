import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { CreatureBody } from '@features/creatures/body/creatureBody';
import { readCreature } from '@features/creatures/body/creatureFile';
import { Pose } from '@features/creatures/body/pose';
import { SPECIES } from '@features/creatures/body/species';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';

vi.mock('@core/render/materials', () => ({ litMaterial: () => new THREE.MeshBasicMaterial() }));

const bytes = readFileSync(new URL('../assets/creatures/stag.bin', import.meta.url));
const file = readCreature(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);

it('closes and opens the lids, breathes and sniffs without losing the previous expression', () => {
  const agent = makeAgent(0, 0, 0, 0, () => 0.4);
  const pose = new Pose(file);
  let blink = 0, flare = 0, open = 0, previous = 0;
  for (let frame = 0; frame < 600; frame++) {
    SPECIES.stag.move(pose, { agent, state: 'alert', speed: 0, time: frame / 60, dt: 1 / 60, watch: { distance: 2, angle: 0, up: 0 } });
    const [lid, nose, last] = pose.face!;
    expect(last).toBe(frame === 0 ? lid : previous);
    previous = lid;
    if (lid === 0) open++;
    blink = Math.max(blink, lid);
    flare = Math.max(flare, nose);
  }
  expect(blink).toBe(1);
  expect(open).toBeGreaterThan(500);
  expect(flare).toBeGreaterThan(0.6);
});

it('fits eight WebGPU buffers and keeps each stag’s coat in step with its face after sorting', () => {
  const body = new CreatureBody(file, new THREE.Texture(), 2, {}, SPECIES.stag.look);
  const near = new Pose(file), far = new Pose(file);
  near.face = new Float32Array([1, 0, 0, 0]);
  far.face = new Float32Array([0, 1, 0, 0]);
  const stand = { x: 0, y: 0, z: 0, yaw: 0, size: 1 };
  body.add(far, stand, 6, 0.2);
  body.add(near, stand, 2, 0.8);
  body.end();
  const g = body.mesh.geometry as THREE.InstancedBufferGeometry;
  const buffers = Object.values(g.attributes).map(a => 'data' in a ? a.data : a);
  expect(new Set(buffers).size).toBeLessThanOrEqual(8);
  expect(g.getAttribute('position').array).not.toBe(file.arrays.position.data);
  const motion = g.getAttribute('aMotion');
  let maxLift = 0;
  for (let i = 0; i < motion.count; i++) maxLift = Math.max(maxLift, motion.getW(i));
  expect(maxLift).toBeGreaterThan(0.004);
  for (let i = 0; i < g.instanceCount; i++) {
    expect(g.getAttribute('aFace').getY(i)).toBe(g.getAttribute('aOne').getX(i));
  }
  body.dispose();
});
