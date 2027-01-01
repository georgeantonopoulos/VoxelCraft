import { kilns } from '@features/kiln/kilns';
import { hearthsBuilt } from '@features/hearth/hearths';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { useLogStore, lastPlaced, BENCH_SIZE, pieceHalfDepth, type LogData } from '@/state/LogStore';
import { furnitureOf, ruleOf, type Furniture } from '../logic/pieces';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { computePlacement, benchLegPairNear, logPairNear, type Placement } from '../logic/buildSnap';
import { SAWHORSE_MAX_LENGTH, type Bench } from '../logic/benches';
import { frameOf, isUpright } from '../logic/pieceFrame';
import { gablePlate } from './GableMesh';
import { stairsShape } from './StairsMesh';
import { boardsForBench } from '../logic/workbench';
import { furnitureInSight } from '../logic/furniture';
import { useBuildModeStore, placeModeOf, turnPiece } from '../buildModeStore';
import { isHeld, supportedSet } from '../logic/support';
import { makeGroundProbe } from '../groundProbe';

/**
 * Placing a carried piece. A ghost shows where it will go, softly green when
 * it fits, red when it does not, amber on a workbench. The rules live in
 * buildSnap.ts. R or the wheel changes how it is set (logs: lying/upright;
 * planks: flat/standing/pitched; roof boards: pitched/flat). Right click
 * places it (InteractionHandler sends vc-log-place-request); on a workbench
 * the carpentry menu opens (vc-carpentry-open). Boards enough for a workbench
 * can become one where the player looks (logic/workbench.ts).
 */

const REACH = 4.5;
const UP = new THREE.Vector3(0, 1, 0);

const ghostMaterial = new THREE.MeshStandardMaterial({
  color: '#9dbd62', transparent: true, opacity: 0.35, roughness: 0.9, depthWrite: false,
  emissive: new THREE.Color('#9dbd62'), emissiveIntensity: 0.25,
});

const ghostGeometry = (p: LogData): THREE.BufferGeometry => {
  const { furniture: f, round } = ruleOf(p.kind);
  if (p.peak) return gablePlate(p.length, p.radius, p.peak);
  if (p.rise) return stairsShape(p.length, p.radius, p.rise);
  if (f) return new THREE.BoxGeometry(f.halfWidth * 2, f.length, f.top).translate(0, 0, (f.height - f.top) / 2);
  return round ? new THREE.CylinderGeometry(p.radius * 0.95, p.radius, p.length, 14) : new THREE.BoxGeometry(p.radius * 2, p.length, pieceHalfDepth(p) * 2);
};

/** A short note after a piece that asks for a next step: what to do with it now. */
const benchHint = (id: string) => {
  const all = Object.values(useLogStore.getState().logs).filter((l) => l.state === 'placed');
  const piece = all.find((l) => l.id === id);
  if (!piece) return;
  const note = (text: string) => window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
  const f = frameOf(piece);
  const p = new THREE.Vector3(...piece.position);
  if (piece.kind === 'plank' && isUpright(f)) {
    if (benchLegPairNear(all, p, 3.1)) note('Bench legs set. Now lay a plank across them');
    else if (!all.some((o) => o.id !== id && o.kind === 'plank' && isUpright(frameOf(o)) && Math.hypot(o.position[0] - p.x, o.position[2] - p.z) < 1.8)) {
      note('A bench leg. Set a second standing plank beside it');
    }
  } else if (ruleOf(piece.kind).hint) note(ruleOf(piece.kind).hint!);
  else if ((piece.kind ?? 'log') === 'log' && !isUpright(f) && piece.length <= SAWHORSE_MAX_LENGTH && logPairNear(all, p, 3.1)) {
    note('Two sawhorses. Lay a plank flat across them for a bench');
  }
};

export const BuildPreview: React.FC<{ benches: Bench[] }> = ({ benches }) => {
  const { camera } = useThree();
  const { world, rapier } = useRapier();
  const carried = useLogStore((s) => (s.carriedId ? s.logs[s.carriedId] : null));
  /** The ghost shows the bench the boards in hand would make, not the board. */
  const [asBench, setAsBench] = useState(false);
  const size: Furniture | undefined = asBench ? BENCH_SIZE : furnitureOf(carried?.kind);
  /** The outline the gable or the stairs in hand would get here: the ghost is made anew when that changes. */
  const [cut, setCut] = useState<Placement['size']>(undefined);
  const cutKey = useRef('');
  const legs = useRef<(THREE.Mesh | null)[]>([]);
  const ghost = useRef<THREE.Group>(null);
  const placement = useRef<Placement | null>(null);
  // Will the piece stay where it is set? (orange ghost, and it falls when placed)
  const heldRef = useRef(true);
  const probe = useMemo(() => makeGroundProbe(world, rapier), [world, rapier]);
  // Supported pieces, recomputed only when the pieces change.
  const supportCache = useRef<{ logs: unknown; pieces: LogData[] }>({ logs: null, pieces: [] });
  const benchesRef = useRef(benches);
  benchesRef.current = benches;
  const dir = useMemo(() => new THREE.Vector3(), []);

  // Wheel or R steps through the ways this piece can be set down.
  useEffect(() => {
    // One step per press: a held key's auto-repeat skipped past the wanted mode.
    const onKey = (e: KeyboardEvent) => { if (e.code === 'KeyR' && !e.repeat && useLogStore.getState().carriedId) turnPiece(); };
    window.addEventListener('vc-build-rotate', turnPiece);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('vc-build-rotate', turnPiece); window.removeEventListener('keydown', onKey); };
  }, []);

  // Place on request.
  useEffect(() => {
    // Cancelled when there is no place for it: the asker may do something else.
    const onPlace = (e: Event) => {
      const logs = useLogStore.getState();
      const id = logs.carriedId;
      const p = placement.current;
      if (!id || !p || !p.valid) {
        e.preventDefault();
        const wants = p?.why ?? (id && ruleOf(logs.logs[id]?.kind).wants);
        if (p && wants && !p.onBench) window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: wants } }));
        window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 1.6, volume: 0.25 } } }));
        return;
      }
      const making = logs.logs[id]?.kind === 'plank' && placeModeOf(logs, useBuildModeStore.getState()) === 'bench';
      const refuse = (text: string) => window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
      if (making) {
        const boards = boardsForBench(logs.carried.map((c) => logs.logs[c]));
        if (!boards) return;
        if (!heldRef.current) { refuse('A workbench needs firm ground under its feet'); return; }
        const made: LogData = {
          id: `bench_${Date.now()}`, kind: 'bench', state: 'placed', bark: boards[0].bark, feet: p.feet,
          length: BENCH_SIZE.length, radius: BENCH_SIZE.halfWidth,
          position: [p.position.x, p.position.y, p.position.z], rotation: [p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w],
        };
        Object.assign(lastPlaced, { id: made.id, at: performance.now(), made: true });
        logs.removeLogs(boards.map((b) => b.id));
        logs.addLogs([made]);
        // The next boards lie flat again.
        useBuildModeStore.setState(({ modes }) => ({ modes: { ...modes, plank: undefined } }));
        emitImpact({ position: p.position.clone().setY(p.position.y - BENCH_SIZE.height / 2), direction: UP, kind: 'earth', color: '#6b5236', strength: 0.6, floorY: p.position.y - 1.4 });
        return;
      }
      // Nothing holds it there: let go of it and it falls.
      if (!p.onBench && !heldRef.current) {
        logs.updateLog(id, {
          state: 'loose',
          position: [p.position.x, p.position.y + 0.02, p.position.z],
          rotation: [p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w],
        });
        logs.release(id);
        window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Nothing holds it there, so it falls' } }));
        return;
      }
      logs.updateLog(id, {
        state: 'placed',
        position: [p.position.x, p.position.y, p.position.z],
        rotation: [p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w],
        onBench: p.onBench,
        ...(p.swing ? { swing: p.swing, open: false } : {}),
        ...p.size,
        ...(p.feet ? { feet: p.feet } : {}),
      });
      logs.release(id);
      // A neighbour moved to fit (a bench leg driven down to level with this one).
      for (const a of p.adjust ?? []) logs.updateLog(a.id, a.rotation ? { position: a.position, rotation: a.rotation } : { position: a.position });
      Object.assign(lastPlaced, { id, at: performance.now(), made: false });
      const base = p.position.clone();
      base.y -= (furnitureOf(logs.logs[id]?.kind)?.height ?? 0) / 2;
      if (p.onBench) {
        window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.8, volume: 0.6 } } }));
        window.dispatchEvent(new CustomEvent('vc-carpentry-open', { detail: { benchId: p.onBench } }));
        return;
      }
      emitImpact({ position: base, direction: UP, kind: 'earth', color: '#6b5236', strength: 0.6, floorY: base.y - 1 });
      benchHint(id);
      window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.55, volume: 0.9 } } }));
    };
    window.addEventListener('vc-log-place-request', onPlace);
    return () => window.removeEventListener('vc-log-place-request', onPlace);
  }, []);

  /** Firewood held before the mouth of a hearth, with nothing nearer. Its chimney is only something to look past. */
  const forItsFire = (from: THREE.Vector3, way: THREE.Vector3, nearer: number): boolean => {
    const met = world.castRay(new rapier.Ray(from, way), Math.min(3, nearer), true, undefined, undefined, undefined, undefined, (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'hearth');
    const own = met?.collider.parent()?.userData as { id?: string } | undefined;
    return !!met && !!carried && hearthsBuilt.takes(hearthsBuilt.byId(own?.id ?? ''), carried, from.clone().addScaledVector(way, met.timeOfImpact));
  };

  useFrame(() => {
    const g = ghost.current;
    if (!g) return;
    if (!carried) { g.visible = false; placement.current = null; return; }
    camera.getWorldDirection(dir);
    const origin = camera.position;
    const all = useLogStore.getState().logs;
    const hit = world.castRayAndGetNormal(new rapier.Ray(origin, dir), REACH, true, undefined, undefined, undefined, undefined,
      (c: { parent: () => { userData?: unknown } | null }) => {
        const ud = c.parent()?.userData as { type?: string; id?: string } | undefined;
        if (ud?.type === 'terrain') return true;
        // Firewood held before a kiln is for its fire.
        if (ud?.type === 'kiln') return kilns.takes(kilns.byId(ud.id ?? ''), carried);
        return ud?.type === 'log' && all[ud.id ?? '']?.state === 'placed';
      });
    if (!hit) { g.visible = false; placement.current = null; return; }
    const point = new THREE.Vector3().copy(origin).addScaledVector(dir, hit.timeOfImpact);
    const ud = hit.collider.parent()?.userData as { type?: string; id?: string } | undefined;
    if (ud?.type === 'kiln' || forItsFire(origin, dir, hit.timeOfImpact)) { g.visible = false; placement.current = null; return; }
    let target: LogData | undefined = ud?.type === 'log' ? all[ud.id ?? ''] : undefined;
    // A piece already waiting on a bench stands for the bench (it is busy).
    if (target?.onBench) target = all[target.onBench];
    // Between the legs of a bench is still the bench.
    const sight = furnitureInSight(Object.values(all), origin, dir, REACH);
    if (sight && hit.timeOfImpact >= sight.enter && !(target && hit.timeOfImpact <= sight.leave)) target = sight.piece;
    const placed = Object.values(all).filter((l) => l.state === 'placed');
    const mode = placeModeOf(useLogStore.getState(), useBuildModeStore.getState());
    if ((mode === 'bench') !== asBench) setAsBench(mode === 'bench');
    const p = computePlacement({
      carried,
      mode,
      eye: origin,
      point,
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      target,
      view: dir.clone(),
      placed,
      benches: benchesRef.current,
      groundAt: (x, z) => probe(x, z, point.y) ?? TerrainService.getHeightAt(x, z),
    });
    placement.current = p;
    if (supportCache.current.logs !== all) {
      const placedNow = Object.values(all).filter((l) => l.state === 'placed');
      const held = supportedSet(placedNow, probe);
      supportCache.current = { logs: all, pieces: placedNow.filter((l) => held.has(l.id)) };
    }
    heldRef.current = !!p.onBench || isHeld({
      ...carried, ...p.size, ...(mode === 'bench' ? { kind: 'bench' as const, length: BENCH_SIZE.length, radius: BENCH_SIZE.halfWidth } : {}), ...(p.feet ? { feet: p.feet } : {}), state: 'placed', onBench: p.onBench,
      position: [p.position.x, p.position.y, p.position.z],
      rotation: [p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w],
    }, supportCache.current.pieces, probe);
    g.visible = true;
    g.position.copy(p.position);
    g.quaternion.copy(p.rotation);
    const cutToSize = p.size && (p.size.peak || p.size.rise) ? p.size : null;
    const key = cutToSize ? [cutToSize.length, cutToSize.radius, cutToSize.rise ?? 0, ...(cutToSize.peak ?? [])].map((v) => v.toFixed(3)).join() : '';
    if (key !== cutKey.current) { cutKey.current = key; setCut(key ? p.size : undefined); }
    // A window stretches to the hole it is held at.
    if (cutToSize) g.scale.set(1, 1, 1);
    else g.scale.set(p.size ? p.size.radius / carried.radius : 1, p.size ? p.size.length / carried.length : 1, 1);
    // Each leg down to the ground under it.
    const f = mode === 'bench' ? BENCH_SIZE : furnitureOf(carried.kind);
    if (f && p.feet) legs.current.forEach((leg, k) => {
      if (!leg) return;
      const tall = f.height - f.top + p.feet![k];
      leg.scale.z = tall;
      leg.position.z = f.height / 2 - f.top - tall / 2;
    });
    const tone = !p.valid ? '#b4745f' : p.onBench ? '#e0b86a' : !heldRef.current ? '#e08a3c' : '#9dbd62';
    ghostMaterial.color.set(tone);
    ghostMaterial.emissive.set(tone);
  });

  const geo = useMemo(() => (carried ? ghostGeometry(asBench ? { ...carried, kind: 'bench' } : carried.peak || carried.rise ? { ...carried, ...cut } : carried) : null), [carried?.id, carried?.length, carried?.radius, carried?.kind, asBench, (carried?.peak || carried?.rise) && cut]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { geo?.dispose(); }, [geo]);

  return (
    <group ref={ghost} visible={false}>
      {geo && <mesh geometry={geo} material={ghostMaterial} renderOrder={3} />}
      {geo && size && size.legs.map(({ foot }, k) => (
        <mesh key={k} ref={(m) => { legs.current[k] = m; }} position={[foot[0], foot[1], 0]} material={ghostMaterial} renderOrder={3}>
          <boxGeometry args={[0.13, 0.1, 1]} />
        </mesh>
      ))}
    </group>
  );
};
