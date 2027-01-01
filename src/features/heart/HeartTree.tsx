import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ, GEN_VERSION } from '@/constants';
import { ItemType } from '@/types';
import { useGroveStore } from '@state/GroveStore';
import { useWorldStore } from '@state/WorldStore';
import { dugIn, leftIn } from '@state/openMouths';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { packAttributes } from '@core/render/packAttributes';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { createHeartMaterials } from '@features/flora/trees/treeMaterials';
import { swardWear } from '@features/terrain/logic/swardWear';
import type { WorldType } from '@features/terrain/logic/BiomeManager';
import { HOLLOWS_FOR_HEART } from '@features/grove/story';
import { placesInSight, tellInTurn } from '@features/grove/FieldNotes';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { CLIMB, heartHere, keptHeart, WAKING_TIMES } from './heart';
import type { HeartPlace } from './heartPlace';
import { strandAngle, VOICES, type HeartShape, type Leaves, type Wood } from './heartShape';
import type { HeartAsk, HeartReply } from './heart.worker';
import { HeartThread } from './HeartThread';

/** Drawn with all its twigs, solid, and listened to, within so many metres. */
const NEAR = 130, SOLID = 90, FOOT = 17;
/** Seconds between looks for a plant at its foot, and between two lines saying the same. */
const LOOK = 0.35, AGAIN = 25;
const ONE = new THREE.Matrix4();
const place = (mesh: THREE.InstancedMesh | null) => { mesh?.setMatrixAt(0, ONE); };
const sound = (volume: number, pitch: number) => window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'pickup_item', options: { volume, pitch } } }));

const attributes = (part: Wood | Leaves, more: Record<string, [Float32Array, number]>): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2));
  for (const [name, [array, size]] of Object.entries(more)) g.setAttribute(name, new THREE.BufferAttribute(array, size));
  g.setIndex(new THREE.BufferAttribute(part.indices, 1));
  g.computeBoundingSphere();
  return packAttributes(g);
};
const woodOf = (w: Wood) => {
  const n = w.positions.length;
  // The bark shader of the trees asks for the bough a point belongs to; here the picture lies along the wood already.
  const axis = new Float32Array(n);
  for (let i = 1; i < n; i += 3) axis[i] = 1;
  return attributes(w, { aBranchDepth: [w.depth, 1], aBranchAxis: [axis, 3], aBranchOrigin: [new Float32Array(n), 3], aBorn: [w.born, 4] });
};

/** How wide the bole is where one walks: nine tenths of its bark lies within. */
const boleOf = ({ bole: { positions: p } }: HeartShape): number => {
  const out: number[] = [], had = new Set<string>();
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] <= 0.2 || p[i + 1] >= 2) continue;
    // (A place where two ends of the bark meet is there several times.)
    const key = `${p[i]} ${p[i + 1]} ${p[i + 2]}`;
    if (!had.has(key)) { had.add(key); out.push(Math.hypot(p[i], p[i + 2])); }
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length * 0.9)] ?? 2;
};

/** Which way the light for each root comes from: the seven hollows woken first, each to the root that lies nearest its bearing going round. */
const bearings = (at: HeartPlace): number[] => {
  const { wokenAt, restoredHollows } = useGroveStore.getState(), turn = Math.PI * 2;
  const ways = Object.keys(restoredHollows).sort((a, b) => (wokenAt[a] ?? 0) - (wokenAt[b] ?? 0)).slice(0, VOICES).map((id) => { const [x, z] = id.split(',').map(Number); return (Math.atan2(z - at.z, x - at.x) + turn) % turn; }).sort((a, b) => a - b);
  if (ways.length < VOICES || !ways.every(Number.isFinite)) return Array.from({ length: VOICES }, (_, v) => strandAngle(v));
  const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  let best = 0, least = Infinity;
  for (let s = 0; s < VOICES; s++) { const sum = ways.reduce((t, _, v) => t + apart(ways[(v + s) % VOICES], strandAngle(v)), 0); if (sum < least) { least = sum; best = s; } }
  return ways.map((_, v) => ways[(v + best) % VOICES]);
};

/** The great dead tree of this land, and its waking (`docs/THE_KEEPERS_PATH.md`). */
export const HeartTree: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const [found, setFound] = useState<{ at: HeartPlace; shape: HeartShape } | null>(null);
  useEffect(() => {
    const unbind = seed === undefined ? null : keptHeart.bind(seed, worldType);
    const worker = new Worker(new URL('./heart.worker.ts', import.meta.url), { type: 'module' }), kept = keptHeart.all[0];
    worker.onmessage = ({ data }: MessageEvent<HeartReply>) => {
      worker.terminate();
      if (data.error) console.error('[HeartTree]', data.error);
      if (!data.place || !data.shape) return;
      if (seed !== undefined && !kept) { keptHeart.set([{ ...data.place, gen: GEN_VERSION }]); keptHeart.write(); }
      heartHere.at = data.place;
      heartHere.wood = { limbs: data.shape.limbs, bole: boleOf(data.shape) };
      setFound({ at: data.place, shape: data.shape });
    };
    const ask = (taken: HeartAsk['taken']) => worker.postMessage({ seed, worldType: worldType as WorldType, place: kept ? { x: kept.x, y: kept.y, z: kept.z } : null, taken } satisfies HeartAsk);
    let gone = false;
    if (kept || seed === undefined) ask([]);
    else {
      // Ground that was dug counts as the player's too.
      const left = leftIn(worldType, seed);
      dugIn(worldType, seed).then(
        (chunks) => { if (!gone) ask([...left, ...chunks.flatMap(([cx, cz]) => [8, 24].flatMap((dx) => [8, 24].map((dz) => ({ x: cx * CHUNK_SIZE_XZ + dx, z: cz * CHUNK_SIZE_XZ + dz }))))]); },
        (e) => console.warn('[HeartTree] what was dug cannot be read: looked for another time', e),
      );
    }
    return () => { gone = true; worker.terminate(); heartHere.at = heartHere.wood = null; setFound(null); unbind?.(); };
  }, [seed, worldType]);
  return found && <Standing {...found} seed={seed} />;
};

const Standing: React.FC<{ at: HeartPlace; shape: HeartShape; seed: number | undefined }> = ({ at, shape, seed }) => {
  const { rapier } = useRapier();
  const ours = useGroveStore((s) => s.seed === seed), lit = useGroveStore((s) => s.heart.lit);
  /** Woken in an earlier visit: the threads were done with then. */
  const asleepNoMore = useMemo(() => useGroveStore.getState().heart.woken > 0, [ours]);
  const near = useRef<THREE.InstancedMesh>(null), far = useRef<THREE.InstancedMesh>(null), leaves = useRef<THREE.InstancedMesh>(null), light = useRef<VirtualPointLight>(null);
  const [solid, setSolid] = useState(false);
  const shapes = useMemo(() => ({ near: woodOf(shape.near), far: woodOf(shape.far), leaves: attributes(shape.leaves, { aLeafRand: [shape.leaves.rand, 1], aLeafAo: [shape.leaves.ao, 1], aBorn: [shape.leaves.born, 4] }) }), [shape]);
  useEffect(() => () => Object.values(shapes).forEach((g) => g.dispose()), [shapes]);
  const uniforms = useMemo(() => ({ uGrowth: { value: 0 }, uGrowthLast: { value: 0 }, uReach: { value: shape.reach }, uLitA: { value: new THREE.Vector4(0, 0, 0, 0) }, uLitB: { value: new THREE.Vector4(0, 0, 0, 0) }, uShine: { value: 1 } }), [shape]);
  const mats = useMemo(() => createHeartMaterials(uniforms), [uniforms]);
  useEffect(() => () => { mats.wood.dispose(); mats.leaves.dispose(); }, [mats]);
  const work = useMemo(() => ({
    /** Of each root's light: 0 not given, up to 1 at the tip of its limb. */
    climbed: new Float32Array(VOICES), heads: Array.from({ length: VOICES }, () => ({ value: 0 })), known: false,
    grown: 0, gathered: 0, wait: 0, told: -Infinity, ways: null as number[] | null,
  }), [at]);

  useStaticBodies(solid ? function* (): Generator<StaticThing> {
    const { positions, indices } = shape.bole;
    yield {
      userData: { type: 'flora_tree' }, at: [at.x, at.y, at.z],
      shapes: [
        () => rapier.ColliderDesc.trimesh(positions, indices)!,
        ...shape.limbs.filter((l) => l[6] > 0.12).map(([ax, ay, az, bx, by, bz, r]) => () => {
          const d = new THREE.Vector3(bx - ax, by - ay, bz - az), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(l));
          return rapier.ColliderDesc.capsule(l / 2, r).setTranslation((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2).setRotation(q);
        }),
      ],
    };
  } : null, [solid, shape]);

  // For the field notes: the bole, a little before its bark.
  useEffect(() => {
    placesInSight.from.set('heart', (eye) => {
      const dx = eye.x - at.x, dz = eye.z - at.z, d = Math.hypot(dx, dz) || 1, { heart } = useGroveStore.getState(), close = d < 14, out = close ? Math.min(Math.max(0, d - 1.2), 8) : 8;
      return [{ page: 'heart', state: heart.woken ? 'awake' : heart.lit.length ? 'lit' : close ? 'close' : 'asleep', agent: makeAgent(at.x + (dx / d) * out, close ? eye.y - 0.4 : at.y + 4, at.z + (dz / d) * out, 0, () => 0.5) }];
    });
    return () => { placesInSight.from.delete('heart'); };
  }, [at]);

  useEffect(() => {
    const w = window as unknown as { __heart?: unknown }, store = useGroveStore;
    w.__heart = {
      at, state: () => ({ ...store.getState().heart, climbed: [...work.climbed], grown: work.grown, solid }),
      /** As if so many hollows were awake. */
      hollows: (n: number) => store.setState((s) => ({ progression: { ...s.progression, stats: { ...s.progression.stats, hollowsRestored: n } } })),
      light: (v: number) => store.getState().lightRoot(v),
      /** Straight to the end of whatever is under way. */
      skip: () => { store.getState().heart.lit.forEach((v) => { work.climbed[v] = 1; }); work.gathered = 99; if (store.getState().heart.woken) work.grown = 1; },
      root: (v: number) => [at.x + shape.roots[v * 3], at.y + shape.roots[v * 3 + 1], at.z + shape.roots[v * 3 + 2]],
    };
    return () => { delete w.__heart; };
  }, [at, shape, work, solid]);

  /** A plant lying at its foot goes to the root it lies by. */
  const listen = (now: number) => {
    const { heart, progression } = useGroveStore.getState();
    if (heart.woken || heart.lit.length >= VOICES) return;
    const say = (text: string) => { if (now - work.told > AGAIN) { work.told = now; tellInTurn(text); } };
    for (const e of useWorldStore.getState().getEntitiesNearby(new THREE.Vector3(at.x, at.y, at.z), FOOT + 4)) {
      if (e.type !== ItemType.FLORA) continue;
      const body = e.bodyRef?.current, p = body?.isValid?.() === false ? null : body?.translation() ?? e.position;
      if (!p || Math.hypot(p.x - at.x, p.z - at.z) > FOOT || Math.abs(p.y - at.y) > 5) continue;
      if (body) { const v = body.linvel(); if (v.x ** 2 + v.y ** 2 + v.z ** 2 > 0.5) continue; }
      if (progression.stats.hollowsRestored < HOLLOWS_FOR_HEART) { say('The light lies at its foot, and nothing stirs. It is listening for seven hollows.'); return; }
      let voice = 0, least = Infinity;
      const a = Math.atan2(p.z - at.z, p.x - at.x);
      for (let v = 0; v < VOICES; v++) { const r = Math.atan2(shape.roots[v * 3 + 2], shape.roots[v * 3]), d = Math.abs(Math.atan2(Math.sin(a - r), Math.cos(a - r))); if (d < least) { least = d; voice = v; } }
      if (heart.lit.includes(voice)) { say('This root has its light already. Go on round to a dark one.'); continue; }
      useWorldStore.getState().removeEntity(e.id);
      useGroveStore.getState().lightRoot(voice);
      sound(0.5, 0.55 + heart.lit.length * 0.05);
      return;
    }
  };

  useFrame(({ camera, clock }, delta) => {
    const dt = Math.min(delta, 0.1), { heart } = useGroveStore.getState();
    const d = Math.hypot(camera.position.x - at.x, camera.position.z - at.z);
    if (near.current && far.current) { near.current.visible = d < NEAR; far.current.visible = d >= NEAR; }
    if (d < SOLID !== solid && (d < SOLID || d > SOLID + 15)) setSolid(d < SOLID);
    if (!ours) return;
    if (!work.known) {
      // As it was left.
      work.known = true;
      heart.lit.forEach((v) => { work.climbed[v] = 1; });
      if (heart.woken) work.grown = 1;
    }
    let all = heart.lit.length >= VOICES;
    for (const v of heart.lit) {
      work.climbed[v] = Math.min(1, work.climbed[v] + dt / CLIMB.seconds);
      work.heads[v].value = Math.min(1, work.climbed[v] / CLIMB.arrives);
      const up = Math.max(0, (work.climbed[v] - CLIMB.arrives) / (1 - CLIMB.arrives));
      if (v < 4) uniforms.uLitA.value.setComponent(v, up); else uniforms.uLitB.value.setComponent(v - 4, up);
      if (work.climbed[v] < 1) all = false;
    }
    if (all && !heart.woken && (work.gathered += dt) > WAKING_TIMES.gather) {
      useGroveStore.getState().wakeHeart();
      window.dispatchEvent(new CustomEvent('vc-music-cue', { detail: { kind: 'heart' } }));
    }
    if (heart.woken) work.grown = Math.min(1, work.grown + dt / WAKING_TIMES.wakes);
    uniforms.uShine.value = THREE.MathUtils.lerp(0.13, 1, THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.12, 0.3));
    uniforms.uGrowthLast.value = uniforms.uGrowth.value;
    uniforms.uGrowth.value = work.grown;
    if (leaves.current) leaves.current.visible = work.grown > 0;
    if (light.current) light.current.intensity = heart.lit.length * 0.35 + (work.grown > 0 && work.grown < 1 ? 5 * Math.sin(work.grown * Math.PI) : 0) + work.grown * 1.2;
    work.wait -= dt;
    if (work.wait > 0 || d > 60) return;
    work.wait = LOOK;
    // Nothing grows under it while it sleeps.
    if (!heart.woken) for (let i = 0; i < 9; i++) {
      const a = i * 0.8, r = i ? 8 : 0, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      if (swardWear.at(x, z).eaten < 0.7) swardWear.graze(x, z, i ? 5.8 : 7, 0.85);
    }
    if (d < 32) listen(clock.elapsedTime);
  });

  const roots = useMemo(() => Array.from({ length: VOICES }, (_, v) => [shape.roots[v * 3], shape.roots[v * 3 + 1], shape.roots[v * 3 + 2]] as const), [shape]);
  if (lit.length > 0) work.ways ??= bearings(at);
  return (
    <group position={[at.x, at.y, at.z]}>
      {/* One instance each: the trees' shaders sway instances. */}
      <instancedMesh ref={(m) => { near.current = m; place(m); }} args={[shapes.near, mats.wood, 1]} renderOrder={DRAW_ORDER.wood} castShadow receiveShadow userData={{ cost: 'the Heart' }} />
      <instancedMesh ref={(m) => { far.current = m; place(m); }} args={[shapes.far, mats.wood, 1]} renderOrder={DRAW_ORDER.wood} visible={false} castShadow receiveShadow userData={{ cost: 'the Heart' }} />
      <instancedMesh ref={(m) => { leaves.current = m; place(m); }} args={[shapes.leaves, mats.leaves, 1]} renderOrder={DRAW_ORDER.leaves} visible={false} castShadow receiveShadow userData={{ cost: 'the Heart' }} />
      <PooledPointLight ref={light} position={[0, 7, 0]} color="#62e6d8" intensity={0} distance={34} decay={1.5} />
      {ours && !asleepNoMore && lit.map((v) => <HeartThread key={v} at={at} to={roots[v]} from={work.ways![v]} head={work.heads[v]} spent={uniforms.uGrowth} shine={uniforms.uShine} />)}
    </group>
  );
};
