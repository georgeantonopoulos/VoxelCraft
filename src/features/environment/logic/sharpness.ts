/**
 * How sharp the picture is drawn, as a share of the resolution the player chose:
 * pixels are given up while the computer is too slow, and taken back as soon as it keeps up.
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
  /** Not measured: the first seconds of play, and the first moment after a rest. */
  start: 3,
  settle: 1,
} as const;

export class Sharpness {
  factor = 1;
  private time = 0;
  private frames = 0;
  private healthy = 0;
  private wait: number = SHARPNESS.start;
  private slowAt = 2;
  private slowTwice = false;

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
    this.time = this.frames = 0;

    if (fps < SHARPNESS.slow) {
      this.healthy = 0;
      // At the smallest size there is nothing left to learn: a stall that lasts must not count as "too slow twice".
      if (this.factor > SHARPNESS.least) {
        this.slowTwice = Math.abs(this.slowAt - this.factor) < 0.06;
        this.slowAt = this.factor;
        this.factor = Math.max(SHARPNESS.least, this.factor - (fps < 35 ? 0.15 : 0.08)); // harder when far below
      }
    } else if (fps >= SHARPNESS.quick) {
      this.healthy++;
      const up = Math.min(1, this.factor + 0.1);
      if (this.healthy >= (this.slowTwice && up > this.slowAt - 0.06 ? SHARPNESS.retry : SHARPNESS.back)) {
        this.factor = up;
        this.healthy = 0;
      }
    } else this.healthy = 0;
    return this.factor;
  }
}
