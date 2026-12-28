import type { AnimalVoice } from './AnimalVoices';

/** `answer`: a light changes colour; `comes`, `plays`, `goes`: the three parts of a visit; `hush`: it is cut short. `lasts` and `beat` in seconds. */
export interface VisitorHeard { x: number; y: number; z: number; part: 'answer' | 'comes' | 'plays' | 'goes' | 'hush'; lasts?: number; beat?: number; step?: number }

/** No part, its echo included, is heard longer than this (s). */
export const VISITOR_LASTS = 40;

/** Over the shell's own low note: no tune of anyone's, a slow climb that never quite closes. */
const LOW = 87, STEPS = [4, 6, 4.5, 8, 6, 9, 5.333, 12, 9, 8, 13.5, 6, 12, 10.667] as const;

/** Gives back how to silence it: a part is long, and the world may be left in the middle of it. */
export function playVisitor(v: AnimalVoice, h: VisitorHeard): () => void {
  const { ctx } = v, t = ctx.currentTime + 0.02, level = ctx.createGain(), send = ctx.createGain();
  let into: AudioNode = level, from: PannerNode | null = null;
  if (h.part === 'plays' || h.part === 'comes') {
    from = ctx.createPanner();
    from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = 30; from.rolloffFactor = 0.7;
    from.positionX.value = h.x; from.positionY.value = h.y; from.positionZ.value = h.z;
    level.connect(from).connect(v.out);
  } else level.connect(v.out);
  send.gain.value = 2.2; (from ?? level).connect(send).connect(v.reverb);
  into = level;
  const till = (end: number): void => {
    const clock = ctx.createConstantSource(), dumb = ctx.createGain();
    dumb.gain.value = 0; clock.connect(dumb).connect(level); clock.start(t); clock.stop(end);
    clock.onended = () => { level.disconnect(); from?.disconnect(); send.disconnect(); };
  };
  const tone = (f: number, at: number, up: number, down: number, much: number, type: OscillatorType = 'sine', to = f): void => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, at); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, at + up + down);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(much, at + up); g.gain.exponentialRampToValueAtTime(0.0001, at + up + down);
    o.connect(g).connect(into); o.start(at); o.stop(at + up + down + 0.03);
  };
  /** Glass: the partials of a struck bowl. */
  const glass = (f: number, at: number, much: number, rings: number): void => {
    tone(f, at, 0.012, rings, much); tone(f * 2.76, at, 0.006, rings * 0.45, much * 0.3); tone(f * 5.4, at, 0.004, rings * 0.2, much * 0.12); tone(f * 1.003, at, 0.05, rings * 1.1, much * 0.6);
  };

  if (h.part === 'answer') {
    level.gain.value = 0.045;
    const f = LOW * STEPS[(h.step ?? 0) % STEPS.length];
    glass(f, t, 1, 3.4); glass(f * 1.5, t + 0.42, 0.6, 3.6);
    till(t + 6);
  } else if (h.part === 'comes') {
    const lasts = h.lasts ?? 13;
    level.gain.value = 0.09;
    // From nothing: a chord that leans in, and air that is pushed aside.
    for (const [k, much] of [[1, 0.5], [1.5, 0.4], [2, 0.32], [3, 0.2], [4.5, 0.12], [6, 0.08]] as const) tone(LOW * k * 1.12, t, lasts * 0.86, lasts * 0.3, much, k < 3 ? 'triangle' : 'sine', LOW * k);
    const air = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    air.buffer = v.noise; air.loop = true; f.type = 'bandpass'; f.Q.value = 1.1; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(180, t + lasts * 0.62);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + lasts * 0.5); g.gain.linearRampToValueAtTime(0, t + lasts * 0.72);
    air.connect(f).connect(g).connect(into); air.start(t); air.stop(t + lasts);
    till(t + lasts * 1.2);
  } else if (h.part === 'plays') {
    const lasts = h.lasts ?? 21, beat = h.beat ?? 0.75;
    level.gain.value = 0.085;
    // It stands on a hum that is felt more than heard.
    for (const [f, much, wob] of [[LOW / 2, 0.8, 0.31], [LOW * 0.503, 0.55, 0.47], [LOW, 0.3, 0.7], [LOW * 1.5, 0.12, 0.23]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f; l.frequency.value = wob; lg.gain.value = much * 0.35;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(much, t + 2); g.gain.setValueAtTime(much, t + lasts - 0.3); g.gain.linearRampToValueAtTime(0, t + lasts);
      const shut = ctx.createGain(); shut.gain.setValueAtTime(1, t); shut.gain.setValueAtTime(1, t + lasts - 0.3); shut.gain.linearRampToValueAtTime(0, t + lasts);
      l.connect(lg).connect(g.gain); o.connect(g).connect(shut).connect(into); o.start(t); l.start(t); o.stop(t + lasts); l.stop(t + lasts);
    }
    for (let i = 0; i * beat < lasts - 1; i++) {
      const at = t + i * beat, u = (i * beat) / lasts, f = LOW * STEPS[i % STEPS.length];
      if (i % 4 !== 3 || u > 0.5) glass(f, at, 0.42 + 0.3 * u, 1.8);
      // Later there are two of them, then three.
      if (u > 0.34 && i % 2) glass(f * 1.5, at + beat / 2, 0.3, 1.4);
      if (u > 0.66) glass(f * 2, at + beat / 4, 0.2, 0.9);
    }
    till(t + lasts + 2.5);
  } else {
    level.gain.value = 0.15;
    // The land lets go of it: a crack, then a deep blow that rolls away.
    const air = (kind: BiquadFilterType, f0: number, f1: number, much: number, at: number, down: number): void => {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = v.noise; s.loop = true; f.type = kind; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + down);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(much, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + down);
      s.connect(f).connect(g).connect(into); s.start(at); s.stop(at + down + 0.05);
    };
    tone(210, t, 0.02, 0.24, 0.35, 'sawtooth', 5200);
    air('highpass', 1200, 7000, 0.5, t + 0.05, 0.28);
    tone(74, t + 0.13, 0.012, 2.2, 1, 'sine', 24);
    air('lowpass', 900, 60, 0.9, t + 0.13, 2.8);
    till(t + 5);
  }
  return () => { level.gain.cancelScheduledValues(ctx.currentTime); level.gain.setTargetAtTime(0, ctx.currentTime, 0.15); };
}
