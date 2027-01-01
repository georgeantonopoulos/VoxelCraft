/** Sticks laid in a fire catch and burn away. Pure; `FireFeeding.tsx` asks it. */
export const FEED = { /** Lying this near the middle of it (m). */ reach: 0.46, /** Or its end this near. */ end: 0.27, low: -0.3, high: 0.45, /** Seconds until it burns. */ catches: 1.5, /** Until nothing is left. */ burns: 14 } as const;

interface At { id: string; x: number; y: number; z: number }
/** Which way it lies, and half its length: one end in the coals is enough. */
interface Lying extends At { along?: { x: number; y: number; z: number }; half?: number }

const inside = (f: At, s: Lying): boolean => {
  const a = s.along ?? { x: 0, y: 0, z: 0 }, flat = a.x * a.x + a.z * a.z, h = s.half ?? 0;
  const t = flat > 1e-6 ? Math.max(-h, Math.min(h, ((f.x - s.x) * a.x + (f.z - s.z) * a.z) / flat)) : 0;
  const y = s.y + a.y * t - f.y;
  return (Math.hypot(s.x - f.x, s.z - f.z) < FEED.reach || Math.hypot(s.x + a.x * t - f.x, s.z + a.z * t - f.z) < FEED.end) && y > FEED.low && y < FEED.high;
};

export class Feeding {
  private readonly lying = new Map<string, { fire: string; since: number; caught: boolean }>();

  /** One look: which sticks have just caught (and in what fire), which are burnt up. */
  look(fires: readonly At[], sticks: readonly Lying[], now: number): { caught: { stick: string; fire: string }[]; gone: { stick: string; fire: string }[] } {
    const caught: { stick: string; fire: string }[] = [], gone: { stick: string; fire: string }[] = [], here = new Set<string>();
    for (const s of sticks) {
      const f = fires.find((o) => inside(o, s));
      if (!f) continue;
      here.add(s.id);
      const was = this.lying.get(s.id);
      if (!was || was.fire !== f.id) { this.lying.set(s.id, { fire: f.id, since: now, caught: false }); continue; }
      if (!was.caught && now - was.since >= FEED.catches) { was.caught = true; caught.push({ stick: s.id, fire: f.id }); }
      if (now - was.since >= FEED.burns) { this.lying.delete(s.id); gone.push({ stick: s.id, fire: f.id }); }
    }
    // Taken out again in time: a stick as before.
    for (const id of this.lying.keys()) if (!here.has(id)) this.lying.delete(id);
    return { caught, gone };
  }
}
