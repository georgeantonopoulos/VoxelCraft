import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ItemType, CustomTool } from '@/types';
import { UniversalTool } from './UniversalTool';
import { isTorch } from '@features/making/makings';
import { LOOSEN, along, drawTime, hand, sag, weightOf, type Lying } from '../logic/pickup';

/**
 * A thing on its way from where it lay into the hand or the pack
 * (logic/pickup.ts). It is the real item from the first frame to the last:
 * it neither shrinks nor spins, and in the hold it is swapped for the held
 * one in the very same place.
 */
export const ItemPickupFlight: React.FC<{
  id: string;
  from: Lying;
  item: ItemType | CustomTool;
  onDone: () => void;
  /** What flies, where it is not an item of the pack. */
  children?: React.ReactNode;
}> = ({ id, from, item, onDone, children }) => {
  const { camera } = useThree();
  const ref = useRef<THREE.Group>(null);
  const age = useRef(0);
  const done = useRef(false);
  const weight = weightOf(item);
  const s = useMemo(() => {
    // Into the pack: down past the lower right of the view; long things upright, so that no end stays in sight.
    const long = typeof item === 'object' || item === ItemType.STICK || item === ItemType.PICKAXE || item === ItemType.AXE || isTorch(item) || item === ItemType.MARKER;
    const pack = new THREE.Matrix4().compose(
      new THREE.Vector3(0.3, long ? -1.15 : -0.66, -0.6),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(long ? -0.35 : 0.5, 0.5, long ? 0.12 : -0.3)),
      new THREE.Vector3(1, 1, 1),
    );
    return {
      pack, m: new THREE.Matrix4(), to: new THREE.Vector3(), toQ: new THREE.Quaternion(), toS: new THREE.Vector3(),
      loose: from.position.clone(), looseQ: from.quaternion.clone(), side: new THREE.Vector3(), tip: new THREE.Quaternion(),
    };
  }, [from, item]);

  // Taken away early (leaving the world): the hand must not wait for it.
  useEffect(() => () => { if (hand.incoming === id) hand.incoming = null; }, [id]);

  useFrame((_state, delta) => {
    const g = ref.current;
    if (!g || done.current) return;
    // Debug: window.__vcPickupHold = seconds freezes everything on its way there.
    const still = (window as unknown as { __vcPickupHold?: number }).__vcPickupHold;
    age.current = still ?? age.current + Math.min(delta, 0.05);
    const a = age.current;

    // Loose: the near end comes up first.
    const l = Math.min(1, a / LOOSEN), pull = l * l * (3 - 2 * l);
    s.side.set(1, 0, 0).applyQuaternion(camera.quaternion);
    s.tip.setFromAxisAngle(s.side, pull * 0.22);
    s.loose.copy(from.position);
    s.loose.y += pull * 0.035;
    s.looseQ.multiplyQuaternions(s.tip, from.quaternion);

    const held = hand.incoming === id;
    camera.updateMatrixWorld();
    s.m.multiplyMatrices(camera.matrixWorld, held ? hand.hold : s.pack).decompose(s.to, s.toQ, s.toS);
    const u = Math.max(0, a - LOOSEN) / drawTime(weight), e = along(u, weight);
    g.position.lerpVectors(s.loose, s.to, e);
    g.position.y += sag(e, weight);
    // It turns to how it will be held on the way, not at the end.
    g.quaternion.slerpQuaternions(s.looseQ, s.toQ, Math.min(1, e * 1.15));
    g.scale.lerpVectors(from.scale, s.toS, e);

    if (u >= 1) {
      done.current = true;
      g.visible = false;
      if (held) hand.incoming = null;
      hand.give = Math.max(hand.give, weight * (held ? 1 : 0.45));
      onDone();
    }
  });

  // Torches and flora-bound tools carry raw point lights in their full
  // versions; mounting one would change the light count and recompile every
  // lit shader, so they fly as their light-free versions.
  const lightFree = isTorch(item)
    || (typeof item === 'object' && Object.values(item.attachments).includes(ItemType.FLORA));

  return (
    <group ref={ref} position={from.position} quaternion={from.quaternion} scale={from.scale}>
      {children ?? <UniversalTool item={item} isThumbnail={lightFree} />}
    </group>
  );
};
