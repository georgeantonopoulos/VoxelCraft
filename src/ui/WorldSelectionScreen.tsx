import React, { useCallback, useEffect, useRef, useState } from 'react';
import { audioManager } from '@core/audio/AudioManager';
import { WorldType } from '@features/terrain/logic/BiomeManager';
import { WorldSeed } from '@core/WorldSeed';
import { forgetWorld, listWorlds, playedAgo, worldNameFor, type SavedWorld } from '@state/savedWorlds';
import { peekGroveProgress } from '@state/GroveStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { RANKS, rankIndexFor } from '@features/grove/questLine';
import { FireflyField } from '@ui/grove/GroveOrnaments';
import { Paper, Place, Sign, knock, menuKeys } from '@ui/grove/Carved';
import { Credits } from '@ui/grove/Credits';
import logo from '@assets/ui/logo.webp';
import grove from '@assets/ui/land-DEFAULT.webp';
import sky from '@assets/ui/land-SKY_ISLANDS.webp';
import frozen from '@assets/ui/land-FROZEN.webp';
import lush from '@assets/ui/land-LUSH.webp';
import chaos from '@assets/ui/land-CHAOS.webp';

interface WorldSelectionScreenProps {
  onSelect: (type: WorldType, seed: number) => void;
}

/** In the order they lie on the stump: the first land in the middle. */
const LANDS: { type: WorldType; name: string; line: string; token: string }[] = [
  { type: WorldType.SKY_ISLANDS, name: 'Sky Archipelago', token: sky, line: 'Islands adrift above an endless haze. Mind the edges.' },
  { type: WorldType.FROZEN, name: 'Frozen Wastes', token: frozen, line: 'Winter that never ends. Something still glows inside the ice.' },
  { type: WorldType.DEFAULT, name: 'The Grove', token: grove, line: 'Mild valleys, old forests and quiet rivers.' },
  { type: WorldType.LUSH, name: 'Lush Jungle', token: lush, line: 'Towering trees and wet air, loud with life.' },
  { type: WorldType.CHAOS, name: 'Chaos Realm', token: chaos, line: 'A broken land that keeps its own rules.' },
];

const landOf = (type: WorldType) => LANDS.find((l) => l.type === type) ?? LANDS[2];

const summary = (w: SavedWorld): string => {
  const progress = peekGroveProgress(w.seed);
  const rank = progress ? `, ${RANKS[rankIndexFor(progress.essence)].title}` : '';
  const woken = progress?.hollowsRestored ? `, ${progress.hollowsRestored} hollow${progress.hollowsRestored === 1 ? '' : 's'} woken` : '';
  return `${landOf(w.type).name}${rank}${woken}`;
};

type View = 'title' | 'lands' | 'saved' | 'credits';

/**
 * The title: a clearing at first light with the choices on a signpost. New
 * lands are chosen on the top of a stump, saved ones from a sheet of paper.
 * Terrain edits, progress and builds are saved per world.
 */
export const WorldSelectionScreen: React.FC<WorldSelectionScreenProps> = ({ onSelect }) => {
  const [worlds, setWorlds] = useState<SavedWorld[]>(() => listWorlds());
  const last = worlds[0] ?? null;
  const [view, setView] = useState<View>('title');
  const first = useRef<HTMLDivElement>(null);
  const settingsOpen = useSettingsStore((s) => s.isSettingsOpen);
  const toggleSettings = useSettingsStore((s) => s.toggleSettings);

  // A night glade plays behind the title (it starts on the first click or key,
  // as browsers require); the world's own ambience takes over in game.
  useEffect(() => {
    audioManager.ambience.setMenuMood(true);
    return () => audioManager.ambience.setMenuMood(false);
  }, []);

  const enter = useCallback((type: WorldType, seed: number) => {
    window.dispatchEvent(new CustomEvent('vc-music-cue', { detail: { kind: 'quest-start' } }));
    onSelect(type, seed);
  }, [onSelect]);

  // The first entry is chosen from the start, so Enter works at once; Escape goes back.
  useEffect(() => {
    first.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
    if (view === 'title') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSettingsStore.getState().isSettingsOpen) setView('title'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  return (
    <div ref={first} className="absolute inset-0 z-50 select-none overflow-hidden bg-night text-parchment">
      <Place key={view === 'lands' ? 'stump' : 'forest'} where={view === 'lands' ? 'stump' : 'forest'} dim={view === 'saved' || view === 'credits'} />
      <FireflyField count={view === 'lands' ? 10 : 26} />

      {view === 'title' && (
        <div className="menu-title grove-fade-in">
          <h1 style={{ opacity: settingsOpen ? 0 : 1 }}><img src={logo} alt="Grove" draggable={false} /></h1>
          <nav aria-label="Main menu" onKeyDown={menuKeys} style={{ visibility: settingsOpen ? 'hidden' : undefined }}>
            {last && (
              <Sign data-first cut="sign-1" note={`${last.name}, ${playedAgo(last.lastPlayed)}`} onClick={() => enter(last.type, last.seed)}>Continue</Sign>
            )}
            <Sign data-first={last ? undefined : true} cut="sign-2" onClick={() => setView('lands')}>New land</Sign>
            {worlds.length > 1 && <Sign cut="sign-3" onClick={() => setView('saved')}>Your lands</Sign>}
            <Sign cut={worlds.length > 1 ? 'sign-1' : 'sign-3'} onClick={toggleSettings}>Settings</Sign>
            <button type="button" className="menu-back" onClick={() => { knock(); setView('credits'); }}>Credits</button>
          </nav>
        </div>
      )}

      {view === 'lands' && <Lands worlds={worlds} onEnter={enter} onBack={() => setView('title')} />}

      {view === 'credits' && <div className="menu-saved grove-fade-in"><Credits onBack={() => { knock(); setView('title'); }} /></div>}

      {view === 'saved' && (
        <Saved worlds={worlds} onEnter={enter} onBack={() => setView('title')} onForget={(w) => {
          void forgetWorld(w.type, w.seed);
          const left = worlds.filter((x) => x !== w);
          setWorlds(left);
          if (left.length < 2) setView('title');
        }} />
      )}
    </div>
  );
};

const Lands: React.FC<{ worlds: SavedWorld[]; onEnter: (type: WorldType, seed: number) => void; onBack: () => void }> = ({ worlds, onEnter, onBack }) => {
  const [chosen, setChosen] = useState<WorldType>(WorldType.DEFAULT);
  const [seedText, setSeedText] = useState(() => String(WorldSeed.fromURLOrRandom()));
  const seed = parseInt(seedText, 10) || 1337;
  const land = landOf(chosen);
  const existing = worlds.find((w) => w.type === chosen && w.seed === seed);
  return (
    <form className="menu-lands grove-fade-in" onSubmit={(e) => { e.preventDefault(); onEnter(chosen, seed); }}>
      <h2>Choose a land</h2>
      <div className="menu-tokens" role="radiogroup" aria-label="Land" onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = (LANDS.indexOf(land) + step + LANDS.length) % LANDS.length;
        setChosen(LANDS[next].type);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}>
        {LANDS.map((l) => (
          <button key={l.type} type="button" role="radio" aria-checked={l.type === chosen} aria-label={l.name} tabIndex={l.type === chosen ? 0 : -1}
            data-first={l.type === WorldType.DEFAULT || undefined}
            className="menu-token" onClick={() => { knock(); setChosen(l.type); }} onDoubleClick={() => onEnter(l.type, seed)}>
            <img src={l.token} alt="" draggable={false} />
          </button>
        ))}
      </div>
      <div className="menu-land-words" aria-live="polite">
        <div key={land.type} className="grove-fade-in" style={{ animationDuration: '350ms' }}>
          <h3>{land.name}</h3>
          <p>{land.line}</p>
        </div>
        <div className="menu-seed">
          <label htmlFor="land-seed">Seed</label>
          <input id="land-seed" inputMode="numeric" autoComplete="off" value={seedText}
            onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))} onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => { knock(); setSeedText(String(WorldSeed.generateRandom())); }} title="Another seed" aria-label="Another seed">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2.8 20 7v9.6L12 21.2 4 16.6V7Z M4 7l8 4.6L20 7 M12 11.6v9.6" />
              <path d="M12 6.9v.2 M8 13.2v.2 M8 16.6v.2 M16 15v.2" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="menu-land-name">{existing ? <>You have been here before: {existing.name}</> : <>It will be called {worldNameFor(seed)}</>}</p>
      </div>
      <Sign cut="board" type="submit" className="menu-begin">{existing ? 'Continue' : 'Begin'}</Sign>
      <button type="button" className="menu-back" onClick={() => { knock(); onBack(); }}>Back</button>
    </form>
  );
};

const Saved: React.FC<{ worlds: SavedWorld[]; onEnter: (type: WorldType, seed: number) => void; onForget: (w: SavedWorld) => void; onBack: () => void }> = ({ worlds, onEnter, onForget, onBack }) => {
  const [asking, setAsking] = useState<SavedWorld | null>(null);
  return (
    <div className="menu-saved grove-fade-in">
      <Paper>
        <h2>Your lands</h2>
        <ul>
          {worlds.map((w, i) => (
            <li key={`${w.type}:${w.seed}`}>
              {asking === w ? (
                <>
                  <span className="menu-saved-ask">Let {w.name} go? Everything built there is lost.</span>
                  <button type="button" className="paper-button" onClick={() => { setAsking(null); onForget(w); }}>Let go</button>
                  <button type="button" className="paper-button" autoFocus onClick={() => setAsking(null)}>Keep</button>
                </>
              ) : (
                <>
                  <button type="button" data-first={i === 0 || undefined} className="menu-saved-land" onClick={() => { knock(); onEnter(w.type, w.seed); }}>
                    <img src={landOf(w.type).token} alt="" />
                    <span><b>{w.name}</b><small>{summary(w)}. {playedAgo(w.lastPlayed)}</small></span>
                  </button>
                  <button type="button" className="paper-cross" onClick={() => setAsking(w)} title="Let this land go" aria-label={`Let ${w.name} go`}>
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M5 5.6 14.6 15 M15 5 5.4 14.6" /></svg>
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <button type="button" className="paper-button" onClick={onBack}>Back</button>
      </Paper>
    </div>
  );
};
