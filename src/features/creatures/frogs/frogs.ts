/**
 * Frogs of the bank, pure rules (tests `frogs.test.ts`). They sit a step from
 * still or slow water, breathe, hop a little. Who comes too near sends them
 * into it, one after another; they lie hidden, put up two eyes, and climb out
 * again. From dusk on, and in rain, they sing: one begins, the others fall in,
 * and all are silent as soon as somebody walks up.
 */
export type FrogState = 'sit' | 'leap' | 'dive' | 'hide' | 'float';

export interface Frog {
  x: number; y: number; z: number; yaw: number;
  /** Its own number, 0..1: colour, size, voice. */
  own: number;
  state: FrogState;
  /** Seconds in this state, and until it does something of its own accord. */
  t: number; next: number;
  /** A leap or a dive: from, to, how long it takes. */
  from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; lasts: number;
  /** 0 folded .. 1 stretched out. */
  stretch: number;
  /** Up (1) or down (-1) along its path, for the lie of its body. */
  climb: number;
  /** Seconds left of the call it is giving, 0: silent; and until it may give another. */
  call: number; rest: number;
  /** Where it climbed out last: it comes back there. */
  home: { x: number; z: number };
  /** Off to the water: the next leap goes there without a wait. */
  scared: boolean;
}

export interface FrogWorld {
  ground: (x: number, z: number) => number;
  /** Metres of standing water here, 0 or less on dry land. */
  depth: (x: number, z: number) => number;
  /** Height of the water. */
  top: number;
  /** Is the way between two places free of trunks, walls and stones? */
  free: (x: number, z: number) => boolean;
  /** 0 bare .. 1 deep in grass: there nobody would see one, and it could not leap. */
  grass: (x: number, z: number) => number;
  player: { x: number; z: number; y: number; speed: number; low: boolean };
  /** 0 by day .. 1 when they sing. */
  song: number;
  splash: (x: number, z: number, loud: number) => void;
  croak: (f: Frog) => void;
  rand: () => number;
}

export const FROG = {
  /** How near one may come (m): crouched, walking, running. */
  bold: [0.9, 2.1, 4.2], hush: 7,
  /** Longest leap (m), its height as a share of its length, and its speed (m/s). */
  leap: 0.95, high: 0.34, speed: 2.5,
  /** Metres it may sit from the water, and above it. */
  bank: 1.6, above: 0.5, grass: 0.3,
  hide: [9, 22], float: [5, 14], call: 0.62,
} as const;

export const makeFrog = (x: number, y: number, z: number, yaw: number, rand: () => number): Frog => ({
  x, y, z, yaw, own: rand(), state: 'sit', t: 0, next: 2 + rand() * 12, from: { x, y, z }, to: { x, y, z }, lasts: 1, stretch: 0, climb: 0, call: 0, rest: rand() * 6, home: { x, z }, scared: false,
});

/** One that hangs in the water with its eyes out; it climbs out at `home`, or stays in the shallows if that is in the water. */
export const makeFloater = (x: number, top: number, z: number, home: { x: number; z: number }, rand: () => number): Frog => ({ ...makeFrog(x, top, z, rand() * 6.283, rand), state: 'float', stretch: 0.45, next: 10 + rand() * 40, home });

/** Nothing solid in the way of the first leap there. */
const clear = (w: Pick<FrogWorld, 'free'>, x: number, z: number, tx: number, tz: number): boolean => {
  const d = Math.hypot(tx - x, tz - z), far = Math.min(d, FROG.leap);
  for (let s = 0.2; s < far + 0.2; s += 0.2) { const k = Math.min(s, far) / Math.max(d, 1e-3); if (!w.free(x + (tx - x) * k, z + (tz - z) * k)) return false; }
  return true;
};

/** The way to the nearest water one can leap to, looked for in rings; null: none within reach. */
export const waterFrom = (w: Pick<FrogWorld, 'depth' | 'free'>, x: number, z: number, reach: number, deep = 0.12, away?: { x: number; z: number }): { x: number; z: number; d: number } | null => {
  for (let d = 0.25; d <= reach; d += 0.25) {
    let best: { x: number; z: number; d: number } | null = null, most = -Infinity;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (w.depth(px, pz) < deep) continue;
      const far = away ? Math.hypot(px - away.x, pz - away.z) : 0;
      if (far > most && clear(w, x, z, px, pz)) { most = far; best = { x: px, z: pz, d }; }
    }
    if (best) return best;
  }
  return null;
};

/** May one hang here? Shallow water with land close by. */
export const shallow = (w: Pick<FrogWorld, 'depth' | 'free'>, x: number, z: number): boolean => {
  const d = w.depth(x, z);
  if (d < 0.15 || d > 1.1 || !w.free(x, z)) return false;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; if (w.depth(x + Math.sin(a) * 1.5, z + Math.cos(a) * 1.5) <= 0) return true; }
  return false;
};

/** May a frog sit here? Dry, low, level enough, and water a leap or two away. */
export const seat = (w: Pick<FrogWorld, 'ground' | 'depth' | 'top' | 'free' | 'grass'>, x: number, z: number): boolean => {
  const y = w.ground(x, z), e = 0.3;
  if (y < w.top + 0.03 || y > w.top + FROG.above || w.grass(x, z) > FROG.grass || !w.free(x, z)) return false;
  if (Math.hypot(w.ground(x + e, z) - w.ground(x - e, z), w.ground(x, z + e) - w.ground(x, z - e)) > 0.42) return false;
  return !!waterFrom(w, x, z, FROG.bank);
};

const turnTo = (f: Frog, x: number, z: number): void => { f.yaw = Math.atan2(x - f.x, z - f.z); };
const go = (f: Frog, state: FrogState, next = 0): void => { f.state = state; f.t = 0; f.next = next; };
const within = ([a, b]: readonly [number, number] | readonly number[], rand: () => number): number => a + (b - a) * rand();

/** Off it goes: to a place, or as far towards it as one leap takes it. */
const leapTo = (f: Frog, w: FrogWorld, x: number, z: number): void => {
  const d = Math.hypot(x - f.x, z - f.z), k = Math.min(1, FROG.leap / Math.max(d, 1e-3)), tx = f.x + (x - f.x) * k, tz = f.z + (z - f.z) * k;
  turnTo(f, x, z);
  f.from = { x: f.x, y: f.y, z: f.z };
  f.to = { x: tx, y: w.depth(tx, tz) > 0.05 ? w.top : w.ground(tx, tz), z: tz };
  f.lasts = 0.16 + Math.hypot(tx - f.x, tz - f.z) / FROG.speed;
  f.call = 0;
  go(f, 'leap');
};

/** Under water: a few kicks that way, along the bed. */
const diveTo = (f: Frog, w: FrogWorld, x: number, z: number, up: boolean, lasts: number): void => {
  turnTo(f, x, z);
  f.from = { x: f.x, y: f.y, z: f.z };
  f.to = { x, y: up ? w.top : Math.min(w.ground(x, z) + 0.03, w.top - 0.05), z };
  f.lasts = lasts;
  go(f, 'dive');
};

export function updateFrog(f: Frog, w: FrogWorld, dt: number): void {
  const p = w.player, away = Math.hypot(p.x - f.x, p.z - f.z), near = Math.abs(p.y - f.y) > 4 ? Infinity : away, { rand } = w;
  const bold = FROG.bold[p.speed > 5 ? 2 : p.low || p.speed < 0.4 ? 0 : 1] * (0.8 + 0.4 * f.own);
  f.t += dt; f.rest -= dt;
  f.call = Math.max(0, f.call - dt);
  const alarmed = near < bold;

  if (f.state === 'leap') {
    const k = Math.min(1, f.t / f.lasts), far = Math.hypot(f.to.x - f.from.x, f.to.z - f.from.z);
    f.x = f.from.x + (f.to.x - f.from.x) * k; f.z = f.from.z + (f.to.z - f.from.z) * k;
    f.y = f.from.y + (f.to.y - f.from.y) * k + 4 * k * (1 - k) * far * FROG.high;
    f.climb = (1 - 2 * k) * 0.9;
    f.stretch = Math.min(1, k * 7) * (1 - Math.max(0, (k - 0.62) / 0.38) * 0.85);
    if (k < 1) return;
    f.stretch = 0; f.climb = 0;
    if (w.depth(f.x, f.z) > 0.05) {
      w.splash(f.x, f.z, 0.5 + 0.5 * f.own);
      // On from there, away from whoever it was.
      const a = f.scared ? Math.atan2(f.x - p.x, f.z - p.z) + (rand() - 0.5) * 1.2 : f.yaw;
      let d = 1.2 + rand() * 1.6;
      while (d > 0.3 && w.depth(f.x + Math.sin(a) * d, f.z + Math.cos(a) * d) < 0.1) d -= 0.3;
      // Whoever comes out of the water leaves only the land behind it: then straight down, where it is.
      if (w.depth(f.x + Math.sin(a) * d, f.z + Math.cos(a) * d) < 0.1) d = 0;
      f.scared = false;
      diveTo(f, w, f.x + Math.sin(a) * d, f.z + Math.cos(a) * d, false, 0.5 + d * 0.7);
      return;
    }
    go(f, 'sit', f.scared ? 0.08 + rand() * 0.15 : 3 + rand() * 14);
    if (!f.scared) f.home = { x: f.x, z: f.z };
    return;
  }

  if (f.state === 'dive') {
    const k = Math.min(1, f.t / f.lasts), e = k * (2 - k);
    f.x = f.from.x + (f.to.x - f.from.x) * e; f.z = f.from.z + (f.to.z - f.from.z) * e;
    const bed = w.ground(f.x, f.z) + 0.03;
    f.y = Math.min(w.top, Math.max(bed, f.from.y + (f.to.y - f.from.y) * Math.min(1, e * 1.4)));
    f.climb = Math.max(-0.6, Math.min(0.6, (f.to.y - f.from.y) * 1.2)) * (1 - k);
    // Kicks and glides.
    const kick = (f.t * 1.9) % 1;
    f.stretch = k > 0.94 ? 0.2 : kick < 0.3 ? kick / 0.3 : 1 - (kick - 0.3) * 0.9;
    if (k < 1) return;
    f.climb = 0;
    if (f.to.y >= w.top - 1e-3) { f.stretch = 0.45; go(f, 'float', within(FROG.float, rand)); }
    else { f.stretch = 0.12; go(f, 'hide', within(FROG.hide, rand)); }
    return;
  }

  if (f.state === 'hide') {
    if (f.t < f.next) return;
    if (near < FROG.bold[2]) { f.next = f.t + 3; return; }
    diveTo(f, w, f.x + (f.home.x - f.x) * 0.3, f.z + (f.home.z - f.z) * 0.3, true, 0.9);
    if (w.depth(f.to.x, f.to.z) < 0.08) { f.to.x = f.x; f.to.z = f.z; }
    return;
  }

  if (f.state === 'float') {
    f.y = w.top; // it rides on the water
    if (alarmed) { const a = Math.atan2(f.x - p.x, f.z - p.z); const x = f.x + Math.sin(a), z = f.z + Math.cos(a), wet = w.depth(x, z) > 0.1; diveTo(f, w, wet ? x : f.x, wet ? z : f.z, false, 0.7); return; }
    if (f.t >= f.next && w.depth(f.home.x, f.home.z) > 0.05) {
      // It lives in the shallows: under, and up again a little further on.
      const a = rand() * Math.PI * 2, d = 0.6 + rand() * 1.6, x = f.home.x + Math.sin(a) * d, z = f.home.z + Math.cos(a) * d;
      f.t = 0; f.next = within(FROG.float, rand);
      if (f.call <= 0 && shallow(w, x, z)) diveTo(f, w, x, z, true, 0.6 + Math.hypot(x - f.x, z - f.z) * 0.8);
      return;
    }
    if (f.t >= f.next) {
      const d = Math.hypot(f.home.x - f.x, f.home.z - f.z);
      if (d < FROG.leap) leapTo(f, w, f.home.x, f.home.z);
      else { const k = (d - FROG.leap * 0.7) / d, x = f.x + (f.home.x - f.x) * k, z = f.z + (f.home.z - f.z) * k; if (w.depth(x, z) > 0.05) { diveTo(f, w, x, z, true, d * 0.8); } else leapTo(f, w, f.home.x, f.home.z); }
      return;
    }
  }

  // --- On the bank (or floating with only its eyes out): it looks, sings, moves a little. ---
  if (f.state === 'sit') {
    f.y = w.ground(f.x, f.z);
    if (alarmed) f.scared = true;
    if (f.scared && f.t >= Math.min(f.next, 0.1 + 0.25 * f.own)) {
      const to = waterFrom(w, f.x, f.z, 4, 0.12, p);
      if (to) { const k = (to.d + 0.25) / to.d; leapTo(f, w, f.x + (to.x - f.x) * k, f.z + (to.z - f.z) * k); return; }
      f.scared = false;
    }
    if (!f.scared && f.t >= f.next) {
      f.t = 0; f.next = 4 + rand() * 16;
      const a = rand() * Math.PI * 2, d = 0.2 + rand() * 0.4, x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d;
      if (f.call <= 0 && rand() < 0.4 && seat(w, x, z) && clear(w, f.x, f.z, x, z)) { leapTo(f, w, x, z); return; }
    }
  }
}

/** The song: who calls next. One voice draws the next within a breath; then all rest a while. */
export class Chorus {
  private wait = 0; private left = 0;
  update(frogs: readonly Frog[], w: FrogWorld, dt: number): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    const p = w.player, able = frogs.filter((f) => (f.state === 'sit' || f.state === 'float') && !f.scared && f.call <= 0 && f.rest <= 0
      && Math.hypot(p.x - f.x, p.z - f.z) > (p.speed < 0.4 ? 1.5 : FROG.hush));
    if (w.song < 0.05 || able.length === 0) { this.wait = 1; this.left = 0; return; }
    if (this.left <= 0) this.left = 5 + Math.floor(w.rand() * 14 * w.song);
    const f = able[Math.floor(w.rand() * able.length)];
    f.call = FROG.call; f.rest = 1.1 + w.rand() * 2.2;
    w.croak(f);
    this.wait = --this.left > 0 ? 0.18 + w.rand() * 0.75 : (4 + w.rand() * 14) / Math.max(0.2, w.song);
  }
}
