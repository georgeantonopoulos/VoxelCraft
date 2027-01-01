import { gaveUp } from './going';
import { lightOf } from './hours';
import type { Agent, Group, WildlifeWorld } from './wildlifeSim';

/**
 * Hares box: in the half-light one runs at another, both stand up and drum at each other with the forepaws, one breaks
 * off and is chased round, turns, and up they stand again. Nobody is hurt. Pure.
 */
export const BOXING = {
  /** How near two have to be to begin with, and how near they stand when they box (m). */
  sees: 14, near: 0.46,
  /** And how much higher one may stand than the other, to begin with and to reach each other (m). */
  above: 2.5, level: 0.35,
  /** Seconds on their hind legs, and of the chase between; how often they stand up; how fast they run at each other and round (m/s). */
  stands: [1.8, 3.4], chases: [1.4, 2.8], times: [2, 4], runs: 6.5,
  /** Seconds until the same hares feel like it again; and after how long they give up getting to each other. */
  rests: [50, 130], meets: 7,
} as const;

type Rand = () => number;
export interface Bout { a: Agent; b: Agent; does: 'meet' | 'box' | 'chase'; left: number; times: number; /** Which way round the chase goes. */ round: number }
const within = (r: readonly [number, number], rand: Rand) => r[0] + rand() * (r[1] - r[0]);
const gap = (a: Agent, b: Agent) => Math.hypot(a.x - b.x, a.z - b.z);

/** Once a frame for a group of hares. `calm`: they feed, and nobody is near. */
export function updateBout(g: Group, calm: boolean, dt: number, world: WildlifeWorld, rand: Rand): void {
  const over = (): void => { for (const h of [g.bout!.a, g.bout!.b]) { if (h.habit?.what === 'box') h.habit = undefined; h.stand = undefined; h.t = 0; } g.bout = undefined; g.boxes = within(BOXING.rests, rand); };
  const c = world.conditions;
  if (c?.sun === undefined) return; // nobody says what hour it is
  g.boxes = Math.max(0, (g.boxes ?? within(BOXING.rests, rand) * rand()) - dt);
  if (!calm || lightOf(c.sun).half < 0.5 || (c.rain ?? 0) > 0.1) { if (g.bout) over(); return; }
  if (!g.bout) {
    if (g.boxes > 0) return;
    const up = g.members.filter((h) => !h.low && !h.lag && !h.wait && !h.habit), [a] = up, b = up.find((o) => o !== a && gap(o, a) < BOXING.sees && Math.abs(o.y - a.y) < BOXING.above);
    if (!b) { g.boxes = 5; return; }
    g.bout = { a, b, does: 'meet', left: BOXING.meets, times: Math.round(within(BOXING.times, rand)), round: rand() < 0.5 ? 1 : -1 };
  }
  const o = g.bout, d = gap(o.a, o.b);
  if (!g.members.includes(o.a) || !g.members.includes(o.b)) return over();
  o.left -= dt;
  if (o.does === 'meet') {
    if (d < BOXING.near + 0.1 && Math.abs(o.a.y - o.b.y) < BOXING.level) { o.does = 'box'; o.left = within(BOXING.stands, rand); for (const h of [o.a, o.b]) h.habit = { what: 'box', t: 0 }; }
    else if (o.left <= 0 || gaveUp(o.a) || gaveUp(o.b)) over(); // no way to each other
  } else if (o.does === 'box') {
    for (const h of [o.a, o.b]) if (h.habit) h.habit.t += dt;
    if (o.left <= 0) {
      for (const h of [o.a, o.b]) h.habit = undefined;
      if (--o.times <= 0) return over();
      // One has had enough, and runs; now and then it is the other one.
      if (rand() < 0.4) [o.a, o.b] = [o.b, o.a];
      o.does = 'chase'; o.left = within(BOXING.chases, rand); o.round = rand() < 0.5 ? 1 : -1;
      o.a.amp = Math.atan2(o.a.x - o.b.x, o.a.z - o.b.z);
    }
  } else if (o.left <= 0) { o.does = 'meet'; o.left = BOXING.meets; }
}

/** What one of the two does now. Undefined for everybody else. */
export const boxes = (a: Agent, g: Group, dt: number): { way: number; speed: number; far: number; face: boolean; stand: boolean } | undefined => {
  const o = g.bout;
  if (!o || a !== o.a && a !== o.b) return undefined;
  const b = a === o.a ? o.b : o.a, way = Math.atan2(b.x - a.x, b.z - a.z), d = gap(a, b);
  if (o.does === 'box') return { way, speed: 0, far: Infinity, face: true, stand: true };
  if (o.does === 'chase' && a === o.a) { // round and round, not away over the hill
    const about = Math.cos(a.amp - a.yaw) < 0.7 && Math.hypot(a.vx, a.vz) < 1; // turned about first, and then off
    if (!about) a.amp += o.round * 1.5 * dt;
    return { way: a.amp, speed: about ? 0 : BOXING.runs, far: Infinity, face: about, stand: false };
  }
  // The other lets it get away a little, and keeps a length or two behind.
  if (o.does === 'chase') return { way, speed: d < 1.3 ? 0 : d < 2 ? BOXING.runs * 0.8 : BOXING.runs * 1.1, far: Infinity, face: d < 1.3, stand: false };
  // At each other, and pulled up in time.
  const room = Math.max(0, (d - BOXING.near) / 2);
  return { way, speed: room < 0.03 ? 0 : Math.min(BOXING.runs, 0.5 + Math.sqrt(12 * room)), far: room, face: room < 0.03, stand: false };
};
