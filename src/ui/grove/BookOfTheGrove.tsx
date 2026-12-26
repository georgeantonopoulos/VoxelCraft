import React, { useEffect, useState } from 'react';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { HOLLOWS_FOR_HEART, VERSES, WAKING } from '@features/grove/story';
import { GIFTS } from '@features/grove/gifts';
import { useGroveStore } from '@state/GroveStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { useSketchbookStore } from '@/state/SketchbookStore';
import { WornPage } from './WornPage';

/**
 * The Book of the Grove: a verse for every hollow the Keeper has woken
 * (`features/grove/story.ts`). B opens it, or the pause screen. Verses not yet
 * given are blank pages, so the reader sees how much of the story is missing.
 */
export const BookOfTheGrove: React.FC = () => {
  const open = useSketchbookStore((s) => s.open && s.paper === 'verses');
  const setOpen = useSketchbookStore((s) => s.setOpen);
  const awake = useGroveStore((s) => s.progression.stats.hollowsRestored);
  const heart = useGroveStore((s) => s.heart.woken > 0);
  const pages = heart ? [...VERSES, WAKING] : VERSES;
  const known = heart ? pages.length : Math.min(awake, VERSES.length);
  const [page, setPage] = useState(0);

  // Opens at the newest verse.
  useEffect(() => { if (open) setPage(Math.max(0, known - 1)); }, [open, known]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const st = useSketchbookStore.getState();
      const reading = st.open && st.paper === 'verses';
      if (e.code === 'KeyB') {
        if (reading) { st.setOpen(false); return; }
        if (!st.open && (!isPointerCaptured() || useSettingsStore.getState().isSettingsOpen)) return;
        document.exitPointerLock?.();
        st.setOpen(true, 'verses');
        return;
      }
      if (!reading) return;
      if (e.code === 'Escape') st.setOpen(false);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') setPage((p) => Math.min((useGroveStore.getState().heart.woken ? VERSES.length : VERSES.length - 1), p + 1));
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') setPage((p) => Math.max(0, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const close = () => setOpen(false);
  const verse = page < known ? pages[page] : null;
  const left = HOLLOWS_FOR_HEART - known;
  return (
    <WornPage label="The Book of the Grove" onClose={close}>
      <div className="flex items-baseline justify-between">
        <div className="font-display text-[13px] italic tracking-wide opacity-70">The Book of the Grove</div>
        <button className="font-display text-[13px] italic opacity-70 hover:opacity-100" onClick={close}>{useSettingsStore.getState().inputMode === 'touch' ? 'close' : 'close (B)'}</button>
      </div>
      <div className="flex min-h-[300px] flex-col items-center justify-center py-8 text-center">
        {verse ? (
          <>
            <h2 className="font-display text-[34px] font-semibold italic leading-tight">{verse.title}</h2>
            <div className="mt-5 space-y-2 font-display text-[20px] italic leading-relaxed">
              {verse.lines.map((line) => <p key={line}>{line}</p>)}
            </div>
            {GIFTS[page] && (
              <p className="mt-7 max-w-[380px] font-display text-[16px] leading-snug opacity-80">
                <span className="font-semibold">{GIFTS[page].title}.</span> {GIFTS[page].does}.
              </p>
            )}
          </>
        ) : (
          <p className="max-w-[340px] font-display text-[19px] italic leading-relaxed opacity-55">
            {page === known ? 'The page is bare. The next hollow you wake will remember what belongs here.' : 'The page is bare.'}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between font-display text-[15px] italic">
        <button disabled={page === 0} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(page - 1)}>‹ back</button>
        <div className="flex gap-1.5">
          {pages.map((v, i) => (
            <button key={v.title} aria-label={`Page ${i + 1}`} onClick={() => setPage(i)} className="h-2 w-2 rounded-full border border-[#3a2a1b]/60"
              style={{ background: i === page ? '#3a2a1b' : i < known ? 'rgba(58,42,27,0.35)' : 'transparent' }} />
          ))}
        </div>
        <button disabled={page === pages.length - 1} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(page + 1)}>next ›</button>
      </div>
      <p className="mt-3 text-center font-display text-[14px] italic opacity-65">
        {left > 0 ? `${left} ${left === 1 ? 'hollow still sleeps' : 'hollows still sleep'} between you and the Heart.` : heart ? 'The Heart is awake.' : 'Seven hollows are singing.'}
      </p>
    </WornPage>
  );
};
