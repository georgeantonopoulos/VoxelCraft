import { gaveUp, isLeaping, isRounding, leap, move, MOVERS, openWay } from './going';
import { senses } from './scent';
import { lying } from './ways';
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
  /** Looked in the face by its prey, it gives up after so long (s). */
  shame: 2.5,
  /** How fast it can pull up behind something it does not want to touch (m/s2). */
  pullUp: 9,
};

type Rand = () => number;

/** How a leaping fox points: up as it leaves, down on the mouse as it lands (radians, nose up +). */
export const leapPitch = (vy: number): number => Math.max(-1.05, Math.min(0.5, vy * 0.24 - (vy < 0 ? 0.1 : 0)));

export const turnTo = (a: Agent, x: number, z: number, k: number): void => {
  const d = Math.atan2(x - a.x, z - a.z) - a.yaw;
  a.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, k);
};

/** As fast as `a` can go after something and still pull up `room` metres short of where it is. Only what it runs *away* counts: one that is still turning round, or comes the other way, is met much sooner. */
export const after = (a: Agent, prey: Agent, room: number, brake: number): number => {
  const x = prey.x - a.x, z = prey.z - a.z;
  return Math.max(0, (prey.vx * x + prey.vz * z) / (Math.hypot(x, z) || 1) + Math.sqrt(2 * brake * Math.max(0, room)));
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
  // How far off somebody is, as far as it can tell: one who comes low against the wind is further than they are.
  const away = Math.hypot(player.x - fox.x, player.z - fox.z) / Math.min(1, senses(fox.x, fox.z, player, world));

  // Busy, it neither scratches nor lies.
  if (g.state === 'pounce' || g.state === 'stalk' || g.state === 'hunt') { fox.habit = undefined; fox.trunk = undefined; fox.acts = undefined; fox.gaze = undefined; if (lying(fox, false, dt, true) && fox.low! > 0.3) { move(fox, MOVERS.fox, { way: fox.yaw, speed: 0 }, dt, world); return; } }

  if (g.state === 'pounce') {
    g.timer -= dt;
    if (fox.air === undefined && g.timer > 0) { // ears down on the spot, quite still
      fox.head = 0; fox.pitch = 0;
      move(fox, MOVERS.fox, { way: fox.yaw, speed: 0 }, dt, world);
      if (away < FOX.fleeDist) g.state = 'graze';
      return;
    }
    if (fox.air === undefined && g.timer > -1) {
      g.timer = -1; // leaps once
      if (openWay(world, fox.x, fox.z, fox.yaw, 2.5) >= 2.5) leap(fox, FOX.leapUp, FOX.leapOn);
    }
    if (isLeaping(fox)) {
      move(fox, MOVERS.fox, { way: fox.yaw, speed: 0 }, dt, world);
      fox.pitch = leapPitch(fox.vy);
      if (isLeaping(fox)) return;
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
      g.spared = prey ?? undefined;
      g.state = 'graze'; g.timer = 4 + rand() * 6; g.leave = FOX.leave;
    } else if (g.state === 'stalk' && prey.acts !== 'box' && (prey.stand ?? 0) > 0.5 && (g.seen = (g.seen ?? 0) + dt) > FOX.shame) {
      // It has been seen, and knows it. (Hares that box stand up and run for each other, and see nothing.)
      g.state = 'graze'; g.timer = 4 + rand() * 6; g.leave = FOX.leave * 0.5; g.seen = 0;
    } else {
      fox.head = 0; fox.pitch = 0;
      const pace = g.state === 'hunt' ? Math.min(FOX.run, after(fox, prey, near - FOX.snap * 0.6, FOX.pullUp)) : near > 16 ? FOX.walk * 1.6 : 0.75;
      move(fox, MOVERS.fox, { way: Math.atan2(prey.x - fox.x, prey.z - fox.z), far: near, speed: pace, quick: g.state === 'hunt' }, dt, world);
      const clear = !gaveUp(fox) && !(isRounding(fox) && waterBetween(fox, prey, world));
      if (g.state === 'stalk' && (near < FOX.creepTo || prey.acts !== 'box' && Math.hypot(prey.vx, prey.vz) > 5)) { g.state = 'hunt'; g.timer = FOX.chase; }
      if (!clear) { g.state = 'graze'; g.timer = 3; g.leave = FOX.leave; }
      return;
    }
  }

  if (g.spared && (g.leave <= FOX.leave - 6 || g.leave === 0)) g.spared = undefined;
  // It has pulled up right behind it: it stands until the hare is off, and does not slide on through it.
  if (g.spared && Math.hypot(g.spared.x - fox.x, g.spared.z - fox.z) < FOX.snap && away > FOX.fleeDist) { g.timer = Math.max(g.timer, 1); move(fox, MOVERS.fox, { way: fox.yaw, speed: 0, quick: true }, dt, world); return; }
  const before = g.state;
  updateDeer(g, dt, player, world, rand, FOX);
  if (g.state !== 'graze' && !(g.state === 'walk' && before === 'graze')) return;
  if (g.hunger < FOX.hungry || away < FOX.alertDist) return;
  // Hungry with nobody about: a hare if there is one, else a mouse in the grass, now and then.
  const prey = g.leave > 0 ? null : world.prey?.(fox.x, fox.z, FOX.notices);
  if (prey) {
    if (g.state === 'graze' ? g.timer > 3 : g.needs?.aim === 'drink') return; // (on its way, or when it has looked about where it stopped)
    if (waterBetween(fox, prey, world)) g.leave = FOX.leave;
    else { g.state = 'stalk'; g.timer = 45; g.seen = 0; }
  } else if (g.state === 'graze' && g.timer < 3 && rand() < dt * 0.5 && (world.food?.('hare', fox.x, fox.z) ?? 1) > 0.4) {
    g.state = 'pounce'; g.timer = 1.1 + rand() * 1.4;
  }
}

/** Who is afraid of whom. */
const FEARS: Partial<Record<GroupKind, readonly GroupKind[]>> = { hare: ['fox', 'wolf'], deer: ['wolf'], fox: ['wolf'], fish: ['pike'], trout: ['pike'] };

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
      if (d < near) { near = d; best = { x: f.x, y: f.y, z: f.z, speed: Math.hypot(f.vx, f.vz), beast: true, hunts: g.state === 'stalk' || g.state === 'hunt' }; }
    }
  }
  return best;
};
