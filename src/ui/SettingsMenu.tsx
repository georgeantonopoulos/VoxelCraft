import React, { useEffect, useState } from 'react';
import { useSettingsStore, QualityPreset } from '@/state/SettingsStore';
import { WorldSeed } from '@core/WorldSeed';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { bounceHere } from '@core/render/bounce';
import { audioManager } from '@core/audio/AudioManager';
import { Paper } from '@ui/grove/Carved';
import { Credits } from '@ui/grove/Credits';
import { worldNameFor } from '@state/savedWorlds';
import { useSketchbookStore, type Paper as PaperKind } from '@state/SketchbookStore';

interface SettingsMenuProps {
  onRestartWorld?: () => void;
}

const WORLD_NAMES: Record<WorldType, string> = {
  [WorldType.DEFAULT]: 'The Grove',
  [WorldType.SKY_ISLANDS]: 'Sky Archipelago',
  [WorldType.FROZEN]: 'Frozen Wastes',
  [WorldType.LUSH]: 'Lush Jungle',
  [WorldType.CHAOS]: 'Chaos Realm',
};

const PRESETS: Array<[QualityPreset, string]> = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']];

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3>{title}</h3>
    {children}
  </section>
);

/** A groove burnt into the paper with a flint pebble in it. */
const Slider: React.FC<{
  label: string; value: number; min: number; max: number; step: number;
  display: string; onChange: (v: number) => void;
}> = ({ label, value, min, max, step, display, onChange }) => (
  <label className="paper-slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={display} onChange={(e) => onChange(parseFloat(e.target.value))} />
    <output>{display}</output>
  </label>
);

/** One of a few words, the chosen one ringed in ink. */
function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: ReadonlyArray<readonly [T, string]>; value: T | string; onChange: (v: T) => void }) {
  return (
    <div className="paper-choice" role="radiogroup" aria-label={label}>
      {options.map(([v, word]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>
          {word}
          {value === v && <svg viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true"><path d="M58 3.5C30 1 5 8 3 22c-2 14 26 19 50 18.5C80 40 98 32 97 20 96 8 70 3 44 6" vectorEffect="non-scaling-stroke" /></svg>}
        </button>
      ))}
    </div>
  );
}

const Tick: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <label className="paper-tick">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.2 19.6 4 20 19.4 4.6 20Z" /><path className="tick" d="M7 12.5c1.6 1.4 2.7 2.8 3.6 4.6C13 11 16.4 6.4 22 2.6" /></svg>
    <span>{label}</span>
  </label>
);

/** Without a pause plank (touch) the papers are opened from here. */
const PAPERS: [PaperKind, string][] = [['map', 'Map'], ['notes', 'Field notes'], ['sketches', 'Sketchbook'], ['verses', 'Old verses']];

const percent = (v: number) => (v === 0 ? 'off' : `${Math.round(v * 100)}%`);

/** Keeps audio volumes in step with the saved settings. Always mounted. */
const useAudioSettings = () => {
  const master = useSettingsStore((s) => s.masterVolume);
  const ambience = useSettingsStore((s) => s.ambienceVolume);
  const music = useSettingsStore((s) => s.musicVolume);
  useEffect(() => {
    audioManager.setMasterVolume(master);
    audioManager.ambience.setVolume(master * ambience);
    audioManager.ambience.setMusicVolume(master * music);
  }, [master, ambience, music]);
};

export const SettingsMenu: React.FC<SettingsMenuProps> = ({ onRestartWorld }) => {
  useAudioSettings();

  const isOpen = useSettingsStore(s => s.isSettingsOpen);
  const toggle = useSettingsStore(s => s.toggleSettings);

  const resolutionScale = useSettingsStore(s => s.resolutionScale);
  const setResolutionScale = useSettingsStore(s => s.setResolutionScale);
  const qualityPreset = useSettingsStore(s => s.qualityPreset);
  const setQualityPreset = useSettingsStore(s => s.setQualityPreset);
  const qualityBy = useSettingsStore(s => s.qualityBy);
  const viewDistance = useSettingsStore(s => s.viewDistance);
  const setViewDistance = useSettingsStore(s => s.setViewDistance);

  const shadows = useSettingsStore(s => s.shadows);
  const setShadows = useSettingsStore(s => s.setShadows);
  const bloom = useSettingsStore(s => s.bloom);
  const setBloom = useSettingsStore(s => s.setBloom);
  const ao = useSettingsStore(s => s.ao);
  const setAo = useSettingsStore(s => s.setAo);
  const godRays = useSettingsStore(s => s.godRays);
  const setGodRays = useSettingsStore(s => s.setGodRays);
  const bounce = useSettingsStore(s => s.bounce);
  const setBounce = useSettingsStore(s => s.setBounce);
  const dynamicResolution = useSettingsStore(s => s.dynamicResolution);
  const setDynamicResolution = useSettingsStore(s => s.setDynamicResolution);

  const masterVolume = useSettingsStore(s => s.masterVolume);
  const setMasterVolume = useSettingsStore(s => s.setMasterVolume);
  const ambienceVolume = useSettingsStore(s => s.ambienceVolume);
  const setAmbienceVolume = useSettingsStore(s => s.setAmbienceVolume);
  const musicVolume = useSettingsStore(s => s.musicVolume);
  const setMusicVolume = useSettingsStore(s => s.setMusicVolume);

  const inputMode = useSettingsStore(s => s.inputMode);
  const setInputMode = useSettingsStore(s => s.setInputMode);

  // The credits lie over the settings: Escape and Back return to these.
  const [credits, setCredits] = useState(false);
  useEffect(() => { if (!isOpen) setCredits(false); }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    if (!credits) document.querySelector<HTMLElement>('.settings-paper')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.repeat) return; if (credits) setCredits(false); else toggle(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, toggle, credits]);

  if (!isOpen) return null;

  const handleRestartWorld = () => {
    toggle();
    onRestartWorld?.();
  };

  const worldType = BiomeManager.getWorldType();
  // In play with a mouse the plank stands beside it (PauseVeil), which also takes the clicks past the paper.
  const beside = !!onRestartWorld && inputMode === 'mouse';

  if (credits) return (
    <div className="settings-place" data-beside={beside} onClick={beside ? undefined : toggle}>
      <Credits onBack={() => setCredits(false)} onClick={(e) => e.stopPropagation()} />
    </div>
  );

  return (
    <div className="settings-place" data-beside={beside} onClick={beside ? undefined : toggle}>
      <Paper className="settings-paper" role="dialog" tabIndex={-1} aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        {onRestartWorld && (
          <p className="paper-note">
            {worldNameFor(WorldSeed.get())}, {worldType ? WORLD_NAMES[worldType as WorldType] ?? worldType : 'The Grove'}, seed <span className="grove-num">{WorldSeed.get()}</span>. Saved as you play.
          </p>
        )}

        {onRestartWorld && !beside && (
          <Section title="Your papers">
            <div className="paper-foot" style={{ margin: 0 }}>
              {PAPERS.map(([paper, word]) => (
                <button key={paper} type="button" className="paper-button" onClick={() => { toggle(); useSketchbookStore.getState().setOpen(true, paper); }}>{word}</button>
              ))}
            </div>
          </Section>
        )}

        <Section title="Sound">
          <Slider label="Everything" value={masterVolume} min={0} max={1} step={0.05} display={percent(masterVolume)} onChange={setMasterVolume} />
          <Slider label="Nature" value={ambienceVolume} min={0} max={1} step={0.05} display={percent(ambienceVolume)} onChange={setAmbienceVolume} />
          <Slider label="Music" value={musicVolume} min={0} max={1} step={0.05} display={percent(musicVolume)} onChange={setMusicVolume} />
        </Section>

        <Section title="Picture">
          <Choice label="Quality" options={PRESETS} value={qualityPreset} onChange={setQualityPreset} />
          {qualityBy === 'game' && <p className="paper-note">Chosen for this computer on the first start. Pick another and it stays as you set it.</p>}
          <Slider label="Sharpness" value={resolutionScale} min={0.5} max={2} step={0.25} display={`${resolutionScale}×`} onChange={setResolutionScale} />
          <Slider label="View distance" value={viewDistance} min={0.5} max={1.5} step={0.05} display={viewDistance < 0.8 ? 'near' : viewDistance > 1.2 ? 'far' : 'medium'} onChange={setViewDistance} />
          <div className="paper-ticks">
            <Tick label="Shadows" value={shadows} onChange={setShadows} />
            <Tick label="Shade in corners" value={ao} onChange={setAo} />
            <Tick label="Sun shafts" value={godRays} onChange={setGodRays} />
            {bounceHere.fits && <Tick label="Light thrown back by the land" value={bounce} onChange={setBounce} />}
            <Tick label="Glow" value={bloom} onChange={setBloom} />
            <Tick label="Lower sharpness when it gets slow" value={dynamicResolution} onChange={setDynamicResolution} />
          </div>
        </Section>

        <Section title="Controls">
          <Choice label="Controls" options={[['mouse', 'Mouse and keys'], ['touch', 'Touch']] as const} value={inputMode} onChange={setInputMode} />
        </Section>

        <p className="paper-note">The game sends its makers a short diary of each visit, kept for 30 days: errors, how smoothly it runs, the kind of browser and screen, your land, what you carry, and where you dig or the picture goes wrong. Not who you are. Something wrong? Type /bug and what it is while you play: where you stand goes with it.</p>

        <div className="paper-foot">
          <button type="button" className="paper-button" onClick={toggle}>Done</button>
          <button type="button" className="paper-button" onClick={() => setCredits(true)}>Credits</button>
          {onRestartWorld && !beside && <button type="button" className="paper-button" onClick={handleRestartWorld}>Leave this land</button>}
        </div>
      </Paper>
    </div>
  );
};
