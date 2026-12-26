import { describe, it, expect } from 'vitest';
import { createWheelStepper } from '@features/interaction/logic/wheelStepper';

/** Feeds events `every` ms apart; returns the sum of steps and when they came. */
const feed = (s: ReturnType<typeof createWheelStepper>, deltas: number[], every: number, from = 0, extra: { deltaMode?: number; calm?: boolean; sideways?: boolean } = {}) => {
  let sum = 0;
  const at: number[] = [];
  deltas.forEach((d, i) => {
    const e = extra.sideways ? { deltaX: d, deltaY: 0 } : { deltaX: 0, deltaY: d, deltaMode: extra.deltaMode };
    const step = s.push(e, from + i * every, extra.calm);
    if (step) { sum += step; at.push(from + i * every); }
  });
  return { sum, at };
};
const times = (n: number, v: number) => Array.from({ length: n }, () => v);
/** Fingers speed up, leave, and the page glides on. */
const flick = (top: number, n = 60) => [1, 3, 8, top * 0.5, top * 0.8, top, ...Array.from({ length: n }, (_, i) => Math.max(1, Math.round(top * 0.95 ** (i + 1))))];

describe('a mouse wheel', () => {
  const MAC = 4.000244140625;
  it('steps once for every click, at once, slow or fast', () => {
    for (const click of [MAC, 100, 120, -100]) for (const every of [30, 60, 140, 600]) {
      const { sum, at } = feed(createWheelStepper(), times(6, click), every);
      expect([click, every, sum]).toEqual([click, every, 6 * Math.sign(click)]);
      expect(at[0]).toBe(0);
    }
  });
  it('a hard spin on a Mac, where clicks scroll ever farther, is still one step a click', () => {
    expect(feed(createWheelStepper(), [1, 3, 7, 12, 20].map((n) => n * MAC), 40).sum).toBe(5);
  });
  it('steps in browsers that count lines', () => {
    expect(feed(createWheelStepper(), times(4, 3), 50, 0, { deltaMode: 1 }).sum).toBe(4);
  });
  it('steps on a mouse nobody has heard of, too', () => {
    expect(feed(createWheelStepper(), times(5, 17.3), 200).sum).toBe(5);
    expect(feed(createWheelStepper(), times(5, 4), 200).sum).toBe(5);
  });
  it('steps for every click on a zoomed page', () => {
    for (const px of [80, 90.9, 57]) {
      const s = createWheelStepper();
      let steps = 0;
      for (let i = 0; i < 8; i++) steps += s.push({ deltaY: px, wheelDeltaY: -120 }, i * 60);
      expect(steps).toBe(8);
    }
  });
  it('asks how it is counted before how far, or Firefox answers in px', () => {
    const asked: string[] = [];
    createWheelStepper().push(new Proxy({ deltaY: 3, deltaMode: 1 }, { get: (o, k) => { asked.push(String(k)); return Reflect.get(o, k); } }), 0);
    expect(asked[0]).toBe('deltaMode');
  });
  it('turns back at once', () => {
    const s = createWheelStepper();
    expect(feed(s, [100, 100, -100], 50).sum).toBe(1);
  });
});

describe('a trackpad', () => {
  it('holds under a busy browser: events late, early and melted together', () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const busy = (deltas: number[], every: number) => {
      const s = createWheelStepper();
      let steps = 0, kept = 0;
      deltas.forEach((d, i) => {
        kept += d;
        if (chance() < 0.3) return; // comes with the next one
        steps += s.push({ deltaY: kept }, i * every + chance() * every * 0.6);
        kept = 0;
      });
      return steps;
    };
    const flicks: number[] = [], drags: number[] = [];
    for (let i = 0; i < 200; i++) {
      flicks.push(busy(flick(20 + chance() * 100), i % 2 ? 8 : 16));
      drags.push(busy(Array.from({ length: 90 }, () => 9 + Math.round(chance() * 8)), 16));
    }
    expect(flicks.filter((n) => n === 1).length).toBeGreaterThanOrEqual(190);
    expect(Math.max(...flicks)).toBeLessThanOrEqual(2);
    expect(drags.sort((a, b) => a - b)[100]).toBeGreaterThanOrEqual(8);
  });
  it('a flick is one step, early, and its glide none', () => {
    for (const top of [12, 25, 50, 90, 160]) for (const every of [8, 16]) {
      const { sum, at } = feed(createWheelStepper(), flick(top), every);
      expect([top, every, sum]).toEqual([top, every, 1]);
      expect(at[0]).toBeLessThanOrEqual(5 * every);
    }
  });
  it('a glide that passes just 100 px is no click', () => {
    expect(feed(createWheelStepper(), [2, 9, 60, 120, 120, 115, 109, 104, 100, 100, 95, 90, 86, 81, 77, 73], 16).sum).toBe(1);
  });
  it('flick after flick is step after step, also while the last one glides', () => {
    const s = createWheelStepper();
    let sum = 0;
    for (let i = 0; i < 5; i++) sum += feed(s, flick(50, 20), 16, i * 26 * 16).sum;
    expect(sum).toBe(5);
  });
  it('fingers that keep moving go on stepping, evenly', () => {
    const { sum, at } = feed(createWheelStepper(), Array.from({ length: 90 }, (_, i) => 11 + (i % 4)), 16); // 1.4 s
    expect(sum).toBeGreaterThanOrEqual(7);
    expect(sum).toBeLessThanOrEqual(13);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(110);
  });
  it('resting fingers do nothing', () => {
    expect(feed(createWheelStepper(), [1, 1, 2, 1, 1], 16).sum).toBe(0);
  });
  it('a swipe along the bar works as well', () => {
    expect(feed(createWheelStepper(), flick(40), 16, 0, { sideways: true }).sum).toBe(1);
    expect(feed(createWheelStepper(), flick(40).map((d) => -d), 16, 0, { sideways: true }).sum).toBe(-1);
  });
  it('turning a carried log keeps its steps far apart', () => {
    const { at } = feed(createWheelStepper(), times(120, 14), 16, 0, { calm: true });
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(420);
  });
});
