import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { standsSolid } from '@core/physics/staticBodies';
import { lyingAt, type GroundAt } from '@features/grove/FindsLying';
import { inView } from '@features/grove/journal';
import type { Lying } from '@features/interaction/logic/pickup';
import { suitsAnimal } from '@features/creatures/wildlife/WildlifeManager';
import { playerState } from '@core/player/PlayerState';
import { swardWear } from '@features/terrain/logic/swardWear';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { useSettingsStore } from '@state/SettingsStore';
import { tellOnce } from './atHand';
import { wounds } from './resin';
import { ItemType } from '@/types';
import { STRIDE, brooks } from '@features/terrain/logic/brooks';
import { bedOfBrook } from '@features/terrain/logic/brookBed';
import { beachAt } from '@features/terrain/logic/beaches';
import { placesIn, taken, type ForagePlace, type LyingKind } from './forage';
import { FORAGE, MADE, isMade, oneOf } from './makings';
import { isSeed } from '@features/garden/garden';
import { SeedMesh } from '@features/garden/plantMeshes';
import { ConchMesh, ForageMesh } from './MadeMeshes';

/** Drawn a little larger than life, or nobody would ever see them. */
const SIZE: Record<LyingKind, number> = { resin: 1, feather: 1.45, shell: 1.5, antler: 1.2, mushroom: 1.3, tinstone: 1.9, [ItemType.CONCH]: 1.4, [ItemType.ACORN]: 1.35, [ItemType.CONE]: 1.3, [ItemType.POD]: 1.3, [ItemType.GUMNUT]: 1.4 };
/** Lifted off the ground: on its back a shell rocks on its curve. */
const LIFT: Record<LyingKind, number> = { resin: 0.01, feather: 0.012, shell: 0.0, antler: 0.0, mushroom: 0.0, tinstone: 0.0, [ItemType.CONCH]: 0.09, [ItemType.ACORN]: 0.012, [ItemType.CONE]: 0.01, [ItemType.POD]: 0.012, [ItemType.GUMNUT]: 0.012 };
/** On its side, the mouth half in the sand. */
const ON_ITS_SIDE = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 1.42)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5));
const nameOf = (k: LyingKind): string => (isMade(k) ? MADE[k] : FORAGE[k]).name.toLowerCase();

interface Lies { place: ForagePlace; at: Lying }
/** What lies near the player now; asked by the hand that takes it up. */
export const forageLying: { all: Lies[]; take: (key: string) => void; /** One more, where somebody has dug it up. */ lay: (kind: LyingKind, x: number, z: number) => void } = { all: [], take: () => {}, lay: () => {} };
export const forageAhead = (eye: THREE.Vector3, dir: THREE.Vector3, reach: number): { lies: Lies; t: number; off: number } | null => {
  let best: { lies: Lies; t: number; off: number } | null = null;
  const to = new THREE.Vector3();
  for (const lies of forageLying.all) {
    const t = to.copy(lies.at.position).sub(eye).dot(dir);
    if (t < 0 || t > reach) continue;
    const off = to.addScaledVector(dir, -t).length();
    if (off < Math.min(0.36, best?.off ?? 1)) best = { lies, t, off };
  }
  return best;
};

/** Seconds between looks; how far things are drawn; what is new does not appear nearer than this; how near the ground is felt again (m). */
const LOOK = 0.4, DRAWN = 30, UNSEEN = 20, FELT = 9;
const ABOVE = 6, BELOW = 9;

const seat = (p: ForagePlace, groundAt: GroundAt): Lying | null => {
  const at = lyingAt(p.x, p.z, p.turn, groundAt);
  if (!at) return null;
  at.position.y += LIFT[p.kind] - 0.012;
  if (p.over && p.kind !== 'antler') {
    // Fallen on its back.
    at.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
    at.position.y += p.kind === 'shell' ? 0.026 * SIZE.shell : 0.03;
  }
  if (p.kind === ItemType.CONCH) at.quaternion.multiply(ON_ITS_SIDE);
  at.scale.setScalar(SIZE[p.kind]);
  return at;
};

/** Where a brook leaves what is too heavy for it: in a hand's breadth of water along both its edges, never in the pools. */
const shallowsIn = (cx: number, cz: number): { x: number; z: number }[] => brooks.all.flatMap((b) => {
  const out: { x: number; z: number }[] = [], { calm, ledges, stones } = bedOfBrook(b), p = b.points, n = p.length / STRIDE;
  for (let i = 3; i < n - 3; i++) {
    const o = i * STRIDE, half = p[o + 2], dx = p[o + STRIDE] - p[o], dz = p[o + STRIDE + 1] - p[o + 1], long = Math.hypot(dx, dz);
    if (half < 0.4 || long < 0.1 || calm[i] > 0.5 || ledges.some((l) => i >= l.from - 2 && i <= l.lip + 3)) continue;
    for (const side of [-0.85, 0.85]) {
      const x = p[o] - (dz / long) * half * side, z = p[o + 1] + (dx / long) * half * side;
      if (Math.floor(x / CHUNK_SIZE_XZ) === cx && Math.floor(z / CHUNK_SIZE_XZ) === cz && !stones.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.1)) out.push({ x, z });
    }
  }
  return out;
});

/** Feathers, shells and antlers on the ground near the player. */
export const ForageLying: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const { world, rapier } = useRapier();
  useEffect(() => wounds.kept.bind(seed, worldType), [seed, worldType]);
  const [shown, setShown] = useState<Lies[]>([]);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const work = useRef({ wait: 0, drawn: '', laid: [] as ForagePlace[], chunks: new Map<string, { trees: Float32Array | undefined; brooks: number; version: number; at: number; places: ForagePlace[] }>(), seats: new Map<string, Lying>(), out: new Set<string>() });

  useEffect(() => taken.kept.bind(seed, worldType), [seed, worldType]);
  useEffect(() => {
    const w = work.current;
    forageLying.take = (key) => {
      taken.take(key, Date.now());
      w.out.delete(key); w.seats.delete(key); w.drawn = '';
      w.laid = w.laid.filter((p) => p.key !== key);
      forageLying.all = forageLying.all.filter((l) => l.place.key !== key);
      setShown(forageLying.all);
    };
    forageLying.lay = (kind, x, z) => { const key = `dug:${kind}:${Date.now().toString(36)}`; w.laid.push({ key, kind, x, z, turn: x * 7 + z, over: false }); w.out.add(key); };
    (window as unknown as { __forage?: unknown }).__forage = { lying: () => forageLying.all.map((l) => ({ kind: l.place.kind, key: l.place.key, x: l.at.position.x, y: l.at.position.y, z: l.at.position.z })), places: () => [...w.chunks.values()].flatMap((c) => c.places),
      /** Lay one down to look at or take up. */
      lay: (kind: LyingKind, x: number, z: number, turn = 0.6, over = false) => { const key = `laid:${kind}:${w.laid.length}`; w.laid.push({ key, kind, x, z, turn, over }); w.out.add(key); } };
    return () => { forageLying.all = []; forageLying.take = () => {}; forageLying.lay = () => {}; w.chunks.clear(); w.seats.clear(); w.out.clear(); };
  }, [seed, worldType]);

  useFrame(({ camera }, delta) => {
    const w = work.current;
    w.wait -= delta;
    if (w.wait > 0) return;
    w.wait = LOOK;
    const now = Date.now(), px = playerState.x, pz = playerState.z, ccx = Math.floor(px / CHUNK_SIZE_XZ), ccz = Math.floor(pz / CHUNK_SIZE_XZ);
    const here = new Set<string>();
    let looked = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cx = ccx + i, cz = ccz + j, key = `${cx},${cz}`, had = w.chunks.get(key), chunk = chunkDataManager.getChunk(key);
      if (!chunk) continue;
      here.add(key);
      const stale = !had || had.trees !== chunk.treePositions || had.version !== taken.kept.version || had.brooks !== brooks.version || now - had.at > 60000;
      if (!stale || looked || !standsSolid(key)) continue;
      // One chunk at a look: the ground is asked a few hundred times for each.
      looked = true;
      const places = placesIn(cx, cz, {
        trees: chunk.treePositions, height: TerrainService.getHeightAt,
        birds: (x, z) => suitsAnimal('bird', x, z), deer: (x, z) => suitsAnimal('deer', x, z), sea: (x, z) => beachAt(x, z).sea, shallows: shallowsIn(cx, cz),
      }, (k) => taken.times(k)).filter((p) => !taken.bare(p.key, now));
      // What somebody can see stays where it is, whatever has been learnt about the brook since.
      if (had) places.forEach((p, i) => {
        const was = had.places.find((o) => o.key === p.key);
        if (!was || (was.x === p.x && was.z === p.z)) return;
        if (w.out.has(p.key) && Math.hypot(was.x - px, was.z - pz) < DRAWN) places[i] = was; else { w.out.delete(p.key); w.seats.delete(p.key); }
      });
      for (const p of places) if (!had || w.out.has(p.key) || Math.hypot(p.x - px, p.z - pz) > UNSEEN) w.out.add(p.key);
      w.chunks.set(key, { trees: chunk.treePositions, brooks: brooks.version, version: taken.kept.version, at: now, places });
    }
    for (const key of w.chunks.keys()) if (!here.has(key)) { for (const p of w.chunks.get(key)!.places) { w.out.delete(p.key); w.seats.delete(p.key); } w.chunks.delete(key); }

    const lying: Lies[] = [];
    for (const { places } of [...w.chunks.values(), { places: w.laid }]) for (const place of places) {
      const away = Math.hypot(place.x - px, place.z - pz);
      if (!w.out.has(place.key) || away > DRAWN) continue;
      let at = w.seats.get(place.key);
      if (!at || away < FELT) {
        const y = TerrainService.getHeightAt(place.x, place.z);
        const fresh = seat(place, (x, z) => {
          const hit = world.castRay(new rapier.Ray({ x, y: y + ABOVE, z }, { x: 0, y: -1, z: 0 }), ABOVE + BELOW, true, undefined, undefined, undefined, undefined,
            (c) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
          return hit && y + ABOVE - hit.timeOfImpact;
        });
        if (fresh) w.seats.set(place.key, at = fresh);
      }
      if (!at) continue;
      lying.push({ place, at });
      // The grass lies flat under it.
      if (place.kind !== 'shell' && place.kind !== ItemType.CONCH && swardWear.at(place.x, place.z).eaten < 0.6) swardWear.graze(place.x, place.z, place.kind === 'antler' ? 0.6 : 0.35, 1);
    }
    forageLying.all = lying;
    const drawn = lying.map((l) => `${l.place.key}${l.at.position.y.toFixed(2)}`).join();
    if (drawn !== w.drawn) { w.drawn = drawn; setShown(lying); }
    if (taken.kept.all.some((k) => !k.key.startsWith('berries:'))) return;
    camera.getWorldDirection(dir);
    const seen = lying.find((l) => inView(camera.position, dir, l.at.position, 4, 0.93));
    if (seen) tellOnce('lies', `${oneOf(nameOf(seen.place.kind)).replace('a', 'A')} ${seen.place.kind === 'mushroom' ? 'grows' : 'lies'} here. ${useSettingsStore.getState().inputMode === 'touch' ? 'Gather' : 'Q'} takes it up`);
  });

  return <>{shown.map((l) => <group key={l.place.key} position={l.at.position} quaternion={l.at.quaternion}>{l.place.kind === ItemType.CONCH ? <group scale={SIZE[ItemType.CONCH]}><ConchMesh /></group> : isSeed(l.place.kind) ? <SeedMesh item={l.place.kind} scale={SIZE[l.place.kind]} /> : <ForageMesh kind={l.place.kind} scale={SIZE[l.place.kind]} />}</group>)}</>;
};
