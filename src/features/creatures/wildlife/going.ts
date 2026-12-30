import type { Agent, WildlifeWorld } from './wildlifeSim';

/**
 * How an animal gets about. The behaviour says where to and how fast (`Wish`); `move` alone changes where a walker is,
 * which way it faces and how fast it goes. It looks ahead, goes round what stands in the way on one side and stays on that
 * side, slows for sharp turns, leaps low things if its kind does, and never ends up inside anything. Pure: what stands in
 * the world comes from `WildlifeWorld.solids`.
 */

/** Something solid: a circle (both ends the same) or a bar with round ends, seen from above, from `low` to `top` (heights in the world). */
export interface Solid {
  ax: number; az: number; bx: number; bz: number; r: number; low: number; top: number;
  /** Height of the ground under its middle; the mover looks it up. */
  foot?: number;
  /** Trees: how far the crown reaches, and from which height to which. For whoever flies. */
  crown?: { r: number; low: number; top: number };
  /** Trees: trunk and thick limbs up in the crown, seven numbers each: from (x, y, z), to (x, y, z), radius. For whoever flies. */
  boughs?: Float32Array;
}

/** What a kind of body can do. Metres, seconds, radians. */
export interface Mover {
  /** Half its width, and how far its chest and its hind end reach from the middle. */
  r: number; nose: number; tail: number;
  /** How tall it is: what hangs higher is no obstacle. */
  tall: number;
  /** Gaining speed at ease and in earnest, and losing it (m/s2). */
  ease: number; accel: number; brake: number;
  /** Most sideways pull in a bend (m/s2): the faster, the wider the turn. And how quickly it turns when it stands (rad/s). */
  grip: number; turn: number;
  /** Steepest ground it takes up and down (rise per metre). */
  up: number; down: number;
  /** The highest thing it leaps, and the longest leap. Without it, it goes round. */
  leap?: { high: number; long: number };
  /** Room it keeps from its own kind, from its middle. */
  room: number;
  /** How deep it wades (m); as far as `waterAt` lets anybody. */
  wade?: number;
  /** Lives in water at least this deep, and is stopped by the bank. */
  swims?: number;
}

/** Turning and braking are set by what looks and feels right beside the speeds in `TUNING`: a body on grass holds about 0.6 to 1.5 g. */
export const MOVERS = {
  deer: { r: 0.3, nose: 0.55, tail: 0.5, tall: 1.4, ease: 2.2, accel: 8, brake: 8, grip: 9, turn: 3.2, up: 1.05, down: 1.25, leap: { high: 1.1, long: 6 }, room: 0.62 },
  boar: { r: 0.27, nose: 0.42, tail: 0.38, tall: 0.9, ease: 2.2, accel: 10, brake: 9, grip: 8, turn: 2.8, up: 0.95, down: 1.1, room: 0.5 },
  hare: { r: 0.12, nose: 0.14, tail: 0.12, tall: 0.3, ease: 9, accel: 22, brake: 22, grip: 30, turn: 9, up: 1.15, down: 1.6, wade: 0.05, leap: { high: 0.5, long: 2.6 }, room: 0.22 },
  fox: { r: 0.16, nose: 0.32, tail: 0.3, tall: 0.5, ease: 2.8, accel: 12, brake: 14, grip: 14, turn: 4, up: 1.15, down: 1.5, wade: 0.14, leap: { high: 0.8, long: 3.5 }, room: 0.35 },
  wolf: { r: 0.24, nose: 0.45, tail: 0.42, tall: 0.9, ease: 3, accel: 9, brake: 10, grip: 11, turn: 3, up: 1.15, down: 1.35, leap: { high: 0.9, long: 4.5 }, room: 0.6 },
  rootling: { r: 0.22, nose: 0.15, tail: 0.15, tall: 0.9, ease: 13, accel: 13, brake: 13, grip: 14, turn: 4, up: 1.15, down: 1.4, wade: 0.18, room: 0.3 },
  fish: { r: 0.1, nose: 0.14, tail: 0.14, tall: 0.2, ease: 2.5, accel: 16, brake: 6, grip: 9, turn: 4.5, up: 9, down: 9, room: 0.15, swims: 0.5 },
} satisfies Record<string, Mover>;
export const moverOf = (kind: string): Mover => (MOVERS as Record<string, Mover>)[kind] ?? MOVERS.deer;

export interface Wish {
  /** Which way (a yaw), how far it is to there (Infinity: only a direction), and how fast (m/s; 0 stands). */
  way: number; far?: number; speed: number;
  /** In earnest: gains speed as fast as it can. */
  quick?: boolean;
  /** Standing: turn to face `way`. */
  face?: boolean;
  /** Lies or crouches: its own kind walks round it, and does not nudge it aside. */
  still?: boolean;
  /** Close to the goal and something in the way: near enough. */
  settles?: boolean;
  /** Its own kind, itself included. */
  mates?: readonly Agent[];
  /** Somebody it goes round like a trunk: the player, or the hare it has just given up. */
  shun?: readonly ({ x: number; z: number; y?: number } | null | undefined)[];
  /** Its feet are looked at from close by: ask the physics for the ground. */
  close?: boolean;
}

/** What a body remembers from one moment to the next (`Agent.going`). */
export interface Going {
  /** The way it has settled on, the side it goes round on (0: straight on), for how long, and how far the goal was when that began. */
  way: number; side: number; round: number; from: number;
  /** Seconds since it last went round something, and on which side: the next trunk is passed on the same one. */
  clear: number; last: number;
  /** Seconds until it looks again; clear ground straight ahead of it when it last did. */
  look: number; ahead: number; wished: number;
  /** Where it was when it last got on, and for how long it has not. */
  px: number; pz: number; held: number;
  /** Seconds it has let it be, a step or two from where it was going, because something is in between (`Wish.settles`). */
  rests?: number;
  /** It has changed sides once already on its way round this. */
  turned?: boolean;
  /** The nearest it has been to its goal, how far it is now, and for how long it has come no nearer. */
  best: number; far: number; vain: number;
  /** It cannot get there: read and cleared by `gaveUp`. */
  lost: boolean;
  /** 0..3: how hard it tries. In a hole (`hole`: its bottom, when nothing was open round it) it also climbs steeper than it would, but no higher than `CLAMBERS`. */
  strain: number;
  hole?: { x: number; y: number; z: number };
  /** At the last look there was no way on either side. */
  boxed?: boolean;
  /** In the air: over what, and how fast. */
  leap?: { over: Solid | null; v: number; /** How fast it leaves: up to that within a tenth of a second. */ to: number };
  /** On its way out of something that came to stand where it was. */
  out?: { x: number; z: number };
  near: Solid[]; shuns: Solid[];
}

/** Lower than this is stepped over without a thought (m). */
const STEP = 0.16;
/** Kept free beside the body when it picks its way (m). */
const MARGIN = 0.14;
/** So long it goes round something without coming nearer to its goal (s). */
const PATIENCE = 16;
/** The deepest hole it gets out of by itself, up a wall it would never take otherwise (m). */
const CLAMBERS = 2.5;
const G = 9.8;
/** What its hind legs give it as it leaps, and what it can take when it runs up against something after all (m/s2): over in a tenth of a second, yet not within one frame. */
const THRUST = 130, BUMP = 70;
/** Ways round something, from the straight one outwards, up to and past turning back. */
const ROUND = [0.12, 0.26, 0.42, 0.62, 0.85, 1.1, 1.4, 1.7, 2.05, 2.45, 2.9, 3.4, 3.9, 4.4];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const begin = (a: Agent): Going => ({ way: a.yaw, side: 0, round: 0, from: Infinity, clear: 9, last: 0, look: 0, ahead: 0, wished: a.yaw, px: a.x, pz: a.z, held: 0, best: Infinity, far: Infinity, vain: 0, lost: false, strain: 0, near: [], shuns: [] });

/** Metres from a place to the skin of a solid; negative inside it. */
export const gapTo = (s: Solid, x: number, z: number): number => {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz;
  const t = l > 0 ? clamp(((x - s.ax) * dx + (z - s.az) * dz) / l, 0, 1) : 0;
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.r;
};

/** Metres along a ray (sx, sz) until it comes within `R` of a solid's middle line; Infinity past it. One that is that near already is stopped only from going nearer. */
const meets = (s: Solid, x: number, z: number, sx: number, sz: number, R: number): number => {
  const ex = s.bx - s.ax, ez = s.bz - s.az, l = Math.hypot(ex, ez), px = x - s.ax, pz = z - s.az;
  const t = l > 0 ? clamp((px * ex + pz * ez) / (l * l), 0, 1) : 0, nx = px - ex * t, nz = pz - ez * t, d = Math.hypot(nx, nz);
  if (d < R) return nx * sx + nz * sz > -0.05 * d ? Infinity : 0;
  let best = Infinity;
  const ball = (cx: number, cz: number): void => {
    const b = cx * sx + cz * sz, h = R * R - (cx * cx + cz * cz - b * b);
    if (b < 0 && h > 0) best = Math.min(best, -b - Math.sqrt(h));
  };
  ball(px, pz);
  if (l > 0) {
    ball(x - s.bx, z - s.bz);
    const ux = ex / l, uz = ez / l, off = px * uz - pz * ux, by = sx * uz - sz * ux;
    if (Math.abs(by) > 1e-6) {
      const k = ((off > 0 ? R : -R) - off) / by;
      if (k > 0) { const at = px * ux + pz * uz + k * (sx * ux + sz * uz); if (at > 0 && at < l) best = Math.min(best, k); }
    }
  }
  return best;
};

const barredAt = (m: Mover, x: number, z: number, world: WildlifeWorld): boolean => {
  const water = world.waterAt(x, z);
  return m.swims === undefined ? water !== null || (m.wade !== undefined && (world.depthAt?.(x, z) ?? 0) > m.wade) : water === null || world.groundAt(x, z) > water - m.swims;
};

/** So much steeper than it would it goes over ground at this height: only in a hole, and only out of it. */
const clambers = (g: Going, h: number): number => (g.hole && Math.abs(h - g.hole.y) < CLAMBERS ? 1 + g.strain : 1);

/** How steep the land is across the way it goes, as a share of what it can still stand on (over 1: too steep). */
const leans = (m: Mover, x: number, z: number, sx: number, sz: number, h: number, world: WildlifeWorld): number =>
  Math.min(Math.abs(world.groundAt(x + sz * 0.5, z - sx * 0.5) - h), Math.abs(world.groundAt(x - sz * 0.5, z + sx * 0.5) - h)) * 2 / (m.up * 1.7);

/** Not a place to set foot on from here: water, or a step in the rock it does not take. */
const shut = (m: Mover, g: Going, x0: number, z0: number, x: number, z: number, world: WildlifeWorld): boolean => {
  if (barredAt(m, x, z, world)) {
    if (barredAt(m, x0, z0, world)) return false;
    // A tongue of water no longer than its body is stepped through once it finds no other way.
    const d = Math.hypot(x - x0, z - z0) || 1, on = 0.4 / d;
    return g.strain < 0.5 || barredAt(m, x0 + (x - x0) * on, z0 + (z - z0) * on, world);
  }
  if (m.swims !== undefined) return false;
  // Over the length of a stride: in steps of a finger's breadth any wall is low.
  const d = Math.hypot(x - x0, z - z0), long = Math.max(d, 0.4), k = d > 0 ? long / d : 0;
  const to = world.groundAt(x0 + (x - x0) * k, z0 + (z - z0) * k), rise = to - world.groundAt(x0, z0), most = 0.2 + long * 1.6 * clambers(g, to);
  if (rise > most * m.up || -rise > most * m.down) return true;
  if (d < 1e-4) return false;
  // Nor along a face too steep to stand on; but off one it may go.
  const sx = (x - x0) / d, sz = (z - z0) / d, side = leans(m, x, z, sx, sz, world.groundAt(x, z), world);
  // (A little more than it looks for when it chooses its way, which it does by the metre: or it would stand before a hollow no longer than its foot.)
  return side > clambers(g, to) * 1.2 && side > leans(m, x0, z0, sx, sz, world.groundAt(x0, z0), world);
};

/** Whether a solid stands in the way of a body whose feet are at height y: not from the slope above it either, where its top is level with the ground, nor overhead from the slope below when it stands on the ground. */
const minds = (s: Solid, y: number, tall: number): boolean => s.top > (s.foot !== undefined && s.foot < y && s.top > y - 1.2 ? s.foot : y) + STEP && s.low < y + tall + (s.foot !== undefined && s.low < s.foot + 0.3 ? 1.6 : 0);

/** What stands around, each with the height of the ground it stands on. */
const around = (world: WildlifeWorld, x: number, z: number, reach: number, out: Solid[]): Solid[] => {
  world.solids?.(x, z, reach, out);
  for (const s of out) s.foot ??= world.groundAt((s.ax + s.bx) / 2, (s.az + s.bz) / 2);
  return out;
};

/** The leap that carries this body over a solid, going (sx, sz) at speed v: its height, its length and the pace of it. Null when it is too much. */
const leapOver = (m: Mover, s: Solid, y: number, sx: number, sz: number, v: number): { up: number; long: number; pace: number } | null => {
  if (!m.leap || m.swims !== undefined) return null;
  const high = Math.max(0, s.top - y);
  if (high > m.leap.high) return null;
  const l = Math.hypot(s.bx - s.ax, s.bz - s.az), across = l > 0.05 ? Math.max(0.2, Math.abs((s.bx - s.ax) * sz - (s.bz - s.az) * sx) / l) : 1;
  // The bow of the leap must be higher than the thing for as long as the body is over it.
  const rise = high * 1.25 + 0.16, up = Math.sqrt(2 * G * rise), long = 4.4 * (Math.min(s.r / across, l / 2 + s.r) + m.nose * 0.5), air = (2 * up) / G;
  if (long > m.leap.long) return null;
  return { up, long: Math.max(long, v * air), pace: Math.max(v, long / air) };
};

/** Metres of open way ahead, up to `reach`. Things it can leap, with room to come down behind them, do not count. */
const roomTo = (a: Agent, m: Mover, g: Going, way: number, reach: number, world: WildlifeWorld): number => {
  const sx = Math.sin(way), sz = Math.cos(way), R = m.r + MARGIN;
  let room = reach;
  const v = Math.hypot(a.vx, a.vz);
  for (const s of g.near) {
    if (!minds(s, a.y, m.tall)) continue;
    const d = meets(s, a.x, a.z, sx, sz, R + s.r);
    if (d - m.nose >= room) continue;
    const leap = d > 0 ? leapOver(m, s, a.y, sx, sz, v) : null;
    if (leap && landsWell(a, m, g, s, sx, sz, d + s.r + R + leap.long / 2 + 0.3, world)) continue;
    room = Math.max(0, d - m.nose);
  }
  for (const s of g.shuns) if (gapTo(s, a.x, a.z) > -0.2) room = Math.min(room, Math.max(0, meets(s, a.x, a.z, sx, sz, R + s.r) - m.nose)); // (right on top of it, they are no reason to stay)
  const step = m.swims === undefined ? 1 : 0.7;
  // Right at the water's edge, however small the water.
  if (barredAt(m, a.x + sx * 0.3, a.z + sz * 0.3, world) && !barredAt(m, a.x, a.z, world)) return 0;
  let h = world.groundAt(a.x, a.z);
  for (let d = step; d < room + step; d += step) {
    const x = a.x + sx * d, z = a.z + sz * d;
    if (barredAt(m, x, z, world)) {
      const near = barredAt(m, x - sx * step * 0.5, z - sz * step * 0.5, world) ? d - step : d - step * 0.5;
      return Math.max(0, Math.min(room, near - m.r - 0.1));
    }
    if (m.swims !== undefined) continue;
    const to = world.groundAt(x, z), rise = (to - h) / step, strain = clambers(g, to);
    if (rise > m.up * strain || -rise > m.down * strain || leans(m, x, z, sx, sz, to, world) > strain) return Math.max(0, Math.min(room, d - step));
    h = to;
  }
  return room;
};

/** Metres until it runs into something in the bend it is in, for the next half second. */
const roomInBend = (a: Agent, m: Mover, g: Going, bend: number, v: number, world: WildlifeWorld): number => {
  const step = Math.max(0.12, v * 0.075), turn = (Math.min(m.turn, m.grip / v) * step) / v;
  let x = a.x, z = a.z, yaw = a.yaw, left = Math.abs(bend);
  for (let d = step; d < v * 0.5 + step; d += step) {
    const by = Math.min(turn, (left * 5 * step) / v); // it straightens up as `move` does: a wider bend than the tightest
    left -= by; yaw += Math.sign(bend) * by;
    x += Math.sin(yaw) * step; z += Math.cos(yaw) * step;
    if (barredAt(m, x, z, world)) return Math.max(0, d - step - m.r);
    for (const s of g.near) if (minds(s, a.y, m.tall) && gapTo(s, x, z) < m.r && !(m.leap && s.top - a.y < m.leap.high)) return Math.max(0, d - step - m.nose);
  }
  return Infinity;
};

const landsWell = (a: Agent, m: Mover, g: Going, over: Solid, sx: number, sz: number, d: number, world: WildlifeWorld): boolean => {
  const x = a.x + sx * d, z = a.z + sz * d;
  if (barredAt(m, x, z, world) || Math.abs(world.groundAt(x, z) - a.y) > 1.2) return false;
  // Nothing taller between here and there, nor where it comes down.
  for (const s of g.near) if (s !== over && minds(s, a.y, m.tall + 1) && meets(s, a.x, a.z, sx, sz, s.r + m.r) < d + m.nose + 0.5) return false;
  return true;
};

/** Metres until its nose is against something solid, or its feet before ground they do not take, on the way it is pointing; `reach` when nothing is that near. */
const touches = (a: Agent, m: Mover, g: Going, reach: number, world: WildlifeWorld): number => {
  const sx = Math.sin(a.yaw), sz = Math.cos(a.yaw);
  let room = reach;
  for (const s of g.near) if (minds(s, a.y, m.tall)) room = Math.min(room, Math.max(0, meets(s, a.x, a.z, sx, sz, m.r * 0.7 + s.r) - m.nose));
  for (let d = 0.25; d <= room; d += 0.25) if (shut(m, g, a.x + sx * (d - 0.25), a.z + sz * (d - 0.25), a.x + sx * d, a.z + sz * d, world)) return d - 0.25;
  return room;
};

/** Looks about and settles on a way. */
const lookAbout = (a: Agent, m: Mover, g: Going, w: Wish, v: number, world: WildlifeWorld): void => {
  const reach = clamp(v * 0.7 + (v * v) / (2 * m.brake) + 2, 2.6, 14), far = w.far ?? Infinity;
  around(world, a.x, a.z, reach + 1, g.near);
  const need = Math.min(reach, far), direct = roomTo(a, m, g, w.way, reach, world);
  g.wished = w.way; g.boxed = false;
  // Round it: straight on again once nothing is in the way, and it is nearer than when it turned off. (A pond must be walked round, not looked across.)
  if (direct >= need - 0.05 && (g.side === 0 || g.round < 1.5 || far === Infinity || far < g.from - 0.4)) {
    if (g.side !== 0) { g.last = g.side; g.clear = 0; g.side = 0; g.turned = false; }
    g.way = w.way;
    return;
  }
  const some = Math.max(Math.min(need, 2.2), Math.min(need, direct + 0.8)), enough = Math.max(some, Math.min(need, direct + 2.5));
  let most = -1, open = w.way;
  /** The smallest turn off the straight way, to this side, that leads on. */
  const round = (side: number, least: number, enough: number): number => {
    for (const turn of ROUND) {
      if (turn < least) continue;
      const room = roomTo(a, m, g, w.way + side * turn, enough, world);
      if (room >= enough - 0.05) return turn;
      if (room > most) { most = room; open = w.way + side * turn; }
    }
    return Infinity;
  };
  let turn = Infinity;
  if (g.side !== 0) {
    let now = g.side * wrap(g.way - w.way);
    if (now < -0.6) now += Math.PI * 2; // turned back past the other way round
    turn = round(g.side, now - 1.1, enough);
    // At a run rather on than back the way it came: between the trunks, though it does not see as far there as it would like.
    if (v > 1.5 && turn > now + 1.2) { const on = round(g.side, now - 0.5, some); if (on < now + 1.2) turn = on; }
    // The side it chose leads only back, the other one on: it changes its mind, once.
    if (!g.turned && turn > Math.max(1.6, now + 1.2)) {
      const on = round(-g.side, 0, enough);
      if (on < 1.3) { g.side = -g.side; g.round = 0; g.from = far; g.turned = true; turn = on; }
    }
  }
  if (turn === Infinity) {
    // One side or the other: whichever turns it less, and the one it was on a moment ago.
    const off = wrap(a.yaw - w.way), cost = (side: number, by: number) => by === Infinity ? by : by + 0.25 * Math.min(1.5, v / 4) * Math.abs(side * by - off) - (g.clear < 1.2 && g.last === side ? 0.5 : 0);
    const left = round(1, 0, enough), right = round(-1, 0, enough);
    if (left === Infinity && right === Infinity) { g.way = open; g.side ||= 1; g.boxed = true; return; }
    const side = cost(1, left) <= cost(-1, right) ? 1 : -1;
    if (side !== g.side) { g.side = side; g.round = 0; g.from = far; }
    turn = side > 0 ? left : right;
  }
  g.way = wrap(w.way + g.side * turn);
};

/** Dry, level enough and nothing solid within `r`. */
export const isFree = (world: WildlifeWorld, x: number, z: number, r = 0.5): boolean => {
  if (world.waterAt(x, z) !== null) return false;
  const y = world.groundAt(x, z);
  for (const s of around(world, x, z, r, seen)) if (minds(s, y, 1.4) && gapTo(s, x, z) < r) return false;
  return true;
};
const seen: Solid[] = [];

/** The nearest free place to this one, itself if it is; null when there is none within `reach`. */
export const freeSpot = (world: WildlifeWorld, x: number, z: number, r = 0.5, reach = 5): { x: number; z: number } | null => {
  if (isFree(world, x, z, r)) return { x, z };
  for (let d = 0.6; d <= reach; d += 0.6) for (let k = 0; k < 10; k++) {
    const t = (k / 10) * Math.PI * 2 + d, px = x + Math.sin(t) * d, pz = z + Math.cos(t) * d;
    if (isFree(world, px, pz, r)) return { x: px, z: pz };
  }
  return null;
};

/** Metres one can go from here before water, a wall of rock or a drop, or something long and solid; up to `far`. */
export const openWay = (world: WildlifeWorld, x: number, z: number, way: number, far: number, steep = 1.1): number => {
  const sx = Math.sin(way), sz = Math.cos(way);
  let h = world.groundAt(x, z), d = 0, step = 2.5;
  while (d < far) {
    // Further out it looks less closely, and at whole metres: land nobody has loaded yet is dear to ask for.
    const close = d < 15;
    step = Math.min(close ? 2.5 : d < 30 ? 4 : 6, far - d);
    d += step;
    const px = close ? x + sx * d : Math.round(x + sx * d), pz = close ? z + sz * d : Math.round(z + sz * d);
    if (world.waterAt(px, pz) !== null) return d - step;
    const to = world.groundAt(px, pz);
    if (Math.abs(to - h) > (close ? step : step + 0.7) * steep) return d - step;
    // Trunks are gone round; a wall, or a boulder as wide as one, is not run at.
    for (const s of around(world, px, pz, step / 2, seen)) if (minds(s, to, 1.4) && Math.hypot(s.bx - s.ax, s.bz - s.az) + s.r * 2 > 2.2 && s.top - to > 0.8 && gapTo(s, px, pz) < step / 2) return d - step;
    h = to;
  }
  return far;
};

/** Which way to run from somebody: straight off where the land lets one, else where there is most room. A yaw, and how far. */
export const wayFrom = (world: WildlifeWorld, x: number, z: number, from: { x: number; z: number }, far: number, not?: number): { way: number; far: number } => {
  const straight = Math.atan2(x - from.x, z - from.z);
  let best = straight, room = far, most = -Infinity;
  for (const turn of [0, 0.4, -0.4, 0.85, -0.85, 1.3, -1.3, 1.8, -1.8]) {
    const cost = far * 0.42 * (1 - Math.cos(turn));
    if (far - cost <= most) break; // not even all open would it be better
    const way = straight + turn, open = openWay(world, x, z, way, far);
    const worth = open - cost - (not !== undefined && Math.abs(wrap(way - not)) < 0.5 ? far * 0.4 : 0);
    if (worth > most) { most = worth; best = way; room = open; }
  }
  return { way: best, far: room };
};

/** True, once, when it has found no way to where it was going: time for another goal. */
export const gaveUp = (a: Agent): boolean => {
  if (!a.going?.lost) return false;
  a.going.lost = false;
  return true;
};
/** Whether it is on its way round something. */
export const isRounding = (a: Agent): boolean => !!a.going?.side;
export const isLeaping = (a: Agent): boolean => !!a.going?.leap;

/** Off the ground, at this speed up and on. `move` brings it down again. */
export const leap = (a: Agent, up: number, on: number, over: Solid | null = null): void => {
  (a.going ??= begin(a)).leap = { over, v: Math.min(on, Math.hypot(a.vx, a.vz)), to: on };
  a.air = 0.001; a.vy = up;
};

/** The ground under its feet, without steps: it follows a slope exactly, and drops no faster than a body falls. */
const stand = (a: Agent, v: number, dt: number, world: WildlifeWorld, close?: boolean): void => {
  const y = (close ? world.surfaceAt?.(a.x, a.z, a.y) : null) ?? world.groundAt(a.x, a.z), most = (4 + v * 2.2) * dt;
  a.y += clamp(y - a.y, -most, most);
};

/** Parts of a body, along it from its middle: how far, and how wide a part of `r`. */
const parts = (m: Mover, k: number): number => (k === 0 ? 0 : k === 1 ? m.nose : -m.tail);
const width = (m: Mover, k: number): number => (k === 0 ? m.r : m.r * 0.7);

/** Puts the body where it wants to be, but out of everything solid. False when there is no such place near by. It never gets deeper into a thing than it was before. */
const place = (a: Agent, m: Mover, g: Going, ox: number, oz: number, oyaw: number): boolean => {
  const all = g.strain > 0.4 ? 1 : 3; // wedged: only its middle counts, or it could not turn
  const high = a.y + (a.air ?? 0);
  for (let pass = 0; pass < 4; pass++) {
    let worst = 0;
    for (const s of g.near) {
      if (s === g.leap?.over || !minds(s, high, m.tall)) continue;
      const reach = Math.hypot(s.bx - s.ax, s.bz - s.az) + s.r + m.r + m.nose;
      if (Math.abs(a.x - s.ax) > reach || Math.abs(a.z - s.az) > reach) continue;
      for (let k = 0; k < all; k++) {
        const o = parts(m, k), r = width(m, k), x = a.x + Math.sin(a.yaw) * o, z = a.z + Math.cos(a.yaw) * o, deep = r - gapTo(s, x, z);
        if (deep <= 1e-4) continue;
        const was = Math.max(0, r - gapTo(s, ox + Math.sin(oyaw) * o, oz + Math.cos(oyaw) * o)), by = deep - was;
        if (by <= 1e-4) continue;
        worst = Math.max(worst, by);
        const ex = s.bx - s.ax, ez = s.bz - s.az, l = ex * ex + ez * ez, t = l > 0 ? clamp(((x - s.ax) * ex + (z - s.az) * ez) / l, 0, 1) : 0;
        const nx = x - s.ax - ex * t, nz = z - s.az - ez * t, d = Math.hypot(nx, nz);
        if (d < 1e-4) return false;
        a.x += (nx / d) * (by + 1e-4); a.z += (nz / d) * (by + 1e-4);
      }
    }
    if (worst === 0) return true;
  }
  return false;
};

/** One moment of a walker's (or a fish's) way. */
export function move(a: Agent, m: Mover, w: Wish, dt: number, world: WildlifeWorld): void {
  if (!(dt > 0)) return;
  // A long frame is two short ones: at a run it would be past its turn, or against the trunk, before it looked again.
  if (dt > 0.022 && Math.hypot(a.vx, a.vz) > 3) { move(a, m, w, dt / 2, world); move(a, m, w, dt / 2, world); return; }
  const g = a.going ??= begin(a);
  const x0 = a.x, z0 = a.z, yaw0 = a.yaw;
  let v = Math.hypot(a.vx, a.vz);

  if (g.leap) {
    a.vy -= G * dt;
    a.air = (a.air ?? 0) + a.vy * dt;
    a.turnRate = 0;
    v = g.leap.v = Math.min(g.leap.to, g.leap.v + THRUST * dt);
    a.x += Math.sin(a.yaw) * v * dt; a.z += Math.cos(a.yaw) * v * dt;
    if (barredAt(m, a.x, a.z, world) && !barredAt(m, x0, z0, world) || !place(a, m, g, x0, z0, yaw0)) { a.x = x0; a.z = z0; v = g.leap.v = g.leap.to = 0; }
    a.vx = Math.sin(a.yaw) * v; a.vz = Math.cos(a.yaw) * v;
    const y = world.groundAt(a.x, a.z);
    a.air += a.y - y; a.y = y; // the ground may fall away under a leap: its height in the world goes on in one line
    // Uphill the ground may rise faster than they do: they go up with it, never into it (they sank in, and were thrown out as they came down).
    if (a.air < 0 && a.vy > 0) a.air = 0;
    if (a.air <= 0 && a.vy <= 0) { a.air = undefined; a.vy = 0; g.leap = undefined; g.look = 0; g.px = a.x; g.pz = a.z; g.held = 0; }
    return;
  }

  // Somebody to go round, where they are now.
  let n = 0;
  if (w.shun) for (const s of w.shun) {
    if (!s || Math.abs(s.x - a.x) > 16 || Math.abs(s.z - a.z) > 16 || Math.abs((s.y ?? a.y) - a.y) > 4) continue;
    const c = g.shuns[n++] ??= { ax: 0, az: 0, bx: 0, bz: 0, r: 0.45, low: -1e9, top: 1e9 };
    c.ax = c.bx = s.x; c.az = c.bz = s.z; c.r = 0.45;
  }
  const people = n;
  // One of its own that stands, or comes the other way, is in the way too: pushed against, it would only push back. (In flight they all set off at once.)
  if (w.mates && !w.quick && w.speed > 0.05 && w.far !== undefined && w.far < Infinity && w.far > m.room * 3) for (const b of w.mates) {
    if (b === a || b.vx * Math.sin(w.way) + b.vz * Math.cos(w.way) > w.speed * 0.4 || Math.hypot(b.x - a.x, b.z - a.z) > 4) continue;
    const c = g.shuns[n++] ??= { ax: 0, az: 0, bx: 0, bz: 0, r: 0, low: -1e9, top: 1e9 };
    c.ax = c.bx = b.x; c.az = c.bz = b.z; c.r = m.room * 2 - m.r - MARGIN;
  }
  g.shuns.length = n;

  let speed = w.speed, way = w.way, quick = !!w.quick;
  g.look -= dt; g.clear += dt;
  if (g.side !== 0) g.round += dt;
  const goes = speed > 0.05;

  // Something came to stand where it is, or the water rose: out, by the shortest way.
  if (g.look <= 0 && !goes) { around(world, a.x, a.z, 2, g.near); g.look = 0.4 + a.seed * 0.2; g.side = 0; if (!g.out) seekOut(a, m, g, world); }
  if (g.out) {
    const dx = g.out.x - a.x, dz = g.out.z - a.z, d = Math.hypot(dx, dz);
    if (d < 0.15) g.out = undefined;
    else {
      // Nose first once it has turned; until then no more than a shuffle.
      const off = wrap(Math.atan2(dx, dz) - a.yaw), pace = Math.abs(off) < 0.5 ? Math.max(0.9, m.ease * 0.4) : 0.45, t = Math.min(d, (v = Math.min(pace, Math.max(v - m.brake * dt, Math.min(pace, v + m.ease * dt)))) * dt);
      a.turnRate = clamp(off * 4, -m.turn, m.turn);
      a.yaw = wrap(a.yaw + a.turnRate * dt);
      a.x += (dx / d) * t; a.z += (dz / d) * t;
      a.vx = (dx / d) * (t / dt); a.vz = (dz / d) * (t / dt);
      if (m.swims === undefined) stand(a, v, dt, world, w.close);
      g.held = 0; g.look = 0;
      return;
    }
  }

  if (goes) {
    if (g.look <= 0 || Math.abs(wrap(w.way - g.wished)) > 0.5) {
      lookAbout(a, m, g, w, v, world);
      g.look = quick || v > 4 || Math.abs(wrap(g.way - a.yaw)) > 0.25 ? 0.066 : 0.15;
      const bend = wrap(g.way - a.yaw), reach = clamp(v * 0.5 + (v * v) / (2 * m.brake) + 1.5, 2, 14);
      g.ahead = Math.abs(bend) < 0.02 && g.side === 0 ? 99 : roomTo(a, m, g, a.yaw, reach, world);
      // A finger's breadth beside a trunk, with the way it chose open: the last bit of turning is no reason to stand.
      if (v < 1.5 && g.ahead < 1 && !g.boxed && Math.abs(bend) < 0.12) g.ahead = Math.max(g.ahead, roomTo(a, m, g, g.way, reach, world));
      // In a bend it is not where its nose points now that it will run into something.
      if (v > 1.5 && Math.abs(bend) > 0.04) g.ahead = Math.min(g.ahead, roomInBend(a, m, g, bend, v, world));
      if (v < 1.5 && deepIn(a, m, g)) seekOut(a, m, g, world); // (at a run it comes out by itself, or is stopped first: `place` lets it no deeper)
      // It is there, but for a trunk.
      if (w.settles && (w.far ?? 9) < 2.6 && g.side !== 0) g.round += 5;
    } else g.ahead -= v * dt;
    way = g.way;
    if (w.settles && (w.far ?? 9) < 2.6 && g.side !== 0) speed = 0;
    // Beside one another, not in one another's way.
    if (w.mates && v > 0.8) for (const b of w.mates) {
      if (b === a) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), wide = m.room * 2.6;
      if (d > wide || d < 1e-3 || dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw) < -m.room) continue;
      way -= Math.sign(wrap(Math.atan2(dx, dz) - a.yaw) || 1) * 0.35 * (1 - d / wide);
    }
  }

  // Turning: quick on the spot, in ever wider bends the faster it goes. Never at once.
  const off = goes && speed > 0 || w.face ? wrap(way - a.yaw) : 0, most = Math.min(quick && v < 1.5 ? m.turn * 1.4 : m.turn, m.grip / Math.max(v, 0.1));
  const rate = clamp(clamp(off * 5, -Math.abs(off) / dt, Math.abs(off) / dt), -most, most), was = a.turnRate ?? 0;
  a.turnRate = Math.abs(rate - was) > m.turn * 9 * dt ? was + Math.sign(rate - was) * m.turn * 9 * dt : rate;
  if (Math.abs(a.turnRate) > most) a.turnRate = Math.sign(a.turnRate) * most;
  a.yaw = wrap(a.yaw + a.turnRate * dt);

  // Speed: no more than lets it make the turn in the room there is, or stop in it.
  if (goes && speed > 0) {
    const bend = Math.sin(Math.min(Math.PI / 2, Math.abs(off))), room = Math.max(0.05, g.ahead);
    if (Math.abs(off) > 0.3) {
      speed = Math.min(speed, Math.max(0.35, Math.sqrt((m.grip * Math.min(room, (w.far ?? 99) * 0.5)) / bend)));
      if (Math.abs(off) > 0.9) speed = Math.min(speed, Math.max(0.45, w.speed * (1.25 - 0.45 * Math.abs(off))));
    }
    speed = Math.min(speed, Math.max(g.strain > 0 || Math.abs(off) > 0.05 ? 0.3 : 0, Math.sqrt(2 * m.brake * 0.7 * Math.max(0, g.ahead - 0.05))));
  }
  const change = (speed > v ? (quick ? m.accel : m.ease) : v > 2 && g.ahead < (v * v) / (2 * m.brake) ? m.brake * 1.7 : quick || v > 3 ? m.brake : Math.max(m.ease, 3)) * dt; // on its haunches when it sees the trunk late
  v = Math.abs(speed - v) <= change ? speed : v + Math.sign(speed - v) * change;

  // A low thing right ahead: up and over.
  if (m.leap && v > 0.5 && Math.abs(off) < 0.35) {
    const sx = Math.sin(a.yaw), sz = Math.cos(a.yaw);
    for (const s of g.near) {
      if (!minds(s, a.y, m.tall)) continue;
      const d = meets(s, a.x, a.z, sx, sz, m.r + MARGIN + s.r);
      if (d === Infinity || d > 5) continue;
      const over = leapOver(m, s, a.y, sx, sz, v);
      // From where the middle of the leap is over the middle of the thing.
      if (!over || d + m.r + MARGIN + s.r > over.long / 2 + v * dt || !landsWell(a, m, g, s, sx, sz, d + s.r + m.r + MARGIN + over.long / 2, world)) continue;
      leap(a, over.up, over.pace, s);
      return move(a, m, w, dt, world); // off in this very frame: one without a step looks like running into something
    }
  }

  // Seen too late, a trunk or a bank stops it hard; but its legs take the last half metre, not its nose.
  if (v > 3) v = Math.min(v, Math.max(Math.sqrt(2 * BUMP * touches(a, m, g, (v * v) / (2 * BUMP) + v * dt, world)), v - (BUMP + 60) * dt));

  // On its feet, in steps too short to pass through anything.
  const sx = Math.sin(a.yaw), sz = Math.cos(a.yaw), long = v * dt, steps = g.near.length ? Math.max(1, Math.ceil(long / 0.14)) : 1;
  let yaw = yaw0;
  for (let i = 0; i < steps && (long > 0 || i === 0); i++) {
    const x = a.x, z = a.z;
    a.x += (sx * long) / steps; a.z += (sz * long) / steps;
    const stop = !place(a, m, g, x, z, yaw);
    // A steep bit it did not see coming: it runs up on it and loses its pace there. Before water, or a step like a wall, it stands.
    const steep = !stop && long > 0 && shut(m, g, x, z, a.x, a.z, world), late = steep && v > 1.5 && !barredAt(m, a.x, a.z, world) && Math.abs(world.groundAt(a.x + sx * 0.5, a.z + sz * 0.5) - world.groundAt(x, z)) < 0.65;
    if (late) { g.ahead = 0; g.look = 0.15; }
    if (stop || steep && !late) { a.x = x; a.z = z; if (stop && g.strain <= 0.4) a.yaw = yaw; break; }
    yaw = a.yaw;
  }

  // Turning on the spot beside a wall pushes it off that wall: at the pace of a step, however quick the turn.
  const least = 0.58 * dt;
  let shoved = long > 0.35 * dt ? 0 : Math.hypot(a.x - x0, a.z - z0);
  if (shoved > least) {
    const k = least / shoved;
    shoved = least;
    a.x = x0 + (a.x - x0) * k; a.z = z0 + (a.z - z0) * k; a.yaw = wrap(yaw0 + wrap(a.yaw - yaw0) * k); a.turnRate *= k;
  }

  // Its own kind, and people, are eased apart, never thrown.
  let ex = 0, ez = 0;
  const ease = (x: number, z: number, keep: number, fast: number, soft = Infinity): void => {
    const dx = a.x - x, dz = a.z - z, d = Math.hypot(dx, dz);
    if (d >= keep) return;
    const by = Math.min((keep - d) * Math.min(1, soft * dt), fast * dt), t = d > 1e-3 ? 0 : a.seed * 6.3;
    ex += (d > 1e-3 ? dx / d : Math.sin(t)) * by; ez += (d > 1e-3 ? dz / d : Math.cos(t)) * by;
  };
  // At a run it can give way in its stride; standing, by a step to the side and no more, however many push: one shoved along faster than it can step slides.
  const on = Math.max(0, ((a.x - x0) * sx + (a.z - z0) * sz) / dt), gives = Math.min(Math.max(0.5, v * 0.28), Math.max(0.58 - on, on * 0.5));
  if (w.mates && !w.still) for (const b of w.mates) if (b !== a) ease(b.x, b.z, m.room * 2, gives, 4); // the nearer the more: all at once, it would be out and back in again, frame by frame
  for (let i = 0; i < people; i++) { const s = g.shuns[i]; ease(s.ax, s.az, s.r + m.r, 1); }
  // At a run only aside: pushed on from behind and held back in front, one that overtakes another jerked from the one to the other.
  if (v > 3 && w.mates?.some((b) => b !== a && Math.hypot(b.x - a.x, b.z - a.z) < m.room * 2 && b.vx * sx + b.vz * sz > 0.85 * Math.hypot(b.vx, b.vz))) { const along = ex * sx + ez * sz; ex -= sx * along; ez -= sz * along; }
  const push = Math.hypot(ex, ez), top = Math.max(0, gives * dt - shoved);
  if (push > top) { ex *= top / push; ez *= top / push; }
  if (ex !== 0 || ez !== 0) {
    const x = a.x, z = a.z;
    a.x += ex; a.z += ez;
    if (!place(a, m, g, x, z, a.yaw) || shut(m, g, x, z, a.x, a.z, world)) { a.x = x; a.z = z; }
  }

  const went = Math.max(0, ((a.x - ex - x0) * sx + (a.z - ez - z0) * sz) / dt);
  if (went < v - 0.01) v = went;
  a.vx = Math.sin(a.yaw) * v; a.vz = Math.cos(a.yaw) * v;
  if (m.swims === undefined) stand(a, v, dt, world, w.close);

  // Getting anywhere? If not: the other side, then harder, and in the end not at all.
  g.rests = goes && w.settles && speed === 0 ? (g.rests ?? 0) + dt : 0;
  if (!goes || (w.settles && speed === 0)) { g.held = 0; g.px = a.x; g.pz = a.z; g.strain = Math.max(0, g.strain - dt); return; }
  if (Math.hypot(a.x - g.px, a.z - g.pz) > Math.min(0.6, 0.2 + w.speed * 0.2)) { g.px = a.x; g.pz = a.z; g.held = 0; g.strain = Math.max(0, g.strain - 0.1); }
  else {
    const before = g.held;
    g.held += Math.abs(off) > 0.5 ? dt * 0.25 : g.boxed ? dt * 2 : dt; // (nothing open on either side: no use waiting) // turning round takes its time: that is no reason to turn back
    if (before < 1 && g.held >= 1 && v > 0.4 && g.side !== 0 && g.round < 2.5) g.held = 0.6; // just now it comes free: this is not the moment to try the other side
    if (before < 1 && g.held >= 1) { g.side = g.side ? -g.side : a.seed < 0.5 ? 1 : -1; g.round = 0; g.from = w.far ?? Infinity; g.look = 0; }
    if (g.held > 1.4) {
      // In a hole, or before a wall? Asked once for each try, and not again half-way up.
      if (before <= 1.4 && (!g.hole || Math.hypot(a.x - g.hole.x, a.z - g.hole.z) > 4)) g.hole = hemmedIn(a, m, g, world) ? { x: a.x, y: a.y, z: a.z } : undefined;
      g.strain = Math.min(3, g.strain + dt * 0.8);
    }
    if (g.held > 2.2) { g.lost = true; g.held = 1.2; }
  }
  // On its legs all the while and no nearer to where it is going: not this way.
  const far = w.far ?? Infinity;
  if (Math.abs(far - g.far) > 1.5 || far < g.best - 0.4) { g.best = far; g.vain = 0; } else if (g.side !== 0) g.vain += dt;
  g.far = far;
  if (g.vain > PATIENCE) { g.lost = true; g.vain = 0; g.best = far; g.side = -g.side; g.round = 0; }
}

/** Whether its middle is in something. */
const deepIn = (a: Agent, m: Mover, g: Going): boolean => {
  for (const s of g.near) if (minds(s, a.y, m.tall) && gapTo(s, a.x, a.z) < m.r * 0.7) return true;
  return false;
};
const seekOut = (a: Agent, m: Mover, g: Going, world: WildlifeWorld): void => {
  if (m.swims !== undefined || !(deepIn(a, m, g) || barredAt(m, a.x, a.z, world))) return;
  const reach = 9, all = around(world, a.x, a.z, reach + 1, []).filter((s) => minds(s, a.y, m.tall) && gapTo(s, a.x, a.z) >= m.r * 0.7);
  // Out of what it is in, but through nothing else: no neighbouring wall, no water, no cliff.
  for (let d = 0.6; d <= reach; d += 0.6) for (let k = 0; k < 14; k++) {
    const t = (k / 14) * Math.PI * 2 + d, sx = Math.sin(t), sz = Math.cos(t), x = a.x + sx * d, z = a.z + sz * d;
    if (all.some((s) => meets(s, a.x, a.z, sx, sz, s.r + m.r) < d) || !isFree(world, x, z, m.r + 0.08)) continue;
    let clear = true;
    for (let r = 0; clear && r < d; r += 0.4) clear = !shut(m, g, a.x + sx * r, a.z + sz * r, a.x + sx * Math.min(d, r + 0.4), a.z + sz * Math.min(d, r + 0.4), world);
    if (clear) { g.out = { x, z }; return; }
  }
  g.out = freeSpot(world, a.x, a.z, m.r + 0.08, reach) ?? undefined;
};
/** Nothing open for more than a few steps, whichever way it looks. */
const hemmedIn = (a: Agent, m: Mover, g: Going, world: WildlifeWorld): boolean => {
  g.hole = undefined;
  around(world, a.x, a.z, 5, g.near);
  for (let k = 0; k < 12; k++) if (roomTo(a, m, g, (k / 12) * Math.PI * 2, 4, world) >= 3.9) return false;
  return true;
};
