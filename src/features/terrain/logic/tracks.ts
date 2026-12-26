import * as THREE from 'three';
import { groundAtlas } from './groundAtlas';

/**
 * Footprints in snow and sand, one by one, as they were set down: the player's
 * boots and the feet of every animal that walks. The shader draws each from its
 * own shape (`TRACKS_GLSL`), so a print is as sharp at the nose as from above.
 *
 * A map of 128 m that wraps and follows the player: every square metre holds up
 * to `HELD` prints, the full ones first. A print that reaches over the edge of
 * its square is written into the next one too, so a pixel asks only its own.
 * The wind fills them in (`fill`). Not saved: they are gone by next time.
 */
export const PRINTS = ['boot', 'hoof', 'wolf', 'fox', 'hareHind', 'hareFore'] as const;
export type Print = (typeof PRINTS)[number];

export const TRACKS = {
  /** Seconds until a print is blown full; where the waves come, far sooner. */
  fill: 900, washed: 25,
};

const METERS = 128, HELD = 6, FULL = 31;
/** Half the length of the longest print and its rim (m). */
const REACH = 0.21;
/** The ground was dug or filled under a print that is further off than this (m). */
const MOVED = 0.2;
const TICK = 2;
const wrap = (v: number, n: number) => ((v % n) + n) % n;

export class Tracks {
  /** Texels: where in its square (x, z), which way it points, kind and how deep it still is. */
  private readonly bytes = new Uint8Array(METERS * METERS * HELD * 4);
  readonly texture = new THREE.DataTexture(this.bytes, METERS, METERS * HELD, THREE.RGBAFormat, THREE.UnsignedByteType);
  private readonly depth = new Float32Array(METERS * METERS * HELD);
  private readonly height = new Float32Array(METERS * METERS * HELD);
  private readonly used = new Set<number>();
  private middle = { x: NaN, z: NaN };
  private changed = false;
  private sinceTick = 0;
  private sinceShown = 0;

  /** Height of the bare ground at a place, or null where there is none or grass covers it. */
  constructor(private readonly ground: (x: number, z: number) => number | null, private readonly seaLevel: number) {
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
  }

  /** Keep the map around the player; what is left behind is forgotten, or it would show again 128 m further on. */
  follow(x: number, z: number): void {
    const mx = Math.floor(x), mz = Math.floor(z), was = this.middle;
    if (mx === was.x && mz === was.z) return;
    for (const cell of this.used) {
      const cx = cell % METERS, cz = Math.floor(cell / METERS);
      if (this.owner(cx, was.x) !== this.owner(cx, mx) || this.owner(cz, was.z) !== this.owner(cz, mz)) this.empty(cell);
    }
    this.middle = { x: mx, z: mz };
  }

  /** A foot comes down, pointing along (dx, dz); `firm` 0..1 is how hard. Nothing happens on grass or off the ground. */
  press(kind: Print, x: number, y: number, z: number, dx: number, dz: number, firm = 1): boolean {
    const h = this.ground(x, z);
    if (h === null || Math.abs(h - y) > 1) return false;
    const heading = Math.round(wrap(Math.atan2(dx, dz) / (2 * Math.PI), 1) * 256) % 256;
    for (let cz = Math.floor(z - REACH); cz <= Math.floor(z + REACH); cz++) for (let cx = Math.floor(x - REACH); cx <= Math.floor(x + REACH); cx++) {
      if (Math.abs(cx - this.middle.x) >= METERS / 2 || Math.abs(cz - this.middle.z) >= METERS / 2) continue;
      const cell = wrap(cz, METERS) * METERS + wrap(cx, METERS);
      // A free place, else that of the faintest.
      let at = 0;
      for (let k = 0; k < HELD; k++) if (this.depth[cell * HELD + k] < this.depth[cell * HELD + at]) at = k;
      const s = cell * HELD + at, t = this.texel(cell, at);
      this.depth[s] = Math.min(1, Math.max(0.1, firm));
      this.height[s] = h;
      this.bytes[t] = Math.round((x - cx + 0.5) * 127.5);
      this.bytes[t + 1] = Math.round((z - cz + 0.5) * 127.5);
      this.bytes[t + 2] = heading;
      this.bytes[t + 3] = PRINTS.indexOf(kind) * 32 + Math.max(1, Math.round(this.depth[s] * FULL));
      this.used.add(cell);
      this.changed = true;
    }
    return true;
  }

  /** The prints in the square metre a place lies in (for tests and debugging). */
  at(x: number, z: number): { kind: Print; x: number; z: number; depth: number }[] {
    const cx = Math.floor(x), cz = Math.floor(z), cell = wrap(cz, METERS) * METERS + wrap(cx, METERS), out: ReturnType<Tracks['at']> = [];
    if (Math.abs(cx - this.middle.x) >= METERS / 2 || Math.abs(cz - this.middle.z) >= METERS / 2) return out;
    for (let k = 0; k < HELD; k++) {
      const t = this.texel(cell, k), a = this.bytes[t + 3];
      if (a) out.push({ kind: PRINTS[a >> 5], x: cx + this.bytes[t] / 127.5 - 0.5, z: cz + this.bytes[t + 1] / 127.5 - 0.5, depth: (a & 31) / FULL });
    }
    return out;
  }

  /** Once a frame: the wind fills them, and the picture is refreshed when they changed. */
  update(dt: number): void {
    this.sinceTick += dt; this.sinceShown += dt;
    if (this.sinceTick >= TICK) { this.age(this.sinceTick); this.sinceTick = 0; }
    if (this.changed && this.sinceShown >= 0.1) { this.changed = false; this.sinceShown = 0; this.texture.needsUpdate = true; }
  }

  /** Another world: nobody has walked here. */
  clear(): void {
    for (const cell of this.used) this.empty(cell);
    this.middle = { x: NaN, z: NaN };
  }

  private age(dt: number): void {
    for (const cell of this.used) {
      const x = this.owner(cell % METERS, this.middle.x) + 0.5, z = this.owner(Math.floor(cell / METERS), this.middle.z) + 0.5, now = this.ground(x, z);
      let left = 0;
      for (let k = 0; k < HELD; k++) {
        const s = cell * HELD + k, from = this.texel(cell, k);
        if (!this.depth[s]) continue;
        const px = Math.floor(x) + this.bytes[from] / 127.5 - 0.5, pz = Math.floor(z) + this.bytes[from + 1] / 127.5 - 0.5;
        const h = now === null ? null : this.ground(px, pz);
        const seconds = this.height[s] < this.seaLevel + 0.7 ? TRACKS.washed : TRACKS.fill;
        const depth = h === null || Math.abs(h - this.height[s]) > MOVED ? 0 : Math.max(0, this.depth[s] - dt / seconds), held = this.height[s];
        const texel = [this.bytes[from], this.bytes[from + 1], this.bytes[from + 2], this.bytes[from + 3] & 224];
        this.wipe(cell, k);
        const shown = Math.round(depth * FULL);
        if (!shown) continue;
        // The full ones stay in front: the shader stops at the first empty place.
        const to = this.texel(cell, left);
        this.depth[cell * HELD + left] = depth; this.height[cell * HELD + left] = held;
        this.bytes.set([texel[0], texel[1], texel[2], texel[3] + shown], to);
        left++;
      }
      if (!left) this.used.delete(cell);
      this.changed = true;
    }
  }

  private empty(cell: number): void {
    for (let k = 0; k < HELD; k++) this.wipe(cell, k);
    this.used.delete(cell);
    this.changed = true;
  }

  private wipe(cell: number, k: number): void {
    this.depth[cell * HELD + k] = 0;
    this.bytes.fill(0, this.texel(cell, k), this.texel(cell, k) + 4);
  }

  private texel(cell: number, k: number): number { return ((Math.floor(cell / METERS) + k * METERS) * METERS + (cell % METERS)) * 4; }

  /** The metre of the world a column of the map stands for, nearest the middle. */
  private owner(c: number, middle: number): number { return middle + wrap(c - middle + METERS / 2, METERS) - METERS / 2; }
}

/** Bare ground as the ground atlas has it. */
const bareGround = (x: number, z: number): number | null => {
  const o = groundAtlas.at(x, z);
  return o < 0 || groundAtlas.data[o + 1] > 0.9 ? null : groundAtlas.data[o];
};

export const tracks = new Tracks(bareGround, 4.5);
if (typeof window !== 'undefined') (window as unknown as { __tracks?: Tracks }).__tracks = tracks;

/** How each animal sets its feet: print, metres between two of them, how far off its line. Hares go by leaps (`leap`). */
export const GAITS = {
  deer: { print: 'hoof', step: 0.68, aside: 0.07 }, boar: { print: 'hoof', step: 0.4, aside: 0.09 },
  wolf: { print: 'wolf', step: 0.62, aside: 0.05 }, fox: { print: 'fox', step: 0.32, aside: 0.02 },
  hare: { print: 'hareHind', step: 0.75, aside: 0.055, leap: true },
} as const satisfies Record<string, { print: Print; step: number; aside: number; leap?: boolean }>;

interface Walk { x: number; z: number; left: boolean }

/** One walker's feet: `walk` it every frame, and it leaves its prints behind. */
export class Feet {
  private last: Walk | null = null;
  constructor(private readonly gait: (typeof GAITS)[keyof typeof GAITS]) {}

  walk(on: Tracks, x: number, y: number, z: number, speed: number): void {
    const was = this.last, { step, aside, print } = this.gait;
    if (!was) { this.last = { x, z, left: true }; return; }
    const dx = x - was.x, dz = z - was.z, far = Math.hypot(dx, dz), leap = 'leap' in this.gait;
    // At a run the steps get longer; a hare's leaps most of all.
    if (far < step * (1 + Math.max(0, speed - 1.5) * (leap ? 0.3 : 0.16))) return;
    if (far < 6) { // further is no walk: it was put down somewhere else
      const fx = dx / far, fz = dz / far, side = was.left ? aside : -aside;
      if (leap) {
        // The forefeet come down one behind the other, the long hind feet swing past them and land side by side.
        on.press('hareFore', x - fx * 0.17, y, z - fz * 0.17, fx, fz, 0.6);
        on.press('hareFore', x - fx * 0.05 + fz * 0.02, y, z - fz * 0.05 - fx * 0.02, fx, fz, 0.6);
        for (const s of [aside, -aside]) on.press(print, x + fx * 0.14 + fz * s, y, z + fz * 0.14 - fx * s, fx, fz, 0.7);
      } else on.press(print, x + fz * side, y, z - fx * side, fx, fz, 0.9);
    }
    this.last = { x, z, left: !was.left };
  }
}

/** x how deep (0..1, below 0 the rim), yz the way down across the ground, w the shade the sun leaves in it. */
export const TRACKS_GLSL = /* glsl */ `
  uniform highp sampler2D uTracks;
  float roundIn(vec2 q, vec2 at, vec2 size) { return (length((q - at) / size) - 1.0) * min(size.x, size.y); }
  // Distance to the outline of a print, q in metres: x to its right, y ahead.
  float printShape(vec2 q, float kind) {
    vec2 m = vec2(abs(q.x), q.y);
    if (kind < 0.5) {
      // One sole: broad at the ball of the foot, a waist, a round heel.
      float y = clamp(q.y, -0.105, 0.095), wide = mix(0.041, 0.054, smoothstep(-0.05, 0.05, y)) - 0.007 * (1.0 - smoothstep(0.0, 0.05, abs(y + 0.035)));
      return length(vec2(q.x, q.y - y)) - wide;
    }
    if (kind < 1.5) return roundIn(vec2(m.x - 0.004 - (q.y + 0.045) * 0.10, q.y), vec2(0.018, 0.0), vec2(0.0155, 0.046));
    if (kind < 3.5) {
      float big = kind < 2.5 ? 1.0 : 0.56;
      vec2 p = m / big;
      float pad = roundIn(p, vec2(0.0, -0.022), vec2(0.031, 0.025));
      return min(pad, min(roundIn(p, vec2(0.015, 0.034), vec2(0.0115, 0.019)), roundIn(p, vec2(0.036, 0.012), vec2(0.0110, 0.018)))) * big;
    }
    return kind < 4.5 ? roundIn(q, vec2(0.0), vec2(0.024, 0.062)) : roundIn(q, vec2(0.0), vec2(0.017, 0.023));
  }
  float pressed(float d, float soft) {
    return 1.0 - smoothstep(-soft * 1.4, soft, d) - 0.13 * smoothstep(0.0, soft * 1.6, d) * (1.0 - smoothstep(soft * 1.6, soft * 5.0, d));
  }
  // sun: toward it; deep: metres from the brim to the bottom of a fresh print.
  // crumb: -0.5..0.5, how the brim crumbles there.
  vec4 tracksAt(vec3 p, vec3 sun, float deep, float soft, float crumb) {
    ivec2 cell = ivec2(floor(p.xz));
    vec2 within = p.xz - vec2(cell);
    vec4 nearest = vec4(0.0);
    vec2 at = vec2(0.0);
    float best = 0.05;
    ivec2 place = cell & ivec2(${METERS - 1});
    vec4 first = texelFetch(uTracks, place, 0);
    if (first.w > 0.001) {
      for (int k = 0; k < ${HELD}; k++) {
        vec4 t = texelFetch(uTracks, ivec2(place.x, place.y + k * ${METERS}), 0);
        vec2 off = within - (t.xy * 2.0 - 0.5);
        float d = dot(off, off);
        if (t.w > 0.001 && d < best) { best = d; nearest = t; at = off; }
      }
    }
    if (nearest.w < 0.001) return vec4(0.0);
    float w = floor(nearest.w * 255.0 + 0.5), kind = floor(w / 32.0), left = (w - kind * 32.0) / ${FULL}.0;
    float a = nearest.z * 255.0 / 256.0 * 6.2831853;
    vec2 ahead = vec2(sin(a), cos(a)), right = vec2(-ahead.y, ahead.x);
    vec2 q = vec2(dot(at, right), dot(at, ahead));
    float fray = soft * (1.6 - 0.6 * left); // the wind rounds its edges
    q += crumb * vec2(0.013, 0.010) * (kind < 0.5 ? 1.0 : 0.45);
    float h = pressed(printShape(q, kind), fray);
    float e = 0.004;
    vec2 slope = vec2(pressed(printShape(q + vec2(e, 0.0), kind), fray), pressed(printShape(q + vec2(0.0, e), kind), fray)) - h;
    slope *= deep * left / e;
    // How far the brim's shadow reaches across the bottom.
    vec2 toward = sun.xz * (deep * left / max(sun.y, 0.18));
    float lit = pressed(printShape(q + vec2(dot(toward, right), dot(toward, ahead)) * 0.85, kind), fray);
    float shade = clamp(h, 0.0, 1.0) * (1.0 - clamp(lit, 0.0, 1.0));
    return vec4(h * left, right * slope.x + ahead * slope.y, shade * smoothstep(0.0, 0.25, left));
  }
`;
