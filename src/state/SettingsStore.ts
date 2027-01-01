import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type InputMode = 'mouse' | 'touch';

interface SettingsState {
  // Graphics
  resolutionScale: number; // 0.25 to 2.0 (DPR - device pixel ratio)
  qualityPreset: QualityPreset;
  /** Who set the picture: nobody yet, the game on the first start (`QualityPicker`), or the player, whom it then leaves alone. */
  qualityBy: 'default' | 'game' | 'player';
  shadows: boolean;
  ao: boolean;
  bloom: boolean;
  viewDistance: number; // multiplier for fog far
  godRays: boolean; // screen-space sun shafts
  bounce: boolean; // light thrown back by the land and by walls (core/render/bounce.ts)
  dynamicResolution: boolean; // draw the scene smaller under load, whole again with headroom; the picture keeps its size
  grassDensity: number; // multiplier on blade grass instance counts (0.35..1.3)

  // Audio (0..1)
  masterVolume: number;
  ambienceVolume: number;
  musicVolume: number;

  // Controls
  inputMode: InputMode;

  // UI State (not persisted ideally, but putting it here for simplicity of access)
  isSettingsOpen: boolean;

  // Actions
  setResolutionScale: (scale: number) => void;
  setQualityPreset: (preset: QualityPreset) => void;
  setShadows: (enabled: boolean) => void;
  setAo: (enabled: boolean) => void;
  setBloom: (enabled: boolean) => void;
  setGodRays: (enabled: boolean) => void;
  setBounce: (enabled: boolean) => void;
  setDynamicResolution: (enabled: boolean) => void;
  setInputMode: (mode: InputMode) => void;
  setMasterVolume: (v: number) => void;
  setAmbienceVolume: (v: number) => void;
  setMusicVolume: (v: number) => void;
  setViewDistance: (v: number) => void;
  toggleSettings: () => void;

  /** The game's own choice for this computer; does nothing once anyone has chosen. */
  pickQuality: (preset: Exclude<QualityPreset, 'custom'>) => void;

  // Apply a preset (sets individual flags)
  applyPreset: (preset: QualityPreset) => void;
}

type Look = Pick<SettingsState, 'shadows' | 'ao' | 'bloom' | 'godRays' | 'bounce' | 'grassDensity' | 'viewDistance'>;

/** What each quality level switches on. Edges are always smoothed and the picture always built up over time. */
const PRESETS: Record<Exclude<QualityPreset, 'custom'>, Look> = {
  low: { shadows: false, ao: false, bloom: false, godRays: false, bounce: false, grassDensity: 0.35, viewDistance: 0.6 },
  medium: { shadows: true, ao: true, bloom: true, godRays: true, bounce: true, grassDensity: 0.6, viewDistance: 0.8 },
  high: { shadows: true, ao: true, bloom: true, godRays: true, bounce: true, grassDensity: 1.0, viewDistance: 1.0 },
  ultra: { shadows: true, ao: true, bloom: true, godRays: true, bounce: true, grassDensity: 1.3, viewDistance: 1.25 },
};

// Detect initial input mode
const getInitialInputMode = (): InputMode => {
  if (typeof window === 'undefined') return 'mouse';
  // Check for common mobile UA strings in addition to touch points
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const hasTouch = navigator.maxTouchPoints > 0;

  // Only default to touch if it's a mobile device and has touch points.
  // This prevents touchscreens on desktops from forcing touch mode.
  return (isMobile && hasTouch) ? 'touch' : 'mouse';
};

/** Settings saved by an older version of the game. */
export const migrateSettings = (persisted: unknown, version: number): SettingsState => {
  const given = (persisted ?? {}) as Partial<SettingsState>;
  const s: Partial<SettingsState> = { ...given, bounce: given.bounce ?? given.shadows ?? true }; // v4: light that bounces, wherever there is a sun with shadows
  if (version === 3) return s as SettingsState;
  if (version === 2) return { ...s, qualityBy: (s.qualityPreset ?? 'medium') === 'medium' && (s.resolutionScale ?? 1) === 1 ? 'default' : 'player' } as SettingsState;
  const chosen = version < 1 && s.qualityPreset !== 'low' ? 'medium' : s.qualityPreset ?? 'medium';
  const scale = version < 1 ? Math.min(s.resolutionScale ?? 1, 1) : s.resolutionScale ?? 1;
  return { ...s, qualityBy: chosen === 'medium' && scale === 1 ? 'default' : 'player', resolutionScale: scale, qualityPreset: chosen, ...(chosen === 'custom' ? {} : PRESETS[chosen]) } as SettingsState;
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      resolutionScale: 1.0, // DPR 1.0 = CSS pixel resolution (good balance for most displays)
      // Medium by default: laptops (M1 MacBooks) ran hot on High/Ultra.
      qualityPreset: 'medium',
      qualityBy: 'default',
      ...PRESETS.medium,
      dynamicResolution: true,
      masterVolume: 0.8,
      ambienceVolume: 1.0,
      musicVolume: 0.6,
      inputMode: getInitialInputMode(),
      isSettingsOpen: false,
      setMasterVolume: (v) => set({ masterVolume: Math.max(0, Math.min(1, v)) }),
      setAmbienceVolume: (v) => set({ ambienceVolume: Math.max(0, Math.min(1, v)) }),
      setMusicVolume: (v) => set({ musicVolume: Math.max(0, Math.min(1, v)) }),
      setViewDistance: (v) => set({ viewDistance: Math.max(0.5, Math.min(1.5, v)), qualityPreset: 'custom', qualityBy: 'player' }),

      setResolutionScale: (scale) => set({ resolutionScale: scale, qualityBy: 'player' }),

      setQualityPreset: (preset) => {
        set({ qualityPreset: preset, qualityBy: 'player' });
        get().applyPreset(preset);
      },
      pickQuality: (preset) => { if (get().qualityBy === 'default') set({ ...PRESETS[preset], qualityPreset: preset, qualityBy: 'game' }); },

      setShadows: (enabled) => set({ shadows: enabled, qualityPreset: 'custom', qualityBy: 'player' }),
      setAo: (enabled) => set({ ao: enabled, qualityPreset: 'custom', qualityBy: 'player' }),
      setBloom: (enabled) => set({ bloom: enabled, qualityPreset: 'custom', qualityBy: 'player' }),
      setGodRays: (enabled) => set({ godRays: enabled, qualityPreset: 'custom', qualityBy: 'player' }),
      setBounce: (enabled) => set({ bounce: enabled, qualityPreset: 'custom', qualityBy: 'player' }),
      // Not a visual-quality knob, so it does not flip the preset to custom.
      setDynamicResolution: (enabled) => set({ dynamicResolution: enabled }),

      setInputMode: (mode) => set({ inputMode: mode }),

      toggleSettings: () => set((state) => ({ isSettingsOpen: !state.isSettingsOpen })),

      applyPreset: (preset) => { if (preset !== 'custom') set(PRESETS[preset]); },
    }),
    {
      name: 'voxel-settings-storage', // name of the item in the storage (must be unique)
      // v1: one-time step down to Medium (Ultra/High ran M1 laptops hot). v2: the presets
      // mean something else on the new renderer, so a chosen preset is applied again. v3: who chose
      // was not noted before; anything but plain Medium was the player's doing.
      version: 4,
      migrate: migrateSettings,
      partialize: (state) => ({
        // Persist these fields
        resolutionScale: state.resolutionScale,
        qualityPreset: state.qualityPreset,
        qualityBy: state.qualityBy,
        shadows: state.shadows,
        ao: state.ao,
        bloom: state.bloom,
        viewDistance: state.viewDistance,
        godRays: state.godRays,
        bounce: state.bounce,
        dynamicResolution: state.dynamicResolution,
        grassDensity: state.grassDensity,
        inputMode: state.inputMode,
        masterVolume: state.masterVolume,
        ambienceVolume: state.ambienceVolume,
        musicVolume: state.musicVolume,
      }),
    }
  )
);

if (typeof window !== 'undefined') (window as unknown as { __settings?: typeof useSettingsStore }).__settings = useSettingsStore;
