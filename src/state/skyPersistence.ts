import { skyClock } from '@core/graphics/celestial';

/** The hour a land was left at, so that Continue goes on from there: how many days and nights its sky has turned. */
export const skyKey = (type: string, seed: number) => `vc-sky-v1-${seed}:${type}`;

const TURN = Math.PI * 2;

/** Sets the sky of a land to the hour it was left at; a land never entered begins in its first morning. `now`: the scene clock (s), `speed`: the sky's pace. */
export const recallSky = (type: string, seed: number, now: number, speed: number): void => {
  let turned = 0;
  try { turned = Number(JSON.parse(window.localStorage.getItem(skyKey(type, seed)) ?? '0')); } catch { /* storage blocked or spoilt */ }
  // Measured from the clock as it stands: neither the last land's nights nor the time in the menu count here.
  skyClock.ahead = speed > 0 && Number.isFinite(turned) && turned > 0 ? (turned * TURN) / speed - now : -now;
};

/** Keeps the hour saved while playing; returns a cleanup that saves once more and stops. */
export const bindSky = (type: string, seed: number, now: () => number, speed: number): (() => void) => {
  const save = () => {
    try { window.localStorage.setItem(skyKey(type, seed), JSON.stringify(+(((now() + skyClock.ahead) * speed) / TURN).toFixed(5))); } catch { /* storage full or blocked */ }
  };
  const id = window.setInterval(save, 5000);
  window.addEventListener('pagehide', save);
  return () => { window.clearInterval(id); window.removeEventListener('pagehide', save); save(); };
};
