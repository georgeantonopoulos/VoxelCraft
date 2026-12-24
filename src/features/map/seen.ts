/**
 * What the player has been near: 16 m squares, one bit each, kept in blocks of
 * 16 x 16. A walk across ten kilometres is a few kilobytes.
 */

/** Side of a square (m). */
export const CELL = 16;
const SIDE = 16, BYTES = (SIDE * SIDE) / 8;

/** One number for a square. */
export const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
export const cellAt = (x: number, z: number): number => cellKey(Math.floor(x / CELL), Math.floor(z / CELL));

export class SeenLand {
  private blocks = new Map<string, Uint8Array>();
  /** Squares seen in all. */
  count = 0;

  private find(cx: number, cz: number, make: boolean): [Uint8Array, number] | null {
    const bx = Math.floor(cx / SIDE), bz = Math.floor(cz / SIDE), key = `${bx},${bz}`;
    let block = this.blocks.get(key);
    if (!block) {
      if (!make) return null;
      this.blocks.set(key, block = new Uint8Array(BYTES));
    }
    return [block, (cx - bx * SIDE) + (cz - bz * SIDE) * SIDE];
  }

  private hasCell(cx: number, cz: number): boolean {
    const f = this.find(cx, cz, false);
    return !!f && (f[0][f[1] >> 3] & (1 << (f[1] & 7))) !== 0;
  }

  has(key: number): boolean { return this.hasCell(Math.floor(key / 65536) - 32768, (key % 65536) - 32768); }
  at(x: number, z: number): boolean { return this.hasCell(Math.floor(x / CELL), Math.floor(z / CELL)); }

  /** Marks everything within `reach` metres as seen; returns what is new, the nearest first. */
  look(x: number, z: number, reach: number): number[] {
    const news: [number, number][] = [], n = Math.ceil(reach / CELL), ox = Math.floor(x / CELL), oz = Math.floor(z / CELL);
    for (let cz = oz - n; cz <= oz + n; cz++) for (let cx = ox - n; cx <= ox + n; cx++) {
      const d = Math.hypot((cx + 0.5) * CELL - x, (cz + 0.5) * CELL - z);
      if (d > reach || this.hasCell(cx, cz)) continue;
      const [block, bit] = this.find(cx, cz, true)!;
      block[bit >> 3] |= 1 << (bit & 7);
      this.count++;
      news.push([d, cellKey(cx, cz)]);
    }
    return news.sort((a, b) => a[0] - b[0]).map(([, k]) => k);
  }

  /** Whether anything in this rectangle of the world has been seen. */
  any(x0: number, z0: number, x1: number, z1: number): boolean {
    for (let cz = Math.floor(z0 / CELL); cz * CELL < z1; cz++) for (let cx = Math.floor(x0 / CELL); cx * CELL < x1; cx++) if (this.hasCell(cx, cz)) return true;
    return false;
  }

  /** The rectangle that holds all that was seen. */
  bounds(): { x0: number; z0: number; x1: number; z1: number } {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [key, block] of this.blocks) {
      const [bx, bz] = key.split(',').map(Number);
      for (let bit = 0; bit < SIDE * SIDE; bit++) if (block[bit >> 3] & (1 << (bit & 7))) {
        const cx = bx * SIDE + (bit % SIDE), cz = bz * SIDE + Math.floor(bit / SIDE);
        x0 = Math.min(x0, cx); z0 = Math.min(z0, cz); x1 = Math.max(x1, cx + 1); z1 = Math.max(z1, cz + 1);
      }
    }
    return x0 > x1 ? { x0: 0, z0: 0, x1: 0, z1: 0 } : { x0: x0 * CELL, z0: z0 * CELL, x1: x1 * CELL, z1: z1 * CELL };
  }

  save(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, block] of this.blocks) out[key] = btoa(String.fromCharCode(...block));
    return out;
  }

  static load(saved: unknown): SeenLand {
    const land = new SeenLand();
    if (!saved || typeof saved !== 'object') return land;
    for (const [key, text] of Object.entries(saved)) {
      if (!/^-?\d+,-?\d+$/.test(key) || typeof text !== 'string') continue;
      try {
        const raw = atob(text);
        if (raw.length !== BYTES) continue;
        const block = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        land.blocks.set(key, block);
        for (const b of block) for (let i = b; i; i &= i - 1) land.count++;
      } catch { /* not ours: that corner is simply drawn again */ }
    }
    return land;
  }
}
