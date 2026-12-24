import { turnTo } from './hunting';
import { wariness } from './needs';
import type { Agent, Group, PlayerInfo, WildlifeWorld } from './wildlifeSim';

/**
 * The pike. It lives alone and hardly ever moves: it hangs above the bed near
 * the bank, facing open water, and waits. When a school comes near it turns,
 * slides closer without a stir, and then it is suddenly there. It mostly misses.
 */

export const PIKE = {
  cruise: 0.55, creep: 0.3, dash: 7.5, away: 4.5,
  /** How far it notices fish, how near it lets them come before it strikes, how near it ever gets (metres). */
  sees: 8, strikes: 2.6, misses: 0.45,
  /** Seconds a strike lasts, and how long it sulks after one. */
  burst: 0.6, leave: [40, 90] as const,
  hungerEvery: 90, hungry: 0.4,
  /** Seconds in one lie before it looks for another. */
  lies: [40, 110] as const,
  /** Water it needs above the bed, and how high it hangs over it (metres). */
  depth: 1.1, over: 0.4,
  shy: 2.8,
  /** Weed this thick (0..1) hides a fish: it does not strike into it. */
  thicket: 0.7,
};

type Rand = () => number;
const between = ([a, b]: readonly [number, number], rand: Rand): number => a + (b - a) * rand();

/** Water above the bed here, 0 on land. */
const depthAt = (x: number, z: number, world: WildlifeWorld): number => { const s = world.waterAt(x, z); return s === null ? 0 : Math.max(0, s - world.groundAt(x, z)); };

/** A place to lie in wait: shallow enough to hide by the bank, deep enough to turn, with open water before it. */
export const lieNear = (x: number, z: number, reach: number, world: WildlifeWorld, rand: Rand): { x: number; z: number; yaw: number } | null => {
  let best: { x: number; z: number; yaw: number } | null = null, most = 0;
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2, r = 3 + rand() * reach, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, d = depthAt(px, pz, world);
    if (d < PIKE.depth || !clear(x, z, px, pz, world)) continue;
    // Which way the bed falls off: that is where the fish come from.
    const gx = depthAt(px + 3, pz, world) - depthAt(px - 3, pz, world), gz = depthAt(px, pz + 3, world) - depthAt(px, pz - 3, world), fall = Math.hypot(gx, gz);
    const worth = Math.min(1.5, fall) + 1 / (0.6 + Math.abs(d - 1.7)) + (world.weed?.(px, pz) ?? 0) * 1.2; // striped to be lost among weed
    if (worth > most) { most = worth; best = { x: px, z: pz, yaw: fall > 0.05 ? Math.atan2(gx, gz) : rand() * Math.PI * 2 }; }
  }
  return best;
};

/** Deep enough all the way. */
const clear = (x0: number, z0: number, x1: number, z1: number, world: WildlifeWorld): boolean => {
  const d = Math.hypot(x1 - x0, z1 - z0);
  for (let r = 1.5; r < d; r += 1.5) if (depthAt(x0 + (x1 - x0) * r / d, z0 + (z1 - z0) * r / d, world) < PIKE.depth * 0.8) return false;
  return true;
};

/** Straight on through the water; false where it gets too shallow. */
const swim = (a: Agent, speed: number, accel: number, dt: number, world: WildlifeWorld): boolean => {
  const now = Math.hypot(a.vx, a.vz), v = now + Math.sign(speed - now) * Math.min(Math.abs(speed - now), accel * dt);
  a.vx = Math.sin(a.yaw) * v; a.vz = Math.cos(a.yaw) * v;
  const ahead = 0.5 + v * 0.12;
  if (depthAt(a.x + a.vx * dt + Math.sin(a.yaw) * ahead, a.z + a.vz * dt + Math.cos(a.yaw) * ahead, world) < PIKE.depth * 0.6) { a.vx = a.vz = 0; return false; }
  a.x += a.vx * dt; a.z += a.vz * dt;
  return true;
};

export function updatePike(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const [a] = g.members;
  g.timer -= dt;
  g.leave = (g.leave ?? rand() * 20) - dt;
  g.hunger = Math.min(1, (g.hunger ?? rand()) + dt / PIKE.hungerEvery);
  const near = Math.hypot(a.x - player.x, a.y - player.y, a.z - player.z);
  const surface = world.waterAt(a.x, a.z), bed = world.groundAt(a.x, a.z);
  let height = bed + PIKE.over + a.seed * 0.25;

  if (g.state !== 'flee' && near < PIKE.shy * wariness(a.x, a.z, player, world)) {
    g.state = 'flee'; g.timer = 1.6 + rand(); g.leave = Math.max(g.leave, 20);
  }

  const prey = g.state === 'lurk' && g.hunger > PIKE.hungry && g.leave <= 0 || g.state === 'stalk' || g.state === 'strike' ? world.prey?.(a.x, a.z, PIKE.sees * 1.3, 'fish') ?? null : null;
  const far = prey ? Math.hypot(prey.x - a.x, prey.z - a.z) : Infinity;

  switch (g.state) {
    case 'lurk': {
      const v = Math.exp(-dt * 3); // glides to a stop
      if (!swim(a, Math.hypot(a.vx, a.vz) * v, 99, dt, world)) a.vx = a.vz = 0;
      if (prey && far < PIKE.sees) { g.state = 'stalk'; g.timer = 25; break; }
      if (g.timer <= 0) {
        const to = lieNear(a.x, a.z, 16, world, rand);
        g.timer = 10;
        if (to) { g.state = 'swim'; g.tx = to.x; g.tz = to.z; a.turn = to.yaw; g.timer = 60; }
      } else if (a.turn !== undefined) turnTo(a, a.x + Math.sin(a.turn), a.z + Math.cos(a.turn), dt * 0.7);
      break;
    }
    case 'stalk':
      if (!prey || g.timer <= 0) { g.state = 'lurk'; g.timer = between(PIKE.lies, rand); a.turn = undefined; g.leave = 15; break; }
      turnTo(a, prey.x, prey.z, dt * 1.6);
      swim(a, far > PIKE.strikes ? PIKE.creep : 0, 0.5, dt, world);
      height = Math.max(bed + 0.3, prey.y - 0.15);
      if (far < PIKE.strikes && (world.weed?.(prey.x, prey.z) ?? 0) < PIKE.thicket && Math.cos(Math.atan2(prey.x - a.x, prey.z - a.z) - a.yaw) > 0.94) { g.state = 'strike'; g.timer = PIKE.burst; }
      break;
    case 'strike':
      if (prey) { turnTo(a, prey.x, prey.z, dt * 5); height = prey.y; }
      if (g.timer <= 0 || !prey || far < PIKE.misses || !swim(a, PIKE.dash, 45, dt, world)) {
        g.state = 'lurk'; g.timer = 5 + rand() * 8; g.leave = between(PIKE.leave, rand); g.hunger = Math.max(0, g.hunger - 0.3); a.turn = undefined;
      }
      break;
    case 'flee': {
      // Off into the deep with one stroke of the tail.
      const straight = Math.atan2(a.x - player.x, a.z - player.z);
      let way = straight, most = -1;
      for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) { const d = depthAt(a.x + Math.sin(straight + turn) * 4, a.z + Math.cos(straight + turn) * 4, world) - Math.abs(turn) * 0.4; if (d > most) { most = d; way = straight + turn; } }
      turnTo(a, a.x + Math.sin(way), a.z + Math.cos(way), dt * 7);
      if (!swim(a, PIKE.away, 22, dt, world)) a.yaw += dt * 5;
      if (g.timer <= 0) { g.state = 'lurk'; g.timer = 4 + rand() * 6; a.turn = undefined; }
      break;
    }
    default: { // on its way to another lie
      turnTo(a, g.tx, g.tz, dt * 1.4);
      const left = Math.hypot(g.tx - a.x, g.tz - a.z);
      if (left < 0.6 || g.timer <= 0 || !swim(a, PIKE.cruise, 0.6, dt, world)) { g.state = 'lurk'; g.timer = between(PIKE.lies, rand); }
    }
  }

  const quick = g.state === 'strike' ? 9 : 1.2;
  if (surface !== null) height = Math.min(height, surface - 0.35);
  const rise = (Math.max(height, bed + 0.22) - a.y) * Math.min(1, dt * quick), v = Math.hypot(a.vx, a.vz);
  a.y += rise; a.vy = 0;
  a.pitch += (Math.atan2(rise / Math.max(dt, 1e-3), Math.max(0.8, v)) * 0.6 - a.pitch) * Math.min(1, dt * 4);
  a.amp = Math.min(1, v / 3);
  a.phase += dt * (1 + v * 3);
}
