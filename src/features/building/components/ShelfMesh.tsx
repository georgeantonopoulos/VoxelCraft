import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { SHELF_THICKNESS } from '../logic/pieces';
import { BRACKET } from '../logic/shelf';
import { Wood } from './PieceMeshes';
import { plank } from './TableMesh';
import { hewn, merged } from './WorkbenchMesh';

/**
 * A shelf: one board on two brackets, each a leg against the wall, an arm
 * under the board and a brace between them. Own frame: along the wall +Y, out
 * from it +X, top +Z.
 */
const T = SHELF_THICKNESS;

/** A squared stick from one point to another, in the plane across the shelf (x out, z up). */
const stick = (from: [number, number], to: [number, number], thick: number, seed: number): THREE.BufferGeometry => {
  const d = new THREE.Vector3(to[0] - from[0], 0, to[1] - from[1]), length = d.length();
  return hewn(length, thick, thick, seed).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    .translate((from[0] + to[0]) / 2, 0, (from[1] + to[1]) / 2);
};

export const ShelfMesh: React.FC<{ length: number; halfWidth: number; seed?: number }> = ({ length, halfWidth: W, seed = 1 }) => {
  const parts = useMemo(() => {
    const y = Math.max(0.12, length / 2 - 0.16), under = -T / 2, wall = -W + 0.014;
    return {
      board: plank(W * 2, length, T, seed),
      brackets: merged([-1, 1].flatMap((s) => [
        stick([wall, under - BRACKET], [wall, under], 0.028, seed + s),
        stick([wall, under - 0.013], [W * 0.72, under - 0.013], 0.026, seed + s + 4),
        stick([wall + 0.008, under - BRACKET + 0.02], [W * 0.5, under - 0.022], 0.022, seed + s + 8),
      ].map((g) => g.translate(0, s * y, 0)))),
    };
  }, [length, W, seed]);
  useEffect(() => () => { parts.board.dispose(); parts.brackets.dispose(); }, [parts]);
  return (
    <group>
      <mesh geometry={parts.board} castShadow receiveShadow><Wood skin="timber" color="#6d5439" seed={seed + 2} pithX={0.04} pithZ={-0.13} /></mesh>
      <mesh geometry={parts.brackets} castShadow receiveShadow><Wood skin="timber" color="#5a452e" seed={seed + 5} pithZ={-0.08} /></mesh>
    </group>
  );
};
