import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateOrbitAngle, skyClock } from '@core/graphics/celestial';
import { bindSky, recallSky, skyKey } from '@/state/skyPersistence';

const SPEED = 0.004;
const angle = (now: number) => calculateOrbitAngle(now + skyClock.ahead, SPEED);

describe('the hour of a land', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('window', Object.assign(new EventTarget(), {
      localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
      setInterval: () => 0, clearInterval: () => undefined,
    }));
  });
  afterEach(() => { skyClock.ahead = 0; vi.unstubAllGlobals(); });

  it('goes on where it was left, whatever the new clock says', () => {
    recallSky('DEFAULT', 1, 3, SPEED);
    const leave = bindSky('DEFAULT', 1, () => 900, SPEED);
    skyClock.ahead += 400; // a night slept through
    const left = angle(900);
    leave();
    recallSky('DEFAULT', 1, 7, SPEED);
    expect(angle(7)).toBeCloseTo(left, 3);
  });

  it('a new land begins in its first morning, whatever happened in the last one', () => {
    skyClock.ahead = 5000;
    recallSky('DEFAULT', 2, 120, SPEED);
    expect(angle(120)).toBeCloseTo(calculateOrbitAngle(0, SPEED), 6);
  });

  it('a spoilt save is a first morning too', () => {
    kept.set(skyKey('DEFAULT', 3), '{broken');
    recallSky('DEFAULT', 3, 0, SPEED);
    expect(angle(0)).toBeCloseTo(calculateOrbitAngle(0, SPEED), 6);
  });
});
