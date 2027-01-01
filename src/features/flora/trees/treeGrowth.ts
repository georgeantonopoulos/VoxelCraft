import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { growCactus } from './cactusGrowth';
import { footRadius, footRings, footTop, type TrunkFootSpec } from './trunkFoot';

/**
 * Procedural tree growth: skeleton -> tapered bark tubes + leaf cards.
 *
 * Pure (no GPU objects), deterministic per (type, variant, lod), so it can be
 * cached, unit tested and moved to a worker later. TreeGeometryFactory turns the
 * result into BufferGeometries for TreeLayer / FallingTree.
 *
 * Wood attributes (consumed by the tree shaders):
 *   aBranchDepth  0 trunk .. 1 finest twigs (wind sway weight)
 *   aBranchAxis   segment direction, aBranchOrigin segment start (bark mapping)
 * Leaf attributes: uv (a quarter of the leaf sheet), aLeafRand (per-card random), aLeafAo (light reaching into the crown).
 * Collision: unit-cylinder transforms (radius 0.25 * scale.x, height scale.y,
 * base at position, growing along the rotated +Y), trunk and main limbs only.
 */

export interface TreeMeshData {
  wood: {
    positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array;
    depth: Float32Array; axis: Float32Array; origin: Float32Array;
    /** Per point: the middle of its bough, and how far that is from the root along the wood (`LuminaTree` grows by it). */
    born?: Float32Array;
  };
  leaves: {
    positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array;
    rand: Float32Array; ao: Float32Array;
    /** Per point: where its spray leaves the twig, and how far that is from the root. */
    born?: Float32Array;
  };
  collision: Array<{ position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }>;
  /** Where a bird can sit: on top of boughs level and thick enough, xyz each. */
  perches: Float32Array;
  /** Where an owl can: on stout boughs near the trunk, clear of the leaves. xyz each, and the way the bough runs (radians, 0 = +Z). */
  roosts: Float32Array;
  /** Approximate height of the tree (m). */
  height: number;
}

type Lod = 'high' | 'low';

interface Species {
  trunkLength: [number, number];
  trunkRadius: number;
  /** Radius at the tip of a branch relative to its base. */
  taper: number;
  /** Node spacing along branches (m). */
  step: number;
  /** Max recursion depth (trunk = 0). */
  depth: number;
  /** Children per branch and where along the parent they start (fraction). */
  children: [number, number];
  childStart: number;
  /** Child angle from parent (radians) and its randomness. */
  angle: number;
  angleJitter: number;
  /** Child length relative to parent length. */
  lengthRatio: number;
  /** Child radius relative to the parent radius at the fork. */
  radiusRatio: number;
  /** Upward pull per metre (+ up, - droop). */
  gravitropism: number;
  /** Directional noise per metre. */
  wobble: number;
  /** Whorled branching (pines): children evenly around the node. */
  whorl?: boolean;
  /**
   * Broad crowns: limbs leave the trunk all the way up from childStart and each
   * reaches for an egg-shaped hull, `radius` m wide, centred at `center` of the trunk's
   * height with half-height `tall` of it. Low limbs lie flatter than high ones.
   */
  crown?: { limbs: [number, number]; radius: [number, number]; center: number; tall: number };
  /** Crown shape for leaf normals: centre height fraction and flattening. */
  crownCenter: number;
  crownFlatten: number;
  /** Leaf cards. */
  leafSize: [number, number];
  leafDensity: number; // cards per metre of twig
  leafFlat?: number;   // 0..1 how horizontal the cards lie (acacia)
  leafAlong?: boolean; // elongated cards aligned with the twig (pine sprays)
  /** 0..1: how limp its twigs are, and how straight down its sprays hang from them (gum). */
  leafHang?: number;
  /** How far the trunk may lean (0.06 when left out). */
  lean?: number;
  /** Root flare / buttresses at the trunk base. */
  buttress: number;
}

const DEG = Math.PI / 180;

const SPECIES: Record<number, Species> = {
  [TreeType.OAK]: {
    trunkLength: [5.2, 7.2], trunkRadius: 0.36, taper: 0.22, step: 0.5, depth: 3,
    children: [3, 5], childStart: 0.42, angle: 46 * DEG, angleJitter: 16 * DEG,
    lengthRatio: 0.52, radiusRatio: 0.55, gravitropism: 0.10, wobble: 0.34,
    crown: { limbs: [10, 13], radius: [3.0, 4.0], center: 0.74, tall: 0.62 },
    crownCenter: 0.6, crownFlatten: 0.95, leafSize: [1.12, 1.12], leafDensity: 4.8, buttress: 0.35,
  },
  [TreeType.PINE]: {
    trunkLength: [10, 13], trunkRadius: 0.32, taper: 0.08, step: 0.6, depth: 2,
    children: [4, 5], childStart: 0.18, angle: 82 * DEG, angleJitter: 8 * DEG,
    lengthRatio: 0.32, radiusRatio: 0.28, gravitropism: -0.06, wobble: 0.12, whorl: true,
    crownCenter: 0.55, crownFlatten: 1.6, leafSize: [1.2, 1.2], leafDensity: 5, leafAlong: true, buttress: 0.2,
  },
  [TreeType.PALM]: {
    trunkLength: [6.5, 8.5], trunkRadius: 0.22, taper: 0.75, step: 0.5, depth: 1,
    children: [0, 0], childStart: 1, angle: 0, angleJitter: 0,
    lengthRatio: 0, radiusRatio: 0, gravitropism: 0.1, wobble: 0.08,
    crownCenter: 0.95, crownFlatten: 0.6, leafSize: [3.4, 3.8], leafDensity: 0, buttress: 0.25,
  },
  [TreeType.JUNGLE]: {
    trunkLength: [11, 15], trunkRadius: 0.6, taper: 0.3, step: 0.7, depth: 3,
    children: [3, 5], childStart: 0.6, angle: 50 * DEG, angleJitter: 16 * DEG,
    lengthRatio: 0.5, radiusRatio: 0.5, gravitropism: 0.08, wobble: 0.25,
    crown: { limbs: [8, 10], radius: [4.6, 6.2], center: 0.98, tall: 0.42 },
    crownCenter: 0.72, crownFlatten: 0.8, leafSize: [1.6, 1.6], leafDensity: 4, buttress: 1.0,
  },
  [TreeType.ACACIA]: {
    trunkLength: [3.0, 4.2], trunkRadius: 0.26, taper: 0.3, step: 0.45, depth: 3,
    children: [4, 6], childStart: 0.5, angle: 48 * DEG, angleJitter: 14 * DEG,
    lengthRatio: 0.48, radiusRatio: 0.55, gravitropism: 0.02, wobble: 0.3,
    crown: { limbs: [7, 9], radius: [3.2, 4.4], center: 1.0, tall: 0.45 },
    crownCenter: 0.7, crownFlatten: 0.7, leafSize: [1.1, 1.1], leafDensity: 5.5, leafFlat: 0.55, buttress: 0.2,
  },
  [TreeType.GUM]: {
    trunkLength: [8.5, 11.5], trunkRadius: 0.36, taper: 0.3, step: 0.6, depth: 3,
    children: [3, 4], childStart: 0.4, angle: 40 * DEG, angleJitter: 16 * DEG,
    lengthRatio: 0.46, radiusRatio: 0.6, gravitropism: 0.09, wobble: 0.3,
    crown: { limbs: [7, 9], radius: [3.0, 4.2], center: 0.92, tall: 0.5 },
    crownCenter: 0.7, crownFlatten: 0.8, leafSize: [1.25, 1.25], leafDensity: 6.4, leafHang: 0.72, lean: 0.24, buttress: 0.18,
  },
  [TreeType.CACTUS]: {
    trunkLength: [3.0, 4.2], trunkRadius: 0.3, taper: 0.85, step: 0.22, depth: 1,
    children: [2, 4], childStart: 0.3, angle: 84 * DEG, angleJitter: 6 * DEG,
    lengthRatio: 0.45, radiusRatio: 0.68, gravitropism: 0.95, wobble: 0.02,
    crownCenter: 0.5, crownFlatten: 1, leafSize: [0, 0], leafDensity: 0, buttress: 0,
  },
};

/**
 * How a tree looks before it is one (after output/targets/thing-young-trees.png): a seedling, a
 * knee-high shoot, a sapling. Their leaves are as big as a grown tree's, so none is a grown tree drawn small.
 */
export type YoungStage = 0 | 1 | 2;
/** Height of each stage when it is done (m), about. */
export const YOUNG_HEIGHT = [0.32, 0.9, 2.5] as const;

const BROADLEAF: Partial<Species>[] = [
  { trunkLength: [0.12, 0.16], trunkRadius: 0.0035, taper: 0.5, step: 0.03, depth: 0, children: [0, 0], leafSize: [0.2, 0.2], leafDensity: 60 },
  { trunkLength: [0.5, 0.62], trunkRadius: 0.008, taper: 0.35, step: 0.08, depth: 1, children: [4, 5], childStart: 0.35, lengthRatio: 0.34, radiusRatio: 0.5, leafSize: [0.3, 0.3], leafDensity: 14 },
  { trunkLength: [2.0, 2.3], trunkRadius: 0.021, taper: 0.25, step: 0.16, depth: 1, children: [9, 11], childStart: 0.36, lengthRatio: 0.27, radiusRatio: 0.42, leafSize: [0.42, 0.42], leafDensity: 6.5 },
];
const CONIFER: Partial<Species>[] = [
  { trunkLength: [0.2, 0.24], trunkRadius: 0.005, taper: 0.5, step: 0.04, depth: 0, children: [0, 0], leafSize: [0.13, 0.13], leafDensity: 90 },
  { trunkLength: [0.65, 0.75], trunkRadius: 0.012, taper: 0.4, step: 0.16, depth: 1, children: [3, 4], childStart: 0.3, lengthRatio: 0.32, leafSize: [0.2, 0.2], leafDensity: 36 },
  { trunkLength: [2.0, 2.3], trunkRadius: 0.03, taper: 0.25, step: 0.33, depth: 1, children: [4, 6], childStart: 0.16, lengthRatio: 0.4, radiusRatio: 0.4, leafSize: [0.26, 0.26], leafDensity: 24 },
];
const youngSpecies = (type: TreeType, stage: YoungStage): Species => {
  const grown = SPECIES[type] ?? SPECIES[TreeType.OAK], pine = type === TreeType.PINE;
  return {
    ...grown, crown: undefined, crownCenter: 0.55, buttress: 0, wobble: pine ? 0.1 : 0.45, angle: (pine ? 68 : 52) * DEG, angleJitter: 9 * DEG,
    // Shoots reach for the light.
    gravitropism: pine ? 1.1 : 0.35, ...(pine ? CONIFER : BROADLEAF)[stage],
  };
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `s`: metres of wood between it and the root. */
interface Node { p: THREE.Vector3; r: number; s: number; }
interface Branch { nodes: Node[]; depth: number; length: number; }

const findPerches = (branches: Branch[]): Float32Array => {
  const out: number[] = [];
  for (const { nodes, depth } of branches) {
    if (depth < 1) continue;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (b.r < 0.02 || a.r > 0.13 || Math.abs(b.p.y - a.p.y) > 0.5 * a.p.distanceTo(b.p)) continue;
      out.push((a.p.x + b.p.x) / 2, (a.p.y + b.p.y) / 2 + (a.r + b.r) * 0.47, (a.p.z + b.p.z) / 2);
    }
  }
  return new Float32Array(out);
};

const findRoosts = (branches: Branch[]): Float32Array => {
  const out: number[] = [], trunk = branches.find((b) => b.depth === 0)?.nodes ?? [];
  for (const { nodes, depth } of branches) {
    if (depth < 1 || depth > 2) continue;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i], x = (a.p.x + b.p.x) / 2, y = (a.p.y + b.p.y) / 2, z = (a.p.z + b.p.z) / 2;
      if (b.r < 0.03 || a.r > 0.2 || Math.abs(b.p.y - a.p.y) > 0.62 * a.p.distanceTo(b.p)) continue;
      const from = Math.min(...trunk.map((n) => Math.hypot(n.p.x - x, n.p.z - z, (n.p.y - y) * 0.3) - n.r));
      if (from > 0.3 && from < 1.7) out.push(x, y + (a.r + b.r) * 0.47, z, Math.atan2(b.p.x - a.p.x, b.p.z - a.p.z));
    }
  }
  return new Float32Array(out);
};

/** Growable arrays for mesh building. */
class Buf {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; idx: number[] = [];
  extra: number[][];
  constructor(extraCount: number) { this.extra = Array.from({ length: extraCount }, () => []); }
  get vertexCount() { return this.pos.length / 3; }
}

/** The foot of a species' trunk (also the stump a felled tree leaves). */
export const speciesFoot = (type: TreeType): TrunkFootSpec => {
  const sp = SPECIES[type] ?? SPECIES[TreeType.OAK];
  return { radius: sp.trunkRadius, buttress: sp.buttress, roots: type === TreeType.JUNGLE ? 6 : 5 };
};

export function growTree(type: TreeType, variant = 0, lod: Lod = 'high', stage?: YoungStage): TreeMeshData {
  const young = stage !== undefined;
  const sp = young ? youngSpecies(type, stage) : SPECIES[type] ?? SPECIES[TreeType.OAK];
  const rand = mulberry32(0x7a3e + type * 7919 + variant * 104729 + (young ? (stage + 1) * 15485863 : 0));
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const branches: Branch[] = [];
  const low = lod === 'low';
  if (type === TreeType.CACTUS && !young) return growCactus(rand, variant, low);

  // --- Skeleton ---------------------------------------------------------------
  const tmp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  const growBranch = (start: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number, from = 0) => {
    const steps = Math.max(young ? 4 : 2, Math.round(length / (sp.step * (1 + depth * 0.6))));
    const segLen = length / steps;
    const d = dir.clone().normalize();
    const nodes: Node[] = [{ p: start.clone(), r: radius, s: from }];
    const p = start.clone();
    // Palms lean and curve; cacti bend sharply upward after leaving the trunk.
    const lean = type === TreeType.PALM ? new THREE.Vector3(rr(-1, 1), 0, rr(-1, 1)).normalize().multiplyScalar(0.07) : null;
    // A leaning trunk stands straight as far as the axe's cut, where its stump will be, and bends over from there.
    const over = depth === 0 && !young && sp.lean ? d.clone() : null;
    if (over) d.set(over.x * 0.2, 1, over.z * 0.2).normalize();
    for (let i = 1; i <= steps; i++) {
      if (over && p.y > 0.7 && p.y < 3.2) d.addScaledVector(over, 0.4).normalize();
      tmp.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(sp.wobble * segLen * (over && p.y < 0.7 ? 0.5 : 2));
      d.add(tmp);
      d.addScaledVector(up, (sp.leafHang && !young && depth >= 2 ? -0.42 * sp.leafHang : sp.gravitropism) * segLen * (depth === 0 ? 0.3 : 1));
      if (lean && i < steps * 0.8) d.add(lean);
      d.normalize();
      p.addScaledVector(d, segLen);
      const t = i / steps;
      nodes.push({ p: p.clone(), r: Math.max(radius * (1 - (1 - sp.taper) * t), young ? 0.0018 : 0.012), s: from + segLen * i });
    }
    if (type === TreeType.CACTUS) {
      // Stems end in a dome, not a cut.
      const end = nodes.pop()!, before = nodes[nodes.length - 1].p;
      const along = end.p.clone().sub(before), reach = Math.max(0.01, along.length());
      along.divideScalar(reach);
      for (const a of [0, 0.35, 0.65, 0.88, 0.99]) nodes.push({ p: before.clone().addScaledVector(along, reach + a * end.r), r: end.r * Math.sqrt(1 - a * a), s: end.s });
    }
    const br: Branch = { nodes, depth, length };
    branches.push(br);
    return br;
  };

  const trunkLen = rr(sp.trunkLength[0], sp.trunkLength[1]);
  const lean = young ? 0.06 : sp.lean ?? 0.06;
  const trunkDir = new THREE.Vector3(rr(-lean, lean), 1, rr(-lean, lean));
  const sunk = young ? 0.06 : 0.4;
  const trunk = growBranch(new THREE.Vector3(0, -sunk, 0), trunkDir, trunkLen + sunk, sp.trunkRadius, 0);

  const spawnChildren = (parent: Branch) => {
    // Both LODs grow the same skeleton (same random stream), so a tree keeps
    // its shape when it switches LOD; 'low' only simplifies the wood mesh.
    if (parent.depth >= sp.depth || sp.children[1] === 0) return;
    // A cactus never branches from its domed tip.
    const nodes = type === TreeType.CACTUS ? parent.nodes.slice(0, -7) : parent.nodes;
    const first = Math.max(1, Math.floor(nodes.length * sp.childStart));
    const count = sp.whorl && parent.depth > 0 ? Math.round(rr(1, 3)) : Math.round(rr(sp.children[0], sp.children[1]));
    // Pines: whorls on many nodes; others: children spread over the upper part.
    const forkNodes: number[] = [];
    const whorl = !!sp.whorl && parent.depth === 0;
    const limbs = parent.depth === 0 ? sp.crown : undefined;
    const limbCount = limbs ? Math.round(rr(limbs.limbs[0], limbs.limbs[1])) : 0;
    const hull = limbs ? rr(limbs.radius[0], limbs.radius[1]) : 0;
    if (whorl) {
      for (let i = first; i < nodes.length - 1; i += 2) forkNodes.push(i);
    } else if (limbs) {
      for (let c = 0; c < limbCount; c++) forkNodes.push(Math.min(nodes.length - 1, first + Math.round((c / (limbCount - 1)) * (nodes.length - 1 - first))));
    } else {
      for (let c = 0; c < count; c++) forkNodes.push(Math.min(nodes.length - 1, first + Math.floor(rand() * (nodes.length - first))));
      // The branch tip always continues (apical growth) for deciduous crowns.
      if (!forkNodes.includes(nodes.length - 1) && type !== TreeType.CACTUS) forkNodes.push(nodes.length - 1);
    }
    let azimuth = rand() * Math.PI * 2;
    for (const ni of forkNodes) {
      const node = nodes[ni];
      const prev = nodes[Math.max(0, ni - 1)].p;
      const parentDir = node.p.clone().sub(prev).normalize();
      const perWhorl = whorl ? Math.round(rr(sp.children[0], sp.children[1])) : 1;
      for (let w = 0; w < perWhorl; w++) {
        azimuth += whorl ? (Math.PI * 2) / perWhorl + rr(-0.3, 0.3) : 2.39996 + rr(-0.4, 0.4); // golden angle
        const height = ni / (nodes.length - 1);
        const angle = (limbs ? THREE.MathUtils.lerp(78, 24, (height - sp.childStart) / (1 - sp.childStart)) * DEG : sp.angle) + rr(-sp.angleJitter, sp.angleJitter) * (limbs ? 0.5 : 1);
        // Rotate parentDir by `angle` around a perpendicular axis chosen by azimuth.
        const ref = Math.abs(parentDir.y) < 0.95 ? up : new THREE.Vector3(1, 0, 0);
        const perp = ref.clone().cross(parentDir).normalize();
        perp.applyAxisAngle(parentDir, azimuth);
        const childDir = parentDir.clone().applyAxisAngle(perp, angle);
        const along = ni / (nodes.length - 1);
        // Upper children are shorter (conical pines) / lower ones longer.
        const remaining = parent.length * (1 - along * (whorl ? 1 : 0.35));
        let len = remaining * sp.lengthRatio * rr(0.8, 1.15);
        if (whorl) len = young ? parent.length * sp.lengthRatio * (1.15 - along) * rr(0.85, 1.1) : Math.max(0.6, parent.length * sp.lengthRatio * (1 - along) * rr(0.85, 1.1) + 0.4);
        else if (sp.whorl) len = Math.max(0.3, parent.length * 0.35 * rr(0.7, 1.1));
        if (type === TreeType.CACTUS) len = rr(1.5, 2.3);
        if (limbs) {
          // To the hull along the limb: across for low limbs, up for high ones.
          const y = (height - limbs.center) / limbs.tall;
          const wide = hull * Math.sqrt(Math.max(0.15, 1 - y * y));
          const above = Math.max(0.8, (limbs.center + limbs.tall - height) * parent.length);
          len = Math.min(wide / Math.max(0.2, Math.sin(angle)), above / Math.max(0.2, Math.cos(angle))) * rr(0.8, 1.05);
        }
        // Base a little narrower than the parent and starting just behind its
        // axis: at 0.6 radii back, the child's cut face reached past the far
        // side of the (low-poly) parent and showed as a flat plate.
        const r = Math.max(Math.min(node.r * sp.radiusRatio, node.r * 0.85), young ? 0.0022 : 0.015);
        const start = node.p.clone().addScaledVector(childDir, -node.r * 0.2);
        const child = growBranch(start, childDir, len, r, parent.depth + 1, node.s);
        spawnChildren(child);
      }
    }
  };
  spawnChildren(trunk);

  // --- Wood mesh -------------------------------------------------------------------
  const wood = new Buf(7); // depth(1) axis(3) origin(3)
  const woodBorn: number[] = [], leavesBorn: number[] = [];
  const collision: TreeMeshData['collision'] = [];
  const maxDepth = Math.max(1, sp.depth);
  const BARK_TILE = 0.9; // metres per bark repeat; whole repeats around, so thin branches get finer bark

  const addCollision = (br: Branch) => {
    // Collision: trunk and first-order limbs, as a few straight pieces.
    // Trunk (3 pieces) and only the thickest limbs: every collider costs physics time.
    const nodes = br.nodes;
    if (br.depth === 0 || (br.depth === 1 && nodes[0].r > 0.14 && collision.length < 7)) {
      const pieces = br.depth === 0 ? 3 : 1;
      const per = Math.max(1, Math.floor((nodes.length - 1) / pieces));
      for (let i = 0; i < nodes.length - 1; i += per) {
        const a = nodes[i], b = nodes[Math.min(nodes.length - 1, i + per)];
        const v = b.p.clone().sub(a.p);
        const len = v.length();
        if (len < 0.2) continue;
        collision.push({
          position: a.p.clone(),
          quaternion: new THREE.Quaternion().setFromUnitVectors(up, v.normalize()),
          scale: new THREE.Vector3((a.r + b.r) * 0.5 / 0.25, len, (a.r + b.r) * 0.5 / 0.25),
        });
      }
    }
  };

  // --- Trunk: one surface from the roots up ---
  const foot = speciesFoot(type);
  if (!young) {
    const nodes = trunk.nodes;
    const top = footTop(foot);
    // Centre line and radius at a height near the ground, read off the skeleton.
    const at = (y: number): Node => {
      let i = 1;
      while (i < nodes.length - 1 && nodes[i].p.y < y) i++;
      const a = nodes[i - 1], b = nodes[i];
      const t = THREE.MathUtils.clamp((y - a.p.y) / Math.max(1e-4, b.p.y - a.p.y), 0, 1);
      return { p: a.p.clone().lerp(b.p, t).setY(y), r: a.r + (b.r - a.r) * t, s: a.s + (b.s - a.s) * t };
    };
    const lowRings = footRings(foot, low ? 3 : 8).map((h) => ({ ...at(h), foot: true }));
    const highRings = nodes.filter((n) => n.p.y > top + 0.2).map((n) => ({ ...n, foot: false }));
    const rings = [...lowRings, ...highRings];
    const sides = low ? 12 : type === TreeType.JUNGLE ? 36 : 28;
    const circ = Math.max(1, Math.round((Math.PI * 2 * foot.radius) / BARK_TILE));
    const base = wood.vertexCount, ring = sides + 1;
    const pts: THREE.Vector3[][] = [];
    let dir = up.clone();
    // Frame starts on +X / +Z, so a direction on the foot is a direction in the world.
    const ax = new THREE.Vector3(1, 0, 0), az = new THREE.Vector3(0, 0, 1);
    const dirs: THREE.Vector3[] = [];
    rings.forEach((n, i) => {
      if (!n.foot) {
        const nd = (rings[i + 1] ?? n).p.clone().sub(rings[i - 1].p).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(dir, nd);
        ax.applyQuaternion(q); az.applyQuaternion(q);
        dir = nd;
      }
      dirs.push(dir.clone());
      const h = n.p.y;
      pts.push(Array.from({ length: ring }, (_, s) => {
        const a = ((s % sides) / sides) * Math.PI * 2;
        const round = n.foot ? footRadius(foot, a, h) * (n.r / foot.radius) : n.r;
        const r = round * (type === TreeType.CACTUS ? 1 : 1 + 0.045 * Math.sin(a * 7 + h * 0.9) + 0.025 * Math.sin(a * 4 - h * 0.6));
        return n.p.clone().addScaledVector(ax, Math.cos(a) * r).addScaledVector(az, Math.sin(a) * r);
      }));
    });
    // Bark runs along the surface: out along the roots, up the trunk.
    const v: number[][] = pts.map(() => new Array<number>(ring).fill(0));
    const start = lowRings.length - 1;
    for (let i = start - 1; i >= 0; i--) for (let s = 0; s < ring; s++) v[i][s] = v[i + 1][s] - (pts[i][s].distanceTo(pts[i + 1][s]) * circ) / (Math.PI * 2 * foot.radius);
    for (let i = start + 1; i < rings.length; i++) {
      const dv = (rings[i].p.distanceTo(rings[i - 1].p) * circ) / (Math.PI * (rings[i].r + rings[i - 1].r));
      v[i].fill(v[i - 1][0] + dv);
    }
    const du = new THREE.Vector3(), dw = new THREE.Vector3(), nrm = new THREE.Vector3();
    for (let i = 0; i < rings.length; i++) {
      const origin = rings[Math.max(0, i - 1)].p;
      for (let s = 0; s < ring; s++) {
        const p = pts[i][s];
        du.copy(pts[i][(s + 1) % sides]).sub(pts[i][(s - 1 + sides) % sides]);
        dw.copy(pts[Math.min(rings.length - 1, i + 1)][s]).sub(pts[Math.max(0, i - 1)][s]);
        nrm.crossVectors(dw, du).normalize();
        wood.pos.push(p.x, p.y, p.z);
        wood.nrm.push(nrm.x, nrm.y, nrm.z);
        wood.uv.push((s / sides) * circ, v[i][s]);
        wood.extra[0].push(0);
        wood.extra[1].push(dirs[i].x); wood.extra[2].push(dirs[i].y); wood.extra[3].push(dirs[i].z);
        wood.extra[4].push(origin.x); wood.extra[5].push(origin.y); wood.extra[6].push(origin.z);
        woodBorn.push(rings[i].p.x, rings[i].p.y, rings[i].p.z, rings[i].s);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
      const a = base + i * ring + s, b = a + 1, c = a + ring, d = c + 1;
      wood.idx.push(a, c, b, b, c, d);
    }
    // Close the top with a small cone.
    const tip = rings[rings.length - 1], tipIdx = wood.vertexCount;
    wood.pos.push(tip.p.x + dir.x * tip.r, tip.p.y + dir.y * tip.r, tip.p.z + dir.z * tip.r);
    wood.nrm.push(dir.x, dir.y, dir.z);
    wood.uv.push(0, v[rings.length - 1][0]);
    wood.extra[0].push(0);
    wood.extra[1].push(dir.x); wood.extra[2].push(dir.y); wood.extra[3].push(dir.z);
    wood.extra[4].push(tip.p.x); wood.extra[5].push(tip.p.y); wood.extra[6].push(tip.p.z);
    woodBorn.push(tip.p.x, tip.p.y, tip.p.z, tip.s);
    const last = base + (rings.length - 1) * ring;
    for (let s = 0; s < sides; s++) wood.idx.push(last + s, tipIdx, last + s + 1);
  }

  for (const br of branches) {
    if (!young) addCollision(br);
    if (br === trunk && !young) continue; // a young stem is a plain shoot, without a foot
    // Far trees: twigs are sub-pixel, so skip their tubes (their leaves stay).
    if (low && sp.depth >= 2 && br.depth >= sp.depth) continue;
    const sides = br === trunk ? 7 : type === TreeType.CACTUS ? (low ? 8 : 16) : br.depth === 1 ? (low ? 4 : 6) : br.depth === 2 ? (low ? 3 : 4) : 3;
    const nodes = br.nodes;
    const base = wood.vertexCount;
    // Parallel-transport frame.
    let dir = nodes[1].p.clone().sub(nodes[0].p).normalize();
    const ref = Math.abs(dir.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    let nrmA = ref.clone().cross(dir).normalize();
    const depthN = Math.min(1, br.depth / maxDepth);
    const circ = Math.max(1, Math.round((Math.PI * 2 * nodes[0].r) / BARK_TILE));
    let barkV = br.depth * 0.37;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (i > 0) {
        const nd = (i < nodes.length - 1 ? nodes[i + 1].p.clone().sub(nodes[i - 1].p) : n.p.clone().sub(nodes[i - 1].p)).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(dir, nd);
        nrmA.applyQuaternion(q);
        dir = nd;
        const ds = n.p.distanceTo(nodes[i - 1].p);
        // Same scale along as around, whatever the branch has thinned to.
        barkV += (ds * circ) / (Math.PI * (n.r + nodes[i - 1].r));
      }
      const nrmB = dir.clone().cross(nrmA).normalize();
      const radius = n.r;
      const segStart = nodes[Math.max(0, i - 1)].p;
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = nrmA.x * ca + nrmB.x * sa, ny = nrmA.y * ca + nrmB.y * sa, nz = nrmA.z * ca + nrmB.z * sa;
        wood.pos.push(n.p.x + nx * radius, n.p.y + ny * radius, n.p.z + nz * radius);
        wood.nrm.push(nx, ny, nz);
        wood.uv.push((s / sides) * circ, barkV);
        wood.extra[0].push(depthN);
        wood.extra[1].push(dir.x); wood.extra[2].push(dir.y); wood.extra[3].push(dir.z);
        wood.extra[4].push(segStart.x); wood.extra[5].push(segStart.y); wood.extra[6].push(segStart.z);
        woodBorn.push(n.p.x, n.p.y, n.p.z, n.s);
      }
    }
    const ring = sides + 1;
    for (let i = 0; i < nodes.length - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const a = base + i * ring + s, b = a + 1, c = a + ring, d = c + 1;
        wood.idx.push(a, b, c, b, d, c);
      }
    }
    // Tip cap (small cone point).
    const tip = nodes[nodes.length - 1];
    const tipIdx = wood.vertexCount;
    wood.pos.push(tip.p.x + dir.x * tip.r, tip.p.y + dir.y * tip.r, tip.p.z + dir.z * tip.r);
    wood.nrm.push(dir.x, dir.y, dir.z);
    wood.uv.push(0, barkV);
    wood.extra[0].push(depthN);
    wood.extra[1].push(dir.x); wood.extra[2].push(dir.y); wood.extra[3].push(dir.z);
    wood.extra[4].push(tip.p.x); wood.extra[5].push(tip.p.y); wood.extra[6].push(tip.p.z);
    woodBorn.push(tip.p.x, tip.p.y, tip.p.z, tip.s);
    const lastRing = base + (nodes.length - 1) * ring;
    for (let s = 0; s < sides; s++) wood.idx.push(lastRing + s, lastRing + s + 1, tipIdx);
  }

  // --- Leaves ----------------------------------------------------------------------
  const leaves = new Buf(2); // rand, ao
  let top = 0;
  for (const br of branches) for (const n of br.nodes) top = Math.max(top, n.p.y);
  const crownCenter = new THREE.Vector3(0, top * sp.crownCenter, 0);

  // How far the crown reaches, to tell how deep inside it a spray hangs.
  let reach = 0.5;
  for (const br of branches) {
    if (br.depth < Math.max(1, sp.depth - 1)) continue;
    for (const n of br.nodes) reach = Math.max(reach, Math.hypot(n.p.x, (n.p.y - crownCenter.y) * sp.crownFlatten, n.p.z));
  }

  const sprung = new THREE.Vector4(); // where the spray being added leaves its twig
  const addCard = (center: THREE.Vector3, normal: THREE.Vector3, tangent: THREE.Vector3, w: number, h: number, bend: number) => {
    const n = normal.clone().normalize();
    const t = tangent.clone().sub(n.clone().multiplyScalar(tangent.dot(n))).normalize();
    const b = n.clone().cross(t).normalize();
    // Soft "volumetric" normal: mostly outward from the crown centre.
    const out = center.clone().sub(crownCenter);
    out.y *= sp.crownFlatten;
    // Light reaches all through a young crown.
    const ao = young ? 0.8 + 0.2 * Math.min(1, out.length() / reach) : 0.28 + 0.72 * Math.pow(Math.min(1, out.length() / reach), 1.4) * (out.y < 0 ? 0.65 : 1);
    out.normalize();
    const shadeN = n.clone().multiplyScalar(n.dot(out) < 0 ? -0.45 : 0.45).add(out.multiplyScalar(0.7)).normalize();
    const seg = bend > 0 ? 3 : 1;
    const base = leaves.vertexCount;
    const r = rand();
    const qu = r < 0.5 ? 0 : 0.5, qv = (r * 2) % 1 < 0.5 ? 0 : 0.5; // which spray of the sheet
    for (let j = 0; j <= seg; j++) {
      const v = j / seg;
      const along = (v - (bend > 0 ? 0 : 0.5)) * h;
      const droop = bend * v * v * h; // fronds arch down
      for (let i = 0; i <= 1; i++) {
        const u = i;
        const across = (u - 0.5) * w;
        const px = center.x + t.x * along + b.x * across - n.x * droop;
        const py = center.y + t.y * along + b.y * across - n.y * droop - (bend > 0 ? droop * 0.6 : 0);
        const pz = center.z + t.z * along + b.z * across - n.z * droop;
        leaves.pos.push(px, py, pz);
        leaves.nrm.push(shadeN.x, shadeN.y, shadeN.z);
        leaves.uv.push(qu + u * 0.5, qv + v * 0.5);
        leaves.extra[0].push(r);
        leaves.extra[1].push(ao);
        leavesBorn.push(sprung.x, sprung.y, sprung.z, sprung.w);
      }
    }
    for (let j = 0; j < seg; j++) {
      const a = base + j * 2, bb = a + 1, c = a + 2, d = a + 3;
      leaves.idx.push(a, bb, c, bb, d, c);
    }
  };

  const [lw, lh] = sp.leafSize;

  if (type === TreeType.PALM) {
    const tip = trunk.nodes[trunk.nodes.length - 1].p;
    const fronds = 26;
    for (let i = 0; i < fronds; i++) {
      const age = i / (fronds - 1);
      const a = i * 2.39996 + rr(-0.2, 0.2);
      const outDir = new THREE.Vector3(Math.cos(a), THREE.MathUtils.lerp(1.5, -0.35, age) + rr(-0.1, 0.1), Math.sin(a)).normalize();
      const center = tip.clone().addScaledVector(outDir, 0.15);
      const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const normal = outDir.clone().cross(side).normalize();
      if (normal.y < 0) normal.negate();
      addCard(center, normal, outDir, lw * 0.5, rr(lh * 0.85, lh), THREE.MathUtils.lerp(0.42, 0.25, age));
    }
  } else if (sp.leafDensity > 0) {
    const effectiveDepth = sp.depth;
    const leafMin = Math.max(1, effectiveDepth - 1);
    for (const br of branches) {
      if (br.depth < leafMin && !(sp.whorl && br.depth >= 1) && !young) continue;
      const nodes = br.nodes;
      let acc = young ? 0.99 : 0; // no shoot of a young one is bare
      for (let i = 1; i < nodes.length; i++) {
        const seg = nodes[i].p.clone().sub(nodes[i - 1].p);
        const segLen = seg.length();
        const frac = i / (nodes.length - 1);
        if (frac < (young ? (br === trunk ? (sp.whorl ? 0.72 : 0.78) : sp.whorl ? 0.2 : 0.32) : br.depth >= effectiveDepth ? 0.15 : 0.5)) continue;
        acc += segLen * sp.leafDensity;
        while (acc >= 1) {
          acc -= 1;
          const share = rand();
          const center = nodes[i - 1].p.clone().addScaledVector(seg, share);
          sprung.set(center.x, center.y, center.z, nodes[i - 1].s + segLen * share);
          const scatter = sp.leafAlong ? 0.08 : 0.12;
          center.add(new THREE.Vector3(rr(-1, 1), rr(-0.6, 0.8), rr(-1, 1)).multiplyScalar(scatter));
          const dirN = seg.clone().normalize();
          let normal: THREE.Vector3;
          let tangent: THREE.Vector3;
          if (sp.leafAlong) {
            // Needle sprays lie along the twig, facing up-ish.
            // They leave the twig to both sides, a little forward.
            tangent = dirN.clone().cross(up).normalize().multiplyScalar(rand() < 0.5 ? -1 : 1).addScaledVector(dirN, rr(0.5, 1.6)).normalize();
            normal = new THREE.Vector3(rr(-0.3, 0.3), 1, rr(-0.3, 0.3)).normalize();
            // Young shoots are bottlebrushes: needles all round, forward along the shoot.
            if (young) {
              tangent = dirN.clone().addScaledVector(new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1)), 0.3).normalize();
              normal = dirN.clone().cross(new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1))).normalize();
            }
          } else {
            const outward = center.clone().sub(crownCenter).normalize();
            const flat = sp.leafFlat ?? 0.35;
            normal = new THREE.Vector3(rr(-1, 1), rr(-0.3, 1), rr(-1, 1)).normalize()
              .lerp(outward, 0.35).lerp(up, flat).normalize();
            // A spray grows on from its twig, outward and toward the light.
            tangent = new THREE.Vector3(rr(-1, 1), rr(-0.7, 0.9), rr(-1, 1)).multiplyScalar(0.8).addScaledVector(dirN, 0.7).addScaledVector(outward, 0.6).normalize();
            if (sp.leafHang && !young) {
              // Limp sprays: down from the twig, turned any way about it.
              tangent.lerp(up.clone().negate(), sp.leafHang).normalize();
              normal = new THREE.Vector3(rr(-1, 1), rr(-0.15, 0.15), rr(-1, 1)).lerp(outward, 0.3).normalize();
            }
          }
          const s = rr(0.8, 1.2);
          // Anchored at the cut end: the middle of the card sits half a spray out.
          center.addScaledVector(tangent.clone().addScaledVector(normal, -tangent.dot(normal)).normalize(), lh * s * 0.46);
          addCard(center, normal, tangent, lw * s, (sp.leafAlong ? lh : lw) * s, 0);
          // Sprays that lie flat (acacia) are nothing seen from the side: some lean over.
          if (sp.leafFlat && rand() < 0.45) {
            const lean = rr(0.6, 1.1) * (rand() < 0.5 ? -1 : 1);
            addCard(center, normal.clone().applyAxisAngle(tangent, lean).normalize(), tangent, lw * s * 0.85, lw * s * 0.85, 0);
          }
          // A second, crossed card for volume.
          if (!sp.leafFlat && rand() < 0.5) {
            addCard(center, tangent.clone().cross(normal).normalize(), tangent, lw * s * 0.9, (sp.leafAlong ? lh : lw) * s * 0.9, 0);
          }
        }
      }
    }
  }

  const f32 = (a: number[]) => new Float32Array(a);
  const interleave3 = (x: number[], y: number[], z: number[]) => {
    const out = new Float32Array(x.length * 3);
    for (let i = 0; i < x.length; i++) { out[i * 3] = x[i]; out[i * 3 + 1] = y[i]; out[i * 3 + 2] = z[i]; }
    return out;
  };

  return {
    wood: {
      positions: f32(wood.pos), normals: f32(wood.nrm), uvs: f32(wood.uv), indices: new Uint32Array(wood.idx),
      depth: f32(wood.extra[0]),
      axis: interleave3(wood.extra[1], wood.extra[2], wood.extra[3]),
      origin: interleave3(wood.extra[4], wood.extra[5], wood.extra[6]),
      born: f32(woodBorn),
    },
    leaves: {
      positions: f32(leaves.pos), normals: f32(leaves.nrm), uvs: f32(leaves.uv), indices: new Uint32Array(leaves.idx),
      rand: f32(leaves.extra[0]), ao: f32(leaves.extra[1]), born: f32(leavesBorn),
    },
    collision,
    perches: findPerches(branches), roosts: findRoosts(branches),
    height: top,
  };
}
