import { describe, it, expect } from 'vitest';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { paceOf, snowShare } from '@features/environment/logic/snowfall';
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

  it('snows where snow lies and rains where grass grows', () => {
    for (let temp = -1; temp <= 1; temp += 0.05) if (['SNOW', 'ICE_SPIKES'].includes(BiomeManager.getBiomeFromClimate(temp, 0.6)) || BiomeManager.getBiomeFromClimate(temp, 0) === 'SNOW') expect(snowShare(temp)).toBe(1);
    expect(snowShare(-0.25)).toBe(0);
    expect(snowShare(0.6)).toBe(0);
    expect(snowShare(-0.37)).toBeGreaterThan(0.3);
    expect(snowShare(-0.37)).toBeLessThan(0.7);
    expect(paceOf('clear', 0)).toBe(1);
    expect(paceOf('clear', 1)).toBeGreaterThan(2);
    expect(paceOf('rain', 1)).toBeLessThan(0.5);
  });
});
