import React from 'react';
import { SLEEP } from './night';
import { useSleepStore } from './sleep';

/** One's own eyelids, closing over the picture when falling asleep. */
export const EyeLids: React.FC = () => {
  const shut = useSleepStore((s) => s.shut);
  const asleep = useSleepStore((s) => s.bed !== null);
  if (!asleep) return null;
  const lid = (upper: boolean): React.CSSProperties => ({
    position: 'absolute', left: '-15%', right: '-15%', height: '72%', [upper ? 'top' : 'bottom']: 0,
    background: '#040302', boxShadow: '0 0 9vh 6vh #040302',
    borderRadius: upper ? '0 0 50% 50% / 0 0 34% 34%' : '50% 50% 0 0 / 34% 34% 0 0',
    transform: `translateY(${shut ? 0 : upper ? -135 : 135}%)`,
    transition: `transform ${SLEEP.dark - SLEEP.shut - 0.1}s cubic-bezier(.6,0,.35,1)`,
  });
  return (
    <div className="pointer-events-none absolute inset-0 z-[58] overflow-hidden" data-asleep={shut}>
      <div style={lid(true)} />
      <div style={lid(false)} />
    </div>
  );
};
