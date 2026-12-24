import type { QualityPreset } from '@/state/SettingsStore';

/** What one frame at Medium takes (ms): all of it, and the processor's share. */
export interface FrameTime { all: number; processor: number }

/** Up to here there is room for High, which costs up to a third more, and for a cool laptop. */
export const FAST_MS = 11;
/** A frame that takes this long even with the sharpness turned all the way down (about 30 a second). */
export const SLOW_MS = 30;
/** What is left of the graphics chip's work at the lowest sharpness (`AdaptiveResolution`: 0.55 a side, and some that does not shrink). */
const BLUNT = 0.35;

/**
 * Which look a computer gets on its first start. Sharpness already gives way
 * when frames are slow, so Low, which takes the shadows away, is only for
 * computers that would still be slow then. Ultra is never chosen for anyone.
 */
export const qualityFor = ({ all, processor }: FrameTime): Exclude<QualityPreset, 'custom' | 'ultra'> => {
  if (!Number.isFinite(all) || all <= 0) return 'medium';
  if (all <= FAST_MS) return 'high';
  return processor + (all - processor) * BLUNT >= SLOW_MS ? 'low' : 'medium';
};

/**
 * The quickest of each counts, since anything else running on the computer only ever adds.
 * Each by itself: the first burst after loading takes the processor two or three times as long.
 */
export const quickest = (bursts: readonly FrameTime[]): FrameTime =>
  ({
  all: Math.min(...bursts.map((b) => b.all)),
  processor: Math.min(...bursts.map((b) => b.processor)),
});
