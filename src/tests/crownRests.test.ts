import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { getFelledTrunk } from '@features/flora/trees/felledTrunk';
import { crownTips, groundLost, groundUnder, pressCrown } from '@features/flora/logic/crownRests';

const UP = new THREE.Vector3(0, 1, 0);

/** A tree tips over a slope (rising across the way it falls) as `FallingTree` lets it, then lies as it will. */
const fell = (type: TreeType, variant: number, slope: number, crown = true, seconds = 9) => {
  const { leaves, pieces, cut } = getFelledTrunk(type, variant), world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  const lies = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), slope);
  const land = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setRotation(lies));
  world.createCollider(RAPIER.ColliderDesc.cuboid(80, 1, 80).setTranslation(0, -1, 0).setFriction(1), land);
  const h = cut.height, tips = crown ? crownTips(leaves, h).map((t) => t.setY(t.y - h)) : [];
  const tall = Math.max(2, ...pieces.map((p) => p.position.y - h + UP.clone().applyQuaternion(p.quaternion).y * p.length));
  const ground = (at: THREE.Vector3) => -at.z * Math.tan(slope), axis = new THREE.Vector3(0, 0, -1), hinge = new THREE.Vector3(cut.radius * 0.8, h, 0), q = new THREE.Quaternion(), p = new THREE.Vector3();
  let angle = 0.02, speed = 0.09;
  const low = (): number => { let n = Infinity; const v = new THREE.Vector3(); for (const l of pieces) for (const s of [0.4, 0.7, 1]) { v.copy(l.position).setY(l.position.y - h).addScaledVector(UP.clone().applyQuaternion(l.quaternion), l.length * s).applyQuaternion(q).add(p); n = Math.min(n, v.y - l.radius - ground(v)); } for (const t of tips) { v.copy(t).applyQuaternion(q).add(p); n = Math.min(n, v.y - ground(v)); } return n; };
  do { speed += ((18 / tall) * Math.sin(angle)) / 60; angle += speed / 60; q.setFromAxisAngle(axis, angle); p.set(0, h, 0).sub(hinge).applyQuaternion(q).add(hinge); } while (angle < 2 && (angle < 0.2 || low() > 0));
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(crown ? 0.05 : 0.5).setAngularDamping(crown ? 0.15 : 1.6).setCcdEnabled(true));
  for (const l of pieces) {
    const mid = l.position.clone().setY(l.position.y - h).addScaledVector(UP.clone().applyQuaternion(l.quaternion), l.length / 2);
    world.createCollider(RAPIER.ColliderDesc.cylinder(l.length / 2, l.radius).setTranslation(mid.x, mid.y, mid.z).setRotation(l.quaternion).setDensity(40).setFriction(1.4).setRestitution(0), body);
  }
  world.step();
  const w = axis.clone().multiplyScalar(speed * (crown ? 1 : 0.22)); body.setAngvel(w, true);
  body.setLinvel(w.clone().cross(new THREE.Vector3().copy(body.worldCom() as THREE.Vector3).sub(hinge)), true);
  let rolled = 0, net = 0, quiet = 0, first = p.clone(), up = 0;
  for (let i = 0; i < seconds * 60; i++) {
    pressCrown(body, tips, ground, 1 / 60, 20, i / 60); world.step();
    q.copy(body.rotation() as THREE.Quaternion);
    const spin = new THREE.Vector3().copy(body.angvel() as THREE.Vector3), along = UP.clone().applyQuaternion(q), r = spin.dot(along);
    rolled += Math.abs(r) / 60; net += r / 60; up = Math.max(up, body.worldCom().y);
    const v = body.linvel(); if (!body.isSleeping() && Math.hypot(v.x, v.y, v.z) + spin.length() > 0.12) quiet = (i + 1) / 60;
  }
  const at = body.translation(), out = { rolled: THREE.MathUtils.radToDeg(rolled), net: THREE.MathUtils.radToDeg(net), quiet, went: Math.hypot(at.x - first.x, at.z - first.z), high: body.worldCom().y - ground(new THREE.Vector3().copy(body.worldCom() as THREE.Vector3)) };
  world.free();
  return out;
};

describe('a felled tree comes to rest on its crown', () => {
  beforeAll(async () => { await RAPIER.init(); });
  const KINDS = [TreeType.OAK, TreeType.PINE, TreeType.GUM, TreeType.ACACIA, TreeType.JUNGLE, TreeType.PALM].filter((t) => t !== undefined);
  it('and does not roll away, on level ground or a slope', () => {
    for (const type of KINDS) for (const variant of [0, 1]) for (const slope of [0, 0.2, 0.35]) {
      const r = fell(type, variant, slope), name = `${TreeType[type]} ${variant} on ${slope}`;
      if (process.env.TABLE) { const b = fell(type, variant, slope, false), say = (o: typeof r) => `rolled ${o.rolled.toFixed(0)} (net ${o.net.toFixed(0)}) still ${o.quiet.toFixed(1)}s went ${o.went.toFixed(1)}m high ${o.high.toFixed(1)}`; console.log(`${name}: WAS ${say(b)} | NOW ${say(r)}`); continue; }
      expect(r.rolled, name).toBeLessThan(200); expect(r.went, name).toBeLessThan(2.5); expect(r.high, name).toBeLessThan(3);
      if (type === TreeType.OAK && slope < 0.3) { expect(r.rolled, name).toBeLessThan(75); }
    }
  });
});

describe('ground taken away under a tree that lies still', () => {
  const tips = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(3, 0, 0), new THREE.Vector3(0, 4, 0)];
  const turn = { x: 0, y: 0, z: 0, w: 1 }, spot = { x: 0, y: 0, z: 0 };
  const there = () => true;
  const flat = (v: THREE.Vector3) => (v.y < 0.5 ? 0.5 : null);
  it('counts only where an end lay on it', () => {
    const was = groundUnder(tips, flat, turn, spot);
    expect(was).toEqual([0.5, 0.5, null]);
    expect(groundLost(tips, was, flat, there, turn, spot)).toBe(false);
    expect(groundLost(tips, was, (v) => (v.x > 2 ? null : flat(v)), there, turn, spot)).toBe(true);
    expect(groundLost(tips, null, () => null, there, turn, spot)).toBe(false);
    // The player has walked off and the land there is not solid any more: nobody dug.
    expect(groundLost(tips, was, () => null, () => false, turn, spot)).toBe(false);
  });
});
