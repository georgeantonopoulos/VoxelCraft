import { CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';
import { footRadius } from '@features/flora/trees/trunkFoot';
import { speciesFoot } from '@features/flora/trees/treeGrowth';
import { TREE_STRIDE, treeRotationY } from '@features/flora/logic/treeInstance';

/**
 * How sticks and stones lie on the land. The generator says roughly where they are, to the metre; here each is laid on
 * the ground that is really under it: a stick on the highest points along its own length, clear of the trunk it fell
 * from. Asked again when the ground is dug or raised. Only height, tilt and (for sticks) a push away from a trunk
 * change: never the order or number, which saves of what was picked up count on. Pure.
 */
export const LYING_STRIDE = 8; // x, y, z, normal, variant, seed

const COLUMN = TOTAL_SIZE_XZ, LAYER = TOTAL_SIZE_XZ * TOTAL_SIZE_Y;
/** Taken things are parked far down. */
const TAKEN = -9000;
/** With no ground left under it at all (the edge of an island dug away) a thing is gone. */
const GONE = -10000;

/** The surface (air over earth) nearest to height `y` at a place in the chunk, `up` above it at most; when there is none near, the first one below, or with `filled` (earth may have been put over it) the first above, if it is buried. */
export function groundUnder(density: Float32Array, x: number, y: number, z: number, filled = false): number | null {
  const up = 1.6;
  const last = TOTAL_SIZE_XZ - 1.001;
  const gx = Math.min(last, Math.max(0, x + PAD)), gz = Math.min(last, Math.max(0, z + PAD));
  const i = Math.floor(gx), k = Math.floor(gz), u = gx - i, v = gz - k, at = i + k * LAYER;
  const full = (j: number): number => {
    const o = at + j * COLUMN;
    return (density[o] * (1 - u) + density[o + 1] * u) * (1 - v) + (density[o + LAYER] * (1 - u) + density[o + LAYER + 1] * u) * v;
  };
  const level = y - MESH_Y_OFFSET + PAD;
  let best: number | null = null, above = full(Math.min(TOTAL_SIZE_Y - 1, Math.ceil(level + up)));
  for (let j = Math.min(TOTAL_SIZE_Y - 1, Math.ceil(level + up)) - 1; j >= 1; j--) {
    const here = full(j);
    if (here > ISO_LEVEL && above <= ISO_LEVEL) {
      const found = j + (here - ISO_LEVEL) / (here - above);
      if (best === null || Math.abs(found - level) < Math.abs(best - level)) best = found;
    }
    above = here;
    if (best !== null && level - j > Math.abs(best - level) + 1) break;
  }
  // Buried by a filled pit: up to the first air. Looked for downwards, it fell through to a cave far below. Never for new
  // land: there a cave's stone may start inside the wall, and came out on the grass above.
  if (filled && (best === null || Math.abs(best - level) > up)) {
    const eye = Math.min(TOTAL_SIZE_Y - 2, Math.max(0, level + 0.3)), low = Math.floor(eye);
    if (full(low) * (1 - eye + low) + full(low + 1) * (eye - low) > ISO_LEVEL) {
      best = null;
      for (let j = low; j < TOTAL_SIZE_Y - 1 && best === null; j++) {
        const here = full(j), next = full(j + 1);
        if (here > ISO_LEVEL && next <= ISO_LEVEL) best = j + (here - ISO_LEVEL) / (here - next);
      }
    }
  }
  return best === null ? null : best - PAD + MESH_Y_OFFSET;
}

const fract = (v: number): number => v - Math.floor(v);
/** Half the length a stick is drawn with (STICK_SHADER). */
const halfLength = (seed: number): number => 0.4 + fract(seed * 43.1) * 0.2;

/** Which way a stick lies along the ground, seen from above: `groundFrame` and `turnY` of the item shaders. */
export function stickWay(nx: number, ny: number, nz: number, seed: number): [number, number] {
  const a = fract(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) * 6.28318, s = Math.sin(a), c = Math.cos(a);
  // tangent = helper x up, side = tangent x up; the stick is c * side - s * tangent.
  let tx: number, ty: number, tz: number;
  if (Math.abs(ny) > 0.999) { tx = -ny; ty = nx; tz = 0; } else { tx = nz; ty = 0; tz = -nx; }
  const l = Math.hypot(tx, ty, tz) || 1;
  tx /= l; ty /= l; tz /= l;
  const x = c * (ty * nz - tz * ny) - s * tx, z = c * (tx * ny - ty * nx) - s * tz, flat = Math.hypot(x, z) || 1;
  return [x / flat, z / flat];
}

interface Slope { y: number; gx: number; gz: number }
/** Mean height and slope of the ground within `r`. A step in it (a hole, a wall) is left out. */
function slopeAt(density: Float32Array, x: number, y: number, z: number, r: number, filled: boolean): Slope | null {
  const mid = groundUnder(density, x, y, z, filled);
  if (mid === null) return null;
  const rise = (dx: number, dz: number): number => {
    const a = groundUnder(density, x + dx, mid, z + dz), b = groundUnder(density, x - dx, mid, z - dz);
    const up = a !== null && Math.abs(a - mid) < r * 2.5 ? a - mid : null, down = b !== null && Math.abs(b - mid) < r * 2.5 ? mid - b : null;
    return up !== null && down !== null ? (up + down) / 2 : up ?? down ?? 0;
  };
  return { y: mid, gx: rise(r, 0) / r, gz: rise(0, r) / r };
}

const STEPS = 4;
function layStick(density: Float32Array, row: Float32Array, filled = false): void {
  const s = slopeAt(density, row[0], row[1], row[2], 0.35, filled);
  if (!s) { row[1] = GONE; return; }
  let { gx, gz } = s;
  const upright = (): [number, number, number] => { const l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
  const half = halfLength(row[7]);
  // Tilting it turns it a little too: twice is enough.
  let y = s.y;
  for (let pass = 0; pass < 2; pass++) {
    const n = upright(), [ax, az] = stickWay(n[0], n[1], n[2], row[7]), along = gx * ax + gz * az, reach = half / Math.hypot(1, along);
    const highs: [number, number][] = [];
    for (let i = -STEPS; i <= STEPS; i++) {
      const d = (i / STEPS) * reach, h = groundUnder(density, row[0] + ax * d, s.y + along * d, row[2] + az * d);
      // Over a hole it bridges; against a wall it does not climb.
      if (h !== null && h - s.y < half * 1.5) highs.push([d, h]);
    }
    // What a straight thing rests on: of all lines over two points, on either side of its middle, the highest there.
    y = -Infinity;
    let tilt = along;
    for (const [d, h] of highs) for (const [e, g] of highs) {
      if (d > 0 || e < 0 || (d === e && d !== 0)) continue;
      const m = d === e ? h : h + ((g - h) * -d) / (e - d);
      if (m > y + 1e-6) { y = m; tilt = d === e ? along : (g - h) / (e - d); }
    }
    if (y === -Infinity) return;
    gx += (tilt - along) * ax; gz += (tilt - along) * az;
  }
  const n = upright();
  row[1] = y; row[3] = n[0]; row[4] = n[1]; row[5] = n[2];
}

function layStone(density: Float32Array, row: Float32Array, filled = false): void {
  const s = slopeAt(density, row[0], row[1], row[2], 0.18, filled);
  if (!s) { row[1] = GONE; return; }
  const l = Math.hypot(s.gx, 1, s.gz);
  row[1] = s.y; row[3] = -s.gx / l; row[4] = 1 / l; row[5] = -s.gz / l;
}

/** Sticks fell beside the trunk, not into it: pushed out until no part of them is in the foot of a tree. */
function clearOfTrunks(row: Float32Array, trees: Float32Array): void {
  const half = halfLength(row[7]) * 0.9;
  for (let pass = 0; pass < 3; pass++) {
    const [ax, az] = stickWay(row[3], row[4], row[5], row[7]);
    let moved = false;
    for (let t = 0; t < trees.length; t += TREE_STRIDE) {
      const dx = row[0] - trees[t], dz = row[2] - trees[t + 2];
      if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
      const scale = trees[t + 4], foot = speciesFoot(trees[t + 3]), turn = treeRotationY(trees[t], trees[t + 2]);
      // The point of the stick nearest to the trunk's middle, and how far the foot reaches that way.
      const d = Math.max(-half, Math.min(half, -(dx * ax + dz * az))), px = dx + ax * d, pz = dz + az * d, far = Math.hypot(px, pz);
      const c = Math.cos(turn), s = Math.sin(turn), room = footRadius(foot, Math.atan2(s * px + c * pz, c * px - s * pz), 0.12) * scale + 0.08;
      if (far >= room) continue;
      const out = Math.hypot(dx, dz) || 1, push = Math.min(1.5, room - far + 0.05);
      const x = row[0] + (dx / out) * push, z = row[2] + (dz / out) * push;
      // Never off the land this chunk knows.
      if (x < -PAD + 1 || z < -PAD + 1 || x > CHUNK_SIZE_XZ + PAD - 1 || z > CHUNK_SIZE_XZ + PAD - 1) continue;
      row[0] = x; row[2] = z;
      moved = true;
    }
    if (!moved) return;
  }
}

/** Lays all sticks of a new chunk down, in place. */
export function laySticks(density: Float32Array, sticks: Float32Array, trees: Float32Array): void {
  for (let i = 0; i < sticks.length; i += LYING_STRIDE) {
    const row = sticks.subarray(i, i + LYING_STRIDE);
    if (row[1] < TAKEN) continue;
    clearOfTrunks(row, trees);
    layStick(density, row);
  }
}

/** The same for stones. */
export function layStones(density: Float32Array, stones: Float32Array): void {
  for (let i = 0; i < stones.length; i += LYING_STRIDE) if (stones[i + 1] > TAKEN) layStone(density, stones.subarray(i, i + LYING_STRIDE));
}

/** After a dig: what lies where the ground is another now comes to lie on it. Null when nothing moved. */
export function laidAgain(density: Float32Array, rows: Float32Array, kind: 'stick' | 'stone'): Float32Array | null {
  const lay = kind === 'stick' ? layStick : layStone;
  let next: Float32Array | null = null;
  for (let i = 0; i < rows.length; i += LYING_STRIDE) {
    if (rows[i + 1] < TAKEN) continue;
    const row = rows.slice(i, i + LYING_STRIDE);
    lay(density, row, true);
    if (Math.abs(row[1] - rows[i + 1]) < 0.02) continue;
    (next ??= rows.slice()).set(row, i);
  }
  return next;
}

/** What draws the sticks and finds them, from where they lie. */
export const buildStickData = (stickPositions: Float32Array, cx: number, cz: number) => {
    const packedHotspots: number[] = [];
    const drySticks: number[] = [];
    const jungleSticks: number[] = [];

    for (let i = 0; i < stickPositions.length; i += 8) {
        if (stickPositions[i + 1] < -9999) continue;
        const wx = stickPositions[i] + cx * CHUNK_SIZE_XZ;
        const wz = stickPositions[i + 2] + cz * CHUNK_SIZE_XZ;
        packedHotspots.push(wx, wz);

        const variant = stickPositions[i + 6];
        const target = variant === 0 ? drySticks : jungleSticks;
        target.push(
            stickPositions[i + 0], stickPositions[i + 1], stickPositions[i + 2],
            stickPositions[i + 3], stickPositions[i + 4], stickPositions[i + 5],
            stickPositions[i + 7] // seed
        );
    }

    return {
        stickHotspots: new Float32Array(packedHotspots),
        drySticks: new Float32Array(drySticks),
        jungleSticks: new Float32Array(jungleSticks)
    };
};

/** The same for stones. */
export const buildRockData = (rockPositions: Float32Array, cx: number, cz: number) => {
    const packedHotspots: number[] = [];
    const rockBuckets: Record<number, number[]> = {};

    for (let i = 0; i < rockPositions.length; i += 8) {
        if (rockPositions[i + 1] < -9999) continue;
        const wx = rockPositions[i] + cx * CHUNK_SIZE_XZ;
        const wz = rockPositions[i + 2] + cz * CHUNK_SIZE_XZ;
        packedHotspots.push(wx, wz);

        const variant = rockPositions[i + 6];
        if (!rockBuckets[variant]) rockBuckets[variant] = [];
        rockBuckets[variant].push(
            rockPositions[i + 0], rockPositions[i + 1], rockPositions[i + 2],
            rockPositions[i + 3], rockPositions[i + 4], rockPositions[i + 5],
            rockPositions[i + 7] // seed
        );
    }

    const rockDataBuckets: Record<number, Float32Array> = {};
    const rockBuffers: ArrayBuffer[] = [];
    for (const [rKey, points] of Object.entries(rockBuckets)) {
        const f32 = new Float32Array(points);
        rockDataBuckets[parseInt(rKey)] = f32;
        rockBuffers.push(f32.buffer);
    }

    return {
        rockHotspots: new Float32Array(packedHotspots),
        rockDataBuckets,
        rockBuffers
    };
};

interface Lying { cx: number; cz: number; density: Float32Array; stickPositions?: Float32Array; rockPositions?: Float32Array }
/** What a dig changes about the things lying in a chunk: nothing (null), or the parts of the chunk that are other now. */
export function lyingAfterDig({ cx, cz, density, stickPositions, rockPositions }: Lying) {
  const sticks = stickPositions && laidAgain(density, stickPositions, 'stick'), stones = rockPositions && laidAgain(density, rockPositions, 'stone');
  if (!sticks && !stones) return null;
  const s = sticks && buildStickData(sticks, cx, cz), r = stones && buildRockData(stones, cx, cz);
  return {
    ...(s && { stickPositions: sticks, drySticks: s.drySticks, jungleSticks: s.jungleSticks, stickHotspots: s.stickHotspots }),
    ...(r && { rockPositions: stones, rockDataBuckets: r.rockDataBuckets, rockHotspots: r.rockHotspots }),
  };
}
