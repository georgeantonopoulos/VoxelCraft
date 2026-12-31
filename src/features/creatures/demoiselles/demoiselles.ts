/**
 * Demoiselles: slender dark-winged dragonflies of slow rivers. They sit on the
 * flowers of the bank, wings folded, flick them open, dart out over the water
 * and come back; two males that meet whirl round each other and part. By night
 * and in rain they sit it out. Whoever holds something out and keeps quite
 * still may have one settle on it. Pure rules; the world is asked through `FlyWorld`.
 */
export const FLY = {
  /** Speeds (m/s): there and back, startled; and how hard they turn (m/s2). */
  goes: 1.7, flees: 3, turns: 11,
  sits: [4, 13] as const, sally: [0.6, 2.2] as const,
  /** Somebody walking frightens one this near (m), somebody running from further. */
  near: 0.95, wide: 2.8, fast: 2.6,
  /** A perch that moves faster than this shakes it off (m/s). */
  shaken: 0.55,
  /** How still the hand has to be (s), how far one comes to it (m), how often it is chosen. */
  still: 6, comes: 12, taken: 0.45,
  /** Males this near each other in the air begin to whirl; how long, how wide, and rest until the next. */
  meets: 1.5, whirl: [2.6, 4.6] as const, round: 0.17, rest: 20,
  /** Wing beats in a second, and least height over water or ground (m). */
  beats: 13, over: 0.16,
  /** With nothing left to sit on it looks for so long, over the water, before it is gone (s). */
  looks: 25,
} as const;

export interface Place { x: number; y: number; z: number }
/** Something to sit on: where its top is now, or null once it is gone. */
export interface Perch { at: () => Place | null; hand?: boolean; key: string }
export interface Demoiselle {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number;
  /** Its own number, 0..1. */
  own: number; male: boolean;
  state: 'sit' | 'fly' | 'whirl';
  /** Seconds left of what it does, and until it may whirl again. */
  left: number; rest: number;
  perch: Perch; sits: Place;
  /** Places on its way, before the perch. */
  way: Place[]; fear: number;
  /** Seconds since it had anything to sit on, and until it looks again. */
  lost: number; look: number;
  /** 1 wings shut over its back, 0 beating; seconds until the next flick; where in the beat. */
  fold: number; flick: number; beat: number;
  with: Demoiselle | null; mid: Place | null; turn: number;
}
export interface FlyWorld {
  /** Top of ground or water. */
  floor: (x: number, z: number) => number;
  /** A free thing to sit on near a place, by the water. */
  perch: (x: number, z: number) => Perch | null;
  /** A place just over the water near by. */
  water: (x: number, z: number) => Place | null;
  /** What a still player holds out, and whether one has it already. */
  hand: Perch | null; taken: boolean;
  player: { x: number; y: number; z: number; speed: number };
  /** Sunny and dry: they fly. */
  awake: boolean;
  rand: () => number;
}

const between = (r: readonly [number, number], k: number): number => r[0] + (r[1] - r[0]) * k;
const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const makeDemoiselle = (perch: Perch, at: Place, male: boolean, rand: () => number): Demoiselle => ({
  x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, yaw: rand() * 6.283, pitch: 0.2, own: rand(), male, state: 'sit', left: between(FLY.sits, rand()), rest: rand() * FLY.rest,
  perch, sits: { ...at }, way: [], fear: 0, lost: 0, look: 0, fold: 1, flick: 1 + rand() * 4, beat: rand() * 6.283, with: null, mid: null, turn: 0,
});

/** Off to another perch, or round over the water and back to this one. */
const leave = (f: Demoiselle, w: FlyWorld, frightened = false): void => {
  const p = w.player, away = Math.atan2(f.x - p.x, f.z - p.z);
  f.state = 'fly'; f.way = []; f.fear = frightened ? 1.6 : 0; f.vy = Math.max(f.vy, 0.7);
  if (frightened) f.way.push({ x: f.x + Math.sin(away) * 2.4, y: f.y + 0.7, z: f.z + Math.cos(away) * 2.4 });
  const h = w.hand;
  const to = h?.at();
  if (!frightened && !f.perch.hand && h && to && !w.taken && Math.hypot(to.x - f.x, to.y - f.y, to.z - f.z) < FLY.comes && w.rand() < FLY.taken) { f.perch = h; w.taken = true; return; }
  if (!frightened || !f.perch.at() || f.perch.hand) {
    const over = w.water(f.x, f.z);
    if (over) { over.y += between(FLY.sally, w.rand()) * 0.35; f.way.push(over); }
  }
  // Mostly back to where it sat: that place is its own.
  if (frightened || f.perch.hand || !f.perch.at() || w.rand() < 0.35) f.perch = w.perch(f.x + (frightened ? Math.sin(away) * 4 : 0), f.z + (frightened ? Math.cos(away) * 4 : 0)) ?? f.perch;
};

const part = (f: Demoiselle, w: FlyWorld): void => { f.state = 'fly'; f.with = f.mid = null; f.rest = FLY.rest * (0.7 + w.rand()); f.way = []; if (!f.perch.at()) f.perch = w.perch(f.x, f.z) ?? f.perch; };

/** One moment of one of them. Says false when it has nowhere left to go. */
export function updateDemoiselle(f: Demoiselle, w: FlyWorld, dt: number): boolean {
  const p = w.player, d = Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z);
  f.rest -= dt; f.fear = Math.max(0, f.fear - dt);
  const scared = !f.perch.hand && (d < FLY.near || (d < FLY.wide && p.speed > FLY.fast));
  if (f.state === 'sit') {
    const at = f.perch.at(), moved = at ? Math.hypot(at.x - f.sits.x, at.y - f.sits.y, at.z - f.sits.z) : 0;
    if (!at || moved > FLY.shaken * Math.max(dt, 1 / 120) || scared) { leave(f, w, scared || !!f.perch.hand); return true; }
    f.x = f.sits.x = at.x; f.y = f.sits.y = at.y; f.z = f.sits.z = at.z; f.vx = f.vy = f.vz = 0;
    f.pitch += (0.22 - f.pitch) * (1 - Math.exp(-dt * 6));
    // Shut, and now and then opened for a moment and clapped together again.
    f.flick -= dt;
    if (f.flick < -0.42) f.flick = 1.5 + w.rand() * 5;
    f.fold += ((f.flick < 0 && w.awake ? 0.3 : 1) - f.fold) * (1 - Math.exp(-dt * (f.flick < 0 ? 16 : 9)));
    if (w.awake) f.left -= dt;
    if (f.left < 0) leave(f, w);
    return true;
  }
  f.fold *= Math.exp(-dt * 14); f.beat += dt * FLY.beats * 6.283 * (0.9 + 0.2 * f.own);
  if (f.state === 'whirl') {
    const o = f.with, m = f.mid;
    if (!o || !m || o.with !== f || f.left < 0 || scared) { if (o) part(o, w); part(f, w); if (scared) leave(f, w, true); return true; }
    f.left -= dt; f.turn += dt * 7.5;
    // Round one another, rising a little; both read the same middle, and each keeps its own side of it.
    const x = m.x + Math.sin(f.turn) * FLY.round, z = m.z + Math.cos(f.turn) * FLY.round, y = Math.max(m.y + Math.sin(f.turn * 0.31) * 0.05, w.floor(m.x, m.z) + 0.25);
    m.y += dt * 0.06;
    const k = 1 - Math.exp(-dt * 9), lx = f.x, ly = f.y, lz = f.z;
    f.x += (x - f.x) * k; f.y += (y - f.y) * k; f.z += (z - f.z) * k;
    f.vx = (f.x - lx) / dt; f.vy = (f.y - ly) / dt; f.vz = (f.z - lz) / dt;
    // Each faces the other.
    f.yaw += angle(Math.atan2(m.x - f.x, m.z - f.z) - f.yaw) * (1 - Math.exp(-dt * 12)); f.pitch += (0.5 - f.pitch) * (1 - Math.exp(-dt * 5));
    return true;
  }
  // The hand moved before it got there: it was no reed.
  let to = f.perch.hand && w.hand !== f.perch ? null : f.perch.at();
  if (to) f.lost = 0;
  else {
    // It flies about over the water and looks for another place; it does not vanish.
    f.lost += dt; f.look -= dt;
    if (f.look < 0) { f.look = 0.4; const next = w.perch(f.x, f.z); if (next) f.perch = next; to = next?.at() ?? null; }
    if (f.lost > FLY.looks) return false;
    if (!to) { if (!f.way.length) f.way.push(w.water(f.x, f.z) ?? { x: f.x + (w.rand() - 0.5) * 3, y: w.floor(f.x, f.z) + 0.6, z: f.z + (w.rand() - 0.5) * 3 }); to = f.way[0]; }
  }
  if (scared && f.fear < 0.4) { leave(f, w, true); to = f.perch.at() ?? to; }
  // Land may rise higher than where it meant to go.
  if (f.way.length) f.way[0].y = Math.max(f.way[0].y, w.floor(f.way[0].x, f.way[0].z) + FLY.over + 0.05);
  const last = !f.way.length, goal = last ? to : f.way[0];
  const dx = goal.x - f.x, dz = goal.z - f.z, flat = Math.hypot(dx, dz);
  // From above onto the perch.
  const high = last ? to.y + Math.min(0.22, Math.max(0, flat - 0.03) * 0.7) : goal.y, dy = high - f.y, far = Math.hypot(dx, dy, dz);
  if (last && far < 0.022) { f.state = 'sit'; f.sits = { ...to }; f.x = to.x; f.y = to.y; f.z = to.z; f.left = between(FLY.sits, w.rand()) * (f.perch.hand ? 1.6 : 1); f.flick = 0.5 + w.rand() * 2; return true; }
  if (!last && far < 0.3) f.way.shift();
  const pace = f.fear > 0 ? FLY.flees : Math.min(FLY.goes, last ? 0.12 + far * 2.4 : 9), now = f.beat / (FLY.beats * 6.283), loose = Math.min(1, far * 1.2) * 0.75;
  // They dance through the air, never in a line.
  const wx = (dx / (far || 1)) * pace + Math.sin(now * 5.1 + f.own * 40) * loose, wy = (dy / (far || 1)) * pace + Math.sin(now * 6.7 + f.own * 23) * loose * 0.6, wz = (dz / (far || 1)) * pace + Math.cos(now * 4.3 + f.own * 31) * loose;
  const ax = wx - f.vx, ay = wy - f.vy, az = wz - f.vz, a = Math.hypot(ax, ay, az), k = Math.min(1, (FLY.turns * dt) / Math.max(a, 1e-6));
  f.vx += ax * k; f.vy += ay * k; f.vz += az * k;
  f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
  const least = w.floor(f.x, f.z) + FLY.over;
  if (f.y < least && !(last && flat < 0.5)) { f.y += (least - f.y) * (1 - Math.exp(-dt * 12)); f.vy = Math.max(f.vy, 0); }
  if (Math.hypot(f.vx, f.vz) > 0.15) f.yaw += angle(Math.atan2(f.vx, f.vz) - f.yaw) * (1 - Math.exp(-dt * 9));
  f.pitch += (Math.max(-0.2, Math.min(0.6, 0.18 + f.vy * 0.3)) - f.pitch) * (1 - Math.exp(-dt * 6));
  return true;
}

/** Two males that meet in the air. */
export function meet(all: readonly Demoiselle[], w: FlyWorld): void {
  if (!w.awake) return;
  for (const a of all) if (a.male && a.state === 'fly' && a.rest < 0 && a.fear <= 0 && !a.perch.hand) for (const b of all) {
    // One that sits by its water takes up the challenge too, but not at once again.
    if (b === a || !b.male || b.perch.hand || b.fear > 0 || b.rest > 0 || b.state === 'whirl' || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > FLY.meets) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.15, z: (a.z + b.z) / 2 }, t = between(FLY.whirl, w.rand()), turn = Math.atan2(a.x - mid.x, a.z - mid.z);
    a.state = b.state = 'whirl'; a.with = b; b.with = a; a.mid = mid; b.mid = mid; a.left = b.left = t; a.turn = turn; b.turn = turn + Math.PI;
    return;
  }
}
