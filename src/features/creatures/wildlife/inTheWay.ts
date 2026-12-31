import * as THREE from 'three';
import { CHUNK_SIZE_XZ, WATER_LEVEL } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { logBodies } from '@features/building/components/Log';
import { doorFrame, frameOf, isUpright } from '@features/building/logic/pieceFrame';
import { furnitureOf, isBoard, pieceHalfDepth } from '@features/building/logic/pieces';
import { LIMB_RADIUS, TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { TREE_STRIDE, treeRotationY, treeVariant } from '@features/flora/logic/treeInstance';
import { felledStumpCollider } from '@features/flora/trees/felledStump';
import { getFelledTrunk } from '@features/flora/trees/felledTrunk';
import { HOLLOW_ROOTS, HOLLOW_STUMP_HEIGHT, HOLLOW_STUMP_RADIUS, hollowPose } from '@features/flora/trees/hollowStump';
import { speciesFoot } from '@features/flora/trees/treeGrowth';
import { footRadius } from '@features/flora/trees/trunkFoot';
import { heightOf, youngTrees } from '@features/flora/trees/youngTrees';
import { ringsNear } from '@features/grove/FindsLying';
import { heartHere } from '@features/heart/heart';
import { KILN_RADIUS } from '@features/kiln/kiln';
import { hearths } from '@features/making/fires';
import { rafts } from '@features/raft/rafts';
import { bedOfBrook } from '@features/terrain/logic/brookBed';
import { brooks, STRIDE } from '@features/terrain/logic/brooks';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import type { TreeType } from '@features/terrain/logic/VegetationConfig';
import { fallenTreeBodies, useFelledTreeStore } from '@state/FelledTreeStore';
import { useLogStore, type LogData } from '@state/LogStore';
import { standingBlocks } from '@features/caves/crackShape';
import type { Solid } from './going';

/**
 * What stands and lies in an animal's way, and the ground under it, as the land is now: asked of the chunks' own lists and
 * the stores that already know. Something new that is solid and stays where it is needs a line in `others`.
 */

const SPAN = CHUNK_SIZE_XZ;
/** Seconds between two looks at what may have changed. */
const LOOK = 0.4;
/** Things further than this from the player are not gathered (m): further than any animal lives. */
const FAR = 170;

// --- The ground ------------------------------------------------------------------------------------------------

/** Heights of one chunk's ground at whole metres, looked up as they are asked for (NaN: not yet). */
interface Tile { h: Float32Array; /** Whether the sea stands here: 0 not looked up yet, 1 yes, 2 no. */ sea: Uint8Array; version: number }
const tiles = new Map<number, Tile>();
const tileKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + cz + 32768;
/** The land here as it was dug and built on: -1 while it is not loaded. */
const versionOf = (cx: number, cz: number): number => (terrainRuntime.knows(cx * SPAN + 1, cz * SPAN + 1) ? chunkDataManager.getChunk(`${cx},${cz}`)?.terrainVersion ?? 0 : -1);

/** As it was dug and built on, where it is loaded; as it grew, further off. Beside a sky island there is none. */
const heightAt = (x: number, z: number): number => {
  const top = terrainRuntime.topAt(x, z);
  return top === null ? TerrainService.getHeightAt(x, z) : top === top ? top : TerrainService.getHeightAt(x, z) - 12;
};

let lastKey = NaN, last: Tile | null = null;
const node = (ix: number, iz: number): number => {
  const cx = Math.floor(ix / SPAN), cz = Math.floor(iz / SPAN), key = tileKey(cx, cz);
  if (key !== lastKey || !last) {
    last = tiles.get(key) ?? null;
    if (!last) tiles.set(key, last = { h: new Float32Array(SPAN * SPAN).fill(NaN), sea: new Uint8Array(SPAN * SPAN), version: versionOf(cx, cz) });
    lastKey = key;
  }
  const i = (ix - cx * SPAN) * SPAN + iz - cz * SPAN;
  let h = last.h[i];
  if (h !== h) h = last.h[i] = heightAt(ix, iz);
  return h;
};

/** Height of the ground, without steps between the metres. */
export const groundUnder = (x: number, z: number): number => {
  const ix = Math.floor(x), iz = Math.floor(z), u = x - ix, v = z - iz;
  if (u === 0 && v === 0) return node(ix, iz); // who looks far asks at whole metres: a quarter of the work
  return (node(ix, iz) * (1 - u) + node(ix + 1, iz) * u) * (1 - v) + (node(ix, iz + 1) * (1 - u) + node(ix + 1, iz + 1) * u) * v;
};
/** Does the sea stand in this column? Where the land is loaded its voxels say so: a pit dug below the sea's level is dry. */
const seaIn = (ix: number, iz: number): boolean => {
  node(ix, iz); // `last` is its tile now
  const t = last!, i = (ix - Math.floor(ix / SPAN) * SPAN) * SPAN + iz - Math.floor(iz / SPAN) * SPAN;
  return (t.sea[i] ||= !terrainRuntime.knows(ix + 0.5, iz + 0.5) || terrainRuntime.getSeaSurfaceYAtWorld(ix + 0.5, iz + 0.5) !== null ? 1 : 2) === 1;
};
/** Metres of water over the ground; 0 or less: dry. */
export const depthOver = (x: number, z: number): number => {
  const deep = WATER_LEVEL - groundUnder(x, z);
  if (deep <= 0) return deep;
  const ix = Math.floor(x), iz = Math.floor(z);
  return seaIn(ix, iz) || seaIn(ix + 1, iz) || seaIn(ix, iz + 1) || seaIn(ix + 1, iz + 1) ? deep : 0;
};
/** The sea or a river too deep to wade, or null. */
export const waterOver = (x: number, z: number): number | null => (depthOver(x, z) > 0.3 ? WATER_LEVEL : null);

// --- What the land grew: by chunk ------------------------------------------------------------------------------

const feet = new Map<number, number>();
/** How far the foot of a trunk reaches at the height of a shin, in tree units; only the longest roots stick out further. */
const footOf = (type: TreeType): number => {
  let r = feet.get(type);
  if (r === undefined) {
    const spec = speciesFoot(type);
    r = Array.from({ length: 24 }, (_, k) => footRadius(spec, (k / 24) * Math.PI * 2, 0.5)).sort((a, b) => a - b)[20];
    feet.set(type, r);
  }
  return r;
};

const post = (x: number, z: number, r: number, low: number, top: number, crown?: Solid['crown']): Solid => ({ ax: x, az: z, bx: x, bz: z, r, low, top, crown });

/** Trunk and limbs of one tree where they are in the world: the same pieces its body has (`TreeLayer`). */
const boughsOf = (type: TreeType, x: number, y: number, z: number, lx: number, lz: number, scale: number): Float32Array | undefined => {
  const limbs = TreeGeometryFactory.limbs(type, treeVariant(type, lx, lz));
  if (!limbs) return undefined;
  const at = treeRotationY(lx, lz), c = Math.cos(at) * scale, s = Math.sin(at) * scale, out = new Float32Array(limbs.length * 7);
  limbs.forEach((limb, i) => {
    end.copy(limb.position).add(up.set(0, limb.scale.y, 0).applyQuaternion(limb.quaternion));
    const p = limb.position;
    out.set([x + c * p.x + s * p.z, y + p.y * scale, z - s * p.x + c * p.z, x + c * end.x + s * end.z, y + end.y * scale, z - s * end.x + c * end.z, LIMB_RADIUS * limb.scale.x * scale], i * 7);
  });
  return out;
};

/** A trunk that leans stands out over its own foot: on a slope somebody uphill of it meets it there. What sticks out, up to 2.6 m above its foot; undefined for one that stands straight. */
export const leanOf = (tree: Solid, y: number): Solid | undefined => {
  const b = tree.boughs; // (its first piece is the trunk)
  if (!b || b.length < 7 || b[4] - b[1] < 1) return undefined;
  const at = (h: number): number => Math.min(1, Math.max(0, (y + h - b[1]) / (b[4] - b[1]))), low = at(0.8), high = at(2.6);
  const x = b[0] + (b[3] - b[0]) * high, z = b[2] + (b[5] - b[2]) * high;
  if (Math.hypot(x - tree.ax, z - tree.az) + b[6] < tree.r + 0.03) return undefined;
  return { ax: b[0] + (b[3] - b[0]) * low, az: b[2] + (b[5] - b[2]) * low, bx: x, bz: z, r: b[6], low: y + 0.8, top: tree.top };
};

interface Grown { solids: Solid[]; from: readonly unknown[]; /** A tree of a kind nobody has drawn yet: its crown is not known. */ bare?: boolean }
const chunks = new Map<number, Grown>();
const nothing: Solid[] = [];
const up = new THREE.Vector3(), end = new THREE.Vector3(), turn = new THREE.Quaternion();

const grownIn = (cx: number, cz: number): Solid[] => {
  const key = tileKey(cx, cz), had = chunks.get(key);
  if (had) return had.solids;
  const c = chunkDataManager.getChunk(`${cx},${cz}`);
  if (!c) return nothing;
  const solids: Solid[] = [], ox = cx * SPAN, oz = cz * SPAN;
  let bare = false;
  const { treePositions: trees, felledStumps: stumps, largeRockPositions: rocks, rootHollowPositions: hollows } = c;
  for (let i = 0; i + 4 < (trees?.length ?? 0); i += TREE_STRIDE) {
    const [x, y, z, type, scale] = trees!.subarray(i, i + 5), leaves = TreeGeometryFactory.crown(type, treeVariant(type, x, z));
    const crown = leaves && Number.isFinite(leaves.low) ? { r: leaves.reach * scale, low: y + leaves.low * scale, top: y + leaves.high * scale } : undefined;
    const tree = post(ox + x, oz + z, footOf(type) * scale, y - 2, crown ? (crown.low + crown.top) / 2 : y + 4 * scale, crown);
    tree.boughs = boughsOf(type, ox + x, y, oz + z, x, z, scale);
    bare ||= !tree.boughs;
    solids.push(tree);
    const lean = leanOf(tree, y);
    if (lean) solids.push(lean);
  }
  for (let i = 0; i + 4 < (stumps?.length ?? 0); i += TREE_STRIDE) {
    const [x, y, z, type, scale] = stumps!.subarray(i, i + 5), size = felledStumpCollider(type);
    solids.push(post(ox + x, oz + z, Math.max(size.radius, footOf(type)) * scale, y - 2, y + size.height * scale));
  }
  for (let i = 0; i + 5 < (rocks?.length ?? 0); i += 6) {
    const [x, y, z, radius] = rocks!.subarray(i, i + 6);
    if (y > -1000) solids.push(post(ox + x, oz + z, radius * 1.02, y - radius, y + radius * 0.75));
  }
  for (let i = 0; i + 5 < (hollows?.length ?? 0); i += 6) {
    const [x, y, z, nx, ny, nz] = hollows!.subarray(i, i + 6);
    if (y < -1000) continue;
    const { quaternion, scale } = hollowPose(x, z, up.set(nx, ny, nz));
    solids.push(post(ox + x, oz + z, (HOLLOW_STUMP_RADIUS + 0.1) * scale, y - 1, y + HOLLOW_STUMP_HEIGHT * scale));
    for (const r of HOLLOW_ROOTS) {
      up.set(0, r.halfHeight, 0).applyQuaternion(r.quaternion); end.copy(r.middle).add(up); up.negate().add(r.middle);
      up.applyQuaternion(quaternion).multiplyScalar(scale); end.applyQuaternion(quaternion).multiplyScalar(scale);
      solids.push({ ax: ox + x + up.x, az: oz + z + up.z, bx: ox + x + end.x, bz: oz + z + end.z, r: r.radius * scale, low: y - 1, top: y + 0.55 });
    }
  }
  chunks.set(key, { solids, from: [trees, stumps, rocks, hollows], bare });
  return solids;
};

// --- What stands on it: by store -------------------------------------------------------------------------------

/** A bar from its two ends in the world. */
const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number): Solid => ({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r, low: Math.min(a.y, b.y) - r, top: Math.max(a.y, b.y) + r });

/** A piece of a build, or one that lies about (`p`, `q`: where it is now). */
const piece = (l: LogData, p?: { x: number; y: number; z: number }, q?: { x: number; y: number; z: number; w: number }): Solid => {
  const at = p && q ? { ...l, position: [p.x, p.y, p.z] as LogData['position'], rotation: [q.x, q.y, q.z, q.w] as LogData['rotation'] } : l;
  const f = l.kind === 'door' && l.state === 'placed' ? doorFrame(at) : frameOf(at), own = furnitureOf(l.kind), half = pieceHalfDepth(l), c = f.center;
  if (own) {
    const along = Math.max(0, own.length / 2 - own.halfWidth);
    return { ax: c.x - f.axis.x * along, az: c.z - f.axis.z * along, bx: c.x + f.axis.x * along, bz: c.z + f.axis.z * along, r: own.halfWidth, low: c.y - own.height / 2 - 0.3, top: c.y + own.height / 2 };
  }
  const h = l.length / 2;
  if (l.rise) {
    // Stairs: as broad as they are, along the whole flight.
    const a = Math.max(0, h - l.radius);
    return { ax: c.x - f.axis.x * a, az: c.z - f.axis.z * a, bx: c.x + f.axis.x * a, bz: c.z + f.axis.z * a, r: l.radius, low: c.y - l.rise / 2 - 0.2, top: c.y + l.rise / 2 };
  }
  if (isBoard(l.kind)) {
    // A board: long and thin from above when it stands on an edge or an end, a strip when it lies.
    const level = isUpright(f) ? f.width : f.axis, reach = isUpright(f) ? l.radius : h, flat = Math.abs(f.normal.y), wide = Math.max(half, l.radius * flat), a = Math.max(0, reach - wide);
    const high = Math.abs(f.axis.y) * h + Math.abs(f.width.y) * l.radius + flat * half;
    return { ax: c.x - level.x * a, az: c.z - level.z * a, bx: c.x + level.x * a, bz: c.z + level.z * a, r: wide, low: c.y - high, top: c.y + high };
  }
  const a = Math.max(0, h - half), r = l.kind === 'post' ? half * 1.15 : half, high = Math.abs(f.axis.y) * a + r;
  return { ax: c.x - f.axis.x * a, az: c.z - f.axis.z * a, bx: c.x + f.axis.x * a, bz: c.z + f.axis.z * a, r, low: c.y - high, top: c.y + high };
};
const pieces = new WeakMap<LogData, Solid>();

/** A stone from the corners of its hull: as long and as broad as they lie, seen from above. */
export const hullOf = (p: Float32Array): Solid => {
  let x = 0, z = 0, xx = 0, xz = 0, zz = 0, low = Infinity, top = -Infinity;
  const n = p.length / 3;
  for (let i = 0; i < p.length; i += 3) { x += p[i] / n; z += p[i + 2] / n; low = Math.min(low, p[i + 1]); top = Math.max(top, p[i + 1]); }
  for (let i = 0; i < p.length; i += 3) { const dx = p[i] - x, dz = p[i + 2] - z; xx += dx * dx; xz += dx * dz; zz += dz * dz; }
  const way = Math.atan2(2 * xz, xx - zz) / 2, c = Math.cos(way), s = Math.sin(way);
  let long = 0, wide = 0;
  for (let i = 0; i < p.length; i += 3) { const dx = p[i] - x, dz = p[i + 2] - z; long = Math.max(long, Math.abs(dx * c + dz * s)); wide = Math.max(wide, Math.abs(dz * c - dx * s)); }
  const r = Math.min(long, wide), a = Math.max(long, wide) - r, [ex, ez] = long >= wide ? [c, s] : [-s, c];
  return { ax: x - ex * a, az: z - ez * a, bx: x + ex * a, bz: z + ez * a, r, low, top };
};
const hulls = new WeakMap<Float32Array, Solid>();

/** Everything solid that no chunk has in its lists. */
function* others(px: number, pz: number): Generator<Solid> {
  const near = (x: number, z: number): boolean => Math.abs(x - px) < FAR && Math.abs(z - pz) < FAR;
  // Seedlings are stepped over; a sapling has a stem.
  for (const t of youngTrees.all) {
    if (!near(t.x, t.z)) continue;
    const tall = t.felled ? 0.5 : heightOf(t);
    if (tall > 0.7) yield post(t.x, t.z, 0.05 + tall * 0.025, t.y - 1, t.y + tall);
  }
  for (const ring of ringsNear.all()) for (const s of ring.stones) {
    // As `poseOf` stands them: broad across, thin before and behind.
    const wide = s.tall * 0.27, thick = Math.max(0.16, s.tall * 0.11), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    if (s.fallen) {
      const along = s.tall / 2 - wide;
      yield { ax: s.x - sin * along, az: s.z - cos * along, bx: s.x + sin * along, bz: s.z + cos * along, r: wide, low: s.y - 1, top: s.y + thick * 1.6 };
    } else {
      const lean = Math.sin(s.lean) * s.tall * 0.25, x = s.x - Math.sin(s.leanTo) * lean, z = s.z + Math.cos(s.leanTo) * lean, across = wide - thick;
      yield { ax: x - cos * across, az: z + sin * across, bx: x + cos * across, bz: z - sin * across, r: thick + 0.06, low: s.y - 1, top: s.y + s.tall };
    }
  }
  // The rocks of the falls in the brooks.
  for (const b of brooks.all) {
    let by = false;
    for (let i = 0; i < b.points.length && !by; i += STRIDE * 8) by = near(b.points[i], b.points[i + 1]);
    if (by) for (const l of bedOfBrook(b).ledges) {
      // Along the middle of the shelf, as wide as it is.
      const r = l.half + 0.15, long = l.lip - l.from + 0.3, near = Math.min(r, long / 2), far = long - near;
      yield { ax: l.x - l.dx * near, az: l.z - l.dz * near, bx: l.x - l.dx * far, bz: l.z - l.dz * far, r, low: l.foot - 1, top: l.level };
      for (const s of l.boulders) if (s.r > 0.22) yield post(s.x, s.z, s.r * 0.85, s.y - 1, s.y + s.r * 0.7);
    }
  }
  // The split outcrops bats come out of.
  for (const block of standingBlocks.all) {
    let stone = hulls.get(block);
    if (!stone) hulls.set(block, stone = hullOf(block));
    yield stone;
  }
  const { at, wood } = heartHere;
  if (at && wood && near(at.x, at.z)) {
    yield post(at.x, at.z, wood.bole, at.y - 3, at.y + 8);
    for (const [ax, ay, az, bx, by, bz, r] of wood.limbs) if (Math.min(ay, by) - r < 2.2) yield { ax: at.x + ax, az: at.z + az, bx: at.x + bx, bz: at.z + bz, r, low: at.y + Math.min(ay, by) - r, top: at.y + Math.max(ay, by) + r };
  }
  for (const l of Object.values(useLogStore.getState().logs)) {
    if (l.state === 'carried' || !near(l.position[0], l.position[2])) continue;
    const body = l.state === 'loose' ? logBodies.get(l.id) : undefined;
    if (body?.isValid()) { yield piece(l, body.translation(), body.rotation()); continue; }
    let s = pieces.get(l); // a piece that changes is another object in the store
    if (!s) pieces.set(l, s = piece(l));
    yield s;
  }
  for (const t of useFelledTreeStore.getState().trees) {
    const live = fallenTreeBodies.get(t.id);
    if (!near(t.position.x, t.position.z) || !live?.landed || !live.body.isValid()) continue;
    const p = live.body.translation(), q = live.body.rotation(), { pieces: wood, cut } = getFelledTrunk(t.type, t.variant);
    const spin = new THREE.Quaternion(q.x, q.y, q.z, q.w).multiply(turn.setFromAxisAngle(up.set(0, 1, 0), (t.seed % 1) * Math.PI * 2));
    for (const w of wood) {
      const a = w.position.clone(), b = new THREE.Vector3(0, w.length, 0).applyQuaternion(w.quaternion).add(a);
      for (const v of [a, b]) { v.y -= cut.height; v.multiplyScalar(t.scale).applyQuaternion(spin).add(up.set(p.x, p.y, p.z)); }
      yield bar(a, b, w.radius * t.scale);
    }
  }
  for (const raft of rafts.all) {
    const body = raft.live, p = body?.translation() ?? { x: raft.position[0], y: raft.position[1], z: raft.position[2] };
    if (!near(p.x, p.z)) continue;
    const q = body?.rotation(), { half, long } = raft.size, reach = Math.max(0, long / 2 - half);
    if (q) turn.set(q.x, q.y, q.z, q.w); else turn.fromArray(raft.rotation);
    up.set(0, reach, 0).applyQuaternion(turn);
    yield { ax: p.x - up.x, az: p.z - up.z, bx: p.x + up.x, bz: p.z + up.z, r: half, low: p.y - 0.4, top: p.y + 0.35 };
  }
  // A cold kiln is as solid as a hot one, and nobody walks over a hearth.
  for (const f of hearths(true)) if (near(f.x, f.z)) yield post(f.x, f.z, f.front === undefined ? KILN_RADIUS : 0.88, f.y - 1, f.y + 0.6);
}

let set: Solid[] = [], wait = 0, looks = 0;

/** Once a frame: every now and then it looks what has changed. */
export const keepUp = (dt: number, px: number, pz: number): void => {
  wait -= dt;
  if (wait > 0) return;
  wait = LOOK; looks++;
  set = [...others(px, pz)];
  for (const [key, had] of chunks) {
    const cx = Math.floor(key / 65536) - 32768, cz = (key % 65536) - 32768, c = chunkDataManager.getChunk(`${cx},${cz}`);
    if (!c || had.from[0] !== c.treePositions || had.from[1] !== c.felledStumps || had.from[2] !== c.largeRockPositions || had.from[3] !== c.rootHollowPositions || had.bare && looks % 6 === 0 && Math.abs((cx + 0.5) * SPAN - px) < 90 && Math.abs((cz + 0.5) * SPAN - pz) < 90) chunks.delete(key);
  }
  for (const [key, tile] of tiles) {
    const cx = Math.floor(key / 65536) - 32768, cz = (key % 65536) - 32768;
    if (Math.abs((cx + 0.5) * SPAN - px) > FAR * 1.5 || Math.abs((cz + 0.5) * SPAN - pz) > FAR * 1.5) { tiles.delete(key); continue; }
    const now = versionOf(cx, cz);
    if (now !== tile.version) { tile.version = now; tile.h.fill(NaN); tile.sea.fill(0); }
  }
  lastKey = NaN; last = null;
};

/** Everything solid within `reach` of a place, into `out`. */
export const solidsNear = (x: number, z: number, reach: number, out: Solid[]): Solid[] => {
  out.length = 0;
  const take = (s: Solid): void => {
    // Its middle, and how far it is from there to its ends: rough, and never too little.
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2, r = reach + s.r + (Math.abs(s.ax - s.bx) + Math.abs(s.az - s.bz)) / 2;
    if (Math.abs(mx - x) < r && Math.abs(mz - z) < r) out.push(s);
  };
  // A thing may stand just over the border of the next chunk.
  const more = reach + 2, x1 = Math.floor((x + more) / SPAN), z1 = Math.floor((z + more) / SPAN);
  for (let cx = Math.floor((x - more) / SPAN); cx <= x1; cx++) for (let cz = Math.floor((z - more) / SPAN); cz <= z1; cz++) for (const s of grownIn(cx, cz)) take(s);
  for (const s of set) take(s);
  return out;
};

/** Another world. */
export const forget = (): void => { tiles.clear(); chunks.clear(); set = []; wait = 0; lastKey = NaN; last = null; };
