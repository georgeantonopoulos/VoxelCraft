import React, { useEffect, useRef, useState } from 'react';
import plank from '@assets/ui/plank.webp';
import { useSettingsStore } from '@/state/SettingsStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { useCarpentryStore } from '@/state/CarpentryStore';
import { useSketchbookStore } from '@/state/SketchbookStore';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { knock, menuKeys } from '@ui/grove/Carved';

/**
 * Shown whenever the mouse is free in mouse mode (after Esc). Clicking anywhere
 * on it takes the mouse again: drei's PointerLockControls listens for clicks on
 * the document. Entries that open something stop the click from reaching it.
 */
export const PauseVeil: React.FC<{ onLeave?: () => void }> = ({ onLeave }) => {
  const [locked, setLocked] = useState(() => isPointerCaptured());
  // Stepping in was a click: it takes the mouse too, so that no second screen asks for one.
  const [arriving, setArriving] = useState(true);
  const list = useRef<HTMLElement>(null);
  const settingsOpen = useSettingsStore((s) => s.isSettingsOpen);
  const toggleSettings = useSettingsStore((s) => s.toggleSettings);
  const craftingOpen = useCraftingStore((s) => s.isOpen);
  const carpentryOpen = useCarpentryStore((s) => s.benchId !== null);
  const sketchbookOpen = useSketchbookStore((s) => s.open);

  useEffect(() => {
    const onChange = () => { setLocked(isPointerCaptured()); setArriving(false); };
    document.addEventListener('pointerlockchange', onChange);
    const take = window.setTimeout(() => { if (!isPointerCaptured() && !useSettingsStore.getState().isSettingsOpen && navigator.userActivation?.isActive !== false) document.body.click(); }, 60);
    const give = window.setTimeout(() => setArriving(false), 900);
    return () => { document.removeEventListener('pointerlockchange', onChange); window.clearTimeout(take); window.clearTimeout(give); };
  }, []);

  const shown = !(locked || arriving || craftingOpen || carpentryOpen || sketchbookOpen);
  useEffect(() => { if (shown) list.current?.querySelector('button')?.focus({ preventScroll: true }); }, [shown]);
  if (!shown) return null;

  const resume = () => { if (settingsOpen) toggleSettings(); };
  const open = (what: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); knock(); what(); };
  const book = (page?: 'verses' | 'notes' | 'map') => open(() => { if (settingsOpen) toggleSettings(); useSketchbookStore.getState().setOpen(true, page); });

  return (
    <div className="pause-veil" onClick={resume}>
      <div className="pause-plank" style={{ backgroundImage: `url(${plank})` }}>
        <h1>Grove</h1>
        <nav ref={list} aria-label="Paused" onKeyDown={menuKeys}>
          <button type="button" onClick={knock}>Resume</button>
          <button type="button" onClick={book('map')}>Map</button>
          <button type="button" onClick={book()}>Sketchbook</button>
          <button type="button" onClick={book('notes')}>Field notes</button>
          <button type="button" onClick={book('verses')}>Old verses</button>
          <button type="button" aria-expanded={settingsOpen} onClick={open(toggleSettings)}>Settings</button>
          {onLeave && <button type="button" onClick={open(() => { resume(); onLeave(); })}>Leave</button>}
        </nav>
      </div>
    </div>
  );
};
