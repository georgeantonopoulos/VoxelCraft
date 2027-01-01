/**
 * ItemGeometry.ts - Unified geometry and material definitions for all items.
 *
 * This is the SINGLE SOURCE OF TRUTH for item visuals.
 * Used by: UniversalTool (held/crafting), GroundItemsLayer (instanced terrain clutter),
 * PhysicsItem (thrown items).
 *
 * Architecture:
 * - Geometries are created once and cached
 * - Materials use the terrain color palette for visual coherence
 * - Both React declarative and raw THREE.BufferGeometry exports supported
 */

import * as THREE from 'three';
import { fbm3, hash3, valueNoise } from '@core/math/shapeNoise';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Food (its shapes fill a file of their own; ask for them here). */
export { conchShape } from './conchShape';
export { berriesShape, fishShape, mushroomShape } from './foodShapes';

// ============================================================================
// UNIFIED COLOR PALETTE
// These colors match TriplanarMaterial.tsx for world coherence
// ============================================================================

export const ITEM_COLORS = {
    // Stick colors by biome
    stick: {
        default: '#94744c',    // Honey-coloured handle wood deadwood (grey-brown)
        jungle: '#54432f',     // Damp, darker jungle wood
        dry: '#8f7b62',        // Sun-bleached desert wood
    },

    // Stone/Rock variants - unified from both UniversalTool and GroundItemsLayer
    stone: {
        default: '#8a857b',    // Field stone, warm grey
        mountain: '#86847d',   // Mountain variant (warm grey granite)
        cave: '#55555a',       // Cave variant (dark)
        beach: '#b89f7c',      // Beach/sandstone variant
        mossy: '#6f7266',      // Grey-green stone; the shader adds moss on top
        obsidian: '#0a0814',   // Volcanic glass
        basalt: '#2a2a2a',     // Dark volcanic
        sandstone: '#ebd89f',  // Desert stone
        clay: '#a67b5b',       // Terracotta
    },

    // Shard (blade) colors - typically darker/more metallic
    shard: {
        default: '#34353a',    // Flint: what a grey field stone knaps into
        flint: '#3a3733',      // Flint grey-brown
        volcanic: '#2e2222',   // Dark red-black
    },

    // Lashing/binding colors
    lashing: {
        leather: '#8a6c45',    // Twisted plant fibre
        fiber: '#4a6b2f',      // uColorMoss - plant fiber
    },
    rope: '#96794d',           // The same fibre, twisted thick

    // Flora (Lumina)
    flora: {
        glow: '#62e6d8',       // Lumina teal (softer than pure cyan)
        base: '#111111',       // Dark base
    },
} as const;

// ============================================================================
// MATERIAL PROPERTIES
// ============================================================================

export interface MaterialProps {
    color: string;
    roughness: number;
    metalness: number;
    emissive?: string;
    emissiveIntensity?: number;
}

export type StoneVariant = keyof typeof ITEM_COLORS.stone;
export type ShardVariant = keyof typeof ITEM_COLORS.shard;
export type StickVariant = keyof typeof ITEM_COLORS.stick;

export const STONE_MATERIALS: Record<StoneVariant, MaterialProps> = {
    default: { color: ITEM_COLORS.stone.default, roughness: 0.92, metalness: 0.0 },
    mountain: { color: ITEM_COLORS.stone.mountain, roughness: 0.92, metalness: 0.0 },
    cave: { color: ITEM_COLORS.stone.cave, roughness: 0.96, metalness: 0.1 },
    beach: { color: ITEM_COLORS.stone.beach, roughness: 0.85, metalness: 0.0 },
    mossy: { color: ITEM_COLORS.stone.mossy, roughness: 0.93, metalness: 0.0 },
    obsidian: { color: ITEM_COLORS.stone.obsidian, roughness: 0.1, metalness: 0.95, emissive: '#1a0828', emissiveIntensity: 0.1 },
    basalt: { color: ITEM_COLORS.stone.basalt, roughness: 0.6, metalness: 0.4 },
    sandstone: { color: ITEM_COLORS.stone.sandstone, roughness: 0.95, metalness: 0.0 },
    clay: { color: ITEM_COLORS.stone.clay, roughness: 0.85, metalness: 0.0 },
};

export const SHARD_MATERIALS: Record<ShardVariant, MaterialProps> = {
    // Stone and glass are dielectrics: metalness ~0. At 0.8-0.95 they reflected
    // an empty environment and rendered as black slivers.
    default: { color: ITEM_COLORS.shard.default, roughness: 0.34, metalness: 0.0 },
    flint: { color: ITEM_COLORS.shard.flint, roughness: 0.4, metalness: 0.0 },
    volcanic: { color: ITEM_COLORS.shard.volcanic, roughness: 0.22, metalness: 0.0 },
};

export const STICK_MATERIALS: Record<StickVariant, MaterialProps> = {
    default: { color: ITEM_COLORS.stick.default, roughness: 0.92, metalness: 0.0 },
    jungle: { color: ITEM_COLORS.stick.jungle, roughness: 0.90, metalness: 0.0 },
    dry: { color: ITEM_COLORS.stick.dry, roughness: 0.95, metalness: 0.0 },
};

// ============================================================================
// GEOMETRY DIMENSIONS
// These are the canonical sizes used everywhere
// ============================================================================

export const ITEM_DIMENSIONS = {
    stick: {
        radiusTop: 0.032,
        radiusBottom: 0.035,
        height: 0.95,
        radialSegments: 8,
        heightSegments: 8,
        // For thumbnails (lower quality)
        radialSegmentsThumbnail: 6,
        heightSegmentsThumbnail: 4,
    },
    stone: {
        radius: 0.22,
        detail: 1,           // Subdivision level for world rendering
        detailThumbnail: 0,  // No subdivision for thumbnails
    },
    shard: {
        // Octahedron stretched vertically for blade-like appearance
        radius: 0.12,
        detail: 0,
        // Scale factors to stretch into blade shape
        scaleX: 0.6,
        scaleY: 1.8,
        scaleZ: 0.3,
    },
    flora: {
        mainRadius: 0.2,
        secondaryRadius: 0.12,
        tertiaryRadius: 0.1,
        segments: 16,
        segmentsThumbnail: 8,
    },
    lashing: {
        // Tight turns hugging the stick (a loose 3-turn helix read as a spring).
        wraps: 7,
        radius: 0.037,       // stick radius + the cord
        heightSpan: 0.09,
        tubeRadius: 0.0055,
        tubularSegments: 190,
        radialSegments: 8,
        tubularSegmentsThumbnail: 16,
        radialSegmentsThumbnail: 4,
    },
} as const;

// ============================================================================
// GEOMETRY CACHE
// Lazily created and cached for reuse
// ============================================================================

const geometryCache: Record<string, THREE.BufferGeometry> = {};

function getCachedGeometry(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    if (!geometryCache[key]) {
        geometryCache[key] = factory();
    }
    return geometryCache[key];
}

// ============================================================================
// GEOMETRY FACTORIES
// ============================================================================

/**
 * A natural stone: a subdivided sphere pushed by multi-octave noise, squashed
 * (river and field stones are flatter than they are wide) and cut by a few
 * planes, which read as fracture faces. `variant` picks one of several shapes.
 */
export function buildRockGeometry(radius: number, variant: number, detail = 3, flatten = 0.62): THREE.BufferGeometry {
    // Polyhedra are built unindexed; welding shares vertices so the noise moves
    // them together (no cracks) and normals come out smooth, not faceted.
    const base = new THREE.IcosahedronGeometry(1, detail);
    base.deleteAttribute('uv');
    const g = mergeVertices(base);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const s = variant * 13.37 + 1.0;
    const stretchX = 1.0 + (hash3(s, 1, 2, 3) - 0.5) * 0.45;
    const stretchZ = 1.0 + (hash3(s, 4, 5, 6) - 0.5) * 0.35;
    // Fracture planes: normal and offset (a cut removes everything beyond it).
    const cuts: Array<{ n: THREE.Vector3; d: number }> = [];
    const cutCount = 6 + Math.floor(hash3(s, 7, 8, 9) * 5);
    for (let i = 0; i < cutCount; i++) {
        const n = new THREE.Vector3(hash3(s, i, 1, 10) - 0.5, (hash3(s, i, 2, 11) - 0.5) * 1.4, hash3(s, i, 3, 12) - 0.5).normalize();
        cuts.push({ n, d: 0.60 + hash3(s, i, 4, 13) * 0.24 });
    }
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const n = fbm3(v.x * 1.6, v.y * 1.6, v.z * 1.6, s, 4);
        const bump = fbm3(v.x * 5.5, v.y * 5.5, v.z * 5.5, s + 3.3, 2);
        const grit = fbm3(v.x * 13, v.y * 13, v.z * 13, s + 8.1, 2);
        v.multiplyScalar(0.80 + n * 0.40 + (bump - 0.5) * 0.05);
        // Broken faces: nearly flat, their edges worn a little round, uneven like a break.
        for (const c of cuts) {
            const over = v.dot(c.n) - c.d - (bump - 0.5) * 0.05;
            if (over > 0) v.addScaledVector(c.n, -over + Math.min(over, 0.05) * 0.3);
        }
        v.multiplyScalar(1 + (grit - 0.5) * 0.035);
        v.set(v.x * stretchX, v.y * flatten, v.z * stretchZ);
        // Flatter underside so it sits on the ground.
        if (v.y < -0.35 * flatten) v.y = -0.35 * flatten + (v.y + 0.35 * flatten) * 0.35;
        v.multiplyScalar(radius);
        pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    g.computeBoundingSphere();
    return g;
}

/**
 * Stick geometry for the hand and crafting bench: straight axis (attachment
 * slots sit on it) with a gentle taper and an irregular, knobbly profile.
 */
export function createStickGeometry(isThumbnail = false): THREE.BufferGeometry {
    const d = ITEM_DIMENSIONS.stick;
    const key = `stick-${isThumbnail ? 'thumb' : 'world'}`;
    return getCachedGeometry(key, () => {
        const g = new THREE.CylinderGeometry(
            d.radiusTop, d.radiusBottom, d.height,
            isThumbnail ? d.radialSegmentsThumbnail : 18,
            isThumbnail ? d.heightSegmentsThumbnail : 40,
        );
        const pos = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            const r = Math.hypot(x, z);
            if (r < 1e-5) continue;
            const a = Math.atan2(z, x);
            const t = y / d.height + 0.5;
            // Stumps of side twigs, cut close: a swelling, higher on one side.
            let knot = 0;
            for (const [kt, ka, ks] of [[0.31, 0.6, 1], [0.62, 3.4, 0.8], [0.78, 5.2, 0.6]]) {
                const away = Math.abs(Math.atan2(Math.sin(a - ka), Math.cos(a - ka)));
                knot += ks * Math.exp(-Math.pow((t - kt) / 0.022, 2)) * Math.exp(-Math.pow(away / 0.75, 2));
            }
            const k = 1 + (fbm3(Math.cos(a) * 1.5, t * 6, Math.sin(a) * 1.5, 5.1, 3) - 0.5) * 0.30 - t * 0.12 + knot * 0.24;
            pos.setX(i, x * k); pos.setZ(i, z * k);
        }
        g.computeVertexNormals();
        return g;
    });
}

/**
 * Unit fallen branch for instanced ground sticks (scaled per instance: x/z by
 * radius, y by length). Tapered, slightly bent, with a broken side twig, so
 * sticks no longer read as identical straight dowels.
 */
export function createGroundStickGeometry(fine = false): THREE.BufferGeometry {
    return getCachedGeometry(`stick-ground-${fine}`, () => {
        // Shaped in metres, then brought to radius and length units: a branch
        // bent in those units had its rings sheared flat.
        const R = ITEM_DIMENSIONS.stick.radiusTop, L = ITEM_DIMENSIONS.stick.height;
        const limb = (points: number[][], r0: number, r1: number, segs: number, sides: number, seed: number) => {
            const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
            const frames = curve.computeFrenetFrames(segs, false);
            const pos: number[] = [], index: number[] = [];
            const c = new THREE.Vector3(), out = new THREE.Vector3();
            for (let i = 0; i <= segs; i++) {
                const t = i / segs;
                curve.getPointAt(t, c);
                for (let k = 0; k <= sides; k++) {
                    const a = (k % sides) / sides * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
                    let r = THREE.MathUtils.lerp(r0, r1, t) * (0.82 + 0.36 * fbm3(ca * 1.2 + seed, t * 7, sa * 1.2, 2.2, 3));
                    // Buds and healed scars: a swelling on one side.
                    for (const [bt, ba] of [[0.24, 1.0], [0.47, 4.2], [0.71, 2.4]]) {
                        const away = Math.abs(Math.atan2(Math.sin(a - ba), Math.cos(a - ba)));
                        r *= 1 + 0.35 * Math.exp(-Math.pow((t - bt) / 0.025, 2) - away * away * 1.6);
                    }
                    out.copy(frames.normals[i]).multiplyScalar(ca).addScaledVector(frames.binormals[i], sa);
                    // Broken, not sawn: the ends are splintered.
                    const end = i === 0 || i === segs ? (hash3(k % sides, i, seed, 6.6) - 0.35) * r * 1.6 * (i ? 1 : -1) : 0;
                    pos.push(c.x + out.x * r + frames.tangents[i].x * end, c.y + out.y * r + frames.tangents[i].y * end, c.z + out.z * r + frames.tangents[i].z * end);
                }
            }
            const ring = sides + 1;
            for (let i = 0; i < segs; i++) for (let k = 0; k < sides; k++) {
                const a = i * ring + k, b = a + 1, d = a + ring, e = d + 1;
                index.push(a, b, d, b, e, d);
            }
            for (const i of [0, segs]) {
                curve.getPointAt(i / segs, c);
                const mid = pos.length / 3;
                pos.push(c.x, c.y, c.z);
                for (let k = 0; k < sides; k++) index.push(mid, i * ring + k + (i ? 0 : 1), i * ring + k + (i ? 1 : 0));
            }
            for (let i = 0; i < pos.length; i += 3) { pos[i] /= R; pos[i + 1] /= L; pos[i + 2] /= R; }
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
            g.setIndex(index);
            g.computeVertexNormals();
            // The seam is one line: both of its ends take the same normal.
            const n = g.attributes.normal as THREE.BufferAttribute, va = new THREE.Vector3(), vb = new THREE.Vector3();
            for (let i = 0; i <= segs; i++) {
                va.fromBufferAttribute(n, i * ring).add(vb.fromBufferAttribute(n, i * ring + sides)).normalize();
                n.setXYZ(i * ring, va.x, va.y, va.z); n.setXYZ(i * ring + sides, va.x, va.y, va.z);
            }
            return g;
        };
        const [segs, sides] = fine ? [56, 18] : [16, 7];
        const merged = mergeGeometriesSimple([
            limb([[0, -L / 2, 0], [0.014, -0.2, 0.006], [0.004, 0.02, -0.008], [0.012, 0.2, 0.004], [-0.018, L / 2, 0.006]], R, R * 0.6, segs, sides, 1),
            limb([[0.012, -0.13, 0.004], [0.055, -0.07, 0.014], [0.10, 0.03, 0.03], [0.15, 0.09, 0.034]], R * 0.42, R * 0.2, Math.round(segs / 3), Math.max(5, sides - 6), 5),
            limb([[-0.004, 0.13, -0.004], [-0.03, 0.17, -0.012], [-0.044, 0.215, -0.02]], R * 0.36, R * 0.26, Math.max(3, Math.round(segs / 8)), Math.max(5, sides - 8), 9),
        ]);
        merged.computeBoundingSphere();
        return merged;
    });
}

/** Merge non-indexed-compatible geometries (position/normal/uv only). */
function mergeGeometriesSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv'] as const) {
        const size = flat[0].getAttribute(name).itemSize;
        const total = flat.reduce((n, g) => n + g.getAttribute(name).count * size, 0);
        const arr = new Float32Array(total);
        let off = 0;
        for (const g of flat) { const a = g.getAttribute(name).array as Float32Array; arr.set(a, off); off += a.length; }
        out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    return out;
}

/** Hand-sized stone (held, thrown, crafting). */
/** `lying`: the simpler one strewn over the land by the hundred. */
export function createStoneGeometry(isThumbnail = false, variant = 0, lying = false): THREE.BufferGeometry {
    const d = ITEM_DIMENSIONS.stone;
    const key = `stone-${isThumbnail ? 'thumb' : lying ? 'lying' : 'world'}-${variant}`;
    return getCachedGeometry(key, () => buildRockGeometry(d.radius, variant, isThumbnail ? 3 : lying ? 5 : 9));
}

/**
 * A knapped flake: a leaf-shaped blade with a thin edge, its two faces made by
 * the scars of the chips struck off it. Each scar is a shallow bowl that starts
 * at the edge; where two bowls meet they leave the sharp ridges flint has. Tip
 * at +Y, blade in the XY plane (as the crafting slots expect). `variant` picks
 * another stone from the same hand.
 */
export function createShardGeometry(isThumbnail = false, variant = 0): THREE.BufferGeometry {
    const key = `shard-${isThumbnail ? 'thumb' : 'world'}-${variant}`;
    return getCachedGeometry(key, () => {
        // A hand-sized flake (~22 cm): the size a fist stone actually yields.
        const L = 0.22, W = 0.05, T = 0.019, EDGE = 0.0006;
        const ROWS = isThumbnail ? 24 : 72, COLS = isThumbnail ? 10 : 30;
        const roll = (i: number, k: number) => hash3(i, k, variant, 3.3);
        /** Half width at t (0 tip .. 1 butt), nibbled by the smaller chips along the edge. */
        const half = (t: number, side: number) => {
            const leaf = Math.pow(Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.5), 0.8) * (t > 0.8 ? 1 - Math.pow((t - 0.8) / 0.2, 2) * 0.55 : 1);
            const bite = Math.abs(Math.sin(t * 23 + side * 2.1 + roll(1, side + 2) * 6)) * 0.0011 + valueNoise(t * 13, side, variant, 2.4) * 0.0022;
            return Math.max(0.0008, W * leaf - bite * Math.min(1, t * 8));
        };
        interface Scar { x: number; y: number; r: number; rise: number; floor: number }
        const scarsOf = (face: number): Scar[] => {
            const list: Scar[] = [];
            for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
                const t = (i + 0.35 + roll(i + face * 10, side + 5) * 0.5) / 6;
                const r = 0.034 + roll(i + face * 10, side + 9) * 0.026;
                list.push({ x: side * half(t, side) * 1.02, y: L / 2 - t * L, r, rise: 0.0125 + roll(i, side + face + 12) * 0.006, floor: 0.0008 });
            }
            // One long flake down the middle: the flat back of the blade.
            list.push({ x: (roll(3, face) - 0.5) * 0.02, y: L * 0.1, r: 0.16, rise: 0.012, floor: T * (0.60 + roll(4, face) * 0.2) });
            return list;
        };
        const position: number[] = [], index: number[] = [];
        const push = (x: number, y: number, z: number) => { position.push(x, y, z); return position.length / 3 - 1; };
        for (const face of [1, -1]) {
            const scars = scarsOf(face);
            const first = position.length / 3;
            for (let j = 0; j <= ROWS; j++) {
                const t = j / ROWS, y = L / 2 - t * L;
                const left = -half(t, -1), right = half(t, 1);
                for (let i = 0; i <= COLS; i++) {
                    // More points near the edges, where it curves most.
                    const u = 0.5 - 0.5 * Math.cos((i / COLS) * Math.PI);
                    const x = left + (right - left) * u;
                    const rim = Math.min(u, 1 - u) * 2;
                    let z = T * Math.pow(Math.min(1, rim * 1.6), 0.75) * Math.min(1, t * 5 + 0.05) * (t > 0.92 ? 1 - (t - 0.92) * 5 : 1);
                    for (const s of scars) {
                        const d = Math.hypot(x - s.x, (y - s.y) * 0.85) / s.r;
                        // Ripples run out from the blow, fading.
                        const bowl = s.floor + s.rise * d * d + Math.sin(d * 34) * 0.00016 * Math.max(0, 1 - d);
                        if (bowl < z) z = bowl;
                    }
                    push(x, y, face * Math.max(EDGE, i === 0 || i === COLS || j === 0 ? EDGE : z));
                }
            }
            const ring = COLS + 1;
            for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
                const a = first + j * ring + i, b = a + 1, c = a + ring, d = c + 1;
                if (face > 0) index.push(a, c, b, b, c, d); else index.push(a, b, c, b, d, c);
            }
        }
        // Close the rim: both faces end on the same line, a hair apart.
        const ring = COLS + 1, back = (ROWS + 1) * ring;
        for (let j = 0; j < ROWS; j++) for (const i of [0, COLS]) {
            const a = j * ring + i, c = a + ring;
            if (i === 0) index.push(a, a + back, c, c, a + back, c + back); else index.push(a, c, a + back, c, c + back, a + back);
        }
        for (let i = 0; i < COLS; i++) {
            const a = ROWS * ring + i;
            index.push(a, a + back, a + 1, a + 1, a + back, a + 1 + back);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
        g.setIndex(index);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
    });
}

/**
 * A flat axe blade of beaten copper, as the first ones were (~20 cm): narrow at
 * the butt, widening to a curved cutting edge at +Y, its sides hammered up into
 * low rims that keep it in the wood, shallow dents of the hammerstone all over.
 * In the XY plane, like a flint, so it goes where a flint goes.
 */
export function createBladeGeometry(cast = false): THREE.BufferGeometry {
    return getCachedGeometry(cast ? 'bronze-blade' : 'copper-blade', () => {
        // Cast, it needs no dents, may flare further, and has a stop across its middle that keeps it from splitting the handle.
        const L = cast ? 0.2 : 0.19, ROWS = 72, RING = 72;
        const dents = Array.from({ length: cast ? 0 : 46 }, (_, i) => ({
            face: i % 2 ? 1 : -1, x: (hash3(i, 1, 3, 5.1) - 0.5) * 0.09, y: (hash3(i, 2, 3, 5.1) - 0.5) * L * 0.92, r: 0.009 + hash3(i, 3, 3, 5.1) * 0.009,
        }));
        const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
        const position: number[] = [], index: number[] = [];
        for (let j = 0; j <= ROWS; j++) {
            const t = 1 - Math.pow(1 - j / ROWS, 1.35); // closer rows towards the edge
            const half = cast ? 0.0175 + 0.008 * t + 0.040 * Math.pow(ease(0.46, 1, t), 2.1) : 0.021 + 0.011 * t + 0.021 * Math.pow(ease(0.5, 1, t), 1.6);
            const thick = 0.0068 * ease(-0.06, 0.1, t) * (1 - ease(0.66, 1, t)) + 0.00035;
            for (let i = 0; i < RING; i++) {
                const a = (i / RING) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), face = s >= 0 ? 1 : -1;
                const u = Math.sign(c) * Math.pow(Math.abs(c), 0.62);
                const x = half * u + Math.sin(t * 9 + (c > 0 ? 1.7 : 0)) * 0.0006;
                const y = -L / 2 + t * L - 0.017 * u * u * ease(0.45, 1, t) - 0.004 * u * u * (1 - ease(0, 0.12, t));
                const rim = 0.0021 * ease(0.62, 0.9, Math.abs(u)) * ease(0.05, 0.3, t) * (1 - ease(0.6, 0.85, t)) * (cast ? 1.7 * (1 - ease(0.44, 0.52, t)) : 1);
                const stop = cast ? 0.0042 * ease(0.38, 0.46, t) * (1 - ease(0.5, 0.74, t)) : 0;
                let z = thick * Math.pow(Math.abs(s), 0.42) + (Math.abs(s) > 0.02 ? rim + stop : 0);
                for (const d of dents) if (d.face === face) { const q = Math.hypot(x - d.x, y - d.y) / d.r; if (q < 1) z -= Math.min(z * 0.4, 0.0009 * (1 - q * q)); }
                position.push(x, y, face * z);
            }
        }
        for (let j = 0; j < ROWS; j++) for (let i = 0; i < RING; i++) {
            const a = j * RING + i, b = j * RING + (i + 1) % RING, c = a + RING, d = b + RING;
            index.push(a, c, b, b, c, d);
        }
        for (const [row, up] of [[0, false], [ROWS, true]] as const) {
            const first = row * RING, mid = position.length / 3;
            position.push(0, position[first * 3 + (RING / 4) * 3 + 1], 0);
            for (let i = 0; i < RING; i++) { const a = first + i, b = first + (i + 1) % RING; if (up) index.push(b, a, mid); else index.push(a, b, mid); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
        g.setIndex(index);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
    });
}

/** Boulder (unit radius; scaled per instance). `variant`: one of several shapes; `coarse`: for collision. */
export function createLargeRockGeometry(variant = 0, coarse = false): THREE.BufferGeometry {
    return getCachedGeometry(`large-rock-${variant}-${coarse}`, () => buildRockGeometry(1.0, 7 + variant * 5, coarse ? 2 : 11, 0.72));
}

/**
 * Lumina plant: a few dark, arching stems ending in drooping, glowing pods,
 * with two leaves at the base. Base at y = 0, about 0.34 m tall. Returned as
 * two geometries so pods get the glowing material and stems a plain one.
 * Used for world flora (LuminaLayer), placed/thrown flora (LuminaFlora) and
 * the held/crafting item (UniversalTool FloraMesh).
 */
export function createLuminaPlantGeometry(): { stems: THREE.BufferGeometry; pods: THREE.BufferGeometry } {
    const stems = getCachedGeometry('lumina-stems', () => {
        const parts: THREE.BufferGeometry[] = [];
        const count = 4;
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + hash3(i, 1, 2, 8.1) * 0.9;
            const h = 0.2 + hash3(i, 2, 3, 8.2) * 0.12;
            const out = 0.05 + hash3(i, 3, 4, 8.3) * 0.05;
            const ca = Math.cos(a), sa = Math.sin(a);
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, 0, 0),
                new THREE.Vector3(ca * out * 0.4, h * 0.55, sa * out * 0.4),
                new THREE.Vector3(ca * out, h, sa * out),
                new THREE.Vector3(ca * out * 1.35, h - 0.035, sa * out * 1.35), // droop
            ]);
            parts.push(new THREE.TubeGeometry(curve, 18, 0.006, 5, false));
        }
        // Two leaves at the base.
        for (let i = 0; i < 2; i++) {
            const leaf = new THREE.SphereGeometry(1, 8, 4);
            leaf.scale(0.07, 0.006, 0.025);
            leaf.translate(0.06, 0.012, 0);
            leaf.rotateZ(0.35);
            leaf.rotateY(i * Math.PI + 0.6);
            parts.push(leaf);
        }
        const g = mergeGeometriesSimple(parts);
        g.computeBoundingSphere();
        return g;
    });
    const pods = getCachedGeometry('lumina-pods', () => {
        const parts: THREE.BufferGeometry[] = [];
        const count = 4;
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + hash3(i, 1, 2, 8.1) * 0.9;
            const h = 0.2 + hash3(i, 2, 3, 8.2) * 0.12;
            const out = 0.05 + hash3(i, 3, 4, 8.3) * 0.05;
            const r = 0.022 + hash3(i, 4, 5, 8.4) * 0.014;
            // Teardrop pod hanging from the stem tip.
            const pod = new THREE.SphereGeometry(1, 12, 10);
            const pos = pod.attributes.position as THREE.BufferAttribute;
            for (let k = 0; k < pos.count; k++) {
                const y = pos.getY(k);
                const taper = y > 0 ? 1 - y * 0.55 : 1;
                pos.setXYZ(k, pos.getX(k) * taper * r, y * r * 1.35, pos.getZ(k) * taper * r);
            }
            pod.computeVertexNormals();
            pod.translate(Math.cos(a) * out * 1.35, h - 0.035 - r * 1.1, Math.sin(a) * out * 1.35);
            parts.push(pod);
        }
        const g = mergeGeometriesSimple(parts);
        g.computeBoundingSphere();
        return g;
    });
    return { stems, pods };
}

/**
 * Create flora (Lumina) geometry - returns dimensions for composite mesh
 */
export function getFloraGeometryConfig(isThumbnail = false) {
    const d = ITEM_DIMENSIONS.flora;
    const segs = isThumbnail ? d.segmentsThumbnail : d.segments;
    return {
        main: { radius: d.mainRadius, segments: segs },
        secondary: { radius: d.secondaryRadius, segments: Math.floor(segs * 0.75), position: [0.12, -0.08, 0.08] as [number, number, number] },
        tertiary: { radius: d.tertiaryRadius, segments: Math.floor(segs * 0.75), position: [-0.12, -0.12, -0.04] as [number, number, number] },
    };
}

/**
 * Create lashing (binding wrap) geometry using helix curve
 */
export function createLashingGeometry(slotId: string, isThumbnail = false): THREE.TubeGeometry {
    const d = ITEM_DIMENSIONS.lashing;
    const points: THREE.Vector3[] = [];
    const segments = (isThumbnail ? 6 : 16) * d.wraps;
    const uneven = (t: number) => (valueNoise(t * 11, 1.5, 2.5, slotId.length) - 0.5) * 0.004;

    // Direction alternates based on slot
    const direction = slotId === 'side_right' ? -1 : 1;

    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const angle = t * Math.PI * 2 * d.wraps * direction;
        const y = (t - 0.5) * d.heightSpan + uneven(t);
        const r = d.radius + uneven(t + 3) * 0.6;
        points.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
    }
    if (!isThumbnail) {
        // The end comes back over the turns, goes under the last of them and hangs loose.
        const over = d.radius + d.tubeRadius * 1.7, top = d.heightSpan / 2;
        for (const [a, y, r] of [[0.5, top * 0.7, over], [0.75, 0, over], [0.95, -top * 0.8, over], [1.1, -top - 0.012, over * 0.98], [1.2, -top - 0.036, over * 1.06]]) {
            points.push(new THREE.Vector3(Math.cos(a * direction) * r, y, Math.sin(a * direction) * r));
        }
    }

    const curve = new THREE.CatmullRomCurve3(points);
    return new THREE.TubeGeometry(
        curve,
        isThumbnail ? d.tubularSegmentsThumbnail : d.tubularSegments,
        d.tubeRadius,
        isThumbnail ? d.radialSegmentsThumbnail : d.radialSegments,
        false
    );
}

/**
 * A rope made up to carry: a dozen metres in loops, bound round the middle at
 * the top. It hangs from the origin, in the XY plane.
 */
export function createRopeCoilGeometry(isThumbnail = false): THREE.BufferGeometry {
    return getCachedGeometry(`rope-coil-${isThumbnail ? 'thumb' : 'world'}`, () => {
        const loops = 7, r = 0.0105, points: THREE.Vector3[] = [], per = 14;
        for (let i = 0; i <= loops * per; i++) {
            const t = i / per, a = t * Math.PI * 2, loop = Math.floor(t);
            const uneven = (k: number) => valueNoise(t * 0.9 + k, 2.5, 1.5, 7) - 0.5;
            const wide = 0.085 + uneven(0) * 0.02, tall = 0.135 + uneven(3) * 0.03 + ((loop * 5) % loops) * 0.0025;
            // Pressed together where it is bound, loose below.
            const loose = 0.5 - 0.5 * Math.cos(a);
            points.push(new THREE.Vector3(Math.sin(a) * wide * (0.55 + 0.45 * loose), Math.cos(a) * tall - 0.135, (t / loops - 0.5) * (0.035 + 0.045 * loose) + uneven(6) * 0.018 * loose));
        }
        const hank = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), isThumbnail ? 90 : 320, r, isThumbnail ? 5 : 8, false);
        const turns: THREE.Vector3[] = [];
        for (let i = 0; i <= 5 * 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            turns.push(new THREE.Vector3((i / 60 - 0.5) * 0.075, Math.cos(a) * 0.03 - 0.004, Math.sin(a) * 0.034));
        }
        const binding = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(turns), isThumbnail ? 40 : 110, r * 0.8, isThumbnail ? 4 : 7, false);
        // As many strands to the metre as the rest.
        const uv = binding.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.24);
        const whole = mergeGeometries([hank, binding])!;
        hank.dispose(); binding.dispose();
        return whole;
    });
}

// ============================================================================
// VARIANT SELECTION HELPERS
// ============================================================================

/**
 * Get a deterministic stone variant from a seed value
 */
export function getStoneVariantFromSeed(seed: number): StoneVariant {
    const variants: StoneVariant[] = ['default', 'mountain', 'cave', 'beach', 'mossy', 'obsidian', 'basalt', 'sandstone', 'clay'];
    const index = Math.floor(Math.abs(seed * 43758.5453) % variants.length);
    return variants[index];
}

/**
 * Get a deterministic shard variant from a seed value
 */
export function getShardVariantFromSeed(seed: number): ShardVariant {
    const variants: ShardVariant[] = ['default', 'flint', 'volcanic'];
    const index = Math.floor(Math.abs(seed * 12345.6789) % variants.length);
    return variants[index];
}

/**
 * Map RockVariant enum (from GroundItemKinds) to our StoneVariant
 */
export function rockVariantToStoneVariant(rockVariant: number): StoneVariant {
    // RockVariant enum: MOUNTAIN=0, CAVE=1, BEACH=2, MOSSY=3
    const mapping: StoneVariant[] = ['mountain', 'cave', 'beach', 'mossy'];
    return mapping[rockVariant] ?? 'default';
}

// ============================================================================
// DISPOSAL
// ============================================================================

/**
 * Dispose all cached geometries (call on app shutdown)
 */
export function disposeItemGeometries(): void {
    for (const key in geometryCache) {
        geometryCache[key].dispose();
        delete geometryCache[key];
    }
}
