import { WHISTLE_SECONDS } from '@core/audio/ambience/MadeSounds';

let blown = -1e9;
/** The player blows the whistle; the animals hear it through `vc-audio-whistle` (WildlifeManager). */
export const blowWhistle = (): void => {
  const now = performance.now();
  if (now - blown < WHISTLE_SECONDS * 1000 + 250) return;
  blown = now;
  window.dispatchEvent(new CustomEvent('vc-audio-whistle'));
};
