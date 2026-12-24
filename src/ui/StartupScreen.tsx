import React, { useEffect, useRef, useState } from 'react';
import logo from '@assets/ui/logo.webp';
import { FireflyField } from '@ui/grove/GroveOrnaments';
import { Sign } from '@ui/grove/Carved';
import { useSettingsStore } from '@/state/SettingsStore';

interface StartupScreenProps {
  onEnter: () => void;
  loaded: boolean;
}

const TIPS: React.ReactNode[] = [
  <>Look at a stick, a stone or a plant and press <span className="grove-key">Q</span> to take it.</>,
  <>Lumina plants glow in the dark. Carry some with you into caves.</>,
  <>With a stick in hand, press <span className="grove-key">C</span> to bind something to it.</>,
  <>The light on the line at the top shows where the nearest hollow oak sleeps.</>,
  <>Tap <span className="grove-key">Space</span> twice to fly, and <span className="grove-key">Shift</span> to come down.</>,
  <>Nights are dark. A torch or a fire keeps them away.</>,
  <>Rain puts out a fire under open sky. A roof keeps it burning.</>,
];

const FADE_MS = 550;

/**
 * While the first land grows. The flight over it goes on behind, so the
 * middle of the frame stays open.
 */
export const StartupScreen: React.FC<StartupScreenProps> = ({ onEnter, loaded }) => {
  const [tip, setTip] = useState(() => Math.floor(Math.random() * TIPS.length));
  const [leaving, setLeaving] = useState(false);
  const step = useRef<HTMLDivElement>(null);
  const touch = useSettingsStore((s) => s.inputMode) === 'touch';

  useEffect(() => {
    const id = window.setInterval(() => setTip((t) => (t + 1) % TIPS.length), 6500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(onEnter, FADE_MS);
    return () => window.clearTimeout(id);
  }, [leaving, onEnter]);

  // Enter or Space step in as soon as the board can be pressed.
  useEffect(() => { if (loaded) step.current?.querySelector('button')?.focus(); }, [loaded]);

  return (
    <div className="menu-arrive" data-loaded={loaded} style={{ opacity: leaving ? 0 : 1, transitionDuration: `${FADE_MS}ms` }}>
      <div className="menu-arrive-veil" />
      <FireflyField count={24} />
      <img className="menu-arrive-logo" src={logo} alt="Grove" draggable={false} />
      <div className="menu-arrive-foot" ref={step}>
        {!touch && <p key={tip} className="grove-fade-in">{TIPS[tip]}</p>}
        <Sign disabled={!loaded} data-ready={loaded || undefined} onClick={() => setLeaving(true)}>{loaded ? 'Step in' : 'Growing'}</Sign>
      </div>
    </div>
  );
};
