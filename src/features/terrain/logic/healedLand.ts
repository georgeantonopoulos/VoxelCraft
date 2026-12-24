import { hash01 } from '@core/math/noise';

/**
 * Life coming back to the drained ground around a woken Root Hollow. It starts at
 * the foot of the tree and spreads outward, fast at first, and stays for good.
 *
 * `groundAtlas` asks this for the bare ground of a grove and keeps the answer as
 * grass cover, so everything that reads the ground (blades, flowers, young trees,
 * hungry animals, the ground's own colour) finds the healed land by itself.
 */
export const HEAL = {
  /** How far one hollow's life reaches (m), and how long it takes to get there (seconds). */
  reach: 48, seconds: 480,
  /** Width of the strip where grass is coming up, and how unevenly it advances (m). */
  edge: 6, ragged: 9,
};

const ease = (lo: number, hi: number, v: number) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** Rolling 0..1, some seven metres a bump. */
function uneven(x: number, z: number): number {
  const u = x / 7, v = z / 7, i = Math.floor(u), j = Math.floor(v), fu = ease(0, 1, u - i), fv = ease(0, 1, v - j);
  const h = (a: number, b: number) => hash01(i + a, 3, j + b, 4177);
  return (h(0, 0) * (1 - fu) + h(1, 0) * fu) * (1 - fv) + (h(0, 1) * (1 - fu) + h(1, 1) * fu) * fv;
}

export interface WokenHollow { x: number; z: number; woken: number }

export class HealedLand {
  private hollows: WokenHollow[] = [];
  /** Grows when a hollow wakes or another world is entered. */
  version = 0;

  /** Every woken hollow of this world: its id (`hollowIdAt`), and when it woke (0: long ago). */
  set(woken: Readonly<Record<string, number>>): void {
    this.hollows = Object.entries(woken).flatMap(([id, at]) => {
      const [x, z] = id.split(',').map(Number);
      return Number.isFinite(x) && Number.isFinite(z) ? [{ x, z, woken: at }] : [];
    });
    this.version++;
  }

  /** How far a hollow's life has come (m). */
  static front(h: WokenHollow, now: number): number {
    return HEAL.reach * Math.sqrt(Math.min(1, Math.max(0, (now - h.woken) / 1000 / HEAL.seconds)));
  }

  /** Those whose life is still spreading. */
  spreading(now = Date.now()): WokenHollow[] { return this.hollows.filter((h) => now - h.woken < HEAL.seconds * 1000); }

  /** Whether any woken hollow reaches into this square, and whether one of them is still spreading there. */
  touches(x0: number, z0: number, size: number, now = Date.now()): { any: boolean; spreading: boolean } {
    const near = this.hollows.filter((h) => Math.hypot(Math.max(x0 - h.x, 0, h.x - x0 - size), Math.max(z0 - h.z, 0, h.z - z0 - size)) < HEAL.reach);
    return { any: near.length > 0, spreading: near.some((h) => now - h.woken < HEAL.seconds * 1000) };
  }

  /** The healed land nearest to a place: its middle, and how far its grass reaches by now. None within `within` metres of its edge: null. */
  haven(x: number, z: number, within: number, now = Date.now()): { x: number; z: number; reach: number } | null {
    let best: { x: number; z: number; reach: number } | null = null, near = within;
    for (const h of this.hollows) {
      const reach = HealedLand.front(h, now) - HEAL.edge, d = Math.hypot(x - h.x, z - h.z) - reach;
      if (reach < 8 || d > near) continue;
      near = d;
      best = { x: h.x, z: h.z, reach };
    }
    return best;
  }

  /** Life at a place, 0 drained .. 1 healed. */
  at(x: number, z: number, now = Date.now()): number {
    let life = 0;
    for (const h of this.hollows) {
      const d = Math.hypot(x - h.x, z - h.z), front = HealedLand.front(h, now);
      if (d >= front) continue;
      life = Math.max(life, 1 - ease(front - HEAL.edge, front, d + uneven(x, z) * HEAL.ragged));
    }
    return life;
  }
}

export const healedLand = new HealedLand();
if (typeof window !== 'undefined') (window as unknown as { __healedLand?: HealedLand }).__healedLand = healedLand;
