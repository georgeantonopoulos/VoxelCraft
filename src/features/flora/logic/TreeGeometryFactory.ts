import * as THREE from 'three';
import { packAttributes } from '@core/render/packAttributes';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { CrownMap } from './foliage';
import { growTree, type YoungStage } from '@features/flora/trees/treeGrowth';

/** Radius of a tree's solid pieces before their own scale. */
export const LIMB_RADIUS = 0.225;

/** Cached tree template geometries (one per type, variant and LOD), shared by all instances. */
export class TreeGeometryFactory {
    // Cache per (type, variant) so we can keep instancing efficient while allowing a few
    // deterministic jungle templates for variation.
    // Cache per (type, variant, simplified)
    private static cache: Record<number, Record<number, Record<string, { wood: THREE.BufferGeometry, leaves: THREE.BufferGeometry, collisionData: any[]; perches: Float32Array; roosts: Float32Array }>>> = {};

    static getTreeGeometry(type: TreeType, variant = 0, simplified = false): { wood: THREE.BufferGeometry, leaves: THREE.BufferGeometry, collisionData: any[]; perches: Float32Array; roosts: Float32Array } {
        if (!this.cache[type]) this.cache[type] = {};
        if (!this.cache[type][variant]) this.cache[type][variant] = {};

        const key = simplified ? 'low' : 'high';
        if (this.cache[type][variant][key]) {
            // Defensive: during hot reloads / stale caches, ensure new shader attributes exist.
            this.ensureLeafRandAttribute(this.cache[type][variant][key].leaves, type, variant);
            return this.cache[type][variant][key];
        }

        const { wood, leaves, collisionData, perches, roosts } = this.generateTree(type, variant, simplified);
        this.ensureLeafRandAttribute(leaves, type, variant);
        this.cache[type][variant][key] = { wood, leaves, collisionData, perches, roosts };
        return { wood, leaves, collisionData, perches, roosts };
    }

    private static young = new Map<string, { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry }>();

    /** A tree that is still growing (`youngTrees.ts` says which stage when). */
    static getYoungGeometry(type: TreeType, variant: number, stage: YoungStage): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
        const key = `${type}:${variant}:${stage}`;
        let made = this.young.get(key);
        if (!made) this.young.set(key, made = this.generateTree(type, variant, false, stage));
        return made;
    }

    private static growing = new Map<number, { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry; reach: number }>();

    /** The oak of a woken hollow: knows of every point how far from the root it is. `reach`: the farthest, in metres. */
    static getGrowingOak(variant: number): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry; reach: number } {
        let made = this.growing.get(variant);
        if (!made) {
            const { wood, leaves, reach } = this.generateTree(TreeType.OAK, variant, false, undefined, true);
            this.growing.set(variant, made = { wood, leaves, reach });
        }
        return made;
    }

    /** Places to sit in a tree that has been drawn (both levels of detail grow the same boughs). */
    static perches(type: TreeType, variant: number): Float32Array | undefined {
        return Object.values(this.cache[type]?.[variant] ?? {})[0]?.perches;
    }

    /** Stout boughs near the trunk (four numbers each: place, and the way the bough runs). */
    static roosts(type: TreeType, variant: number): Float32Array | undefined {
        return Object.values(this.cache[type]?.[variant] ?? {})[0]?.roosts;
    }

    /** The solid pieces of a tree that has been drawn: trunk and thick limbs, as cylinders of radius `LIMB_RADIUS` before their own scale. */
    static limbs(type: TreeType, variant: number): { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }[] | undefined {
        return Object.values(this.cache[type]?.[variant] ?? {})[0]?.collisionData;
    }

    private static crowns = new Map<string, CrownMap>();
    /** Where the leaves hang in a tree that has been drawn (null: not drawn yet). */
    static crown(type: TreeType, variant: number): CrownMap | null {
        const key = `${type}:${variant}`;
        let made = this.crowns.get(key);
        if (made) return made;
        const cards = Object.values(this.cache[type]?.[variant] ?? {})[0]?.leaves.getAttribute('position');
        if (!cards) return null;
        this.crowns.set(key, made = new CrownMap(cards));
        return made;
    }

    private static ensureLeafRandAttribute(leaves: THREE.BufferGeometry, type: TreeType, variant: number) {
        if (!leaves?.getAttribute('position')) return;
        if (leaves.getAttribute('aLeafRand')) return;

        const vertCount = leaves.getAttribute('position').count;
        const arr = new Float32Array(vertCount);
        const fract = (x: number) => x - Math.floor(x);

        for (let i = 0; i < vertCount; i++) {
            const p = (i + 1) * 12.9898 + type * 78.233 + variant * 37.719;
            arr[i] = fract(Math.sin(p) * 43758.5453123);
        }

        leaves.setAttribute('aLeafRand', new THREE.BufferAttribute(arr, 1));
    }

    private static generateTree(type: TreeType, variant: number, simplified = false, stage?: YoungStage, growing = false) {
        // Geometry comes from the growth model (flora/trees/treeGrowth.ts).
        const data = growTree(type, variant, simplified ? 'low' : 'high', stage);

        const wood = new THREE.BufferGeometry();
        wood.setAttribute('position', new THREE.BufferAttribute(data.wood.positions, 3));
        wood.setAttribute('normal', new THREE.BufferAttribute(data.wood.normals, 3));
        wood.setAttribute('uv', new THREE.BufferAttribute(data.wood.uvs, 2));
        wood.setAttribute('aBranchDepth', new THREE.BufferAttribute(data.wood.depth, 1));
        wood.setAttribute('aBranchAxis', new THREE.BufferAttribute(data.wood.axis, 3));
        wood.setAttribute('aBranchOrigin', new THREE.BufferAttribute(data.wood.origin, 3));
        if (growing) wood.setAttribute('aBorn', new THREE.BufferAttribute(data.wood.born!, 4));
        wood.setIndex(new THREE.BufferAttribute(data.wood.indices, 1));
        wood.computeBoundingSphere();

        const leaves = new THREE.BufferGeometry();
        if (data.leaves.positions.length > 0) {
            leaves.setAttribute('position', new THREE.BufferAttribute(data.leaves.positions, 3));
            leaves.setAttribute('normal', new THREE.BufferAttribute(data.leaves.normals, 3));
            leaves.setAttribute('uv', new THREE.BufferAttribute(data.leaves.uvs, 2));
            leaves.setAttribute('aLeafRand', new THREE.BufferAttribute(data.leaves.rand, 1));
            leaves.setAttribute('aLeafAo', new THREE.BufferAttribute(data.leaves.ao, 1));
            if (growing) leaves.setAttribute('aBorn', new THREE.BufferAttribute(data.leaves.born!, 4));
            leaves.setIndex(new THREE.BufferAttribute(data.leaves.indices, 1));
            leaves.computeBoundingSphere();
        }

        let reach = 0;
        const born = data.wood.born ?? [];
        for (let i = 3; i < born.length; i += 4) reach = Math.max(reach, born[i]);
        return { reach, wood: packAttributes(wood), leaves: packAttributes(leaves), collisionData: data.collision, perches: data.perches, roosts: data.roosts };
    }
}

