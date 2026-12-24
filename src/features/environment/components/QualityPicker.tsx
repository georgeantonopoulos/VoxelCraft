import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { gpuEngine } from '@core/gpu/gpu';
import { useSettingsStore } from '@/state/SettingsStore';
import { warmAgain } from './SceneWarmup';
import { qualityFor, quickest, type FrameTime } from '../logic/pickQuality';

/** Frames in a burst, sent back to back and waited for once. In short bursts the graphics chip never gets up to speed: with 4 a frame seemed to take twice as long. */
const BURST = 12;
const BURSTS = 4;
/** A slow computer is known after a burst or two. */
const LONGEST_MS = 1800;

/**
 * Behind the start screen of the very first start: times a few frames and sets
 * the quality for this computer. Never again after that, and never once the
 * player has touched the picture settings (`SettingsStore.qualityBy`).
 */
export const QualityPicker: React.FC<{ onPicked: () => void }> = ({ onPicked }) => {
  const get = useThree((s) => s.get);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const mine = () => useSettingsStore.getState().qualityBy === 'default';
      while (!gone && mine() && document.hidden) await new Promise((r) => window.setTimeout(r, 300));
      if (gone) return;
      if (mine()) {
        const { gl, scene, camera, advance, clock } = get();
        const engine = gpuEngine();
        const done = () => engine.finished(gl as unknown as Parameters<typeof engine.finished>[0]);
        const bursts: FrameTime[] = [];
        try {
          await done();
          const began = performance.now();
          for (let i = 0; i < BURSTS && !gone && performance.now() - began < LONGEST_MS; i++) {
            const t = performance.now();
            // Hardly any time passes in the world, so its clock never runs ahead of the frames that follow.
            for (let n = 0; n < BURST; n++) advance(clock.elapsedTime + 0.0005, true);
            const sent = performance.now();
            await done();
            bursts.push({ all: (performance.now() - t) / BURST, processor: (sent - t) / BURST });
          }
          if (!gone && mine()) {
            const preset = qualityFor(quickest(bursts)), was = useSettingsStore.getState().qualityPreset;
            useSettingsStore.getState().pickQuality(preset);
            (window as unknown as { __qualityPicked?: object }).__qualityPicked = { preset, bursts: bursts.map((b) => `${b.all.toFixed(1)} (${b.processor.toFixed(1)})`) };
            // Another look may need other shaders: they are made before anyone steps in.
            if (preset !== was) {
              await new Promise((r) => window.setTimeout(r, 200));
              await warmAgain(gl, scene, camera);
            }
          }
        } catch (e) {
          console.warn('[QualityPicker] could not time a frame; the quality stays as it is', e);
        }
      }
      if (!gone) onPicked();
    })();
    return () => { gone = true; };
  }, [get, onPicked]);
  return null;
};
