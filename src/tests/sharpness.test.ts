import { describe, expect, it } from 'vitest';
import { SHARPNESS, Sharpness } from '@/features/environment/logic/sharpness';

const run = (s: Sharpness, seconds: number, fps: number | ((factor: number) => number), resting = false) => {
  for (let t = 0; t < seconds;) {
    const d = 1 / (typeof fps === 'number' ? fps : fps(s.factor));
    s.frame(d, resting);
    t += d;
  }
  return s.factor;
};

describe('how sharp the picture is drawn', () => {
  it('stays whole through a pause or another tab, however long', () => {
    const s = new Sharpness();
    run(s, 10, 60);
    expect(run(s, 120, 20, true)).toBe(1);
    s.frame(300, false); // the first frame after a hidden tab
    expect(run(s, 0.9, 25)).toBe(1); // catching up
    expect(run(s, 10, 60)).toBe(1);
  });

  it('gives up pixels when play is slow, down to a floor', () => {
    const s = new Sharpness();
    expect(run(s, 6, 40)).toBeLessThan(1);
    // Every pixel less makes it quicker, but never quick enough.
    expect(run(new Sharpness(), 60, (f) => 12 / (f * f))).toBe(SHARPNESS.least);
  });

  it('stays sharp where fewer pixels gain nothing', () => {
    const s = new Sharpness();
    let blurred = 0;
    for (let i = 0; i < 40 * 600; i++) if (s.frame(1 / (39 + (i % 200 < 100 ? 1.5 : 0)), false) < 1) blurred++;
    expect(blurred / (40 * 600)).toBeLessThan(0.06);
  });

  /** Seconds a frame takes: the slower of what the processor and the pixels need. */
  const play = (s: Sharpness, seconds: number, need: (t: number) => { cpu?: number; pixels: number }) => {
    let frames = 0, sum = 0;
    for (let t = 0; t < seconds;) {
      const { cpu = 1 / 60, pixels } = need(t), d = Math.max(1 / 60, cpu, pixels * s.factor * s.factor);
      s.frame(d, false);
      sum += s.factor * d; t += d; frames++;
    }
    return { fps: frames / seconds, sharp: sum / seconds };
  };

  it('is not misled by a place that gets heavier while it looks', () => {
    for (const ramp of [0.01, 3, 5, 9]) for (const heavy of [0.026, 0.032, 0.047]) for (let phase = 0; phase < 1.4; phase += 0.1) {
      const s = new Sharpness();
      play(s, 20 + phase, () => ({ pixels: 0.012 }));
      play(s, ramp, (t) => ({ pixels: 0.012 + (heavy - 0.012) * t / ramp }));
      play(s, 12, () => ({ pixels: heavy }));
      expect(play(s, 45, () => ({ pixels: heavy })).fps, `${ramp} s to ${heavy}, ${phase}`).toBeGreaterThan(48);
    }
  });

  it('comes back from a slow start where only the processor is slow', () => {
    for (const fps of [40, 45, 53]) {
      const s = new Sharpness();
      play(s, 9, (t) => ({ cpu: 1 / (16 + (fps - 16) * t / 9), pixels: 0.01 }));
      play(s, 40, () => ({ cpu: 1 / fps, pixels: 0.01 }));
      expect(play(s, 600, () => ({ cpu: 1 / fps, pixels: 0.01 })).sharp, `${fps}`).toBeGreaterThan(0.97);
    }
  });

  it('gives up pixels after all when it gets much slower', () => {
    const s = new Sharpness();
    run(s, 12, 40);
    expect(run(s, 1.3, 40)).toBe(1);
    expect(run(s, 8, (f) => 22 / f)).toBeLessThan(0.9);
  });

  it('is whole again within seconds of a long stall', () => {
    const s = new Sharpness();
    run(s, 60, (f) => 12 / (f * f));
    expect(run(s, 8, 60)).toBe(1);
  });

  it('does not keep going back to a size that is too slow', () => {
    const s = new Sharpness();
    let changes = 0, last = 1;
    run(s, 30, (f) => (f > 0.8 ? 45 : 60));
    for (let i = 0; i < 60 * 60; i++) {
      const f = s.frame(1 / (last > 0.8 ? 45 : 60), false);
      if (f !== last) { changes++; last = f; }
    }
    expect(changes).toBeLessThan(14);
  });
});
