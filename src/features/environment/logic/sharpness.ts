/**
 * How sharp the picture is drawn, as a share of the resolution the player chose:
 * pixels are given up while the computer is too slow and that makes it quicker, and taken back as soon as it keeps up.
 * Where the processor is what is slow, fewer pixels gain nothing: a player sat at 40 frames and half the sharpness for 80 minutes.
 * Pure rules; `AdaptiveResolution.tsx` feeds it one frame at a time.
 */
export const SHARPNESS = {
  /** Frames a second below which the picture gets smaller. */
  slow: 50,
  /** Frames a second at which it grows again. */
  quick: 58,
  /** One measurement (s). */
  window: 1.25,
  /** Good measurements before a step up: few on the way back from a passing stall, many to retry a size that was too slow twice. */
  back: 1,
  retry: 12,
  /** Smallest share of the chosen resolution. */
  least: 0.55,
  /** Not measured: the first seconds of play, the first moment after a rest, and after a change of size (the buffers are made anew). */
  start: 3,
  settle: 1,
  change: 0.2,
  /**
   * Whether fewer pixels help is found out by going back to the larger size for one measurement: right next to
   * each other, so that a wood walked into or a stall that passes does not decide it. Tried after so many steps
   * down, or after so many measurements at one smaller size; the smaller one must be this much quicker.
   */
  steps: 2,
  still: 8,
  gain: 1.07,
  /** So much larger when it is tried after a while. */
  stride: 0.25,
  /** An answer holds for so long (s), twice as long each time it is the same again, up to `longest`. */
  trust: 20,
  longest: 320,
  /** Where fewer pixels were no help: at this share of that pace it is worth another try before the time is up. */
  worse: 0.85,
} as const;

export class Sharpness {
  factor = 1;
  private time = 0;
  private frames = 0;
  private healthy = 0;
  private wait: number = SHARPNESS.start;
  private slowAt = 2;
  private slowTwice = false;
  /** Steps down since it was last known whether they help, and the size before the first. */
  private steps = 0;
  private before = 1;
  /** Measurements since the size last changed. */
  private still = 0;
  /** Drawn larger for one measurement, to see whether that is slower: the smaller size and its pace. */
  private test: { small: number; fps: number } | null = null;
  /** Fewer pixels helped, or did not, at this pace; believed for `left` more seconds. */
  private known = { helps: false, fps: 0, left: 0, span: 0 };

  /**
   * One frame that took `delta` seconds; returns the share to draw at.
   * `resting`: the game holds its own pace down (paused) or is not shown. That pace says
   * nothing about the computer: taken for slowness, it left the picture blurred for a
   * minute after the player had looked at another tab.
   */
  frame(delta: number, resting: boolean): number {
    if (resting || delta > 0.25) {
      this.time = this.frames = 0;
      this.wait = Math.max(this.wait, SHARPNESS.settle);
      return this.factor;
    }
    if (this.wait > 0) { this.wait -= delta; return this.factor; }
    this.time += delta;
    this.frames++;
    if (this.time < SHARPNESS.window) return this.factor;
    const fps = this.frames / this.time;
    this.known.left -= this.time;
    this.time = this.frames = 0;
    this.still++;

    if (this.test) {
      const { small, fps: smaller } = this.test, helps = fps * SHARPNESS.gain < smaller;
      this.test = null;
      this.learn(helps, fps);
      if (helps) return this.to(small);
      // Sharper costs nothing: further up, if there is any.
      if (this.factor < 1 && fps < SHARPNESS.quick) return this.tryLarger(this.factor + SHARPNESS.stride, fps);
    } else if (fps < SHARPNESS.quick && this.factor < 1 && this.known.left <= 0 && (this.steps >= SHARPNESS.steps || this.still >= SHARPNESS.still)) {
      return this.tryLarger(this.steps ? this.before : this.factor + SHARPNESS.stride, fps);
    }

    if (fps < SHARPNESS.slow) {
      this.healthy = 0;
      if (!this.known.helps && this.known.left > 0 && fps > this.known.fps * SHARPNESS.worse) return this.factor;
      // At the smallest size there is nothing left to learn: a stall that lasts must not count as "too slow twice".
      if (this.factor > SHARPNESS.least) {
        if (this.steps++ === 0) this.before = this.factor;
        this.slowTwice = Math.abs(this.slowAt - this.factor) < 0.06;
        this.slowAt = this.factor;
        this.to(Math.max(SHARPNESS.least, this.factor - (fps < 35 ? 0.15 : 0.08))); // harder when far below
      }
    } else if (fps >= SHARPNESS.quick) {
      this.healthy++;
      this.steps = 0;
      const up = Math.min(1, this.factor + 0.1);
      if (this.healthy >= (this.slowTwice && up > this.slowAt - 0.06 ? SHARPNESS.retry : SHARPNESS.back)) {
        this.to(up);
        this.healthy = 0;
      }
    } else this.healthy = 0;
    return this.factor;
  }

  private to(factor: number): number {
    if (factor !== this.factor) { this.still = 0; this.wait = SHARPNESS.change; }
    return this.factor = factor;
  }

  private tryLarger(factor: number, fps: number): number {
    this.test = { small: this.factor, fps };
    return this.to(Math.min(1, factor));
  }

  private learn(helps: boolean, fps: number): void {
    const span = helps === this.known.helps && this.known.span ? Math.min(SHARPNESS.longest, this.known.span * 2) : SHARPNESS.trust;
    this.known = { helps, fps, left: span, span };
    this.steps = 0;
  }
}
