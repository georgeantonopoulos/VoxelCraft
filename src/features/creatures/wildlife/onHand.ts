import { flown, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';

/**
 * A small bird that comes to berries held out in a quiet hand. They have to know who holds them (from what was laid
 * out for them, `feast.ts`); then one leaves its flock, stands on the hand, eats, and goes back to the others. It lives
 * by these rules meanwhile, not by those of its kind (`Group.onHand`). Pure, like the rest of the behaviour.
 */
export const HAND = {
  /** Handfuls they must have eaten before one dares, and how long one has to stand still for it (s). */
  meals: 5, still: 3,
  /** How far off a flock may be (m). */
  sees: 40,
  /** Seconds it stays, and until another comes after one that has eaten, and one that was frightened. */
  stays: 11, full: 50, shy: 20,
  /** What it bears: metres and radians per second of whoever holds it. */
  moves: 0.35, turns: 0.9,
  speed: 5.5,
} as const;

/** The hand and who it belongs to: where the feet go, and which way is back to the eye. */
export interface Held { x: number; y: number; z: number; yaw: number }
export interface Around { player: PlayerInfo; /** Null where no berries are held, or not under the open sky. */ hand: Held | null; /** How fast the view turns (rad/s). */ turning: number; /** How fast they go up or down (m/s). */ climbing: number; meals: number }
type Rand = () => number;

export class OnHand {
  private g: Group | null = null;
  private from: Group | null = null;
  private does: 'comes' | 'sits' | 'goes' = 'comes';
  private left = 0;
  private still = 0;
  private rest = 0;
  private pecks = 0;
  /** It has come round to where it is seen. */
  private before = false;

  /** Whether the hand is held out to it. */
  get awaited(): boolean { return !!this.g && this.does !== 'goes'; }
  get sits(): boolean { return !!this.g && this.does === 'sits'; }

  /** The groups as they are now; `ate`: it has had what was in the hand. */
  step(groups: Group[], dt: number, c: Around, world: WildlifeWorld, rand: Rand): { groups: Group[]; ate: boolean } {
    const { hand } = c, w = world.conditions, fair = !w || (w.daylight > 0.3 && w.rain < 0.3);
    const quiet = !!hand && fair && Math.max(c.player.speed ?? 0, c.climbing) < HAND.moves && c.turning < HAND.turns;
    this.still = quiet ? this.still + dt : 0;
    this.rest = Math.max(0, this.rest - dt);
    // Gone with the world it lived in.
    if (this.g && !groups.includes(this.g)) this.g = null;
    if (!this.g) return { groups: quiet && this.still > HAND.still && !this.rest && c.meals >= HAND.meals ? this.call(groups, hand!) : groups, ate: false };

    const { g } = this, [a] = g.members;
    let ate = false;
    this.left -= dt;
    if (this.does !== 'goes' && (!quiet || this.does === 'comes' && this.left <= 0)) {
      if (this.does === 'sits') world.voice?.('seep', a, 0.3);
      this.goes(HAND.shy);
    }
    if (this.does === 'comes') {
      const { x, y, z, yaw } = hand!;
      a.spot = { x, y, z, high: true, hand: true };
      // From before the eye, where one sees it, never from behind the head.
      const side = Math.cos(yaw) * (a.x - x) - Math.sin(yaw) * (a.z - z), ahead = -Math.sin(yaw) * (a.x - x) - Math.cos(yaw) * (a.z - z);
      if (ahead > 0.6) this.before = true; // and from there straight in
      const round = !this.before;
      const tx = round ? x - Math.sin(yaw) * 3 + Math.cos(yaw) * Math.sign(side) * 2 : x, tz = round ? z - Math.cos(yaw) * 3 - Math.sin(yaw) * Math.sign(side) * 2 : z;
      if (this.fly(a, tx, round ? y + 0.8 : y, tz, dt, world, !round) < 0.07 && !round) {
        this.does = 'sits'; this.left = HAND.stays; this.pecks = 0.9;
        a.acts = 'ground'; a.sat = true; a.head = 0; a.pitch = a.roll = 0; a.amp = 0;
      }
    }
    if (this.does === 'sits') {
      const { x, y, z, yaw } = hand!;
      Object.assign(a, { x, y, z, vx: 0, vy: 0, vz: 0, sat: true, spot: { x, y, z, high: true, hand: true } });
      const by = yaw + (a.seed > 0.5 ? 0.5 : -0.5) - a.yaw;
      a.yaw += Math.atan2(Math.sin(by), Math.cos(by)) * Math.min(1, dt * 7);
      // A few pecks, a look at who holds it.
      this.pecks -= dt;
      if (this.pecks <= 0) { a.head = 1 - a.head; this.pecks = a.head ? 1.1 + rand() * 1.2 : 0.7 + rand() * 0.9; }
      if (this.left <= 0) { ate = true; this.goes(HAND.full); }
    }
    if (this.does === 'goes') return { groups: this.back(groups, a, dt, world), ate };
    return { groups, ate };
  }

  /** One out of the nearest flock that has nothing better to do. */
  private call(groups: Group[], hand: Held): Group[] {
    let from: Group | null = null, who: Agent | null = null, near: number = HAND.sees;
    for (const g of groups) {
      if (g.kind !== 'bird' || g.nest || g.onHand || g.feast || g.called || g.alarm || g.state !== 'ground' && g.state !== 'fly') continue;
      for (const a of g.members) { const d = Math.hypot(a.x - hand.x, a.z - hand.z); if (d < near) { near = d; who = a; from = g; } }
    }
    if (!from || !who) return groups;
    const a = who;
    from.members = from.members.filter((o) => o !== a);
    if (a.sat) a.vy = 1.8;
    Object.assign(a, { sat: false, acts: 'fly', t: 0, head: 0, watch: undefined, turn: undefined, habit: undefined });
    this.g = { kind: 'bird', state: 'fly', timer: 1e9, tx: hand.x, ty: hand.y, tz: hand.z, members: [a], onHand: true };
    this.from = from.members.length ? from : null;
    this.does = 'comes'; this.left = 25; this.before = false;
    return [...groups.filter((g) => g.members.length), this.g];
  }

  private goes(rest: number): void {
    const [a] = this.g!.members;
    if (this.does === 'sits') { a.vy = 2.6; a.y += 0.03; a.vx = Math.sin(a.yaw + Math.PI) * 1.5; a.vz = Math.cos(a.yaw + Math.PI) * 1.5; }
    this.does = 'goes'; this.left = 14; this.rest = rest;
    a.sat = false; a.spot = undefined; a.head = 0; a.acts = 'fly';
  }

  /** After the others; where they are not in the air to be joined, it lives on by itself, as a flock of one. */
  private back(groups: Group[], a: Agent, dt: number, world: WildlifeWorld): Group[] {
    const g = this.g!, home = this.from && groups.includes(this.from) ? this.from : null, [o] = home?.members ?? [];
    const x = o ? o.x : a.x + Math.sin(a.yaw) * 20, z = o ? o.z : a.z + Math.cos(a.yaw) * 20, y = o ? Math.max(o.y, world.groundAt(x, z) + 6) : world.groundAt(x, z) + 10;
    const away = this.fly(a, x, y, z, dt, world, false);
    if (home?.state === 'fly' && away < 8) { a.acts = undefined; home.members.push(a); this.g = this.from = null; return groups.filter((q) => q !== g); }
    if (this.left <= 0) { a.acts = undefined; Object.assign(g, { onHand: undefined, state: 'fly', timer: 0 }); this.g = this.from = null; }
    return groups;
  }

  /** On towards a place; how far it still is. `lands`: it brakes for it. */
  private fly(a: Agent, x: number, y: number, z: number, dt: number, world: WildlifeWorld, lands: boolean): number {
    const dx = x - a.x, dz = z - a.z, flat = Math.hypot(dx, dz), dy = y + (lands ? Math.min(1.5, Math.max(0, flat - 0.6) * 0.3) : 0) - a.y, d = Math.max(1e-3, Math.hypot(dx, dy, dz));
    const want = lands ? Math.min(HAND.speed, 0.6 + d * 1.5) : HAND.speed, k = Math.min(1, dt * (d < 3 ? 8 : 3));
    a.vx += ((dx / d) * want - a.vx) * k; a.vy += ((dy / d) * want - a.vy) * k; a.vz += ((dz / d) * want - a.vz) * k;
    const low = flat > 2 ? world.groundAt(a.x + a.vx * 0.4, a.z + a.vz * 0.4) + 1.1 - a.y : 0;
    if (low > 0) a.vy = Math.max(a.vy, Math.min(5, low * 4));
    a.acts = lands && d < 2 ? 'landing' : 'fly';
    flown(a, dt, world, false, lands && d < 1.6);
    return d;
  }
}
export const onHand = new OnHand();
