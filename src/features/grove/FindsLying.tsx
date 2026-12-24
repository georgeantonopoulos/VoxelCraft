import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { groundFrame, type Lying } from '@features/interaction/logic/pickup';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import type { StoneRing } from '@features/terrain/logic/stoneRings';
import { swardWear } from '@features/terrain/logic/swardWear';
import { useSettingsStore } from '@state/SettingsStore';
import { FIND_KINDS, layOut, spotsOf, type FindKind } from './finds';
import { findGeometry, findMaterial } from './findShapes';
import { inView, journal } from './journal';

interface Lies { spot: string; kind: FindKind; at: Lying }

/** The rings near the player (set by StoneRings). */
export const ringsNear: { all: () => readonly StoneRing[] } = { all: () => [] };

/** What lies about now; asked by the hand that takes it up. */
export const findsLying: { all: Lies[] } = { all: [] };
export const findAhead = (eye: THREE.Vector3, dir: THREE.Vector3, reach: number): { find: Lies; t: number } | null => {
  let best: { find: Lies; t: number } | null = null;
  const to = new THREE.Vector3();
  for (const find of findsLying.all) {
    const t = to.copy(find.at.position).sub(eye).dot(dir);
    if (t < 0 || t > reach || (best && t > best.t) || to.addScaledVector(dir, -t).length() > 0.3) continue;
    best = { find, t };
  }
  return best;
};

/** The top of the ground here, dug or heaped; null where the land is not loaded. */
const groundAt = (x: number, z: number, near: number): number | null => {
  let y = near + 1.6;
  for (; y > near - 12; y -= 0.1) {
    const solid = terrainRuntime.isSolidAtWorld(x, y, z);
    if (solid === null) return null;
    if (solid) break;
  }
  let low = y, high = y + 0.1;
  for (let i = 0; i < 6; i++) { const mid = (low + high) / 2; if (terrainRuntime.isSolidAtWorld(x, mid, z)) low = mid; else high = mid; }
  return high;
};
const lyingAt = (x: number, z: number, turn: number, near: number): Lying | null => {
  const e = 0.18, y = groundAt(x, z, near), [a, b, c, d] = [[e, 0], [-e, 0], [0, e], [0, -e]].map(([i, j]) => groundAt(x + i, z + j, near));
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
  const [shown, setShown] = useState<Lies[]>([]);
  const [row, setRow] = useState<{ at: THREE.Vector3; one?: FindKind } | null>(null);
  const wait = useRef(0), told = useRef(false), drawn = useRef('');
  const dir = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    (window as unknown as { __finds?: unknown }).__finds = { lying: () => findsLying.all, kinds: FIND_KINDS, /** To look at: all of them in the air over a place, or one laid there. */ show: (at: { x: number; y: number; z: number } | null, one?: FindKind) => setRow(at && { at: new THREE.Vector3(at.x, at.y, at.z), one }) };
    return () => { findsLying.all = []; };
  }, []);
  useFrame(({ camera }, delta) => {
    wait.current -= delta;
    if (wait.current > 0) return;
    wait.current = LOOK;
    const lying: Lies[] = [];
    for (const ring of ringsNear.all()) for (const { spot, kind } of layOut(spotsOf(ring))) {
      const at = lyingAt(spot.x, spot.z, spot.turn, ring.y);
      if (!at) continue;
      lying.push({ spot: spot.id, kind, at });
      if (swardWear.at(spot.x, spot.z).eaten < 0.9) swardWear.graze(spot.x, spot.z, 0.7, 1);
    }
    findsLying.all = lying;
    const now = lying.map((l) => `${l.spot}${l.kind}${l.at.position.y.toFixed(2)}`).join();
    if (now !== drawn.current) { drawn.current = now; setShown(lying); }
    // Said once, to whoever has never taken one up.
    if (told.current || lying.length === 0 || FIND_KINDS.some((k) => journal.met(k))) return;
    camera.getWorldDirection(dir);
    if (!lying.some((l) => inView(camera.position, dir, l.at.position, 3.4, 0.95))) return;
    told.current = true;
    const text = useSettingsStore.getState().inputMode === 'touch' ? 'Something lies in the grass. Gather takes it up' : 'Something lies in the grass. Q takes it up';
    window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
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
