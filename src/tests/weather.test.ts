import { describe, it, expect } from 'vitest';
import { DOUSING_RAIN, WEATHER_PHASES, showerStrength } from '@/state/WeatherStore';

describe('weather', () => {
  it('rains seldom, and mostly lightly', () => {
    const mean = ([a, b]: [number, number]) => (a + b) / 2;
    const cycle = Object.values(WEATHER_PHASES).reduce((sum, p) => sum + mean(p), 0);
    expect(mean(WEATHER_PHASES.rain) / cycle).toBeLessThan(0.07);
    const rolls = Array.from({ length: 1000 }, (_, i) => showerStrength((i + 0.5) / 1000));
    expect(rolls.filter((r) => r < DOUSING_RAIN).length).toBe(750);
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...rolls)).toBe(1);
  });
});
