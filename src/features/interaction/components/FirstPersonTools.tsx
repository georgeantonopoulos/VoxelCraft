import { glass } from '@features/spyglass/spyglass';
import { BREATH, CONCH_SECONDS } from '@core/audio/ambience/ConchSound';
import { body } from '@features/body/body';
import { rafts } from '@features/raft/rafts';
import { isAsleep } from '@features/rest/sleep';
import { isBoard, pieceHalfDepth, ruleOf } from '@features/building/logic/pieces';
import { BITE } from '@features/food/eating';
import { LAMP_LIGHT, MADE, isMade, isTorch } from '@features/making/makings';
import { PooledPointLight } from '@core/graphics/PointLightPool';
import React, { useEffect, useLayoutEffect, useRef, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useControls, button } from 'leva';
import * as THREE from 'three';
import { useInventoryStore } from '@state/InventoryStore';
import { TorchTool } from './TorchTool';
import { RIGHT_HAND_HELD_ITEM_POSES, PICKAXE_POSE, TORCH_POSE } from '@features/interaction/logic/HeldItemPoses';

/** What hangs (chime, cage) hangs straight down in the view too: its turn undoes the pickaxe's, which every pose is added to. */
/** A handful on its leaf, tilted to the eye. */
const HANDFUL_POSE = { xOffset: -0.27, y: -0.25, z: -0.62, scale: 1.05, rot: { x: 0.62 - PICKAXE_POSE.rot.x, y: 0.5 - PICKAXE_POSE.rot.y, z: -PICKAXE_POSE.rot.z } };
/** The great shell: its worn tip toward the mouth, its own mouth away. */
const CONCH_POSE = { xOffset: -0.25, y: -0.25, z: -0.78, scale: 1.05, rot: { x: -0.2 - PICKAXE_POSE.rot.x, y: 0.9 - PICKAXE_POSE.rot.y, z: 0.75 - PICKAXE_POSE.rot.z } };
/** Its far end ahead and up a little. */
const GLASS_POSE = { xOffset: -0.25, y: -0.24, z: -0.7, scale: 1.05, rot: { x: -1.05 - PICKAXE_POSE.rot.x, y: 0.1 - PICKAXE_POSE.rot.y, z: 0.35 - PICKAXE_POSE.rot.z } };
const HANGING_POSE = { xOffset: -0.27, y: -0.235, z: -0.72, scale: 0.66, rot: { x: 0.12 - PICKAXE_POSE.rot.x, y: 0.5 - PICKAXE_POSE.rot.y, z: -0.03 - PICKAXE_POSE.rot.z } };
import { ItemType } from '@/types';
import { isFlowerItem, isSeed } from '@features/garden/garden';
import { UniversalTool } from './UniversalTool';
import { hand } from '../logic/pickup';
import { HeldLoad } from '../logic/heldLoad';
import { getToolCapabilities } from '@features/interaction/logic/ToolCapabilities';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { useInputStore } from '@/state/InputStore';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { ITEM_COLORS } from '@core/items/ItemGeometry';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { CARRY_CAPACITY, useLogStore } from '@/state/LogStore';
import { useRopeHands } from '@features/rope/ropes';
import { useShallow } from 'zustand/react/shallow';
import { PieceMesh } from '@features/building/components/PieceMeshes';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { STRIKE_CONTACT_MS } from '@features/terrain/hooks/useTerrainInteraction';

/** Swing timeline (seconds). Contact must match the delayed strike. */
const SWING_CONTACT = STRIKE_CONTACT_MS / 1000;
const SWING_WINDUP = SWING_CONTACT * 0.6;
const SWING_DURATION = SWING_CONTACT + 0.24;

/** Where a load is held, in the view. */
const LOAD_HOLD = new THREE.Vector3(0.05, -0.42, -1.1);

const heldAt = new THREE.Vector3();

export const FirstPersonTools: React.FC = () => {
    const { camera, scene, size } = useThree(); // Needed for parenting and responsive logic
    const groupRef = useRef<THREE.Group>(null);
    const torchRef = useRef<THREE.Group>(null); // left hand (torch)
    const rightItemRef = useRef<THREE.Group>(null); // right hand
    const luminaLightRef = useRef<THREE.PointLight>(null);
    const fillLightRef = useRef<THREE.PointLight>(null);
    // A log carried in both hands, across the lower view (hands are busy).
    const carriedLog = useLogStore((st) => (st.carriedId ? st.logs[st.carriedId] : null));
    // Everything else in the arms (the piece in hand is the last), top down, at most six shown.
    const loadBelow = useLogStore(useShallow((st) => st.carried.slice(0, -1).reverse().slice(0, 6).map((id) => st.logs[id]).filter(Boolean)));
    const underLoad = useMemo(() => {
        let drop = carriedLog ? pieceHalfDepth(carriedLog) * 2 + 0.02 : 0;
        return loadBelow.map((piece) => {
            const at = drop;
            drop += pieceHalfDepth(piece) * 2 + (isBoard(piece.kind) ? 0.01 : 0);
            return { piece, drop: at };
        });
    }, [loadBelow, carriedLog]);
    // The load rides on a spring of its own (heldLoad.ts), about the place it is held at.
    const loadRef = useRef<THREE.Group>(null);
    const held = useMemo(() => new HeldLoad(), []);
    const weight = useMemo(() => ({ heft: 0, length: 0 }), []);
    const pieces = useRef(0);
    const inArms = useLogStore((st) => st.carried.length);
    useLayoutEffect(() => {
        const st = useLogStore.getState();
        weight.heft = Math.min(1, st.carryLoad() / CARRY_CAPACITY);
        weight.length = Math.max(0, ...st.carried.map((id) => st.logs[id]?.length ?? 0));
        if (inArms > pieces.current) {
            held.take(pieces.current > 0);
            if (pieces.current === 0) loadRef.current?.position.setY(LOAD_HOLD.y - 1);
        }
        pieces.current = inArms;
    }, [inArms, held, weight]);
    // Body motion carried into the hands: stride bob, look lag, landing dip.
    const motion = useMemo(() => ({
        lastCam: new THREE.Vector3(), primed: false, speed: 0, phase: 0, lastVy: 0, dip: 0,
        lastYaw: 0, lastPitch: 0, lagYaw: 0, lagPitch: 0, euler: new THREE.Euler(0, 0, 0, 'YXZ'),
    }), []);

    // Inventory State
    const inventorySlots = useInventoryStore(state => state.inventorySlots);
    const selectedSlotIndex = useInventoryStore(state => state.selectedSlotIndex);
    const customTools = useInventoryStore(state => state.customTools);

    const selectedItem = inventorySlots[selectedSlotIndex];
    const activeCustomTool = typeof selectedItem === 'string' ? customTools[selectedItem] : null;

    // What the right hand is actually showing. Switching items lowers the old
    // one out of view, swaps it there, and raises the new one (it used to pop
    // from one model to the next in place).
    const onRope = useRopeHands((s) => s.hands !== 'none');
    const wantedRight = (selectedItem && !isTorch(selectedItem) && !carriedLog && !onRope) ? selectedItem : null;
    const [shownRight, setShownRight] = useState<typeof wantedRight>(wantedRight);
    const swapPending = useRef(false);
    const shownTool = typeof shownRight === 'string' && customTools[shownRight] ? customTools[shownRight] : null;

    const luminaGlowStartTime = useRef(0);
    const luminaGlowDuration = useRef(1000);
    const glowBoost = useRef(0);

    useEffect(() => {
        const handleGlow = (e: any) => {
            glowBoost.current = 5.0;
            luminaGlowStartTime.current = Date.now();
            luminaGlowDuration.current = e.detail.duration || 1000;
        };
        window.addEventListener('lumina-glow-start', handleGlow);
        return () => window.removeEventListener('lumina-glow-start', handleGlow);
    }, []);

    // Debug UI for torch pose.
    const debugMode = useMemo(() => {
        const params = new URLSearchParams(window.location.search);
        return params.has('debug');
    }, []);

    const torchPoseDebug = useControls(
        'Torch Pose',
        {
            posX: { value: TORCH_POSE.x, min: -1.5, max: 0.0, step: 0.01 },
            posY: { value: TORCH_POSE.y, min: -1.0, max: 0.5, step: 0.01 },
            posZ: { value: TORCH_POSE.z, min: -2.0, max: -0.2, step: 0.01 },
            rotXDeg: { value: Math.round(THREE.MathUtils.radToDeg(TORCH_POSE.rot.x)), min: -180, max: 180, step: 1 },
            rotYDeg: { value: Math.round(THREE.MathUtils.radToDeg(TORCH_POSE.rot.y)), min: -180, max: 180, step: 1 },
            rotZDeg: { value: Math.round(THREE.MathUtils.radToDeg(TORCH_POSE.rot.z)), min: -180, max: 180, step: 1 },
            scale: { value: TORCH_POSE.scale, min: 0.2, max: 1.5, step: 0.01 },
            hiddenYOffset: { value: TORCH_POSE.hiddenYOffset ?? -0.8, min: -2.0, max: -0.2, step: 0.01 },
        },
        ({ hidden: !debugMode, collapsed: true } as any)
    );

    const [rightHandStickPoseDebug, setRightHandStickPoseDebug] = useControls(
        'Right Hand / Stick',
        () => ({
            xOffset: { value: RIGHT_HAND_HELD_ITEM_POSES.stick.xOffset ?? 0, min: -1.0, max: 1.0, step: 0.01 },
            y: { value: RIGHT_HAND_HELD_ITEM_POSES.stick.y, min: -1.2, max: 0.6, step: 0.01 },
            z: { value: RIGHT_HAND_HELD_ITEM_POSES.stick.z, min: -2.0, max: -0.1, step: 0.01 },
            scale: { value: RIGHT_HAND_HELD_ITEM_POSES.stick.scale, min: 0.1, max: 2.0, step: 0.01 },
            rotXDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick.rot?.x ?? 0), min: -180, max: 180, step: 1 },
            rotYDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick.rot?.y ?? 0), min: -180, max: 180, step: 1 },
            rotZDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick.rot?.z ?? 0), min: -180, max: 180, step: 1 },
            'Save To Code': button((get) => (async () => {
                try {
                    const xOffset = (typeof get === 'function' ? (get('Right Hand / Stick.xOffset') as number) : undefined) ?? rightHandStickPoseDebug.xOffset;
                    const y = (typeof get === 'function' ? (get('Right Hand / Stick.y') as number) : undefined) ?? rightHandStickPoseDebug.y;
                    const z = (typeof get === 'function' ? (get('Right Hand / Stick.z') as number) : undefined) ?? rightHandStickPoseDebug.z;
                    const scale = (typeof get === 'function' ? (get('Right Hand / Stick.scale') as number) : undefined) ?? rightHandStickPoseDebug.scale;
                    const rotXDeg = (typeof get === 'function' ? (get('Right Hand / Stick.rotXDeg') as number) : undefined) ?? rightHandStickPoseDebug.rotXDeg;
                    const rotYDeg = (typeof get === 'function' ? (get('Right Hand / Stick.rotYDeg') as number) : undefined) ?? rightHandStickPoseDebug.rotYDeg;
                    const rotZDeg = (typeof get === 'function' ? (get('Right Hand / Stick.rotZDeg') as number) : undefined) ?? rightHandStickPoseDebug.rotZDeg;

                    const res = await fetch('/__vc/held-item-poses', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            kind: ItemType.STICK,
                            stick: {
                                xOffset,
                                y,
                                z,
                                scale,
                                rotOffset: {
                                    x: THREE.MathUtils.degToRad(rotXDeg),
                                    y: THREE.MathUtils.degToRad(rotYDeg),
                                    z: THREE.MathUtils.degToRad(rotZDeg),
                                }
                            }
                        })
                    });
                    if (!res.ok) throw new Error(`HTTP ${res.status} `);
                    console.log('[Right Hand / Stick] Saved pose to code.');
                } catch (err) {
                    console.error('[Right Hand / Stick] Save failed:', err);
                }
            })()),
        }),
        ({ hidden: !debugMode, collapsed: true } as any)
    );

    const [rightHandStonePoseDebug, setRightHandStonePoseDebug] = useControls(
        'Right Hand / Stone',
        () => ({
            xOffset: { value: RIGHT_HAND_HELD_ITEM_POSES.stone.xOffset ?? 0, min: -1.0, max: 1.0, step: 0.01 },
            y: { value: RIGHT_HAND_HELD_ITEM_POSES.stone.y, min: -1.2, max: 0.6, step: 0.01 },
            z: { value: RIGHT_HAND_HELD_ITEM_POSES.stone.z, min: -2.0, max: -0.1, step: 0.01 },
            scale: { value: RIGHT_HAND_HELD_ITEM_POSES.stone.scale, min: 0.1, max: 2.0, step: 0.01 },
            rotXDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone.rot?.x ?? 0), min: -180, max: 180, step: 1 },
            rotYDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone.rot?.y ?? 0), min: -180, max: 180, step: 1 },
            rotZDeg: { value: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone.rot?.z ?? 0), min: -180, max: 180, step: 1 },
            'Save To Code': button((get) => (async () => {
                try {
                    const xOffset = (typeof get === 'function' ? (get('Right Hand / Stone.xOffset') as number) : undefined) ?? rightHandStonePoseDebug.xOffset;
                    const y = (typeof get === 'function' ? (get('Right Hand / Stone.y') as number) : undefined) ?? rightHandStonePoseDebug.y;
                    const z = (typeof get === 'function' ? (get('Right Hand / Stone.z') as number) : undefined) ?? rightHandStonePoseDebug.z;
                    const scale = (typeof get === 'function' ? (get('Right Hand / Stone.scale') as number) : undefined) ?? rightHandStonePoseDebug.scale;
                    const rotXDeg = (typeof get === 'function' ? (get('Right Hand / Stone.rotXDeg') as number) : undefined) ?? rightHandStonePoseDebug.rotXDeg;
                    const rotYDeg = (typeof get === 'function' ? (get('Right Hand / Stone.rotYDeg') as number) : undefined) ?? rightHandStonePoseDebug.rotYDeg;
                    const rotZDeg = (typeof get === 'function' ? (get('Right Hand / Stone.rotZDeg') as number) : undefined) ?? rightHandStonePoseDebug.rotZDeg;

                    const res = await fetch('/__vc/held-item-poses', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            kind: ItemType.STONE,
                            stone: {
                                xOffset,
                                y,
                                z,
                                scale,
                                rotOffset: {
                                    x: THREE.MathUtils.degToRad(rotXDeg),
                                    y: THREE.MathUtils.degToRad(rotYDeg),
                                    z: THREE.MathUtils.degToRad(rotZDeg),
                                }
                            }
                        })
                    });
                    if (!res.ok) throw new Error(`HTTP ${res.status} `);
                    console.log('[Right Hand / Stone] Saved pose to code.');
                } catch (err) {
                    console.error('[Right Hand / Stone] Save failed:', err);
                }
            })()),
        }),
        ({ hidden: !debugMode, collapsed: true } as any)
    );

    useEffect(() => {
        if (!debugMode) return;
        setRightHandStickPoseDebug({
            xOffset: RIGHT_HAND_HELD_ITEM_POSES.stick!.xOffset ?? 0,
            y: RIGHT_HAND_HELD_ITEM_POSES.stick!.y,
            z: RIGHT_HAND_HELD_ITEM_POSES.stick!.z,
            scale: RIGHT_HAND_HELD_ITEM_POSES.stick!.scale,
            rotXDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick!.rot?.x ?? 0),
            rotYDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick!.rot?.y ?? 0),
            rotZDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stick!.rot?.z ?? 0),
        });
        setRightHandStonePoseDebug({
            xOffset: RIGHT_HAND_HELD_ITEM_POSES.stone!.xOffset ?? 0,
            y: RIGHT_HAND_HELD_ITEM_POSES.stone!.y,
            z: RIGHT_HAND_HELD_ITEM_POSES.stone!.z,
            scale: RIGHT_HAND_HELD_ITEM_POSES.stone!.scale,
            rotXDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone!.rot?.x ?? 0),
            rotYDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone!.rot?.y ?? 0),
            rotZDeg: THREE.MathUtils.radToDeg(RIGHT_HAND_HELD_ITEM_POSES.stone!.rot?.z ?? 0),
        });
    }, [debugMode, setRightHandStickPoseDebug, setRightHandStonePoseDebug]);

    // Swing: wind-up, a fast strike that makes contact at STRIKE_CONTACT_MS
    // (when useTerrainInteraction applies the hit), then a slower recover.
    const isDigging = useRef(false);
    const digProgress = useRef(0); // seconds into the swing
    const swingStyle = useRef<'CHOP' | 'DIG' | 'SHOVEL' | 'SMASH' | 'THROW' | 'SAW' | 'EAT' | 'PULL' | 'BLOW'>('DIG');
    /** How far food is held out, and how low (0..1 each, eased). */
    const offered = useMemo(() => ({ out: 0, low: 0 }), []);
    const swingOff = useMemo(() => new THREE.Vector3(), []);
    const swingScratch = useMemo(() => ({
        ePose: new THREE.Euler(), eSwing: new THREE.Euler(),
        qPose: new THREE.Quaternion(), qSwing: new THREE.Quaternion(), qFinal: new THREE.Quaternion(),
        grip: new THREE.Vector3(), gripCam: new THREE.Vector3(), back: new THREE.Vector3(),
    }), []);
    const impactKick = useRef(0);
    const impactKickTarget = useRef(0);

    // Torch animation state
    const torchProgress = useRef(0);
    const torchTargetPos = useRef(new THREE.Vector3(-0.5, -0.3, -0.4));
    const torchHiddenPos = useRef(new THREE.Vector3(-0.5, -1.10, -0.4));
    const torchPosTemp = useRef(new THREE.Vector3());
    const torchRotDefault = useRef(new THREE.Euler(TORCH_POSE.rot.x, TORCH_POSE.rot.y, TORCH_POSE.rot.z));
    const torchScaleDefault = useRef(TORCH_POSE.scale);

    // Right-hand item animation state
    const rightItemProgress = useRef(0);
    const rightItemTargetPos = useRef(new THREE.Vector3(PICKAXE_POSE.x, 0, 0));
    const rightItemHiddenPos = useRef(new THREE.Vector3(PICKAXE_POSE.x, -1.10, 0));
    const rightItemPosTemp = useRef(new THREE.Vector3());

    // Debug controls
    const { debugPos, debugRot } = usePickaxeDebug();

    // Throw: the same swing timeline in a flick style. `vc-swing` { style }: a strike that is no action on the land.
    useEffect(() => {
        const start = (style: typeof swingStyle.current) => {
            swingStyle.current = style;
            isDigging.current = true;
            digProgress.current = 0;
        };
        const onThrow = () => start('THROW');
        const onSwing = (e: Event) => start((e as CustomEvent<{ style: 'CHOP' | 'DIG' | 'SMASH' | 'EAT' | 'PULL' | 'BLOW' }>).detail.style);
        window.addEventListener('vc-throw', onThrow);
        window.addEventListener('vc-swing', onSwing);
        return () => { window.removeEventListener('vc-throw', onThrow); window.removeEventListener('vc-swing', onSwing); };
    }, []);

    // Swing whenever a strike starts (mouse or touch), in the style of the action.
    useEffect(() => useInputStore.subscribe((st, prev) => {
        const a = st.interactionAction;
        if (a === prev.interactionAction) return;
        if (a === 'DIG' || a === 'CHOP' || a === 'SMASH' || a === 'SAW') {
            if (isDigging.current && digProgress.current < SWING_CONTACT) return;
            const inv = useInventoryStore.getState();
            swingStyle.current = a === 'DIG' && inv.inventorySlots[inv.selectedSlotIndex] === ItemType.SHOVEL ? 'SHOVEL' : a;
            isDigging.current = true;
            digProgress.current = 0;
        }
    }), []);

    useEffect(() => {
        const handleImpact = (e: Event) => {
            const ce = e as CustomEvent;
            const detail = (ce.detail ?? {}) as { action?: string; ok?: boolean };
            if (!isPointerCaptured()) return;
            if (detail.action === 'DIG' || detail.action === 'CHOP' || detail.action === 'SMASH' || detail.action === 'SAW') {
                // Contact: recoil (a hard jolt off unbreakable rock).
                impactKickTarget.current = detail.ok === false ? 1.0 : 0.65;
            } else if (detail.action === 'BUILD') {
                impactKickTarget.current = 0.25;
            }
        };
        window.addEventListener('tool-impact', handleImpact as EventListener);
        return () => window.removeEventListener('tool-impact', handleImpact as EventListener);
    }, []);

    useEffect(() => {
        if (groupRef.current && camera && scene) {
            scene.add(camera);
            camera.add(groupRef.current);
            return () => {
                camera.remove(groupRef.current);
                scene.remove(camera);
            };
        }
    }, [camera, scene]);

    const capabilities = useMemo(() => {
        const item = activeCustomTool || selectedItem;
        return getToolCapabilities(item as any);
    }, [activeCustomTool, selectedItem]);

    useFrame((state, delta) => {
        frameProfiler.begin('first-person-tools');
        if (!torchRef.current && !rightItemRef.current) {
            frameProfiler.end('first-person-tools');
            return;
        }
        // --- Body motion (applied to the whole hand rig, in camera space) ---
        {
            const m = motion;
            const dt = Math.max(delta, 1e-3);
            const cam = camera.position;
            m.euler.setFromQuaternion(camera.quaternion, 'YXZ');
            if (!m.primed) {
                m.lastCam.copy(cam); m.lastYaw = m.euler.y; m.lastPitch = m.euler.x; m.primed = true;
            }
            const dx = cam.x - m.lastCam.x, dz = cam.z - m.lastCam.z, dy = cam.y - m.lastCam.y;
            m.lastCam.copy(cam);
            let spd = Math.hypot(dx, dz) / dt;
            const vy = dy / dt;
            if (spd > 20) spd = 0; // teleports and respawns
            m.speed += (Math.min(spd, 8) - m.speed) * Math.min(1, dt * 8);
            // One bob per stride (footsteps every 1.9 m).
            m.phase += (Math.min(spd, 8) * dt / 1.9) * Math.PI;
            const walk = THREE.MathUtils.smoothstep(m.speed, 0.3, 4.0);
            // Landing: a short dip after a real fall.
            if (m.lastVy < -4 && vy > -1) m.dip = Math.min(0.07, -m.lastVy * 0.008);
            m.lastVy = vy;
            m.dip *= Math.exp(-dt * 7);
            // A weight just taken in: the hand gives under it and comes back.
            if (hand.give > 0) { m.dip = Math.max(m.dip, hand.give * 0.06); hand.give = 0; }
            // Look lag: the hands trail a turn a little, then catch up.
            let dYaw = m.euler.y - m.lastYaw;
            if (dYaw > Math.PI) dYaw -= Math.PI * 2; else if (dYaw < -Math.PI) dYaw += Math.PI * 2;
            const dPitch = m.euler.x - m.lastPitch;
            if (pieces.current && loadRef.current) {
                const sin = Math.sin(m.euler.y), cos = Math.cos(m.euler.y), there = spd > 0 || Math.hypot(dx, dz) < 0.01;
                const o = held.step(Math.min(dt, 0.1), weight, {
                    yaw: dYaw, pitch: dPitch, step: hand.footfall,
                    right: there ? (dx * cos - dz * sin) / dt : 0, up: there ? vy : 0, forward: there ? (-dx * sin - dz * cos) / dt : 0,
                });
                loadRef.current.position.set(LOAD_HOLD.x + o.x, LOAD_HOLD.y + o.y, LOAD_HOLD.z + o.z);
                loadRef.current.rotation.set(o.pitch, o.yaw, o.roll);
            }
            hand.footfall = 0;
            m.lastYaw = m.euler.y; m.lastPitch = m.euler.x;
            const tYaw = THREE.MathUtils.clamp(-dYaw / dt * 0.02, -0.07, 0.07);
            const tPitch = THREE.MathUtils.clamp(-dPitch / dt * 0.02, -0.05, 0.05);
            const k = Math.min(1, dt * 10);
            m.lagYaw += (tYaw - m.lagYaw) * k;
            m.lagPitch += (tPitch - m.lagPitch) * k;
            if (groupRef.current) {
                groupRef.current.position.set(
                    walk * 0.011 * Math.sin(m.phase) + m.lagYaw * 0.25,
                    walk * 0.009 * -Math.abs(Math.cos(m.phase)) - m.dip + m.lagPitch * 0.2,
                    0
                );
                groupRef.current.rotation.set(m.lagPitch * 0.6, m.lagYaw * 0.6, walk * 0.012 * Math.sin(m.phase));
            }
            // Fill light for the held item follows how bright the surroundings
            // are (fog colour): full by day, low at night and underground,
            // where it used to make the hands glow.
            if (fillLightRef.current) {
                const fc = sharedUniforms.uFogColor.value as THREE.Color;
                const lum = fc.r * 0.2126 + fc.g * 0.7152 + fc.b * 0.0722;
                fillLightRef.current.intensity = 0.12 + 0.88 * THREE.MathUtils.clamp(lum * 1.6, 0, 1);
            }
        }

        const aspect = size.width / size.height;
        const responsiveX = THREE.MathUtils.clamp(aspect / 1.1, 0.5, 1.0);
        const time = state.clock.getElapsedTime();
        const swayX = Math.sin(time * 2) * 0.005 + body.shiver * 0.007; // hands tremble in the cold
        const swayY = Math.cos(time * 4) * 0.005;

        let positionX = (debugPos.current.x * responsiveX) + swayX;
        let positionY = debugPos.current.y + swayY;
        let positionZ = debugPos.current.z;
        let rotationX = debugRot.current.x;
        let rotationY = debugRot.current.y;
        let rotationZ = debugRot.current.z;

        let swingPitch = 0;
        let swingRoll = 0;
        swingOff.set(0, 0, 0);
        // Debug: window.__vcSwingHold = { t, style } freezes the swing at t seconds.
        const hold = (window as unknown as { __vcSwingHold?: { t: number; style?: 'CHOP' | 'DIG' | 'SHOVEL' | 'SMASH' | 'THROW' | 'SAW' | 'EAT' | 'BLOW' } }).__vcSwingHold;
        if (hold) {
            isDigging.current = true;
            digProgress.current = hold.t;
            if (hold.style) swingStyle.current = hold.style;
        }
        if (isDigging.current) {
            if (!hold) digProgress.current += delta;
            // Another thing in the hand: the shell has left the lips.
            if (!hold && swingStyle.current === 'BLOW' && selectedItem !== ItemType.CONCH) digProgress.current = CONCH_SECONDS + 0.3;
            const t = digProgress.current;
            if (swingStyle.current === 'EAT') {
                // Up to the mouth, just under the view, and down again.
                const u = Math.min(1, t / (BITE * 2)), up = Math.sin(u * Math.PI) ** 0.7;
                swingOff.set(-0.27 * up, 0.02 * up, 0.24 * up);
                swingPitch = 0.45 * up;
                swingRoll = 0.3 * up;
                if (u >= 1) { isDigging.current = false; digProgress.current = 0; }
            } else if (swingStyle.current === 'BLOW') {
                // Up to the lips, held there while it sounds, shaking a little with the breath.
                const up = THREE.MathUtils.smoothstep(t, 0, BREATH) * (1 - THREE.MathUtils.smoothstep(t, CONCH_SECONDS - 0.5, CONCH_SECONDS + 0.3)), shake = up * Math.sin(t * 41) * 0.0014;
                swingOff.set(-0.19 * up + shake, 0.055 * up + shake, 0.13 * up);
                swingPitch = 1.5 * up + shake * 3;
                swingRoll = -0.35 * up;
                if (t >= CONCH_SECONDS + 0.3) { isDigging.current = false; digProgress.current = 0; }
            } else if (t < SWING_DURATION) {
                // -1 = fully raised, +1 = at contact.
                let k: number;
                if (t < SWING_WINDUP) {
                    const u = t / SWING_WINDUP;
                    k = -(1 - (1 - u) * (1 - u)); // ease out into the raise
                } else if (t < SWING_CONTACT) {
                    const u = (t - SWING_WINDUP) / (SWING_CONTACT - SWING_WINDUP);
                    k = -1 + 2 * u * u; // accelerate into the blow
                } else {
                    const u = (t - SWING_CONTACT) / (SWING_DURATION - SWING_CONTACT);
                    k = 1 - u * u * (3 - 2 * u); // settle back
                }
                // Screen-space swing around the grip: pitch tips the head
                // forward (-) / back over the shoulder (+), roll swings it
                // left (+) / right (-).
                const style = swingStyle.current;
                const up = Math.max(-k, 0), down = Math.max(k, 0);
                if (style === 'CHOP') {
                    // Wind-up cocks it up and right (tipping it back took it
                    // past the camera); the blow drives the head at the aim.
                    swingPitch = -down * 0.5;
                    swingRoll = -up * 0.3 + down * 0.5;
                    swingOff.set(up * 0.05 - down * 0.08, up * 0.08 + down * 0.06, -down * 0.12);
                } else if (style === 'SHOVEL') {
                    // Drawn back, pushed in, and the load lifted out as it settles.
                    const lifted = t > SWING_CONTACT ? Math.sin(((t - SWING_CONTACT) / (SWING_DURATION - SWING_CONTACT)) * Math.PI) : 0;
                    swingPitch = up * 0.12 - down * 0.42 + lifted * 0.3;
                    swingRoll = -up * 0.05;
                    swingOff.set(-down * 0.1, up * 0.04 - down * 0.1 + lifted * 0.09, up * 0.12 - down * 0.3);
                } else if (style === 'SAW') {
                    // A push-and-draw stroke along the blade (the saw lies across the view).
                    const stroke = Math.sin((t / SWING_DURATION) * Math.PI * 2);
                    swingPitch = -0.35 * (up + down) - 0.1;
                    swingRoll = 1.05 * Math.min(1, (up + down) * 3);
                    swingOff.set(-0.12 * Math.min(1, (up + down) * 3), -0.05, -0.2 * stroke - 0.05);
                } else if (style === 'THROW') {
                    // Draw back beside the ear, then flick forward and up.
                    swingPitch = up * 0.35 - down * 0.4;
                    swingRoll = -up * 0.1;
                    swingOff.set(up * 0.04 - down * 0.06, up * 0.12 + down * 0.08, up * 0.12 - down * 0.35);
                } else if (style === 'PULL') {
                    // The rod goes up and back.
                    swingPitch = (up + down) * 0.5;
                    swingOff.set(0, (up + down) * 0.12, (up + down) * 0.08);
                } else if (style === 'SMASH') {
                    swingPitch = up * 0.15 - down * 0.5;
                    swingRoll = down * 0.15;
                    swingOff.set(-down * 0.08, up * 0.1 - down * 0.12, -down * 0.22);
                } else {
                    swingPitch = up * 0.12 - down * 0.7;
                    swingRoll = -up * 0.12 - down * 0.08;
                    swingOff.set(-down * 0.05, up * 0.1 - down * 0.02, -down * 0.15);
                }
            } else {
                isDigging.current = false;
                digProgress.current = 0;
            }
        } else {
            rotationZ += Math.sin(time * 2) * 0.02;
        }

        const reaching = Math.min(1, delta * 2.6);
        offered.out += (hand.offer - offered.out) * reaching;
        offered.low += ((hand.offerLow ? hand.offer : 0) - offered.low) * reaching;
        if (offered.out > 0.002) {
            swingOff.x -= 0.43 * offered.out; swingOff.y -= 0.07 * offered.out + 0.1 * offered.low; swingOff.z -= 0.2 * offered.out;
            swingPitch -= 0.16 * offered.out;
        }

        if (glass.raised > 0) { // a spyglass on its way to the eye
            const k = glass.raised * glass.raised * (3 - 2 * glass.raised);
            swingOff.x -= 0.5 * k; swingOff.y += 0.34 * k; swingOff.z += 0.3 * k;
        }

        impactKick.current = THREE.MathUtils.lerp(impactKick.current, impactKickTarget.current, 1 - Math.pow(0.10, delta * 60));
        impactKickTarget.current = THREE.MathUtils.lerp(impactKickTarget.current, 0.0, 1 - Math.pow(0.02, delta * 60));
        positionZ += impactKick.current * 0.06;
        rotationX += impactKick.current * 0.10;

        const laidDown = isAsleep(); // what one holds is put aside for the night
        const leftHandShown = isTorch(selectedItem) && !carriedLog && !laidDown;
        torchProgress.current = THREE.MathUtils.lerp(torchProgress.current, leftHandShown ? 1 : 0, (leftHandShown ? 2.2 : 2.8) * delta);
        if (torchRef.current) {
            const ease = torchProgress.current * torchProgress.current * (3 - 2 * torchProgress.current);
            if (debugMode) {
                torchTargetPos.current.set(torchPoseDebug.posX * responsiveX, torchPoseDebug.posY, torchPoseDebug.posZ);
                torchHiddenPos.current.set(torchPoseDebug.posX * responsiveX, torchPoseDebug.posY + torchPoseDebug.hiddenYOffset, torchPoseDebug.posZ);
            } else {
                const torchX = (TORCH_POSE.x + (TORCH_POSE.xOffset ?? 0)) * responsiveX;
                torchTargetPos.current.set(torchX, TORCH_POSE.y, TORCH_POSE.z);
                // Parked well below the view: the torch stays visible for shader
                // warm-up, and at the pose's own offset its flame peeked in.
                torchHiddenPos.current.set(torchX, TORCH_POSE.y + (TORCH_POSE.hiddenYOffset ?? -0.8) - 1.2, TORCH_POSE.z);
            }
            torchPosTemp.current.copy(torchHiddenPos.current).lerp(torchTargetPos.current, ease);
            torchRef.current.position.copy(torchPosTemp.current);
            torchRef.current.rotation.set(
                (debugMode ? THREE.MathUtils.degToRad(torchPoseDebug.rotXDeg) : torchRotDefault.current.x) + Math.sin(time * 1.4) * 0.012,
                (debugMode ? THREE.MathUtils.degToRad(torchPoseDebug.rotYDeg) : torchRotDefault.current.y) + Math.cos(time * 1.1) * 0.012,
                (debugMode ? THREE.MathUtils.degToRad(torchPoseDebug.rotZDeg) : torchRotDefault.current.z)
            );
            torchRef.current.scale.setScalar(debugMode ? torchPoseDebug.scale : torchScaleDefault.current);
            // Stays visible (parked below the view when not held) so the load-time
            // warm-up compiles it; toggling visibility stalled the first light-up.
            torchRef.current.visible = true;
        }

        // Raise only once the shown item is the wanted one; otherwise lower
        // (quickly when another item is waiting), then swap out of view.
        const switching = shownRight !== wantedRight;
        const rightHandShown = !!shownRight && !switching && !laidDown && !(rafts.aboard && rafts.idle < 1.6); // the pole is in it
        const rate = rightHandShown ? (rightItemProgress.current < 0.5 ? 5.0 : 3.2) : (switching && wantedRight ? 10.0 : 3.0);
        rightItemProgress.current = THREE.MathUtils.lerp(rightItemProgress.current, rightHandShown ? 1 : 0, Math.min(1, rate * delta));
        if (switching && rightItemProgress.current < 0.06 && !swapPending.current) {
            swapPending.current = true;
            setShownRight(wantedRight);
        }
        if (!switching) swapPending.current = false;
        // On its way up from the ground: the hold is ready, the flight fills it.
        const awaited = rightHandShown && hand.incoming !== null;
        if (awaited) rightItemProgress.current = 1;
        if (rightItemRef.current) {
            const rease = rightItemProgress.current * rightItemProgress.current * (3 - 2 * rightItemProgress.current);
            const pose = shownRight
                ? (debugMode && (shownRight === 'stick' || shownRight === 'stone')
                    ? (shownRight === 'stick'
                        ? {
                            xOffset: rightHandStickPoseDebug.xOffset,
                            y: rightHandStickPoseDebug.y,
                            z: rightHandStickPoseDebug.z,
                            scale: rightHandStickPoseDebug.scale,
                            rot: {
                                x: THREE.MathUtils.degToRad(rightHandStickPoseDebug.rotXDeg),
                                y: THREE.MathUtils.degToRad(rightHandStickPoseDebug.rotYDeg),
                                z: THREE.MathUtils.degToRad(rightHandStickPoseDebug.rotZDeg)
                            }
                        }
                        : {
                            xOffset: rightHandStonePoseDebug.xOffset,
                            y: rightHandStonePoseDebug.y,
                            z: rightHandStonePoseDebug.z,
                            scale: rightHandStonePoseDebug.scale,
                            rot: {
                                x: THREE.MathUtils.degToRad(rightHandStonePoseDebug.rotXDeg),
                                y: THREE.MathUtils.degToRad(rightHandStonePoseDebug.rotYDeg),
                                z: THREE.MathUtils.degToRad(rightHandStonePoseDebug.rotZDeg)
                            }
                        })
                    : (shownTool
                        ? (RIGHT_HAND_HELD_ITEM_POSES[shownTool.baseType] ?? RIGHT_HAND_HELD_ITEM_POSES.stick)
                        // A rope in its coil is held like a stone.
                        : isMade(shownRight) && (MADE[shownRight].use === 'hang' || isFlowerItem(shownRight)) ? HANGING_POSE : shownRight === ItemType.SPYGLASS ? GLASS_POSE : shownRight === ItemType.CONCH ? CONCH_POSE : shownRight === ItemType.BERRIES || isSeed(shownRight) ? HANDFUL_POSE : RIGHT_HAND_HELD_ITEM_POSES[isMade(shownRight) ? MADE[shownRight].heldLike : shownRight === ItemType.ROPE ? ItemType.STONE : shownRight as ItemType]))
                : null;
            if (pose) {
                const animOffsetY = positionY - (debugPos.current.y + swayY);
                const animOffsetZ = positionZ - debugPos.current.z;
                const x = (positionX + (pose.xOffset ?? 0) * responsiveX);
                rightItemTargetPos.current.set(x, pose.y + animOffsetY, pose.z + animOffsetZ);
                rightItemHiddenPos.current.set(x, pose.y - 0.80, pose.z);
                rightItemPosTemp.current.copy(rightItemHiddenPos.current).lerp(rightItemTargetPos.current, rease);
                const rot = pose.rot;
                const sw = swingScratch;
                sw.qPose.setFromEuler(sw.ePose.set(
                    rotationX + (rot?.x ?? 0) + Math.sin(time * 1.4) * 0.012,
                    rotationY + (rot?.y ?? 0) + Math.cos(time * 1.1) * 0.012,
                    rotationZ + (rot?.z ?? 0)
                ));
                sw.qSwing.setFromEuler(sw.eSwing.set(swingPitch, 0, swingRoll));
                sw.qFinal.multiplyQuaternions(sw.qSwing, sw.qPose);
                // Long items turn about the hand near the butt of the handle;
                // stones and flakes about their centre.
                const heldItem = shownTool ? shownTool.baseType : shownRight;
                const long = heldItem === ItemType.STICK || heldItem === ItemType.PICKAXE || heldItem === ItemType.AXE || (isMade(heldItem) && MADE[heldItem].heldLike === ItemType.STICK);
                sw.grip.set(0, long ? -0.3 : 0, 0).multiplyScalar(pose.scale);
                sw.gripCam.copy(sw.grip).applyQuaternion(sw.qPose).add(rightItemPosTemp.current);
                sw.back.copy(sw.grip).negate().applyQuaternion(sw.qFinal);
                rightItemRef.current.position.copy(sw.gripCam).add(sw.back).add(swingOff);
                rightItemRef.current.quaternion.copy(sw.qFinal);

                rightItemRef.current.scale.setScalar(pose.scale);
                rightItemRef.current.visible = rease > 0.01 && !awaited && glass.power === 1;
                if (awaited && groupRef.current) {
                    groupRef.current.updateMatrix();
                    rightItemRef.current.updateMatrix();
                    hand.hold.multiplyMatrices(groupRef.current.matrix, rightItemRef.current.matrix);
                }
            } else {
                rightItemRef.current.visible = false;
            }
            const seen = rightItemRef.current.visible && rease > 0.9 && !carriedLog && typeof shownRight === 'string';
            hand.at.shows = seen ? shownRight as ItemType : null;
            if (seen) { const p = rightItemRef.current.getWorldPosition(heldAt); hand.at.x = p.x; hand.at.y = p.y; hand.at.z = p.z; }
        }

        // Update Glow Boost decay
        if (glowBoost.current > 0) {
            const elapsed = Date.now() - luminaGlowStartTime.current;
            if (elapsed > luminaGlowDuration.current) {
                glowBoost.current = 0;
            } else {
                // Smooth decay
                const t = elapsed / luminaGlowDuration.current;
                glowBoost.current = 5.0 * (1.0 - t * t); // slightly faster falloff
            }
        }

        // Update Lumina Light
        if (luminaLightRef.current) {
            const isLumina = capabilities.isLuminaTool;
            const count = capabilities.luminaCount ?? 0;
            // Like any small lamp it is hardly seen by day.
            const day = THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.05, 0.3) * (1 - useEnvironmentStore.getState().undergroundBlend);
            const intensity = isLumina ? count * 1.5 * (1 - 0.8 * day) + glowBoost.current : 0;

            // Dim rather than hide: toggling `visible` changes the light count
            // and recompiles every lit shader.
            luminaLightRef.current.intensity = intensity;
            if (intensity > 0) luminaLightRef.current.distance = 8 + intensity * 2;
        }
        frameProfiler.end('first-person-tools');
    });


    return (
        <group ref={groupRef}>
            <pointLight ref={fillLightRef} position={[0.5, 0.5, 0.5]} intensity={1.0} distance={2} decay={2} />
            <pointLight
                ref={luminaLightRef}
                position={[0.5, 0.2, -0.5]}
                intensity={0}
                color={ITEM_COLORS.flora.glow}
                distance={8}
                decay={2}
            />
            <group ref={torchRef}>
                <TorchTool active={isTorch(selectedItem)} pitch={selectedItem === ItemType.PITCH} />
            </group>
            {/* Fire sound for held torch - conditionally rendered so mount/unmount controls playback */}
            {isTorch(selectedItem) && <TorchSound />}
            {selectedItem === ItemType.GLASSLAMP && !carriedLog && <PooledPointLight position={[0.15, 0.05, -1.5]} {...LAMP_LIGHT} intensity={1.9} distance={18} castShadow={false} />}
            <group ref={loadRef} position={LOAD_HOLD}>
                {carriedLog && (
                    <group rotation={[0.1, 0.12, Math.PI / 2 - 0.08]}>
                        {ruleOf(carriedLog.kind).upright
                            ? <group position={[0, -0.25, 0.25]} rotation={[0, 0, -Math.PI / 2 + 0.08]}><PieceMesh piece={carriedLog} /></group>
                            // Furniture is held by its top, the legs hanging down.
                            : ruleOf(carriedLog.kind).furniture ? <group position={[-0.5, 0, -0.2]} rotation={[0, 1.35, 0]}><PieceMesh piece={carriedLog} /></group>
                            // Stairs lie flat across the arms, treads up.
                            : carriedLog.rise ? <group position={[-0.12, 0, -0.1]} rotation={[0, 1.35, 0]}><group rotation={[-Math.atan2(carriedLog.rise, carriedLog.length), 0, 0]}><PieceMesh piece={carriedLog} /></group></group>
                            : <group rotation={[0, isBoard(carriedLog.kind) ? 1.2 : 0, 0]}><PieceMesh piece={carriedLog} /></group>}
                    </group>
                )}
                {/* The rest of the load, stacked under the piece in hand. */}
                {carriedLog && !ruleOf(carriedLog.kind).upright && underLoad.map(({ piece, drop }) => (
                    <group key={piece.id} position={[0, -drop, 0]} rotation={[0.1, 0.12, Math.PI / 2 - 0.08]}>
                        <group rotation={[0, isBoard(piece.kind) ? 1.2 : 0, 0]}><PieceMesh piece={piece} /></group>
                    </group>
                ))}
            </group>
            <group ref={rightItemRef}>
                {/* 
                  Prevent UniversalTool from rendering the torch (and its extra PointLight) 
                  when TorchTool is already handling it in the left hand.
                */}
                <UniversalTool item={shownTool || shownRight} />
            </group>
        </group>
    );
};

function usePickaxeDebug() {
    const debugPos = useRef({ x: PICKAXE_POSE.x, y: PICKAXE_POSE.y, z: PICKAXE_POSE.z });
    const debugRot = useRef({ x: PICKAXE_POSE.rot.x, y: PICKAXE_POSE.rot.y, z: PICKAXE_POSE.rot.z });
    const keysPressed = useRef<Set<string>>(new Set());
    const DEBUG_ENABLED = false;

    useEffect(() => {
        if (!DEBUG_ENABLED) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            const key = e.key.toLowerCase();
            if (['x', 'y', 'z', 't'].includes(key)) keysPressed.current.add(key);
        };
        const handleKeyUp = (e: KeyboardEvent) => {
            const key = e.key.toLowerCase();
            if (['x', 'y', 'z', 't'].includes(key)) keysPressed.current.delete(key);
        };
        const handleMouseMove = (e: MouseEvent) => {
            if (keysPressed.current.size === 0) return;
            const sensitivity = 0.005;
            const rotSensitivity = 0.01;
            if (keysPressed.current.has('t')) {
                debugPos.current.x += e.movementX * sensitivity;
                debugPos.current.y -= e.movementY * sensitivity;
            }
            if (keysPressed.current.has('x')) debugRot.current.x += e.movementY * rotSensitivity;
            if (keysPressed.current.has('y')) debugRot.current.y += e.movementX * rotSensitivity;
            if (keysPressed.current.has('z')) debugRot.current.z += e.movementX * rotSensitivity;
        };
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        window.addEventListener('mousemove', handleMouseMove);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
            window.removeEventListener('mousemove', handleMouseMove);
        };
    }, []);

    return { debugPos, debugRot };
}

/**
 * TorchSound - Plays fire crackling sound when held torch is selected.
 * Mount/unmount controls playback via AudioManager ambient events.
 */
const TorchSound: React.FC = () => {
    useEffect(() => {
        // Start fire loop on mount (torch selected)
        window.dispatchEvent(new CustomEvent('vc-audio-ambient-enter', {
            detail: { soundId: 'fire_loop', fadeIn: 300 }
        }));

        return () => {
            // Stop fire loop on unmount (torch deselected)
            window.dispatchEvent(new CustomEvent('vc-audio-ambient-exit', {
                detail: { soundId: 'fire_loop', fadeOut: 200 }
            }));
        };
    }, []);

    return null;
};
