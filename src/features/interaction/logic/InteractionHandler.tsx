import { lower, useGlass, useSpyglass } from '@features/spyglass/spyglass';
import { burners } from '@features/air/burners';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { foodOf, isSet } from '@features/making/makings';
import { plantInHand } from '@features/garden/gardening';
import { eatInHand } from '@features/food/eating';
import { tellOnce } from '@features/making/atHand';
import { feasts, useBirdTable } from '@features/creatures/wildlife/feasts';
import { fishing } from '@features/food/fishingHand';
import { kilns } from '@features/kiln/kilns';
import { hearthsBuilt } from '@features/hearth/hearths';
import { burning } from '@features/hearth/hearth';
import { roomIn } from '@features/hearth/room';
import { alight } from '@features/kiln/kiln';
import { rafts } from '@features/raft/rafts';
import { toDrawnWood } from '@features/flora/logic/drawnWood';
import { setInPlace } from '@features/making/setting';
import { HAND, bellAhead, ringBell } from '@features/making/bell';
import { blowConch } from '@features/visitors/visits';
import { blowWhistle } from '@features/making/whistle';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { isEdge } from '@features/crafting/CraftingData';
import React, { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { friends } from '@features/creatures/wildlife/friends';
import { useInventoryStore } from '@state/InventoryStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { useWorldStore } from '@state/WorldStore';
import { Vector3 } from 'three';
import { ItemType } from '@/types';
import { useInputStore } from '@/state/InputStore';
import { openStump } from '@features/crafting/openCrafting';
import { isCarpentryOpen } from '@/state/CarpentryStore';
import { isSketchbookOpen } from '@/state/SketchbookStore';
import { isCommandOpen } from '@/state/CommandStore';
import { useSettingsStore } from '@state/SettingsStore';
import { useRapier } from '@react-three/rapier';
import { emitSpark } from '../components/SparkSystem';
import { emitImpact } from '../components/ImpactFX';
import { useEntityHistoryStore } from '@/state/EntityHistoryStore';
import { useLogStore } from '@/state/LogStore';
import { UP, frameOf, lyingQuat } from '@features/building/logic/pieceFrame';
import { furnitureOf } from '@features/building/logic/pieces';
import { lastStood, playerState } from '@core/player/PlayerState';
import { tryUseBuildPiece } from '@features/building/useBuildPiece';
import { isHook } from '@features/rope/rope';
import { ropes } from '@features/rope/ropes';
import { ladders } from '@features/rope/ladders';
import { cutGrass, stripBark } from '@features/rope/fibre';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { COPPER_WORDS } from '@features/making/atHand';

/** Horizontal distance from the eye at which thrown items spawn (capsule radius 0.4 + item size). */
const THROW_SPAWN_CLEARANCE = 0.8;
/** Looking down at least this steeply at ground this near (m) sets a thing down instead of throwing it. */
const SET_DOWN_LOOK = -0.4;
const SET_DOWN_REACH = 3;
/** From how high it is let go over the ground, and over wood: a shelf is narrow, what tumbles rolls off (m). */
const LET_GO = 0.3, LET_GO_ON_WOOD = 0.13;
/** Half a stick, less what may stand out over the end of a table (m). */
const HALF_A_STICK = 0.3;

/** The hand strikes, where no action of its own says so. */
const swing = (): void => { window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'SMASH' } })); };

/** The first stone laid down: how a fire is made (once per browser). */
const tellOfFire = () => {
  try {
    if (window.localStorage.getItem('vc-fire-hint-v1')) return;
    window.localStorage.setItem('vc-fire-hint-v1', '1');
  } catch { return; }
  window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Lay four sticks round the stone and strike it with another stone to light a fire' } }));
};
import { useCraftingStore } from '@/state/CraftingStore';
import { getToolCapabilities } from './ToolCapabilities';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { STRIKE_CONTACT_MS } from '@features/terrain/hooks/useTerrainInteraction';

interface InteractionHandlerProps {
}

export const InteractionHandler: React.FC<InteractionHandlerProps> = () => {
  const { camera } = useThree();
  const { world, rapier } = useRapier();
  const { setInteractionAction } = useInputStore();

  // Stores
  const inventorySlots = useInventoryStore(state => state.inventorySlots);
  const selectedSlotIndex = useInventoryStore(state => state.selectedSlotIndex);
  const customTools = useInventoryStore(state => state.customTools);
  const hasPickaxe = useInventoryStore(state => state.hasPickaxe);
  const removeItem = useInventoryStore(state => state.removeItem);
  const spawnPhysicsItem = usePhysicsItemStore(state => state.spawnItem);

  const luminaClickCount = useRef(0);
  const lastCut = useRef(0);
  const lastLuminaClickTime = useRef(0);

  // Keyboard Input Logic
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only open crafting from active gameplay (not while typing or in menus).
      if (e.key.toLowerCase() === 'c' && !e.repeat && !e.metaKey && !e.ctrlKey && isPointerCaptured() && !useSettingsStore.getState().isSettingsOpen && !isSketchbookOpen() && !isCarpentryOpen() && !isCommandOpen()) {
        openStump();
        // Closing is handled by CraftingInterface, which cancels transactionally.
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Mouse Input Logic
  useEffect(() => {
    /** Ground (or a floor) to lay a thing on, within arm's reach along this look. `onLogs`: it goes on the back of a lying log, whichever part of its side is looked at. */
    const groundInReach = (direction: THREE.Vector3, onLogs = false) => {
      const hit = world.castRayAndGetNormal(new rapier.Ray(camera.position, direction), SET_DOWN_REACH, true, undefined, undefined, undefined, undefined,
        (c: { parent: () => { userData?: unknown } | null }) => ['terrain', 'log'].includes((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
      if (!hit) return null;
      const on = hit.collider.parent()?.userData as { type?: string; id?: string } | undefined;
      const wood = on?.type === 'log' ? useLogStore.getState().logs[on.id ?? ''] : undefined;
      if (hit.normal.y <= (onLogs && wood?.kind === 'log' ? 0.1 : 0.5)) return null;
      // The top of a table or shelf is seen at a flat angle, and still nobody throws a thing at it.
      return direction.y < SET_DOWN_LOOK || (wood && hit.normal.y > 0.9) ? { at: camera.position.clone().addScaledVector(direction, hit.timeOfImpact), wood, body: hit.collider.parent() } : null;
    };

    /** Berries go to the birds on a log, a shelf, a table, or boards that stand up from the floor, under the open sky; anywhere else they are eaten. */
    const forBirds = (direction: THREE.Vector3): boolean => {
      const { at, wood } = groundInReach(direction, true) ?? {};
      if (!at || !wood) return false;
      // (where the player is, is the middle of the body: the feet are so far below it)
      const feet = lastStood.y - (playerState.low ? 0.5 : 0.8);
      return (wood.kind === 'log' || wood.kind === 'shelf' || !!furnitureOf(wood.kind) || at.y - feet > 0.25) && !!feasts.feel && !feasts.feel.roofed(at.x, at.y, at.z);
    };
    // On touch the button says which of the two it will be.
    const says = window.setInterval(() => {
      const lays = useSettingsStore.getState().inputMode === 'touch' && inventorySlots[selectedSlotIndex] === ItemType.BERRIES && forBirds(camera.getWorldDirection(new THREE.Vector3()));
      if (useBirdTable.getState().lays !== lays) useBirdTable.setState({ lays });
    }, 250);

    const tryThrowSelected = (): boolean => {
      const selectedItem = inventorySlots[selectedSlotIndex];
      if (!selectedItem) return false;

      const isCustom = typeof selectedItem === 'string' && selectedItem.startsWith('tool_');
      const isStandard = selectedItem === ItemType.STICK || selectedItem === ItemType.STONE || isEdge(selectedItem) || selectedItem === ItemType.BERRIES;

      if (!isCustom && !isStandard) return false;

      // The hand flicks forward (FirstPersonTools) and the item leaves it at
      // the flick's release, aimed where the player looks at that moment.
      window.dispatchEvent(new CustomEvent('vc-throw'));
      window.setTimeout(() => {
      // A quick double press schedules two releases: only throw what is still held.
      if (useInventoryStore.getState().getItemCount(selectedItem) < 1) return;
      // Calculate Throw Vector
      const origin = camera.position.clone();
      const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      // Spawn clear of the player's capsule (radius 0.4): push forward along the
      // horizontal view direction first. 0.5m along the view ray put downward
      // throws inside the capsule, which then kicked the item or the player.
      const flat = new THREE.Vector3(direction.x, 0, direction.z);
      // Looking straight down: the screen's "up" axis points where the player faces.
      if (flat.lengthSq() < 1e-6) flat.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);
      if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1);
      flat.normalize();
      const spawnPos = origin.addScaledVector(flat, THROW_SPAWN_CLEARANCE).addScaledVector(direction, 0.25);
      // Ground within arm's reach: the thing is laid there, not flung at it.
      const reach = groundInReach(direction, selectedItem === ItemType.BERRIES);
      const velocity = new THREE.Vector3();
      let turned: [number, number, number, number] | undefined;
      if (reach) {
        const { at, wood, body } = reach;
        // Not into the player's own feet.
        const out = Math.max(0, THROW_SPAWN_CLEARANCE - ((at.x - camera.position.x) * flat.x + (at.z - camera.position.z) * flat.z));
        spawnPos.copy(at).addScaledVector(flat, wood && at.y - lastStood.y > 0.3 ? 0 : out);
        if (wood) {
          // Laid flat across the view; on a shelf or a table along it, and not half over its end.
          let along = new THREE.Vector3().crossVectors(UP, flat);
          if (wood.kind === 'shelf' || furnitureOf(wood.kind)) {
            const f = frameOf(wood), off = spawnPos.clone().sub(f.center), room = Math.max(0, wood.length / 2 - HALF_A_STICK);
            along = f.axis;
            if (isCustom || selectedItem === ItemType.STICK) spawnPos.addScaledVector(along, THREE.MathUtils.clamp(off.dot(along), -room, room) - off.dot(along));
            if (wood.kind === 'shelf') spawnPos.addScaledVector(f.width, -off.dot(f.width));
          }
          // Berries go on the back of a round log, or they roll off its side.
          if (selectedItem === ItemType.BERRIES && wood.kind === 'log' && body) {
            // Where it lies now: a loose one may have rolled since it was set down.
            const p = body.translation(), r = body.rotation(), f = frameOf({ position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z, r.w] }), t = spawnPos.clone().sub(f.center).dot(f.axis), room = Math.max(0, wood.length / 2 - 0.15);
            if (Math.abs(f.axis.y) < 0.4) spawnPos.copy(f.center).addScaledVector(f.axis, THREE.MathUtils.clamp(t, -room, room)).addScaledVector(UP, wood.radius);
          }
          // A stone lies on its flat side as it is.
          const q = lyingQuat(along);
          if (selectedItem !== ItemType.STONE && selectedItem !== ItemType.BERRIES) turned = [q.x, q.y, q.z, q.w];
        }
        spawnPos.y += wood ? LET_GO_ON_WOOD : LET_GO;
        velocity.set(0, wood ? 0 : -0.5, 0);
        if (selectedItem === ItemType.STONE) tellOfFire();
        if (selectedItem === ItemType.BERRIES) tellOnce('birds-table', 'Step back and keep still: small birds may come for them');
      } else {
        velocity.copy(direction).multiplyScalar(24);
        velocity.y += 2.0;
      }

      // Spawn Physics Item
      if (isCustom) {
        // Find base type if possible, or default to STICK for visualization base
        const toolData = useInventoryStore.getState().customTools[selectedItem as string];
        const baseType = toolData?.baseType || ItemType.STICK;
        spawnPhysicsItem(baseType, [spawnPos.x, spawnPos.y, spawnPos.z], [velocity.x, velocity.y, velocity.z], toolData, undefined, turned);

        // Remove from Inventory
        const removeCustomTool = useInventoryStore.getState().removeCustomTool;
        removeCustomTool(selectedItem as string);
      } else {
        const id = reach || selectedItem !== ItemType.STICK ? undefined : `thrown-${Date.now().toString(36)}-${Math.floor(Math.random() * 1296).toString(36)}`;
        spawnPhysicsItem(selectedItem as ItemType, [spawnPos.x, spawnPos.y, spawnPos.z], [velocity.x, velocity.y, velocity.z], undefined, id, turned);
        if (id) friends.thrown(id);
        removeItem(selectedItem as ItemType, 1);
      }
      }, STRIKE_CONTACT_MS);

      return true;
    };

    /** The fire or kiln looked at, within reach and with nothing before it: whose it is, which side of it the player stands on, and what it stands on. */
    const aimedHearth = (kind: string, reach = 3): { id: string; side: number; ground: THREE.Vector3; met: THREE.Vector3 } | null => {
      const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const met = world.castRay(new rapier.Ray(camera.position, direction), reach, true, undefined, undefined, undefined, undefined,
        // The player's own body has no name.
        (c: { parent: () => { userData?: unknown } | null }) => !!(c.parent()?.userData as { type?: string } | undefined)?.type);
      let body = met?.collider.parent();
      // Its flames count as the fire, and so does a stick that lies in it.
      const flames = kind === ItemType.FIRE && (body?.userData as { type?: string } | undefined)?.type !== kind ? burners.inSight(camera.position, direction, reach) : null;
      if (flames && (!met || met.timeOfImpact > flames.far - 0.5)) { const fire = physicsItemBodies.get(flames.id)?.(); if (fire?.isValid()) body = fire; }
      const { id, type } = (body?.userData ?? {}) as { id?: string; type?: string };
      if (!body || !id || type !== kind) return null;
      const at = body.translation(), turn = body.rotation();
      const to = camera.position.clone().sub(at).applyQuaternion(new THREE.Quaternion(turn.x, turn.y, turn.z, turn.w).invert());
      return { id, side: Math.atan2(to.z, to.x), ground: new THREE.Vector3(at.x, at.y - (type === ItemType.FIRE ? 0.2 : 0), at.z), met: camera.position.clone().addScaledVector(direction, met?.timeOfImpact ?? 0) };
    };
    const aimedFire = () => aimedHearth(ItemType.FIRE);
    const aimedKiln = () => kilns.byId(aimedHearth('kiln')?.id ?? '');

    /** A flint in the hand comes down on long grass or bark: fibre for a rope. */
    const cutFibre = () => {
      const now = performance.now();
      if (now - lastCut.current < 380) return;
      lastCut.current = now;
      window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'CHOP' } }));
      window.setTimeout(() => {
        const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const from = camera.position.clone();
        const feel = () => world.castRay(new rapier.Ray(from, direction), 3.2, true, undefined, undefined, undefined, undefined,
          (c: { parent: () => { userData?: unknown } | null }) => !!(c.parent()?.userData as { type?: string } | undefined)?.type);
        let hit = feel();
        if (!hit && direction.y < -0.2) {
          // Looking down a slope: the grass before the feet.
          from.add(direction.setY(0).setLength(1));
          direction.set(0, -1, 0);
          hit = feel();
        }
        if (!hit) return;
        const at = from.addScaledVector(direction, hit.timeOfImpact);
        const what = hit.collider.parent()?.userData as { type?: string; chunkKey?: string; treeIndex?: number };
        if (what.type === 'terrain') cutGrass(at);
        else if (what.type === 'flora_tree') stripBark(what, at);
      }, STRIKE_CONTACT_MS);
    };

    // `fromTouch` marks presses from the on-screen touch buttons (no pointer lock on touch).
    const handleMouseDown = (e: MouseEvent | { button: number; fromTouch: true }) => {
      if (!('fromTouch' in e) && !isPointerCaptured()) return;

      // Hands full: a carried log can only be set in place (right click).
      if (useLogStore.getState().carriedId) {
        if (e.button !== 2) return;
        const kiln = aimedKiln();
        const before = kiln ? null : aimedHearth('hearth'), hearth = hearthsBuilt.byId(before?.id ?? '');
        if (!(kiln && kilns.burnCarried(kiln)) && !(before && hearth && hearthsBuilt.burnCarried(hearth, before.met))) window.dispatchEvent(new CustomEvent('vc-log-place-request'));
        return;
      }

      // With a glass at the eye the button is for taking it down, whatever stands before it.
      if (e.button === 2 && useGlass.getState().up) { lower(); return; }

      // Both hands are on the rope.
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      if (ropes.inHand) {
        if (e.button === 2) ropes.use(camera.position, look);
        return;
      }

      const selectedItem = inventorySlots[selectedSlotIndex];
      // Resolve CustomTool object if the item is a tool ID string
      const resolvedItem = (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))
        ? customTools[selectedItem]
        : selectedItem as ItemType;

      const capabilities = getToolCapabilities(resolvedItem);
      const pickaxeSelected = hasPickaxe && selectedItem === ItemType.PICKAXE;

      // Left Click
      if (e.button === 0) {
        // Lumina Tool Logic
        if (capabilities.isLuminaTool) {
          const now = Date.now();
          if (now - lastLuminaClickTime.current > 1000) {
            luminaClickCount.current = 0;
          }
          luminaClickCount.current++;
          lastLuminaClickTime.current = now;

          if (luminaClickCount.current >= 3) {
            luminaClickCount.current = 0;
            // Trigger Special Action: Find Cave Exit
            window.dispatchEvent(new CustomEvent('lumina-special-action', {
              detail: { luminaCount: capabilities.luminaCount }
            }));
          }
        }

        // 1. Fire Creation (Holding Stone) - Check FIRST to prevent SMASH action when fire-starting
        // FIX: Fire creation must be checked before setting SMASH action to prevent damage
        // from being applied to the target rock during fire-starting attempts
        if (selectedItem === ItemType.STONE) {
          const origin = camera.position;
          const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);

          const ray = new rapier.Ray(origin, direction);
          const hit = world.castRay(ray, 3.0, true, undefined, undefined, undefined, undefined, (collider: any) => {
            return collider.parent()?.userData?.type === ItemType.STONE;
          });

          if (hit) {
            const collider = hit.collider;
            const rigidBody = collider.parent();
            const hitPoint = origin.clone().add(direction.clone().multiplyScalar(hit.timeOfImpact));

            if (rigidBody && (rigidBody.userData as any)?.type === ItemType.STONE) {
              const state = usePhysicsItemStore.getState();
              const targetItem = state.items.find(i => i.id === (rigidBody.userData as any).id);

              if (targetItem) {
                // FIX: Use live rigidBody position instead of stale store position
                // The store position is only updated when items are planted, not during physics simulation
                const rbTranslation = rigidBody.translation();
                const livePosition = { x: rbTranslation.x, y: rbTranslation.y, z: rbTranslation.z };

                const nearbySticks: { id: string }[] = [], tools = new Set(state.items.filter((i) => i.customToolData).map((i) => i.id));
                const spherePos = livePosition;
                const sphereRadius = 1.5;

                world.intersectionsWithShape(
                  spherePos,
                  { x: 0, y: 0, z: 0, w: 1 },
                  new rapier.Ball(sphereRadius),
                  (collider) => {
                    const rigidBody = collider.parent();
                    if (rigidBody && (rigidBody.userData as any)?.type === ItemType.STICK) {
                      const id = (rigidBody.userData as any).id;
                      // Not the tools that lie about, and no stick twice.
                      if (id && !tools.has(id) && !nearbySticks.some((s) => s.id === id)) nearbySticks.push({ id });
                    }
                    return true;
                  }
                );

                // FIX: Only proceed with fire logic if there are enough sticks nearby
                // If not enough sticks, fall through to normal SMASH behavior
                const kindlingId = `kindling-${targetItem.id}`;
                if (nearbySticks.length > 0 && terrainRuntime.depthOfEye(livePosition.x, livePosition.y + 0.2, livePosition.z) > 0) {
                  swing();
                  window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'Nothing burns in the water. Lay the stone and sticks on dry ground' } }));
                  return;
                }
                if (nearbySticks.length > 0 && nearbySticks.length < 4) {
                  // A stone with sticks around it is a hearth: teach the recipe
                  // and never knap it (players broke their hearth stone into
                  // flakes while trying to light it).
                  const need = 4 - nearbySticks.length;
                  swing();
                  emitSpark(hitPoint);
                  useEntityHistoryStore.getState().setProgress(kindlingId, 0, 10, `Kindling: ${need} more stick${need === 1 ? '' : 's'} around the stone`);
                  return;
                }
                if (nearbySticks.length >= 4) {
                  swing();
                  // Only emit spark for fire-starting (knapping sparks are in useTerrainInteraction)
                  emitSpark(hitPoint);
                  // Heat builds: the bar fills and the kindling smokes more with every strike.
                  const heatNow = Math.min(10, (targetItem.heat || 0) + 1);
                  useEntityHistoryStore.getState().setProgress(kindlingId, heatNow, 10, 'Kindling');
                  emitImpact({
                    position: new THREE.Vector3(livePosition.x, livePosition.y + 0.15, livePosition.z),
                    direction: new THREE.Vector3(0, 1, 0),
                    kind: 'sand', color: '#8c877e', strength: 0.4 + heatNow * 0.12,
                    floorY: livePosition.y - 0.1,
                  });
                  if (!targetItem.isAnchored) {
                    usePhysicsItemStore.getState().updateItem(targetItem.id, { isAnchored: true });
                  }
                  const currentHeat = targetItem.heat || 0;
                  if (currentHeat >= 10) {
                    // Use bulk removal to avoid 5+ separate React reconciliation cycles
                    // This prevents the 3-second freeze when fire starts
                    useEntityHistoryStore.getState().setTargetEntity(null);
                    const idsToRemove = nearbySticks.slice(0, 4).map(s => s.id);
                    idsToRemove.push(targetItem.id); // Also remove the rock
                    usePhysicsItemStore.getState().bulkRemoveItems(idsToRemove);

                    // FIX: Use stable ID for both physics and world entity to ensure persistence
                    const fireId = Math.random().toString(36).substring(2, 9);

                    // FIX: Use live position for fire spawn location
                    spawnPhysicsItem(
                      ItemType.FIRE,
                      [livePosition.x, livePosition.y + 0.3, livePosition.z],
                      [0, 0, 0],
                      undefined,
                      fireId
                    );

                    // Register with WorldStore for persistence
                    useWorldStore.getState().addEntity({
                      id: fireId,
                      type: ItemType.FIRE,
                      position: new Vector3(livePosition.x, livePosition.y + 0.3, livePosition.z)
                    });
                  } else {
                    usePhysicsItemStore.getState().updateItem(targetItem.id, { heat: currentHeat + 1 });
                  }
                  // FIX: Return early WITHOUT setting SMASH action - prevents damage to target rock
                  return;
                }
                // Not enough sticks for fire - set SMASH action to trigger knapping in useTerrainInteraction
                // The spark and audio will be handled there to avoid duplicate effects
              }
              // No sticks nearby - fall through to SMASH action below
            }
          }
          // No stone hit - fall through to SMASH action below
        }

        if (isEdge(selectedItem)) { cutFibre(); return; }
        if (selectedItem === ItemType.WHISTLE) { blowWhistle(); return; }
        if (selectedItem === ItemType.CONCH) { blowConch(camera.position, look); return; }
        if (selectedItem === ItemType.BELL) { ringBell(HAND, camera.position.clone().addScaledVector(look, 0.6)); return; }

        // 2. Tool Interaction (Standard or Custom Tool)
        if (capabilities && (capabilities.canChop || capabilities.canSmash || capabilities.canDig || capabilities.canSaw)) {
          if (capabilities.canSaw && !capabilities.canChop && !capabilities.canDig) {
            setInteractionAction('SAW');
          } else if (capabilities.canChop) {
            setInteractionAction('CHOP');
          } else if (capabilities.canSmash) {
            setInteractionAction('SMASH');
          } else if (capabilities.canDig) {
            setInteractionAction('DIG');
          }
        }

        if (pickaxeSelected) {
          setInteractionAction('DIG');
        }

        // 3. Torch Collection (Holding Stick)
        if (selectedItem === ItemType.STICK) {
          const origin = camera.position;
          const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);

          const ray = new rapier.Ray(origin, direction);
          const hit = world.castRay(ray, 3.0, true, undefined, undefined, undefined, undefined, (collider: any) => {
            const { type, id } = collider.parent()?.userData ?? {}, kiln = type === 'kiln' ? kilns.byId(id) : undefined;
            const hearth = type === 'hearth' ? hearthsBuilt.byId(id) : undefined;
            return type === ItemType.FIRE || (!!kiln && alight(kiln.state)) || (!!hearth && burning(hearth.state));
          });

          if (hit || aimedFire()) {
            const inv = useInventoryStore.getState();
            inv.removeItem(ItemType.STICK, 1);
            inv.addItem(ItemType.TORCH, 1);
          }
          return;
        }

        return;
      }

      // Right Click: BUILD or Throw
      if (e.button === 2) {
        // A line that is out is wound in first.
        if (selectedItem !== ItemType.ROD && friends.touch(camera.position, look)) return;
        const kiln = aimedKiln();
        if (kiln) { kilns.use(kiln, selectedItem); return; }
        const hearth = hearthsBuilt.byId(aimedHearth('hearth')?.id ?? '');
        if (hearth) {
          if (hearthsBuilt.use(hearth, selectedItem, roomIn(world, rapier))) return;
          // Earth would land behind it, and nobody throws an axe at a fireplace: it says how it burns.
          if (pickaxeSelected || capabilities.canDig || selectedItem === ItemType.BAG || isEdge(selectedItem) || (typeof selectedItem === 'string' && selectedItem.startsWith('tool_'))) { hearthsBuilt.use(hearth, null, roomIn(world, rapier)); return; }
        }
        const fire = aimedFire();
        if (fire && selectedItem === ItemType.STONE) { hearthsBuilt.begin(fire.id, fire.ground, camera.position, roomIn(world, rapier)); return; }
        if (fire && selectedItem === ItemType.BAG) { kilns.begin(fire.id, fire.ground, camera.position); return; }
        // Poured from here, the earth would land behind it.
        if (selectedItem === ItemType.BAG && (aimedHearth('kiln', 5) || aimedHearth(ItemType.FIRE, 5))) { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'A step closer' } })); return; }
        if (fire && !selectedItem && (useMaterialsStore.getState().copper > 1 || useMaterialsStore.getState().bronze > 0)) { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: COPPER_WORDS() } })); return; }
        // A stick is laid across the ring: it catches, and the fire burns higher for a while.
        if (fire && selectedItem === ItemType.STICK) {
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(fire.side + 0.9), 0.06, Math.sin(fire.side + 0.9)).normalize());
          spawnPhysicsItem(ItemType.STICK, [fire.ground.x, fire.ground.y + 0.42, fire.ground.z], [0, -0.4, 0], undefined, undefined, [q.x, q.y, q.z, q.w]);
          removeItem(ItemType.STICK, 1);
          window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'CHOP' } }));
          return;
        }
        if (ropes.use(camera.position, look)) return;
        // With the line out, the button is for that.
        if (selectedItem === ItemType.ROD && fishing.out()) { fishing.use(); return; }
        if (rafts.use(world, rapier, camera.position, look, selectedItem)) return;
        const bell = bellAhead(world, rapier, camera.position, look);
        if (bell) { ringBell(bell.id, bell.position); return; }
        // Empty-handed use of a build: swing a door, return to a workbench.
        if (tryUseBuildPiece(world, rapier, camera.position.clone(), new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), !inventorySlots[selectedSlotIndex])) return;
        // A hook is thrown, its rope running out behind it. (At one's feet it is laid down like any tool.)
        if (resolvedItem && typeof resolvedItem === 'object' && isHook(resolvedItem) && !groundInReach(look)) {
          window.dispatchEvent(new CustomEvent('vc-throw'));
          const tool = resolvedItem;
          window.setTimeout(() => {
            if (!useInventoryStore.getState().customTools[tool.id] || useCraftingStore.getState().isOpen) return;
            ropes.throw(tool, camera.position.clone(), new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
          }, STRIKE_CONTACT_MS);
          return;
        }
        // BUILD with pickaxe or digging tools
        // Only now: a kiln, a raft or a door looked at has had the click, and the torch stays in the hand.
        if (selectedItem === ItemType.TORCH || selectedItem === ItemType.FLORA) { window.dispatchEvent(new CustomEvent('vc-set-light')); return; }
        if (isSet(selectedItem)) { setInPlace(selectedItem, world, rapier, camera.position.clone(), look, toDrawnWood); return; }
        if (selectedItem === ItemType.SPYGLASS) { useSpyglass(); return; }
        if (selectedItem === ItemType.WHISTLE) { blowWhistle(); return; }
        if (selectedItem === ItemType.CONCH) { blowConch(camera.position, look); return; }
        if (plantInHand(selectedItem as ItemType, world, rapier, camera.position, look)) return;
        if (selectedItem === ItemType.BERRIES && forBirds(look) && tryThrowSelected()) return;
        if (foodOf(selectedItem)) { eatInHand(selectedItem as ItemType); return; }
        if (selectedItem === ItemType.ROD) { fishing.use(); return; }
        if (selectedItem === ItemType.LADDER) { ladders.letDown(look); return; }
        if (pickaxeSelected || capabilities.canDig || selectedItem === ItemType.BAG) {
          setInteractionAction('BUILD');
          return;
        }
        if (tryThrowSelected()) return;
      }
    };

    const handleMouseUp = () => {
      setInteractionAction(null);
    };

    const handleContextMenu = (e: MouseEvent) => e.preventDefault();

    // Touch action buttons (TouchControls) dispatch vc-touch-action {button, pressed}.
    const handleTouchAction = (e: Event) => {
      const detail = (e as CustomEvent<{ button: number; pressed: boolean }>).detail;
      if (!detail) return;
      if (detail.pressed) handleMouseDown({ button: detail.button, fromTouch: true });
      else handleMouseUp();
    };

    window.addEventListener('vc-touch-action', handleTouchAction);
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('contextmenu', handleContextMenu);

    return () => {
      window.clearInterval(says);
      window.removeEventListener('vc-touch-action', handleTouchAction);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('contextmenu', handleContextMenu);
    };
  }, [setInteractionAction, camera, hasPickaxe, inventorySlots, selectedSlotIndex, removeItem, spawnPhysicsItem, customTools, world, rapier]);

  return null;
};
