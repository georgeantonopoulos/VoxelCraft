import { create } from 'zustand';

/**
 * Weather: long clear spells (about half an hour), then clouds gather and a
 * rain of a minute or three falls, light more often than not, before clearing. `overcast` and `rain` are smooth 0..1 levels
 * read every frame (sky, light, ground wetness, rain streaks, audio) and by
 * the fire/torch dousing logic. Phases advance in WeatherDirector.
 */
export type WeatherPhase = 'clear' | 'gathering' | 'rain' | 'clearing';

interface WeatherState {
  phase: WeatherPhase;
  /** Seconds left in the current phase. */
  remaining: number;
  overcast: number;
  rain: number;
  /** What falls as snow instead, where it is cold (logic/snowfall.ts). */
  snow: number;
  /** How heavy the present shower gets (showerStrength). */
  heavy: number;
  /** The player has cover overhead (RainFX checks a few times a second). */
  sheltered: boolean;
  setPhase: (phase: WeatherPhase, seconds: number) => void;
  setLevels: (overcast: number, rain: number) => void;
}

export const useWeatherStore = create<WeatherState>((set) => ({
  phase: 'clear',
  remaining: 360,
  overcast: 0,
  rain: 0,
  snow: 0,
  heavy: 1,
  sheltered: false,
  setPhase: (phase, seconds) => set({ phase, remaining: seconds }),
  setLevels: (overcast, rain) => set({ overcast, rain }),
}));

/** Phase lengths in seconds [min, max]. */
export const WEATHER_PHASES: Record<WeatherPhase, [number, number]> = {
  clear: [1500, 2700],
  gathering: [50, 80],
  rain: [90, 180],
  clearing: [60, 90],
};

export const NEXT_PHASE: Record<WeatherPhase, WeatherPhase> = {
  clear: 'gathering',
  gathering: 'rain',
  rain: 'clearing',
  clearing: 'clear',
};

/** Rain this heavy puts out what burns in the open. */
export const DOUSING_RAIN = 0.5;

/** How heavy a shower is, from a roll of 0..1: one in four is a real downpour, the rest are light and spare a fire. */
export const showerStrength = (roll: number): number => (roll < 0.25 ? 1 : 0.25 + ((roll - 0.25) / 0.75) * 0.2);

/** Target overcast / rain levels a phase eases toward. */
export const PHASE_TARGETS: Record<WeatherPhase, { overcast: number; rain: number }> = {
  clear: { overcast: 0, rain: 0 },
  gathering: { overcast: 0.85, rain: 0 },
  rain: { overcast: 1, rain: 1 },
  clearing: { overcast: 0.35, rain: 0 },
};
