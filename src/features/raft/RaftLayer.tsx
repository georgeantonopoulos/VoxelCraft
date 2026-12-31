import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame } from '@react-three/fiber';
import { CylinderCollider, RigidBody, useBeforePhysicsStep, type RapierRigidBody } from '@react-three/rapier';
import { ITEM_DIMENSIONS } from '@core/items/ItemGeometry';
import { LogMesh } from '@features/building/components/PieceMeshes';
import { useLogStore } from '@/state/LogStore';
import { logBodies } from '@features/building/components/Log';
import { cordMaterial } from '@features/making/cord';
import { limb } from '@features/making/forageShapes';
import { Bough } from '@features/making/MadeMeshes';
import { tellOnce } from '@features/making/atHand';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { WATER_LEVEL } from '@/constants';
import { playerState } from '@core/player/PlayerState';
import { across, RAFT, sizeOf, type RaftLog } from './raft';
import { rafts, useRafts, type RaftOut } from './rafts';

const CORD = 0.0095, THICK = ITEM_DIMENSIONS.stick.radiusBottom;
const crossAt = (logs: readonly RaftLog[]): number => Math.min(...logs.map((l) => l.length)) / 2 - RAFT.cross;

/** The rope: round every log and over the pole across it, twice, crossing on top. */
const lashings = (logs: readonly RaftLog[]): THREE.BufferGeometry => {
  const { deck } = sizeOf(logs), end = crossAt(logs), top = deck + RAFT.pole * 2 + CORD * 0.6, parts: THREE.BufferGeometry[] = [];
  across(logs).forEach((x, i) => {
    const r = logs[i].radius + CORD * 0.7, z = deck - logs[i].radius;
    for (const y of [-end, end]) for (const s of [-1, 1]) {
      const line: THREE.Vector3[] = [];
      // Down one side and up the other, under the log; then slantwise over the pole.
      for (let k = 0; k <= 10; k++) {
        const a = THREE.MathUtils.degToRad(58 - (k / 10) * 296), over = k / 10;
        line.push(new THREE.Vector3(x + Math.cos(a) * r, y + s * (0.055 - over * 0.11), z + Math.sin(a) * r));
      }
      line.push(new THREE.Vector3(x - 0.05, y - s * 0.03, top - 0.012), new THREE.Vector3(x + 0.05, y + s * 0.03, top - 0.012 + (s > 0 ? CORD : 0)), line[0].clone());
      parts.push(limb(line, () => CORD, 64, 6, 0, r * 7));
    }
  });
  const all = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return all;
};

/** What a raft looks like, in its own frame (raft.ts). */
export const RaftMesh: React.FC<{ logs: readonly RaftLog[] }> = ({ logs }) => {
  const cord = useMemo(() => lashings(logs), [logs]);
  useEffect(() => () => cord.dispose(), [cord]);
  const { half, deck } = sizeOf(logs), end = crossAt(logs);
  return (
    <>
      {across(logs).map((x, i) => <group key={i} position={[x, 0, deck - logs[i].radius]}><LogMesh length={logs[i].length} radius={logs[i].radius} bark={logs[i].bark} seed={logs[i].look ?? 1.7 + i * 2.3} /></group>)}
      {[-end, end].map((y) => <group key={y} position={[0, y, deck + RAFT.pole]} rotation={[0, 0, Math.PI / 2]}><Bough length={half * 2 + 0.12} thick={RAFT.pole / THICK} /></group>)}
      <mesh geometry={cord} material={cordMaterial()} castShadow receiveShadow />
    </>
  );
};

const FOUR: RaftLog[] = Array.from({ length: RAFT.logs }, () => ({ length: 3, radius: 0.2, bark: '#5b4a38' }));
/** For its picture in the sketchbook. */
export const RaftSmall: React.FC = () => <group rotation={[-Math.PI / 2, 0, 0]}><RaftMesh logs={FOUR} /></group>;

const Y = new THREE.Vector3(0, 1, 0);
/** The pole: on the deck, or in the hands and down to the bed beside the raft. */
const Pole: React.FC<{ raft: RaftOut }> = ({ raft }) => {
  const group = useRef<THREE.Group>(null);
  const top = useRef(new THREE.Vector3()), foot = useRef(new THREE.Vector3()), started = useRef(false), bed = useRef({ y: 0, in: 0 });
  const last = useRef(new THREE.Vector3());
  const s = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), hand: new THREE.Vector3(), way: new THREE.Vector3(), side: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  useFrame(({ camera }, delta) => {
    const g = group.current, o = raft.object;
    if (!g || !o) return;
    const dt = Math.min(delta, 0.1), { size } = raft, held = rafts.aboard === raft && rafts.since > 0.65 && rafts.idle < 1.6;
    const x = across(raft.logs)[2] ?? 0, z = size.deck + RAFT.pole * 2 + 0.03;
    if (held) {
      const e = camera.matrixWorld.elements, flat = Math.hypot(e[0], e[2]) || 1;
      s.side.set(e[0] / flat, 0, e[2] / flat);
      s.hand.copy(camera.position).addScaledVector(s.side, 0.44).add(s.way.set(s.side.z, 0, -s.side.x).multiplyScalar(0.42));
      s.hand.y -= 0.42;
      // Out over the side to the right of whoever stands there, wherever the raft ends that way.
      s.way.copy(s.side).applyQuaternion(s.q.copy(o.quaternion).invert());
      const out = Math.min((size.half + 0.1) / Math.max(1e-3, Math.abs(s.way.x)), (size.long / 2 + 0.1) / Math.max(1e-3, Math.abs(s.way.y)));
      s.b.copy(rafts.feet).addScaledVector(s.side, out);
      const p = rafts.phase % 1, pushing = p >= 0.15 && p <= 0.85, k = pushing ? (p - 0.15) / 0.7 : p < 0.15 ? 0 : 1 - (p - 0.85) / 0.15;
      if (rafts.wish.lengthSq() > 0.01) s.way.copy(rafts.wish).normalize(); else s.way.set(s.side.z, 0, -s.side.x);
      s.b.addScaledVector(s.way, 0.5 - k);
      if ((bed.current.in -= dt) < 0) { bed.current = { y: TerrainService.getHeightAt(s.b.x, s.b.z), in: 0.25 }; rafts.deep = WATER_LEVEL - bed.current.y > RAFT.reach - 0.6; }
      // From the hands past the side of the raft, and on down until it meets the bed or the hands are at its end.
      s.way.copy(s.b).sub(s.hand);
      const down = s.way.length(), slope = -s.way.y / down;
      s.way.divideScalar(down);
      const far = Math.min(RAFT.long - 0.45, Math.max(down + 0.25, (s.hand.y - bed.current.y) / Math.max(0.2, slope))) - (pushing ? 0 : 0.3 * Math.sin(Math.PI * (p < 0.15 ? 0.5 + p / 0.3 : (p - 0.85) / 0.3)));
      s.b.copy(s.hand).addScaledVector(s.way, far);
      s.a.copy(s.b).addScaledVector(s.way, -RAFT.long);
    } else if (raft.stake) {
      // Stuck in the bed, leaning a little, as deep as it goes.
      s.b.set(raft.stake.x, raft.stake.bed - 0.25, raft.stake.z);
      s.a.set(raft.stake.x + 0.38, raft.stake.bed + RAFT.long - 0.29, raft.stake.z + 0.24);
    } else {
      s.a.set(x, RAFT.long / 2, z).applyQuaternion(o.quaternion).add(o.position);
      s.b.set(x, -RAFT.long / 2, z).applyQuaternion(o.quaternion).add(o.position);
    }
    const ease = started.current ? 1 - Math.exp(-dt * (held ? 11 : 6)) : 1;
    started.current = true;
    // Carried with the raft, and eased from there: it would lag behind the deck it lies on.
    s.hand.copy(o.position).sub(last.current);
    if (last.current.lengthSq() > 0 && !raft.stake) { top.current.add(s.hand); foot.current.add(s.hand); }
    last.current.copy(o.position);
    top.current.lerp(s.a, ease); foot.current.lerp(s.b, ease);
    g.position.copy(top.current).add(foot.current).multiplyScalar(0.5);
    s.way.copy(top.current).sub(foot.current);
    if (s.way.lengthSq() > 1e-6) g.quaternion.setFromUnitVectors(Y, s.way.normalize());
  });
  return <group ref={group}><Bough length={RAFT.long} thick={0.024 / THICK} /></group>;
};

const Raft: React.FC<{ raft: RaftOut }> = ({ raft }) => {
  const body = useRef<RapierRigidBody>(null), object = useRef<THREE.Group>(null);
  useEffect(() => {
    raft.body = body.current;
    raft.object = object.current?.parent ?? null;
    return () => { raft.body = null; raft.object = null; };
  }, [raft]);
  return (
    <>
      <RigidBody ref={body} position={raft.position as [number, number, number]} quaternion={raft.rotation as [number, number, number, number]} colliders={false} userData={USER.get(raft.id) ?? named(raft.id)} linearDamping={0.1} angularDamping={0.6} friction={0.45} restitution={0.02}>
        {across(raft.logs).map((x, i) => <CylinderCollider key={i} args={[raft.logs[i].length / 2, raft.logs[i].radius]} position={[x, 0, raft.size.deck - raft.logs[i].radius]} />)}
        <group ref={object}><RaftMesh logs={raft.logs} /></group>
      </RigidBody>
      <Pole raft={raft} />
    </>
  );
};
const USER = new Map<string, { type: 'raft'; id: string }>();
const named = (id: string) => { const u = { type: 'raft' as const, id }; USER.set(id, u); return u; };

/** The rafts of the world; mounted after the Player. */
export const RaftLayer: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useRafts((s) => s.list);
  useEffect(() => rafts.bind(seed, worldType), [seed, worldType]);
  useBeforePhysicsStep((world) => rafts.push(world.timestep, -world.gravity.y));
  useEffect(() => {
    const timer = window.setInterval(() => {
      rafts.keep();
      if (rafts.all.length) return;
      // Somebody whose log has just been carried off by the river wonders what it is good for.
      for (const l of Object.values(useLogStore.getState().logs)) {
        const p = l.state === 'loose' && (l.kind ?? 'log') === 'log' && l.length >= RAFT.shortest ? logBodies.get(l.id) : undefined;
        if (!p?.isValid()) continue;
        const t = p.translation();
        if (t.y < WATER_LEVEL + 0.1 && Math.hypot(t.x - playerState.x, t.z - playerState.z) < 9 && TerrainService.getHeightAt(t.x, t.z) < WATER_LEVEL - 0.4) { tellOnce('raft', 'Logs float. Four of them side by side and a rope make a raft'); return; }
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);
  return <>{list.map((r) => <Raft key={r.id} raft={r} />)}</>;
};
