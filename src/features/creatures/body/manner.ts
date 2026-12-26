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
  /** How far it lifts its head when it lies, and its tail out from under itself. */
  rests?: { head?: number; tail?: number };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
/** 0..1, always the same for the same animal and turn. */
const chance = (seed: number, n: number) => { const s = Math.sin(seed * 78.233 + n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const CALM = new Set(['graze', 'rest', 'drink', 'wait', 'walk', 'howl']);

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
  private lungs = 0; private still = 0; private glance = 0; private glances = 0; private lookAt = 0; private lookUp = 0; private atOther = false;
  private fidget: 'none' | 'shake' | 'scratch' = 'none'; private since = 0; private next = 12; private fidgets = 0;
  private wet = 0; private curl = 0;

  constructor(private readonly seed: number) { this.next = 6 + seed * 25; this.lungs = seed * 9; }

  /** Before the walker carries the pose. `raise`: how far the tail is up; `bow`: the head lowered on purpose (radians). */
  live(pose: Pose, m: Moment, parts: Parts, raise = 0, bow = 0): void {
    const { dt, time, speed, state, agent, watch, walker } = m, { seed } = this;
    this.still = speed < 0.08 && !agent.air ? this.still + dt : 0;
    const calm = CALM.has(state), head = agent.head, flight = state === 'flee' || state === 'hunt' || state === 'charge';
    const run = clamp((speed - 2.5) / 5, 0, 1);
    this.tired = clamp(this.tired + (speed > 4 ? dt / 9 : -dt / 28), 0, 1);
    this.wet = clamp(this.wet + ((m.rain ?? 0) > 0.15 ? dt / 20 : -dt / 90), 0, 1);

    // ---- where it looks ----
    const at = parts.notices[state === 'alert' || state === 'shadow' ? 1 : 0], minds = watch.distance < at && Math.abs(watch.angle) < 2.5 && speed < 3 && head < 0.4 && state !== 'rest';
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
    if (minds) { yaw = watch.angle; up = Math.atan2(watch.up, Math.max(2, watch.distance)); }
    if (head > 0.4 || agent.call !== undefined) { yaw *= 0.15; up = 0; }
    const lying = walker?.lying ?? 0, asleep = this.curl;
    // The head goes into a turn before the body does.
    yaw = clamp(yaw, -1.35, 1.35) * (1 - asleep) + clamp((walker?.turning ?? 0) * 0.32, -0.7, 0.7);
    this.yaw.to(clamp(yaw, -1.5, 1.5), dt, minds ? 7.5 : 5);
    this.pitch.to(clamp(up, -0.4, 0.22), dt, 5);
    this.low.to(bow, dt, 6);

    // ---- small things ----
    this.since += dt;
    if (this.fidget === 'none') {
      this.next -= dt * (1 + 3 * this.wet);
      if (this.next < 0 && this.still > 1.2 && lying === 0 && calm && head < 0.6 && agent.call === undefined && !minds) {
        const n = ++this.fidgets;
        this.fidget = parts.scratches && this.wet < 0.3 && chance(seed, n + 0.2) < 0.6 ? 'scratch' : 'shake';
        this.since = 0; this.next = 22 + 45 * chance(seed, n + 0.4);
      }
    } else if (this.since > (this.fidget === 'shake' ? 1.3 : 3) || !this.still) { this.fidget = 'none'; }
    if (walker) {
      walker.shake = 0; walker.paw.share = 0; walker.sway = 0;
      if (this.still && walker.lying < 0.05) walker.sway = 0.016 * walker.height * (Math.sin(time * 0.41 + seed * 50) + 0.6 * Math.sin(time * 0.173 + seed * 20));
      if (this.fidget === 'shake') {
        const u = this.since / 1.3, e = Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.7;
        walker.shake = 0.13 * e * Math.sin(this.since * 34);
        this.wet = Math.max(0, this.wet - dt * 0.5);
        // It begins at the nose and runs out at the tail.
        pose.turn(parts.neck[0], 0, 0, 1, 0.25 * e * Math.sin(this.since * 34 + 1.2));
        pose.turn(parts.head, 0, 0, 1, 0.5 * Math.sin(Math.PI * clamp(u * 1.4, 0, 1)) * Math.sin(this.since * 34 + 2));
      } else if (this.fidget === 'scratch') {
        const side = this.fidgets % 2 ? 1 : -1, e = smooth(this.since / 0.6) * smooth((3 - this.since) / 0.5), hind = walker.legs[side > 0 ? 0 : 2], fore = walker.legs[side > 0 ? 1 : 3];
        if (hind && fore) {
          const p = walker.paw, beat = Math.sin(this.since * 38) * smooth((this.since - 0.5) * 4);
          p.leg = side > 0 ? 0 : 2; p.share = e;
          p.x = hind.sole[0] * 1.25; p.z = hind.hip[2] + (fore.hip[2] - hind.hip[2]) * 0.62; p.y = walker.height * (0.56 + 0.045 * beat);
          walker.sway = -side * 0.05 * walker.height * e;
          pose.turn(parts.neck[0], 0, 1, 0, side * 0.55 * e); pose.turn(parts.neck[0], 1, 0, 0, 0.3 * e);
          pose.turn(parts.head, 0, 0, 1, side * (0.35 + 0.03 * beat) * e);
        }
      }
      const rests = state === 'rest' && this.still > 3 + seed * 9 && (seed > 0.2 || this.still > 60), sits = parts.pants && this.still > 5 + seed * 6 && seed > 0.45 && (state === 'howl' || state === 'graze' || state === 'rest') && head < 0.3;
      walker.down = rests ? 1 : sits ? 0.5 : 0;
      this.curl = clamp(this.curl + (parts.pants && walker.lying > 0.98 && this.still > 14 && !minds ? dt / 4 : -dt / 1.2), 0, 1);
    }

    // ---- neck and head: steady while the body pitches under them ----
    const nose = walker?.nose ?? 0, n = parts.neck.length, level = nose * 0.8, nod = walker && !run ? Math.sin(4 * Math.PI * walker.round.at + 0.6) * 0.035 * clamp(speed, 0, 1) : 0;
    const bent = this.curl * (seed > 0.5 ? 1 : -1);
    for (const j of parts.neck) {
      pose.turn(j, 0, 1, 0, ((this.yaw.at * 0.5 + bent * 1.1) / n));
      pose.turn(j, 1, 0, 0, (this.low.at * 0.7 + level * 0.45 + nod + this.curl * 0.55 - (parts.rests?.head ?? 0) * Math.sin(Math.PI * Math.min(0.5, lying))) / n);
    }
    // Turning far, a head also tips a little.
    pose.turn(parts.head, 0, 1, 0, this.yaw.at * 0.5 + bent * 0.7);
    const a = this.yaw.at + bent * 1.6, c = Math.cos(a), s = Math.sin(a);
    pose.turn(parts.head, c, 0, -s, -this.pitch.at + this.low.at * 0.3 + level * 0.55 - nod * 0.8);
    pose.turn(parts.head, s, 0, c, this.tilt.to(minds && calm ? 0.1 * Math.sin(time * 0.5 + seed * 30) : 0, dt, 3) - this.yaw.at * 0.08);

    // ---- ears ----
    parts.ears?.forEach((ear, i) => {
      const side = i ? -1 : 1, n = Math.floor(time / 2.3 + seed * 40 + i * 0.41), restless = calm ? 1 : 0.35;
      // Each listens for itself; what matters gets both.
      const turn = this.ear[i].to(minds ? -0.25 : (chance(seed + i, n) - 0.35) * 0.9 * restless, dt, 13);
      const back = this.fold[i].to((parts.earsBack ?? 0.6) * (flight ? 1 : 0) + (m.rain ?? 0) * 0.35 + asleep * 0.3 + (minds ? -0.12 : 0), dt, 9);
      const flick = flicker(time, seed + i * 0.37, 4.5, 0.2);
      pose.turn(ear, 0, 1, 0, side * (turn + 0.45 * flick));
      pose.turn(ear, c, 0, -s, -back);
      pose.turn(ear, 0, 0, 1, -side * 0.35 * flick);
    });

    // ---- tail ----
    if (parts.tail) {
      const up = this.lift.to(raise + (parts.rests?.tail ?? 0) * Math.sin(Math.PI * Math.min(0.75, lying)), dt, 8), k = parts.tail.length, swish = calm && !run ? flicker(time, seed + 0.7, 6, 1.1) * Math.sin(time * 15) * 0.5 : 0;
      parts.tail.forEach((j, i) => {
        pose.turn(j, 1, 0, 0, up * (i ? 0.25 : 1));
        pose.turn(j, 0, 1, 0, (swish + (walker ? -walker.bend * 0.5 : 0) + Math.sin(time * 1.1 + seed * 9 - i * 0.8) * 0.05) / (i ? 1.5 : 1) + (bent * 1.7) / k);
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
      const s = time + seed * 50, bout = parts.chews && speed < 0.5 && (head > 0.3 || lying > 0.9 || Math.sin(s * 0.21) > 0.1) && !minds && !asleep ? 1 : 0;
      if (bout) { pose.turn(parts.jaw, 0, 1, 0, 0.075 * Math.sin(s * 8.2)); pose.turn(parts.jaw, 1, 0, 0, 0.045 * (1 + Math.cos(s * 8.2))); }
      if (parts.pants && agent.call === undefined) { const open = smooth((this.tired - 0.3) * 2.2); if (open > 0) pose.turn(parts.jaw, c, 0, -Math.sin(a), open * (0.2 + 0.05 * Math.sin(this.lungs * Math.PI * 2))); }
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
