import { gaveUp, isFree, move, MOVERS, openWay } from './going';
import { after } from './hunting';
import { lying, onTrail, potter, settle } from './ways';
import { wariness } from './needs';
import { senses } from './scent';
import { takeFlight, updateDeer, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';

/**
 * Wolves. A pack goes where its first wolf goes, in single file, each in the
 * steps of the one before. Hungry, it runs after deer until it is spent, and
 * mostly goes without. At dusk one lifts its head and the others join in. By
 * day they watch you and move off; in the dark they come and see who you are,
 * from a distance, and never into the light of a fire. They never attack.
 */

export const WOLF = {
  walk: 1.55, trot: 3.2, run: 10.2, alertDist: 46, fleeDist: 19, calmDist: 62,
  /** Metres from wolf to wolf along the trail. */
  gap: 2.1,
  /** Seconds from a meal to an empty stomach, and hungry from here on. */
  hungerEvery: 260, hungry: 0.55,
  /** How far it notices deer, how near it goes before it runs, how long it runs, how near it ever gets, and how long it then rests (metres, seconds). */
  notices: 70, runFrom: 26, chase: 9, spent: 5.5, leave: 150,
  /** In the dark: how far off it keeps from you, and how near you may come before it goes (metres). */
  keeps: 27, bold: 14, curious: 85,
  /** Seconds it keeps you company, and before it does so again. */
  company: [45, 100] as const, bored: 80,
  /** As far as it keeps from fire (metres). */
  fire: 24,
  /** Less daylight than this is dusk. */
  dusk: 0.35,
  /** Seconds between songs, and how long one howl lasts. */
  song: [80, 200] as const, howl: [3.4, 5.4] as const,
};

export interface PackMind {
  /** Seconds until they sing, hunt or keep someone company again. */
  song: number; leave: number; bored: number;
  /** Where the first wolf has walked, newest first. */
  trail: { x: number; z: number }[];
  /** Keeping company: which way round, and whether they are on the move. */
  side: number; moving: boolean;
  /** The first wolf found water in its way. */
  blocked: boolean;
  /** Seconds until they look again for a way from a fire. */
  shy: number;
}

type Rand = () => number;
const between = ([a, b]: readonly [number, number], rand: Rand): number => a + (b - a) * rand();
const away = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

const newMind = (rand: Rand): PackMind => ({ song: 20 + rand() * 60, leave: 20 + rand() * 40, bored: rand() * 8, trail: [], side: rand() < 0.5 ? -1 : 1, moving: false, blocked: false, shy: 0 });

export { onTrail };

/** Whom each of them minds while it moves: the pack, and the player. */
interface Among { mates: Agent[]; player: PlayerInfo }

/** On its feet where it is; with a place to look at, it turns there once that is well off to the side. */
const stand = (a: Agent, dt: number, world: WildlifeWorld, { mates, player }: Among, look?: { x: number; z: number }, most = 0.9): void => {
  const way = look ? Math.atan2(look.x - a.x, look.z - a.z) : a.yaw, off = Math.atan2(Math.sin(way - a.yaw), Math.cos(way - a.yaw));
  move(a, MOVERS.wolf, { way, speed: 0, face: Math.abs(off) > most, mates, shun: [player] }, dt, world);
};

/** To a place, no faster than `speed`, slowing as it gets there. False when there is no way. */
const goTo = (a: Agent, x: number, z: number, speed: number, dt: number, world: WildlifeWorld, among: Among): boolean => {
  const d = Math.hypot(x - a.x, z - a.z);
  if (d < 0.35 || (a.low ?? 0) > 0.3) { stand(a, dt, world, among); return true; }
  move(a, MOVERS.wolf, { way: Math.atan2(x - a.x, z - a.z), far: d, speed: Math.min(speed, 0.4 + d), quick: speed > 5, mates: among.mates, shun: [among.player] }, dt, world);
  return !gaveUp(a);
};

/** A dry way `far` metres off from somebody (or a fire): straight away where the land lets them, else round the water. */
export const wayOff = (a: { x: number; z: number }, from: { x: number; z: number }, far: number, world: WildlifeWorld): { x: number; z: number } => {
  const straight = Math.atan2(a.x - from.x, a.z - from.z);
  let best = { x: a.x, z: a.z }, most = -Infinity;
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1]) {
    if (far - far * 0.45 * (1 - Math.cos(turn)) <= most) break; // nothing better to be had
    const sin = Math.sin(straight + turn), cos = Math.cos(straight + turn);
    const d = openWay(world, a.x, a.z, straight + turn, far);
    const worth = Math.min(d, far) - far * 0.45 * (1 - Math.cos(turn));
    if (worth > most) { most = worth; best = { x: a.x + sin * Math.min(d, far), z: a.z + cos * Math.min(d, far) }; }
  }
  // Cornered, with somebody close: past them, on the side with more room.
  const d = away(a, from);
  if (d < 14 && away(a, best) < 12) {
    const sin = Math.cos(straight), cos = -Math.sin(straight), room = (s: number): number => { let r = 0; while (r < 10 && world.waterAt(from.x + sin * s * (r + 2), from.z + cos * s * (r + 2)) === null) r += 1; return r; };
    const left = room(-1), right = room(1), by = right > left ? right : -left;
    return { x: from.x + sin * by - Math.sin(straight) * 9, z: from.z + cos * by - Math.cos(straight) * 9 };
  }
  return best;
};

/** Everyone but the first wolf, each in its place in the file. */
const file = (m: Agent[], mind: PackMind, dt: number, world: WildlifeWorld, among: Among): void => {
  const [lead] = m, pace = Math.hypot(lead.vx, lead.vz);
  for (let i = 1; i < m.length; i++) {
    const a = m[i], to = onTrail(lead, mind.trail, i * WOLF.gap), d = away(a, to);
    const ahead = Math.cos(Math.atan2(to.x - a.x, to.z - a.z) - a.yaw) > 0;
    a.head = 0; a.spot = undefined;
    // One that is ahead of its place lets the others pass.
    if (!ahead && d < WOLF.gap * 1.6 && pace > 0.3) { stand(a, dt, world, among); continue; }
    if (!goTo(a, to.x, to.z, Math.min(WOLF.run, pace + Math.max(0, d - 0.3) * 0.9), dt, world, among)) a.spot = undefined;
  }
};

/** Standing about: a step here, a sniff there, never far from the first. */
const mill = (g: Group, m: Agent[], dt: number, world: WildlifeWorld, rand: Rand, among: Among): void => {
  const [lead] = m;
  for (let i = 1; i < m.length; i++) {
    const a = m[i];
    a.t -= dt; a.wait = Math.max(0, (a.wait ?? 0) - dt);
    // Some lie down when the first does, and each has its own small things to do.
    const busy = potter(a, g, true, dt, world, rand), rests = (g.state === 'lie' || g.state === 'rest') && !!a.lies;
    a.acts = rests || g.state === 'graze' ? undefined : 'graze';
    if (lying(a, rests && a.wait === 0, dt) || busy || rests) { a.spot = undefined; a.head = 0; stand(a, dt, world, among, rests && a.turn !== undefined && !a.low ? { x: a.x + Math.sin(a.turn), z: a.z + Math.cos(a.turn) } : undefined, 0.3); continue; }
    if (a.t <= 0) {
      a.t = 2 + rand() * 4;
      const far = away(a, lead) > 7, turn = rand() * Math.PI * 2, r = 1.5 + rand() * 3;
      a.spot = far || rand() < 0.35 ? { x: lead.x + Math.cos(turn) * r, y: 0, z: lead.z + Math.sin(turn) * r, high: false } : undefined;
      if (a.spot && !isFree(world, a.spot.x, a.spot.z, 0.35)) a.spot = undefined;
      a.head = !a.spot && rand() < 0.45 ? 1 : 0;
    }
    if (a.spot) { a.head = 0; if (!goTo(a, a.spot.x, a.spot.z, WOLF.walk, dt, world, among) || away(a, a.spot) < 0.35) a.spot = undefined; }
    else stand(a, dt, world, among);
  }
};

export function updatePack(g: Group, dt: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): void {
  const m = g.members, [lead] = m, mind = g.pack ??= newMind(rand), among: Among = { mates: m, player };
  g.hunger = Math.min(1, (g.hunger ?? rand()) + dt / WOLF.hungerEvery);
  mind.song -= dt; mind.leave -= dt; mind.bored -= dt; mind.shy -= dt;
  const dark = (world.conditions?.daylight ?? 1) < WOLF.dusk;
  const near = Math.min(...m.map((a) => away(a, player))), wary = wariness(lead.x, lead.z, player, world) * senses(lead.x, lead.z, player, world);
  const fire = world.fire?.(lead.x, lead.z, WOLF.fire) ?? null;

  const setOff = (from: { x: number; z: number }, d: number): void => { const to = wayOff(lead, from, d, world); g.tx = to.x; g.tz = to.z; };

  // --- What the pack does ---
  const bold = g.state === 'shadow' && (player.speed ?? 0) < 6.5;
  if (g.state !== 'flee' && near < (bold ? WOLF.bold : WOLF.fleeDist) * wary) { takeFlight(g, player, rand); setOff(player, 60); }
  else if (g.state === 'flee') {
    g.timer -= dt;
    if (g.timer <= 0 && near > WOLF.calmDist * 0.7) { g.state = 'alert'; g.timer = 3 + rand() * 3; mind.bored = Math.max(mind.bored, 40); }
    // Still after them, or at the end of their way: on they go.
    else if (near < WOLF.calmDist && (g.timer <= 0 || Math.hypot(g.tx - lead.x, g.tz - lead.z) < 12 || mind.blocked)) { setOff(player, 60); g.timer = Math.max(g.timer, 2); }
  } else if (fire && g.state !== 'shadow') {
    // Away from the fire, unless they are leaving it already.
    if (g.state !== 'walk' || (mind.shy <= 0 && (away({ x: g.tx, z: g.tz }, fire) < away(lead, fire) + 3 || mind.blocked))) {
      g.state = 'walk'; g.timer = 25; mind.shy = 1.5; setOff(fire, WOLF.fire + 14);
      if (g.needs) g.needs.aim = 'eat';
    }
  } else if (g.state === 'howl') {
    g.timer -= dt;
    if (g.timer <= 0) { g.state = 'graze'; g.timer = 4 + rand() * 4; mind.song = between(WOLF.song, rand); if (rand() < 0.5) world.voice?.('answer', lead, 0); }
  } else if (g.state === 'alert') {
    g.timer -= dt;
    if (g.timer <= 0) {
      if (dark && mind.bored <= 0 && near < WOLF.calmDist) { g.state = 'shadow'; g.timer = between(WOLF.company, rand); mind.moving = false; }
      else if (near < WOLF.alertDist * Math.max(1, wary) * 1.15) {
        g.state = 'walk'; g.timer = 30; setOff(player, 34);
      } else { g.state = 'graze'; g.timer = 3; }
    }
  } else if (g.state === 'shadow') {
    g.timer -= dt;
    if (g.timer <= 0 || !dark || near > WOLF.calmDist * 1.5) { g.state = 'alert'; g.timer = 1; mind.bored = WOLF.bored; }
  } else if (g.state === 'stalk' || g.state === 'hunt') {
    g.timer -= dt;
    const prey = world.prey?.(lead.x, lead.z, WOLF.notices + 20, 'deer') ?? null, d = prey ? Math.min(...m.map((a) => away(a, prey))) : Infinity;
    if (!prey || g.timer <= 0 || d < WOLF.spent) {
      if (g.state === 'hunt') g.hunger = Math.max(0, g.hunger - 0.35);
      // Spent: they let it go, and turn away.
      g.state = 'walk'; g.timer = 22; mind.leave = WOLF.leave;
      setOff(prey ?? player, 26);
    } else {
      g.tx = prey.x; g.tz = prey.z;
      if (g.state === 'stalk' && (d < WOLF.runFrom || Math.hypot(prey.vx, prey.vz) > 5)) { g.state = 'hunt'; g.timer = WOLF.chase; }
    }
  } else if (near < WOLF.alertDist * wary && !(g.state === 'walk' && Math.hypot(g.tx - player.x, g.tz - player.z) > near)) {
    // Seen you: they stop and look. (Already on their way off, they only go on.)
    g.state = 'alert'; g.timer = 3 + rand() * 4;
  } else if (dark && mind.bored <= 0 && near < WOLF.curious && (g.state === 'graze' || g.state === 'walk')) {
    // Somebody is about: they come and see who it is.
    g.state = 'shadow'; g.timer = between(WOLF.company, rand); mind.moving = true;
  } else if (dark && mind.song <= 0 && (g.state === 'graze' || g.state === 'walk')) {
    g.state = 'howl'; g.timer = 11 + rand() * 5; g.alarm = true;
    // One begins; the others come in one by one.
    m.forEach((a, i) => { a.t = i === 0 ? 0.6 : 2 + i * 0.9 + rand() * 1.6; a.spot = undefined; });
  } else if (g.hunger > WOLF.hungry && mind.leave <= 0 && (g.state === 'graze' || g.state === 'walk') && g.needs?.aim !== 'drink') {
    mind.leave = 6; // looks about again in a while
    if (world.prey?.(lead.x, lead.z, WOLF.notices, 'deer')) { g.state = 'stalk'; g.timer = 50; }
  }

  for (const a of m) if (a.call !== undefined && (g.state !== 'howl' || (a.call += dt) > (a.breath ?? 0))) a.call = undefined;

  if (g.state !== 'howl') for (const a of m) a.t = Math.min(a.t, 6); // singing leaves long waits behind

  // --- How each of them moves ---
  if (g.state !== 'graze' && g.state !== 'lie' && g.state !== 'rest') for (const a of m) { a.habit = undefined; a.acts = undefined; if (a.low && g.state !== 'howl') lying(a, false, dt, g.state === 'flee' || g.state === 'hunt'); }
  mind.blocked = false;
  if (g.state === 'graze' || g.state === 'walk' || g.state === 'drink' || g.state === 'rest' || g.state === 'lie') {
    // The first goes about like any animal with needs; they never stay long.
    const before = g.state;
    g.members = [lead];
    updateDeer(g, dt, player, world, rand, WALKS);
    g.members = m;
    if (g.state !== before && (g.state === 'lie' || g.state === 'rest')) settle(g, rand);
    if (before === 'walk' && (g.state as string) === 'graze') g.timer = Math.min(g.timer, 3 + rand() * 5);
    if (g.state === 'walk') file(m, mind, dt, world, among);
    else if (g.state === 'drink' && lead.vx === 0) for (let i = 1; i < m.length; i++) {
      const a = m[i], side = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.5;
      a.head = 0;
      const x = lead.x + Math.cos(lead.yaw) * side, z = lead.z - Math.sin(lead.yaw) * side;
      if (Math.hypot(x - a.x, z - a.z) > 0.35) goTo(a, x, z, WOLF.walk, dt, world, among);
      else { stand(a, dt, world, among, { x: a.x + Math.sin(lead.yaw), z: a.z + Math.cos(lead.yaw) }, 0.15); if (a.vx === 0) a.head = 1; }
    } else if (g.state === 'drink') file(m, mind, dt, world, among);
    else mill(g, m, dt, world, rand, among);
  } else if (g.state === 'alert') {
    for (const a of m) { stand(a, dt, world, among, player); a.head = 0; }
  } else if (g.state === 'howl') {
    for (const a of m) {
      stand(a, dt, world, among); a.head = 0;
      a.t -= dt;
      if (a.call !== undefined || a.t > 0) continue;
      a.t = between(WOLF.howl, rand);
      if (g.timer < a.t * 0.8) { a.t = 99; continue; }
      a.call = 0; a.breath = a.t;
      world.voice?.('howl', a, a.t);
      a.t += 1.2 + rand() * 3;
    }
  } else if (g.state === 'shadow') {
    // A place some way off, that goes slowly round you and never into firelight.
    const way = Math.atan2(lead.x - player.x, lead.z - player.z) + mind.side * 0.12;
    let x = player.x + Math.sin(way) * WOLF.keeps, z = player.z + Math.cos(way) * WOLF.keeps;
    const by = world.fire?.(x, z, WOLF.fire + 3);
    if (by) { const d = Math.max(0.1, Math.hypot(x - by.x, z - by.z)), k = (WOLF.fire + 3) / d; x = by.x + (x - by.x) * k; z = by.z + (z - by.z) * k; }
    const d = Math.hypot(x - lead.x, z - lead.z);
    if (d > 7) mind.moving = true; else if (d < 3.6) mind.moving = false;
    lead.head = 0;
    if (mind.moving) {
      if (!goTo(lead, x, z, d > 12 ? WOLF.trot : WOLF.walk, dt, world, among)) { mind.side = -mind.side; mind.moving = false; }
      file(m, mind, dt, world, among);
    } else for (const a of m) { stand(a, dt, world, among, player); a.head = 0; }
  } else if (g.state === 'stalk') {
    lead.head = 0;
    if (!goTo(lead, g.tx, g.tz, Math.hypot(g.tx - lead.x, g.tz - lead.z) > 40 ? WOLF.trot : WOLF.walk * 1.4, dt, world, among)) { g.state = 'graze'; g.timer = 4; mind.leave = WOLF.leave; }
    file(m, mind, dt, world, among);
  } else { // hunt, flee: all at once, spread out
    const on = Math.atan2(g.tx - lead.x, g.tz - lead.z), quick = g.state === 'hunt' || near < WOLF.fleeDist || (player.speed ?? 0) > 6.5;
    const prey = g.state === 'hunt' ? world.prey?.(lead.x, lead.z, WOLF.notices + 20, 'deer') : null;
    m.forEach((a, i) => {
      const wide = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 3, pace = (quick ? WOLF.run : WOLF.trot * 1.5) * (0.92 + 0.12 * a.seed);
      a.head = 0; a.spot = undefined;
      if (goTo(a, g.tx + Math.cos(on) * wide, g.tz - Math.sin(on) * wide, prey ? Math.min(pace, after(a, prey, away(a, prey) - WOLF.spent * 0.6, 6)) : pace, dt, world, among) || a !== lead) return;
      // No way on.
      mind.blocked = true;
      if (g.state === 'hunt') { g.state = 'graze'; g.timer = 6; mind.leave = WOLF.leave; }
    });
  }
  for (const a of m) a.pitch = 0;

  const last = mind.trail[0];
  if (!last || away(lead, last) > 0.6) { mind.trail.unshift({ x: lead.x, z: lead.z }); mind.trail.length = Math.min(mind.trail.length, 40); }
}

/** For the first wolf's everyday walks: whom it minds is settled here, not there. */
const WALKS = { walk: WOLF.walk, run: WOLF.run, alertDist: 12, fleeDist: 0, calmDist: WOLF.calmDist };
