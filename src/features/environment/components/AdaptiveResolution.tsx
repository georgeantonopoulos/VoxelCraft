import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { isIdling } from '@core/graphics/FrameLimiter';
import { isAsleep } from '@features/rest/sleep';
import { Sharpness } from '../logic/sharpness';

export interface AdaptiveResolutionProps {
  /** User-selected DPR (Settings → Resolution). Acts as the ceiling. */
  baseDpr: number;
  enabled: boolean;
}

const tell = (factor: number) => { (window as unknown as { __vcDynamicResolution?: number }).__vcDynamicResolution = factor; };

/** Trades pixels for frames on busy scenes and takes them back once there is headroom (`logic/sharpness.ts`). */
export const AdaptiveResolution: React.FC<AdaptiveResolutionProps> = ({ baseDpr, enabled }) => {
  const setDpr = useThree((s) => s.setDpr);
  const rules = useRef(new Sharpness());

  // Start afresh whenever the ceiling changes or the feature toggles.
  useEffect(() => {
    rules.current = new Sharpness();
    setDpr(baseDpr);
    tell(1);
  }, [baseDpr, enabled, setDpr]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const before = rules.current.factor;
    const factor = rules.current.frame(delta, document.hidden || isIdling() || isAsleep());
    if (factor === before) return;
    setDpr(baseDpr * factor);
    tell(factor);
  });

  return null;
};
