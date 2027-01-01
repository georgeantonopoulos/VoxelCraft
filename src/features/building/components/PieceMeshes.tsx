import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { LitMaterial } from '@core/render/LitMaterial';
import { ROCK_SHADER, STICK_SHADER } from '@core/graphics/GroundItemShaders';
import { getLogEndMaterial, stoneUniforms, woodUniforms, type WoodLook } from '@core/graphics/scans';
import { seedOf } from '../logic/pieceFrame';
import { barkOf } from '@features/flora/trees/treeMaterials';
import { PLANK_THICKNESS, ROOF_THICKNESS, DOOR_THICKNESS, type LogData, type NotchFormation, type PieceKind } from '@/state/LogStore';
import { buildNotchedLogGeometry } from '../logic/pieceGeometry';
import { RoofSnow } from './RoofSnow';
import { WorkbenchMesh } from './WorkbenchMesh';
import { WindowMesh } from './WindowMesh';
import { GableMesh } from './GableMesh';
import { GABLE } from '../logic/gable';
import { STAIRS } from '../logic/pieces';
import { BedMesh } from './BedMesh';
import { ShelfMesh } from './ShelfMesh';
import { StairsMesh } from './StairsMesh';
import { StoolMesh, TableMesh } from './TableMesh';

/**
 * How every building piece looks: sawn logs (with saddle notches when hewn
 * at the bench), split planks, squared posts, roof boards and ledged doors.
 * Logs wear the scanned bark of their tree, worked faces scanned timber
 * (scans.ts). Used by placed/loose pieces, the carried piece, the carpentry
 * bench preview and the shader warm-up.
 */

/** The timber scan drawn larger: at its own size it shows a knot every hand's breadth. */
const TIMBER_ZOOM = 2.4;
/** Fresh-cut wood (board faces, hewn timber). */
export const SAWN_WOOD = '#7c674b';
const HEWN_WOOD = '#7f6547';
/** Axe-cut faces in the notches: paler than bark, duller than a sawn board. */
const NOTCH_WOOD = '#866b4c';
const ROOF_WOOD = '#574d40';
const DOOR_WOOD = '#6b5740';

/** Bark dries dark once the tree is down. */
const LOG_SHADE = 0.62;

/** Scanned wood; pass the look's parts, they are compared one by one. */
export const Wood: React.FC<Omit<WoodLook, 'pith' | 'shade'> & { pithX?: number; pithZ?: number; attach?: string }> = ({ skin, color, seed, spin, zoom = skin === 'timber' ? TIMBER_ZOOM : 1, pithX = 0, pithZ = 0, attach }) => {
  const uniforms = useMemo(() => woodUniforms({ skin, color, seed, spin, zoom, shade: skin === 'timber' ? 1 : LOG_SHADE, aged: 1, pith: [pithX, pithZ] }), [skin, color, seed, spin, zoom, pithX, pithZ]);
  return (
    <LitMaterial attach={attach} baseMaterial={THREE.MeshStandardMaterial} vertexShader={STICK_SHADER.vertex} fragmentShader={STICK_SHADER.fragment} uniforms={uniforms} metalness={0} />
  );
};

/** Beaten copper, gone brown in the weather. */
const Copper: React.FC = () => (
  <LitMaterial baseMaterial={THREE.MeshStandardMaterial} vertexShader={ROCK_SHADER.vertex} fragmentShader={ROCK_SHADER.fragment} uniforms={COPPER} metalness={0} />
);
const COPPER = stoneUniforms({ color: '#4d3427', zoom: 0.3 });

const useDisposable = <T extends { dispose: () => void }>(make: () => T, deps: React.DependencyList): T => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const v = useMemo(make, deps);
  useEffect(() => () => v.dispose(), [v]);
  return v;
};

export const LogMesh: React.FC<{ length: number; radius: number; bark: string; seed?: number; notches?: NotchFormation }> = ({ length, radius, bark, seed = 1, notches = 'none' }) => {
  const side = useDisposable(() => buildNotchedLogGeometry(length, radius, notches), [length, radius, notches]);
  const cap = useDisposable(() => new THREE.CircleGeometry(radius * 0.995, 28), [radius]);
  const capMaterial = getLogEndMaterial(seed);
  const skin = barkOf(bark);
  const notched = notches !== 'none';
  return (
    <group>
      <mesh geometry={side} castShadow receiveShadow>
        {notched ? (
          <>
            <Wood attach="material-0" skin={skin} seed={seed} />
            <Wood attach="material-1" skin="timber" color={NOTCH_WOOD} seed={seed} />
          </>
        ) : (
          <Wood skin={skin} seed={seed} spin />
        )}
      </mesh>
      <mesh geometry={cap} material={capMaterial} position={[0, length / 2, 0]} rotation={[-Math.PI / 2, 0, seed * 2.4]} />
      <mesh geometry={cap} material={capMaterial} position={[0, -length / 2, 0]} rotation={[Math.PI / 2, 0, seed * 3.7]} />
    </group>
  );
};

/** A split plank: a pale board, grain along its length, a strip of bark on one edge. */
export const PlankMesh: React.FC<{ length: number; halfWidth: number; bark: string; seed?: number }> = ({ length, halfWidth, bark, seed = 1 }) => {
  const board = useDisposable(() => new THREE.BoxGeometry(halfWidth * 2, length, PLANK_THICKNESS, 2, 6, 1), [length, halfWidth]);
  const edge = useDisposable(() => new THREE.BoxGeometry(0.012, length * 0.98, PLANK_THICKNESS * 0.9), [length]);
  return (
    <group>
      <mesh geometry={board} castShadow receiveShadow>
        <Wood skin="timber" color={SAWN_WOOD} seed={seed} pithX={halfWidth * 0.2} pithZ={-0.11} />
      </mesh>
      <mesh geometry={edge} position={[halfWidth + 0.004, 0, 0]} castShadow receiveShadow>
        <Wood skin={barkOf(bark)} seed={seed} />
      </mesh>
    </group>
  );
};

/** Squared timber, flat on top (a stub tenon read as a notch cut in one side). */
export const PostMesh: React.FC<{ length: number; halfSide: number; seed?: number }> = ({ length, halfSide, seed = 1 }) => {
  const body = useDisposable(() => new THREE.BoxGeometry(halfSide * 2, length, halfSide * 2, 1, 6, 1), [length, halfSide]);
  return (
    <mesh geometry={body} castShadow receiveShadow>
      <Wood skin="timber" color={HEWN_WOOD} seed={seed} pithX={0.013} pithZ={-0.009} />
    </mesh>
  );
};

/** A roof board: weathered face, a thin lap along one edge for the next board to overlap. */
export const RoofBoardMesh: React.FC<{ length: number; halfWidth: number; seed?: number }> = ({ length, halfWidth, seed = 1 }) => {
  const board = useDisposable(() => new THREE.BoxGeometry(halfWidth * 2, length, ROOF_THICKNESS, 2, 6, 1), [length, halfWidth]);
  const lap = useDisposable(() => new THREE.BoxGeometry(halfWidth * 0.35, length, ROOF_THICKNESS * 0.55), [length, halfWidth]);
  return (
    <group>
      <mesh geometry={board} castShadow receiveShadow>
        <Wood skin="timber" color={ROOF_WOOD} seed={seed} pithX={-halfWidth * 0.3} pithZ={-0.09} />
      </mesh>
      <mesh geometry={lap} position={[halfWidth * 0.95, 0, ROOF_THICKNESS * 0.5]} castShadow receiveShadow>
        <Wood skin="timber" color={ROOF_WOOD} seed={seed + 3} pithZ={-0.09} />
      </mesh>
    </group>
  );
};

/**
 * A ledged and braced door: four upright boards, two ledges and a diagonal
 * brace on the inside (-Z), copper strap hinges on the outside with their
 * knuckles on the hinge edge (local -X), a wooden pull on the latch side.
 */
export const DoorMesh: React.FC<{ height: number; halfWidth: number; seed?: number }> = ({ height, halfWidth, seed = 1 }) => {
  const w = halfWidth * 2;
  const boardW = w / 4;
  const board = useDisposable(() => new THREE.BoxGeometry(boardW - 0.006, height, DOOR_THICKNESS, 1, 4, 1), [boardW, height]);
  const ledge = useDisposable(() => new THREE.BoxGeometry(0.12, w * 0.9, 0.035), [w]);
  const braceLen = Math.hypot(w * 0.78, height * 0.56);
  const brace = useDisposable(() => new THREE.BoxGeometry(0.1, braceLen, 0.03), [braceLen]);
  const strap = useDisposable(() => new THREE.BoxGeometry(w * 0.58, 0.045, 0.01), [w]);
  const knuckle = useDisposable(() => new THREE.CylinderGeometry(0.02, 0.02, 0.11, 10), []);
  const pull = useDisposable(() => new THREE.BoxGeometry(0.035, 0.2, 0.04), []);
  const ledgeY = height * 0.3;
  const braceAngle = Math.atan2(w * 0.78, height * 0.56);
  return (
    <group>
      {[0, 1, 2, 3].map((k) => (
        <mesh key={k} geometry={board} position={[-halfWidth + boardW * (k + 0.5), 0, 0]} castShadow receiveShadow>
          <Wood skin="timber" color={DOOR_WOOD} seed={seed + k * 1.7} pithX={(k - 1.5) * 0.02} pithZ={-0.1} />
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <mesh key={s} geometry={ledge} position={[0, s * ledgeY, -DOOR_THICKNESS / 2 - 0.0175]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <Wood skin="timber" color={HEWN_WOOD} seed={seed + 7 + s} pithZ={-0.1} />
        </mesh>
      ))}
      <mesh geometry={brace} position={[0, 0, -DOOR_THICKNESS / 2 - 0.015]} rotation={[0, 0, braceAngle]} castShadow>
        <Wood skin="timber" color={HEWN_WOOD} seed={seed + 9} pithZ={-0.1} />
      </mesh>
      {[1, -1].map((s) => (
        <group key={s}>
          <mesh geometry={strap} position={[-halfWidth + w * 0.29, s * ledgeY, DOOR_THICKNESS / 2 + 0.005]} castShadow receiveShadow><Copper /></mesh>
          <mesh geometry={knuckle} position={[-halfWidth - 0.012, s * ledgeY, 0]} castShadow receiveShadow><Copper /></mesh>
        </group>
      ))}
      <mesh geometry={pull} position={[halfWidth - 0.1, 0, DOOR_THICKNESS / 2 + 0.03]}>
        <Wood skin="timber" color={HEWN_WOOD} seed={seed + 11} />
      </mesh>
    </group>
  );
};

type Look = Pick<LogData, 'kind' | 'length' | 'radius' | 'bark' | 'notches' | 'feet' | 'peak' | 'rise'> & Partial<Pick<LogData, 'id' | 'state' | 'position'>>;

/** What each kind looks like, in its own frame (long axis +Y). */
const PIECE_MESHES: Record<PieceKind, (piece: Look, seed: number, fresh?: boolean) => React.ReactElement> = {
  log: (p, seed) => <LogMesh length={p.length} radius={p.radius} bark={p.bark} seed={seed} notches={p.notches ?? 'none'} />,
  plank: (p, seed) => <PlankMesh length={p.length} halfWidth={p.radius} bark={p.bark} seed={seed} />,
  post: (p, seed) => <PostMesh length={p.length} halfSide={p.radius} seed={seed} />,
  roof: (p, seed) => <><RoofBoardMesh length={p.length} halfWidth={p.radius} seed={seed} />{p.state === 'placed' && p.position && <RoofSnow length={p.length} halfWidth={p.radius} x={p.position[0]} z={p.position[2]} />}</>,
  door: (p, seed) => <DoorMesh height={p.length} halfWidth={p.radius} seed={seed} />,
  window: (p, seed) => <WindowMesh height={p.length} halfWidth={p.radius} seed={seed} />,
  gable: (p, seed) => <GableMesh height={p.length} halfWidth={p.radius} peak={p.peak ?? GABLE.peak} seed={seed} />,
  shelf: (p, seed) => <ShelfMesh length={p.length} halfWidth={p.radius} seed={seed} />,
  stairs: (p, seed) => <StairsMesh run={p.length} halfWidth={p.radius} rise={p.rise ?? STAIRS.own} seed={seed} />,
  bench: (p, seed, fresh) => <WorkbenchMesh bark={p.bark} feet={p.feet} seed={seed} fresh={fresh} />,
  bed: (p, seed) => <BedMesh bark={p.bark} feet={p.feet} seed={seed} />,
  table: (p, seed) => <TableMesh feet={p.feet} seed={seed} />,
  stool: (p, seed) => <StoolMesh bark={p.bark} feet={p.feet} seed={seed} />,
};

/** Any building piece: it looks the same in the arms and where it stands. */
export const PieceMesh: React.FC<{ piece: Look; seed?: number; fresh?: boolean }> = ({ piece, seed = piece.id ? seedOf(piece.id) : 1, fresh }) =>
  (PIECE_MESHES[piece.kind ?? 'log'] ?? PIECE_MESHES.log)(piece, seed, fresh);
