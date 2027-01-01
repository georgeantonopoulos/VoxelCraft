import React, { useEffect, useState } from 'react';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { ANIMAL_PAGES, BANK_PAGES, CAVE_PAGES, FIND_PAGES, FLOWER_PAGES, journal, landName, pagesIn, PAGES, PLACE_PAGES } from '@features/grove/journal';
import { useSettingsStore } from '@/state/SettingsStore';
import { useSketchbookStore } from '@/state/SketchbookStore';
import { friends } from '@features/creatures/wildlife/friends';
import { WornPage } from './WornPage';

/** Photographs of the game's own animals and flowers (`scripts/creatures/journal-pictures.mjs`). */
const PICTURES = import.meta.glob<string>('../../assets/journal/*.webp', { eager: true, import: 'default', query: '?url' });
export const journalPicture = (id: string): string | undefined => PICTURES[`../../assets/journal/${id}.webp`];

const pages = (): string[] => pagesIn(BiomeManager.getWorldType());
const turn = (page: string, by: number): string => {
  const all = pages();
  return all[Math.min(all.length - 1, Math.max(0, all.indexOf(page) + by))];
};

/** The small pictures along the foot: what has been met, and gaps for what has not. */
const Row: React.FC<{ ids: string[]; page: string; go: (id: string) => void }> = ({ ids, page, go }) => (
  <div className="flex w-full max-w-[300px] justify-center gap-1">
    {ids.map((id) => {
      const met = !!journal.met(id);
      return (
        <button key={id} aria-label={met ? PAGES[id].name : `Not met yet. ${PAGES[id].hint}`} aria-current={id === page} onClick={() => go(id)}
          className="aspect-square w-[calc((100%-28px)/8)] shrink-0 overflow-hidden rounded-full border transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[#3a2a1b]"
          style={{ borderColor: id === page ? '#3a2a1b' : 'rgba(58,42,27,0.3)', borderStyle: met ? 'solid' : 'dashed', opacity: id === page ? 1 : 0.75 }}>
          {met && <img src={journalPicture(id)} alt="" className="h-full w-full object-cover mix-blend-multiply" style={{ filter: 'sepia(0.35)' }} />}
        </button>
      );
    })}
  </div>
);

/**
 * The field notes (N, or the pause screen): one page for every animal, flower,
 * old place and small find. What has not been met is a bare page with a word on where to look;
 * what has not been seen of it yet is a faint line.
 */
export const FieldJournal: React.FC = () => {
  const open = useSketchbookStore((s) => s.open && s.paper === 'notes');
  const [page, setPage] = useState('deer');

  // Opens at whatever was written last.
  useEffect(() => { if (open) setPage(journal.kept.all.at(-1)?.page ?? 'deer'); }, [open]);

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
  const p = PAGES[page], met = journal.met(page), all = pages();
  const rows = [{ ...ANIMAL_PAGES, ...BANK_PAGES }, FLOWER_PAGES, { ...CAVE_PAGES, ...PLACE_PAGES, ...FIND_PAGES }].map((kind) => all.filter((id) => id in kind)).filter((ids) => ids.length > 0);
  return (
    <WornPage label="Field notes" onClose={close}>
      <div className="flex items-baseline justify-between font-display text-[14px] italic">
        <span className="opacity-75">Field notes, {all.filter((id) => journal.met(id)).length} of {all.length}</span>
        <button className="opacity-75 hover:opacity-100" onClick={close}>{useSettingsStore.getState().inputMode === 'touch' ? 'close' : 'close (N)'}</button>
      </div>
      <div className="flex min-h-[310px] flex-col items-center gap-x-7 gap-y-3 py-4 sm:flex-row">
        {met ? (
          <>
            <img src={journalPicture(page)} alt={p.name} className="h-[170px] w-[170px] shrink-0 object-cover mix-blend-multiply sm:h-[250px] sm:w-[250px]"
              style={{ filter: 'sepia(0.3) brightness(1.12) contrast(1.05)', maskImage: 'radial-gradient(closest-side, #000 72%, transparent 100%)' }} />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[32px] font-semibold leading-tight">{p.name}</h2>
              <p className="font-display text-[15px] italic opacity-70">{page in FIND_PAGES ? 'Found' : page in PLACE_PAGES ? 'First found' : 'First met'} in {landName(met.land)}</p>
              <p className="mt-3 font-display text-[18px] leading-snug">{p.about}</p>
              <ul className="mt-3 space-y-2 font-display text-[17px] leading-snug">
                {p.deeds.map((d) => (journal.saw(page, d.id)
                  ? <li key={d.id}>{d.seen}</li>
                  : <li key={d.id} className="italic opacity-55">{d.hint}</li>))}
              </ul>
              {friends.namesOf(page).length > 0 && <p className="mt-3 font-display text-[17px] leading-snug">Your friends: {friends.namesOf(page).join(', ')}</p>}
            </div>
          </>
        ) : (
          <div className="mx-auto max-w-[340px] text-center font-display text-[20px] italic leading-relaxed">
            <p className="opacity-65">{p.hint}</p>
            {p.deeds.filter((d) => d.prints && journal.saw(page, d.id)).map((d) => <p key={d.id} className="mt-4">Its tracks: {d.seen}</p>)}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 font-display text-[15px] italic">
        <button disabled={page === all[0]} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(turn(page, -1))}>‹ back</button>
        <div className="order-first flex w-full flex-col items-center gap-1 sm:order-none sm:w-[300px]">
          {rows.map((ids) => <Row key={ids[0]} ids={ids} page={page} go={setPage} />)}
        </div>
        <button disabled={page === all.at(-1)} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(turn(page, 1))}>next ›</button>
      </div>
    </WornPage>
  );
};
