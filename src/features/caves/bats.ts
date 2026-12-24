/**
 * Bats. A colony hangs from the roof of a cave near its mouth and sleeps the day
 * away, wings folded. Come close, or bring a light, and they stir, then take to
 * the air inside the cave until it is quiet again. At dusk they stream out, one
 * behind another, and hunt over water, meadow and round any fire, where the
 * insects are. Where a cave has no mouth they squeeze through a crack in its
 * thinnest roof, so whoever sees them rise from the ground knows what lies under
 * it; dig there, and they take the opening instead. Before the sun is up they are home, each at its own place. A
 * heavy rain keeps them in. Pure: the world is asked through `BatWorld`.
 */

export interface P3 { x: number; y: number; z: number }
export interface Perch extends P3 { nx: number; ny: number; nz: number }

export const BATS = {
  /** Bats in a colony (fewest, most), how wide it hangs and how close to each other (metres). */
  many: [26, 44] as const, wide: 1.5, apart: 0.13,
  /** Flight: along the way out, hunting, and in the cave (m/s). */
  stream: 5.2, hunt: 6.4, inside: 3.4,
  /** Somebody this near is noticed; a light is noticed from further off (metres). */
  hears: 6.5, sees: 11,
  /** Seconds of being troubled until the first one lets go, and how long they then fly about. */
  patience: 1.3, flit: [7, 15] as const,
  /** Less daylight than this and they go out; more than this and they go home. Apart, so that they never dither. */
  dusk: 0.30, dawn: 0.38,
  /** From the first bat out to the last, and from the first home to the last (seconds). */
  outOver: 38, homeOver: 50,
  /** Rain from here on keeps them at home. */
  rain: 0.55,
  /** How far from the mouth they hunt, and how high over the ground (metres). */
  range: 46, high: [2.6, 8.5] as const,
  /** How far off a light draws insects (metres). */
  lamp: 9,
} as const;

export type BatState = 'asleep' | 'flit' | 'leave' | 'hunt' | 'home' | 'land';

export interface Bat extends P3 {
  vx: number; vy: number; vz: number;
  /** Where it hangs, always the same place. */
  perch: Perch;
  state: BatState;
  /** 0..1, its own: size, colour, which way round it hangs, when it leaves. */
  own: number;
  /** 1 hanging with its wings round it .. 0 in flight. */
  fold: number;
  /** Restlessness while it hangs, 0..1. */
  stir: number;
  /** Where in its wingbeat it is (radians), and how hard it beats. */
  beat: number; effort: number;
  /** Seconds until it does the next thing. */
  wait: number;
  /** Next stop on the way out or home. */
  leg: number;
  /** Where it is flying to, and seconds until it turns again. */
  tx: number; ty: number; tz: number; turn: number;
  /** Where it is off to the side of the way (metres). */
  ox: number; oy: number; oz: number;
}

export interface Colony extends P3 {
  /** From the roost to the open, corner by corner; the last is outside. */
  way: readonly P3[];
  /** The stop that lies on the ground over a crack in the rock, or -1: between it and the one before there is only rock. */
  crack: number;
  bats: Bat[];
  /** What the colony is about: at home, or out for the night. */
  out: boolean;
  /** How long it has been troubled (seconds). */
  trouble: number;
}

export interface BatWorld {
  /** 0 night .. 1 day; 0..1 rain. */
  daylight: number; rain: number;
  solid: (x: number, y: number, z: number) => boolean;
  /** Top of the land or the water. */
  ground: (x: number, z: number) => number;
  /** How good the hunting is at a place: open water and meadow 1, under trees little. */
  insects: (x: number, z: number) => number;
  player: P3 & { speed: number };
  /** Fires and torches; `held` is the one in the player's hand. */
  lamps: readonly (P3 & { held?: boolean })[];
  rand: () => number;
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const between = ([a, b]: readonly [number, number], rand: () => number): number => a + (b - a) * rand();
const far = (a: P3, b: P3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function makeColony(perches: readonly Perch[], { way, crack }: Way, w: BatWorld): Colony {
  const c: Colony = { x: 0, y: 0, z: 0, way, crack, bats: [], out: w.daylight < BATS.dusk && w.rain < BATS.rain, trouble: 0 }, mouth = way[way.length - 1];
  for (const p of perches) {
    c.x += p.x / perches.length; c.y += p.y / perches.length; c.z += p.z / perches.length;
    const b: Bat = {
      x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, perch: p, state: 'asleep', own: w.rand(), fold: 1, stir: 0, beat: w.rand() * 6.28, effort: 1, wait: 0, leg: 0,
      tx: p.x, ty: p.y, tz: p.z, turn: 0, ox: 0, oy: 0, oz: 0,
    };
    // Met in the dark, they are out already.
    if (c.out) {
      const a = w.rand() * 6.28, r = Math.sqrt(w.rand()) * BATS.range * 0.7;
      b.state = 'hunt'; b.fold = 0; b.x = mouth.x + Math.cos(a) * r; b.z = mouth.z + Math.sin(a) * r;
      b.y = Math.max(w.ground(b.x, b.z) + between(BATS.high, w.rand), w.ground(b.x, b.z) + 1); b.vx = Math.cos(a) * 3; b.vz = Math.sin(a) * 3;
      aimHunt(b, c, w);
    }
    c.bats.push(b);
  }
  return c;
}

/** Another way out, for somebody has dug: those on the wing take it from where they are. */
export function takeWay(c: Colony, { way, crack }: Way, w: BatWorld): void {
  c.way = way; c.crack = crack;
  for (const b of c.bats) {
    if (b.state !== 'leave' && b.state !== 'home') continue;
    if (b.y > w.ground(b.x, b.z)) {
      if (b.state === 'leave') { b.state = 'hunt'; aimHunt(b, c, w); } else setOff(b, 'home', way.length - 1, w);
      continue;
    }
    // The nearest corner in reach, or it starts again from the roost.
    let leg = -1;
    const last = crack >= 0 ? crack - 1 : way.length - 1;
    for (let i = 0; i <= last; i++) if (passable(b, way[i], w) && (leg < 0 || far(b, way[i]) < far(b, way[leg]))) leg = i;
    if (leg < 0) { leg = 0; b.x = way[0].x; b.y = way[0].y; b.z = way[0].z; }
    setOff(b, b.state, leg, w);
  }
}

/** The best of a few places to hunt next, near where it is and not too far from home. */
function aimHunt(b: Bat, c: Colony, w: BatWorld): void {
  const mouth = c.way[c.way.length - 1];
  let best = -1;
  const ask = (x: number, z: number, more: number, y?: number): void => {
    if (Math.hypot(x - mouth.x, z - mouth.z) > BATS.range) return;
    const s = w.insects(x, z) + more + w.rand() * 0.5;
    if (s > best) { best = s; b.tx = x; b.tz = z; b.ty = y ?? w.ground(x, z) + between(BATS.high, w.rand); }
  };
  for (let i = 0; i < 5; i++) { const a = w.rand() * 6.28, r = 6 + w.rand() * 16; ask(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, 0); }
  // The insects gather round a light.
  for (const l of w.lamps) if (Math.hypot(l.x - b.x, l.z - b.z) < 34 && w.rand() < 0.55) { const a = w.rand() * 6.28, r = 1 + w.rand() * 4; ask(l.x + Math.cos(a) * r, l.z + Math.sin(a) * r, 1.2, l.y + 1.6 + w.rand() * 2.4); }
  if (best < 0) { b.tx = mouth.x; b.tz = mouth.z; b.ty = w.ground(mouth.x, mouth.z) + 5; }
  b.turn = 1 + w.rand() * 2.4;
}

/** Turns towards a place, never on the spot: a bat's way through the air has no straight lines. */
function flyTo(b: Bat, x: number, y: number, z: number, speed: number, grip: number, dt: number, w: BatWorld): void {
  const dx = x - b.x, dy = y - b.y, dz = z - b.z, d = Math.hypot(dx, dy, dz) || 1, k = 1 - Math.exp(-grip * dt);
  const dive = clamp(-dy / d, -0.6, 0.9);
  const v = speed * (0.85 + 0.3 * b.own) * (1 + dive * 0.25);
  b.vx += (dx / d * v - b.vx) * k; b.vy += (dy / d * v - b.vy) * k; b.vz += (dz / d * v - b.vz) * k;
  // It flutters: never two beats the same way.
  const shake = speed * 1.9 * Math.sqrt(dt);
  b.vx += (w.rand() - 0.5) * shake; b.vy += (w.rand() - 0.5) * shake * 0.8; b.vz += (w.rand() - 0.5) * shake;
  const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt, nz = b.z + b.vz * dt;
  if (!w.solid(nx, ny, nz) || w.solid(b.x, b.y, b.z)) { b.x = nx; b.y = ny; b.z = nz; }
  else { b.vx *= -0.4; b.vy *= -0.4; b.vz *= -0.4; }
  // Climbing is work, going down is a glide.
  b.effort += (clamp(0.75 + b.vy / speed * 0.9 + (dive < 0 ? 0.2 : 0), 0.18, 1.25) - b.effort) * (1 - Math.exp(-5 * dt));
  b.beat += dt * (40 + 26 * b.effort) * (0.9 + 0.2 * b.own);
  b.fold = Math.max(0, b.fold - dt * 5);
}

const setOff = (b: Bat, state: BatState, leg: number, w: BatWorld): void => {
  b.state = state; b.leg = leg; b.turn = 0;
  b.ox = (w.rand() - 0.5) * 0.9; b.oy = (w.rand() - 0.5) * 0.7; b.oz = (w.rand() - 0.5) * 0.9;
};
/** Lets go: a bat falls into flight. */
const letGo = (b: Bat): void => { b.y -= 0.12; b.vy = -1.4; b.vx = (b.own - 0.5) * 0.8; b.vz = (((b.own * 7.3) % 1) - 0.5) * 0.8; };

/** Along the way: true once it is through the last stop in that direction. */
function follow(b: Bat, c: Colony, step: 1 | -1, dt: number, w: BatWorld): boolean {
  const p = c.way[b.leg];
  if (!p) return true;
  if (c.crack >= 0 && b.leg === (step === 1 ? c.crack : c.crack - 1)) {
    // Through the crack, on foot more than on the wing.
    const d = far(b, p), go = Math.min(1, dt * 3 / Math.max(d, 1e-3));
    b.x += (p.x - b.x) * go; b.y += (p.y - b.y) * go; b.z += (p.z - b.z) * go;
    b.vx = b.vz = 0; b.vy = step * 2.5; b.beat += dt * 50; b.fold = Math.max(0, b.fold - dt * 5);
    if (d < 0.15) { b.leg += step; b.turn = 0; }
    return b.leg < 0 || b.leg >= c.way.length;
  }
  flyTo(b, p.x + b.ox, p.y + b.oy, p.z + b.oz, BATS.stream, 5, dt, w);
  if (far(b, { x: p.x + b.ox, y: p.y + b.oy, z: p.z + b.oz }) < 1.1) { b.leg += step; b.turn = 0; }
  // Caught behind an edge: back to the middle of the way.
  else if ((b.turn += dt) > 2.5) { b.turn = 0; b.ox = b.oy = b.oz = 0; if (!passable(b, p, w)) { b.x = p.x; b.y = p.y; b.z = p.z; } }
  return b.leg < 0 || b.leg >= c.way.length;
}

const passable = (a: P3, b: P3, w: Pick<BatWorld, 'solid'>): boolean => {
  const d = far(a, b), n = Math.ceil(d / 0.4);
  for (let i = 1; i < n; i++) { const t = i / n; if (w.solid(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return false; }
  return true;
};

/** What a frame of the colony gave to hear: wings let loose, voices. */
export interface Heard { wings: number; voices: number }

export function updateColony(c: Colony, dt: number, w: BatWorld): Heard {
  const heard: Heard = { wings: 0, voices: 0 };
  if (!c.out && w.daylight < BATS.dusk && w.rain < BATS.rain * 0.6) {
    c.out = true;
    for (const b of c.bats) b.wait = b.own ** 1.4 * BATS.outOver;
  } else if (c.out && (w.daylight > BATS.dawn || w.rain > BATS.rain)) {
    c.out = false;
    for (const b of c.bats) b.wait = b.own * BATS.homeOver * (w.rain > BATS.rain ? 0.4 : 1);
  }

  // Who is there? Steps are heard, light is seen.
  const { player } = w, near = far(player, c);
  let bother = clamp(1.4 - near / BATS.hears, 0, 1) * (0.35 + 0.65 * clamp(player.speed / 3, 0, 1));
  for (const l of w.lamps) bother = Math.max(bother, clamp(1.6 - far(l, c) / BATS.sees * 1.3, 0, 1) * (l.held ? 1 : 0.4));
  c.trouble = clamp(c.trouble + (bother > 0.45 ? bother * dt : -dt * 0.4), 0, BATS.patience * 2);

  for (const b of c.bats) {
    switch (b.state) {
      case 'asleep': {
        b.x = b.perch.x; b.y = b.perch.y; b.z = b.perch.z; b.vx = b.vy = b.vz = 0;
        b.fold = Math.min(1, b.fold + dt * 1.8);
        // One shivers now and then; with somebody about, all of them do.
        const wish = Math.max(bother, w.rand() < dt * 0.02 ? 1 : 0);
        b.stir += (wish - b.stir) * (1 - Math.exp(-dt * (wish > b.stir ? 3 : 0.8)));
        if (b.stir > 0.4 && w.rand() < dt * 0.3) heard.voices++;
        if (c.out && (b.wait -= dt) <= 0) { letGo(b); setOff(b, 'leave', 0, w); heard.wings++; } else if (!c.out && c.trouble > BATS.patience * (0.7 + 0.9 * b.own) && w.rand() < dt * 1.6) {
          letGo(b); setOff(b, 'flit', 0, w); b.wait = between(BATS.flit, w.rand); heard.wings++;
        }
        break;
      }
      case 'flit': {
        // Round and round under the roof, between the roost and the first bends of the way.
        if ((b.turn -= dt) <= 0) {
          const at = w.rand() < 0.4 ? c : c.way[Math.floor(w.rand() * Math.min(c.way.length - 1, 4))] ?? c, a = w.rand() * 6.28, r = 0.5 + w.rand() * 1.9;
          const t = { x: at.x + Math.cos(a) * r, y: at.y - 0.5 - w.rand() * 1.1, z: at.z + Math.sin(a) * r };
          if (passable(b, t, w)) { b.tx = t.x; b.ty = t.y; b.tz = t.z; }
          b.turn = 0.35 + w.rand() * 0.7;
        }
        flyTo(b, b.tx, b.ty, b.tz, BATS.inside, 5, dt, w);
        if (w.rand() < dt * 0.25) heard.voices++;
        if ((b.wait -= dt) <= 0) {
          if (c.out) setOff(b, 'leave', 0, w);
          else if (c.trouble < BATS.patience * 0.6 || b.wait < -20) b.state = 'land';
        }
        break;
      }
      case 'leave':
        if (follow(b, c, 1, dt, w)) { b.state = 'hunt'; aimHunt(b, c, w); }
        break;
      case 'hunt': {
        if ((b.turn -= dt) <= 0 || Math.hypot(b.tx - b.x, b.tz - b.z) < 1.4) {
          // Now and then it has heard a moth: down it goes, or up, in a wink.
          if (w.rand() < 0.3) { const a = w.rand() * 6.28; b.tx = b.x + Math.cos(a) * 3; b.tz = b.z + Math.sin(a) * 3; b.ty = b.y + (w.rand() - 0.7) * 3; b.turn = 0.4 + w.rand() * 0.3; } else aimHunt(b, c, w);
        }
        const floor = w.ground(b.x, b.z) + 1.5;
        flyTo(b, b.tx, Math.max(b.ty, floor), b.tz, BATS.hunt, 3.4, dt, w);
        if (b.y < floor) { b.y += (floor - b.y) * (1 - Math.exp(-dt * 6)); b.vy = Math.max(b.vy, 0.5); }
        if (!c.out && (b.wait -= dt) <= 0) setOff(b, 'home', c.way.length - 1, w);
        break;
      }
      case 'home': {
        // From wherever it was, first over the land to the mouth.
        const mouth = c.way[c.way.length - 1];
        if (b.leg === c.way.length - 1 && Math.hypot(b.x - mouth.x, b.z - mouth.z) > 5) { flyTo(b, mouth.x, Math.max(mouth.y + 2, w.ground(b.x, b.z) + 3), mouth.z, BATS.hunt, 3, dt, w); b.turn = 0; } else if (follow(b, c, -1, dt, w)) b.state = 'land';
        break;
      }
      case 'land': {
        const p = b.perch, under = { x: p.x, y: p.y - 0.28, z: p.z }, d = far(b, under);
        flyTo(b, under.x, under.y, under.z, clamp(d * 2.6, 0.9, BATS.inside), 9, dt, w);
        if (d < 0.22) { b.state = 'asleep'; b.x = p.x; b.y = p.y; b.z = p.z; b.stir = 0.8; b.wait = 0.5; heard.wings++; } else if (d > 7) setOff(b, 'home', 1, w);
        else if (!passable(b, under, w)) { b.x = c.way[0].x; b.y = c.way[0].y; b.z = c.way[0].z; }
        break;
      }
    }
  }
  return heard;
}

/** The way out: its corners, the first under the roost and the last in the open; `crack` as in a colony. */
export interface Way { way: P3[]; crack: number }

/** Side of the squares of air a way is looked for in (metres), how many of them it may lead away, and how many are tried. */
const CELL = 1.6, REACH = 26, ENOUGH = 9000;
/** The thickest roof bats find a crack in (metres), and how many squares more are tried for a real mouth once one is known. */
const CRACKED = 6, MORE = 2500;

/**
 * Looks for the way from a roost to the open air, through air alone. Yields now
 * and then, so that it can be spread over frames; returns the corners of the
 * way, or null. A mouth is better than a crack, a crack better than nothing.
 * `land` says whether bats could come out of the ground at a place.
 */
export function* findWay(from: P3, solid: (x: number, y: number, z: number) => boolean, ground: (x: number, z: number) => number, land: (x: number, z: number) => boolean = () => true): Generator<void, Way | null> {
  const n = REACH * 2 + 1, came = new Int32Array(n * n * n).fill(-1), id = (i: number, j: number, k: number) => i + REACH + (j + REACH) * n + (k + REACH) * n * n;
  const at = (c: number): P3 => ({ x: from.x + (c % n - REACH) * CELL, y: from.y + (Math.floor(c / n) % n - REACH) * CELL, z: from.z + (Math.floor(c / (n * n)) - REACH) * CELL });
  const clear = (p: P3): boolean => !solid(p.x, p.y, p.z) && !solid(p.x, p.y + 0.5, p.z) && !solid(p.x, p.y - 0.5, p.z) && !solid(p.x + 0.5, p.y, p.z) && !solid(p.x - 0.5, p.y, p.z) && !solid(p.x, p.y, p.z + 0.5) && !solid(p.x, p.y, p.z - 0.5);
  const start = id(0, 0, 0), queue = [start];
  came[start] = start;
  /** Where the roof over a place begins and ends, if it is thin enough. */
  const thin = (p: P3): { from: number; to: number } | null => {
    const top = ground(p.x, p.z);
    if (top - p.y > CRACKED + 2.5 || top <= p.y || !land(p.x, p.z)) return null;
    let y = p.y + 0.4;
    while (y < top && !solid(p.x, y, p.z)) y += 0.2;
    return top - y < CRACKED && top - y > 0.3 ? { from: y - 0.35, to: top } : null;
  };
  let found = -1, known = -1, roof: { from: number; to: number } | null = null, least = Infinity, until = ENOUGH;
  for (let q = 0; q < queue.length && found < 0; q++) {
    if (q % 50 === 49) yield;
    if (q > until) break;
    const c = queue[q], i = c % n - REACH, j = Math.floor(c / n) % n - REACH, k = Math.floor(c / (n * n)) - REACH;
    for (const [di, dj, dk] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) {
      if (Math.max(Math.abs(i + di), Math.abs(j + dj), Math.abs(k + dk)) > REACH) continue;
      const next = id(i + di, j + dj, k + dk);
      if (came[next] >= 0) continue;
      const p = at(next);
      if (!clear(p)) { came[next] = start; continue; }
      came[next] = c;
      queue.push(next);
      const t = known < 0 || q < until - MORE * 0.7 ? thin(p) : null;
      // The thinnest of the first few.
      if (t && t.to - t.from < least) { if (known < 0) until = Math.min(ENOUGH, q + MORE); known = next; roof = t; least = t.to - t.from; }
      if (p.y > ground(p.x, p.z) + 1.5) { found = next; break; }
    }
  }
  const open = found >= 0;
  if (!open) found = known;
  if (found < 0) return null;
  const all: P3[] = [];
  for (let c = found; c !== start; c = came[c]) all.push(at(c));
  all.push(from);
  all.reverse();
  yield;
  // Only the corners matter: whatever can be flown past in one go is left out.
  const way = [all[0]];
  for (let i = 0; i < all.length - 1;) {
    let j = Math.min(all.length - 1, i + 7);
    while (j > i + 1 && !(passable(all[i], all[j], { solid }) && passable(low(all[i]), low(all[j]), { solid }))) j--;
    way.push(all[j]); i = j;
  }
  const last = way[way.length - 1];
  if (open || !roof) return { way: [...way, { x: last.x, y: last.y + 2.2, z: last.z }], crack: -1 };
  return { way: [...way, { ...last, y: roof.from }, { ...last, y: roof.to + 0.25 }, { ...last, y: roof.to + 3 }], crack: way.length + 1 };
}
const low = (p: P3): P3 => ({ x: p.x, y: p.y - 0.45, z: p.z });
