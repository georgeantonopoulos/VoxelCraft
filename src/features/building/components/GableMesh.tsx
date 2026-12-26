import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GABLE_THICKNESS } from '../logic/pieces';
import { GABLE, outlineOf, type Peak } from '../logic/gable';
import { Wood } from './PieceMeshes';

const COLORS = ['#75624c', '#6d5a45', '#7c6850'];
/** The gap between two boards, and how far a board may stand before its neighbour (m). */
const GAP = 0.004, UNEVEN = 0.005;

/** The whole outline as one thick plate: for the ghost and the body. */
export const gablePlate = (height: number, halfWidth: number, peak: Peak): THREE.BufferGeometry => plate(outlineOf(height, halfWidth, peak), GABLE_THICKNESS);

const plate = (outline: [number, number][], thick: number, z = 0): THREE.BufferGeometry =>
  new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: thick, bevelEnabled: false }).translate(0, 0, z - thick / 2);

const shapes = (height: number, halfWidth: number, peak: Peak) => {
  const count = Math.max(2, Math.round((halfWidth * 2) / GABLE.board)), w = (halfWidth * 2) / count;
  const sets: THREE.BufferGeometry[][] = COLORS.map(() => []);
  for (let k = 0; k < count; k++) {
    const from = -halfWidth + k * w + GAP / 2, chance = Math.abs(Math.sin(k * 12.9898 + 4.1) * 43758.5453) % 1;
    sets[(k + (chance > 0.6 ? 1 : 0)) % COLORS.length].push(plate(outlineOf(height, halfWidth, peak, from, from + w - GAP), GABLE_THICKNESS - 0.012, (chance - 0.5) * 2 * UNEVEN));
  }
  const boards = sets.filter((s) => s.length).map((s) => { const one = mergeGeometries(s); s.forEach((g) => g.dispose()); return one; });
  // The boards are lapped: no daylight between them.
  const lap = plate(outlineOf(height, halfWidth, peak), 0.012);
  // A ledge across the inside holds them together, as wide as the outline is at its height.
  const y = Math.min(0.16, height * 0.3), [x, left, right] = peak;
  const at = (side: number, end: number) => (side >= y + 0.07 ? end : end + (x - end) * ((y + 0.07 - side) / Math.max(0.01, height - side)));
  const a = at(left, -halfWidth) + 0.02, b = at(right, halfWidth) - 0.02;
  const ledge = new THREE.BoxGeometry(0.1, Math.max(0.1, b - a), 0.03).translate(y - height / 2, -(a + b) / 2, -GABLE_THICKNESS / 2 - 0.008);
  return { boards, lap, ledge };
};

/** Boards side by side, sawn off along the slope of the roof. */
export const GableMesh: React.FC<{ height: number; halfWidth: number; peak: Peak; seed?: number }> = ({ height, halfWidth, peak: [x, left, right], seed = 1 }) => {
  const s = useMemo(() => shapes(height, halfWidth, [x, left, right]), [height, halfWidth, x, left, right]);
  useEffect(() => () => { s.boards.forEach((g) => g.dispose()); s.lap.dispose(); s.ledge.dispose(); }, [s]);
  return (
    <group>
      {s.boards.map((g, k) => <mesh key={k} geometry={g} castShadow receiveShadow><Wood skin="timber" color={COLORS[k]} seed={seed + k * 2.3} pithZ={-0.1} /></mesh>)}
      <mesh geometry={s.lap} castShadow receiveShadow><Wood skin="timber" color={COLORS[1]} seed={seed + 5} pithZ={-0.1} /></mesh>
      <mesh geometry={s.ledge} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow><Wood skin="timber" color={COLORS[0]} seed={seed + 9} pithZ={-0.1} /></mesh>
    </group>
  );
};
