import { beforeEach, describe, expect, it } from 'vitest';
import { qualityFor, quickest } from '@features/environment/logic/pickQuality';
import { migrateSettings as migrate, useSettingsStore } from '@/state/SettingsStore';

const settings = () => useSettingsStore.getState();

describe('the quality a computer gets on its first start', () => {
  beforeEach(() => { useSettingsStore.setState({ qualityBy: 'default' }); settings().applyPreset('medium'); useSettingsStore.setState({ qualityPreset: 'medium' }); });

  it('leaves Medium only when the answer is clear, and never goes to Ultra', () => {
    expect(qualityFor({ all: 5, processor: 3 })).toBe('high');
    expect(qualityFor({ all: 24, processor: 10 })).toBe('medium');
    // Slow, but not once the sharpness has given way.
    expect(qualityFor({ all: 55, processor: 10 })).toBe('medium');
    expect(qualityFor({ all: 90, processor: 12 })).toBe('low');
    // Lower sharpness does nothing for a slow processor.
    expect(qualityFor({ all: 45, processor: 40 })).toBe('low');
    expect(qualityFor(quickest([]))).toBe('medium');
  });

  it('one quick burst is enough: a busy computer is not taken for a slow one', () => {
    expect(qualityFor(quickest([{ all: 120, processor: 50 }, { all: 22, processor: 9 }, { all: 95, processor: 40 }]))).toBe('medium');
  });

  it('the first burst after loading does not decide it (measured: the quickest whole had the slowest processor)', () => {
    expect(qualityFor(quickest([{ all: 42.5, processor: 25.5 }, { all: 51.1, processor: 28.3 }, { all: 44.5, processor: 17 }, { all: 50.5, processor: 12.6 }]))).toBe('medium');
  });

  it('is applied once, with its look', () => {
    settings().pickQuality('low');
    expect(settings()).toMatchObject({ qualityPreset: 'low', shadows: false, qualityBy: 'game' });
    settings().pickQuality('high');
    expect(settings().qualityPreset).toBe('low');
  });

  it('never touches what the player chose', () => {
    for (const choose of [() => settings().setQualityPreset('medium'), () => settings().setShadows(true), () => settings().setViewDistance(0.8)]) {
      useSettingsStore.setState({ qualityBy: 'default' });
      choose();
      const before = settings().qualityPreset;
      settings().pickQuality('low');
      expect(settings().qualityPreset).toBe(before);
    }
  });

  it('settings from before: a changed quality counts as chosen, plain Medium does not', () => {
    expect(migrate({ qualityPreset: 'high', shadows: true }, 2)).toMatchObject({ qualityBy: 'player', qualityPreset: 'high' });
    expect(migrate({ qualityPreset: 'custom', shadows: false }, 2)).toMatchObject({ qualityBy: 'player', shadows: false });
    expect(migrate({ qualityPreset: 'medium' }, 2)).toMatchObject({ qualityBy: 'default' });
    expect(migrate({ qualityPreset: 'medium', resolutionScale: 0.75 }, 2)).toMatchObject({ qualityBy: 'player', resolutionScale: 0.75 });
  });
});

describe('light that bounces', () => {
  it('comes to old settings wherever there is a sun with shadows, and never undoes a choice', () => {
    expect(migrate({ qualityPreset: 'high', qualityBy: 'player', shadows: true }, 3)).toMatchObject({ bounce: true, qualityBy: 'player', qualityPreset: 'high' });
    expect(migrate({ qualityPreset: 'low', shadows: false }, 3).bounce).toBe(false);
    expect(migrate({ qualityPreset: 'custom', shadows: true, bounce: false }, 3).bounce).toBe(false);
  });
  it('is off on the lowest preset', () => {
    settings().applyPreset('low'); expect(settings().bounce).toBe(false);
    settings().applyPreset('medium'); expect(settings().bounce).toBe(true);
  });
});

describe('settings older than version 2', () => {
  it('a sharpness the player chose counts as their choice', () => {
    expect(migrate({ qualityPreset: 'medium', resolutionScale: 0.75 }, 1).qualityBy).toBe('player');
    expect(migrate({ qualityPreset: 'medium', resolutionScale: 1 }, 1).qualityBy).toBe('default');
    expect(migrate({ qualityPreset: 'medium' }, 0).resolutionScale).toBe(1);
  });
});
