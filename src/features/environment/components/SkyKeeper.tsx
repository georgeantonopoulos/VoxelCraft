import { useEffect, useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { bindSky, recallSky } from '@/state/skyPersistence';

/** A land goes on at the hour it was left: its sky is set before the first picture and written down while playing. */
export const SkyKeeper: React.FC<{ type: string; seed: number; playing: boolean; speed: number }> = ({ type, seed, playing, speed }) => {
  const clock = useThree((s) => s.clock);
  useLayoutEffect(() => { recallSky(type, seed, clock.elapsedTime, speed); }, [clock, type, seed, speed]);
  useEffect(() => (playing && speed > 0 ? bindSky(type, seed, () => clock.elapsedTime, speed) : undefined), [clock, type, seed, playing, speed]);
  return null;
};
