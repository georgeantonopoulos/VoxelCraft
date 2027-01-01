import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { useSettingsStore } from '@/state/SettingsStore';

/**
 * Caps rendering at MAX_FPS. The Canvas runs with frameloop="never" and this
 * drives it from requestAnimationFrame, skipping frames that come too soon.
 * On 120 Hz displays (ProMotion MacBooks) the game otherwise rendered 120
 * frames a second: twice the GPU work and heat for no visible gain here.
 * While paused it idles at PAUSED_FPS (the world only shows behind the veil).
 */
const MAX_FPS = 60;
/** While paused (mouse free in mouse mode, or Settings open) the world only idles behind the veil. */
const PAUSED_FPS = 20;

/** Is the game holding its own pace down? Then its frame rate says nothing about the computer. */
export const isIdling = (): boolean => {
  const st = useSettingsStore.getState();
  return st.isSettingsOpen || (st.inputMode === 'mouse' && !isPointerCaptured());
};

/** A film (scripts/film.mjs) steps the clock itself, by less than a frame in slow motion: every step is drawn. */
const isFilmed = (): boolean => '__film' in window;

export const FrameLimiter: React.FC = () => {
  const advance = useThree((s) => s.advance);
  const clock = useThree((s) => s.clock);
  useEffect(() => {
    const minGap = 1000 / MAX_FPS - 1.5; // tolerance so a 60 Hz display never drops frames
    const pausedGap = 1000 / PAUSED_FPS - 1.5;
    let last = -Infinity;
    let id = 0;
    // advance() takes SECONDS on the scene clock (frameloop "never": delta =
    // timestamp - clock.elapsedTime). Passing rAF milliseconds ran the whole
    // world 1000x fast. Always on from where the clock is now: a measurement that
    // stepped it itself had left it ahead, time ran backwards, and an owl flew out of the world.
    const tick = (t: number) => {
      id = requestAnimationFrame(tick);
      if (!isFilmed() && t - last < (isIdling() ? pausedGap : minGap)) return;
      const passed = last < 0 ? 0 : Math.max(0, t - last) / 1000; // a check may set the page's own clock back
      last = t;
      advance(clock.elapsedTime + passed);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [advance, clock]);
  return null;
};
