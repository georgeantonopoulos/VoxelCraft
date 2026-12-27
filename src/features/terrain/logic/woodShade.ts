import * as THREE from 'three';
import { TreeType } from './VegetationConfig';
import { brooks } from './brooks';

/**
 * How much of the sky the trees take from the ground around the player: 0 open
 * meadow, 1 deep in a wood. Grass thins out under it, fallen leaves lie there,
 * and woodland flowers and ferns grow where meadow flowers do not. The second
 * number is how near a trunk is, for the moss at its foot; the third how near a brook (`brooks.at`).
 *
 * A map of 256 m that wraps, a metre a texel, worked out from the trees of each
 * chunk and its neighbours. When a tree falls before the player's eyes (`witness`)
 * the light changes over a few minutes, and what grows there with it; whatever
 * else changes is land still coming in, and is right at once.
 */
export const SHADE = {
  /** Seconds the ground takes to follow a change in the wood above it. */
  follow: 150,
  /** How wide the shade of a tree of size 1 reaches (m), and how deep it is. */
  crown: {
    [TreeType.OAK]: [6.4, 1], [TreeType.PINE]: [5, 0.95], [TreeType.JUNGLE]: [9, 1], [TreeType.ACACIA]: [7, 0.55], [TreeType.PALM]: [4, 0.25], [TreeType.GUM]: [6, 0.6],
  } as Partial<Record<number, [number, number]>>,
  /** Moss reaches this far from the middle of a trunk (m, size 1). */
  foot: 1.9,
};

const METERS = 256, CHUNK = 32, SLOTS = METERS / CHUNK, REACH = 10;
const wrap = (v: number, n: number) => ((v % n) + n) % n;
const ease = (lo: number, hi: number, v: number) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** Five numbers a tree: place in its chunk (x, y, z), kind, size. */
export type TreesOf = (cx: number, cz: number) => ArrayLike<number> | null | undefined;

interface Slot { key: string; from: (ArrayLike<number> | null | undefined)[]; moving: boolean; shown: number }

export class WoodShade {
  /** Where it is going, and where it is now: shade, foot of a trunk. */
  private readonly aim = new Float32Array(METERS * METERS * 2);
  private readonly now = new Float32Array(METERS * METERS * 2);
  private readonly bytes = new Uint8Array(METERS * METERS * 4);
  readonly texture = new THREE.DataTexture(this.bytes, METERS, METERS, THREE.RGBAFormat, THREE.UnsignedByteType);
  private readonly slots = new Map<number, Slot>();
  private readonly changed = new Uint32Array(SLOTS * SLOTS);
  private since = 0;
  private turn = 0;
  /** Chunks whose next change is watched happening, and until when (seconds of `clock`). */
  private readonly watched = new Map<string, number>();
  private clock = 0;
  /** The brooks it was made with. */
  private brooks = -1;
  /** Pieces that have not asked for the newest brooks yet. */
  private readonly dry = new Set<number>();
  /** Grows whenever the shade of some piece changed enough for plants to mind. */
  version = 0;

  constructor() {
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Changes when the shade anywhere in this rectangle does (metres). */
  stamp(x0: number, z0: number, x1: number, z1: number): number {
    let latest = 0;
    for (let cz = Math.floor(z0 / CHUNK); cz <= Math.floor(z1 / CHUNK); cz++) for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) latest = Math.max(latest, this.changed[WoodShade.slot(cx, cz)]);
    return latest;
  }

  /** Shade at a place, blended between texels as the shaders see it. */
  at(x: number, z: number): number {
    const u = x - 0.5, v = z - 0.5, x0 = Math.floor(u), z0 = Math.floor(v), fu = u - x0, fv = v - z0;
    const o = (i: number, j: number) => this.now[(wrap(z0 + j, METERS) * METERS + wrap(x0 + i, METERS)) * 2];
    return (o(0, 0) * (1 - fu) + o(1, 0) * fu) * (1 - fv) + (o(0, 1) * (1 - fu) + o(1, 1) * fu) * fv;
  }

  /** A tree has just come down here. */
  witness(x: number, z: number): void {
    for (let cz = Math.floor((z - REACH) / CHUNK); cz <= Math.floor((z + REACH) / CHUNK); cz++) for (let cx = Math.floor((x - REACH) / CHUNK); cx <= Math.floor((x + REACH) / CHUNK); cx++) this.watched.set(`${cx},${cz}`, this.clock + 10);
  }

  /** Once a frame: looks at one piece of the land around the player, and lets the light follow the trees. */
  update(x: number, z: number, dt: number, trees: TreesOf): void {
    const pcx = Math.floor(x / CHUNK), pcz = Math.floor(z / CHUNK), half = SLOTS / 2;
    // More brooks were found: every piece asks again whether one runs there. The shade itself goes on as it was.
    if (this.brooks !== brooks.version) { this.brooks = brooks.version; for (const i of this.slots.keys()) this.dry.add(i); }
    for (const i of this.dry) { this.dry.delete(i); const slot = this.slots.get(i); if (slot) { this.wet(i, slot); break; } } // one a frame
    // Every piece in view is looked at about twice a second; a new one is worked out at once, one a frame.
    for (let tried = 0; tried < 3; tried++) {
      this.turn = (this.turn + 1) % (SLOTS * SLOTS);
      if (this.look(pcx - half + (this.turn % SLOTS), pcz - half + Math.floor(this.turn / SLOTS), trees)) break;
    }
    this.since += dt; this.clock += dt;
    if (this.since < 1) return;
    for (const [i, slot] of this.slots) if (slot.moving) this.move(i, slot, this.since / SHADE.follow);
    this.since = 0;
  }

  clear(): void {
    this.slots.clear(); this.dry.clear(); this.watched.clear(); this.aim.fill(0); this.now.fill(0); this.bytes.fill(0);
    this.changed.fill(++this.version); this.texture.needsUpdate = true;
  }

  private static slot(cx: number, cz: number): number { return wrap(cz, SLOTS) * SLOTS + wrap(cx, SLOTS); }

  /** Works a chunk's piece out again when its trees, or those next to it, are not the ones it was made from. */
  private look(cx: number, cz: number, trees: TreesOf): boolean {
    const own = trees(cx, cz), i = WoodShade.slot(cx, cz), key = `${cx},${cz}`, was = this.slots.get(i);
    if (!own) return false;
    const from: Slot['from'] = [];
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) from.push(trees(cx + k, cz + j));
    if (was?.key === key && from.every((t, n) => t === was.from[n])) return false;
    const slow = was?.key === key && (was.moving || (this.watched.get(key) ?? -1) >= this.clock);
    this.watched.delete(key);
    this.work(cx, cz, from);
    const slot: Slot = { key, from, moving: slow, shown: 0 };
    this.slots.set(i, slot);
    if (!slow) this.move(i, slot, 1);
    return true;
  }

  private work(cx: number, cz: number, from: Slot['from']): void {
    const x0 = wrap(cx, SLOTS) * CHUNK, z0 = wrap(cz, SLOTS) * CHUNK;
    const near: { x: number; z: number; r: number; deep: number; foot: number }[] = [];
    from.forEach((list, n) => {
      const ox = ((n % 3) - 1) * CHUNK, oz = (Math.floor(n / 3) - 1) * CHUNK;
      for (let o = 0; list && o < list.length; o += 5) {
        const crown = SHADE.crown[list[o + 3]], x = ox + list[o], z = oz + list[o + 2];
        if (!crown || x < -REACH || z < -REACH || x > CHUNK + REACH || z > CHUNK + REACH) continue;
        near.push({ x, z, r: Math.min(REACH, crown[0] * list[o + 4]), deep: crown[1], foot: SHADE.foot * list[o + 4] });
      }
    });
    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
      let sum = 0, foot = 0;
      for (const t of near) {
        const d = Math.hypot(x + 0.5 - t.x, z + 0.5 - t.z);
        if (d >= t.r) continue;
        sum += t.deep * (1 - ease(0.25, 1, d / t.r));
        foot = Math.max(foot, 1 - ease(0.35, 1, d / t.foot));
      }
      const o = ((z0 + z) * METERS + x0 + x) * 2;
      this.aim[o] = ease(0.12, 0.95, sum); this.aim[o + 1] = foot;
      this.bytes[o * 2 + 2] = Math.round(brooks.at(cx * CHUNK + x + 0.5, cz * CHUNK + z + 0.5) * 255);
    }
  }

  private wet(i: number, { key }: Slot): void {
    const [cx, cz] = key.split(',').map(Number), x0 = (i % SLOTS) * CHUNK, z0 = Math.floor(i / SLOTS) * CHUNK;
    let other = false;
    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
      const o = ((z0 + z) * METERS + x0 + x) * 4 + 2, v = Math.round(brooks.at(cx * CHUNK + x + 0.5, cz * CHUNK + z + 0.5) * 255);
      if (this.bytes[o] !== v) { this.bytes[o] = v; other = true; }
    }
    if (!other) return;
    this.texture.needsUpdate = true;
    this.changed[i] = ++this.version; // flowers keep out of a brook found since
  }

  private move(i: number, slot: Slot, step: number): void {
    const x0 = (i % SLOTS) * CHUNK, z0 = Math.floor(i / SLOTS) * CHUNK;
    let left = 0;
    for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) for (let c = 0; c < 2; c++) {
      const o = (z * METERS + x) * 2 + c, gap = this.aim[o] - this.now[o];
      this.now[o] += Math.min(step, Math.max(-step, gap));
      this.bytes[(z * METERS + x) * 4 + c] = Math.round(this.now[o] * 255);
      left = Math.max(left, Math.abs(gap) - step);
    }
    slot.moving = left > 0; slot.shown += step;
    this.texture.needsUpdate = true;
    // Plants come and go a few at a time while the light changes.
    if (slot.shown >= 0.12 || !slot.moving) { slot.shown = 0; this.changed[i] = ++this.version; }
  }
}

export const woodShade = new WoodShade();
if (typeof window !== 'undefined') (window as unknown as { __woodShade?: WoodShade }).__woodShade = woodShade;

/** x: shade of the wood, y: foot of a trunk. */
export const SHADE_GLSL = /* glsl */ `
  uniform sampler2D uShade;
  vec2 shadeAt(vec2 xz) { return textureLod(uShade, xz / ${METERS.toFixed(1)}, 0.0).xy; }
  // How near a brook: 0 away from it, 0.5 at the edge of its water, more in it (4 m from 0 to 1).
  float brookAt(vec2 xz) { return textureLod(uShade, xz / ${METERS.toFixed(1)}, 0.0).z; }
`;
/** What the shade leaves of the meadow's height, here and in GrassField. */
export const SHADED_HEIGHT = 0.42;
