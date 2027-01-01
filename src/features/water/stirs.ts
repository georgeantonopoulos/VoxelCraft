import { CELL } from './waveMath';

/**
 * What stirs the water: everything that is in it says each frame where it is (`body`), and what falls in or strikes it
 * leaves one blow (`drop`). A body pushes the water before it up and leaves a hollow behind, by the room it takes there
 * now and took a moment ago; standing still it does nothing. Pure: the picture of it is in `liveWater.ts`.
 */
export const MOST_BODIES = 12;
export const MOST_DROPS = 12;
/** Said nothing for this long (s): it is not in the water any more. */
const FORGOTTEN = 0.25;

interface Body { x: number; z: number; draft: number; radius: number; hx: number; hz: number; seen: number; was: { x: number; z: number; draft: number; hx: number; hz: number } | null }
/** The wave pushed ahead by a swimmer (`BOW` in waveMath.ts): where he is, his way (length 1), how much of it there is (0..1). */
export interface Bow { x: number; z: number; wayX: number; wayZ: number; might: number }
interface Drop { x: number; z: number; radius: number; height: number; at: number; clean: boolean }

/** Metres of water a body lifts out of its way. The deep part of it is hardly noticed above. */
export const lifted = (draft: number): number => (draft <= 0 ? 0 : 0.17 * (1 - Math.exp(-draft / 0.22)));

/** One frame's worth, as the shader wants it: places are metres from the map's corner. */
export interface Stirring {
  /** x, z, metres lifted, radius: now, and (radius left out) a frame ago; half its length: now xy, then zw. */
  now: Float32Array; was: Float32Array; along: Float32Array;
  /** x, z, radius (below 0: it makes no froth), height. */
  drops: Float32Array;
  bodies: number; falls: number;
  /** Did anything really move the water? */
  stirred: boolean;
}

export class Stirs {
  private readonly bodies = new Map<string, Body>();
  private drops: Drop[] = [];
  private time = 0;
  private readonly pushed = { x: 0, z: 0, wayX: 1, wayZ: 0, wanted: 0, said: -1 };
  /** As it is now: it swells and sinks, and swings round slower than he turns. */
  readonly bow: Bow = { x: 0, z: 0, wayX: 1, wayZ: 0, might: 0 };
  readonly out: Stirring = {
    now: new Float32Array(MOST_BODIES * 4), was: new Float32Array(MOST_BODIES * 4), along: new Float32Array(MOST_BODIES * 4), drops: new Float32Array(MOST_DROPS * 4),
    bodies: 0, falls: 0, stirred: false,
  };

  /** Something is in the water: its middle, how deep it reaches, its girth, and half its length as a vector on the ground. */
  body(id: string, x: number, z: number, draft: number, radius: number, hx = 0, hz = 0): void {
    const b = this.bodies.get(id), r = Math.max(radius, CELL * 1.6);
    if (b) { b.x = x; b.z = z; b.draft = draft; b.radius = r; b.hx = hx; b.hz = hz; b.seen = this.time; }
    else this.bodies.set(id, { x, z, draft, radius: r, hx, hz, seen: this.time, was: null });
  }

  /** Somebody swims here, that way (length 1): `might` 0..1 of a full bow wave. */
  swims(x: number, z: number, wayX: number, wayZ: number, might: number): void {
    const p = this.pushed;
    p.x = x; p.z = z; p.wayX = wayX; p.wayZ = wayZ; p.wanted = might; p.said = this.time;
  }

  private swell(dt: number): void {
    const p = this.pushed, b = this.bow, swims = this.time - p.said < FORGOTTEN && p.wanted > 0;
    if (b.might < 0.02) { b.wayX = p.wayX; b.wayZ = p.wayZ; }
    // Turned about, he does not swing it round with him: it sinks behind him, and a new one rises ahead.
    const about = b.wayX * p.wayX + b.wayZ * p.wayZ < -0.5, wanted = swims && !about ? p.wanted : 0;
    if (swims) { b.x = p.x; b.z = p.z; }
    if (wanted > 0) {
      const turn = 1 - Math.exp(-dt * 5), x = b.wayX + (p.wayX - b.wayX) * turn, z = b.wayZ + (p.wayZ - b.wayZ) * turn, l = Math.hypot(x, z);
      if (l > 0.05) { b.wayX = x / l; b.wayZ = z / l; } else { b.wayX = p.wayX; b.wayZ = p.wayZ; }
    }
    b.might += (wanted - b.might) * (1 - Math.exp(-dt * (wanted > b.might ? 2.2 : about ? 8 : 3.5)));
    if (b.might < 0.004 && wanted === 0) b.might = 0;
  }

  /** Something strikes the surface: a hollow of so many metres that closes again. `later`: seconds from now; `clean`: nothing froths. */
  drop(x: number, z: number, radius: number, height: number, later = 0, clean = false): void {
    if (this.drops.length < 200) this.drops.push({ x, z, radius: Math.max(radius, CELL * 1.4), height, at: this.time + later, clean });
  }

  clear(): void { this.bodies.clear(); this.drops = []; this.pushed.wanted = this.bow.might = 0; }

  /** Is anything in or about to fall into the water within `reach` of here? */
  near(x: number, z: number, reach: number): boolean {
    for (const b of this.bodies.values()) if (this.time - b.seen < FORGOTTEN && Math.hypot(b.x - x, b.z - z) < reach) return true;
    return this.drops.some((d) => Math.hypot(d.x - x, d.z - z) < reach);
  }

  /**
   * One frame on. The map's corner lies at (x0, z0) and lay at (lastX, lastZ) for the water that is in it: it drifts with
   * the current, so whoever stands still in a river parts the water as if they waded.
   */
  gather(dt: number, x0: number, z0: number, lastX: number, lastZ: number, size: number): Stirring {
    const o = this.out, mx = x0 + size / 2, mz = z0 + size / 2;
    this.time += dt;
    this.swell(dt);
    o.stirred = this.bow.might > 0;
    for (const [id, b] of this.bodies) if (this.time - b.seen > FORGOTTEN) this.bodies.delete(id);
    const near = [...this.bodies.values()].filter((b) => Math.max(Math.abs(b.x - mx), Math.abs(b.z - mz)) < size * 0.47)
      .sort((a, b) => Math.hypot(a.x - mx, a.z - mz) - Math.hypot(b.x - mx, b.z - mz)).slice(0, MOST_BODIES);
    // Out of the map it is forgotten where it was: coming back, it does not drag a wall of water along.
    for (const b of this.bodies.values()) if (!near.includes(b)) b.was = null;
    o.bodies = near.length;
    near.forEach((b, i) => {
      let was = b.was;
      if (was && Math.hypot(b.x - was.x, b.z - was.z) > 1.5) was = null; // carried elsewhere, not moved through the water
      const up = lifted(b.draft), last = was ?? b;
      o.now.set([b.x - x0, b.z - z0, up, b.radius], i * 4);
      // New here: it takes up its room without a blow (whoever falls in makes a `drop`).
      o.was.set([was ? last.x - lastX : b.x - x0, was ? last.z - lastZ : b.z - z0, was ? lifted(was.draft) : up, 0], i * 4);
      o.along.set([b.hx, b.hz, last.hx, last.hz], i * 4);
      if (was && up > 0.004 && Math.hypot(b.x - x0 - (was.x - lastX), b.z - z0 - (was.z - lastZ)) > 0.05 * dt) o.stirred = true;
      if (was && Math.abs(up - lifted(was.draft)) > 0.02 * dt) o.stirred = true;
      b.was = { x: b.x, z: b.z, draft: b.draft, hx: b.hx, hz: b.hz };
    });
    o.falls = 0;
    this.drops = this.drops.filter((d) => {
      if (d.at > this.time) return true;
      if (o.falls >= MOST_DROPS) return d.at > this.time - 0.2;
      if (Math.max(Math.abs(d.x - mx), Math.abs(d.z - mz)) < size * 0.47) { o.drops.set([d.x - x0, d.z - z0, d.clean ? -d.radius : d.radius, d.height], o.falls++ * 4); o.stirred = true; }
      return false;
    });
    return o;
  }
}

export const stirs = new Stirs();
