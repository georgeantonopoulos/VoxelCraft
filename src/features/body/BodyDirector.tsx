import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { calculateOrbitAngle } from '@core/graphics/celestial';
import { playerState } from '@core/player/PlayerState';
import { isIdling } from '@core/graphics/FrameLimiter';
import { useCommandStore } from '@state/CommandStore';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { useWeatherStore } from '@state/WeatherStore';
import { isSheltered } from '@features/environment/logic/shelter';
import { flameInHand, hearths } from '@features/making/fires';
import { isAsleep, sky } from '@features/rest/sleep';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { TEST } from '@/testing/testMode';
import { bindBody, body } from './body';
import { BreathMist, puff } from './BreathMist';
import { coldAir, fireWarmth, type Around } from './wellbeing';

const sound = (kind: 'heart' | 'gasp' | 'shiver' | 'growl', loudness: number): void => { window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind, loudness } })); };

/**
 * Asks the world how the body fares (`wellbeing.ts`) and lets it be heard and seen:
 * a heart that beats louder as the air goes, breath that shows in the cold, a
 * shiver, a stomach. Mounted after the Player. In test mode the body stays well
 * until `__body.live(true)`.
 */
export const BodyDirector: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const { world, rapier } = useRapier();
  const around = useRef<Around>({ under: false, inWater: false, temp: 0.2, night: 0, rain: 0, snow: 0, covered: false, underground: 0, fire: 0, torch: false, running: false });
  const work = useRef({ live: !TEST, look: 0, cold: 0, heart: 0, beat: 1, breath: 0, shiver: 0, growl: 40, asleep: false, x: 0, z: 0, speed: 0, held: {} as Partial<Around> });

  useEffect(() => bindBody(seed, worldType), [seed, worldType]);
  useEffect(() => {
    const w = work.current;
    // For checks, in the built game too. `around({ temp: -0.6 })` holds a value until `around({})`.
    (window as unknown as { __body?: unknown }).__body = {
      live: (on: boolean) => { w.live = on; }, around: (held: Partial<Around>) => { w.held = held; w.look = 0; },
      set: (to: Partial<Record<'air' | 'warmth' | 'fed' | 'wet', number>>) => { Object.assign(body, to); },
      get: () => ({ air: body.air, warmth: body.warmth, fed: body.fed, wet: body.wet, spent: body.spent, gasp: body.gasp, breathless: body.breathless, chilled: body.chilled, hungry: body.hungry, pace: body.pace(0), around: { ...around.current } }),
    };
  }, []);

  useFrame((_, delta) => {
    const w = work.current, a = around.current, dt = Math.min(delta, 0.1), { x, y, z } = playerState;
    if (dt > 0) { w.speed += (Math.min(12, Math.hypot(x - w.x, z - w.z) / dt) - w.speed) * Math.min(1, dt * 2); w.x = x; w.z = z; }
    // Lying in a bed, the night goes by at once.
    const asleep = isAsleep();
    if (w.asleep && !asleep) body.slept();
    w.asleep = asleep;
    if (!w.live || asleep || isIdling() || useCommandStore.getState().flying) { body.beat = body.shiver = 0; return; }

    const env = useEnvironmentStore.getState();
    a.under = env.isUnderwater;
    if ((w.look -= dt) <= 0) {
      w.look = 1;
      const now = sky.now?.(), weather = useWeatherStore.getState();
      a.inWater = terrainRuntime.isLiquidAtWorld(x, y, z);
      a.temp = BiomeManager.getGround(x, z).climate.temp;
      const sun = now && now.speed > 0 ? Math.cos(calculateOrbitAngle(now.t, now.speed)) : 1;
      a.night = Math.min(1, Math.max(0, 0.5 - sun * 2.5));
      a.rain = weather.rain; a.snow = weather.snow;
      a.covered = isSheltered(world, rapier, x, y + 0.7, z);
      a.underground = env.undergroundBlend;
      a.fire = hearths().reduce((most, f) => Math.max(most, fireWarmth(Math.hypot(f.x - x, f.y - y, f.z - z))), 0);
      a.torch = flameInHand();
      a.running = w.speed > 5.5;
      Object.assign(a, w.held);
      w.cold = coldAir(a);
    }
    const gasping = body.gasp;
    body.step(dt, a);
    if (body.gasp > gasping + 0.2) sound('gasp', 0.5 + 0.5 * body.gasp);

    // The heart: heard, and seen as a darkness that comes and goes with it.
    const short = body.breathless;
    w.beat += dt;
    if (short > 0.06 && (w.heart -= dt) <= 0) { w.heart = 1.05 - 0.5 * short; w.beat = 0; sound('heart', 0.25 + 0.75 * short); }
    body.beat = short > 0.06 ? Math.exp(-w.beat * 5) : 0;

    // Breath in cold air, quicker after running or gasping; it trembles when one is cold.
    const { chilled } = body;
    if (!a.under && (w.cold > 0.3 || body.gasp > 0.3) && (w.breath -= dt) <= 0) {
      w.breath = (3.9 - 1.3 * chilled) / (1 + 0.8 * Math.min(1, w.speed / 8) + 1.6 * body.gasp);
      if (w.cold > 0.3) puff(Math.min(1, w.cold + 0.25));
      if (body.gasp > 0.3) sound('gasp', 0.35 * body.gasp);
      else if (chilled > 0.35) { sound('shiver', chilled); w.shiver = 1; }
    }
    w.shiver = Math.max(0, w.shiver - dt / 1.1);
    const t = performance.now() / 1000;
    body.shiver = chilled * w.shiver * (Math.sin(t * 57) * 0.6 + Math.sin(t * 83 + 1) * 0.4);

    if (body.hungry > 0.12 && !a.under && (w.growl -= dt) <= 0) { w.growl = 55 + Math.random() * 60 - 25 * body.hungry; sound('growl', 0.4 + 0.6 * body.hungry); }
  });
  return <BreathMist />;
};
