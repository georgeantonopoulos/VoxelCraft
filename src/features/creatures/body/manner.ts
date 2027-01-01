import { STAMP, stampAt, type Habit } from './doings';
import type { Pose } from './pose';
import type { Moment } from './species';

/**
 * What an animal does with itself while it goes about its life: where it looks, what its
 * ears and tail say, how it breathes, and the small things (a shake, a scratch, cud).
 * Turns joints of the pose; the feet are the walker's business.
 */

export interface Parts {
  neck: readonly string[]; head: string; ears?: readonly [string, string]; tail?: readonly string[]; jaw?: string;
  /** The rib cage, breaths a second at rest and when spent, and the size of a breath. */
  chest: string; breath: readonly [number, number]; deep: number;
  /** Metres at which it takes notice of the player, calm and on the alert; 0 never. */
  notices: readonly [number, number];
  /** It scratches itself, chews the cud, pants. */
  scratches?: boolean; chews?: boolean; pants?: boolean;
  /** How far the ears lie back at a run (radians). */
  earsBack?: number;
  /** Its long ears lie back by its speed: half at a hop, flat at a run. */
  streams?: boolean;
  /** How far it lifts its head when it lies, and its tail out from under itself. */
  rests?: { head?: number; tail?: number };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
/** 0..1, always the same for the same animal and turn. */
const chance = (seed: number, n: number) => { const s = Math.sin(seed * 78.233 + n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const CALM = new Set(['graze', 'rest', 'drink', 'wait', 'walk', 'howl', 'lie']);

/** A joint that is turned by a muscle: it gathers way and comes to rest, it never snaps. */
class Eased {
  at = 0; private way = 0;
  to(want: number, dt: number, quick: number): number {
    this.way += ((want - this.at) * quick * quick - 2 * quick * this.way) * dt;
    return (this.at += this.way * dt);
  }
}

export class Manner {
  /** 0 fresh .. 1 out of breath. */
  tired = 0;
  private readonly yaw = new Eased(); private readonly pitch = new Eased(); private readonly tilt = new Eased(); private readonly low = new Eased();
  private readonly ear = [new Eased(), new Eased()]; private readonly fold = [new Eased(), new Eased()];
  private readonly lift = new Eased();
  private lungs = 0; private still = 0; private glance = 0; private glances = 0; private lookAt = 0; private lookUp = 0; private atOther = false; private minding = 0;
  /** What it is busy with, how long, how fully (0..1), and whether it was told to. */
  private does: Habit = 'shake'; private since = 9; private lasts = 0; private much = 0; private told = false; private next = 12; private fidgets = 0;
  private readonly up = new Eased(); private readonly nibble = new Eased(); private watched = 9;
  private wet = 0; private curl = 0; private readonly high = new Eased();

  constructor(private readonly seed: number) { this.next = 6 + seed * 25; this.lungs = seed * 9; }

  /** How far its head is down to feed, eased: with a watch of its own it goes up and down by that. */
  feeds(m: Moment): number {
    const { agent, dt } = m;
    if (agent.watch === undefined) return (this.nibble.at = agent.head);
    this.watched = agent.watch < 0 ? this.watched + dt : 0;
    return clamp(this.nibble.to(agent.watch < 0 ? 0 : agent.head, dt, 6), 0, 1);
  }

  /** How far it holds its head up to see over the grass, eased (0..1). */
  over(m: Moment): number {
    const s = m.state, up = m.speed < 0.5 && !m.agent.down && ((m.agent.watch ?? 0) < 0 || s === 'alert' || s === 'lookBack');
    return clamp(this.high.to(up ? 1 : 0, m.dt, 5), 0, 1);
  }

  /** Before the walker carries the pose. `raise`: how far the tail is up; `bow`: the head lowered on purpose (radians). */
  live(pose: Pose, m: Moment, parts: Parts, raise = 0, bow = 0): void {
    const { dt, time, speed, state, agent, watch, walker } = m, { seed } = this;
    this.still = speed < 0.08 && !agent.air ? this.still + dt : 0;
    const calm = CALM.has(state), head = agent.watch === undefined ? agent.head : this.nibble.at, looks = agent.watch !== undefined && agent.watch < 0, flight = state === 'flee' || state === 'hunt' || state === 'charge';
    const run = clamp((speed - 2.5) / 5, 0, 1);
    this.tired = clamp(this.tired + (speed > 4 ? dt / 9 : -dt / 28), 0, 1);
    this.wet = clamp(this.wet + ((m.rain ?? 0) > 0.15 ? dt / 20 : -dt / 90), 0, 1);

    // ---- where it looks ----
    const gaze = agent.gaze, to = gaze ? Math.atan2(gaze.x - agent.x, gaze.z - agent.z) - agent.yaw : 0;
    const seen = gaze ? { distance: Math.hypot(gaze.x - agent.x, gaze.z - agent.z), angle: Math.atan2(Math.sin(to), Math.cos(to)), up: gaze.y - agent.y - 0.6 } : watch;
    // Who has caught its eye keeps it for a while: at the very edge of its notice its head went to and fro.
    const held = this.minding > 0, at = (gaze ? Infinity : parts.notices[state === 'alert' || state === 'shadow' ? 1 : 0]) * (held ? 1.25 : 1), may = seen.distance < at && Math.abs(seen.angle) < (held ? 2.7 : 2.3) && speed < 3 && head < 0.4 && state !== 'rest' && !agent.habit;
    this.minding = may ? 1.2 : this.minding - dt;
    const minds = may;
    this.glance -= dt;
    if (this.glance <= 0) {
      const n = ++this.glances, r = chance(seed, n);
      this.glance = 1.6 + 5 * chance(seed, n + 0.31);
      this.atOther = r > 0.62;
      this.lookAt = r < 0.34 ? 0 : (chance(seed, n + 0.57) - 0.5) * 2;
      this.lookUp = (chance(seed, n + 0.83) - 0.6) * 0.35;
    }
    let yaw = this.lookAt * (0.9 - 0.55 * clamp(speed / 2, 0, 1)) * (1 - run), up = this.lookUp * (1 - run);
    if (this.atOther && m.other && m.other.distance < 16 && Math.abs(m.other.angle) < 1.7) { yaw = m.other.angle; up = clamp(m.other.up / Math.max(2, m.other.distance), -0.3, 0.25); }
    if (minds) { yaw = seen.angle; up = Math.atan2(seen.up, Math.max(2, seen.distance)); }
    if (head > 0.4 || agent.call !== undefined) { yaw *= 0.15; up = 0; }
    const lying = walker?.lying ?? 0, asleep = this.curl;
    // The head goes into a turn before the body does.
    yaw = clamp(yaw, -1.35, 1.35) * (1 - asleep) * (1 - this.much) + clamp((walker?.turning ?? 0) * 0.32, -0.7, 0.7);
    // At peace a head turns in about a second; only alarm makes it quick.
    const quick = calm ? 2.9 : 5.5;
    this.yaw.to(clamp(yaw, -1.35, 1.35), dt, quick);
    this.pitch.to(clamp(up, -0.4, 0.22), dt, quick);
    this.low.to(bow + 0.75 * (agent.stretch ?? 0), dt, agent.stretch ? 3.4 : 6);

    // ---- small things ----
    /** Seconds it takes to get into what it does: a neck that goes all the way round to a flank or a hind foot takes its time. */
    const takes = (what: Habit) => (what === 'scratch' || what === 'groom' ? (walker?.frame.lies === 'cattle' ? 1.1 : 0.7) : 0.35);
    if (agent.habit) { this.does = agent.habit.what; this.since = agent.habit.t; this.much = Math.min(1, this.much + dt / takes(this.does)); this.told = true; }
    else if (this.told) { this.since += dt; this.much = Math.max(0, this.much - dt / takes(this.does)); if (!this.much) this.told = false; }
    else if (agent.watch === undefined && !agent.led) { // nobody says what it does: it does as it likes
      this.since += dt;
      if (this.much > 0 || this.since < this.lasts) this.much = clamp(this.much + (this.since < this.lasts && this.still ? dt : -dt) / takes(this.does), 0, 1);
      this.next -= dt * (1 + 3 * this.wet);
      const cause = parts.scratches || walker?.frame.lies !== 'cattle' || this.wet > 0.4; // deer and boars shake only what is wet
      if (!cause) this.next = Math.max(this.next, 0);
      if (this.next < 0 && cause && this.still > 1.2 && lying === 0 && calm && head < 0.6 && agent.call === undefined && !minds && agent.down === undefined) {
        const n = ++this.fidgets;
        this.does = parts.scratches && this.wet < 0.3 && (walker?.frame.lies === 'cattle' || chance(seed, n + 0.2) < 0.6) ? 'scratch' : 'shake';
        this.since = 0; this.lasts = this.does === 'shake' ? 1 : walker?.frame.lies === 'dog' ? 4.5 : 3.4; this.next = 22 + 45 * chance(seed, n + 0.4);
      }
    } else this.much = Math.max(0, this.much - dt / takes(this.does));
    let yawn = 0, fore = 0;
    if (walker) {
      const { height: h, legs, paws } = walker, e = smooth(this.much), t = this.since, side = this.fidgets % 2 || seed > 0.5 ? 1 : -1;
      /** Neck and back together round to one side, `by` radians in all, and down. */
      const bends = (by: number, down: number) => {
        const { spine } = walker.frame, neck = parts.neck;
        for (const j of spine) pose.turn(j, 0, 1, 0, (0.2 * by) / spine.length);
        for (const j of neck) { pose.turn(j, 0, 1, 0, (0.5 * by) / neck.length); pose.turn(j, Math.cos(0.45 * by), 0, -Math.sin(0.45 * by), down / neck.length); }
        pose.turn(parts.head, 0, 1, 0, 0.3 * by);
      };
      walker.shake = walker.roll = walker.bow = walker.sway = walker.swing = 0;
      for (const p of paws) { p.share = 0; p.on = -1; }
      if (this.still && lying < 0.05) walker.sway = 0.016 * h * (Math.sin(time * 0.41 + seed * 50) + 0.6 * Math.sin(time * 0.173 + seed * 20));
      if (e > 0) switch (this.does) {
        case 'shake': // it begins at the nose and runs out at the tail
        { // Dogs do it with all they have; deer and boars only when they are wet, and less.
          const k = e * (walker.frame.lies === 'cattle' ? 0.5 * smooth(this.wet * 3) : 1);
          walker.shake = 0.1 * k * Math.sin(t * 27);
          this.wet = Math.max(0, this.wet - dt * 0.3);
          pose.turn(parts.neck[0], 0, 0, 1, 0.16 * k * Math.sin(t * 27 + 1));
          pose.turn(parts.head, 0, 0, 1, 0.3 * k * Math.sin(t * 27 + 1.8));
          break;
        }
        case 'scratch': { // the foot comes up to neck or ear, and the neck bends down to the foot: neither gets there alone
          const i = side > 0 ? 0 : 2, hind = legs[i];
          if (!hind || !legs[i + 1]) break;
          // Dogs and hares sit down to it; cattle stand on three legs.
          const sits = walker.frame.lies === 'dog' ? smooth((lying - 0.3) / 0.2) : 1, on = e * sits, p = paws[i], beat = Math.sin(t * 38) * smooth((t - takes('scratch') * 0.9) * 4) * sits, way = hind.side;
          p.share = on; p.heel = 0.35; p.on = pose.bone(parts.head);
          p.x = way * 0.05 * h; p.y = (0.045 * beat - 0.06) * h; p.z = -0.05 * h;
          if (walker.frame.lies === 'cattle') bends(way * 2.5 * on, 1.15 * on); else if (walker.frame.lies === 'hare') bends(way * 2.3 * on, 0.7 * on); else bends(way * 1.5 * on, 0.35 * on);
          walker.sway = -way * 0.05 * h * on; walker.roll = -way * 0.07 * on;
          pose.turn(parts.head, 0, 0, 1, way * (0.3 + 0.04 * beat) * on);
          break;
        }
        case 'groom': { // the neck of the one beside it, or its own flank, in long licks
          const near = m.other && m.other.distance < 2 && Math.abs(m.other.angle) > 0.5 ? m.other.angle : undefined, lick = Math.sin(t * 5.2);
          if (near !== undefined) bends(clamp(near, -2.2, 2.2) * e, 0.1 * e); else bends(side * 3 * e, 0.95 * e);
          pose.turn(parts.head, 1, 0, 0, (0.1 - 0.16 * lick) * e);
          break;
        }
        case 'greet': { // nose to nose; the younger makes itself small, the older stands tall
          const near = m.other && m.other.distance < 2.6 ? clamp(m.other.angle, -0.9, 0.9) : 0, small = seed < 0.5;
          bends(near * e, (small ? 0.35 : -0.05) * e);
          walker.bow = (small ? 0.42 : 0) * e;
          pose.turn(parts.head, 1, 0, 0, (small ? -0.5 : 0.18) * e); pose.turn(parts.head, 0, 0, 1, (small ? 0.35 : 0.08) * Math.sin(t * 3) * e);
          if (parts.tail) pose.turn(parts.tail[0], 0, 1, 0, 0.4 * Math.sin(t * 13) * e);
          break;
        }
        case 'suck': { // neck low and forward, up under its mother; a nudge now and then, and the tail never still
          const nudge = Math.max(0, Math.sin(t * 4.1 + seed * 9)) ** 6;
          walker.bow = 0.1 * e; walker.sway = 0.02 * h * Math.sin(t * 2.3) * e;
          for (const j of parts.neck) pose.turn(j, 1, 0, 0, ((0.62 - 0.2 * nudge) * e) / parts.neck.length);
          pose.turn(parts.head, 1, 0, 0, (-0.5 - 0.22 * nudge + 0.05 * Math.sin(t * 9)) * e);
          if (parts.tail) { pose.turn(parts.tail[0], 1, 0, 0, 0.7 * e); pose.turn(parts.tail[0], 0, 1, 0, 0.55 * Math.sin(t * 21) * e); }
          break;
        }
        case 'wash': { // sits up and draws both paws down over its face
          fore = 0.75 * e;
          const down = (1 - Math.cos(t * 9)) / 2;
          for (const i of [1, 3]) if (legs[i]) {
            const p = paws[i];
            p.on = pose.bone(parts.head); p.share = e; p.heel = 1.4; p.x = legs[i]!.side * 0.12 * h; p.y = (0.1 - 0.32 * down) * h; p.z = (0.24 + 0.06 * down) * h;
          }
          pose.turn(parts.head, 1, 0, 0, (0.45 + 0.2 * Math.sin(t * 9)) * e);
          break;
        }
        case 'box': { // upright, head back out of reach, and both forepaws drumming at the other's
          fore = e;
          for (const i of [1, 3]) if (legs[i]) {
            const p = paws[i], hits = Math.max(0, Math.sin(t * 27 + (i === 1 ? 0 : Math.PI) + seed * 3)) ** 1.5;
            p.on = pose.bone(parts.head); p.share = e; p.heel = 0.5; p.x = legs[i]!.side * 0.1 * h; p.y = (-0.26 + 0.24 * hits) * h; p.z = (0.26 + 0.36 * hits) * h;
          }
          walker.sway = 0.05 * h * Math.sin(t * 5.3 + seed * 9) * e; walker.roll = 0.07 * Math.sin(t * 6.7 + seed * 5) * e;
          pose.turn(parts.head, 1, 0, 0, (-0.22 + 0.08 * Math.sin(t * 13)) * e);
          break;
        }
        case 'rub': // leans on what stands beside it and works along it
          // Shoulder and rump take turns against the bark, and it goes up and down along it.
          walker.roll = -side * (0.13 + 0.04 * Math.sin(t * 4.4)) * e; walker.swing = 0.17 * e * Math.sin(t * 4.4); walker.sway = side * (0.13 + 0.05 * Math.sin(t * 4.4 + 0.9)) * h * e; walker.bow = 0.1 * e * (1 + Math.sin(t * 4.4 + 1.6));
          pose.turn(parts.neck[0], 0, 1, 0, (-side * 0.2 - 0.17 * Math.sin(t * 4.4)) * e); pose.turn(parts.head, 1, 0, 0, 0.12 * e * Math.sin(t * 4.4 + 1));
          break;
        case 'stretch': { // chest down, forelegs far out, and a yawn at the end of it
          walker.bow = e * smooth(t / 0.8);
          for (const i of [1, 3]) if (legs[i]) { const p = paws[i]; p.share = walker.bow; p.heel = 0; p.x = legs[i]!.sole[0]; p.y = legs[i]!.sole[1]; p.z = legs[i]!.sole[2] + 0.45 * h; }
          yawn = e * smooth((t - 0.9) / 0.5) * smooth((2.4 - t) / 0.5);
          break;
        }
      }
      // ---- a stamp of the forefoot ----
      const lift = agent.stamp === undefined ? 0 : stampAt(agent.stamp), leg = legs[1];
      if (leg && agent.stamp !== undefined && agent.stamp < STAMP.lasts && speed < 0.3) {
        const p = paws[1];
        p.share = Math.max(p.share, smooth(agent.stamp * 12) * smooth((STAMP.lasts - agent.stamp) * 12)); p.heel = 0.9 * lift; p.x = leg.sole[0]; p.y = leg.sole[1] + 0.4 * h * lift; p.z = leg.sole[2] + 0.12 * h * lift;
        walker.sway = -leg.side * 0.03 * h * lift;
      }
      // ---- up on the hind legs, down on the belly ----
      walker.rear = clamp(this.up.to(Math.max(agent.stand ?? 0, fore), dt, 9), 0, 1);
      if (walker.rear < 0.004) walker.rear = 0;
      const rests = state === 'rest' && this.still > 3 + seed * 9 && (seed > 0.2 || this.still > 60), sits = parts.pants && this.still > 5 + seed * 6 && seed > 0.45 && (state === 'howl' || state === 'graze' || state === 'rest') && head < 0.3;
      walker.down = agent.down ?? (walker.frame.lies === 'hare' ? 0 : rests ? 1 : sits || (e > 0 && this.does === 'scratch' && walker.frame.lies === 'dog') ? 0.5 : 0);
      this.curl = clamp(this.curl + (parts.pants && walker.lying > 0.98 && this.still > 14 && !minds && !looks && this.much === 0 ? dt / 4 : -dt / 1.2), 0, 1);
      walker.curl = smooth(this.curl) * walker.haunch;
    }

    // ---- neck and head: steady while the body pitches under them ----
    const nose = walker?.nose ?? 0, n = parts.neck.length, level = nose * 0.8, nod = walker && !run ? Math.sin(4 * Math.PI * walker.round.at + 0.6) * 0.035 * clamp(speed, 0, 1) : 0;
    const bent = smooth(this.curl) * (seed > 0.5 ? 1 : -1), rise = (parts.rests?.head ?? 0) * Math.sin(Math.PI * Math.min(0.5, lying)) * (1 - this.curl);
    for (const j of parts.neck) {
      pose.turn(j, 0, 1, 0, ((this.yaw.at * 0.5 + bent * 1.1) / n));
      pose.turn(j, 1, 0, 0, (this.low.at * 0.7 + level * 0.45 + nod + this.curl * 0.75 - rise) / n);
    }
    // Turning far, a head also tips a little.
    pose.turn(parts.head, 0, 1, 0, this.yaw.at * 0.5 + bent * 0.7);
    const a = this.yaw.at + bent * 1.6, c = Math.cos(a), s = Math.sin(a);
    pose.turn(parts.head, c, 0, -s, -this.pitch.at + this.low.at * 0.3 + level * 0.55 - nod * 0.8 + (parts.pants ? 0.8 * rise : 0));
    pose.turn(parts.head, s, 0, c, this.tilt.to(minds && calm ? 0.1 * Math.sin(time * 0.5 + seed * 30) : 0, dt, 3) - this.yaw.at * 0.08);

    // ---- ears ----
    parts.ears?.forEach((ear, i) => {
      const side = i ? -1 : 1, n = Math.floor(time / 2.3 + seed * 40 + i * 0.41), restless = calm ? 1 : 0.35;
      // Each listens for itself; what matters gets both.
      const turn = this.ear[i].to(minds ? -0.25 : (chance(seed + i, n) - 0.35) * 0.9 * restless, dt, 13);
      const back = this.fold[i].to((parts.streams ? 1.5 * (0.5 * clamp(speed / 1.2, 0, 1) + 0.5 * clamp((speed - 2.5) / 5, 0, 1)) : (parts.earsBack ?? 0.6) * (flight ? 1 : 0)) + (m.rain ?? 0) * 0.35 + asleep * 0.3 + (minds ? -0.12 : 0) + (walker?.frame.lies === 'hare' ? 1.5 * lying : 0), dt, 9);
      const flick = flicker(time, seed + i * 0.37, 4.5, 0.2);
      pose.turn(ear, 0, 1, 0, side * (turn + 0.45 * flick));
      pose.turn(ear, c, 0, -s, -back);
      pose.turn(ear, 0, 0, 1, -side * 0.35 * flick);
    });

    // ---- tail ----
    if (parts.tail) {
      const up = this.lift.to(raise + (parts.rests?.tail ?? 0) * Math.sin(Math.PI * Math.min(0.85, lying)), dt, 8), k = parts.tail.length, swish = calm && !run ? flicker(time, seed + 0.7, 6, 1.1) * Math.sin(time * 15) * 0.5 : 0;
      parts.tail.forEach((j, i) => {
        pose.turn(j, 1, 0, 0, up * (i ? 0.25 : 1));
        pose.turn(j, 0, 1, 0, (swish + (walker ? -walker.bend * 0.5 : 0) + Math.sin(time * 1.1 + seed * 9 - i * 0.8) * 0.05) / (i ? 1.5 : 1) + (bent * -3.5) / k);
      });
    }

    // ---- breath, and what the mouth does ----
    const rate = parts.breath[0] + (parts.breath[1] - parts.breath[0]) * this.tired;
    this.lungs = (this.lungs + dt * rate) % 1;
    const air = Math.sin(this.lungs * Math.PI * 2), swell = (pose.swell ??= { bone: pose.bone(parts.chest), by: 0, x: 0, y: 0, z: 0 });
    if (swell.by === 0 && swell.y === 0) { const r = pose.file.bones[swell.bone].rest; swell.x = r[0]; swell.y = r[1]; swell.z = r[2]; }
    swell.by = parts.deep * (1 + 1.1 * this.tired) * air;
    if (this.still) { pose.turn(parts.neck[0], 1, 0, 0, -0.008 * air * (1 + 2 * this.tired)); }
    if (parts.jaw) {
      if (agent.bites) pose.turn(parts.jaw, 1, 0, 0, 0.42);
      const s = time + seed * 50, bout = parts.chews && speed < 0.5 && (head > 0.3 || lying > 0.9 || (looks && this.watched < 1.1) || (!looks && Math.sin(s * 0.21) > 0.1)) && (!minds || looks) && !asleep ? 1 : 0;
      if (bout) { pose.turn(parts.jaw, 0, 1, 0, 0.075 * Math.sin(s * 8.2)); pose.turn(parts.jaw, 1, 0, 0, 0.045 * (1 + Math.cos(s * 8.2))); }
      if (parts.pants && agent.call === undefined && !agent.bites) { const open = Math.max(smooth((this.tired - 0.3) * 2.2), 2.6 * yawn); if (open > 0) pose.turn(parts.jaw, c, 0, -Math.sin(a), open * (0.2 + 0.05 * Math.sin(this.lungs * Math.PI * 2))); }
    }
  }
}

/** 0 most of the time, a quick 0..1..0 now and then. */
export const flicker = (time: number, seed: number, every: number, lasts: number): number => {
  const t = (time + seed * 97) / every, turn = Math.floor(t), here = (t - turn) * every;
  const when = (Math.abs(Math.sin(turn * 12.9898 + seed * 78.233) * 43758.5453) % 1) * (every - lasts);
  const u = (here - when) / lasts;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
};
