import { describe, expect, it } from 'vitest';
import { BODY, Wellbeing, coldAir, type Around } from '@features/body/wellbeing';

const mild: Around = { under: false, inWater: false, temp: 0.05, night: 0, rain: 0, snow: 0, covered: false, underground: 0, fire: 0, torch: false, running: false };
const live = (b: Wellbeing, seconds: number, a: Partial<Around> = {}) => { for (let t = 0; t < seconds; t += 0.1) b.step(0.1, { ...mild, ...a }); return b; };

describe('the body', () => {
  it('has a breath that lasts, runs out, and has to be caught again before the next dive', () => {
    const b = live(new Wellbeing(), BODY.air * 0.55, { under: true, inWater: true });
    expect(b.breathless).toBe(0);
    live(b, BODY.air * 0.35, { under: true, inWater: true });
    expect(b.breathless).toBeGreaterThan(0.4);
    expect(b.spent).toBe(false);
    live(b, BODY.air * 0.2, { under: true, inWater: true });
    expect(b.spent).toBe(true);
    live(b, 0.3);
    expect(b.gasp).toBeGreaterThan(0.7);
    expect(b.spent).toBe(true);
    live(b, 12);
    expect(b.spent).toBe(false);
    expect(b.breathless).toBeLessThan(0.02);
  });

  it('a short dive is no trouble at all', () => {
    const b = live(new Wellbeing(), 15, { under: true, inWater: true });
    live(b, 0.2);
    expect(b.gasp).toBe(0);
  });

  it('is never cold in a mild land by day or on a dry night, but a wet night is', () => {
    expect(live(new Wellbeing(), 1200).chilled).toBe(0);
    expect(live(new Wellbeing(), 1200, { night: 1 }).chilled).toBeLessThan(0.05);
    expect(live(new Wellbeing(), 400, { night: 1, rain: 1 }).chilled).toBeGreaterThan(0.3);
  });

  it('gets cold in the snow within minutes, slower under a roof, and a fire soon mends it', () => {
    const snow = { temp: -0.6, snow: 1 };
    const out = live(new Wellbeing(), 60, snow);
    expect(out.chilled).toBeLessThan(0.1);
    live(out, 240, snow);
    expect(out.chilled).toBeGreaterThan(0.6);
    expect(live(new Wellbeing(), 300, { ...snow, covered: true }).chilled).toBeLessThan(out.chilled - 0.2);
    live(out, 25, { ...snow, fire: 1 });
    expect(out.chilled).toBeLessThan(0.1);
  });

  it('a desert is warm by day, wet or not', () => {
    expect(live(new Wellbeing(), 600, { temp: 0.7, inWater: true }).chilled).toBe(0);
    expect(coldAir({ ...mild, temp: 0.7 })).toBe(0);
    expect(coldAir({ ...mild, temp: -0.6 })).toBeGreaterThan(0.6);
  });

  it('gets hungry after about a day, and eating mends it', () => {
    const b = live(new Wellbeing(), 20 * 60);
    expect(b.hungry).toBe(0);
    live(b, 20 * 60);
    expect(b.hungry).toBeGreaterThan(0.6);
    b.eat(0.6, true);
    expect(b.hungry).toBe(0);
  });

  it('is slowed, never stopped, and a well body is not slowed at all', () => {
    const well = new Wellbeing();
    expect(well.pace(0)).toBe(1);
    expect(well.burden(0.5)).toBeCloseTo(0.5);
    const worst = Object.assign(new Wellbeing(), { warmth: 0, fed: 0, gasp: 1 });
    expect(worst.pace(0)).toBeCloseTo(BODY.least);
    expect(worst.pace(1)).toBeGreaterThan(0.33);
    const hungry = Object.assign(new Wellbeing(), { fed: 0 });
    expect(hungry.pace(0)).toBeLessThan(0.85);
    expect(hungry.pace(0)).toBeGreaterThan(0.7);
  });

  it('a night in a bed warms and dries, and leaves one hungry for breakfast at most', () => {
    const b = Object.assign(new Wellbeing(), { warmth: 0.1, wet: 1, fed: 0.6 });
    b.slept();
    expect([b.chilled, b.wet, b.hungry]).toEqual([0, 0, 0]);
    b.fed = 0.1; b.slept();
    expect(b.fed).toBeCloseTo(0.1);
  });
});
