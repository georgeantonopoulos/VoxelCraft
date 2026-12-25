/**
 * UniversalTool.tsx - Unified item rendering for all contexts.
 *
 * Uses shared geometries from ItemGeometry.ts to ensure visual consistency
 * across: held items, crafting preview, inventory thumbnails, physics items.
 */

import React, { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LitMaterial } from '@core/render/LitMaterial';
import { litMaterial } from '@core/render/materials';
import { STICK_SHADER, ROCK_SHADER, SHARD_SHADER, FLORA_SHADER, CORD_SHADER, COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms, cordUniforms, flintUniforms, stoneUniforms, woodUniforms } from '@core/graphics/scans';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { ItemType, CustomTool } from '@/types';
import { STICK_SLOTS, slotTurn } from '../../crafting/CraftingData';
import { TorchModel } from './TorchModel';
import { isMade } from '@features/making/makings';
import { MadeMesh } from '@features/making/MadeMeshes';
import {
    createStickGeometry,
    createGroundStickGeometry,
    createStoneGeometry,
    createShardGeometry,
    createLashingGeometry,
    createRopeCoilGeometry,
    createLuminaPlantGeometry,
    STONE_MATERIALS,
    SHARD_MATERIALS,
    STICK_MATERIALS,
    ITEM_COLORS,
    ITEM_DIMENSIONS,
    type StoneVariant,
    type ShardVariant,
    type StickVariant,
    getStoneVariantFromSeed,
    createBladeGeometry,
} from '@core/items/ItemGeometry';

// Re-export types for backwards compatibility
export type MaterialVariant = StoneVariant;
export { getStoneVariantFromSeed as getMaterialVariant };

// ============================================================================
// STICK MESH
// ============================================================================

interface StickMeshProps {
    scale?: number;
    height?: number;
    isThumbnail?: boolean;
    variant?: StickVariant;
    seed?: number;
    /** A fallen branch (bent, with a broken twig) like the ones on the ground;
     *  straight when it is a tool handle. */
    natural?: boolean;
}

export const StickMesh: React.FC<StickMeshProps> = ({
    scale = 1,
    height = ITEM_DIMENSIONS.stick.height,
    isThumbnail = false,
    variant = 'default',
    seed = 123.45,
    natural = false
}) => {
    const geometry = useMemo(() => (natural && !isThumbnail ? createGroundStickGeometry(true) : createStickGeometry(isThumbnail)), [isThumbnail, natural]);
    const mat = STICK_MATERIALS[variant];
    // Memoized: the CSM React wrapper disposes and rebuilds the material whenever
    // the uniforms object identity changes, so an inline literal recompiled it on
    // every re-render.
    // Straight ones are handles: peeled and worn. Fallen ones still wear their bark.
    const uniforms = useMemo(() => woodUniforms(natural
        ? { skin: 'oak', color: ITEM_COLORS.stick.dry, seed, spin: true, zoom: 0.3 }
        : { skin: 'timber', color: mat.color, seed, spin: true, worn: 1 }), [seed, mat.color, natural]);

    // Scale height proportionally. The branch geometry is in radius units
    // (unit radius, unit length), so it takes the stick's real size here.
    const heightScale = height / ITEM_DIMENSIONS.stick.height;
    const branchR = natural && !isThumbnail ? ITEM_DIMENSIONS.stick.radiusTop : 1;
    const branchL = natural && !isThumbnail ? ITEM_DIMENSIONS.stick.height : 1;

    if (isThumbnail) {
        return (
            <mesh scale={[scale, scale * heightScale, scale]} geometry={geometry}>
                <meshStandardMaterial color={mat.color} roughness={mat.roughness} />
            </mesh>
        );
    }

    return (
        <mesh scale={[scale * branchR, scale * heightScale * branchL, scale * branchR]} geometry={geometry} castShadow receiveShadow>
            <LitMaterial
                baseMaterial={THREE.MeshStandardMaterial}
                vertexShader={STICK_SHADER.vertex}
                fragmentShader={STICK_SHADER.fragment}
                uniforms={uniforms}
                color={mat.color}
                roughness={mat.roughness}
                metalness={mat.metalness}
            />
        </mesh>
    );
};

// ============================================================================
// STONE MESH
// ============================================================================

interface StoneMeshProps {
    scale?: number;
    isThumbnail?: boolean;
    variant?: StoneVariant;
    seed?: number;
}

export const StoneMesh: React.FC<StoneMeshProps> = ({
    scale = 1,
    isThumbnail = false,
    variant = 'default',
    seed = 67.89
}) => {
    const geometry = useMemo(() => createStoneGeometry(isThumbnail), [isThumbnail]);
    const mat = STONE_MATERIALS[variant];
    // Memoized: the CSM React wrapper disposes and rebuilds the material whenever
    // the uniforms object identity changes, so an inline literal recompiled it on
    // every re-render.
    const uniforms = useMemo(() => stoneUniforms({ color: mat.color, seed, zoom: 0.6 }), [seed, mat.color]);

    if (isThumbnail) {
        return (
            <mesh scale={scale} geometry={geometry}>
                <meshStandardMaterial
                    color={mat.color}
                    roughness={mat.roughness}
                    metalness={mat.metalness}
                    emissive={mat.emissive || '#000000'}
                    emissiveIntensity={mat.emissiveIntensity || 0}
                />
            </mesh>
        );
    }

    return (
        <mesh scale={scale} geometry={geometry} castShadow receiveShadow>
            <LitMaterial
                baseMaterial={THREE.MeshStandardMaterial}
                vertexShader={ROCK_SHADER.vertex}
                fragmentShader={ROCK_SHADER.fragment}
                uniforms={uniforms}
                color={mat.color}
                roughness={mat.roughness}
                metalness={mat.metalness}
                emissive={mat.emissive || '#000000'}
                emissiveIntensity={mat.emissiveIntensity || 0}
            />
        </mesh>
    );
};

// ============================================================================
// SHARD MESH - Now uses octahedron for blade-like appearance
// ============================================================================

interface ShardMeshProps {
    scale?: number;
    isThumbnail?: boolean;
    variant?: ShardVariant;
    seed?: number;
}

export const ShardMesh: React.FC<ShardMeshProps> = ({
    scale = 1,
    isThumbnail = false,
    variant = 'default',
    seed = 42.17
}) => {
    const geometry = useMemo(() => createShardGeometry(isThumbnail), [isThumbnail]);
    const mat = SHARD_MATERIALS[variant];
    // Memoized: the CSM React wrapper disposes and rebuilds the material whenever
    // the uniforms object identity changes, so an inline literal recompiled it on
    // every re-render.
    const uniforms = useMemo(() => flintUniforms(mat.color, seed), [seed, mat.color]);

    if (isThumbnail) {
        return (
            <mesh scale={scale} geometry={geometry}>
                <meshStandardMaterial
                    color={mat.color}
                    roughness={mat.roughness}
                    metalness={mat.metalness}
                    emissive={mat.emissive || '#000000'}
                    emissiveIntensity={mat.emissiveIntensity || 0}
                />
            </mesh>
        );
    }

    return (
        <mesh scale={scale} geometry={geometry} castShadow receiveShadow>
            <LitMaterial
                baseMaterial={THREE.MeshStandardMaterial}
                vertexShader={SHARD_SHADER.vertex}
                fragmentShader={SHARD_SHADER.fragment}
                uniforms={uniforms}
                color={mat.color}
                roughness={mat.roughness}
                metalness={mat.metalness}
                emissive={mat.emissive || '#000000'}
                emissiveIntensity={mat.emissiveIntensity || 0}
            />
        </mesh>
    );
};

// ============================================================================
// FLORA MESH
// ============================================================================

interface FloraMeshProps {
    scale?: number;
    isThumbnail?: boolean;
    seed?: number;
}

export const FloraMesh: React.FC<FloraMeshProps> = ({ scale = 1, isThumbnail = false, seed = 0 }) => {
    // Memoized: the CSM React wrapper disposes and rebuilds the material whenever
    // the uniforms object identity changes, so an inline literal recompiled it on
    // every re-render.
    // All three lobes share one uTime so they pulse together (only the first
    // lobe's material used to be animated).
    const uniforms = useMemo(() => {
        const uTime = { value: 0 };
        const glow = new THREE.Color(ITEM_COLORS.flora.glow);
        const noise = { value: getNoiseTexture() };
        const lobe = (s: number) => ({ uTime, uSeed: { value: s }, uColor: { value: glow }, uNoiseTexture: noise });
        return { uTime, main: lobe(seed), secondary: lobe(seed + 1.5), tertiary: lobe(seed + 3.0) };
    }, [seed]);

    // Update time uniform for pulsing animation
    useFrame(({ clock }) => {
        if (!isThumbnail) uniforms.uTime.value = clock.getElapsedTime();
    });

    const plant = useMemo(() => createLuminaPlantGeometry(), []);
    // Plant base sits at y = 0; centre it on the item origin like the old bulb.
    const PLANT_SCALE = 1.3;

    return (
        <group scale={scale}>
            <group scale={PLANT_SCALE} position={[0, -0.17 * PLANT_SCALE, 0]}>
                <mesh geometry={plant.stems} castShadow={!isThumbnail} receiveShadow={!isThumbnail}>
                    <meshStandardMaterial color="#2c3d31" roughness={0.8} />
                </mesh>
                <mesh geometry={plant.pods} castShadow={!isThumbnail}>
                    {isThumbnail ? (
                        <meshStandardMaterial color="#c9f7ef" emissive={ITEM_COLORS.flora.glow} emissiveIntensity={1.4} toneMapped={false} />
                    ) : (
                        <LitMaterial
                            baseMaterial={THREE.MeshStandardMaterial}
                            vertexShader={FLORA_SHADER.vertex}
                            fragmentShader={FLORA_SHADER.fragment}
                            uniforms={uniforms.main}
                            toneMapped={false}
                        />
                    )}
                </mesh>
            </group>
        </group>
    );
};

// ============================================================================
// LASHING MESH - Binding wraps connecting attachments to handle
// ============================================================================

interface LashingMeshProps {
    slotId: string;
    attachmentType: ItemType;
    isThumbnail?: boolean;
}

export const LashingMesh: React.FC<LashingMeshProps> = ({ slotId, attachmentType, isThumbnail = false }) => {
    const geometry = useMemo(() => createLashingGeometry(slotId, isThumbnail), [slotId, isThumbnail]);

    // Use moss color for flora attachments, leather for everything else
    const color = attachmentType === ItemType.FLORA
        ? ITEM_COLORS.lashing.fiber
        : ITEM_COLORS.lashing.leather;

    const uniforms = useMemo(() => cordUniforms(color, 90), [color]);

    const slot = STICK_SLOTS.find(s => s.id === slotId);
    if (!slot) return null;

    // Position lashing at the junction point. The saw edge is bound once at
    // each end (a binding per flake hid the flakes).
    if (slotId === 'edge_2') return null;
    const lashingY = slotId === 'tip_center' ? 0.42
        : slotId === 'edge_1' ? slot.position[1] + 0.1
        : slotId === 'edge_3' ? slot.position[1] - 0.1
        : slot.position[1] - 0.08;

    return (
        <mesh
            geometry={geometry}
            position={[0, lashingY, 0]}
            scale={slotId === 'tip_center' ? [1.45, 1, 1.05] : 1}
            castShadow={!isThumbnail}
            receiveShadow={!isThumbnail}
        >
            {isThumbnail ? <meshStandardMaterial color={color} roughness={0.85} metalness={0.0} /> : (
                <LitMaterial baseMaterial={THREE.MeshStandardMaterial} vertexShader={CORD_SHADER.vertex} fragmentShader={CORD_SHADER.fragment} uniforms={uniforms} metalness={0} />
            )}
        </mesh>
    );
};

/** A rope made up to carry, hanging from its middle. */
export const RopeCoilMesh: React.FC<{ isThumbnail?: boolean }> = ({ isThumbnail = false }) => {
    const geometry = useMemo(() => createRopeCoilGeometry(isThumbnail), [isThumbnail]);
    const uniforms = useMemo(() => cordUniforms(ITEM_COLORS.rope, 62), []);
    return (
        <mesh geometry={geometry} castShadow={!isThumbnail} receiveShadow={!isThumbnail}>
            {isThumbnail ? <meshStandardMaterial color={ITEM_COLORS.rope} roughness={0.9} metalness={0} /> : (
                <LitMaterial baseMaterial={THREE.MeshStandardMaterial} vertexShader={CORD_SHADER.vertex} fragmentShader={CORD_SHADER.fragment} uniforms={uniforms} metalness={0} />
            )}
        </mesh>
    );
};

// ============================================================================
// UNIVERSAL TOOL - Main dispatcher component
// ============================================================================

export const PLAIN_PICKAXE: CustomTool = { id: 'plain-pickaxe', baseType: ItemType.STICK, attachments: { side_left: ItemType.SHARD, side_right: ItemType.SHARD } };
export const PLAIN_AXE: CustomTool = { id: 'plain-axe', baseType: ItemType.STICK, attachments: { side_left: ItemType.SHARD, tip_center: ItemType.SHARD } };

let copper: THREE.Material | null = null;
/** A blade of copper; one material for all of them. */
export const BladeMesh: React.FC<{ scale?: number }> = ({ scale = 1 }) => {
    const material = (copper ??= litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms(9, 0.066) }));
    return <mesh scale={scale} geometry={createBladeGeometry()} material={material} castShadow receiveShadow />;
};

/** What is bound to a stick, at the size it has there: on the finished tool and on the stump. */
export const BoundItem: React.FC<{ item: ItemType; isThumbnail?: boolean; ropeOut?: boolean }> = ({ item, isThumbnail = false, ropeOut = false }) => {
    switch (item) {
        case ItemType.SHARD: return <ShardMesh scale={1.2} isThumbnail={isThumbnail} />;
        case ItemType.BLADE: return <BladeMesh scale={1.15} />;
        case ItemType.STONE: return <StoneMesh scale={0.5} isThumbnail={isThumbnail} />;
        case ItemType.STICK: return <StickMesh scale={0.4} height={0.5} isThumbnail={isThumbnail} />;
        // No light of its own: one more light rebuilds every lit shader. The hand has one for it (FirstPersonTools).
        case ItemType.FLORA: return <group scale={0.4}><FloraMesh isThumbnail={isThumbnail} /></group>;
        case ItemType.ROPE: return ropeOut ? null : <group position={[0, 0, 0.045]}><RopeCoilMesh isThumbnail={isThumbnail} /></group>;
        default: return null;
    }
};

interface UniversalToolProps {
    item: ItemType | string | CustomTool | null;
    isThumbnail?: boolean;
    /** Its rope is paid out: only the binding shows. */
    ropeOut?: boolean;
}

export const UniversalTool: React.FC<UniversalToolProps> = ({ item, isThumbnail = false, ropeOut = false }) => {
    const thumbScale = isThumbnail ? 1.2 : 1.0;

    // Resolve tool object
    const tool = useMemo(() => {
        if (typeof item === 'object' && item !== null) return item as CustomTool;
        return null;
    }, [item]);

    // Handle null/undefined
    if (!item) return null;

    // Handle simple ItemTypes
    if (!tool) {
        const type = typeof item === 'string' ? item as ItemType : item;

        switch (type) {
            case ItemType.STICK:
                return <StickMesh isThumbnail={isThumbnail} natural />;
            case ItemType.STONE:
                return <StoneMesh isThumbnail={isThumbnail} />;
            case ItemType.SHARD:
                return <ShardMesh isThumbnail={isThumbnail} />;
            case ItemType.BLADE:
                return <BladeMesh />;
            case ItemType.ROPE:
                return <group position={[0, 0.135, 0]}><RopeCoilMesh isThumbnail={isThumbnail} /></group>;
            case ItemType.PICKAXE:
                return <UniversalTool item={PLAIN_PICKAXE} isThumbnail={isThumbnail} />;
            case ItemType.AXE:
                return <UniversalTool item={PLAIN_AXE} isThumbnail={isThumbnail} />;
            case ItemType.TORCH:
                // The same torch as in hand and on the wall (no light of its own:
                // mounting a raw light recompiled every lit shader).
                return (
                    <group scale={thumbScale} position={[0, -0.35, 0]}>
                        <TorchModel length={0.6} />
                    </group>
                );
            case ItemType.FLORA:
                return (
                    <group scale={thumbScale}>
                        <FloraMesh isThumbnail={isThumbnail} />
                    </group>
                );
            default:
                return isMade(type) ? <MadeMesh item={type} /> : null;
        }
    }

    // Handle Custom Tools
    return (
        <group scale={thumbScale}>
            {/* Base Item */}
            {tool.baseType === ItemType.STICK && <StickMesh isThumbnail={isThumbnail} />}

            {/* Lashings - rendered first so they appear behind attachments */}
            {Object.entries(tool.attachments).map(([slotId, attachmentType]) => (
                <LashingMesh
                    key={`lashing-${slotId}`}
                    slotId={slotId}
                    attachmentType={attachmentType}
                    isThumbnail={isThumbnail}
                />
            ))}

            {/* Attachments */}
            {Object.entries(tool.attachments).map(([slotId, attachmentType]) => {
                const slot = STICK_SLOTS.find(s => s.id === slotId);
                if (!slot) return null;

                return (
                    <group key={slotId} position={slot.position} rotation={slotTurn(slot, tool.attachments)} scale={slot.scale ?? 1}>
                        <BoundItem item={attachmentType} isThumbnail={isThumbnail} ropeOut={ropeOut} />
                    </group>
                );
            })}
        </group>
    );
};
