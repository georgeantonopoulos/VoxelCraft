import type { AnimalVoice } from './AnimalVoices';

/** Sounds of small things people make: shells knocking in the wind, a whistle of antler. Synthesised, no samples. */

export interface ChimeStroke { x: number; y: number; z: number; /** Which pair of shells: 0..1, low to high. */ note: number; loudness: number }

/** How the partials of a thin shell lie over its lowest, how loud they are and how long they ring (s). */
const SHELL = [[1, 1, 0.34], [1.72, 0.55, 0.2], [2.63, 0.4, 0.13], [3.9, 0.2, 0.07]] as const;
/** Lowest tones (Hz): no scale, but no two that quarrel. */
const NOTES = [1480, 1760, 1975, 2220, 2637, 2960];

const placed = (v: AnimalVoice, at: { x: number; y: number; z: number }, near: number, loudness: number, ring: number): { into: AudioNode; end: () => void } => {
  const from = v.ctx.createPanner(), level = v.ctx.createGain(), send = v.ctx.createGain();
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = near; from.rolloffFactor = 1.1; from.maxDistance = 200;
  from.positionX.value = at.x; from.positionY.value = at.y; from.positionZ.value = at.z;
  level.gain.value = loudness; send.gain.value = ring;
  level.connect(from).connect(v.out);
  from.connect(send).connect(v.reverb);
  return { into: level, end: () => { from.disconnect(); send.disconnect(); } };
};

export function playChime(v: AnimalVoice, s: ChimeStroke): void {
  const { ctx, rand } = v, t = ctx.currentTime + 0.01, out = placed(v, s, 3, 0.05 * s.loudness, 1.6);
  const low = NOTES[Math.min(NOTES.length - 1, Math.floor(s.note * NOTES.length))] * (0.985 + rand() * 0.03);
  SHELL.forEach(([over, loud, rings], i) => {
    const o = ctx.createOscillator(), env = ctx.createGain(), lasts = rings * (0.8 + rand() * 0.5);
    o.frequency.value = low * over * (1 + (rand() - 0.5) * 0.02);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(loud, t + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + lasts);
    o.connect(env).connect(out.into);
    o.start(t); o.stop(t + lasts + 0.02);
    if (i === 0) o.onended = out.end;
  });
  // The knock itself: shell on shell.
  const knock = ctx.createBufferSource(), f = ctx.createBiquadFilter(), env = ctx.createGain();
  knock.buffer = v.noise; f.type = 'bandpass'; f.frequency.value = low * 1.9; f.Q.value = 2.5;
  env.gain.setValueAtTime(0.9, t); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
  knock.connect(f).connect(env).connect(out.into);
  knock.start(t, rand() * 0.4); knock.stop(t + 0.03);
}

/** Seconds one call lasts. */
export const WHISTLE_SECONDS = 0.95;
/** Two notes, the second falling: breath over the edge of a short tube, a little unsteady. */
export function playWhistle(v: AnimalVoice): void {
  const { ctx, rand } = v, t = ctx.currentTime + 0.02, base = 1560 * (0.985 + rand() * 0.03);
  const level = ctx.createGain(), send = ctx.createGain();
  level.gain.value = 0.075; send.gain.value = 2.4;
  level.connect(v.out); level.connect(send).connect(v.reverb);
  const tone = ctx.createOscillator(), second = ctx.createOscillator(), half = ctx.createGain(), env = ctx.createGain(), n = 80;
  const pitch = Float32Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1), up = u < 0.36 ? 0.86 + 0.14 * Math.min(1, u / 0.08) : 1.33 * (1 - 0.3 * Math.max(0, (u - 0.62) / 0.38) ** 1.6) * (0.93 + 0.07 * Math.min(1, (u - 0.36) / 0.05));
    return base * up * (1 + 0.006 * Math.sin(u * 34) + (rand() - 0.5) * 0.004);
  });
  tone.frequency.setValueCurveAtTime(pitch, t, WHISTLE_SECONDS);
  second.frequency.setValueCurveAtTime(pitch.map((p) => p * 2.01), t, WHISTLE_SECONDS);
  half.gain.value = 0.09;
  const loud = Float32Array.from({ length: n }, (_, i) => { const u = i / (n - 1); return Math.min(1, u / 0.05) * (1 - 0.75 * Math.exp(-(((u - 0.355) / 0.022) ** 2))) * Math.min(1, (1 - u) / 0.22); });
  env.gain.setValueCurveAtTime(loud, t, WHISTLE_SECONDS);
  tone.connect(env); second.connect(half).connect(env); env.connect(level);
  const breath = ctx.createBufferSource(), airy = ctx.createBiquadFilter(), hush = ctx.createGain();
  breath.buffer = v.noise; breath.loop = true;
  airy.type = 'bandpass'; airy.frequency.value = base * 1.25; airy.Q.value = 1.6;
  hush.gain.value = 0.16;
  breath.connect(airy).connect(hush).connect(env);
  for (const s of [tone, second, breath]) { s.start(t); s.stop(t + WHISTLE_SECONDS + 0.03); }
  tone.onended = () => { level.disconnect(); send.disconnect(); };
}
