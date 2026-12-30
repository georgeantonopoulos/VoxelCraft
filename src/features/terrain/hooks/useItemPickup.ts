import { FORAGE, MADE, foundLine, isMade, isTorch, type ForageKind, type MadeItem } from '@features/making/makings';
import { flowerAhead, liftFlower } from '@features/garden/gardening';
import { fruitAhead, pick } from '@features/food/brambles';
import { friends } from '@features/creatures/wildlife/friends';
import { mount } from '@features/riding/riding';
import { forageAhead, forageLying } from '@features/making/ForageLying';
import { gain, tellOnce } from '@features/making/atHand';
import { LEFT, nestIn, setNest } from '@features/making/nestBox';
import { setThingAhead } from '@features/making/setting';
import { furnitureInSight } from '@features/building/logic/furniture';
import { furnitureOf } from '@features/building/logic/pieces';
import { findBenches } from '@features/building/logic/benches';
import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';

import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { useInventoryStore } from '@state/InventoryStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { useWorldStore } from '@state/WorldStore';
import { saveGroundPickup, GroundItemType } from '@state/WorldDB';
import { getItemColor, getItemMetadata } from '@features/interaction/logic/ItemRegistry';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';
import {
  buildChunkLocalHotspots,
  buildFloraHotspots,
  isPhysicsItemCollider,
  rayHitsFlora,
  rayHitsGeneratedGroundPickup,
  rayHitsGeneratedLuminaFlora,
  rayHitsTorch,
  getMaterialColor,
  sampleMaterialAtWorldPoint,
} from '@features/terrain/logic/raycastUtils';
import { ChunkState, ItemType, CustomTool, MaterialType } from '@/types';
import { useLogStore, pieceHalfDepth } from '@/state/LogStore';
import { reachBelow } from '@features/building/logic/pieces';
import { loadSummary } from '@features/building/buildModeStore';
import { collapseUnsupportedNear } from '@features/building/collapse';
import { makeGroundProbe } from '@features/building/groundProbe';
import { roomToSetDown } from '@features/building/setDown';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { hand, lyingOnGround, weightOf, type Lying } from '@features/interaction/logic/pickup';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { ropes } from '@features/rope/ropes';
import { rafts } from '@features/raft/rafts';
import { ladders } from '@features/rope/ladders';
import { findAhead, findsLying } from '@features/grove/FindsLying';
import type { FindKind } from '@features/grove/finds';
import { journal, PAGES } from '@features/grove/journal';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { useGroveStore } from '@state/GroveStore';
import { toolDisplayName } from '@features/interaction/logic/ToolCapabilities';

export interface PickupEffect {
  id: string;
  /** How it lay before it was taken. */
  from: Lying;
  item?: ItemType;
  /** A picked-up crafted tool flies as itself. */
  tool?: CustomTool;
  /** A small old thing, for the field notes. */
  find?: FindKind;
  /** A find for the pouch. */
  forage?: ForageKind;
}

interface UseItemPickupArgs {
  chunkDataRef: MutableRefObject<Map<string, ChunkState>>;
  queueVersionIncrement: (key: string) => void;
  setPickupEffects: Dispatch<SetStateAction<PickupEffect[]>>;
}

/** A look this near a loose thing still means it (m). */
const NEAR_IT = 0.05;
/** What a small old thing cannot be taken up through. */
const BEFORE_IT = new Set(['terrain', 'standing_stone', 'geode', 'log', 'flora_tree', 'fallen_tree']);
const standing = (position: THREE.Vector3, quaternion = new THREE.Quaternion()): Lying => ({ position, quaternion, scale: new THREE.Vector3(1, 1, 1) });

type Physics = ReturnType<typeof useRapier>;
/** The loose thing looked at; a thin one need not be met by a hair. */
const physicsItemAhead = (world: Physics['world'], rapier: Physics['rapier'], camera: THREE.Camera, origin: THREE.Vector3, dir: THREE.Vector3, reach: number) => {
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  for (const [x, y] of [[0, 0], [NEAR_IT, 0], [-NEAR_IT, 0], [0, NEAR_IT], [0, -NEAR_IT]]) {
    const hit = world.castRay(new rapier.Ray(origin.clone().addScaledVector(side, x).addScaledVector(up, y), dir), reach, true, undefined, undefined, undefined, undefined,
      // A fire is not taken up; a plant that was set down is an entity of the world (setAhead).
      (c) => isPhysicsItemCollider(c) && ![ItemType.FIRE, ItemType.FLORA].includes((c.parent()?.userData as { type: ItemType }).type));
    const body = hit?.collider.parent();
    if (hit && body) return { t: hit.timeOfImpact, body };
  }
  return null;
};
/** The torch or plant looked straight at, and how far along the look it stands. */
const setAhead = (origin: THREE.Vector3, dir: THREE.Vector3, reach: number): { t: number; off: number; id: string; type: ItemType; position: THREE.Vector3 } | null => {
  let best: ReturnType<typeof setAhead> = null;
  const to = new THREE.Vector3(), axis = new THREE.Vector3();
  for (const e of useWorldStore.getState().entities.values()) {
    if (e.type !== ItemType.TORCH && e.type !== ItemType.FLORA) continue;
    const p = e.bodyRef?.current?.translation() ?? e.position;
    axis.set(0, 1, 0);
    if (e.rotation) axis.applyQuaternion(e.rotation);
    for (const along of e.type === ItemType.TORCH ? [0.08, 0.28, 0.48] : [-0.15, 0, 0.15]) {
      const t = to.set(p.x, p.y, p.z).addScaledVector(axis, along).sub(origin).dot(dir);
      const off = to.addScaledVector(dir, -t).length();
      if (t > 0 && t < Math.min(reach, best && best.id !== e.id ? best.t : Infinity) && off < Math.min(e.type === ItemType.TORCH ? 0.13 : 0.17, best?.id === e.id ? best.off : 1)) best = { t, off, id: e.id, type: e.type, position: new THREE.Vector3(p.x, p.y, p.z) };
    }
  }
  return best;
};

/**
 * Owns the complete Q-pickup transaction: targeting, world mutation,
 * persistence, inventory updates, and player feedback.
 */
export function useItemPickup({
  chunkDataRef,
  queueVersionIncrement,
  setPickupEffects,
}: UseItemPickupArgs): void {
  const { camera } = useThree();
  const { world, rapier } = useRapier();

  useEffect(() => {
    let lastPickupMs = 0;

    const attemptPickup = (again = false) => {
      const now = performance.now();
      if (now - lastPickupMs < 160) return; // Debounce to avoid repeats on key hold
      lastPickupMs = now;

      const origin = camera.position.clone();
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      // Arm's reach (it was 10 m: things vanished from across a clearing).
      const maxDist = 4.0;

      // Both hands are on a rope: Q is for that.
      if (ropes.inHand) {
        const mine = ropes.forTaking(origin, dir);
        if (mine) ropes.takeBack(mine.rope);
        return;
      }

      // Onto the back of a stag, and down again; with wood in the arms Q is for the wood.
      if ((mount.on || !useLogStore.getState().carriedId) && !again && friends.ride(origin, dir)) return;

      const packed = useInventoryStore.getState();
      const heldBefore = packed.inventorySlots[packed.selectedSlotIndex] ?? null;

      /** Everything that follows once the thing is taken: into an empty hand, else into the pack. */
      const take = (from: Lying, item: ItemType | CustomTool, name: string, color: string, fromGround = false) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const slotItem = typeof item === 'object' ? item.id : item;
        const st = useInventoryStore.getState();
        if (!heldBefore) {
          const slot = st.inventorySlots.findIndex((s) => s === slotItem);
          if (slot !== -1) st.setSelectedSlotIndex(slot);
        }
        const after = useInventoryStore.getState();
        // The torch rises in the other hand by itself.
        if (!isTorch(item) && heldBefore !== slotItem && after.inventorySlots[after.selectedSlotIndex] === slotItem) hand.incoming = id;
        hand.stoop = THREE.MathUtils.clamp((origin.y - from.position.y - 0.4) / 1.4, 0, 1) * (0.6 + 0.4 * weightOf(item));
        if (fromGround && item === ItemType.STONE) {
          // It sat in the soil: a few crumbs come up with it.
          const soil = sampleMaterialAtWorldPoint(chunkDataRef.current, from.position.clone().add(new THREE.Vector3(0, -0.4, 0)));
          emitImpact({ position: from.position.clone(), kind: 'earth', color: getMaterialColor(soil === MaterialType.GRASS ? MaterialType.DIRT : soil), strength: 0.2, dust: false, floorY: from.position.y - 0.03 });
        }
        setPickupEffects((prev) => [...prev, typeof item === 'object' ? { id, from, tool: item } : { id, from, item }]);
        window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: typeof item === 'object' ? 'tool' : item, fromGround } }));
        window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name, color, amount: 1 } }));
      };

      // A raft comes apart; what lies on it is taken first.
      const raft = useLogStore.getState().carried.length ? null : rafts.aimed(world, rapier, origin, dir);
      if (raft && !((physicsItemAhead(world, rapier, camera, origin, dir, maxDist)?.t ?? Infinity) < raft.t + 0.05)) { rafts.undo(raft.raft); return; }

      // What is hung on a build is looked at before the build.
      const set = useLogStore.getState().carried.length ? null : setThingAhead(origin, dir, maxDist);
      const wall = set && world.castRay(new rapier.Ray(origin, dir), maxDist, true, undefined, undefined, undefined, undefined,
        (c) => BEFORE_IT.has((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
      const loose = physicsItemAhead(world, rapier, camera, origin, dir, maxDist), stood = setAhead(origin, dir, maxDist);
      // Where things stand close together, the one nearest the middle of the view is meant; never one behind the wall.
      const nearer = !!set && [loose && { t: loose.t, off: NEAR_IT }, stood].some((o) => !!o && o.off < set.off - 0.03 && Math.abs(o.t - set.t) < 0.5 && !(wall && wall.timeOfImpact < o.t - 0.05));
      if (set && !nearer && isMade(set.thing.type) && !(wall && wall.timeOfImpact < set.t - 0.25)) {
        const { id, type, position, rotation } = set.thing as { id: string; type: MadeItem; position: THREE.Vector3; rotation?: THREE.Quaternion };
        if (type === ItemType.NESTBOX) {
          const nest = nestIn(set.thing);
          if (nest === 'lived') { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Somebody lives in it. Leave it until the young have flown' } })); return; }
          if (nest === 'old') {
            for (const [kind, n] of Object.entries(LEFT) as [keyof typeof LEFT, number][]) gain(kind, n);
            setNest(id, undefined);
            window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: 'fibre', fromGround: false } }));
            window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'The old nest is out: three feathers and some grass. The next pair can move in' } }));
            return;
          }
        }
        useWorldStore.getState().removeEntity(id);
        packed.addItem(type, 1);
        take(standing(position.clone(), rotation?.clone()), type, MADE[type].name, MADE[type].color);
        if (type === ItemType.LANTERN) tellOnce('cage-open', 'The fireflies go free when the cage is moved. Others will come');
        return;
      }

      // Building pieces are carried in the arms, not pocketed. Q takes up the
      // piece looked at and adds it to the load while it fits (CARRY_CAPACITY);
      // with arms already full of wood only loose pieces are taken, never a
      // piece of a build. Q anywhere else sets the whole load down in a pile.
      const logs = useLogStore.getState();
      const carrying = logs.carried.length > 0;
      const logHit = world.castRay(new rapier.Ray(origin, dir), maxDist, true, undefined, undefined, undefined, undefined,
        (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'log');
      const hitId = (logHit?.collider.parent()?.userData as { id?: string } | undefined)?.id;
      // Between the legs of a bench is still the bench, unless a piece lies there.
      const sight = furnitureInSight(Object.values(logs.logs), origin, dir, maxDist);
      const hitLog = sight && !(logHit && logHit.timeOfImpact <= sight.leave) ? sight.piece : hitId ? logs.logs[hitId] : undefined;
      // A small thing lying on a table or before a wall is meant, not the wood behind it.
      const wood = Math.min(logHit?.timeOfImpact ?? Infinity, sight?.leave ?? Infinity);
      const small = !carrying && !!hitLog && Math.min(loose?.t ?? Infinity, stood?.t ?? Infinity) < wood + 0.05;
      /** On a table things stand close together: there only the one looked straight at is taken. */
      const only = !small ? null : (loose?.t ?? Infinity) <= (stood?.t ?? Infinity) ? 'loose' : 'stood';
      if (hitLog && !small && (hitLog.state === 'loose' || (!carrying && hitLog.state === 'placed'))) {
        const wasPlaced = hitLog.state === 'placed';
        if (logs.pickUp(hitLog.id)) {
          window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.75, volume: 0.45 } } }));
          // The first time wood is taken up, point to the building sketches (once per browser).
          try {
            if (!window.localStorage.getItem('vc-sketch-hint-v1')) {
              window.localStorage.setItem('vc-sketch-hint-v1', '1');
              window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'J opens your old building sketches' } }));
            } else if (!carrying && hitLog.kind === 'plank' && !findBenches(Object.values(logs.logs)).length) {
              window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Take up another board or two for a workbench' } }));
            }
          } catch { /* storage blocked */ }
          // Taken out of a build: what it held up falls.
          if (wasPlaced) collapseUnsupportedNear(makeGroundProbe(world, rapier), new THREE.Vector3(...hitLog.position));
          if (carrying) {
            const st = useLogStore.getState();
            window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: `Carrying ${loadSummary(st.carried.map((c) => st.logs[c]))}` } }));
          }
        } else {
          window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Your arms are full. Q at open ground sets the load down' } }));
        }
        return;
      }
      // Furniture alone in the arms is stood on its feet, ready for use, where
      // there is room for it; anywhere else it is let go of like any load.
      if (logs.carried.length === 1 && furnitureOf(logs.logs[logs.carried[0]]?.kind)) {
        if (window.dispatchEvent(new Event('vc-log-place-request', { cancelable: true }))) return;
      }
      if (carrying) {
        const flat = new THREE.Vector3(dir.x, 0, dir.z);
        if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1);
        flat.normalize();
        // A neat pile, faces up, the first taken up at the bottom.
        const load = logs.carried.map((id) => logs.logs[id]).filter(Boolean);
        const room = roomToSetDown(world, rapier, origin, flat, {
          width: Math.max(...load.map((l) => l.radius)),
          length: Math.max(...load.map((l) => l.length)) / 2,
          height: load.reduce((sum, l) => sum + pieceHalfDepth(l) + reachBelow(l) + 0.03, 0),
        });
        if (!room) {
          window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'No room to set it down here' } }));
          return;
        }
        const { at, rotation: q } = room;
        let lift = 0;
        for (const id of [...logs.carried]) {
          const piece = logs.logs[id];
          if (!piece) continue;
          const half = pieceHalfDepth(piece), below = reachBelow(piece);
          logs.updateLog(id, { state: 'loose', position: [at.x, at.y + lift + below, at.z], rotation: [q.x, q.y, q.z, q.w] });
          logs.release(id);
          lift += below + half + 0.03;
        }
        window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.6, volume: 0.5 } } }));
        return;
      }

      // Pick a single closest target along the ray:
      // 1) placed flora entities (WorldStore)
      // 2) placed torches (WorldStore)
      // 3) generated lumina flora (chunk floraPositions)
      // 4) generated ground pickups (sticks + stones)
      const placedId = only ? (only === 'stood' && stood?.type === ItemType.FLORA ? stood.id : null) : rayHitsFlora(origin, dir, maxDist, 0.55);
      const torchHit = only ? (only === 'stood' && stood?.type === ItemType.TORCH ? stood : null) : rayHitsTorch(origin, dir, maxDist, 0.55);
      const luminaHit = only ? null : rayHitsGeneratedLuminaFlora(chunkDataRef.current, origin, dir, maxDist, 0.55);
      const groundHit = only ? null : rayHitsGeneratedGroundPickup(chunkDataRef.current, origin, dir, maxDist, 0.55);

      // Physics Item Hit (Pickaxe, Shard, Stick, Stone)
      let physicsItemHit: { id: string; type: ItemType; from: Lying; t: number } | null = null;

      const physicsHit = only === 'stood' ? null : loose;
      if (physicsHit) {
        const parent = physicsHit.body;
        const userData = parent.userData as { type?: ItemType; id?: string };
        // Only real thrown/dropped physics items qualify. Placed flora and campfires also
        // carry an item userData type, but they live in WorldStore and have their own
        // pickup branches; treating them as physics items duplicated flora and
        // deleted fires without refunding them.
        const isPhysicsStoreItem = !!userData?.id &&
          usePhysicsItemStore.getState().items.some(i => i.id === userData.id);
        if (userData && userData.id && userData.type && isPhysicsStoreItem) {
          const t = physicsHit.t;
          const p = parent.translation(), r = parent.rotation();
          physicsItemHit = { id: userData.id, type: userData.type, from: standing(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(r.x, r.y, r.z, r.w)), t };
        }
      }

      const removeLumina = (hit: NonNullable<typeof luminaHit>) => {
        const key = hit.key;
        const chunk = chunkDataManager.getChunk(key);
        if (!chunk?.floraPositions) return;
        const positions = chunk.floraPositions;
        if (positions.length < 4) return;

        // Keep array length stable and just "hide" the picked entry.
        // This avoids reindexing artifacts for instanced rendering.
        const next = new Float32Array(positions); // Clone
        // stride 4: x, y, z, type
        next[hit.index + 1] = -10000;

        const updatedChunk = { ...chunk, floraPositions: next, visualVersion: (chunk.visualVersion ?? 0) + 1 };
        chunkDataRef.current.set(key, updatedChunk);
        chunkDataManager.replaceChunk(key, updatedChunk); // Replace entirely (don't merge)
        chunkDataManager.markDirty(key); // Phase 2: Track flora pickup
        queueVersionIncrement(key);
        useWorldStore.getState().setFloraHotspots(key, buildFloraHotspots(next));

        // Persist pickup to IndexedDB so it survives chunk reload
        saveGroundPickup(chunk.cx, chunk.cz, 'flora', hit.index);
      };

      const removeGround = (hit: NonNullable<typeof groundHit>) => {
        const chunk = chunkDataManager.getChunk(hit.key);
        const positions = chunk?.[hit.array];
        if (!chunk || !positions || positions.length < 8) return;
        const next = new Float32Array(positions);

        // Synchronize visuals for optimized layers
        let updatedVisuals: Partial<ChunkState> = {};
        const variant = next[hit.index + 6];
        const seed = next[hit.index + 7];
        // Also store the local position for more reliable matching
        const hitX = next[hit.index + 0];
        const hitY = next[hit.index + 1];
        const hitZ = next[hit.index + 2];

        const updateBuffer = (buf: Float32Array | undefined) => {
          if (!buf) return undefined;
          const nb = new Float32Array(buf);
          // Visual buffer has stride 7: x, y, z, nx, ny, nz, seed
          for (let i = 0; i < nb.length; i += 7) {
            // Match by both seed AND position for reliability
            // (seed alone may have floating-point issues or duplicates)
            const seedMatch = Math.abs(nb[i + 6] - seed) < 0.001;
            const posMatch = Math.abs(nb[i] - hitX) < 0.1 &&
                             Math.abs(nb[i + 1] - hitY) < 0.1 &&
                             Math.abs(nb[i + 2] - hitZ) < 0.1;
            if (seedMatch && posMatch) {
              nb[i + 1] = -10000;
              break;
            }
          }
          return nb;
        };

        if (hit.array === 'stickPositions') {
          if (variant === 0) updatedVisuals.drySticks = updateBuffer(chunk.drySticks);
          else updatedVisuals.jungleSticks = updateBuffer(chunk.jungleSticks);
        } else if (hit.array === 'rockPositions' && chunk.rockDataBuckets) {
          const v = variant as RockVariant;
          updatedVisuals.rockDataBuckets = {
            ...chunk.rockDataBuckets,
            [v]: updateBuffer(chunk.rockDataBuckets[v])!
          };
        }

        next[hit.index + 1] = -10000;
        const updatedChunk = { ...chunk, ...updatedVisuals, [hit.array]: next, visualVersion: (chunk.visualVersion ?? 0) + 1 };
        chunkDataRef.current.set(hit.key, updatedChunk);
        chunkDataManager.replaceChunk(hit.key, updatedChunk); // Replace entirely (don't merge)
        chunkDataManager.markDirty(hit.key); // Phase 2: Track stick/rock pickup
        queueVersionIncrement(hit.key);

        if (hit.array === 'stickPositions') {
          useWorldStore.getState().setStickHotspots(hit.key, buildChunkLocalHotspots(chunk.cx, chunk.cz, next));
        } else {
          useWorldStore.getState().setRockHotspots(hit.key, buildChunkLocalHotspots(chunk.cx, chunk.cz, next));
        }

        // Persist pickup to IndexedDB so it survives chunk reload
        const itemType: GroundItemType = hit.array === 'stickPositions' ? 'stick' : 'rock';
        saveGroundPickup(chunk.cx, chunk.cz, itemType, hit.index);
      };

      let fromGround = false;
      let picked: Lying | null = null;
      let pickedItem: ItemType | null = null;

      // Determine closest along ray (torch vs flora vs lumina).
      const tTorch = torchHit?.t ?? Infinity;
      const tPhysics = physicsItemHit?.t ?? Infinity;

      const entPlaced = placedId ? useWorldStore.getState().entities.get(placedId) : null;
      const pPlaced = entPlaced?.bodyRef?.current ? entPlaced.bodyRef.current.translation() : entPlaced?.position;
      const placedPos = pPlaced ? new THREE.Vector3(pPlaced.x, pPlaced.y, pPlaced.z) : null;
      const tPlaced = placedPos ? placedPos.clone().sub(origin).dot(dir) : Infinity;
      const tLumina = luminaHit?.t ?? Infinity;
      const tGround = groundHit?.t ?? Infinity;

      // A rope or its hook: looked at more nearly than anything else in reach, or simply still in the hands.
      const rope = ropes.forTaking(origin, dir), others = Math.min(tPhysics, tTorch, tPlaced, tLumina, tGround);
      if (rope && (rope.off < 0.12 || rope.t <= others)) { ropes.takeBack(rope.rope); return; }

      const ahead = findAhead(origin, dir, maxDist), forage = forageAhead(origin, dir, maxDist);
      /** Neither earth nor stone nor a build between the eye and it. */
      const open = (to: THREE.Vector3): boolean => {
        const way = to.clone().sub(origin), far = way.length();
        return !world.castRay(new rapier.Ray(origin, way.normalize()), Math.max(0, far - 0.12), true, undefined, undefined, undefined, undefined,
          (c) => BEFORE_IT.has((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
      };
      // A ladder is long and lies behind much that is looked at: only where nothing else is meant.
      const ladder = ladders.aimed(origin, dir), rest = Math.min(others, ahead?.t ?? Infinity, forage?.t ?? Infinity);
      if (ladder && ladder.t <= rest && (ladder.off < 0.12 || rest === Infinity) && open(ladder.at)) { ladders.takeUp(ladder.ladder); return; }
      // Looked straight at, it goes before a stick that only lies nearer.
      if (ahead && (ahead.off < 0.1 || ahead.t <= Math.min(tPhysics, tTorch, tPlaced, tLumina, tGround)) && open(ahead.find.at.position)) {
        const { spot, kind, at } = ahead.find;
        if (!journal.write({ page: kind, spot, land: BiomeManager.getBiomeAt(at.position.x, at.position.z), at: Date.now() })) return;
        findsLying.take(spot);
        hand.stoop = THREE.MathUtils.clamp((origin.y - at.position.y - 0.4) / 1.4, 0, 1) * 0.6;
        setPickupEffects((prev) => [...prev, { id: `find-${spot}`, from: at, find: kind }]);
        window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: ItemType.SHARD, fromGround: true } }));
        useGroveStore.getState().announce({ kind: 'discovery', title: PAGES[kind].name, detail: 'New in your field notes' });
        return;
      }

      if (forage && (forage.off < 0.14 || forage.t <= Math.min(tPhysics, tTorch, tPlaced, tLumina, tGround)) && open(forage.lies.at.position.clone().add(new THREE.Vector3(0, 0.08, 0)))) {
        const { place: { key, kind }, at } = forage.lies;
        forageLying.take(key);
        hand.stoop = THREE.MathUtils.clamp((origin.y - at.position.y - 0.4) / 1.4, 0, 1) * 0.6;
        // The great shell and the seeds: into the pack, and into the hand.
        if (isMade(kind)) {
          packed.addItem(kind, 1);
          take(at, kind, MADE[kind].name, MADE[kind].color, true);
          tellOnce(kind, foundLine(kind)!);
          return;
        }
        setPickupEffects((prev) => [...prev, { id: `${key}-${Date.now()}`, from: at, forage: kind }]);
        window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: kind, fromGround: true } }));
        window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name: FORAGE[kind].name, color: FORAGE[kind].color, amount: 1 } }));
        gain(kind);
        return;
      }

      const fruit = fruitAhead(origin, dir, maxDist);
      const nearest = Math.min(tPhysics, tTorch, tPlaced, tLumina, tGround);
      // What lies at the foot of the bush is meant when it is looked at, not the bush.
      if (fruit && (nearest === Infinity || (fruit.off < 0.25 && fruit.t <= nearest)) && open(fruit.at)) {
        pick(fruit.bush);
        packed.addItem(ItemType.BERRIES, 1);
        take(standing(fruit.at), ItemType.BERRIES, MADE[ItemType.BERRIES].name, MADE[ItemType.BERRIES].color);
        window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'leaves', loudness: 0.5 } }));
        tellOnce('berries', foundLine(ItemType.BERRIES)!);
        return;
      }

      // A flower comes up with its root; whatever else lies there is meant first.
      const flower = flowerAhead(origin, dir);
      if (flower && (nearest === Infinity || (flower.off < 0.05 && flower.t < nearest)) && open(flower.at)) {
        const { item, flower: { x, y, z } } = flower;
        liftFlower(flower);
        packed.addItem(item, 1);
        take(standing(new THREE.Vector3(x, y + 0.05, z)), item, MADE[item].name, MADE[item].color, true);
        tellOnce('lifted', foundLine(item)!);
        return;
      }

      if (tPhysics <= tTorch && tPhysics <= tPlaced && tPhysics <= tLumina && tPhysics <= tGround && physicsItemHit) {
        // Physics Item Pickup
        picked = physicsItemHit.from;
        const physicsStore = usePhysicsItemStore.getState();
        const itemData = physicsStore.items.find(i => i.id === physicsItemHit!.id);

        physicsStore.removeItem(physicsItemHit.id);

        if (itemData?.customToolData) {
          useInventoryStore.getState().addCustomTool(itemData.customToolData);
          take(picked, itemData.customToolData, toolDisplayName(itemData.customToolData), getItemColor(itemData.customToolData.baseType));
          return;
        } else if (physicsItemHit.type === ItemType.PICKAXE) {
          useInventoryStore.getState().setHasPickaxe(true);
          const metadata = getItemMetadata(ItemType.PICKAXE);
          take(picked, ItemType.PICKAXE, metadata?.name ?? 'Pickaxe', metadata?.color ?? '#aaaaaa');
          return;
        } else {
          pickedItem = physicsItemHit.type;
        }
      }
      else if (tTorch <= tPlaced && tTorch <= tLumina && tTorch <= tGround && torchHit) {
        pickedItem = ItemType.TORCH;
        picked = standing(torchHit.position);
        useWorldStore.getState().removeEntity(torchHit.id);
      } else if (tGround <= tPlaced && tGround <= tLumina && groundHit) {
        const data = chunkDataManager.getChunk(groundHit.key)?.[groundHit.array];
        const item = groundHit.array === 'stickPositions' ? ItemType.STICK : ItemType.STONE, i = groundHit.index;
        picked = data
          ? lyingOnGround(item, groundHit.position, new THREE.Vector3(data[i + 3], data[i + 4], data[i + 5]), data[i + 7])
          : standing(groundHit.position);
        pickedItem = item;
        fromGround = true;
        removeGround(groundHit);
      } else if (placedId && luminaHit) {
        if (placedPos) {
          if (tPlaced <= luminaHit.t) {
            picked = standing(placedPos);
            pickedItem = ItemType.FLORA;
            useWorldStore.getState().removeEntity(placedId);
          } else {
            picked = standing(luminaHit.position);
            pickedItem = ItemType.FLORA;
            removeLumina(luminaHit);
          }
        } else {
          // Fallback: treat as lumina if we can't read the placed entity position.
          picked = standing(luminaHit.position);
          pickedItem = ItemType.FLORA;
          removeLumina(luminaHit);
        }
      } else if (placedId) {
        const ent = useWorldStore.getState().entities.get(placedId);
        const p = ent?.bodyRef?.current ? ent.bodyRef.current.translation() : ent?.position;
        if (p) {
          picked = standing(new THREE.Vector3(p.x, p.y, p.z));
        }
        pickedItem = ItemType.FLORA;
        useWorldStore.getState().removeEntity(placedId);
      } else if (luminaHit) {
        picked = standing(luminaHit.position);
        pickedItem = ItemType.FLORA;
        removeLumina(luminaHit);
      }

      if (picked && pickedItem) {
        useInventoryStore.getState().addItem(pickedItem, 1);
        const metadata = getItemMetadata(pickedItem);
        take(picked, pickedItem, metadata?.name ?? 'Item', metadata?.color ?? '#ffffff', fromGround);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyQ') return;
      // Keyboard pickup is only active during pointer-locked gameplay.
      if (!isPointerCaptured()) return;
      e.preventDefault();
      // Held down, it goes on gathering, but gets on and off nobody's back.
      if (e.repeat && mount.on) return;
      attemptPickup(e.repeat);
    };

    const handleTouchPickup = () => attemptPickup();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('vc-item-pickup-request', handleTouchPickup);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('vc-item-pickup-request', handleTouchPickup);
    };
  }, [camera, chunkDataRef, queueVersionIncrement, rapier, setPickupEffects, world]);
}
