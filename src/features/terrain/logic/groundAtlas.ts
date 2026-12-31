import * as THREE from 'three';
import { BARREN } from './biomeIds';
import { healedLand } from './healedLand';

/**
 * One map of the ground around the player, 1 m per texel, wrapping around like
 * a tile (world position modulo ATLAS_SIZE). Chunks write their 32x32 piece when
 * they appear or change; grass and plants anywhere can then be drawn from it in
 * world space, without knowing about chunks.
 *
 * Texel: surface height (NO_GROUND = none), grass cover 0..1, biome id plus
 * whether it is baked, whose it is and how much life came back to it, baked daylight 0..1.
 *
 * The map is smaller than what stands around the player plus what may ask about
 * it, so a reader near one edge can land on ground from the opposite side (grass
 * hung in the air at that ground's height). Each texel therefore says which
 * repeat of the map it was written for (`repeatOf`); read through `groundTexel`
 * or `at`, which answer "no ground" for a stranger's.
 */
export const ATLAS_SIZE = 256;
export const NO_GROUND = -999;
const CHUNK = 32;

export interface GroundSource {
  height: Float32Array;
  /** 255 grass, 0 none, between: the drained ground of a Root Hollow, which can heal (`healedLand`); odd = dug or poured since. */
  cover: Uint8Array;
  biome: Uint8Array;
  /** 1 where the column is open ground, 0 over a cave mouth. */
  open: Uint8Array;
  lightGrid?: Uint8Array;
}

/** Room for biome ids below the repeat number. */
const IDS = 32;
/** Added to the biome number where drained ground lies baked and cracked: low cover alone also means rock, sand or no ground known. */
const BAKED = 16;
/** Drained by a hollow, and not dug up since. */
const isBaked = (cover: number): boolean => cover > 0 && cover < 255 && cover % 2 === 0;
/** Life is kept behind the point of the biome number, 0 .. LIFE. */
const LIFE = 0.75;
/** Which repeat of the map a place lies in: neighbours differ along x and z. */
const repeatOf = (x: number, z: number): number => ((Math.floor(x) & ATLAS_SIZE) ? 1 : 0) + ((Math.floor(z) & ATLAS_SIZE) ? 2 : 0);

export class GroundAtlas {
  readonly data = new Float32Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  readonly texture: THREE.DataTexture;
  private readonly owners = new Map<number, string>();
  /** Every chunk now standing, so a slot can go back to one that is still there. */
  private readonly standing = new Map<string, { cx: number; cz: number; src: GroundSource; drained: boolean; /** Laid down as it will stay, until another hollow wakes. */ settled: boolean }>();
  /** Grows with every change, so consumers can refresh cached placement. */
  version = 0;
  /** `version` when each piece of the map last changed. */
  private readonly changed = new Uint32Array((ATLAS_SIZE / CHUNK) ** 2);

  /** Changes when the ground anywhere in this rectangle does (metres). */
  stamp(x0: number, z0: number, x1: number, z1: number): number {
    let latest = 0;
    for (let cz = Math.floor(z0 / CHUNK); cz <= Math.floor(z1 / CHUNK); cz++) for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) latest = Math.max(latest, this.changed[GroundAtlas.slot(cx, cz)]);
    return latest;
  }

  constructor() {
    for (let i = 0; i < this.data.length; i += 4) this.data[i] = NO_GROUND;
    this.texture = new THREE.DataTexture(this.data, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.needsUpdate = true;
  }

  private static slot(cx: number, cz: number): number {
    const n = ATLAS_SIZE / CHUNK;
    return (((cz % n) + n) % n) * n + (((cx % n) + n) % n);
  }

  static index(x: number, z: number): number {
    const m = ATLAS_SIZE - 1;
    return ((Math.floor(z) & m) * ATLAS_SIZE + (Math.floor(x) & m)) * 4;
  }

  /** Index of the texel for a place, or -1 when no ground of that place is there. */
  at(x: number, z: number): number {
    const o = GroundAtlas.index(x, z);
    return this.data[o] !== NO_GROUND && Math.floor(this.data[o + 2] / IDS) === repeatOf(x, z) ? o : -1;
  }

  /** Whether what is written here is surely this place's own: just after a jump, ground 512 m away can still pass for it (`at`). */
  owns(x: number, z: number): boolean {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    return this.owners.get(GroundAtlas.slot(cx, cz)) === `${cx},${cz}`;
  }

  /** Whether the ground here is earth or turf, the drained kind round a hollow too, and not sand or rock. */
  earth(x: number, z: number): boolean {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), src = this.standing.get(`${cx},${cz}`)?.src;
    return !!src && src.cover[Math.floor(x) - cx * CHUNK + (Math.floor(z) - cz * CHUNK) * CHUNK] > 0;
  }

  /** How much grass stands here (0..1), without steps between texels. */
  grass(x: number, z: number): number {
    const u = x - 0.5, v = z - 0.5, fx = u - Math.floor(u), fz = v - Math.floor(v);
    const one = (i: number, k: number) => { const o = this.at(u + i, v + k); return o < 0 ? 0 : this.data[o + 1]; };
    return (one(0, 0) * (1 - fx) + one(1, 0) * fx) * (1 - fz) + (one(0, 1) * (1 - fx) + one(1, 1) * fx) * fz;
  }

  /** Biome of a texel (`at`), and how much life came back to it. */
  biome(o: number): number { return Math.floor(this.data[o + 2]) % BAKED; }
  baked(o: number): boolean { return Math.floor(this.data[o + 2]) % IDS >= BAKED; }
  life(o: number): number { return (this.data[o + 2] % 1) / LIFE; }

  /** Lets woken hollows' life spread over the ground here. `all`: also where it had stopped spreading. `tell`: plants look again. */
  heal(all: boolean, tell: boolean, now = Date.now()): void {
    let any = false;
    for (const piece of this.standing.values()) {
      const { cx, cz, src, drained } = piece;
      if (!drained || (piece.settled && !all) || this.owners.get(GroundAtlas.slot(cx, cz)) !== `${cx},${cz}`) continue;
      // Asked of the piece, not of the clock: the end may come while nobody is looking (a hidden tab, a sleeping laptop).
      piece.settled = !healedLand.touches(cx * CHUNK, cz * CHUNK, CHUNK, now).spreading;
      this.lay(cx, cz, src, now);
      any = true;
      if (tell || piece.settled) this.changed[GroundAtlas.slot(cx, cz)] = ++this.version;
    }
    if (any) this.texture.needsUpdate = true;
  }

  write(cx: number, cz: number, src: GroundSource): void {
    this.standing.set(`${cx},${cz}`, { cx, cz, src, drained: src.cover.some((c) => c > 0 && c < 255), settled: false });
    this.owners.set(GroundAtlas.slot(cx, cz), `${cx},${cz}`);
    this.lay(cx, cz, src);
    this.texture.needsUpdate = true;
    this.changed[GroundAtlas.slot(cx, cz)] = ++this.version;
  }

  private lay(cx: number, cz: number, src: GroundSource, now = Date.now()): void {
    const repeat = repeatOf(cx * CHUNK, cz * CHUNK), healing = healedLand.touches(cx * CHUNK, cz * CHUNK, CHUNK, now).any;
    for (let z = 0; z < CHUNK; z++) {
      for (let x = 0; x < CHUNK; x++) {
        const i = x + z * CHUNK;
        const o = GroundAtlas.index(cx * CHUNK + x, cz * CHUNK + z);
        const h = src.height[i];
        const biome = src.biome[i];
        const grows = h > 5 && (src.cover[i] === 255 || !BARREN.has(biome));
        this.data[o] = h > -900 ? h : NO_GROUND;
        // A woken hollow greens its ground whatever the land around it: an oasis in the desert, a green place in the snow.
        const drained = src.cover[i] > 0 && src.cover[i] < 255, life = drained && healing && h > 5 ? healedLand.at(cx * CHUNK + x + 0.5, cz * CHUNK + z + 0.5, now) : 0;
        this.data[o + 1] = Math.max(grows ? Math.max(0, src.cover[i] - 1) / 254 : 0, life);
        this.data[o + 2] = biome + (h > 5 && isBaked(src.cover[i]) ? BAKED : 0) + IDS * repeat + life * LIFE;
        this.data[o + 3] = src.lightGrid ? sampleLight(src.lightGrid, x, h, z) : 1;
      }
    }
  }

  clear(cx: number, cz: number): void {
    const slot = GroundAtlas.slot(cx, cz);
    this.standing.delete(`${cx},${cz}`);
    if (this.owners.get(slot) !== `${cx},${cz}`) return; // another chunk has taken the place
    // After a long jump the old place's chunks can write last and leave last:
    // give the slot back to the chunk that stands there now.
    for (const other of this.standing.values()) {
      if (GroundAtlas.slot(other.cx, other.cz) === slot) { this.write(other.cx, other.cz, other.src); return; }
    }
    this.owners.delete(slot);
    for (let z = 0; z < CHUNK; z++) {
      for (let x = 0; x < CHUNK; x++) {
        const o = GroundAtlas.index(cx * CHUNK + x, cz * CHUNK + z);
        this.data[o] = NO_GROUND;
        this.data[o + 1] = 0;
      }
    }
    this.texture.needsUpdate = true;
    this.changed[GroundAtlas.slot(cx, cz)] = ++this.version;
  }
}

/** Mean of the baked light just above the surface (light grid: 8x32x8 cells of 4 voxels, RGBA). */
function sampleLight(grid: Uint8Array, x: number, h: number, z: number): number {
  const gx = Math.min(7, x >> 2);
  const gz = Math.min(7, z >> 2);
  const gy = Math.max(0, Math.min(31, Math.floor((h + 35) / 4) + 1));
  const i = (gx + gy * 8 + gz * 8 * 32) * 4;
  return Math.min(1, (grid[i] + grid[i + 1] + grid[i + 2]) / (3 * 255));
}

export const groundAtlas = new GroundAtlas();
if (typeof window !== 'undefined') (window as unknown as { __groundAtlas?: GroundAtlas }).__groundAtlas = groundAtlas;

/** Smooth ground lookups in a vertex shader. */
export const GROUND_ATLAS_GLSL = /* glsl */ `
  uniform highp sampler2D uGround;
  vec4 groundTexel(ivec2 p) {
    vec4 g = texelFetch(uGround, p & ivec2(${ATLAS_SIZE - 1}), 0);
    float repeat = float((p.x & ${ATLAS_SIZE}) / ${ATLAS_SIZE} + (p.y & ${ATLAS_SIZE}) / ${ATLAS_SIZE / 2});
    float written = floor(g.z / ${IDS}.0);
    float ours = 1.0 - step(0.5, abs(written - repeat));
    return vec4(mix(${NO_GROUND}.0, g.x, ours), g.y * ours, mod(floor(g.z), ${BAKED}.0), g.w);
  }
  // Life come back to drained ground, 0..1 (one texel; lifeAt blends four). Ask only where groundTexel has ground.
  float groundLife(ivec2 p) { return fract(texelFetch(uGround, p & ivec2(${ATLAS_SIZE - 1}), 0).z) / ${LIFE}; }
  float lifeAt(vec2 xz) {
    vec2 c = xz - 0.5;
    ivec2 i = ivec2(floor(c));
    vec2 f = c - vec2(i);
    return mix(mix(groundLife(i), groundLife(i + ivec2(1, 0)), f.x), mix(groundLife(i + ivec2(0, 1)), groundLife(i + ivec2(1, 1)), f.x), f.y);
  }
  // x: grass cover, y: how surely this is baked ground round a hollow (0 where another's ground is written). Blended.
  vec2 bakedTexel(ivec2 p) {
    float z = texelFetch(uGround, p & ivec2(${ATLAS_SIZE - 1}), 0).z;
    vec4 g = groundTexel(p);
    return vec2(g.y, step(-900.0, g.x) * step(${BAKED - 0.5}, mod(floor(z), ${IDS}.0)));
  }
  vec2 bakedAt(vec2 xz) {
    vec2 c = xz - 0.5;
    ivec2 i = ivec2(floor(c));
    vec2 f = c - vec2(i);
    return mix(mix(bakedTexel(i), bakedTexel(i + ivec2(1, 0)), f.x), mix(bakedTexel(i + ivec2(0, 1)), bakedTexel(i + ivec2(1, 1)), f.x), f.y);
  }
  // xyz: height, cover, light (blended); w: 0 when any corner has no ground.
  // biome: that of one corner, picked by pick (0..1), for ragged borders.
  vec4 groundAt(vec2 xz, vec2 pick, out vec3 normal, out float biome) {
    ivec2 i = ivec2(floor(xz));
    vec2 f = xz - vec2(i);
    vec4 a = groundTexel(i), b = groundTexel(i + ivec2(1, 0)), c = groundTexel(i + ivec2(0, 1)), d = groundTexel(i + ivec2(1, 1));
    float ok = step(-900.0, min(min(a.x, b.x), min(c.x, d.x)));
    float dx = mix(b.x - a.x, d.x - c.x, f.y), dz = mix(c.x - a.x, d.x - b.x, f.x);
    normal = normalize(vec3(-dx, 1.0, -dz));
    biome = pick.x < f.x ? (pick.y < f.y ? d.z : b.z) : (pick.y < f.y ? c.z : a.z);
    vec4 m = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    return vec4(m.x, m.y, m.w, ok);
  }
`;
