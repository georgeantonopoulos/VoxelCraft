import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useWeatherStore, WEATHER_PHASES, NEXT_PHASE, PHASE_TARGETS, showerStrength, type WeatherPhase } from '@/state/WeatherStore';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { useGroveStore } from '@/state/GroveStore';
import { playerState } from '@core/player/PlayerState';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { paceOf, snowShare } from '@features/environment/logic/snowfall';

/**
 * Headless: advances the weather phases and eases overcast/rain toward the
 * phase targets (clouds gather over about a minute; rain builds and fades
 * over about half a minute). Writes shared uniforms every frame and the store
 * a few times a second. In cold country it falls as snow (logic/snowfall.ts).
 * The first rain and the first snow are announced once.
 * Debug: window.__weather.set('rain' | 'clear' | 'gathering' | 'clearing').
 */
const RAIN_TOLD_KEY = 'vc-rain-told-v1', SNOW_TOLD_KEY = 'vc-snow-told-v1';
/** Says what it means that it falls, the first time ever. */
const tellOnce = (key: string, title: string, detail: string): void => {
  try {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, '1');
  } catch { /* storage unavailable: tell anyway */ }
  useGroveStore.getState().announce({ kind: 'discovery', title, detail });
};

const pick = ([a, b]: [number, number]) => a + Math.random() * (b - a);

export const WeatherDirector: React.FC = () => {
  /** `rain` is all that falls, `share` how much of it as snow (below 0: not asked yet). */
  const levels = useRef({ overcast: useWeatherStore.getState().overcast, rain: useWeatherStore.getState().rain + useWeatherStore.getState().snow, sync: 0, share: -1, cold: 0, asked: 0, x: 0, z: 0 });

  useEffect(() => {
    const api = {
      /** `hold` keeps the phase until set again; `instant` skips the ease to its sky and rain levels. */
      set: (phase: WeatherPhase, opts: { hold?: boolean; instant?: boolean } = {}) => {
        const remaining = opts.hold ? 1e9 : pick(WEATHER_PHASES[phase]);
        useWeatherStore.getState().setPhase(phase, remaining);
        useWeatherStore.setState({ heavy: 1 });
        // Directly too: the frame loop only notices a store change of phase.
        clock.current = { phase, remaining, heavy: 1 };
        if (opts.instant) {
          const t = PHASE_TARGETS[phase];
          levels.current.overcast = t.overcast;
          levels.current.rain = t.rain;
        }
      },
      get: () => useWeatherStore.getState(),
    };
    (window as unknown as { __weather?: typeof api }).__weather = api;
    return () => {
      delete (window as unknown as { __weather?: typeof api }).__weather;
      // The weather stays with the land that is left: the next one is not seen through its snow.
      sharedUniforms.uOvercast.value = sharedUniforms.uRain.value = sharedUniforms.uSnowfall.value = 0;
      useWeatherStore.setState({ phase: 'clear', remaining: pick(WEATHER_PHASES.clear), heavy: 1, overcast: 0, rain: 0, snow: 0 });
    };
  }, []);

  useEffect(() => useWeatherStore.subscribe((s, prev) => {
    if (s.rain > 0.1 && prev.rain <= 0.1) tellOnce(RAIN_TOLD_KEY, 'Rain', 'A heavy rain puts out fires and torches in the open');
    if (s.snow > 0.1 && prev.snow <= 0.1) tellOnce(SNOW_TOLD_KEY, 'Snow', 'It covers every track, yours too');
  }), []);

  // The countdown lives here (writing the store every frame would re-render
  // its subscribers); the store is synced a few times a second.
  const clock = useRef<{ phase: WeatherPhase; remaining: number; /** How heavy this shower is. */ heavy: number }>({ phase: 'clear', remaining: pick(WEATHER_PHASES.clear), heavy: 1 });

  useFrame((_st, delta) => {
    const dt = Math.min(delta, 0.1);
    const c = clock.current;
    const w = useWeatherStore.getState();
    if (w.phase !== c.phase && w.remaining !== c.remaining) { c.phase = w.phase; c.remaining = w.remaining; c.heavy = w.heavy; } // set externally (debug)
    const l = levels.current;
    l.asked -= dt;
    // Set down somewhere else (the start, a long fall home): the weather there, at once.
    const far = Math.hypot(playerState.x - l.x, playerState.z - l.z) > 40;
    if (far) l.share = -1;
    if (l.asked <= 0 || far) { l.asked = 1; l.x = playerState.x; l.z = playerState.z; l.cold = snowShare(BiomeManager.getGround(playerState.x, playerState.z).climate.temp); }
    l.share = l.share < 0 ? l.cold : l.share + (l.cold - l.share) * (1 - Math.exp(-dt / 5));
    c.remaining -= dt * paceOf(c.phase, l.share);
    if (c.remaining <= 0) {
      c.phase = NEXT_PHASE[c.phase];
      c.remaining = pick(WEATHER_PHASES[c.phase]);
      if (c.phase === 'rain') c.heavy = showerStrength(Math.random());
    }
    const target = PHASE_TARGETS[c.phase];
    const step = (cur: number, to: number, perSecond: number) => cur + Math.sign(to - cur) * Math.min(Math.abs(to - cur), perSecond * dt);
    l.overcast = step(l.overcast, target.overcast, 1 / 40);
    l.rain = step(l.rain, target.rain * c.heavy, 1 / 25);
    sharedUniforms.uOvercast.value = l.overcast;
    const snow = l.rain * l.share, rain = l.rain - snow;
    sharedUniforms.uRain.value = rain;
    sharedUniforms.uSnowfall.value = snow;
    l.sync += dt;
    if (c.phase !== w.phase || l.sync > 0.25) {
      l.sync = 0;
      useWeatherStore.setState({ phase: c.phase, remaining: c.remaining, heavy: c.heavy, overcast: l.overcast, rain, snow });
    }
  });

  return null;
};
