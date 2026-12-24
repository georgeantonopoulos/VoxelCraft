import React, { useEffect, useState } from 'react';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { ANIMAL_PAGES, FLOWER_PAGES, journal, landName, PAGE_IDS, PAGES } from '@features/grove/journal';
import { useSettingsStore } from '@/state/SettingsStore';
import { useSketchbookStore } from '@/state/SketchbookStore';
import { WornPage } from './WornPage';

/** Photographs of the game's own animals and flowers (`scripts/creatures/journal-pictures.mjs`). */
const PICTURES = import.meta.glob<string>('../../assets/journal/*.webp', { eager: true, import: 'default', query: '?url' });
export const journalPicture = (id: string): string | undefined => PICTURES[`../../assets/journal/${id}.webp`];

const turn = (page: string, by: number): string => PAGE_IDS[Math.min(PAGE_IDS.length - 1, Math.max(0, PAGE_IDS.indexOf(page) + by))];

/** The small pictures along the foot: what has been met, and gaps for what has not. */
const Row: React.FC<{ ids: string[]; page: string; go: (id: string) => void }> = ({ ids, page, go }) => (
  <div className="flex gap-1">
    {ids.map((id) => {
      const met = !!journal.met(id);
      return (
        <button key={id} aria-label={met ? PAGES[id].name : 'Not met yet'} aria-current={id === page} onClick={() => go(id)}
          className="h-[34px] w-[34px] shrink-0 overflow-hidden rounded-full border transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[#3a2a1b]"
          style={{ borderColor: id === page ? '#3a2a1b' : 'rgba(58,42,27,0.3)', borderStyle: met ? 'solid' : 'dashed', opacity: id === page ? 1 : 0.75 }}>
          {met && <img src={journalPicture(id)} alt="" className="h-full w-full object-cover mix-blend-multiply" style={{ filter: 'sepia(0.35)' }} />}
        </button>
      );
    })}
  </div>
);

/**
 * The field notes (N, or the pause screen): one page for every animal and
 * flower. What has not been met is a bare page with a word on where to look;
 * what has not been seen of it yet is a faint line.
 */
export const FieldJournal: React.FC = () => {
  const open = useSketchbookStore((s) => s.open && s.paper === 'notes');
  const [page, setPage] = useState(PAGE_IDS[0]);

  // Opens at whatever was written last.
  useEffect(() => { if (open) setPage(journal.kept.all.at(-1)?.page ?? PAGE_IDS[0]); }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      const st = useSketchbookStore.getState(), reading = st.open && st.paper === 'notes';
      if (e.code === 'KeyN') {
        if (reading) { st.setOpen(false); return; }
        if (!st.open && (!isPointerCaptured() || useSettingsStore.getState().isSettingsOpen)) return;
        document.exitPointerLock?.();
        st.setOpen(true, 'notes');
        return;
      }
      if (!reading) return;
      if (e.code === 'Escape') st.setOpen(false);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') setPage((p) => turn(p, 1));
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') setPage((p) => turn(p, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const close = () => useSketchbookStore.getState().setOpen(false);
  const p = PAGES[page], met = journal.met(page), { met: many, all } = journal.count();
  return (
    <WornPage onClose={close}>
      <div className="flex items-baseline justify-between font-display text-[14px] italic">
        <span className="opacity-75">Field notes, {many} of {all}</span>
        <button className="opacity-75 hover:opacity-100" onClick={close}>close (N)</button>
      </div>
      <div className="flex min-h-[310px] flex-col items-center gap-x-7 gap-y-3 py-4 sm:flex-row">
        {met ? (
          <>
            <img src={journalPicture(page)} alt={p.name} className="h-[170px] w-[170px] shrink-0 object-cover mix-blend-multiply sm:h-[250px] sm:w-[250px]"
              style={{ filter: 'sepia(0.3) brightness(1.12) contrast(1.05)', maskImage: 'radial-gradient(closest-side, #000 72%, transparent 100%)' }} />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[32px] font-semibold leading-tight">{p.name}</h2>
              <p className="font-display text-[15px] italic opacity-70">First met in {landName(met.land)}</p>
              <p className="mt-3 font-display text-[18px] leading-snug">{p.about}</p>
              <ul className="mt-3 space-y-2 font-display text-[17px] leading-snug">
                {p.deeds.map((d) => (journal.saw(page, d.id)
                  ? <li key={d.id}>{d.seen}</li>
                  : <li key={d.id} className="italic opacity-55">{d.hint}</li>))}
              </ul>
            </div>
          </>
        ) : (
          <p className="mx-auto max-w-[340px] text-center font-display text-[20px] italic leading-relaxed opacity-65">{p.hint}</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 font-display text-[15px] italic">
        <button disabled={page === PAGE_IDS[0]} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(turn(page, -1))}>‹ back</button>
        <div className="flex flex-col items-center gap-1">
          <Row ids={Object.keys(ANIMAL_PAGES)} page={page} go={setPage} />
          <Row ids={Object.keys(FLOWER_PAGES)} page={page} go={setPage} />
        </div>
        <button disabled={page === PAGE_IDS.at(-1)} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(turn(page, 1))}>next ›</button>
      </div>
    </WornPage>
  );
};
