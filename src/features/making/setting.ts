import * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';
import type { useRapier } from '@react-three/rapier';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { isBoard, isFitted } from '@features/building/logic/pieces';
import { useWorldStore, type EntityData } from '@/state/WorldStore';
import { emitGroveEvent } from '@features/grove/groveEvents';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { healedLand } from '@features/terrain/logic/healedLand';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { type Clear, badPlace, noPair } from './nestBox';
import { CAGE_FOOT, FLAT_ROOM, HOOK, MADE, WALL_ROOM, type SetItem } from './makings';

type Rapier = ReturnType<typeof useRapier>['rapier'];
/** How a made thing is held where it is. */
export type Held = 'under' | 'side' | 'ground';
const UP = new THREE.Vector3(0, 1, 0);
/** What it can stand on or hang from. */
const FIXED = new Set(['terrain', 'log', 'flora_tree', 'fallen_tree', 'standing_stone', 'geode', 'hearth']);
const REACH = 3.6;
/** Steeper than this a round log is met from above or below, not from the side. */
const ROUND = 0.85, STANDS = 0.5;
/** A beam is no deeper than this below where one looks at it (m). */
const BEAM = 0.45;

export interface Place { position: THREE.Vector3; rotation: THREE.Quaternion; held: Held }

const turned = (angle: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(UP, angle);

/** Where it goes on a face met at `point`, or why it cannot. Pure. */
export const placeOn = (item: SetItem, point: THREE.Vector3, normal: THREE.Vector3, look: THREE.Vector3): Place | string => {
  const use = MADE[item].use, facing = Math.atan2(-look.x, -look.z);
  if (use === 'burn') {
    // Like any torch: its foot on the face, leaning up from a wall.
    const axis = normal.clone();
    if (Math.abs(axis.y) < 0.6) axis.add(UP).normalize();
    return { position: point.clone().addScaledVector(normal, 0.02), rotation: new THREE.Quaternion().setFromUnitVectors(UP, axis), held: normal.y > 0.5 ? 'ground' : 'side' };
  }
  if (use === 'stand') {
    if (normal.y < 0.5) return 'Plant it in the ground';
    // Nobody plants a stick quite upright.
    const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, facing, -0.04, 'YXZ'));
    return { position: point.clone(), rotation: lean, held: 'ground' };
  }
  if (normal.y < -0.5 && item === ItemType.ANTLERS) return 'Hang them on the side of a wall';
  if (item === ItemType.NESTBOX && Math.abs(normal.y) > 0.5) return 'Hang it on a trunk or the side of a wall';
  if (normal.y < -0.5) return { position: point.clone().addScaledVector(UP, -HOOK), rotation: turned(facing), held: 'under' };
  if (normal.y <= 0.5) {
    const out = normal.clone().setY(0).normalize();
    return { position: point.clone().addScaledVector(out, 'flat' in MADE[item] ? FLAT_ROOM : WALL_ROOM).addScaledVector(UP, -HOOK), rotation: turned(Math.atan2(out.x, out.z)), held: 'side' };
  }
  return 'stands' in MADE[item]
    ? { position: point.clone().addScaledVector(UP, CAGE_FOOT), rotation: turned(facing), held: 'ground' }
    : 'Hang it from a beam, a wall or a trunk';
};

const COLD = new Set(['SNOW', 'ICE_SPIKES', 'DESERT', 'RED_DESERT']);
/** Why no firefly comes to a place, if none does. */
export const noFireflies = (p: THREE.Vector3): string | null => {
  if (TerrainService.getHeightAt(p.x, p.z) > p.y + 4) return 'Fireflies do not come down here. Hang the cage under the open sky';
  return COLD.has(BiomeManager.getBiomeAt(p.x, p.z)) && healedLand.at(p.x, p.z) < 0.3 ? 'No firefly lives in this land. Hang the cage where there is grass' : null;
};

/** Wood or stone nearer along a look than `reach`: a wall, a table, a trunk. */
export const woodAhead = (world: World, rapier: Rapier, eye: THREE.Vector3, look: THREE.Vector3, reach: number): { point: THREE.Vector3; normal: THREE.Vector3 } | null => {
  const hit = world.castRayAndGetNormal(new rapier.Ray(eye, look), reach, true, undefined, undefined, undefined, undefined, (c) => typeOf(c) !== 'terrain' && FIXED.has(typeOf(c)));
  return hit && { point: eye.clone().addScaledVector(look, hit.timeOfImpact), normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) };
};

const typeOf = (c: { parent: () => { userData?: unknown } | null }): string => (c.parent()?.userData as { type?: string } | undefined)?.type ?? '';

/** The thing in the hand is set where the player looks (`wood`: how far it is to a bough as it is drawn). A word is given where it cannot be. */
export const setInPlace = (item: SetItem, world: World, rapier: Rapier, eye: THREE.Vector3, look: THREE.Vector3, wood?: Clear): boolean => {
  const say = (text: string) => window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
  const hit = world.castRayAndGetNormal(new rapier.Ray(eye, look), REACH, true, undefined, undefined, undefined, undefined, (c) => FIXED.has(typeOf(c)));
  if (!hit) { say(MADE[item].use === 'hang' ? 'Hang it from a beam, a wall or a trunk within reach' : 'Look at the ground within reach'); return false; }
  const point = eye.clone().addScaledVector(look, hit.timeOfImpact), normal = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
  // The logs of a wall are round: their upper curve is still the wall, and what hangs there hangs before their widest line.
  const on = hit.collider.parent()?.userData as { type?: string; id?: string } | undefined, log = on?.type === 'log' ? useLogStore.getState().logs[on.id ?? ''] : undefined;
  if (MADE[item].use === 'hang' && log && !isBoard(log.kind) && !isFitted(log.kind) && normal.y > -ROUND && normal.y < ('stands' in MADE[item] ? STANDS : ROUND)) {
    const side = Math.hypot(normal.x, normal.z);
    normal.setY(0).divideScalar(side);
    point.addScaledVector(normal, log.radius * (1 - side));
  }
  // The side of a beam with air under it: it hangs below, not on a peg.
  if (MADE[item].use === 'hang' && !('flat' in MADE[item]) && normal.y >= -0.5 && normal.y < 0.7 && look.y > 0) {
    const below = point.clone().addScaledVector(normal, -0.09).addScaledVector(UP, -BEAM);
    const up = world.castRayAndGetNormal(new rapier.Ray(below, UP), BEAM + 0.05, true, undefined, undefined, undefined, undefined, (c) => FIXED.has(typeOf(c)));
    if (up && up.timeOfImpact > 0.02 && up.normal.y < -0.3) { point.copy(below).addScaledVector(UP, up.timeOfImpact); normal.set(0, -1, 0); }
  }
  const place = placeOn(item, point, normal, look);
  if (typeof place === 'string') { say(place); return false; }
  if (item === ItemType.NESTBOX) {
    const bad = badPlace(place.position, place.rotation, (from, way, reach) => world.castRay(new rapier.Ray(from, way), reach, true, undefined, undefined, undefined, undefined, (c) => FIXED.has(typeOf(c)))?.timeOfImpact ?? reach, wood);
    if (bad) { say(bad); return false; }
  }
  const pack = useInventoryStore.getState();
  if (pack.getItemCount(item) < 1) return false;
  useWorldStore.getState().addEntity({ id: Math.random().toString(36).slice(2, 11), type: item, ...place });
  pack.removeItem(item, 1);
  if (item === ItemType.NESTBOX) say(noPair(place.position) ?? 'Now keep a few steps away. By day a pair will find it');
  if (item === ItemType.LANTERN) { const none = noFireflies(place.position); if (none) say(none); }
  if (item === ItemType.PITCH) emitGroveEvent({ type: 'torch-placed' });
  window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 1.35, volume: 0.3 } } }));
  return true;
};

/** Is what it hangs from or stands on still there? */
export const stillHeld = (e: EntityData, world: World, rapier: Rapier): boolean => {
  if (!e.held || !e.rotation) return true;
  const from = e.position.clone(), way = new THREE.Vector3(0, -1, 0);
  let reach = 0.6;
  if (e.type === ItemType.PITCH || e.type === ItemType.TORCH) { from.addScaledVector(UP.clone().applyQuaternion(e.rotation), 0.15); if (e.held === 'side') way.set(0, -1, 0).applyQuaternion(e.rotation); }
  else if (e.held === 'under') { from.y += HOOK - 0.12; way.y = 1; reach = 0.4; }
  else if (e.held === 'side') { from.y += HOOK; way.set(0, 0, -1).applyQuaternion(e.rotation); reach = WALL_ROOM + 0.3; }
  else from.y += 0.25;
  return !!world.castRay(new rapier.Ray(from, way), reach, true, undefined, undefined, undefined, undefined, (c) => FIXED.has(typeOf(c)));
};

/** The one looked at: near the middle of the view and in reach. */
export const setThingAhead = (eye: THREE.Vector3, look: THREE.Vector3, reach: number): { thing: EntityData; t: number; off: number } | null => {
  let best: { thing: EntityData; t: number; off: number } | null = null;
  const a = new THREE.Vector3(), axis = new THREE.Vector3();
  for (const thing of useWorldStore.getState().entities.values()) {
    if (!(thing.type in MADE)) continue;
    const use = MADE[thing.type as SetItem].use;
    // What hangs on the far side of a wall, however thin the wall is.
    if (use === 'hang' && thing.held === 'side' && thing.rotation && a.copy(eye).sub(thing.position).dot(axis.set(0, 0, 1).applyQuaternion(thing.rotation)) < 0) continue;
    // Long things are looked at anywhere along them.
    axis.copy(UP); if (thing.rotation) axis.applyQuaternion(thing.rotation);
    for (const along of thing.type === ItemType.ANTLERS ? [0.2, 0.4, 0.6] : thing.type === ItemType.NESTBOX ? [0.1, 0.2, 0.3] : use === 'hang' ? [-0.1, 0.05] : use === 'stand' ? [0.2, 0.5, 0.8] : [0.1, 0.35, 0.55]) {
      const t = a.copy(thing.position).addScaledVector(axis, along).sub(eye).dot(look);
      if (t < 0 || t > reach) continue;
      const off = a.addScaledVector(look, -t).length();
      if (off < Math.min(0.24, best?.off ?? 1)) best = { thing, t, off };
    }
  }
  return best;
};
