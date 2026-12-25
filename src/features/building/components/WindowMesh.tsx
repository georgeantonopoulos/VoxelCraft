import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { windowGlass } from '@features/kiln/glassware';
import { WINDOW_THICKNESS } from '../logic/pieces';
import { panesOf } from '../logic/window';
import { Wood } from './PieceMeshes';

/** Widths seen from the front (m): the frame, its sill, the bars between the panes. */
const FRAME = 0.07, SILL = 0.085, BAR = 0.03;
/** How far the sill stands out. */
const PROUD = 0.035;
const WEATHERED = '#75624c';

const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => new THREE.BoxGeometry(w, h, d, 1, Math.max(1, Math.round(h / 0.3)), 1).translate(x, y, z);
const joined = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const one = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return one;
};

/** The wood that stands, the wood that lies (drawn standing, to be turned: the grain runs along +Y), and the panes. */
const shapes = (height: number, halfWidth: number) => {
  const { across, up } = panesOf(height, halfWidth);
  const left = -halfWidth + FRAME, low = -height / 2 + SILL, w = halfWidth * 2 - FRAME * 2, h = height - SILL - FRAME;
  const standing = [box(FRAME, height, WINDOW_THICKNESS, -halfWidth + FRAME / 2, 0), box(FRAME, height, WINDOW_THICKNESS, halfWidth - FRAME / 2, 0)];
  // Along the wall is -Y before the turn: x becomes the height.
  const lying = [
    box(SILL, halfWidth * 2, WINDOW_THICKNESS + PROUD * 2, -height / 2 + SILL / 2, 0),
    box(FRAME, w, WINDOW_THICKNESS - 0.008, height / 2 - FRAME / 2, 0),
  ];
  const pw = (w - BAR * (across - 1)) / across, ph = (h - BAR * (up - 1)) / up;
  for (let i = 1; i < across; i++) standing.push(box(BAR, h, 0.034, left + i * (pw + BAR) - BAR / 2, low + h / 2));
  for (let j = 1; j < up; j++) lying.push(box(BAR, w, 0.026, low + j * (ph + BAR) - BAR / 2, 0));
  const panes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
    // No two panes let in quite alike: each mirrors another bit of the sky.
    const k = i * 7 + j * 13;
    panes.push(new THREE.PlaneGeometry(pw + 0.01, ph + 0.01).rotateX(Math.sin(k * 2.1 + 1) * 0.012).rotateY(Math.sin(k * 3.7) * 0.014)
      .translate(left + i * (pw + BAR) + pw / 2, low + j * (ph + BAR) + ph / 2, 0));
  }
  return { standing: joined(standing), lying: joined(lying), panes: joined(panes) };
};

/** Panes of forest glass in a frame of weathered board, with a sill that throws the rain off. */
export const WindowMesh: React.FC<{ height: number; halfWidth: number; seed?: number }> = ({ height, halfWidth, seed = 1 }) => {
  const s = useMemo(() => shapes(height, halfWidth), [height, halfWidth]);
  useEffect(() => () => { s.standing.dispose(); s.lying.dispose(); s.panes.dispose(); }, [s]);
  return (
    <group>
      <mesh geometry={s.standing} castShadow receiveShadow><Wood skin="timber" color={WEATHERED} seed={seed} pithZ={-0.1} /></mesh>
      <mesh geometry={s.lying} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow><Wood skin="timber" color={WEATHERED} seed={seed + 5} pithZ={-0.1} /></mesh>
      <mesh geometry={s.panes} material={windowGlass()} renderOrder={3} />
    </group>
  );
};
