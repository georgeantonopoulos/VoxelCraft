import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { getCutWoodMaterial } from '@core/graphics/scans';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CylinderCollider, useBeforePhysicsStep, useRapier, type RapierRigidBody } from '@react-three/rapier';
import { getTreeLeafMaterial, getTreeWoodMaterial, treeBarkColor } from '@features/flora/trees/treeMaterials';
import { getFelledTrunk } from '@features/flora/trees/felledTrunk';
import { standsSolid } from '@core/physics/staticBodies';
import { crownTips, groundLost, groundUnder, pressCrown } from '../logic/crownRests';
import { shedSnow } from '../logic/snowShed';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { fallenTreeBodies, type FelledTree } from '@state/FelledTreeStore';

const UP = new THREE.Vector3(0, 1, 0);
/** The last fibres give: it starts to go over this slowly (radians, radians a second). */
const LEAN = 0.02, START = 0.09;
const FALL_GRAVITY = 12;
const LEAF_COLOR: Partial<Record<number, string>> = { [TreeType.PINE]: '#3f5a38', [TreeType.ACACIA]: '#7a8446', [TreeType.PALM]: '#6d8a3e', [TreeType.GUM]: '#74845a' };

const woodSound = (kind: 'fell' | 'crash', at: THREE.Vector3, eye: THREE.Vector3) =>
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind, loudness: THREE.MathUtils.clamp(1.2 - at.distanceTo(eye) / 70, 0.1, 1.2) } }));

/**
 * A tree going over: it leans on its hinge, creaks, gathers speed and comes down
 * on its trunk and limbs. The fall itself is worked out (a pole tipping about the
 * edge of its stump), which looks right every time; once its crown or a limb touches
 * something it is a loose body with all the speed it has, and its branches bend, hold and
 * bring it to rest (`crownRests`).
 * With `lies` (a saved world) it is down already.
 */
export const FallingTree: React.FC<FelledTree> = React.memo(({ id, position, type, seed, scale, variant, push, lies }) => {
    const bodyRef = useRef<RapierRigidBody>(null);
    const { world, rapier } = useRapier();
    const { wood, leaves, face, pieces, cut } = useMemo(() => getFelledTrunk(type, variant), [type, variant]);
    const [landed, setLanded] = useState(!!lies);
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

    /** Ends of the branches, from the cut. One that lay down before trees had them stays as it lay. */
    const tips = useMemo(() => (lies && !lies.crown ? [] : crownTips(leaves, cut.height).map((t) => t.setY(t.y - cut.height).multiplyScalar(scale).applyQuaternion(turn))), [leaves, cut, scale, turn, lies]);
    const lain = useRef(lies ? 10 : 0);
    const asleep = useRef<{ ground: (number | null)[] | null; next: number }>({ ground: null, next: 0 });
    const down = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier]);
    /** The ground under (or a little over) a point, as the physics has it. */
    const groundAt = (v: THREE.Vector3): number | null => {
        down.origin = { x: v.x, y: v.y + 2.5, z: v.z };
        const hit = world.castRay(down, 2.5, true, undefined, undefined, undefined, bodyRef.current ?? undefined, (c) => c.parent()?.isFixed() === true && (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
        return hit ? v.y + 2.5 - hit.timeOfImpact : null;
    };
    const standsAt = (v: THREE.Vector3): boolean => standsSolid(`${Math.floor(v.x / 32)},${Math.floor(v.z / 32)}`);
    useBeforePhysicsStep((w) => {
        const body = bodyRef.current;
        if (!landed || !tips.length || !body?.isValid() || !body.isDynamic()) return;
        if (body.isSleeping()) {
            // The physics does not know what the crown rests on: dug away under it, the tree has to come down.
            asleep.current.next -= w.timestep;
            if (asleep.current.next > 0) return;
            asleep.current.next = 0.5;
            const q = body.rotation(), p = body.translation(), lost = groundLost(tips, asleep.current.ground, groundAt, standsAt, q, p);
            if (lost) { asleep.current.ground = null; body.wakeUp(); } else asleep.current.ground ??= groundUnder(tips, groundAt, q, p);
            return;
        }
        asleep.current.ground = null;
        asleep.current.next = 0;
        lain.current += w.timestep;
        pressCrown(body, tips, groundAt, w.timestep, -w.gravity.y * body.gravityScale(), lain.current);
    });

    const fall = useRef({ angle: LEAN, speed: START, begun: !!lies, over: !!lies });
    const axis = useMemo(() => UP.clone().cross(push).normalize(), [push]);
    const hinge = useMemo(() => foot.clone().addScaledVector(push, cut.radius * scale * 0.8), [foot, push, cut, scale]);

    useEffect(() => {
        if (bodyRef.current) fallenTreeBodies.set(id, { body: bodyRef.current, type, scale, bark, landed });
        return () => { fallenTreeBodies.delete(id); };
    }, [id, type, scale, bark, landed]);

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
        let hit = f.angle > 0.2 ? strikes(body) : null;
        if (!hit && f.angle > 0.5) for (const tip of tips) {
            const v = tip.clone().applyQuaternion(spin).add(p), y = groundAt(v);
            if (y !== null && y > v.y) { hit = v.setY(y); break; }
        }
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
            shedSnow(there.x, there.y, there.z, ground.y, 1.6, 4);
        }
    });

    // It has hit: hand over to physics with what is left of the swing.
    useEffect(() => {
        const body = bodyRef.current;
        if (!landed || !body || lies) return;
        const left = axis.clone().multiplyScalar(fall.current.speed);
        const heart = body.worldCom();
        body.setAngvel(left, true);
        body.setLinvel(left.clone().cross(new THREE.Vector3(heart.x, heart.y, heart.z).sub(hinge)), true);
    }, [landed, lies, axis, hinge]);

    const offset: [number, number, number] = [-at.x, -at.y - cut.height * scale, -at.z];
    return (
        <RigidBody
            ref={bodyRef}
            position={lies?.p ?? foot}
            quaternion={lies?.q}
            userData={{ type: 'fallen_tree', id }}
            colliders={false}
            type={landed ? 'dynamic' : 'kinematicPosition'}
            linearDamping={tips.length ? 0.05 : 0.5}
            angularDamping={tips.length ? 0.15 : 1.6}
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
