import { flown, makeAgent, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';

/**
 * A pair of small birds in a nest box (pure rules; tests in nesting.test.ts).
 *
 * All a world keeps of a nest is when the pair moved in: how far they are
 * follows from the clock, also for the time nobody was there. The birds
 * themselves are made when somebody comes near, inside the box, and go out
 * from there: grass comes in, then food, and at the end the young come out.
 */

export const NEST = {
  /** Minutes: they build, sit on the eggs, feed the young, and the young come out and stay about. */
  build: 3, sit: 5, feed: 5, leave: 2,
  /** Seconds a new box hangs before a pair finds it, by day and when it is dry. */
  found: [20, 45] as const,
  /** Birds are there while somebody is this near, and are let go beyond the second (m). */
  near: 55, gone: 75,
  /** How near somebody may stand, walking, standing still, crouched, before no bird goes in or out (m). */
  shy: [6, 4, 2.6] as const,
  /** Each pair wants this much land to itself (m). */
  own: 12,
  young: 3,
  speed: 6.5,
} as const;

export type Stage = 'build' | 'sit' | 'feed' | 'leave' | 'done';
const ORDER = ['build', 'sit', 'feed', 'leave'] as const;

/** How far a nest is that was begun then (both in ms). */
export const stageOf = (began: number, now: number): Stage => {
  let left = Math.max(0, now - began) / 60000;
  for (const s of ORDER) { if (left < NEST[s]) return s; left -= NEST[s]; }
  return 'done';
};

/** A box as it hangs: its perch below the hole, the way it looks out (level), and when a pair moved in. */
export interface NestBox { id: string; x: number; y: number; z: number; ox: number; oz: number; began?: number }

type Doing = 'in' | 'peg' | 'away' | 'sit' | 'home' | 'waits' | 'peeks';
interface Bird { a: Agent; does: Doing; left: number; /** From the peg: in, or off again. */ next: 'in' | 'away'; young?: boolean; /** On its way: first to the open air before the box. */ via?: boolean; calls: number; /** How far through the hole it still is, coming out (1 inside). */ slip?: number }
interface Pair { box: NestBox; g: Group; birds: Bird[]; stage: Stage; looks: boolean; cheeps: number; wait: number; peeps: number }

export interface NestNews { kind: 'found' | 'moved' | 'hatched' | 'leaving' | 'flown'; box: NestBox }
type Rand = () => number;

const between = ([a, b]: readonly [number, number], rand: Rand): number => a + rand() * (b - a);
/** In the box: its beak at the hole (m behind the peg, and above it). */
const PEEK = { back: 0.185, up: -0.045 };
/** Seconds it takes one to slip through the hole. On the peg it sits across it and looks round: its body is longer than the peg. */
const SLIP = 0.3, ACROSS = 1.45;
/** How far before the middle of a bird its feet stand (m); they are drawn a centimetre up. */
const FEET = 0.04;

export class Nests {
  private pairs = new Map<string, Pair>();
  private waits = new Map<string, number>();

  /** What a bird brings in its beak, for whoever draws it. */
  get carried(): { a: Agent; what: 'grass' | 'food' }[] {
    const out: { a: Agent; what: 'grass' | 'food' }[] = [];
    for (const p of this.pairs.values()) for (const b of p.birds) if (!b.young && (b.does === 'home' || b.does === 'waits' || b.does === 'peg' && b.next === 'in') && p.stage !== 'leave' && !p.looks) out.push({ a: b.a, what: p.stage === 'build' ? 'grass' : 'food' });
    return out;
  }
  /** How far the pair in that box is. */
  stage(id: string | undefined): Stage | undefined { return id === undefined ? undefined : this.pairs.get(id)?.stage; }
  clear(): void { this.pairs.clear(); this.waits.clear(); }

  /** One step of all of them. `groups` are those that nest, `free` those that have just become a flock like any other. */
  step(boxes: readonly NestBox[], dt: number, now: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand): { groups: Group[]; free: Group[]; news: NestNews[] } {
    const news: NestNews[] = [], free: Group[] = [], groups: Group[] = [];
    const day = (world.conditions?.daylight ?? 1) > 0.25, dry = (world.conditions?.rain ?? 0) < 0.25;
    for (const box of boxes) {
      const far = Math.hypot(box.x - player.x, box.z - player.z), pair = this.pairs.get(box.id);
      if (pair) { pair.box = box; continue; }
      if (far > NEST.near) continue;
      if (box.began === undefined) {
        // Not while somebody stands before it, and only where small birds live.
        if (!day || !dry || far < NEST.shy[0]) continue;
        const left = (this.waits.get(box.id) ?? between(NEST.found, rand)) - dt;
        this.waits.set(box.id, left);
        if (left > 0) continue;
        this.waits.set(box.id, 30);
        if (!((world.habitat?.('bird', box.x, box.z) ?? 1) > 0)) continue;
        this.pairs.set(box.id, this.comes(box, world, rand));
        this.waits.delete(box.id);
        news.push({ kind: 'found', box });
      } else {
        const stage = stageOf(box.began, now);
        if (stage !== 'done') this.pairs.set(box.id, this.within(box, stage, world, rand));
      }
    }
    for (const [id, p] of this.pairs) {
      const box = boxes.find((b) => b.id === id), far = Math.hypot(p.box.x - player.x, p.box.z - player.z);
      if (!box) { this.pairs.delete(id); const g = this.loose(p, world); if (g) free.push(g); continue; }
      if (far > NEST.gone) { this.pairs.delete(id); continue; }
      const stage = box.began === undefined ? 'build' : stageOf(box.began, now);
      if (stage !== p.stage) {
        p.stage = stage;
        if (stage === 'feed') news.push({ kind: 'hatched', box });
        if (stage === 'leave') { this.youngOf(p, rand); news.push({ kind: 'leaving', box }); }
        if (stage === 'done') {
          // They stay about as long as it is light, and are a flock from then on.
          this.pairs.delete(id); news.push({ kind: 'flown', box });
          const g = this.loose(p, world); if (g) free.push(g);
          continue;
        }
      }
      this.live(p, dt, now, player, world, rand, day && dry, news);
      p.g.members = p.birds.filter((b) => b.does !== 'in').map((b) => b.a);
      if (p.g.members.length) groups.push(p.g);
    }
    return { groups, free, news };
  }

  private made(box: NestBox, stage: Stage, looks: boolean): Pair {
    const g: Group = { kind: 'bird', state: 'fly', timer: 1e9, tx: box.x, ty: box.y, tz: box.z, members: [], nest: box.id };
    return { box, g, birds: [], stage, looks, cheeps: 0, wait: 3, peeps: 0 };
  }
  private bird(x: number, y: number, z: number, does: Doing, left: number, rand: Rand): Bird {
    const a = makeAgent(x, y, z, 0, rand);
    a.species = 'bird';
    return { a, does, left, next: 'in', calls: 3 + rand() * 5 };
  }
  /** A pair on its way to a box it has not seen before. */
  private comes(box: NestBox, world: WildlifeWorld, rand: Rand): Pair {
    const p = this.made(box, 'build', true), way = Math.atan2(box.ox, box.oz) + (rand() - 0.5) * 1.2;
    const x = box.x + Math.sin(way) * 38, z = box.z + Math.cos(way) * 38, y = Math.max(box.y, world.groundAt(x, z)) + 9;
    for (const s of [0, 1]) { const b = this.bird(x + s * 1.4, y + s * 0.7, z + s, 'home', 0, rand); b.via = true; b.a.yaw = way + Math.PI; b.a.vx = -Math.sin(way) * 5; b.a.vz = -Math.cos(way) * 5; p.birds.push(b); }
    return p;
  }
  /** A nest somebody comes back to: all are in, and come out one by one. */
  private within(box: NestBox, stage: Stage, world: WildlifeWorld, rand: Rand): Pair {
    const p = this.made(box, stage, false);
    for (const s of [0, 1]) p.birds.push(this.bird(box.x, box.y, box.z, 'in', 2 + s * 5 + rand() * 4, rand));
    if (stage === 'leave') this.youngOf(p, rand);
    return p;
  }
  private youngOf(p: Pair, rand: Rand): void {
    for (const b of p.birds) if (b.does === 'peeks') { b.does = 'in'; b.left = 1; }
    p.birds = p.birds.filter((b) => !b.young);
    for (let i = 0; i < NEST.young; i++) p.birds.push({ ...this.bird(p.box.x, p.box.y, p.box.z, 'in', 5 + i * 11 + rand() * 4, rand), young: true });
  }
  /** No longer theirs: a small flock that lives like the others. Whoever was still inside comes out. */
  private loose(p: Pair, world: WildlifeWorld): Group | null {
    const { box } = p;
    for (const b of p.birds) {
      if (b.does === 'in' || b.does === 'peeks') { b.a.x = box.x + box.ox * 0.25; b.a.z = box.z + box.oz * 0.25; b.a.y = box.y + 0.05; b.a.vx = box.ox * 2; b.a.vz = box.oz * 2; b.a.vy = 1.5; }
      b.a.acts = undefined; b.a.spot = undefined; b.a.sat = false; b.a.t = 0;
    }
    if (!p.birds.length) return null;
    const x = box.x + box.ox * 14, z = box.z + box.oz * 14;
    return { kind: 'bird', state: 'takeoff', timer: 1.4, tx: x, ty: world.groundAt(x, z) + 12, tz: z, members: p.birds.map((b) => b.a) };
  }

  private live(p: Pair, dt: number, now: number, player: PlayerInfo, world: WildlifeWorld, rand: Rand, out: boolean, news: NestNews[]): void {
    const { box } = p, away = Math.hypot(player.x - box.x, player.z - box.z);
    const shy = away < (player.low ? NEST.shy[2] : (player.speed ?? 0) < 0.4 ? NEST.shy[1] : NEST.shy[0]);
    // One at a time on the peg.
    const taken = (b: Bird) => p.birds.some((o) => o !== b && o.does === 'peg');
    // The young call when somebody comes with food, and now and then.
    p.wait -= dt;
    if (p.stage === 'feed' || p.stage === 'leave' && p.birds.some((b) => b.young && b.does === 'in')) {
      if (p.wait <= 0) { p.cheeps = Math.max(p.cheeps, 3); p.wait = 7 + rand() * 9; }
      if (p.cheeps > 0 && (p.peeps -= dt) <= 0) { p.cheeps--; p.peeps = 0.09 + rand() * 0.08; const { a } = p.birds[0]; world.voice?.('cheep', { ...a, x: box.x, y: box.y, z: box.z, seed: rand() }, 0.1); }
    }
    p.birds.forEach((b, i) => {
      const { a } = b;
      b.left -= dt;
      switch (b.does) {
        case 'in': {
          if (b.left > 0) return;
          if (!out || shy) { b.left = 1 + rand() * 3; return; }
          // One of them keeps the eggs warm; she looks out now and then.
          if (p.stage === 'sit' && i === 0) { this.peek(b, box, 5 + rand() * 6); return; }
          if (taken(b)) { b.left = 0.6 + rand(); return; }
          this.perch(b, box, 0.7 + rand() * 1.2, 'away');
          return;
        }
        case 'peeks':
          a.vx = a.vy = a.vz = 0;
          if (b.left <= 0 || shy) { b.does = 'in'; b.left = 12 + rand() * 18; }
          return;
        case 'peg': {
          a.vx = a.vy = a.vz = 0; a.head = 0;
          if (b.slip) b.slip = Math.max(0, b.slip - dt / SLIP);
          this.onPeg(b, box, b.next === 'in' && !shy ? Math.max(0, 1 - b.left / SLIP) : b.slip ?? 0);
          if (b.left > 0 && !shy) return;
          if (b.next === 'in' && !shy) {
            if (p.looks && box.began === undefined) { box.began = now; p.looks = false; news.push({ kind: 'moved', box }); }
            b.does = 'in'; b.left = p.stage === 'build' ? 5 + rand() * 7 : p.stage === 'sit' ? 3 + rand() * 4 : 2 + rand() * 3;
            return;
          }
          this.off(p, b, world, rand);
          return;
        }
        case 'sit': {
          a.vx = a.vy = a.vz = 0; a.t -= dt;
          if (a.t <= 0) { a.t = 0.8 + rand() * 1.8; a.head = a.spot?.high ? 0 : 1 - a.head; if (rand() < 0.4) a.yaw += (rand() - 0.5) * 1.6; }
          b.calls -= dt;
          // From its branch the one that has nothing to sit on sings.
          if (b.calls <= 0 && a.spot?.high && !b.young) { b.calls = 14 + rand() * 20; world.sings?.(a); }
          if (Math.hypot(player.x - a.x, player.z - a.z) < 4 && Math.abs(player.y - a.y) < 4) { b.left = 0; }
          if (b.left > 0 && (out || b.young)) return;
          if (b.young && out) { this.off(p, b, world, rand); return; }
          b.does = 'home'; b.via = true; this.lifts(a);
          return;
        }
        case 'waits': {
          a.vx = a.vy = a.vz = 0;
          b.calls -= dt;
          if (b.calls <= 0) { b.calls = 2.5 + rand() * 3; world.voice?.('seep', a, 0.3); }
          if (shy || b.left > 0) return;
          b.does = 'home'; b.via = true; this.lifts(a);
          return;
        }
        case 'away': {
          const s = a.spot!;
          if (b.via && this.fly(a, box.x + box.ox * 1.6, box.y + 0.15, box.z + box.oz * 1.6, 0.7, dt, world, box)) b.via = false;
          if (!b.via && this.fly(a, s.x, s.y, s.z, 0.13, dt, world, box, true)) {
            // `waits` is a perch it took because somebody stood by the box.
            b.does = b.next === 'in' ? 'waits' : 'sit'; a.x = s.x; a.y = s.y; a.z = s.z; this.sits(a);
            b.left = b.does === 'waits' ? 2 : b.young ? 15 + rand() * 20 : p.stage === 'build' ? 4 + rand() * 6 : 6 + rand() * 9; b.calls = 2 + rand() * 6; b.next = 'in';
          }
          return;
        }
        case 'home': {
          if (shy && Math.hypot(a.x - box.x, a.z - box.z) < 14) { this.off(p, b, world, rand, true); return; }
          if (b.via) { if (this.fly(a, box.x + box.ox * 1.7, box.y + 0.3, box.z + box.oz * 1.7, taken(b) ? 0.05 : 0.6, dt, world, box)) b.via = false; return; }
          if (this.fly(a, box.x, box.y, box.z, 0.12, dt, world, box, true)) {
            if (taken(b)) { this.off(p, b, world, rand); return; }
            this.perch(b, box, p.looks ? 2.5 + rand() * 2 : 0.6 + rand(), 'in');
            if (p.stage === 'feed') p.cheeps = 12;
          }
          return;
        }
      }
    });
  }

  private sits(a: Agent): void { a.sat = true; a.acts = 'ground'; a.vx = a.vy = a.vz = 0; a.pitch = 0; a.roll = 0; a.head = 0; a.t = 1; a.amp = 0; }
  private lifts(a: Agent): void { a.sat = false; a.acts = 'fly'; a.spot = undefined; a.vy = 1.6; a.amp = 1; }
  private perch(b: Bird, box: NestBox, left: number, next: Bird['next']): void {
    const { a } = b;
    b.does = 'peg'; b.left = left; b.next = next;
    b.slip = next === 'away' ? 1 : 0; a.spot = { x: box.x, y: box.y, z: box.z, high: true };
    this.onPeg(b, box, b.slip);
    this.sits(a);
  }
  /** Across the peg, or so far through the hole (0 outside, 1 in): head first either way. */
  private onPeg({ a, next }: Bird, box: NestBox, slip: number): void {
    const in1 = Math.min(1, slip);
    a.yaw = Math.atan2(box.ox, box.oz) + (in1 > 0 ? (next === 'in' ? Math.PI : 0) : a.seed > 0.5 ? ACROSS : -ACROSS);
    const feet = FEET * (1 - in1);
    a.x = box.x - box.ox * PEEK.back * in1 - Math.sin(a.yaw) * feet; a.y = box.y + PEEK.up * in1 - 0.012 * (1 - in1); a.z = box.z - box.oz * PEEK.back * in1 - Math.cos(a.yaw) * feet;
  }
  private peek(b: Bird, box: NestBox, left: number): void {
    const { a } = b;
    b.does = 'peeks'; b.left = left;
    a.x = box.x - box.ox * PEEK.back; a.y = box.y + PEEK.up; a.z = box.z - box.oz * PEEK.back; a.spot = { x: a.x, y: a.y, z: a.z, high: true };
    a.yaw = Math.atan2(box.ox, box.oz);
    this.sits(a);
  }
  /** Off to where there is grass or food, before the box and never behind its wall; or only to a branch. */
  private off(p: Pair, b: Bird, world: WildlifeWorld, rand: Rand, wait = false): void {
    const { box } = p, { a } = b, front = Math.atan2(box.ox, box.oz);
    const near = b.does === 'peg' || b.does === 'home';
    let spot: Agent['spot'];
    for (let k = 0; k < 10 && !spot; k++) {
      const way = front + (rand() - 0.5) * 2, far = 6 + rand() * 12, x = box.x + Math.sin(way) * far, z = box.z + Math.cos(way) * far;
      if (wait || b.young || p.stage !== 'build' && rand() < 0.5) {
        const seat = world.perches?.(x, z, 1, rand)[0];
        // On a branch before the box, not behind the house.
        if (seat && Math.hypot(seat.x - box.x, seat.z - box.z) < 26 && (seat.x - box.x) * box.ox + (seat.z - box.z) * box.oz > -1) { spot = { x: seat.x, y: seat.y, z: seat.z, high: true }; break; }
      }
      if (world.waterAt(x, z) !== null || world.solids && world.solids(x, z, 0.4, []).some((s) => world.groundAt(x, z) < s.top && Math.hypot((s.ax + s.bx) / 2 - x, (s.az + s.bz) / 2 - z) < s.r + 0.4)) continue;
      spot = { x, y: world.groundAt(x, z), z, high: false };
    }
    spot ??= { x: box.x + box.ox * 5, y: world.groundAt(box.x + box.ox * 5, box.z + box.oz * 5), z: box.z + box.oz * 5, high: false };
    this.lifts(a);
    a.spot = spot; b.does = 'away'; b.next = wait ? 'in' : 'away';
    b.via = near && Math.hypot(a.x - box.x, a.z - box.z) < 1.2;
    if (b.via) { a.vx = box.ox * 1.5; a.vz = box.oz * 1.5; a.yaw = front; }
  }
  /** Towards a place; there when nearer than `there`. `lands`: it brakes for it. */
  private fly(a: Agent, x: number, y: number, z: number, there: number, dt: number, world: WildlifeWorld, box: NestBox, lands = false): boolean {
    const dx = x - a.x, dz = z - a.z, flat = Math.hypot(dx, dz), dy = y + (lands ? Math.min(1.2, Math.max(0, flat - 0.8) * 0.3) : 0) - a.y, d = Math.hypot(dx, dy, dz);
    if (d < there) return true;
    const want = lands ? Math.min(NEST.speed, 0.8 + d * 1.6) : NEST.speed * Math.min(1, 0.45 + d * 0.12), k = Math.min(1, dt * (d < 3 ? 8 : 3));
    a.vx += ((dx / d) * want - a.vx) * k; a.vy += ((dy / d) * want - a.vy) * k; a.vz += ((dz / d) * want - a.vz) * k;
    const low = flat > 2 ? world.groundAt(a.x + a.vx * 0.4, a.z + a.vz * 0.4) + 1.1 - a.y : 0;
    if (low > 0) a.vy = Math.max(a.vy, Math.min(5, low * 4));
    a.acts = lands && d < 3 ? 'landing' : 'fly';
    // Close to the box and to where it lands it knows its way.
    flown(a, dt, world, false, d < 1.4 || Math.hypot(a.x - box.x, a.y - box.y, a.z - box.z) < 2.2);
    return false;
  }
}

export const nests = new Nests();
