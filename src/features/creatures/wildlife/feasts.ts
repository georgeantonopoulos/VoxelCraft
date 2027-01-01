/** What is laid out for the birds in this world, how much of it they have eaten, and how well they know who lays it (`feast.ts` holds the rules). */
import { create } from 'zustand';
import { ItemType } from '@/types';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { FEAST, nerveOf, type Feast } from './feast';

/** Seconds an answer about a place holds (a roof goes up, land gets its ground), and for how long a flock that no longer asks keeps others away. */
const HOLDS = 4, CLAIMS = 6;
/** What has not left its place (m) for this long (s) lies still; its speed does not say so, for on a round log it rocks. */
const STAYS = 0.06, RESTED = 1;

export const feastsKey = (seed: number, worldType: string): string => `vc-birds-v1-${seed}:${worldType}`;
/** Straight down onto whatever lies there, and what hangs over it: both in metres over the ground's zero, or null. */
export interface Feel { down(x: number, y: number, z: number): number | null; roofed(x: number, y: number, z: number): boolean }

/** Whether the berries in the hand would be laid here, not eaten: for the touch button. */
export const useBirdTable = create<{ lays: boolean }>(() => ({ lays: false }));

class Feasts {
  meals = 0;
  private key: string | null = null;
  private pecked = new Map<string, number>();
  private known = new Map<string, { f: Feast | null; x: number; y: number; z: number; at: number }>();
  private rest = new Map<string, { x: number; y: number; z: number; at: number }>();
  /** One flock to a handful. */
  private claims = new Map<string, { who: object; at: number }>();
  feel: Feel | null = null;

  bind(seed: number, worldType: string): () => void {
    this.key = feastsKey(seed, worldType); this.pecked.clear(); this.known.clear(); this.claims.clear(); this.rest.clear();
    let n = 0;
    try { n = Number(window.localStorage.getItem(this.key)); } catch { /* no storage: they do not know anybody yet */ }
    this.meals = Number.isFinite(n) && n > 0 ? Math.min(99, Math.floor(n)) : 0;
    return () => { this.key = null; };
  }

  get nerve(): number { return nerveOf(this.meals); }

  /** The nearest handful that lies still under the sky and that no other flock is after; `keep`: only the one they are at. */
  near(x: number, z: number, reach: number, who: object, keep?: string, now = performance.now() / 1000): Feast | null {
    let best: Feast | null = null, least = reach;
    for (const item of usePhysicsItemStore.getState().items) {
      if (item.type !== ItemType.BERRIES || item.carried || keep && item.id !== keep) continue;
      const claim = this.claims.get(item.id);
      if (claim && claim.who !== who && now - claim.at < CLAIMS) continue;
      const body = physicsItemBodies.get(item.id)?.();
      if (!body?.isValid()) continue;
      const p = body.translation(), d = keep ? 0 : Math.hypot(p.x - x, p.z - z);
      let r = this.rest.get(item.id);
      if (!r || Math.hypot(r.x - p.x, r.y - p.y, r.z - p.z) > STAYS) this.rest.set(item.id, r = { x: p.x, y: p.y, z: p.z, at: now });
      if (d > least || now - r.at < RESTED) continue;
      let k = this.known.get(item.id);
      if (!k || now - k.at > HOLDS || Math.hypot(k.x - p.x, k.y - p.y, k.z - p.z) > STAYS) this.known.set(item.id, k = { f: this.look(item.id, p), x: p.x, y: p.y, z: p.z, at: now });
      if (k.f) { best = k.f; least = d; }
    }
    if (best) this.claims.set(best.id, { who, at: now });
    return best;
  }

  private look(id: string, p: { x: number; y: number; z: number }): Feast | null {
    const { feel } = this;
    if (!feel || feel.roofed(p.x, p.y, p.z)) return null;
    const seats: { x: number; y: number; z: number }[] = [];
    for (const r of [0.2, 0.3]) for (let k = 0; k < 10; k++) {
      const w = k * 0.6283 + r * 9, x = p.x + Math.cos(w) * r, z = p.z + Math.sin(w) * r, y = feel.down(x, p.y + 0.3, z);
      if (y !== null && Math.abs(y - p.y) < 0.1 && seats.every((s) => Math.hypot(s.x - x, s.z - z) > 0.24)) seats.push({ x, y, z });
    }
    return seats.length ? { id, x: p.x, y: p.y, z: p.z, seats } : null;
  }

  /** So long somebody has pecked at it; true when that was the last of it. */
  peck(id: string, dt: number): boolean {
    const n = (this.pecked.get(id) ?? 0) + dt;
    this.pecked.set(id, n);
    if (n < FEAST.handful) return false;
    this.pecked.delete(id); this.known.delete(id); this.claims.delete(id); this.rest.delete(id);
    usePhysicsItemStore.getState().removeItem(id);
    this.meals = Math.min(99, this.meals + 1);
    try { if (this.key) window.localStorage.setItem(this.key, String(this.meals)); } catch { /* kept for this visit only */ }
    return true;
  }
}
export const feasts = new Feasts();
if (typeof window !== 'undefined') (window as unknown as { __feasts?: Feasts }).__feasts = feasts;
