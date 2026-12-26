import { underLoad } from '@features/interaction/logic/heldLoad';

/**
 * How the body is doing: air in the lungs, warmth, food, wet clothes. Nothing of it
 * is ever shown as a number, a bar or a line of text, and nothing of it kills. It is
 * felt in how one moves and seen in how the world looks (`BodyDirector`, `Player`,
 * `grade.ts`), and it is always mended by something the world offers: the surface, a
 * fire, a roof, a bed, something to eat. Pure: what is around goes in.
 */
export const BODY = {
  /** Seconds one breath lasts under water, and until it is caught again above. */
  air: 45, airBack: 7,
  /** From this share of it on it is felt; once out of it, one cannot dive again before this much is back. */
  short: 0.4, again: 0.6,
  /** Seconds to get cold or warm by about two thirds: in the air, at a fire. */
  cools: 150, warms: 80, atFire: 11,
  /** Colder than this it begins to be felt. */
  chill: 0.62,
  /** Seconds of play from a full stomach to an empty one, and the share of it from which hunger is felt. */
  fed: 45 * 60, hungry: 0.42,
  /** Seconds to dry: in the air, at a fire; to be wet through in a downpour. */
  dries: 200, driesAtFire: 22, soaks: 50,
  /** However bad it is, this much of the pace is left. */
  least: 0.55,
};

/** What is around the body in this moment. */
export interface Around {
  /** The eye is under water; the body is in it deeper than the knees. */
  under: boolean; inWater: boolean;
  /** The climate of the ground here: -1 (ice) .. 1 (desert). */
  temp: number;
  /** 0 day .. 1 night; how hard it rains and snows here (0..1). */
  night: number; rain: number; snow: number;
  /** A roof or rock overhead; how far underground (0..1). */
  covered: boolean; underground: number;
  /** Warmth of the nearest fire (0..1), and a flame in the hand. */
  fire: number; torch: boolean;
  /** Moving fast enough to get warm. */
  running: boolean;
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => { const t = clamp(v); return t * t * (3 - 2 * t); };

/** How much a fire warms at this distance (m). */
export const fireWarmth = (away: number): number => 1 - smooth((away - 2.2) / 4.3);

/** How cold the air is, 0..1 (what makes the breath show). */
export const coldAir = (a: Around): number => {
  // Deep in the rock it is as cool by day as by night, and never freezes.
  const out = a.temp - 0.3 * a.night - 0.12 * a.snow, temp = out + (Math.max(-0.2, out * 0.3) - out) * a.underground;
  return clamp((-0.12 - temp) / 0.55);
};

export class Wellbeing {
  air = 1; warmth = 1; fed = 1; wet = 0;
  /** Out of breath: the body goes up by itself. */
  spent = false;
  /** 1 as one comes up gasping, then less. */
  gasp = 0;

  /** All well, as a land is first entered. */
  reset(): void { this.air = this.warmth = this.fed = 1; this.wet = this.gasp = 0; this.spent = false; }

  step(dt: number, a: Around): void {
    const towards = (now: number, to: number, seconds: number): number => now + (to - now) * (1 - Math.exp(-dt / seconds));

    if (a.under) {
      this.air = Math.max(0, this.air - dt / BODY.air);
      if (this.air === 0) this.spent = true;
    } else {
      if (this.air < BODY.short && this.gasp < 0.05) this.gasp = 1 - this.air / BODY.short * 0.6;
      this.air = Math.min(1, this.air + dt / BODY.airBack);
      if (this.air >= BODY.again) this.spent = false;
    }
    if (!a.under) this.gasp = towards(this.gasp, 0, 2.6);

    if (a.inWater) this.wet = 1;
    else if (a.rain > 0.02 && !a.covered) this.wet = Math.min(1, this.wet + a.rain * dt / BODY.soaks);
    else this.wet = Math.max(0, this.wet - dt / (BODY.dries + (BODY.driesAtFire - BODY.dries) * a.fire));

    let cold = coldAir(a);
    if (a.covered) cold *= 0.55;
    // Wet clothes and cold water draw the warmth out, except in hot country.
    const hot = smooth((a.temp - 0.3 * a.night - 0.1) / 0.3);
    cold += (0.42 * this.wet + (a.inWater ? 0.12 : 0)) * (1 - hot);
    cold -= (a.torch ? 0.12 : 0) + (a.running ? 0.12 : 0);
    const to = 1 - clamp(cold) * (1 - a.fire);
    this.warmth = towards(this.warmth, to, to < this.warmth ? BODY.cools : BODY.warms + (BODY.atFire - BODY.warms) * a.fire);

    this.fed = Math.max(0, this.fed - dt / BODY.fed);
  }

  /** `food`: share of a full stomach; `hot`: it also warms from within. */
  eat(food: number, hot = false): void {
    this.fed = Math.min(1, this.fed + food);
    if (hot) this.warmth = Math.max(this.warmth, Math.min(1, this.warmth + 0.4));
  }

  /** A night in a bed: warm and dry, and ready for breakfast. */
  slept(): void { this.warmth = 1; this.wet = 0; this.air = 1; this.fed = Math.max(Math.min(this.fed, 0.5), this.fed - 0.25); }

  /** How much of each is felt, 0..1. */
  get breathless(): number { return Math.max(smooth((BODY.short - this.air) / BODY.short), this.gasp * 0.8); }
  get chilled(): number { return smooth((BODY.chill - this.warmth) / 0.5); }
  get hungry(): number { return smooth((BODY.hungry - this.fed) / BODY.hungry); }

  /** The body itself as a load, together with what the arms carry: it drags at steps, jumps, setting off and stopping (`underLoad`). */
  burden(heft: number): number { return 1 - (1 - heft) * (1 - 0.42 * this.hungry) * (1 - 0.3 * this.chilled) * (1 - 0.55 * this.gasp); }
  /** Share of the pace left on top of that, so that both together never fall below `BODY.least`. */
  pace(heft: number): number {
    const own = (1 - 0.1 * this.hungry) * (1 - 0.2 * this.chilled) * (1 - 0.2 * this.gasp), load = underLoad.pace(this.burden(heft)), free = underLoad.pace(heft);
    return Math.max(BODY.least * free, own * load);
  }
  /** Strokes under water: weaker as the air goes, and in the cold. */
  get stroke(): number { return (1 - 0.45 * this.breathless) * (1 - 0.2 * this.chilled); }
}
