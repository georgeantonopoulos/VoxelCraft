import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { groundFrame, type Lying } from '@features/interaction/logic/pickup';
import type { StoneRing } from '@features/terrain/logic/stoneRings';
import { swardWear } from '@features/terrain/logic/swardWear';
import { useSettingsStore } from '@state/SettingsStore';
import { FIND_KINDS, layOut, spotsOf, type FindKind } from './finds';
import { findGeometry, findMaterial } from './findShapes';
import { tellInTurn } from './FieldNotes';
import { inView, journal } from './journal';

interface Lies { spot: string; kind: FindKind; at: Lying }

/** The rings near the player (set by StoneRings). */
export const ringsNear: { all: () => readonly StoneRing[] } = { all: () => [] };

/** What lies about now; asked by the hand that takes it up. */
export const findsLying: { all: Lies[]; /** Out of the grass at once, so that it is not seen twice while it flies. */ take: (spot: string) => void } = { all: [], take: () => {} };
/** The one looked at, and how far off the middle of the view it is. */
export const findAhead = (eye: THREE.Vector3, dir: THREE.Vector3, reach: number): { find: Lies; t: number; off: number } | null => {
  let best: { find: Lies; t: number; off: number } | null = null;
  const to = new THREE.Vector3();
  for (const find of findsLying.all) {
    const t = to.copy(find.at.position).sub(eye).dot(dir);
    if (t < 0 || t > reach) continue;
    const off = to.addScaledVector(dir, -t).length();
    if (off < Math.min(0.3, best?.off ?? 1)) best = { find, t, off };
  }
  return best;
};

/** How far above and below its stone's foot the ground is looked for: earth can be heaped there, or dug away. */
const ABOVE = 9, BELOW = 14;
export type GroundAt = (x: number, z: number) => number | null;
export const lyingAt = (x: number, z: number, turn: number, groundAt: GroundAt): Lying | null => {
  const e = 0.18, y = groundAt(x, z), [a, b, c, d] = [[e, 0], [-e, 0], [0, e], [0, -e]].map(([i, j]) => groundAt(x + i, z + j));
  if (y === null || a === null || b === null || c === null || d === null) return null;
  return {
    position: new THREE.Vector3(x, y + 0.012, z),
    quaternion: groundFrame(new THREE.Vector3(b - a, 2 * e, d - c)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn)),
    scale: new THREE.Vector3(1, 1, 1),
  };
};

export const FindMesh: React.FC<{ kind: FindKind }> = ({ kind }) => <mesh geometry={findGeometry(kind)} material={findMaterial(kind)} castShadow receiveShadow />;

/** Seconds between looks at the ground. */
const LOOK = 0.5;

/** The small old things at the feet of the standing stones near the player. */
export const Finds: React.FC = () => {
  const { world, rapier } = useRapier();
  const [shown, setShown] = useState<Lies[]>([]);
  const [row, setRow] = useState<{ at: THREE.Vector3; one?: FindKind } | null>(null);
  const wait = useRef(0), told = useRef(false), drawn = useRef('');
  const dir = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    (window as unknown as { __finds?: unknown }).__finds = { lying: () => findsLying.all, kinds: FIND_KINDS, /** To look at: all of them in the air over a place, or one laid there. */ show: (at: { x: number; y: number; z: number } | null, one?: FindKind) => setRow(at && { at: new THREE.Vector3(at.x, at.y, at.z), one }) };
    findsLying.take = (spot) => {
      findsLying.all = findsLying.all.filter((l) => l.spot !== spot);
      drawn.current = '';
      setShown(findsLying.all);
    };
    return () => { findsLying.all = []; findsLying.take = () => {}; };
  }, []);
  useFrame(({ camera }, delta) => {
    wait.current -= delta;
    if (wait.current > 0) return;
    wait.current = LOOK;
    const lying: Lies[] = [];
    // The solid ground is the drawn one; the densities stray from it by a hand's breadth where it was dug.
    const from = (y: number): GroundAt => (x, z) => {
      const hit = world.castRay(new rapier.Ray({ x, y: y + ABOVE, z }, { x: 0, y: -1, z: 0 }), ABOVE + BELOW, true, undefined, undefined, undefined, undefined,
        (c) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
      return hit && y + ABOVE - hit.timeOfImpact;
    };
    for (const ring of ringsNear.all()) for (const { spot, kind } of layOut(spotsOf(ring))) {
      const at = lyingAt(spot.x, spot.z, spot.turn, from(spot.y));
      if (!at) continue;
      lying.push({ spot: spot.id, kind, at });
      if (swardWear.at(spot.x, spot.z).eaten < 0.9) swardWear.graze(spot.x, spot.z, 0.7, 1);
    }
    findsLying.all = lying;
    const now = lying.map((l) => `${l.spot}${l.kind}${l.at.position.y.toFixed(2)}${l.at.quaternion.toArray().map((v) => v.toFixed(2))}`).join();
    if (now !== drawn.current) { drawn.current = now; setShown(lying); }
    // Said once, to whoever has never taken one up.
    if (told.current || lying.length === 0 || FIND_KINDS.some((k) => journal.met(k))) return;
    camera.getWorldDirection(dir);
    if (!lying.some((l) => inView(camera.position, dir, l.at.position, 3.4, 0.95))) return;
    told.current = true;
    tellInTurn(`Something small lies by the stone. ${useSettingsStore.getState().inputMode === 'touch' ? 'Gather' : 'Q'} takes it up`);
  });
  return (
    <>
      {!row?.one && shown.map((l) => <group key={l.spot} position={l.at.position} quaternion={l.at.quaternion}><FindMesh kind={l.kind} /></group>)}
      {row?.one && <group position={row.at} rotation={[0, 0.9, 0]}><FindMesh kind={row.one} /></group>}
      {row && !row.one && <group position={[row.at.x, row.at.y + 0.25, row.at.z]} rotation={[0, Math.PI / 4, 0]}>
        {FIND_KINDS.map((k, i) => <group key={k} position={[(i % 3 - 1) * 0.22 + (i > 2 ? 0.1 : 0), i > 2 ? -0.09 : 0.07, 0]} rotation={[0.9, 0, 0]}><FindMesh kind={k} /></group>)}
      </group>}
    </>
  );
};
