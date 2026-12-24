import * as THREE from 'three';

/**
 * What has happened to the grass around the player: where it was eaten short,
 * and where feet have trodden it down and which way it lies. Whoever eats or
 * walks writes here; grass, flowers and hungry animals read it. It mends by
 * itself: trodden grass rises within minutes, eaten grass grows back slower.
 *
 * A map of 256 m that wraps, like the ground atlas. A square belongs to the
 * place nearest the player (`follow`); when that changes, the square is wiped,
 * so nothing shows again 256 m away. Not saved: it has grown back by next time.
 */
export const WEAR = {
  /** Seconds from bare to full, and from flat to upright. */
  regrow: 720, rise: 150,
};

const METERS = 256, SIZE = 512, PER_M = SIZE / METERS, TILE_M = 16, TILES = METERS / TILE_M, TILE = TILE_M * PER_M;
const wrap = (v: number, n: number) => ((v % n) + n) % n;

export class SwardWear {
  private readonly eaten = new Float32Array(SIZE * SIZE);
  private readonly trodden = new Float32Array(SIZE * SIZE);
  /** Texels: eaten, trodden, and which way it lies (x, z around the middle). */
  private readonly bytes = new Uint8Array(SIZE * SIZE * 4);
  readonly texture = new THREE.DataTexture(this.bytes, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  /** The square of the world each square of the map stands for, and whether anything is worn in it. */
  private readonly owners = Array.from({ length: TILES * TILES }, () => ({ x: NaN, z: NaN, worn: false }));
  private middle = { x: NaN, z: NaN };
  private changed = false;
  private sinceMend = 0;
  private sinceShown = 0;

  constructor() {
    for (let i = 0; i < this.bytes.length; i += 4) this.bytes[i + 2] = this.bytes[i + 3] = 128;
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Keep the map around the player. */
  follow(x: number, z: number): void {
    const mx = Math.floor(x / TILE_M), mz = Math.floor(z / TILE_M);
    if (mx === this.middle.x && mz === this.middle.z) return;
    this.middle = { x: mx, z: mz };
    const nearest = (i: number, m: number) => m + wrap(i - m + TILES / 2, TILES) - TILES / 2;
    this.owners.forEach((o, i) => {
      const ox = nearest(i % TILES, mx), oz = nearest(Math.floor(i / TILES), mz);
      if (o.x === ox && o.z === oz) return;
      if (o.worn) this.wipe(i);
      o.x = ox; o.z = oz;
    });
  }

  /** Eat `much` (0..1) of the grass around a place. */
  graze(x: number, z: number, radius: number, much: number): void {
    this.brush(x, z, radius, (i, k) => { this.eaten[i] = Math.min(1, this.eaten[i] + much * k); });
  }

  /** Feet pass, heading (dx, dz): they tread it down, no flatter than `most`. */
  tread(x: number, z: number, dx: number, dz: number, radius: number, much: number, most: number): void {
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) return;
    this.brush(x, z, radius, (i, k) => {
      if (this.trodden[i] < most) this.trodden[i] = Math.min(most, this.trodden[i] + much * k);
      const turn = Math.min(1, k * 0.5);
      for (const [c, d] of [[2, dx / l], [3, dz / l]]) this.bytes[i * 4 + c] += (128 + 127 * d - this.bytes[i * 4 + c]) * turn;
    });
  }

  /** The state of the grass at a place, blended between texels as the shaders see it; `lx`, `lz`: which way it lies. */
  at(x: number, z: number): { eaten: number; trodden: number; lx: number; lz: number } {
    const u = x * PER_M - 0.5, v = z * PER_M - 0.5, tx = Math.floor(u), tz = Math.floor(v), fu = u - tx, fv = v - tz;
    const out = { eaten: 0, trodden: 0, lx: 0, lz: 0 };
    for (let k = 0; k < 4; k++) {
      const i = this.index(tx + (k & 1), tz + (k >> 1)), share = (k & 1 ? fu : 1 - fu) * (k >> 1 ? fv : 1 - fv);
      if (i < 0) continue;
      out.eaten += this.eaten[i] * share; out.trodden += this.trodden[i] * share;
      out.lx += (this.bytes[i * 4 + 2] - 128) / 127 * share; out.lz += (this.bytes[i * 4 + 3] - 128) / 127 * share;
    }
    return out;
  }

  /** Once a frame: grass mends, and the picture of it is refreshed when it changed. */
  update(dt: number): void {
    this.sinceMend += dt; this.sinceShown += dt;
    if (this.sinceMend >= 1) { this.mend(this.sinceMend); this.sinceMend = 0; }
    if (this.changed && this.sinceShown >= 0.1) { this.changed = false; this.sinceShown = 0; this.texture.needsUpdate = true; }
  }

  /** Another world: all grass is whole. */
  clear(): void {
    this.owners.forEach((o, i) => { if (o.worn) this.wipe(i); o.x = o.z = NaN; });
    this.middle = { x: NaN, z: NaN };
  }

  private mend(dt: number): void {
    this.owners.forEach((o, t) => {
      if (!o.worn) return;
      let left = false;
      this.each(t, (i) => {
        if (this.eaten[i] === 0 && this.trodden[i] === 0) return;
        this.eaten[i] = Math.max(0, this.eaten[i] - dt / WEAR.regrow);
        this.trodden[i] = Math.max(0, this.trodden[i] - dt / WEAR.rise);
        this.show(i);
        left ||= this.eaten[i] > 0 || this.trodden[i] > 0;
      });
      o.worn = left;
    });
  }

  private wipe(tile: number): void {
    this.each(tile, (i) => { this.eaten[i] = this.trodden[i] = 0; this.show(i); });
    this.owners[tile].worn = false;
  }

  private each(tile: number, act: (i: number) => void): void {
    const x0 = (tile % TILES) * TILE, z0 = Math.floor(tile / TILES) * TILE;
    for (let z = z0; z < z0 + TILE; z++) for (let x = x0; x < x0 + TILE; x++) act(z * SIZE + x);
  }

  private show(i: number): void {
    this.bytes[i * 4] = Math.round(this.eaten[i] * 255); this.bytes[i * 4 + 1] = Math.round(this.trodden[i] * 255);
    this.changed = true;
  }

  /** Where a texel of the world is kept, or -1 when it is too far off to be. */
  private index(tx: number, tz: number): number {
    const wx = Math.floor(tx / TILE), wz = Math.floor(tz / TILE), o = this.owners[wrap(wz, TILES) * TILES + wrap(wx, TILES)];
    return o.x === wx && o.z === wz ? wrap(tz, SIZE) * SIZE + wrap(tx, SIZE) : -1;
  }

  private brush(x: number, z: number, radius: number, act: (i: number, k: number) => void): void {
    const far = radius + 0.5;
    for (let tz = Math.floor((z - far) * PER_M); tz <= Math.floor((z + far) * PER_M); tz++) {
      for (let tx = Math.floor((x - far) * PER_M); tx <= Math.floor((x + far) * PER_M); tx++) {
        const d = Math.hypot((tx + 0.5) / PER_M - x, (tz + 0.5) / PER_M - z), k = Math.min(1, Math.max(0, (far - d) / 0.5));
        if (k <= 0) continue;
        const i = this.index(tx, tz);
        if (i < 0) continue;
        act(i, k);
        this.owners[Math.floor(wrap(tz, SIZE) / TILE) * TILES + Math.floor(wrap(tx, SIZE) / TILE)].worn = true;
        this.show(i);
      }
    }
  }
}

export const swardWear = new SwardWear();
if (typeof window !== 'undefined') (window as unknown as { __sward?: SwardWear }).__sward = swardWear;

/** x eaten, y trodden, zw which way it lies. */
export const WEAR_GLSL = /* glsl */ `
  uniform sampler2D uWear;
  vec4 wearAt(vec2 xz) {
    vec4 w = textureLod(uWear, xz / ${METERS.toFixed(1)}, 0.0);
    return vec4(w.xy, (w.zw * 255.0 - 128.0) / 127.0);
  }
`;
