import React, { useEffect, useState } from 'react';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { useSettingsStore } from '@/state/SettingsStore';
import { SLEEP } from './night';
import { useSleepStore } from './sleep';

/** One's own eyelids, closing over the picture when falling asleep. */
export const EyeLids: React.FC = () => {
  const shut = useSleepStore((s) => s.shut);
  const asleep = useSleepStore((s) => s.bed !== null);
  const byMouse = useSettingsStore((s) => s.inputMode === 'mouse');
  const [captured, setCaptured] = useState(true);
  useEffect(() => {
    const look = () => setCaptured(isPointerCaptured());
    look();
    document.addEventListener('pointerlockchange', look);
    return () => document.removeEventListener('pointerlockchange', look);
  }, [asleep]);
  if (!asleep) return null;
  const lid = (upper: boolean): React.CSSProperties => ({
    position: 'absolute', left: '-15%', right: '-15%', height: '72%', [upper ? 'top' : 'bottom']: 0,
    background: '#040302', boxShadow: '0 0 9vh 6vh #040302',
    borderRadius: upper ? '0 0 50% 50% / 0 0 34% 34%' : '50% 50% 0 0 / 34% 34% 0 0',
    transform: `translateY(${shut ? 0 : upper ? -135 : 135}%)`,
    transition: `transform ${SLEEP.dark - SLEEP.shut - 0.1}s cubic-bezier(.6,0,.35,1)`,
  });
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: byMouse && !captured ? 39 : 58 /* under the pause plank */ }} data-asleep={shut}>
      <div style={lid(true)} />
      <div style={lid(false)} />
    </div>
  );
};
