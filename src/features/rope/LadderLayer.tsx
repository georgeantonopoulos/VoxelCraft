import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Bough, rungMaterial } from '@features/making/MadeMeshes';
import { cordMaterial } from '@features/making/cord';
import { hangingShape } from './ladderShapes';
import { ladders, useLadders, type LadderOut } from './ladders';

const SEEN = 110;
const Ladder: React.FC<{ ladder: LadderOut }> = ({ ladder }) => {
  const group = useRef<THREE.Group>(null);
  const [version, setVersion] = useState(ladder.version);
  const { peg, x, z } = ladder.edge;
  const shape = useMemo(() => (ladder.line.length > 1 ? hangingShape(ladder.line, peg.y) : null), [ladder, version, peg]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { shape?.wood.dispose(); shape?.cord.dispose(); }, [shape]);
  const turn = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(x, 0, z), new THREE.Vector3(z, 0, -x), new THREE.Vector3(0, 1, 0))), [x, z]);
  useFrame(({ camera }) => {
    if (ladder.version !== version) setVersion(ladder.version);
    if (group.current) group.current.visible = camera.position.distanceTo(peg) < SEEN;
  });
  if (!shape) return null;
  return (
    <group ref={group} position={peg} quaternion={turn}>
      <mesh geometry={shape.wood} material={rungMaterial()} castShadow receiveShadow />
      <mesh geometry={shape.cord} material={cordMaterial()} castShadow receiveShadow />
      {[-1, 1].map((s) => (
        // A stake to each side, driven in leaning away from the pull.
        <group key={s} position={[-0.03, s * 0.18, 0.05]} rotation={[Math.PI / 2, 0, 0.35]}><Bough length={0.42} thick={0.85} /></group>
      ))}
    </group>
  );
};

/** Steps the ladders after the player has moved, and draws them. */
export const LadderLayer: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useLadders((s) => s.list);
  useEffect(() => ladders.bind(seed, worldType), [seed, worldType]);
  useFrame((_, delta) => ladders.step(Math.min(delta, 0.1)));
  return <>{list.map((l) => <Ladder key={l.id} ladder={l} />)}</>;
};
