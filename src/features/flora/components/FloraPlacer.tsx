import React, { useRef, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useInventoryStore as useGameStore } from '@state/InventoryStore';
import { useWorldStore } from '@state/WorldStore';
import { Vector2, Vector3, Object3D, Matrix3, Quaternion } from 'three';
import { LuminaFlora } from '@features/flora/components/LuminaFlora';
import { emitGroveEvent } from '@features/grove/groveEvents';
import { PlacedTorch } from '@features/interaction/components/PlacedTorch';
import { ItemType } from '@/types';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { useRapier } from '@react-three/rapier';
import { isAsleep } from '@features/rest/sleep';
import { woodAhead } from '@features/making/setting';
import { bellAhead } from '@features/making/bell';
import { usesBuildPiece } from '@features/building/useBuildPiece';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';

function isTextInputTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || target.isContentEditable;
}

export const FloraPlacer: React.FC = () => {
    const { camera, scene, raycaster } = useThree();
    const { world, rapier } = useRapier();

    const addEntity = useWorldStore(s => s.addEntity);
    const floraEntities = useWorldStore(s => s.entities);
    const floras = useMemo(() => Array.from(floraEntities.values()).filter(e => e.type === ItemType.FLORA), [floraEntities]);
    const torches = useMemo(() => Array.from(floraEntities.values()).filter(e => e.type === ItemType.TORCH), [floraEntities]);
    const lastPlaceTime = useRef(0);
    const terrainTargets = useRef<Object3D[]>([]);
    const lumaLightRefs = useRef<Array<VirtualPointLight | null>>([]);
    const debugMode = useMemo(() => {
        // Enable via `?debug`, `localStorage.vcDebugPlacement = "1"`, or `window.__vcDebugPlacement = true`.
        // Using multiple toggles helps when URL params aren't convenient during testing.
        const params = new URLSearchParams(window.location.search);
        const viaQuery = params.has('debug');
        const viaWindow = (window as any).__vcDebugPlacement === true;
        let viaStorage = false;
        try {
            viaStorage = window.localStorage.getItem('vcDebugPlacement') === '1';
        } catch {
            viaStorage = false;
        }
        return viaQuery || viaWindow || viaStorage;
    }, []);

    // Keep a small, fixed number of point lights mounted at all times.
    // Creating/removing point lights can cause a noticeable hitch due to shader/light reconfiguration.
    const LUMA_LIGHT_POOL_SIZE = 1;
    const lastLightUpdateFrame = useRef(0);
    useFrame((state) => {
        frameProfiler.begin('flora-placer');
        // Throttle light position updates to every 5 frames (~12Hz) - finding nearest flora
        // doesn't need to run at 60fps and the light position change is imperceptible
        const frameNum = Math.floor(state.clock.elapsedTime * 60);
        if (frameNum - lastLightUpdateFrame.current < 5) {
            frameProfiler.end('flora-placer');
            return;
        }
        lastLightUpdateFrame.current = frameNum;

        // Pick the nearest placed flora and attach the pooled light to it.
        // We intentionally do not create one light per flora.
        const entities = useWorldStore.getState().entities;
        let bestD2 = Infinity;
        let bestX = 0;
        let bestY = 0;
        let bestZ = 0;
        let found = false;

        entities.forEach((entity) => {
            if (entity.type !== ItemType.FLORA) return;
            const body = (entity as any).bodyRef?.current;
            if (body && typeof body.translation === 'function') {
                const t = body.translation();
                const dx = t.x - camera.position.x;
                const dy = t.y - camera.position.y;
                const dz = t.z - camera.position.z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < bestD2) {
                    bestD2 = d2;
                    bestX = t.x;
                    bestY = t.y;
                    bestZ = t.z;
                    found = true;
                }
            } else if (entity.position) {
                const dx = entity.position.x - camera.position.x;
                const dy = entity.position.y - camera.position.y;
                const dz = entity.position.z - camera.position.z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < bestD2) {
                    bestD2 = d2;
                    bestX = entity.position.x;
                    bestY = entity.position.y;
                    bestZ = entity.position.z;
                    found = true;
                }
            }
        });

        // Pool size is currently 1; keep loop to make it easy to scale.
        for (let i = 0; i < LUMA_LIGHT_POOL_SIZE; i++) {
            const light = lumaLightRefs.current[i];
            if (!light) continue;
            if (!found) {
                light.intensity = 0;
                continue;
            }
            light.position.set(bestX, bestY + 0.15, bestZ);
            light.intensity = 1.6;
        }
        frameProfiler.end('flora-placer');
    });

    useEffect(() => {
        /**
         * Returns true if the object or any parent is tagged as terrain.
         */
        const isTerrain = (obj: Object3D | null): boolean => {
            let current: Object3D | null = obj;
            while (current) {
                if (current.userData?.type === 'terrain') return true;
                current = current.parent;
            }
            return false;
        };

        const emitDebug = (message: string) => {
            if (!debugMode) return;
            // Visible debug hook (HUD can subscribe) + console breadcrumbs.
            window.dispatchEvent(new CustomEvent('vc-placement-debug', { detail: { message, t: Date.now() } }));
            console.log('[FloraPlacer]', message);
        };

        const handleDown = (e: MouseEvent) => {
            // Right mouse button = "use/build" for the currently selected item.
            if (e.button !== 2) return;
            // Only place items when in gameplay (pointer lock).
            if (!isPointerCaptured()) return;
            // Avoid stealing focus from UI inputs/debug panels.
            if (isTextInputTarget(e.target)) return;
            e.preventDefault();
            place();
        };
        // The button on a touch screen: there is no mouse to hold there.
        const handleTouch = (e: Event) => {
            const d = (e as CustomEvent<{ button: number; pressed: boolean }>).detail;
            if (d?.button === 2 && d.pressed) place();
        };

        const place = () => {
            emitDebug('place');
            if (isAsleep()) return;

            const state = useGameStore.getState();
            const selectedItem = state.inventorySlots[state.selectedSlotIndex];
            emitDebug(`selectedSlot=${state.selectedSlotIndex} selectedItem=${selectedItem}`);

            // Torches are stackable and are consumed when placed.
            const wantsTorch = selectedItem === ItemType.TORCH;
            const wantsFlora = selectedItem === ItemType.FLORA;
            const hasFlora = state.getItemCount(ItemType.FLORA) > 0;
            const hasTorch = state.getItemCount(ItemType.TORCH) > 0;

            if ((wantsTorch && hasTorch) || (wantsFlora && hasFlora)) {
                const now = performance.now();
                if (now - lastPlaceTime.current < 200) return; // Debounce
                emitDebug('placement attempt');
                // A door swings, a bed is lain down on, a bell rings: the torch stays in the hand.
                const ahead = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
                if (usesBuildPiece(world, rapier, camera.position, ahead) || bellAhead(world, rapier, camera.position, ahead)) return;

                raycaster.setFromCamera(new Vector2(0, 0), camera);
                // Optimize: instead of whole-scene traversal, just find top-level terrain or physics groups
                terrainTargets.current = scene.children.filter(obj =>
                    (obj as any).isMesh && isTerrain(obj) || obj.userData?.type === 'terrain'
                );

                // If the terrain is buried in a group (common for VoxelTerrain), traverse only once or use a tag
                if (terrainTargets.current.length === 0) {
                    scene.traverse(obj => {
                        if ((obj as any).isMesh && isTerrain(obj)) {
                            terrainTargets.current.push(obj);
                        }
                    });
                }
                emitDebug(`terrainTargets=${terrainTargets.current.length}`);

                scene.updateMatrixWorld();
                raycaster.far = 24;
                const intersects = terrainTargets.current.length > 0
                    ? raycaster.intersectObjects(terrainTargets.current, false)
                    : raycaster.intersectObjects(scene.children, true);
                emitDebug(`intersects=${intersects.length}`);

                // Filter for terrain
                const terrainHit = intersects.find(hit => isTerrain(hit.object));

                // A wall, a table or a trunk before the ground: it goes there, not through it.
                const wood = woodAhead(world, rapier, camera.position, raycaster.ray.direction, Math.min(terrainHit?.distance ?? Infinity, 6));

                if (terrainHit || wood) {
                    emitDebug('terrainHit found');
                    // Face normal is in local space; transform it to world space for correct placement orientation.
                    const worldNormal = wood ? wood.normal : (terrainHit!.face?.normal?.clone() || new Vector3(0, 1, 0))
                        .applyMatrix3(new Matrix3().getNormalMatrix(terrainHit!.object.matrixWorld)).normalize();
                    const point = wood ? wood.point : terrainHit!.point;

                    // Create stable refs/IDs for new entities
                    const id = Math.random().toString(36).substr(2, 9);

                    if (wantsTorch) {
                        // Its foot sits on the surface and it points away from it; on a wall it leans up.
                        const axis = worldNormal.clone();
                        if (Math.abs(axis.y) < 0.6) axis.add(new Vector3(0, 1, 0)).normalize();
                        const pos = point.clone().add(worldNormal.clone().multiplyScalar(0.02));
                        const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis);

                        addEntity({
                            id,
                            type: ItemType.TORCH,
                            position: pos,
                            rotation,
                            ...(wood ? { held: worldNormal.y > 0.5 ? 'ground' as const : 'side' as const } : {}),
                        });
                        emitDebug(`Placed Torch id=${id}`);
                        emitGroveEvent({ type: 'torch-placed' });
                        // Consume a torch and stop holding it (back to slot 1 / empty).
                        state.removeItem(ItemType.TORCH, 1);
                        state.setSelectedSlotIndex(0);
                    } else {
                        // Set down just off the ground; let go of clear of a wall or ceiling, it falls.
                        const pos = point.clone().add(worldNormal.clone().multiplyScalar(worldNormal.y > 0.5 ? 0.06 : 0.35));
                        if (worldNormal.y > 0.5) pos.y += 0.24;

                        const bodyRef = React.createRef<any>();
                        addEntity({
                            id,
                            type: ItemType.FLORA,
                            position: pos,
                            bodyRef,
                        });

                        // Consume one flora.
                        state.removeItem(ItemType.FLORA, 1);
                        emitDebug(`Placed Flora id=${id}`);
                    }
                    lastPlaceTime.current = now;
                } else {
                    emitDebug('no terrainHit (check terrain mesh userData tagging)');
                }
            }
        };
        // Capture phase ensures we still receive the event even if another handler stops propagation.
        // We attach to both `window` and `document` because some pointer-lock/controls setups
        // can behave differently across browsers.
        const opts: AddEventListenerOptions = { capture: true };
        window.addEventListener('mousedown', handleDown, opts);
        document.addEventListener('mousedown', handleDown, opts);
        window.addEventListener('vc-touch-action', handleTouch);
        emitDebug('mounted (mousedown listener active on window+document, capture=true)');
        return () => {
            window.removeEventListener('mousedown', handleDown, opts);
            document.removeEventListener('mousedown', handleDown, opts);
            window.removeEventListener('vc-touch-action', handleTouch);
        };
    }, [camera, scene, raycaster, addEntity, debugMode, world, rapier]);

    return (
        <>
            {Array.from({ length: LUMA_LIGHT_POOL_SIZE }).map((_, i) => (
                <PooledPointLight
                    // Pool key must be stable to keep the underlying Three light mounted.
                    key={`luma-light-${i}`}
                    ref={(light) => {
                        lumaLightRefs.current[i] = light;
                    }}
                    color="#E0F7FA"
                    intensity={0}
                    distance={10}
                    decay={2}
                    castShadow={false}
                />
            ))}
            {floras.map(flora => (
                <LuminaFlora
                    key={flora.id}
                    id={flora.id}
                    position={[flora.position.x, flora.position.y, flora.position.z]}
                    bodyRef={flora.bodyRef}
                />
            ))}
            {torches.map(torch => (
                torch.rotation ? (
                    <PlacedTorch
                        key={torch.id}
                        position={torch.position}
                        rotation={torch.rotation}
                    />
                ) : null
            ))}
        </>
    );
};
