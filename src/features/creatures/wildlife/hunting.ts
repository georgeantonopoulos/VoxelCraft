import { updateDeer, type Agent, type Group, type GroupKind, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';

/**
 * The fox: hunter of small things. Fed, it trots about and noses the ground.
 * Hungry, it listens for mice and leaps on them nose first, or creeps up on a
 * hare and gives chase. Hares are faster, so it mostly goes without.
 */

export const FOX = {
  walk: 1.5, run: 9.6, alertDist: 22, fleeDist: 11, calmDist: 40,
  /** Seconds from a meal to an empty stomach. */
  hungerEvery: 200,
  /** Hungry from here on. */
  hungry: 0.45,
  /** How far it notices a hare, how near it creeps before it runs, how long it runs (metres, seconds). */
  notices: 42, creepTo: 7, chase: 5,
  /** The leap: upwards and forwards (m/s). */
  leapUp: 3.7, leapOn: 1.7,
  mouse: 0.45,
  /** This near it snaps, misses and pulls up; then it lets hares be for a while (metres, seconds). */
  snap: 1.8, leave: 40,
};

type Rand = () => number;
const G = 9.8;

/** How a leaping fox points: up as it leaves, down on the mouse as it lands (radians, nose up +). */
export const leapPitch = (vy: number): number => Math.max(-1.05, Math.min(0.5, vy * 0.24 - (vy < 0 ? 0.1 : 0)));

export const turnTo = (a: Agent, x: number, z: number, k: number): void => {
  const d = Math.atan2(x - a.x, z - a.z) - a.yaw;
  a.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, k);
};

/** Straight on at `speed`, unless there is water. */
export const go = (a: Agent, speed: number, accel: number, dt: number, world: WildlifeWorld): boolean => {
  const now = Math.hypot(a.vx, a.vz), v = now + Math.sign(speed - now) * Math.min(Math.abs(speed - now), accel * dt);
  a.vx = Math.sin(a.yaw) * v; a.vz = Math.cos(a.yaw) * v;
  if (world.waterAt(a.x + a.vx * (dt + 0.25), a.z + a.vz * (dt + 0.25)) !== null) { a.vx = a.vz = 0; return false; }
  a.x += a.vx * dt; a.z += a.vz * dt;
  a.y += (world.groundAt(a.x, a.z) - a.y) * Math.min(1, dt * 12);
  return true;
};

/** Is there water on the straight way there? */
const waterBetween = (a: Agent, b: Agent, world: WildlifeWorld): boolean => {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  for (let r = 2; r < d; r += 2) if (world.waterAt(a.x + (b.x - a.x) * r / d, a.z + (b.z - a.z) * r / d) !== null) return true;
  return false;
};

export function updateFox(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const [fox] = g.members;
  g.hunger = Math.min(1, (g.hunger ?? rand()) + dt / FOX.hungerEvery);
  g.leave = Math.max(0, (g.leave ?? 0) - dt);
  const away = Math.hypot(player.x - fox.x, player.z - fox.z);

  if (g.state === 'pounce') {
    g.timer -= dt;
    if (fox.air === undefined && g.timer > 0) { // ears down on the spot, quite still
      fox.vx = fox.vz = 0; fox.head = 0; fox.pitch = 0;
      if (away < FOX.fleeDist) g.state = 'graze';
      return;
    }
    if (fox.air === undefined) { fox.air = 0; fox.vy = FOX.leapUp; }
    if (fox.air > 0 || fox.vy > 0) {
      fox.vy -= G * dt;
      fox.air = Math.max(0, fox.air + fox.vy * dt);
      fox.vx = Math.sin(fox.yaw) * FOX.leapOn; fox.vz = Math.cos(fox.yaw) * FOX.leapOn;
      if (world.waterAt(fox.x + fox.vx * 0.3, fox.z + fox.vz * 0.3) === null) { fox.x += fox.vx * dt; fox.z += fox.vz * dt; }
      fox.y = world.groundAt(fox.x, fox.z);
      fox.pitch = leapPitch(fox.vy);
      if (fox.air > 0) return;
    }
    // Down: caught or not, it looks for the mouse a while.
    fox.air = undefined; fox.vx = fox.vy = fox.vz = 0; fox.pitch = 0; fox.head = 1;
    if (rand() < FOX.mouse) g.hunger = Math.max(0, g.hunger - 0.5);
    g.state = 'graze'; g.timer = 2.5 + rand() * 4;
    return;
  }

  if (g.state === 'stalk' || g.state === 'hunt') {
    g.timer -= dt;
    const prey = world.prey?.(fox.x, fox.z, FOX.notices + 20) ?? null;
    const near = prey ? Math.hypot(prey.x - fox.x, prey.z - fox.z) : Infinity;
    if (!prey || g.timer <= 0 || away < FOX.fleeDist || near < FOX.snap) {
      // Winded, it gives up, and does not try again at once.
      if (g.state === 'hunt') g.hunger = Math.max(0, g.hunger - 0.2);
      if (near < FOX.snap) { fox.vx *= 0.3; fox.vz *= 0.3; }
      g.state = 'graze'; g.timer = 4 + rand() * 6; g.leave = FOX.leave;
    } else {
      fox.head = 0; fox.pitch = 0;
      turnTo(fox, prey.x, prey.z, dt * (g.state === 'hunt' ? 6 : 2.5));
      const clear = go(fox, g.state === 'hunt' ? FOX.run : near > 16 ? FOX.walk * 1.6 : 0.75, g.state === 'hunt' ? 12 : 2.5, dt, world);
      if (g.state === 'stalk' && (near < FOX.creepTo || Math.hypot(prey.vx, prey.vz) > 5)) { g.state = 'hunt'; g.timer = FOX.chase; }
      if (!clear) { g.state = 'graze'; g.timer = 3; g.leave = FOX.leave; }
      return;
    }
  }

  const before = g.state;
  updateDeer(g, dt, player, world, rand, FOX);
  if (g.state !== 'graze' && !(g.state === 'walk' && before === 'graze')) return;
  if (g.hunger < FOX.hungry || away < FOX.alertDist) return;
  // Hungry with nobody about: a hare if there is one, else a mouse in the grass, now and then.
  const prey = g.leave > 0 ? null : world.prey?.(fox.x, fox.z, FOX.notices);
  if (prey) {
    if (g.state !== 'walk' || g.needs?.aim === 'drink') return;
    if (waterBetween(fox, prey, world)) g.leave = FOX.leave;
    else { g.state = 'stalk'; g.timer = 45; }
  } else if (g.state === 'graze' && g.timer < 3 && rand() < dt * 0.5 && (world.food?.('hare', fox.x, fox.z) ?? 1) > 0.4) {
    g.state = 'pounce'; g.timer = 1.1 + rand() * 1.4;
  }
}

/** Who is afraid of whom. */
const FEARS: Partial<Record<GroupKind, readonly GroupKind[]>> = { hare: ['fox', 'wolf'], deer: ['wolf'], fox: ['wolf'], fish: ['pike'] };

/** What a herd runs from: whoever is nearest, the player or an animal that hunts it. */
export const threatTo = (herd: Group, groups: Group[], player: PlayerInfo): PlayerInfo => {
  const fears = FEARS[herd.kind];
  if (!fears) return player;
  const to = (x: number, z: number) => Math.min(...herd.members.map((h) => Math.hypot(x - h.x, z - h.z)));
  let best = player, near = to(player.x, player.z);
  for (const g of groups) {
    if (!fears.includes(g.kind) || g.kind === 'pike' && g.state !== 'strike') continue; // nobody sees a pike until it comes
    for (const f of g.members) {
      const d = to(f.x, f.z);
      if (d < near) { near = d; best = { x: f.x, y: f.y, z: f.z, speed: Math.hypot(f.vx, f.vz), beast: true }; }
    }
  }
  return best;
};
