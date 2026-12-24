import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { getCutWoodMaterial } from '@core/graphics/scans';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CylinderCollider, useRapier, type RapierRigidBody } from '@react-three/rapier';
import { getTreeLeafMaterial, getTreeWoodMaterial, treeBarkColor } from '@features/flora/trees/treeMaterials';
import { getFelledTrunk } from '@features/flora/trees/felledTrunk';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

interface FallingTreeProps {
    position: THREE.Vector3;
    type: number;
    seed: number; // treeSeed(localX, localZ) of the static tree
    /** Static instance scale and geometry variant, so the felled copy matches. */
    scale: number;
    /** Identifies the trunk for sawing (userData and fallenTreeBodies). */
    id: string;
    variant: number;
    /** Way it goes over: from the axe through the trunk (level). */
    push: THREE.Vector3;
}

/** Live felled-tree bodies by id, so a saw stroke can find the trunk it hit. The body's origin is the cut. */
export const fallenTreeBodies = new Map<string, { body: RapierRigidBody; type: number; scale: number; bark: string }>();

if (typeof window !== 'undefined') (window as unknown as { __fallenTrees: typeof fallenTreeBodies }).__fallenTrees = fallenTreeBodies; // debug handle

const UP = new THREE.Vector3(0, 1, 0);
/** The last fibres give: it starts to go over this slowly (radians, radians a second). */
const LEAN = 0.02, START = 0.09;
const FALL_GRAVITY = 12;
/** How much of its swing is left after it has hit the ground. */
const REBOUND = 0.22;
const LEAF_COLOR: Partial<Record<number, string>> = { [TreeType.PINE]: '#3f5a38', [TreeType.ACACIA]: '#7a8446', [TreeType.PALM]: '#6d8a3e' };

const woodSound = (kind: 'fell' | 'crash', at: THREE.Vector3, eye: THREE.Vector3) =>
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind, loudness: THREE.MathUtils.clamp(1.2 - at.distanceTo(eye) / 70, 0.1, 1.2) } }));

/**
 * A tree going over: it leans on its hinge, creaks, gathers speed and comes down
 * on its trunk and limbs. The fall itself is worked out (a pole tipping about the
 * edge of its stump), which looks right every time; once it hits something
 * it is an ordinary loose body and comes to rest on the ground as it lies.
 */
export const FallingTree: React.FC<FallingTreeProps> = React.memo(({ id, position, type, seed, scale, variant, push }) => {
    const bodyRef = useRef<RapierRigidBody>(null);
    const { world, rapier } = useRapier();
    const { wood, leaves, face, pieces, cut } = useMemo(() => getFelledTrunk(type, variant), [type, variant]);
    const [landed, setLanded] = useState(false);
    const bark = treeBarkColor(type);

    // Drawn exactly as it stood: the standing trees' own materials, as one
    // instance at its old place in the chunk (which seeds its greens). New
    // materials here meant new shaders, and a two-second freeze per tree.
    const wooden = useRef<THREE.InstancedMesh>(null);
    const leafy = useRef<THREE.InstancedMesh>(null);
    const ringed = useRef<THREE.InstancedMesh>(null);
    const inChunk = (v: number) => ((v % 32) + 32) % 32;
    const at = useMemo(() => new THREE.Vector3(inChunk(position.x), position.y, inChunk(position.z)), [position.x, position.y, position.z]);
    // Same rotation formula as the worker's instance matrices (treeInstance.ts).
    const turn = useMemo(() => new THREE.Quaternion().setFromAxisAngle(UP, (seed % 1) * Math.PI * 2), [seed]);
    useLayoutEffect(() => {
        const place = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(scale, scale, scale));
        for (const m of [wooden.current, leafy.current, ringed.current]) {
            if (!m) continue;
            m.setMatrixAt(0, place);
            m.instanceMatrix.needsUpdate = true;
            m.computeBoundingSphere();
        }
    }, [at, turn, scale]);

    /** The cut: the body turns about it. */
    const foot = useMemo(() => position.clone().addScaledVector(UP, cut.height * scale), [position, cut, scale]);
    /** Trunk and limbs from the cut, in metres. */
    const limbs = useMemo(() => pieces.map((p) => {
        const quaternion = turn.clone().multiply(p.quaternion);
        const base = p.position.clone().setY(p.position.y - cut.height).multiplyScalar(scale).applyQuaternion(turn);
        const along = UP.clone().applyQuaternion(quaternion);
        const length = p.length * scale;
        return { quaternion, base, along, length, radius: p.radius * scale, middle: base.clone().addScaledVector(along, length / 2) };
    }), [pieces, cut, turn, scale]);
    const tall = useMemo(() => Math.max(2, ...limbs.map((l) => l.base.y + l.along.y * l.length)), [limbs]);

    const fall = useRef({ angle: LEAN, speed: START, begun: false, over: false });
    const axis = useMemo(() => UP.clone().cross(push).normalize(), [push]);
    const hinge = useMemo(() => foot.clone().addScaledVector(push, cut.radius * scale * 0.8), [foot, push, cut, scale]);

    useEffect(() => {
        if (bodyRef.current) fallenTreeBodies.set(id, { body: bodyRef.current, type, scale, bark });
        return () => { fallenTreeBodies.delete(id); };
    }, [id, type, scale, bark]);

    const spin = useMemo(() => new THREE.Quaternion(), []);
    const spot = useMemo(() => new THREE.Vector3(), []);
    const poseAt = (angle: number) => {
        spin.setFromAxisAngle(axis, angle);
        return spot.copy(foot).sub(hinge).applyQuaternion(spin).add(hinge);
    };

    /** First thing a trunk or limb runs into: ground, rock, another tree, a wall. */
    const strikes = (body: RapierRigidBody): THREE.Vector3 | null => {
        const from = new THREE.Vector3(), along = new THREE.Vector3();
        for (const l of limbs) {
            from.copy(l.base).applyQuaternion(spin).add(spot).y -= l.radius * 0.8;
            along.copy(l.along).applyQuaternion(spin);
            const hit = world.castRay(new rapier.Ray(from, along), l.length, true, undefined, undefined, undefined, body,
                (c) => c.parent()?.isFixed() === true && (c.parent()?.userData as { type?: string } | undefined)?.type !== 'stump');
            if (hit) return from.addScaledVector(along, hit.timeOfImpact);
        }
        return null;
    };

    useFrame(({ camera }, delta) => {
        const f = fall.current, body = bodyRef.current;
        if (f.over || !body) return;
        const leaf = LEAF_COLOR[type] ?? '#5d7a3a';
        if (!f.begun) {
            f.begun = true;
            woodSound('fell', foot, camera.position);
        }
        const dt = Math.min(delta, 0.05);
        f.speed += (1.5 * FALL_GRAVITY / tall) * Math.sin(f.angle) * dt;
        f.angle += f.speed * dt;
        const p = poseAt(f.angle);
        body.setNextKinematicTranslation(p);
        body.setNextKinematicRotation(spin);
        const hit = f.angle > 0.2 ? strikes(body) : null;
        if (!hit && f.angle < 2) return;
        f.over = true;
        setLanded(true);
        const crown = UP.clone().applyQuaternion(spin);
        const force = THREE.MathUtils.clamp(f.speed * tall / 9, 0.4, 1.4);
        const ground = hit ?? p.clone().addScaledVector(crown, tall * 0.7);
        woodSound('crash', ground, camera.position);
        emitImpact({ position: ground, direction: UP, kind: 'earth', color: '#6b5a42', strength: 2 * force, floorY: ground.y });
        if (type !== TreeType.CACTUS) for (const share of [0.55, 0.8, 1]) {
            const there = p.clone().addScaledVector(crown, tall * share);
            emitImpact({ position: there.setY(there.y + 0.8), direction: UP, kind: 'leaf', color: leaf, strength: 3 * force, floorY: ground.y });
        }
    });

    // It has hit: hand over to physics with what is left of the swing.
    useEffect(() => {
        const body = bodyRef.current;
        if (!landed || !body) return;
        const left = axis.clone().multiplyScalar(fall.current.speed * REBOUND);
        const heart = body.worldCom();
        body.setAngvel(left, true);
        body.setLinvel(left.clone().cross(new THREE.Vector3(heart.x, heart.y, heart.z).sub(hinge)), true);
    }, [landed, axis, hinge]);

    const offset: [number, number, number] = [-at.x, -at.y - cut.height * scale, -at.z];
    return (
        <RigidBody
            ref={bodyRef}
            position={foot}
            userData={{ type: 'fallen_tree', id }}
            colliders={false}
            type={landed ? 'dynamic' : 'kinematicPosition'}
            linearDamping={0.5}
            angularDamping={1.6}
            ccd={landed}
        >
            {limbs.map((l, i) => (
                <CylinderCollider key={i} args={[l.length / 2, l.radius]} position={l.middle} quaternion={l.quaternion} density={40} friction={1.4} restitution={0} />
            ))}
            <group position={offset}>
                <instancedMesh ref={wooden} args={[wood, getTreeWoodMaterial(type), 1]} castShadow receiveShadow />
                {leaves.getAttribute('position') && <instancedMesh ref={leafy} args={[leaves, getTreeLeafMaterial(type), 1]} castShadow receiveShadow />}
                {face && <instancedMesh ref={ringed} args={[face, getCutWoodMaterial(), 1]} receiveShadow />}
            </group>
        </RigidBody>
    );
});
