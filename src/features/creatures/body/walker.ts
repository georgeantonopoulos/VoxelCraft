import type { CreatureFile } from './creatureFile';
import { GAITS, Round } from './gait';
import { layLeg, readLeg, type Leg, type LegBones, type Reach } from './legs';
import type { Pose, Stand } from './pose';

/**
 * How a body with legs gets about. Each foot is set down at a place in the world and
 * stays there until it is lifted; hips, shoulders and back are carried over the feet.
 * The simulation only says where the animal is and how fast it goes: turning, leaning,
 * speeding up and braking are read off that. Pure arithmetic, no drawing.
 */

export interface Frame {
  /** Hind left, fore left, hind right, fore right; a biped has the first and the third. */
  legs: readonly (LegBones | null)[];
  gait: keyof typeof GAITS;
  /** Joints of the back from the loins to the chest, and the bone the ribs hang on. */
  spine: readonly string[]; chest: string;
  /** How it lies down: forelegs first like cattle, or by way of sitting like a dog. */
  lies?: 'cattle' | 'dog' | 'hare';
  /** How far it reaches for its legs (1: as deer and dogs do). */
  reach?: number;
  /** How far the feet come in under the middle of the body as it goes (1: all on one line). */
  narrow?: number;
  /** How far the shoulder joint swings with the blade, each way (share of the leg's height). */
  blade?: number;
  /** Sits as its clips say, on no planted feet, when it stands still. */
  sits?: boolean;
}

export interface Going { pitch?: number; x: number; y: number; z: number; yaw: number; vx: number; vz: number; air?: number; turnRate?: number }
/** Height of the ground at a place; `about`: where it is thought to be, for whoever looks from there. */
type Ground = (x: number, z: number, about?: number) => number;

interface Foot {
  down: boolean;
  /** Where it stands, or where it is in the air (world), and the way it points. */
  x: number; y: number; z: number; yaw: number;
  /** Where it was lifted, how far through its round that was, and how far it has come (0..1). */
  fx: number; fy: number; fz: number; fyaw: number; from: number; s: number;
  /** Where it will come down, and where the ground was last asked for. */
  tx: number; ty: number; tz: number; ax: number; az: number;
}

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const ramp = (x: number, a: number, b: number) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
/** From 0 to 1, gathering way over the first `soft` of the time and losing it over the last. A quick leg is off at once, or it would trail behind the body. */
const glide = (s: number, soft: number) => { const v = 1 / (1 - soft); return s < soft ? (v * s * s) / (2 * soft) : s > 1 - soft ? 1 - (v * (1 - s) ** 2) / (2 * soft) : v * (s - soft / 2); };
const nearest = (a: number) => a - TAU * Math.round(a / TAU);
const toward = (now: number, want: number, dt: number, seconds: number) => now + (want - now) * (1 - Math.exp(-dt / seconds));

export class Walker {
  readonly round: Round;
  readonly legs: (Leg | null)[];
  readonly feet: Foot[];
  /** Hips above the ground, hips to shoulders, and how low the belly hangs (metres, at size 1). */
  readonly height: number; readonly trunk: number; readonly belly: number; readonly brisket: number;
  /** Speed (m/s), its change, and how fast it turns (radians per second, + to its left): eased. */
  speed = 0; push = 0; turning = 0;
  /** The way the body faces. It follows the simulation, but not in jerks. */
  yaw = 0;
  /** The back bent into the turn (radians from hips to shoulders), and nose up on a slope and in effort. */
  bend = 0; nose = 0;
  /** 0 stands .. 1 lies; half-way a dog sits. `down` asks for it. */
  lying = 0; down = 0;
  /** Paws that are busy: a place in the body, or from the bone `on` as it ends up. */
  readonly paws = Array.from({ length: 4 }, () => ({ share: 0, x: 0, y: 0, z: 0, heel: 0.5, on: -1 }));
  /** 0..1 up on its hind legs; 0..1 its chest let down to stretch; and tipped over sideways (radians). */
  rear = 0; bow = 0; roll = 0;
  /** Shoulders one way and rump the other (radians); 0..1 rolled up asleep, to its left (+) or right. */
  swing = 0; curl = 0;
  /** The haunch it lies on: 1 its left, -1 its right. */
  readonly haunch: number;
  /** Shifts of weight: to its left, and the hips alone (metres at size 1); shaking (radians). */
  sway = 0; shake = 0;
  private hangs = 0; private slope = 0; private side = 0; private groundY = 0; private sink = 0; private planted = 1;
  private size = 1; private x = 0; private z = 0; private air = 0; private begun = false;
  private readonly stand: Float32Array;
  private readonly midZ: number;
  private readonly to: Reach = { x: 0, y: 0, z: 0, heel: 0, turn: 0, swing: 0, free: false };
  private readonly out: Stand = { x: 0, y: 0, z: 0, yaw: 0, size: 1 };

  constructor(readonly file: CreatureFile, readonly frame: Frame, seed = 0) {
    const shape = shapeOf(file, frame);
    this.stand = shape.stand; this.legs = shape.legs; this.height = shape.height; this.trunk = shape.trunk; this.midZ = shape.midZ; this.belly = shape.belly; this.brisket = shape.brisket; this.haunch = seed > 0.5 ? 1 : -1;
    this.round = new Round(GAITS[frame.gait], seed, frame.reach);
    this.feet = this.legs.map(() => ({ down: true, x: 0, y: 0, z: 0, yaw: 0, fx: 0, fy: 0, fz: 0, fyaw: 0, from: 0, s: 0, tx: 0, ty: 0, tz: 0, ax: 1e9, az: 1e9 }));
  }

  /** 0 stands .. 1 is at a full run. */
  get running(): number { return this.round.set[this.round.gait].name === 'run' ? 1 : 0; }
  /** It sits on its haunches, off its planted feet. */
  get settled(): boolean { return this.planted < 0.7; }

  /** Under way, a wolf's or a fox's feet come in under the middle of it: its prints lie in one line. */
  private get inLine(): number { return (this.frame.narrow ?? 0) * clamp((this.speed - 0.25) / 0.7, 0, 1); }

  /** Where in the world a foot belongs when the body is at (x, z) and faces `yaw`. */
  private home(i: number, x: number, z: number, yaw: number, out: { x: number; z: number }): void {
    const leg = this.legs[i]!, y = yaw + (leg.fore ? 0.5 : -0.5) * this.bend, c = Math.cos(y), s = Math.sin(y);
    // The feet turn about the middle of the trunk with the half of the body they carry.
    const mx = Math.sin(yaw) * this.midZ, mz = Math.cos(yaw) * this.midZ, hx = leg.sole[0] * (1 - this.inLine), hz = leg.sole[2] - this.midZ;
    out.x = x + (mx + hx * c + hz * s) * this.size; out.z = z + (mz - hx * s + hz * c) * this.size;
  }

  /** Move on: the body's own time, and every foot's next step. `ground` is asked where feet come down. */
  step(a: Going, dt: number, size: number, ground: Ground): void {
    const said = Math.hypot(a.vx, a.vz), leg = this.height * size, { round, feet } = this;
    this.size = size; this.x = a.x; this.z = a.z; this.air = a.air ?? 0;
    if (!this.begun || Math.hypot(a.x - this.x0, a.z - this.z0) > 1.2 * leg + said * dt * 2) this.settle(a, ground);
    const walks = said * dt, went = Math.hypot(a.x - this.x0, a.z - this.z0);
    this.x0 = a.x; this.z0 = a.z;
    if (dt <= 0) return;
    // Held on the spot for a picture, or up against something: the ground goes by under it instead.
    const spot = said > 0.1 && went < 0.1 * walks;
    if (spot) for (const f of feet) { f.x -= a.vx * dt; f.z -= a.vz * dt; f.fx -= a.vx * dt; f.fz -= a.vz * dt; f.ax = 1e9; }
    // The legs go by the metres it really went, not by the speed it says: the two part when a frame is long.
    // How it goes (stride, gait) follows the speed calmly; how far its round comes, those metres.
    const pace = spot ? said : Math.min(went / dt, said * 1.3 + 0.3);
    this.pace = Math.abs(pace - this.pace) > 6 || !pace ? pace : toward(this.pace, pace, dt, 0.08);
    const speed = this.pace, beat = speed > 0.06 && !spot ? clamp(went / speed, 0, 0.25) : dt;

    const off = nearest(a.yaw - this.yaw), before = this.yaw;
    this.yaw += clamp(off * (1 - Math.exp(-dt / 0.09)), -7 * dt, 7 * dt);
    this.turning = toward(this.turning, a.turnRate ?? nearest(this.yaw - before) / dt, dt, 0.12);
    this.push = toward(this.push, clamp((speed - this.last) / dt, -14, 14), dt, 0.16);
    this.last = speed;
    this.speed = toward(this.speed, speed, dt, 0.06);
    this.bend = toward(this.bend, clamp((this.turning * this.trunk * size) / Math.max(0.9, speed) * 0.9, -0.5, 0.5), dt, 0.16);

    // The lie of the land under hips and shoulders.
    const fx = Math.sin(this.yaw) * size, fz = Math.cos(this.yaw) * size, half = this.trunk / 2, rise = Math.tan(this.slope) * half * size;
    const front = ground(a.x + fx * (this.midZ + half), a.z + fz * (this.midZ + half), this.groundY + rise), back = ground(a.x + fx * (this.midZ - half), a.z + fz * (this.midZ - half), this.groundY - rise);
    const quick = 0.16 / (1 + speed * 0.35);
    this.slope = toward(this.slope, clamp(Math.atan2(front - back, this.trunk * size), -0.7, 0.7), dt, quick);
    // One odd answer about the ground never throws it up or down: no faster than up the steepest slope it takes.
    const lift = (2.5 + 1.2 * speed) * dt;
    // It goes along with the slope it is on and eases only what is left: easing all of it, it rode a hand's breadth above every steep way down.
    const along = this.groundY + Math.tan(this.slope) * speed * dt;
    this.groundY += clamp(toward(along, (front + back) / 2, dt, quick * 0.6) - this.groundY, -lift, lift);

    this.dive = a.pitch ?? 0; this.eased = 1 - Math.exp(-dt / 0.04);

    // Feet: does any stand where it should not, now that the body does not carry them on?
    let restless = 0;
    const still = speed < 0.06, loose = Math.abs(this.air) > 0.02;
    if (still) for (let i = 0; i < 4; i++) {
      const f = feet[i]; if (!this.legs[i]) continue;
      if (!f.down) { restless = 1; continue; }
      this.home(i, a.x, a.z, this.yaw, H);
      if (Math.hypot(H.x - f.x, H.z - f.z) > 0.09 * leg || Math.abs(nearest(this.yaw - f.yaw)) > 0.4) restless = 1;
    }
    round.step(speed, leg, beat, restless * (0.95 / Math.sqrt(Math.max(0.12, leg)) + Math.abs(this.turning) * 0.35));
    // Pulled up in mid-bound its round slows down with it: then the feet come down by themselves, or it would hang there.
    this.hangs = feet.some((f, i) => this.legs[i] && f.down) ? 0 : this.hangs + dt;
    const drops = this.push < -1 && this.hangs > 0.08 ? 6 * dt : 0;
    let left = 0, right = 0;
    for (let i = 0; i < 4; i++) {
      const f = feet[i], l = this.legs[i]; if (!l) continue;
      if (loose) { // it takes its feet along, and comes down on all of them
        this.home(i, a.x, a.z, this.yaw, H);
        Object.assign(f, { down: true, x: H.x, z: H.z, y: ground(H.x, H.z), yaw: this.yaw, tx: H.x, tz: H.z, s: 0 }); f.ty = f.y;
        continue;
      }
      const u = round.foot(i), swings = u >= round.duty;
      if (f.down) {
        this.home(i, a.x, a.z, this.yaw, H);
        const stretched = Math.hypot(H.x - f.x, H.z - f.z), out = still ? stretched > 0.05 * leg || Math.abs(nearest(this.yaw - f.yaw)) > 0.2 : true;
        const s = (u - round.duty) / (1 - round.duty);
        if ((swings && out && s < 0.55) || stretched > 0.95 * leg) { f.down = false; f.fx = f.x; f.fy = f.y; f.fz = f.z; f.fyaw = f.yaw; f.from = swings ? s : 0; f.s = 0; f.ax = 1e9; }
      } else {
        // Never back: a foot in the air goes on even while its gait changes under it.
        const s = swings ? clamp((u - round.duty) / (1 - round.duty), 0, 1) : 1;
        f.s = Math.max(f.s, (s - f.from) / Math.max(0.05, 1 - f.from), Math.min(1, f.s + Math.max(drops, (beat / round.seconds) * 0.8)));
        if (f.s >= 1) { f.down = true; f.x = f.tx; f.z = f.tz; f.y = ground(f.x, f.z, f.ty); f.yaw = this.yaw + (l.fore ? 0.5 : -0.5) * this.bend; }
      }
      if (!f.down) {
        const air = (1 - f.s) * (1 - f.from) * (1 - round.duty) * round.seconds, ahead = Math.min(air + (still ? 0 : (round.duty * round.seconds) / 2), 1.2), turn = clamp(this.turning * ahead, -0.8, 0.8);
        // The body goes on along its bow while the foot is in the air.
        const w = this.yaw + turn / 2, go = speed * ahead;
        this.home(i, a.x + (speed > 0.01 ? Math.sin(w) * go : 0), a.z + (speed > 0.01 ? Math.cos(w) * go : 0), this.yaw + turn, H);
        f.tx = H.x; f.tz = H.z;
        if (Math.hypot(f.tx - f.ax, f.tz - f.az) > 0.07 * leg || f.s === 0) { f.ty = ground(f.tx, f.tz, this.groundY + Math.tan(this.slope) * ((f.tx - a.x) * Math.sin(this.yaw) + (f.tz - a.z) * Math.cos(this.yaw))); f.ax = f.tx; f.az = f.tz; }
        const s = f.s, e = glide(clamp((s - 0.05) / 0.92, 0, 1), Math.max(0.1, 0.5 - 0.3 * (speed / Math.sqrt(9.81 * leg))));
        // Round the leg that stands, not through it.
        const out = l.side * 0.055 * leg * this.inLine * Math.sin(Math.PI * e);
        f.x = f.fx + (f.tx - f.fx) * e + Math.cos(this.yaw) * out; f.z = f.fz + (f.tz - f.fz) * e - Math.sin(this.yaw) * out;
        const lift = (still ? 0.06 : round.lift[l.fore ? 1 : 0] * Math.min(1, 0.45 + speed)) * leg * (1 - 0.5 * f.from);
        f.y = f.fy + (f.ty - f.fy) * ramp(s, 0.05, 0.75) + lift * Math.sin(Math.PI * s ** 0.75);
        // Over a hump that stands between the two places, not through it.
        f.y = Math.max(f.y, ground(f.x, f.z, f.y) + 0.3 * lift * Math.sin(Math.PI * s));
        f.yaw = f.fyaw + nearest(this.yaw + turn - f.fyaw) * e;
      }
      if (l.side > 0) left += f.down ? f.y : f.ty; else right += f.down ? f.y : f.ty;
    }
    this.side = toward(this.side, clamp(((left - right) / 2) / (0.35 * leg + 0.05), -0.5, 0.5), dt, 0.25);

    // Down it goes in its own time; up in a hurry when there is one.
    const want = still && !loose ? this.down : 0;
    this.lying = want > this.lying ? Math.min(want, this.lying + dt / (this.frame.lies === 'hare' ? 0.35 : this.frame.lies === 'dog' && this.lying < 0.5 ? 1.8 : 3.2)) : Math.max(want, this.lying - dt / (speed > 0.3 ? 0.45 : 1.9));
    if (this.lying === 0) this.bed.length = 0;
    else if (!this.bed.length) for (let i = 0; i < 4; i++) if (this.legs[i]) {
      this.folded(i, H);
      if (this.legs[i]!.fore && this.frame.lies === 'cattle') H.z += 0.2 * this.height; // the hoof is turned under: it touches ahead of its joint
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.bed[i] = ground(a.x + (H.x * c + H.z * s) * size, a.z + (H.z * c - H.x * s) * size, this.groundY + Math.tan(this.slope) * H.z * size);
    }
    this.planted = this.frame.sits ? toward(this.planted, still && !restless && !this.lying && this.rear < 0.02 ? 0 : 1, dt, 0.07) : 1;
  }
  /** Where the foot of leg `i` lies once it is folded under the body, as the body sees it. */
  private folded(i: number, out: { x: number; z: number }): void {
    const { frame, height: h } = this, l = this.legs[i]!, dogs = frame.lies === 'dog';
    // On its haunch: the leg below comes out on the other side, the one above lies along the belly.
    out.x = l.fore ? l.sole[0] * 0.9 : frame.lies === 'cattle' ? l.sole[0] * (l.side === this.haunch ? 0.5 : 1.15) : l.sole[0] * 1.35;
    out.z = l.fore ? l.hip[2] + (dogs ? 0.5 - 0.3 * Math.abs(this.curl) : 0.02) * h : l.hip[2] + (dogs ? 0.42 : 0.34) * h;
  }
  /** Height of the ground under each folded foot: asked once as it lies down. Guessed from the slope, hooves lay a hand's breadth above uneven ground. */
  private readonly bed: (number | undefined)[] = [];
  private pace = 0; private dive = 0; private eased = 0; private x0 = 0; private z0 = 0; private last = 0;

  /** All feet under the body at once: it has just come into the world, or was set elsewhere in it. */
  private settle(a: Going, ground: Ground): void {
    this.begun = true; this.yaw = a.yaw; this.bend = 0; this.turning = 0; this.slope = 0;
    this.groundY = ground(a.x, a.z);
    for (let i = 0; i < 4; i++) if (this.legs[i]) {
      this.home(i, a.x, a.z, a.yaw, H);
      const f = this.feet[i];
      Object.assign(f, { down: true, x: H.x, z: H.z, y: ground(H.x, H.z), yaw: a.yaw, tx: H.x, tz: H.z, s: 0 });
      f.ty = f.y;
    }
  }

  /** How far a shoulder joint goes along with its foot, `dz` before its stand: the blade swings on the ribs, half of a dog's step. */
  private blade(dz: number): number { const most = (this.frame.blade ?? 0.09) * this.height; return most * Math.tanh((dz * (this.frame.blade ? 0.42 : 0.14)) / most); }

  /** How far leg `i` is from the middle of its stand, as an angle of the round. */
  private beat(i: number): number { return TAU * (this.round.foot(i) - this.round.duty / 2); }

  /** Carry a pose over the feet: the back first, then every leg to its foot. The answer says where the animal stands. */
  carry(pose: Pose): Stand {
    const { round, frame, legs, feet, height: h, size } = this, { now } = pose, go = clamp(this.speed / 0.6, 0, 1), dogs = frame.lies === 'dog', t = this.lying;
    const four = !!legs[1];

    // ---- the back: bent into the turn, and at a gallop folded and opened ----
    const loin = pose.bone(frame.spine[0]) * STRIDE, n = frame.spine.length;
    const bend = this.bend + (this.frame.blade ? 0.045 : 0.05) * go * (1 - this.running) * Math.cos(this.beat(0));
    pose.turnAll(0, 1, 0, -bend / 2, 0, 0, this.midZ);
    for (const j of frame.spine) pose.turn(j, 0, 1, 0, bend / n);
    if (round.flex > 0.01 && go > 0) {
      const fold = go * round.flex * (0.25 + 0.75 * Math.cos(TAU * ((round.foot(0) + round.foot(2)) / 2 + (Math.abs(round.foot(0) - round.foot(2)) > 0.5 ? 0.5 : 0) + 0.03)));
      pose.turnAll(1, 0, 0, -fold * 0.65, 0, now[loin + 1], now[loin + 2]);
      for (const j of frame.spine) pose.turn(j, 1, 0, 0, fold / n);
      if (four) pose.turnAll(1, 0, 0, -fold * 0.1, 0, now[loin + 1], now[loin + 2]);
    }

    // ---- how high hips and shoulders are carried ----
    const beat = (a: number, b: number) => (round.once * (Math.cos(this.beat(a)) + Math.cos(this.beat(b))) + round.twice * (Math.cos(2 * this.beat(a)) + Math.cos(2 * this.beat(b)))) * 0.5 * h * go;
    let hips = beat(0, 2), chest = four ? beat(1, 3) : hips;
    if (t > 0) {
      const flat = this.belly - 0.02 * h, low = this.brisket - 0.02 * h, hare = frame.lies === 'hare';
      hips -= hare ? 0.5 * h * t : dogs ? Math.max(0.66 * h, flat) * ramp(t, 0, 0.5) : flat * ramp(t, 0.35, 1);
      chest -= hare ? 0.55 * h * t : low * (dogs ? 0.88 * ramp(t, 0.5, 1) : ramp(t, 0, 0.6));
      if (this.curl) { const c = 0.13 * h * Math.abs(this.curl); hips -= c; chest -= c; }
    }
    chest -= this.bow * 0.42 * h;
    const effort = clamp(this.push * 0.012, -0.09, 0.08) * (1 - t);
    const rise = Math.atan2(chest - hips, this.trunk);
    this.nose = this.slope * (four ? 1 - 0.08 * this.planted : 0.25) + rise + effort + this.dive + this.rear * 0.95;
    pose.turnAll(1, 0, 0, -this.nose, 0, 0.8 * h * this.planted, this.midZ); // sitting, about the ground it sits on
    if (this.rear > 0) pose.moveAll(0, this.rear * 0.1 * h, -this.rear * 0.3 * this.trunk); // over its hind feet
    // Into the turn, as far as its speed asks for; a little with the ground; and shaking off the rain.
    const lean = clamp((this.turning * this.speed) / 9.81, -0.5, 0.5) * 0.7 + this.side * (0.3 + 0.6 * t) + this.roll; // lying, it lies as the ground does, or the legs of the upper side go into it
    // Lying, it rolls onto one haunch; the breast stays upright on its keel.
    const over = frame.lies === 'cattle' ? 0.24 * this.haunch * ramp(t, 0.5, 1) : dogs ? 0.12 * this.haunch * ramp(t, 0.5, 1) * (1 - Math.abs(this.curl)) : 0;
    if (over) { pose.turnAll(0, 0, 1, -over, 0, this.belly + 0.1 * h, 0); for (const j of frame.spine) pose.turn(j, 0, 0, 1, (0.85 * over) / n); }
    if (this.swing) pose.turnAll(0, 1, 0, this.swing, 0, 0, this.midZ);
    if (this.curl) for (const j of frame.spine) pose.turn(j, 0, 1, 0, (1.6 * this.curl) / n);
    pose.turnAll(0, 0, 1, -lean, 0, 0, 0);
    // The hip of the leg in the air hangs a little, and the shoulders the other way.
    if (four && this.frame.blade && go > 0) { const roll = 0.018 * go * (1 - 0.6 * this.running) * Math.sin(this.beat(0) + 0.6); pose.turnAll(0, 0, 1, roll, 0, 0.85 * h, 0); for (const j of frame.spine) pose.turn(j, 0, 0, 1, (-1.8 * roll) / n); }
    if (this.shake) {
      pose.turnAll(0, 0, 1, this.shake, 0, 0.8 * h, 0);
      for (const j of frame.spine) pose.turn(j, 0, 0, 1, (-1.7 * this.shake) / n);
    }
    let load = 0;
    for (let i = 0; i < 4; i++) if (legs[i]) load += legs[i]!.side * Math.cos(this.beat(i));
    pose.moveAll((four ? (this.frame.blade ? 0.006 : 0.01) : 0.05) * h * go * (1 - this.running) * load * 0.5 + this.sway, (hips + chest) / 2 - (0.006 + (0.018 + 0.012 * this.running) * go) * h, 0);

    // ---- the ground it stands on, and low enough for every foot that stands ----
    const { out } = this, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), loose = Math.abs(this.air) > 0.02;
    out.x = this.x; out.z = this.z; out.yaw = this.yaw; out.size = size; out.y = this.groundY + this.air; out.afloat = this.air > 0.05;
    // The body goes down for the leg that is about to land before it lands. Asked only once it stood, it fell by
    // a hand's breadth at every step and climbed back: the whole animal jerked.
    let sink = 0;
    if (!loose) for (let i = 0; i < 4; i++) {
      const l = legs[i], f = feet[i]; if (!l || t > 0.1 || (l.fore && this.rear > 0.05)) continue;
      const soon = f.down ? 1 : ramp(f.s, 0.55, 0.95); if (soon <= 0) continue;
      const k = l.bones[0] * STRIDE, on = f.down ? 0 : (1 - f.s) * (1 - f.from) * (1 - round.duty) * round.seconds * this.speed;
      const dx = ((f.down ? f.x : f.tx) - out.x - sy * on) / size, dz = ((f.down ? f.z : f.tz) - out.z - cy * on) / size, y = f.down ? f.y : f.ty - Math.tan(this.slope) * on; // the body will have gone up or down with the land by then
      const ax = dx * cy - dz * sy + l.ankle[0] - l.sole[0], az = dx * sy + dz * cy + l.ankle[2] - l.sole[2];
      const hz = now[k + 2] + (l.fore && four ? this.blade(az - l.ankle[2]) : 0);
      const behind = az < hz ? Math.min(0.07 * h, 0.8 * Math.max(0, l.sole[2] + l.toe - l.ankle[2])) : 0; // what a rising heel gives
      const across = Math.max(0, Math.hypot(now[k] - ax, hz - az) - behind);
      sink = Math.max(sink, soon * (now[k + 1] - (y - out.y) / size - (l.ankle[1] - l.sole[1]) - behind - Math.sqrt(Math.max(0.1 * l.longest ** 2, l.longest ** 2 * 0.985 - across * across))));
    }
    const low = Math.min(sink, 0.3 * h) * this.planted;
    // On a steep slope it gives way again at once, or it would creep.
    const holds = go > 0 ? 0.08 + 1.6 * go * round.seconds * (1 - this.running) * (1 - ramp(Math.abs(this.slope), 0.08, 0.18)) : 0.25;
    // Down in time for the leg, and up again only over more than a whole round: let go between two steps, chest and
    // head bobbed at every one of them (a wolf's by 4 cm), down slowly and up with a jerk. An animal that walks carries its back level.
    this.sink += (low - this.sink) * (low > this.sink ? 1 - (1 - this.eased) ** 0.6 : 1 - (1 - this.eased) ** (0.04 / holds));
    if (this.sink > 1e-4) pose.moveAll(0, -this.sink, 0);

    // ---- the legs ----
    const { to } = this;
    for (let i = 0; i < 4; i++) {
      const l = legs[i], f = feet[i]; if (!l) continue;
      if (l.fore && four) { // the shoulder blade glides on the ribs: the leg swings from higher up than its joint
        const dz = ((f.x - out.x) * sy + (f.z - out.z) * cy) / size - l.sole[2];
        const glide = this.blade(dz) * (loose ? 0 : 1 - t);
        now[l.bones[0] * STRIDE + 2] += glide;
      }
      // Folded under it, thigh and elbow sink into the flank.
      if (t > 0 && frame.lies === 'cattle') now[l.bones[0] * STRIDE] -= l.side * 0.045 * h * ramp(t, 0.3, 1);
      const dx = (f.x - out.x) / size, dz = (f.z - out.z) / size;
      to.x = dx * cy - dz * sy; to.z = dx * sy + dz * cy; to.y = (f.y - this.groundY) / size;
      to.turn = nearest(f.yaw - this.yaw); to.swing = 0; to.heel = 0; to.free = !f.down || loose;
      if (!f.down) {
        const s = f.s, fast = Math.min(1, 0.35 + this.speed / (4 * h * size));
        to.swing = ramp(s, 0, frame.blade ? 0.5 : 0.3) * (1 - ramp(s, frame.blade ? 0.6 : 0.8, 1));
        // Off the toe, folded under, and open again before it lands.
        to.heel = (0.5 * (1 - s) ** 2 + 1.35 * Math.sin(Math.PI * Math.min(1, s * 1.15)) * (1 - 0.55 * s)) * fast * (l.fore ? 1.1 : 0.8) - 0.16 * fast * ramp(s, 0.75, 0.95) * (1 - ramp(s, 0.95, 1));
      } else {
        const u = round.foot(i) / Math.max(0.1, round.duty);
        if (go > 0 && u < 1.1) to.heel = 0.42 * go * ramp(u, 0.68, 1.02);
        to.heel -= this.slope * 0.7;
      }
      if (loose) {
        // Leaping: forelegs folded under the chest and then reaching, hind legs trailing. In the soil they just hang.
        const up = clamp(this.air / (0.35 * h * size), 0, 1);
        to.x = l.sole[0]; to.z = l.sole[2] + up * (l.fore ? 0.22 : -0.3) * h; to.y = l.sole[1] + up * (l.fore ? 0.34 : 0.2) * h; to.heel = up * (l.fore ? 0.9 : 0.7); to.turn = 0; to.swing = up;
      }
      if (t > 0) {
        const w = l.fore ? (dogs ? ramp(t, 0.5, 0.95) : ramp(t, 0, 0.5)) : dogs ? ramp(t, 0, 0.45) : ramp(t, 0.35, 0.95);
        this.folded(i, H);
        const { x, z } = H, up = dogs || frame.lies === 'hare' ? 0 : l.fore ? 0.05 * h : 0.015 * h;
        const lies = to.free ? 0 : ((this.bed[i] ?? f.y) - this.groundY) / size; // on the ground as it lies there, not as if it were level
        to.x += (x - to.x) * w; to.z += (z - to.z) * w; to.y += (up + lies + 0.12 * h * Math.sin(Math.PI * w) * (dogs || l.fore ? 0.3 : 1) - to.y) * w;
        if (this.curl && l.fore) { // asleep: the forepaws drawn in under the breast, wherever the ring has taken it
          const c = Math.abs(this.curl), k = l.bones[0] * STRIDE, a = 1.6 * this.curl;
          to.x += (now[k] + 0.14 * h * Math.sin(a) - to.x) * c; to.z += (now[k + 2] + 0.14 * h * Math.cos(a) - to.z) * c; to.turn = a * c;
        }
        to.heel += ((dogs || frame.lies === 'hare' ? 0 : l.fore ? 1.75 : 0.25) - to.heel) * w; if (!this.curl) to.turn *= 1 - w; to.swing = Math.max(to.swing, dogs ? 0 : w);
      }
      if (this.rear > 0 && l.fore) { // forepaws hang before the chest
        const w = this.rear, k = l.bones[0] * STRIDE;
        to.x += (now[k] * 0.8 - to.x) * w; to.y += (now[k + 1] - 0.42 * h - to.y) * w; to.z += (now[k + 2] + 0.24 * h - to.z) * w; to.heel += (1.3 - to.heel) * w; to.swing = Math.max(to.swing, w); to.turn *= 1 - w; to.free = true;
      }
      const q = this.paws[i], w = q.share;
      if (w > 0) {
        const on = q.on * STRIDE, from = q.on >= 0;
        to.x += (q.x + (from ? now[on] : 0) - to.x) * w; to.y += (q.y + (from ? now[on + 1] : 0) - to.y) * w; to.z += (q.z + (from ? now[on + 2] : 0) - to.z) * w; to.free ||= from; to.heel += (q.heel - to.heel) * w; to.swing = Math.max(to.swing, w); to.turn *= 1 - w;
      }
      layLeg(l, this.stand, now, to, Math.max(this.planted, w));
    }
    return out;
  }
}

const STRIDE = 7;
const H = { x: 0, z: 0 };

interface Shape { stand: Float32Array; legs: (Leg | null)[]; height: number; trunk: number; midZ: number; /** Lowest skin of the trunk behind and in front. */ belly: number; brisket: number }
const shapes = new WeakMap<CreatureFile, Shape>();

/** What a skeleton is like, read once for all animals of a kind. */
const shapeOf = (file: CreatureFile, frame: Frame): Shape => {
  const known = shapes.get(file);
  if (known) return known;
  // Every bone as the animal stands: its own clip for it, or as it was drawn.
  const stand = new Float32Array(file.bones.length * STRIDE), clip = file.clips.stand;
  if (clip) { const row = stand.length, d = file.arrays.poses.data; for (let k = 0; k < row; k++) stand[k] = d[clip.first * row + k]; }
  else file.bones.forEach((b, i) => stand.set(b.rest, i * STRIDE));
  const legs = frame.legs.map((l) => (l ? readLeg(file, stand, l) : null)), there = legs.filter((l): l is Leg => !!l);
  const height = there.reduce((h, l) => h + l.hip[1], 0) / there.length, back = legs[0]!.hip[2], front = (legs[1] ?? legs[0]!).hip[2];
  // Belly and brisket: the lowest skin along the middle, from hips to shoulders, that is not a leg's.
  const { position, joint } = file.arrays, P = position.data, limbs = new Set(there.flatMap((l) => [...l.bones, ...l.foot])), aside = 0.4 * Math.abs(legs[0]!.sole[0]), midZ = (front + back) / 2;
  let belly = height, brisket = height;
  for (let v = 0; v < P.length / 3; v++) {
    const y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (Math.abs(P[v * 3]) > aside || z < back || z > front || limbs.has(joint.data[v * 4])) continue;
    if (z < midZ) belly = Math.min(belly, y); else brisket = Math.min(brisket, y);
  }
  const shape = { stand, legs, height, trunk: Math.max(0.3 * height, front - back), midZ, belly, brisket };
  shapes.set(file, shape);
  return shape;
};
