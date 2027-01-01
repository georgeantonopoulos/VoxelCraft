import * as THREE from 'three';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { burnUniform } from '@core/graphics/burns';
import { groundAtlas } from './groundAtlas';
import { getMeadowMap } from './meadowMap';
import { uStands } from './standing';
import { swardWear } from './swardWear';
import { woodShade } from './woodShade';
import { STEPS } from '../shaders/grassBlade';

/** What both ways of drawing the grass share: `GrassField.tsx` (every corner asks the rules) and `keptGrass.ts` (the graphics chip asks them once per blade). */

/** One of the three rings round the camera. */
export interface Ring {
  /** Patch edge (m); patches of this ring are used between `from` and `to` metres. */
  patch: number;
  from: number;
  to: number;
  /** Blades per square metre and blade width (m) at the near and far edge. */
  dense: [number, number];
  width: [number, number];
  /** Segments along a blade. */
  rows: number;
  maxPatches: number;
}

export const RINGS: Ring[] = [
  { patch: 2, from: 0, to: 15, dense: [900, 330], width: [0.0040, 0.0082], rows: 4, maxPatches: 260 },
  { patch: 4, from: 15, to: 42, dense: [330, 90], width: [0.0082, 0.022], rows: 2, maxPatches: 420 },
  { patch: 8, from: 42, to: 104, dense: [90, 22], width: [0.022, 0.066], rows: 1, maxPatches: 640 },
];

/** How thick the grass stands `d` metres away (blades to a square metre). */
export const denseAt = (ring: Ring, d: number): number => THREE.MathUtils.lerp(ring.dense[0], ring.dense[1], THREE.MathUtils.clamp((d - ring.from) / (ring.to - ring.from), 0, 1));
/** Blades of a square that may still stand in this distance step. Blades are ordered by rank, so fewer of them are an even, thinner sward. */
export const bladesIn = (ring: Ring, step: number, share: number): number => Math.ceil(THREE.MathUtils.lerp(ring.dense[0], ring.dense[1], step / STEPS) * ring.patch * ring.patch * share);

/** Blades at jittered-grid places, shuffled so any prefix is an even, thinner patch: place in the square 0..1, rank, a random number. */
export const bladesOf = (ring: Ring): Float32Array => {
  const blades = Math.round(ring.dense[0] * ring.patch * ring.patch), out = new Float32Array(blades * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // R2 sequence: every prefix covers the patch evenly.
  for (let b = 0; b < blades; b++) out.set([(0.5 + b * 0.7548776662 + rnd() * 0.02) % 1, (0.5 + b * 0.569840291 + rnd() * 0.02) % 1, (b + 0.5) / blades, rnd()], b * 4);
  return out;
};

/** The corners of `count` blades: x which edge (-1, 0, 1), y how far up, z which blade. */
export const bladeCorners = (ring: Ring, count: number): { position: Float32Array; index: Uint32Array } => {
  const per = ring.rows * 2 + 1, position = new Float32Array(count * per * 3), index = new Uint32Array(count * (ring.rows * 2 - 1) * 3);
  let v = 0, ix = 0;
  for (let b = 0; b < count; b++) {
    const first = v;
    for (let row = 0; row <= ring.rows; row++) for (const side of row === ring.rows ? [0] : [-1, 1]) position.set([side, row / ring.rows, b], v++ * 3);
    for (let row = 0; row < ring.rows - 1; row++) { const a = first + row * 2; index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], ix); ix += 6; }
    const a = first + (ring.rows - 1) * 2;
    index.set([a, a + 1, a + 2], ix);
    ix += 3;
  }
  return { position, index };
};

/** What the rules of a blade read. */
export const grassUniforms = (ring: Ring): Record<string, THREE.IUniform> => ({
  uStands,
  uGround: { value: groundAtlas.texture },
  uMeadowMap: { value: getMeadowMap() },
  uTime: sharedUniforms.uTime,
  uTimeLast: sharedUniforms.uTimeLast,
  uBurns: burnUniform,
  uWear: { value: swardWear.texture },
  uShade: { value: woodShade.texture },
  uRain: sharedUniforms.uRain,
  uPatch: { value: ring.patch },
  uRange: { value: new THREE.Vector2(ring.from, ring.to) },
  uDense: { value: new THREE.Vector2(1, ring.dense[1] / ring.dense[0]) },
  uWidth: { value: new THREE.Vector2(...ring.width) },
});

/** Only this share of the blades; what is left grows a little wider. */
export const thinTo = (ring: Ring, uniforms: Record<string, THREE.IUniform>, share: number): void => {
  const wide = Math.pow(share, -0.6);
  uniforms.uDense.value.set(share, share * ring.dense[1] / ring.dense[0]);
  uniforms.uWidth.value.set(ring.width[0] * wide, ring.width[1] * wide);
};

const patchTurn = (i: number, j: number) => Math.abs(Math.imul(i * 73856093 ^ j * 19349663, 0x5bd1e995) >>> 13) % 4;
const ball = new THREE.Sphere();

/** The squares of a ring that have grass and are in sight: distance step, corner, quarter turns, metres to its middle. */
export const squaresIn = (ring: Ring, cx: number, cz: number, sight: THREE.Frustum, take: (step: number, x: number, turn: number, z: number, away: number) => void): void => {
  const { patch, from, to } = ring, ground = groundAtlas.data, half = patch / 2;
  const i0 = Math.floor((cx - to) / patch), i1 = Math.floor((cx + to) / patch);
  const j0 = Math.floor((cz - to) / patch), j1 = Math.floor((cz + to) / patch);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      // Rings hand over per patch of the coarser grid, so no square is drawn twice or missed.
      const px = i * patch, pz = j * patch;
      if (!inRing(px + half, pz + half, cx, cz, from, to, patch)) continue;
      let lo = Infinity, hi = -Infinity, cover = 0;
      for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) {
        const o = groundAtlas.at(px + a * half, pz + b * half);
        if (o < 0) continue;
        const h = ground[o];
        if (h < lo) lo = h;
        if (h > hi) hi = h;
        cover += ground[o + 1];
      }
      if (cover <= 0) continue;
      ball.center.set(px + half, (lo + hi) / 2, pz + half);
      ball.radius = Math.hypot(half * 1.42, (hi - lo) / 2 + 1);
      if (!sight.intersectsSphere(ball)) continue;
      const away = Math.hypot(px + half - cx, pz + half - cz), nearest = away - half * 1.42;
      take(THREE.MathUtils.clamp(Math.floor(((nearest - from) / (to - from)) * STEPS), 0, STEPS - 1), px, patchTurn(i, j), pz, away);
    }
  }
};

/** Which ring a place belongs to, decided on an 8 m grid shared by all rings. */
function inRing(x: number, z: number, cx: number, cz: number, from: number, to: number, patch: number): boolean {
  // Squares are assigned by the centre of the coarser patch that borders each ring.
  const at = (size: number) => Math.hypot((Math.floor(x / size) + 0.5) * size - cx, (Math.floor(z / size) + 0.5) * size - cz);
  const inner = from > 0 ? at(patch) : Infinity;
  const outer = at(patch * 2);
  const farEdge = to > 100 ? at(patch) : outer;
  return inner >= from && farEdge < to;
}
