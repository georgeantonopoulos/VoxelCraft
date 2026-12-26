import React, { useEffect, useRef } from 'react';
import { useCommandStore, runCommand } from '@/state/CommandStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { isCarpentryOpen } from '@/state/CarpentryStore';
import { isSketchbookOpen } from '@/state/SketchbookStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { isPointerCaptured } from '@core/input/pointerCapture';

/** One line to type a command on, opened with /. The mouse stays with the game; keys typed here reach nothing else. */
export const CommandLine: React.FC = () => {
  const open = useCommandStore((s) => s.open);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.repeat || e.metaKey || e.ctrlKey || useCommandStore.getState().open) return;
      const { inputMode, isSettingsOpen } = useSettingsStore.getState();
      // Paused: the mouse is free (touch never takes it).
      if (isSettingsOpen || (inputMode !== 'touch' && !isPointerCaptured())) return;
      if (useCraftingStore.getState().isOpen || isCarpentryOpen() || isSketchbookOpen()) return;
      e.preventDefault();
      useCommandStore.setState({ open: true });
    };
    // Letting go of the mouse (Esc) pauses the game, and the line goes with it.
    const onLock = () => { if (!isPointerCaptured()) useCommandStore.setState({ open: false }); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerlockchange', onLock);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerlockchange', onLock);
      useCommandStore.setState({ open: false, flying: false });
    };
  }, []);
  useEffect(() => { if (open) field.current?.focus(); }, [open]);
  if (!open) return null;

  return (
    <form
      className="command-line"
      onSubmit={(e) => {
        e.preventDefault();
        const text = runCommand(field.current?.value ?? '');
        useCommandStore.setState({ open: false });
        if (text) window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
      }}
    >
      <span aria-hidden="true">/</span>
      <input
        ref={field} type="text" aria-label="Command" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={240}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') useCommandStore.setState({ open: false }); }}
        onBlur={() => useCommandStore.setState({ open: false })}
      />
    </form>
  );
};
