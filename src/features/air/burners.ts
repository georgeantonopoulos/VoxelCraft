/**
 * What burns, smokes or steams, for the air to work with (`FireAir.tsx`). Whoever shows a fire says so here and asks
 * `share` how much of it is drawn by the worked out air: the rest is its own plain flames (far off, or a second fire).
 */
export interface Burner {
  x: number; y: number; z: number; radius: number;
  /** Gas given off, 0..1.3; smoke, steam 0..1; sparks 0..1 and more; 1 a ball, more: a flatter disc. */
  gas: number; smoke: number; steam: number; sparks: number; flat: number;
}
export interface Pusher { x: number; y: number; z: number; radius: number; half: number; vx: number; vy: number; vz: number }

/** A fire's bed of coals. */
export const HEARTH = { radius: 0.27, gas: 1, smoke: 0.06, steam: 0, sparks: 1, flat: 2.2 } as const;

/** `fed`: seconds it still flares; `struck`: how freshly something fell into the coals (1..0); `wet`: how near the rain is to putting it out (0..1). */
interface Hearth { x: number; y: number; z: number; since: number; fed: number; struck: number; wet: number; walled?: Walled }
/** A fire between walls: how strongly it burns, how wide its bed is, and its chimney: walls too thin for rays to find. */
export interface Walled { gas: number; radius: number; chimney?: { top: number; at(x: number, z: number): 'flue' | 'wall' | null; /** Under this the walls are open to the mouth (heights in the world, m). */ from: number } }
/** The chimney of a hearth: its flue, and a wall round it no thinner than the columns the air is worked out in, corner to corner. */
export const chimneyOf = (at: { x: number; y: number; z: number }, turn: number, body: { throat: number; back: number; front: number; from: number }, top: number, column = 0.115): NonNullable<Walled['chimney']> => {
  const c = Math.cos(turn), n = Math.sin(turn);
  return { top: at.y + top, from: at.y + body.from, at: (x, z) => {
    const dx = x - at.x, dz = z - at.z, lx = Math.abs(dx * c - dz * n), lz = dx * n + dz * c;
    if (lx > body.throat + column || lz > body.front + column || lz <= body.back - column) return null;
    if (lz <= body.back) return lx < body.throat ? null : 'wall'; // right behind it stands stone that rays do find
    return lx < body.throat && lz < body.front ? 'flue' : 'wall';
  } };
};
interface Puff extends Burner { left: number; lasts: number }

export class Burners {
  readonly hearths = new Map<string, Hearth>();
  private puffs: Puff[] = [];
  private shares = new Map<string, number>();
  time = 0;

  light(id: string, x: number, y: number, z: number, walled?: Walled): void {
    const h = this.hearths.get(id);
    if (h) { h.x = x; h.y = y; h.z = z; h.walled = walled; } else this.hearths.set(id, { x, y, z, since: this.time, fed: 0, struck: 0, wet: 0, walled });
  }
  out(id: string): void { this.hearths.delete(id); this.shares.delete(id); }
  /** Something thrown on it: it flares up, for so many seconds. */
  feed(id: string, seconds: number): void { const h = this.hearths.get(id); if (h) h.fed = Math.min(20, h.fed + seconds); }

  /** Something hard fell into the coals: sparks. */
  strike(id: string): void { const h = this.hearths.get(id); if (h) h.struck = 1; }
  /** Rain on it. */
  rainOn(id: string, wet: number): void { const h = this.hearths.get(id); if (h) h.wet = Math.min(1, Math.max(0, wet)); }

  /** Something that goes out: a burst of steam, and smoke that thins out behind it. */
  puff(x: number, y: number, z: number, steam: number, smoke: number, lasts: number, radius = 0.3): void {
    if (this.puffs.length > 12) this.puffs.shift();
    this.puffs.push({ x, y, z, radius, gas: 0, smoke, steam, sparks: 0, flat: 1.6, left: lasts, lasts });
  }

  /** The fire whose flames a line of sight goes through (the way is of length 1), and how far off. Its body is only a low ring. */
  inSight(from: { x: number; y: number; z: number }, way: { x: number; y: number; z: number }, reach: number): { id: string; far: number } | null {
    let best: { id: string; far: number } | null = null;
    for (const [id, h] of this.hearths) {
      if (h.walled) continue; // its stones are what one looks at
      const x = h.x - from.x, y = h.y + 0.2 - from.y, z = h.z - from.z, far = x * way.x + y * way.y + z * way.z;
      if (far < 0 || far > (best?.far ?? reach)) continue;
      if (Math.hypot(x - way.x * far, y - way.y * far, z - way.z * far) < 0.36) best = { id, far };
    }
    return best;
  }

  share(id: string): number { return this.shares.get(id) ?? 0; }
  /** Only one fire at a time is worked out. */
  show(id: string | null, share: number): void { this.shares.clear(); if (id !== null) this.shares.set(id, share); }

  step(dt: number): void {
    this.time += dt;
    for (const h of this.hearths.values()) { h.fed = Math.max(0, h.fed - dt); h.struck = Math.max(0, h.struck - dt * 2.5); }
    this.puffs = this.puffs.filter((p) => (p.left -= dt) > 0);
  }

  /** The nearest thing to work out for who stands here: a fire, or what is left of one. */
  nearest(x: number, y: number, z: number, reach: number, keep: string | null): { id: string | null; x: number; y: number; z: number } | null {
    let best: { id: string | null; x: number; y: number; z: number } | null = null, least = reach;
    for (const [id, h] of this.hearths) {
      // The one that is shown stays until another is clearly nearer.
      const d = Math.hypot(h.x - x, h.y - y, h.z - z) - (id === keep ? 1.5 : 0);
      if (d < least) { least = d; best = { id, x: h.x, y: h.y, z: h.z }; }
    }
    if (!best) for (const p of this.puffs) { const d = Math.hypot(p.x - x, p.y - y, p.z - z); if (d < least) { least = d; best = { id: null, x: p.x, y: p.y, z: p.z }; } }
    return best;
  }

  /** All that burns or smokes within a box. */
  within(min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): Burner[] {
    const inside = (p: { x: number; y: number; z: number }) => p.x > min.x && p.x < max.x && p.y > min.y - 0.5 && p.y < max.y && p.z > min.z && p.z < max.z, out: Burner[] = [];
    for (const h of this.hearths.values()) if (inside(h)) {
      const fresh = Math.min(1, 0.35 + (this.time - h.since) * 0.5), more = Math.min(1, h.fed / 2), dry = 1 - h.wet;
      out.push({ x: h.x, y: h.y, z: h.z, ...HEARTH, gas: (h.walled?.gas ?? HEARTH.gas) * fresh * (1 + 0.35 * more) * (0.45 + 0.55 * dry), radius: (h.walled?.radius ?? HEARTH.radius) * (1 + 0.15 * more), sparks: HEARTH.sparks * dry * (1 + 3 * more) + 26 * h.struck, smoke: HEARTH.smoke * (1 + 4 * more + 8 * h.wet), steam: 0.35 * h.wet });
    }
    for (const p of this.puffs) if (inside(p)) {
      const k = p.left / p.lasts;
      out.push({ ...p, steam: p.steam * Math.max(0, k * 1.6 - 0.6), smoke: p.smoke * Math.sqrt(k) });
    }
    return out;
  }
  clear(): void { this.hearths.clear(); this.puffs = []; this.shares.clear(); }
}

export const burners = new Burners();
if (typeof window !== 'undefined') Object.assign(window as unknown as Record<string, unknown>, { __burners: burners });
