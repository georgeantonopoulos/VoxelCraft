import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ConvexHullCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { lastStood, playerState } from '@core/player/PlayerState';
import { placesInSight } from '@features/grove/FieldNotes';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { useGroveStore } from '@/state/GroveStore';
import { SavedList } from '@/state/savedList';
import { worldObjectsKey, type SavedWorldObjects } from '@/state/worldObjectsPersistence';
import { GEN_VERSION } from '@/constants';
import { terrainRuntime } from '../logic/TerrainRuntime';
import { useLogStore } from '@/state/LogStore';
import { WorldType } from '../logic/BiomeManager';
import type { StoneRingsMessage, StoneRingsReply } from '../workers/stoneRings.worker';
import { RING, ringMood, stonesKey, type Stone, type StoneRing } from '../logic/stoneRings';
import { swardWear } from '../logic/swardWear';
import { Finds, ringsNear } from '@features/grove/FindsLying';
import type { StoneDetail } from '../logic/stoneShape';
import { allShaped, keepShape, STONE_SHAPES, standingStoneGeometry, standingStoneHull, standingStoneMaterial } from './standingStone';

/** Rings are seen from as far as the far land goes. */
const SEEN = 2000;
/** Full detail nearer than this; solid nearer than that. */
const NEAR = 55, SOLID = 60;
/** Nothing stands where somebody has built, or has left a fire, a torch or a plant. */
const CLEAR_OF_BUILDS = 3.5, CLEAR_OF_THINGS = 1.8;
const MOST = 160;
/** Frames the world gets to bring back what was built before anything is stood in it. */
const SETTLE = 30;
/** Seconds between looks at the ground under the stones, and how far it may sink before they follow. */
const LOOK = 0.5, UNDERMINED = 0.5;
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
 * What a world has settled about a ring: which stones make way for what stood there before the ring was first found, and
 * how far others have sunk since. Kept, because a wall set against a stone later on must not make the stone disappear at
 * the next visit. It holds for one version of the land (`gen`): on another the rings stand elsewhere.
 */
interface Settled { id: string; gen: number; gone: number[]; /** Stone number, and the height it went down to. */ down: [number, number][] }
const settled = new SavedList<Settled>(stonesKey, (s) => (
  typeof s.id === 'string' && s.gen === GEN_VERSION && Array.isArray(s.gone) ? { id: s.id, gen: s.gen, gone: s.gone, down: Array.isArray(s.down) ? s.down : [] } : null), 4000);
const settle = (id: string, change: Partial<Settled>): void => settled.set(settled.all.map((s) => (s.id === id ? { ...s, ...change } : s)));

/** The ring as this world has it. */
const asSettled = (ring: StoneRing, seed: number | undefined, worldType: string): StoneRing => {
  let known = settled.all.find((s) => s.id === ring.id);
  if (!known) {
    known = { id: ring.id, gen: GEN_VERSION, gone: inTheWay(ring, seed, worldType), down: [] };
    settled.set([...settled.all, known]);
  }
  const { gone, down } = known;
  return { ...ring, stones: ring.stones.filter((s) => !gone.includes(s.n)).map((s) => ({ ...s, y: down.find(([n]) => n === s.n)?.[1] ?? s.y })) };
};

const inTheWay = (ring: StoneRing, seed: number | undefined, worldType: string): number[] => {
  const taken: { x: number; z: number; clear: number }[] = [];
  for (const l of Object.values(useLogStore.getState().logs)) if (l.state === 'placed') taken.push({ x: l.position[0], z: l.position[2], clear: CLEAR_OF_BUILDS });
  // Fires, torches and plants are only set up once play begins, later than this: read as they were saved.
  try {
    const saved = seed === undefined ? null : (JSON.parse(window.localStorage.getItem(worldObjectsKey(worldType, seed)) ?? 'null') as SavedWorldObjects | null);
    for (const [x, , z] of [...(saved?.items ?? []).map((i) => i.position), ...(saved?.entities ?? []).map((e) => e.p)]) taken.push({ x, z, clear: CLEAR_OF_THINGS });
  } catch { /* nothing readable was left there */ }
  return ring.stones.filter((s) => taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < t.clear)).map((s) => s.n);
};

/** Whether the player is in the stone, or was lifted onto it from inside. */
const holdsPlayer = (s: Stone): boolean => {
  const p = new THREE.Vector3(playerState.x, playerState.y, playerState.z).applyMatrix4(poseOf(s).invert());
  return Math.abs(p.x) < 0.36 && Math.abs(p.z) < 0.24 && p.y > -0.1 && p.y < 1.5;
};

/** The rings of standing stones round the player (`stoneRings.ts` says where): two levels of detail, and solid close by. */
export const StoneRings: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const near = useRef<(THREE.InstancedMesh | null)[]>([]), far = useRef<(THREE.InstancedMesh | null)[]>([]);
  const material = useMemo(() => standingStoneMaterial(), []);
  const [solid, setSolid] = useState<StoneRing[]>([]);
  const [shaped, setShaped] = useState(allShaped);
  const work = useMemo(() => ({
    found: new Map<string, StoneRing | null>(), looking: false, ask: null as ((x: number, z: number) => void) | null,
    /** Steps the player had taken when this world began, and whether they have stood in it since. */
    steps: lastStood.steps, stood: false,
    /** Rings never found before this visit. */
    unknown: new Set<string>(),
    drawnAt: new THREE.Vector3(Infinity, 0, 0), fresh: true, solid: '',
    /** Where the search ended with nothing left to look for. */
    done: '', frames: 0, look: 0, close: [] as StoneRing[], falling: new Map<Stone, { to: number; v: number; ring: string }>(),
  }), [seed, worldType]);

  useEffect(() => (seed === undefined ? undefined : settled.bind(seed, worldType)), [seed, worldType]);
  useEffect(() => {
    if (worldType === WorldType.SKY_ISLANDS) return;
    const worker = new Worker(new URL('../workers/stoneRings.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: StoneRingsMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType: worldType as WorldType } });
    if (!allShaped()) send({ type: 'SHAPES' });
    worker.onmessage = ({ data }: MessageEvent<StoneRingsReply>) => {
      if ('made' in data) {
        keepShape(data.made);
        if (allShaped()) { setShaped(true); work.fresh = true; }
        return;
      }
      const { x, z, ring, error } = data;
      if (error) console.error('[StoneRings]', error);
      if (ring && !settled.all.some((s) => s.id === ring.id)) work.unknown.add(ring.id);
      work.found.set(`${x},${z}`, ring && asSettled(ring, seed, worldType));
      work.looking = false;
      if (ring) work.fresh = true;
    };
    work.ask = (x, z) => { work.looking = true; send({ type: 'LOOK', payload: { x, z } }); };
    return () => { worker.terminate(); work.ask = null; work.looking = false; };
  }, [work, seed, worldType]);
  // For the field notes: the stone one looks at most nearly, just before its face, or the place one stands in.
  useEffect(() => {
    const to = new THREE.Vector3();
    placesInSight.from.set('stones', (eye, dir) => work.close.filter((r) => r.stones.length > 0).map((r) => {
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
    }));
    ringsNear.all = () => work.close;
    return () => { placesInSight.from.delete('stones'); ringsNear.all = () => []; };
  }, [work]);

  useEffect(() => {
    const w = window as unknown as { __stoneRings?: unknown };
    w.__stoneRings = { found: () => [...work.found.values()].filter(Boolean) };
    return () => { delete w.__stoneRings; };
  }, [work]);

  useFrame(({ camera }, delta) => {
    if (worldType === WorldType.SKY_ISLANDS || useGroveStore.getState().seed !== seed || !shaped || ++work.frames < SETTLE) return;
    const eye = camera.position, reach = Math.ceil(SEEN / RING.cell);
    const cx = Math.floor(eye.x / RING.cell), cz = Math.floor(eye.z / RING.cell);

    // Look for the next one, nearest square first.
    if (work.ask && !work.looking && work.done !== `${cx},${cz}`) {
      let least = Infinity, at: [number, number] | null = null;
      for (let z = cz - reach; z <= cz + reach; z++) for (let x = cx - reach; x <= cx + reach; x++) {
        const d = Math.hypot((x + 0.5) * RING.cell - eye.x, (z + 0.5) * RING.cell - eye.z);
        if (d < least && d < SEEN + RING.cell / 2 && !work.found.has(`${x},${z}`)) { least = d; at = [x, z]; }
      }
      if (at) work.ask(...at);
      else work.done = `${cx},${cz}`;
    }

    // Continued from a place where a stone stands now: that stone makes way. Not in a ring known before: they may have climbed it.
    if (!work.stood && lastStood.steps > work.steps && work.close.length > 0) {
      work.stood = true;
      for (const r of work.close.filter((c) => work.unknown.has(c.id))) {
        const s = r.stones.find(holdsPlayer), known = settled.all.find((k) => k.id === r.id);
        if (!s || !known) continue;
        settle(r.id, { gone: [...known.gone, s.n] });
        r.stones = r.stones.filter((o) => o !== s);
        work.fresh = true; work.solid = '';
      }
    }

    // The ground under them: worn bare at the foot; and one that is dug away under takes the stone down with it.
    work.look -= delta;
    if (work.look <= 0) {
      work.look = LOOK;
      for (const r of work.close) for (const s of r.stones) {
        if (swardWear.at(s.x, s.z).eaten < WORN - 0.1) swardWear.graze(s.x, s.z, s.tall * (s.fallen ? 0.42 : 0.3), WORN);
        // Asked of the land itself: a ray starting in earth set down here would meet the roof of the next cave.
        if (work.falling.has(s) || terrainRuntime.isSolidAtWorld(s.x, s.y - UNDERMINED, s.z) !== false) continue;
        let to = s.y - UNDERMINED;
        while (to > s.y - 30 && terrainRuntime.isSolidAtWorld(s.x, to, s.z) === false) to -= 0.1;
        if (terrainRuntime.isSolidAtWorld(s.x, to, s.z)) work.falling.set(s, { to, v: 0, ring: r.id });
      }
    }
    for (const [s, f] of work.falling) {
      const dt = Math.min(delta, 0.05);
      f.v += 9.8 * dt;
      s.y = Math.max(f.to, s.y - f.v * dt);
      work.fresh = true;
      const body = bodies.get(s);
      if (body?.isValid()) { const at = poseOf(s).elements; body.setTranslation({ x: at[12], y: at[13], z: at[14] }, true); }
      if (s.y > f.to) continue;
      work.falling.delete(s);
      settle(f.ring, { down: [...(settled.all.find((k) => k.id === f.ring)?.down ?? []).filter(([n]) => n !== s.n), [s.n, +s.y.toFixed(2)]] });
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
    if (ids !== work.solid) { work.solid = ids; setSolid([...close]); }
  });

  return (
    <>
      {shaped && STONE_SHAPES.map((shape) => (
        <React.Fragment key={shape}>
          <instancedMesh ref={(m) => { near.current[shape] = m; }} args={[standingStoneGeometry(shape, 'near'), material, MOST]} count={0} visible={false} castShadow receiveShadow userData={{ cost: 'standing stones' }} />
          <instancedMesh ref={(m) => { far.current[shape] = m; }} args={[standingStoneGeometry(shape, 'far'), material, MOST]} count={0} visible={false} castShadow receiveShadow userData={{ cost: 'standing stones' }} />
        </React.Fragment>
      ))}
      <Finds />
      {solid.flatMap((r) => r.stones.map((s) => <SolidStone key={`${r.id} ${s.n}`} stone={s} />))}
    </>
  );
};

/** The bodies of the stones that are solid now, to move with one that goes down. */
const bodies = new Map<Stone, RapierRigidBody>();
const SolidStone: React.FC<{ stone: Stone }> = React.memo(({ stone }) => {
  const { position, quaternion, hull } = useMemo(() => {
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    poseOf(stone).decompose(position, quaternion, new THREE.Vector3());
    return { position, quaternion, hull: standingStoneHull(stone.shape, stone.tall) };
  }, [stone]);
  const body = useRef<RapierRigidBody>(null);
  useEffect(() => {
    if (body.current) bodies.set(stone, body.current);
    return () => { bodies.delete(stone); };
  }, [stone]);
  return (
    <RigidBody ref={body} type="fixed" colliders={false} position={position} quaternion={quaternion} userData={{ type: 'standing_stone' }}>
      <ConvexHullCollider args={[hull]} />
    </RigidBody>
  );
});
