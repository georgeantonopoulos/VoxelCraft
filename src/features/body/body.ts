import { Wellbeing } from './wellbeing';

/** The player's own body. `shiver`: how far it is out of place right now (-1..1), `beat`: the pulse in the eyes (0..1); both written per frame. */
export const body = Object.assign(new Wellbeing(), { shiver: 0, beat: 0 });

export const bodyKey = (seed: number, type: string) => `vc-body-v1-${seed}:${type}`;

export const loadBody = (saved: unknown): void => {
  body.reset();
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<'warmth' | 'fed' | 'wet', number>>;
  for (const k of ['warmth', 'fed', 'wet'] as const) { const v = s[k]; if (typeof v === 'number' && v >= 0 && v <= 1) body[k] = v; }
};

/** Continue finds one as cold, wet and hungry as one left. Returns what stops the saving. */
export const bindBody = (seed: number, type: string): (() => void) => {
  const key = bodyKey(seed, type);
  try { loadBody(JSON.parse(window.localStorage.getItem(key) ?? 'null')); } catch { loadBody(null); }
  const save = () => {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    try { window.localStorage.setItem(key, JSON.stringify({ warmth: r(body.warmth), fed: r(body.fed), wet: r(body.wet) })); } catch { /* storage full or blocked */ }
  };
  const id = window.setInterval(save, 5000);
  window.addEventListener('pagehide', save);
  return () => { window.clearInterval(id); window.removeEventListener('pagehide', save); save(); body.reset(); };
};
