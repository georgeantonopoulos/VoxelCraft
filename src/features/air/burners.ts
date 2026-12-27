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

interface Puff extends Burner { left: number; lasts: number }

export class Burners {
  readonly hearths = new Map<string, { x: number; y: number; z: number; fed: number; since: number }>();
  private puffs: Puff[] = [];
  private shares = new Map<string, number>();
  time = 0;

  light(id: string, x: number, y: number, z: number): void {
    const h = this.hearths.get(id);
    if (h) { h.x = x; h.y = y; h.z = z; } else this.hearths.set(id, { x, y, z, fed: 0, since: this.time });
  }
  out(id: string): void { this.hearths.delete(id); this.shares.delete(id); }
  /** Something thrown on it: it flares up, for so many seconds. */
  feed(id: string, seconds: number): void { const h = this.hearths.get(id); if (h) h.fed = Math.min(20, h.fed + seconds); }

  /** Something that goes out: a burst of steam, and smoke that thins out behind it. */
  puff(x: number, y: number, z: number, steam: number, smoke: number, lasts: number, radius = 0.3): void {
    if (this.puffs.length > 12) this.puffs.shift();
    this.puffs.push({ x, y, z, radius, gas: 0, smoke, steam, sparks: 0, flat: 1.6, left: lasts, lasts });
  }

  share(id: string): number { return this.shares.get(id) ?? 0; }
  /** Only one fire at a time is worked out. */
  show(id: string | null, share: number): void { this.shares.clear(); if (id !== null) this.shares.set(id, share); }

  step(dt: number): void {
    this.time += dt;
    for (const h of this.hearths.values()) h.fed = Math.max(0, h.fed - dt);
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
      const fresh = Math.min(1, 0.35 + (this.time - h.since) * 0.5), more = Math.min(1, h.fed / 2);
      out.push({ x: h.x, y: h.y, z: h.z, ...HEARTH, gas: HEARTH.gas * fresh * (1 + 0.35 * more), radius: HEARTH.radius * (1 + 0.15 * more), sparks: HEARTH.sparks * (1 + 3 * more), smoke: HEARTH.smoke * (1 + 4 * more) });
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
