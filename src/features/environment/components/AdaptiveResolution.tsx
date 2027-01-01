import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { isIdling } from '@core/graphics/FrameLimiter';
import { drawn } from '@core/render/drawn';
import { isAsleep } from '@features/rest/sleep';
import { Sharpness } from '../logic/sharpness';

export interface AdaptiveResolutionProps {
  /** What the player chose (Settings, Sharpness): the size of the picture. It stays. */
  baseDpr: number;
  enabled: boolean;
}

const draw = (share: number) => { drawn.share = (window as unknown as { __vcDynamicResolution?: number }).__vcDynamicResolution = share; };

/**
 * Trades pixels for frames on busy scenes and takes them back once there is headroom (`logic/sharpness.ts`).
 * Only the scene is drawn smaller; the picture is still built up at the size the player chose (`core/render/drawn.ts`).
 */
export const AdaptiveResolution: React.FC<AdaptiveResolutionProps> = ({ baseDpr, enabled }) => {
  const rules = useRef(new Sharpness());

  // Start afresh whenever the ceiling changes or the feature toggles.
  useEffect(() => {
    rules.current = new Sharpness();
    draw(1);
    return () => draw(1);
  }, [baseDpr, enabled]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const before = rules.current.factor;
    const factor = rules.current.frame(delta, document.hidden || isIdling() || isAsleep());
    if (factor !== before) draw(factor);
  });

  return null;
};
