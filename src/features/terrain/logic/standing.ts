import * as THREE from 'three';
import { CHUNK_SIZE_XZ } from '@/constants';
import { SHADOW_LAYER } from '@core/render/crowd';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';

/**
 * How far the loaded land has taken the place of the far land (`FarLand.tsx`), everywhere: 1 near the
 * player, 0 past `EDGE.to`, and in between both stand in the picture at once, each in the grains the
 * other leaves out. A chunk that comes late, or has to leave while it can still be seen, goes over in
 * `EDGE.seconds`. Everything of a chunk and everything of the far land asks the same function
 * (`standsHere`), or there would be two of a thing, or none.
 */
export const EDGE = {
  /** Metres from the player, along x or z, whichever is more. What is loaded reaches 96 m wherever one stands in a chunk, while as much is loaded on both sides. */
  from: 72, to: 92,
  seconds: 0.9,
  /** So much further (m) the way the player is going, where one more row of chunks is loaded, so much nearer behind them, where one less is (only 64 m of it are sure), and how fast that turns with them (m/s). */
  ahead: 32, behind: -28, turn: 14,
} as const;
/** Chunks along the map; it wraps. Well over the seven that are loaded: on a turn rows leave on one side while others come on the other, and none may lie on another's place. */
const SIZE = 16;

export const STANDS_GLSL = /* glsl */ `
#ifndef STANDS
#define STANDS
  ${AIR_BLOCK_GLSL}
  uniform highp sampler2D uStands;
  // x: how far this chunk has come, y: 1 where the far land does not take over (islands in the sky, and land the player changed), zw: how much further the edge lies on its side.
  float standsHere(vec2 xz) {
    vec4 c = texelFetch(uStands, ivec2(floor(xz / ${CHUNK_SIZE_XZ}.0)) & ivec2(${SIZE - 1}), 0);
    vec2 off = abs(xz - airEye.xz) - c.zw;
    return c.x * max(c.y, 1.0 - smoothstep(${EDGE.from}.0, ${EDGE.to}.0, max(off.x, off.y)));
  }
  // The grain of this pixel, another one every frame: the picture that is built up over time makes an even mix of it.
  float standsGrain(vec2 px) {
    vec3 p = fract(vec3(floor(px), mod(airSky.w, 32.0) * 7.0 + 3.0) * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
#endif
`;

const near = (c: number, p: number) => Math.max(c * CHUNK_SIZE_XZ - p, p - (c + 1) * CHUNK_SIZE_XZ, 0);

/**
 * The way one walks, as the loaded land leans: turned half towards the last stretch (dx, dz). It is left as long as it
 * comes out, so whoever turns round has as much before them as behind at the next border, and the row ahead at the one after.
 * False, and nothing done, while the stretch is too short to say where anyone is going.
 */
export const leanTo = (way: THREE.Vector3, dx: number, dz: number): boolean => {
  const far = Math.hypot(dx, dz);
  if (far < CHUNK_SIZE_XZ / 2) return false;
  way.x += (dx / far - way.x) * 0.5; way.z += (dz / far - way.z) * 0.5;
  return true;
};

interface Piece {
  cx: number; cz: number; come: number; leaving: boolean;
  /** What is drawn of it, and the two materials of its ground: whole, and with the edge in it. */
  ground: THREE.Mesh | null; water: THREE.Object3D | null; whole: THREE.Material | null; edge: THREE.Material | null;
}

export class Standing {
  private readonly data = new Float32Array(SIZE * SIZE * 4);
  readonly texture = new THREE.DataTexture(this.data, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType);
  private readonly before = new Float32Array(SIZE * SIZE * 4);
  private readonly pieces = new Map<string, Piece>();
  private readonly owners = new Map<number, string>();
  /** How far those had come that were put down this frame, to be taken up again at once (new ground after a blow). */
  private readonly downs = new Map<string, number>();
  private x = 0;
  private z = 0;
  /** No far land takes over (islands in the sky): then only coming and leaving are drawn out. */
  private endless = false;
  /** Nearer than this (metres, level) all the land is there, and nothing of the far land is needed. */
  whole = 0;

  constructor() {
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
  }

  private static slot(cx: number, cz: number): number { return (((cz % SIZE) + SIZE) % SIZE) * SIZE + (((cx % SIZE) + SIZE) % SIZE); }

  /** How much further the edge lies east, west, south and north. */
  private readonly more = [0, 0, 0, 0];
  private moreX(cx: number): number { return this.more[(cx + 0.5) * CHUNK_SIZE_XZ >= this.x ? 0 : 1]; }
  private moreZ(cz: number): number { return this.more[(cz + 0.5) * CHUNK_SIZE_XZ >= this.z ? 2 : 3]; }

  /** Metres to the nearest of a chunk, along x or z. */
  private away(cx: number, cz: number): number { return Math.max(near(cx, this.x), near(cz, this.z)); }
  /** To the nearest and the farthest of it, as the edge counts them. */
  private span(cx: number, cz: number): [number, number] {
    const far = (c: number, p: number) => Math.max(Math.abs(c * CHUNK_SIZE_XZ - p), Math.abs((c + 1) * CHUNK_SIZE_XZ - p));
    const mx = this.moreX(cx), mz = this.moreZ(cz);
    return [Math.max(near(cx, this.x) - mx, near(cz, this.z) - mz), Math.max(far(cx, this.x) - mx, far(cz, this.z) - mz)];
  }

  /**
   * Is this land as the seed made it? The far land knows only that: a felled wood would stand again, and dug ground
   * close, as soon as one is the edge's distance away. What the player changed stays in the picture as long as it is loaded.
   */
  changed: (key: string) => boolean = () => false;

  /** Metres past which nothing that stands on a chunk is seen any more: five chunks is the most that is ever loaded one way. */
  get reach() { return this.endless ? Infinity : 5 * CHUNK_SIZE_XZ * Math.SQRT2 + 8; }

  hasFarLand(has: boolean): void { this.endless = !has; }

  /** The chunk is there to be drawn. Call what it returns when it is not any more. */
  come(key: string, cx: number, cz: number, shown: Partial<Pick<Piece, 'ground' | 'water' | 'whole' | 'edge'>> = {}): () => void {
    const piece: Piece = { cx, cz, come: this.pieces.get(key)?.come ?? this.downs.get(key) ?? 0, leaving: false, ground: null, water: null, whole: null, edge: null, ...shown };
    this.pieces.set(key, piece);
    this.owners.set(Standing.slot(cx, cz), key);
    return () => { if (this.pieces.get(key) === piece) { this.downs.set(key, piece.come); this.pieces.delete(key); if (this.owners.get(Standing.slot(cx, cz)) === key) this.owners.delete(Standing.slot(cx, cz)); } };
  }

  /** Asks a chunk to go. True once nobody can see it any more, and it may be taken away. */
  leave(key: string): boolean {
    const p = this.pieces.get(key);
    if (!p) return true;
    p.leaving = true;
    return p.come <= 0 || this.owners.get(Standing.slot(p.cx, p.cz)) !== key || (!this.endless && !this.changed(key) && this.span(p.cx, p.cz)[0] >= EDGE.to);
  }
  stay(key: string): void { const p = this.pieces.get(key); if (p) p.leaving = false; }

  /** Once a frame, after the player has moved. `ahead`: on which sides one more row of chunks is loaded (-1, 0, 1 along x and z). */
  step(eye: { x: number; z: number }, delta: number, ahead = { x: 0, z: 0 }): void {
    this.x = eye.x; this.z = eye.z;
    this.downs.clear();
    const turn = EDGE.turn * Math.min(delta, 0.1);
    [ahead.x, -ahead.x, ahead.z, -ahead.z].forEach((way, i) => {
      const aim = way > 0 ? EDGE.ahead : way < 0 ? EDGE.behind : 0;
      this.more[i] += THREE.MathUtils.clamp(aim - this.more[i], -turn, turn);
    });
    const d = Math.min(delta, 0.1) / EDGE.seconds, { data, before } = this;
    before.set(data);
    data.fill(0);
    for (const [key, p] of this.pieces) {
      p.come = THREE.MathUtils.clamp(p.come + (p.leaving ? -d : d), 0, 1);
      const slot = Standing.slot(p.cx, p.cz), ours = this.owners.get(slot) === key, endless = this.endless || this.changed(key);
      if (ours) { this.data[slot * 4] = p.come * p.come * (3 - 2 * p.come); this.data[slot * 4 + 1] = endless ? 1 : 0; this.data[slot * 4 + 2] = this.moreX(p.cx); this.data[slot * 4 + 3] = this.moreZ(p.cz); }
      const [from, to] = this.span(p.cx, p.cz), seen = ours && p.come > 0 && (endless || from < EDGE.to);
      // Past the edge it is there for the sun alone, whose shadows reach further than that.
      for (const o of [p.ground, p.water]) o?.layers.set(seen ? 0 : SHADOW_LAYER);
      if (p.ground && p.whole && p.edge) p.ground.material = seen && p.come >= 1 && (endless || to <= EDGE.from) ? p.whole : p.edge;
    }
    for (let i = 0; i < data.length; i++) if (before[i] !== data[i]) { this.texture.needsUpdate = true; break; }
    // A chunk that comes late is still the far land's, however near it is.
    this.whole = EDGE.from + Math.min(0, ...this.more);
    const cx = Math.floor(eye.x / CHUNK_SIZE_XZ), cz = Math.floor(eye.z / CHUNK_SIZE_XZ);
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
      if (data[Standing.slot(cx + i, cz + j) * 4] < 1) this.whole = Math.min(this.whole, this.away(cx + i, cz + j));
    }
  }

  /** As the shaders see it. */
  at(x: number, z: number): number {
    const s = Standing.slot(Math.floor(x / CHUNK_SIZE_XZ), Math.floor(z / CHUNK_SIZE_XZ)) * 4;
    return this.data[s] * (this.data[s + 1] || 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x - this.x) - this.data[s + 2], Math.abs(z - this.z) - this.data[s + 3]), EDGE.from, EDGE.to));
  }
}

export const standing = new Standing();
export const uStands = { value: standing.texture };
// In the built game too: the release checks ask it.
(globalThis as unknown as { __standing?: Standing }).__standing = standing;
