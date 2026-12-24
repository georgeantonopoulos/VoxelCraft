import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ConvexHullCollider, RigidBody, useRapier } from '@react-three/rapier';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { standsSolid } from '@core/physics/staticBodies';
import { placesInSight } from '@features/grove/FieldNotes';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { useGroveStore } from '@/state/GroveStore';
import { SavedList } from '@/state/savedList';
import { CHUNK_SIZE_XZ } from '@/constants';
import { useLogStore } from '@/state/LogStore';
import { WorldType } from '../logic/BiomeManager';
import type { StoneRingsMessage, StoneRingsReply } from '../workers/stoneRings.worker';
import { RING, ringMood, stonesKey, type Stone, type StoneRing } from '../logic/stoneRings';
import { swardWear } from '../logic/swardWear';
import { STONE_SHAPES, standingStoneGeometry, standingStoneHull, standingStoneMaterial, type StoneDetail } from './standingStone';

/** Rings are seen from as far as the far land goes. */
const SEEN = 2000;
/** Full detail nearer than this; solid nearer than that. */
const NEAR = 55, SOLID = 60;
/** Nothing stands where somebody has built, or where the player is when it appears. */
const CLEAR_OF_BUILDS = 3.5, CLEAR_OF_PLAYER = 2;
const MOST = 160;
/** Frames the world gets to bring back what was built before anything is stood in it. */
const SETTLE = 30;
/** Seconds between looks at the ground under the stones, and how far it may sink before they follow. */
const LOOK = 0.5, UNDERMINED = 0.25;
/** How bare sheep, deer and weather keep the foot of a stone. */
const WORN = 0.85;

const UP = new THREE.Vector3(0, 1, 0);

/** Where a stone is drawn: sunk by its foot, leaning, or lying where it fell. */
export const poseOf = (s: Stone, out = new THREE.Matrix4()): THREE.Matrix4 => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(s.leanTo), 0, Math.sin(s.leanTo)), s.lean);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, s.yaw));
  const at = new THREE.Vector3(s.x, s.y, s.z);
  if (s.fallen) {
    q.setFromAxisAngle(UP, s.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - 0.09));
    at.sub(new THREE.Vector3(0, 0.45, 0).applyQuaternion(q).multiplyScalar(s.tall));
    at.y = s.y + s.tall * 0.02;
  }
  return out.compose(at, q, new THREE.Vector3(s.tall, s.tall, s.tall));
};

/**
 * Which stones of a ring make way for what was built there before the ring was
 * first found. Settled once and kept: a wall set against a stone later on must
 * not make the stone disappear at the next visit.
 */
const settled = new SavedList<{ id: string; gone: number[] }>(stonesKey, (s) => (typeof s.id === 'string' && Array.isArray(s.gone) ? { id: s.id, gone: s.gone } : null), 4000);
const freeOf = (ring: StoneRing, eye: THREE.Vector3): StoneRing => {
  let known = settled.all.find((s) => s.id === ring.id);
  if (!known) {
    known = { id: ring.id, gone: inTheWay(ring) };
    settled.set([...settled.all, known]);
  }
  const { gone } = known;
  return { ...ring, stones: ring.stones.filter((s, i) => !gone.includes(i) && Math.hypot(s.x - eye.x, s.z - eye.z) > CLEAR_OF_PLAYER) };
};
const inTheWay = (ring: StoneRing): number[] => {
  const logs = Object.values(useLogStore.getState().logs).filter((l) => l.state === 'placed' && Math.hypot(l.position[0] - ring.x, l.position[2] - ring.z) < ring.radius + 12);
  return ring.stones.flatMap((s, i) => (logs.some((l) => Math.hypot(l.position[0] - s.x, l.position[2] - s.z) < CLEAR_OF_BUILDS) ? [i] : []));
};

/** The rings of standing stones round the player (`stoneRings.ts` says where): two levels of detail, and solid close by. */
export const StoneRings: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const near = useRef<(THREE.InstancedMesh | null)[]>([]), far = useRef<(THREE.InstancedMesh | null)[]>([]);
  const material = useMemo(() => standingStoneMaterial(), []);
  const [solid, setSolid] = useState<StoneRing[]>([]);
  const { world, rapier } = useRapier();
  const work = useMemo(() => ({
    found: new Map<string, StoneRing | null>(), looking: false, ask: null as ((x: number, z: number) => void) | null,
    eye: new THREE.Vector3(),
    drawnAt: new THREE.Vector3(Infinity, 0, 0), fresh: true, solid: '',
    /** Where the search ended with nothing left to look for. */
    done: '', frames: 0, look: 0, close: [] as StoneRing[], falling: new Map<Stone, { to: number; v: number }>(),
  }), [seed, worldType]);

  useEffect(() => (seed === undefined ? undefined : settled.bind(seed, worldType)), [seed, worldType]);
  useEffect(() => {
    if (worldType === WorldType.SKY_ISLANDS) return;
    const worker = new Worker(new URL('../workers/stoneRings.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: StoneRingsMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType: worldType as WorldType } });
    worker.onmessage = ({ data: { x, z, ring, error } }: MessageEvent<StoneRingsReply>) => {
      if (error) console.error('[StoneRings]', error);
      work.found.set(`${x},${z}`, ring && freeOf(ring, work.eye));
      work.looking = false;
      if (ring) work.fresh = true;
    };
    work.ask = (x, z) => { work.looking = true; send({ type: 'LOOK', payload: { x, z } }); };
    return () => { worker.terminate(); work.ask = null; work.looking = false; };
  }, [work, seed, worldType]);
  // For the field notes: the stone one looks at most nearly, just before its face, or the place one stands in.
  useEffect(() => {
    const to = new THREE.Vector3();
    placesInSight.all = (eye, dir) => work.close.filter((r) => r.stones.length > 0).map((r) => {
      const inside = Math.hypot(eye.x - r.x, eye.z - r.z) < r.radius * 0.45, at = eye.clone();
      if (!inside) {
        let most = -2;
        for (const s of r.stones) {
          to.set(s.x, s.y + (s.fallen ? 0.4 : s.tall * 0.6), s.z).sub(eye);
          const far = to.length(), ahead = to.dot(dir) / far;
          if (ahead > most) { most = ahead; at.copy(eye).addScaledVector(to, Math.max(0, 1 - 1.2 / far)); }
        }
      }
      return { page: 'stones', state: ringMood(sharedUniforms.uSunDir.value.y, sharedUniforms.uRain.value, inside), agent: makeAgent(at.x, at.y, at.z, 0, () => 0.5) };
    });
    return () => { placesInSight.all = () => []; };
  }, [work]);

  useEffect(() => {
    const w = window as unknown as { __stoneRings?: unknown };
    w.__stoneRings = { found: () => [...work.found.values()].filter(Boolean) };
    return () => { delete w.__stoneRings; };
  }, [work]);

  useFrame(({ camera }, delta) => {
    if (worldType === WorldType.SKY_ISLANDS || useGroveStore.getState().seed !== seed || ++work.frames < SETTLE) return;
    const eye = camera.position, reach = Math.ceil(SEEN / RING.cell);
    const cx = Math.floor(eye.x / RING.cell), cz = Math.floor(eye.z / RING.cell);

    // Look for the next one, nearest square first.
    work.eye.copy(eye);
    if (work.ask && !work.looking && work.done !== `${cx},${cz}`) {
      let least = Infinity, at: [number, number] | null = null;
      for (let z = cz - reach; z <= cz + reach; z++) for (let x = cx - reach; x <= cx + reach; x++) {
        const d = Math.hypot((x + 0.5) * RING.cell - eye.x, (z + 0.5) * RING.cell - eye.z);
        if (d < least && d < SEEN + RING.cell / 2 && !work.found.has(`${x},${z}`)) { least = d; at = [x, z]; }
      }
      if (at) work.ask(...at);
      else work.done = `${cx},${cz}`;
    }

    // The ground under them: worn bare at the foot; and one that is dug away under takes the stone down with it.
    work.look -= delta;
    if (work.look <= 0) {
      work.look = LOOK;
      for (const r of work.close) for (const s of r.stones) {
        if (swardWear.at(s.x, s.z).eaten < WORN - 0.1) swardWear.graze(s.x, s.z, s.tall * (s.fallen ? 0.42 : 0.3), WORN);
        if (work.falling.has(s) || !standsSolid(`${Math.floor(s.x / CHUNK_SIZE_XZ)},${Math.floor(s.z / CHUNK_SIZE_XZ)}`)) continue;
        const from = s.y + 0.4, hit = world.castRay(new rapier.Ray({ x: s.x, y: from, z: s.z }, { x: 0, y: -1, z: 0 }), 30, true, undefined, undefined, undefined, undefined,
          (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
        if (hit && hit.timeOfImpact - 0.4 > UNDERMINED) work.falling.set(s, { to: from - hit.timeOfImpact, v: 0 });
      }
    }
    for (const [s, f] of work.falling) {
      const dt = Math.min(delta, 0.05);
      f.v += 9.8 * dt;
      s.y = Math.max(f.to, s.y - f.v * dt);
      work.fresh = true;
      if (s.y > f.to) continue;
      work.falling.delete(s);
      work.solid = ''; // a new body where it came to rest
    }

    if (!work.fresh && work.drawnAt.distanceToSquared(eye) < 36) return;
    work.fresh = false;
    work.drawnAt.copy(eye);
    const rings = [...work.found.values()].filter((r): r is StoneRing => !!r && Math.hypot(r.x - eye.x, r.z - eye.z) < SEEN);
    const m = new THREE.Matrix4();
    for (const [meshes, detail] of [[near.current, 'near'], [far.current, 'far']] as [(THREE.InstancedMesh | null)[], StoneDetail][]) {
      STONE_SHAPES.forEach((shape) => {
        const mesh = meshes[shape];
        if (!mesh) return;
        let n = 0;
        for (const r of rings) {
          if ((Math.hypot(r.x - eye.x, r.z - eye.z) < NEAR) !== (detail === 'near')) continue;
          for (const s of r.stones) if (s.shape === shape && n < MOST) mesh.setMatrixAt(n++, poseOf(s, m));
        }
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (n > 0) mesh.computeBoundingSphere();
      });
    }
    const close = work.close = rings.filter((r) => Math.hypot(r.x - eye.x, r.z - eye.z) < SOLID), ids = close.map((r) => r.id).join(' ');
    if (ids !== work.solid) { work.solid = ids; setSolid(close); }
  });

  return (
    <>
      {STONE_SHAPES.map((shape) => (
        <React.Fragment key={shape}>
          <instancedMesh ref={(m) => { near.current[shape] = m; }} args={[standingStoneGeometry(shape, 'near'), material, MOST]} count={0} visible={false} castShadow receiveShadow userData={{ cost: 'standing stones' }} />
          <instancedMesh ref={(m) => { far.current[shape] = m; }} args={[standingStoneGeometry(shape, 'far'), material, MOST]} count={0} visible={false} castShadow receiveShadow userData={{ cost: 'standing stones' }} />
        </React.Fragment>
      ))}
      {solid.flatMap((r) => r.stones.map((s, i) => <SolidStone key={`${r.id} ${i} ${s.x} ${s.y}`} stone={s} />))}
    </>
  );
};

const SolidStone: React.FC<{ stone: Stone }> = React.memo(({ stone }) => {
  const { position, quaternion, hull } = useMemo(() => {
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    poseOf(stone).decompose(position, quaternion, new THREE.Vector3());
    return { position, quaternion, hull: standingStoneHull(stone.shape, stone.tall) };
  }, [stone]);
  return (
    <RigidBody type="fixed" colliders={false} position={position} quaternion={quaternion} userData={{ type: 'standing_stone' }}>
      <ConvexHullCollider args={[hull]} />
    </RigidBody>
  );
});
