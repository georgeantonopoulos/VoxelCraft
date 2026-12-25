import type * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';
import { useLogStore, type LogData } from '@/state/LogStore';
import { useCarpentryStore } from '@/state/CarpentryStore';
import { findBenches, workpieceOn } from './logic/benches';
import { furnitureInSight } from './logic/furniture';
import { lieDown } from '@features/rest/sleep';
import { isSeatedOn, sitDown } from '@features/rest/sit';

type RapierApi = { Ray: typeof import('@dimforge/rapier3d-compat').Ray };

/** Arm's reach for doors and benches. */
const REACH = 3.5;

/** The placed piece looked at within reach. */
const pieceAhead = (world: World, rapier: RapierApi, origin: THREE.Vector3, dir: THREE.Vector3): LogData | undefined => {
  const { logs } = useLogStore.getState();
  const hit = world.castRay(new rapier.Ray(origin, dir), REACH, true, undefined, undefined, undefined, undefined,
    (c: { parent: () => { userData?: unknown } | null }) => {
      const ud = c.parent()?.userData as { type?: string } | undefined;
      return ud?.type === 'log' || ud?.type === 'terrain';
    });
  const sight = furnitureInSight(Object.values(logs), origin, dir, REACH);
  const touched = (hit?.collider.parent()?.userData as { type?: string; id?: string } | undefined)?.id;
  // Between the legs of a bench is still the bench.
  const id = sight && !(hit && (hit.timeOfImpact < sight.enter || (touched && hit.timeOfImpact <= sight.leave))) ? sight.piece.id : touched;
  const piece = id ? logs[id] : undefined;
  return piece?.state === 'placed' ? piece : undefined;
};

/** The bench a piece belongs to, if work waits on it. */
const workAt = (piece: LogData, all: LogData[]): { benchId?: string; waiting: boolean } => {
  const benchId = piece.onBench ?? findBenches(all).find((b) => b.id === piece.id || b.legIds.includes(piece.id))?.id;
  return { benchId, waiting: !!benchId && !!workpieceOn(benchId, all) };
};

/** Would a right click here use a piece of a build? Then what is in the hand is not set down as well. */
export const usesBuildPiece = (world: World, rapier: RapierApi, origin: THREE.Vector3, dir: THREE.Vector3): boolean => {
  const { logs, carriedId } = useLogStore.getState();
  const piece = carriedId ? undefined : pieceAhead(world, rapier, origin, dir);
  return !!piece && (piece.kind === 'door' || piece.kind === 'bed' || (piece.kind === 'stool' && !isSeatedOn(piece.id)) || workAt(piece, Object.values(logs)).waiting);
};

/**
 * Right click on a placed piece: swing a door, lie down on a bed, sit down on a stool, or go back
 * to a workbench that has a piece waiting on it. Returns true if used.
 */
export const tryUseBuildPiece = (world: World, rapier: RapierApi, origin: THREE.Vector3, dir: THREE.Vector3, emptyHanded: boolean): boolean => {
  const store = useLogStore.getState();
  if (store.carriedId) return false;
  const piece = pieceAhead(world, rapier, origin, dir);
  if (!piece) return false;

  if (piece.kind === 'door') {
    store.updateLog(piece.id, { open: !piece.open });
    window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: piece.open ? 0.7 : 0.9, volume: 0.45 } } }));
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'split' } }));
    return true;
  }

  if (piece.kind === 'bed') { lieDown(piece, world, rapier); return true; }
  if (piece.kind === 'stool' && !isSeatedOn(piece.id)) { sitDown(piece); return true; }

  const { benchId, waiting } = workAt(piece, Object.values(store.logs));
  if (benchId && waiting) {
    document.exitPointerLock?.();
    useCarpentryStore.getState().open(benchId);
    return true;
  }
  if (emptyHanded && benchId && piece.kind === 'bench') {
    window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Carry a log or a plank here to shape it' } }));
    return true;
  }
  return false;
};
