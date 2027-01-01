import type { AnimalVoice } from './AnimalVoices';

/** Seconds from the hand going up to the first breath, and until the shell is silent. */
export const BREATH = 0.45, CONCH_SECONDS = 5.2;
const LOUD = 0.048;

/**
 * A great shell, blown: lips buzz against the worn tip and the winding tube
 * answers. It starts as a growl below its own note, breaks up into it, swells,
 * and sinks away. Two voices a hair apart beat against each other, and one an
 * octave down growls under them. Gives back how to silence it.
 */
export function playConch(v: AnimalVoice): () => void {
  const { ctx, rand } = v, t = ctx.currentTime + BREATH, lasts = CONCH_SECONDS - BREATH - 0.15, n = 160, note = 174 * (0.985 + rand() * 0.03);
  const level = ctx.createGain(), send = ctx.createGain();
  level.gain.value = LOUD; send.gain.value = 2.6;
  level.connect(v.out); level.connect(send).connect(v.reverb);

  const over = (f: (u: number, s: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i / (n - 1), (i / (n - 1)) * lasts));
  let drift = 0;
  const pitch = over((u, s) => {
    drift = drift * 0.86 + (rand() - 0.5) * 0.006;
    const breaks = 1 / (1 + Math.exp(-(s - 0.62) * 13)); // the note catches
    const rises = 1 + 0.045 * Math.min(1, Math.max(0, (s - 1.4) / 1.3)), sinks = 1 - 0.2 * Math.max(0, (u - 0.8) / 0.2) ** 1.7;
    return note * (0.7 + 0.3 * breaks) * rises * sinks * (1 + drift + 0.007 * Math.sin(s * 27) * Math.min(1, s / 2.4));
  });
  const loud = over((u, s) => Math.min(1, s / 0.16) * (0.42 + 0.58 * Math.min(1, s / 2.1)) * (1 - 0.35 * Math.exp(-(((s - 0.6) / 0.08) ** 2))) * Math.min(1, (1 - u) / 0.24) ** 1.4 * (1 + 0.1 * Math.sin(s * 27 + 1)));
  const opens = over((u, s) => 380 + 1500 * Math.min(1, s / 2.3) ** 1.5 * Math.min(1, (1 - u) / 0.3) + 160 * Math.sin(s * 27));

  const env = ctx.createGain(), lid = ctx.createBiquadFilter();
  env.gain.value = 0; env.gain.setValueCurveAtTime(loud, t, lasts);
  lid.type = 'lowpass'; lid.Q.value = 0.9; lid.frequency.setValueCurveAtTime(opens, t, lasts);
  lid.connect(env);
  // The tube rings where a tube of its length would.
  for (const [f, q, g] of [[note * 2, 5, 7], [note * 3.05, 6, 5], [690, 3, 5]] as const) {
    const b = ctx.createBiquadFilter();
    b.type = 'peaking'; b.frequency.value = f; b.Q.value = q; b.gain.value = g;
    env.connect(b).connect(level);
  }

  // Lips: more bite than a sine, less than a saw.
  const real = new Float32Array(20), imag = new Float32Array(20);
  for (let k = 1; k < 20; k++) imag[k] = (1 / k ** 1.18) * (k % 2 ? 1 : 0.8);
  const lips = ctx.createPeriodicWave(real, imag);
  const voices: AudioScheduledSourceNode[] = [];
  for (const [times, much] of [[1, 0.34], [1.0065, 0.24], [0.5, 0.17], [1.5, 0.05]] as const) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.setPeriodicWave(lips); o.frequency.setValueCurveAtTime(pitch.map((p) => p * times), t, lasts); g.gain.value = much;
    o.connect(g).connect(lid); voices.push(o);
  }
  // The growl: the breath tears the note about thirty times a second, most at its start.
  const tears = ctx.createOscillator(), deep = ctx.createGain();
  tears.frequency.setValueAtTime(24, t); tears.frequency.linearRampToValueAtTime(37, t + lasts);
  deep.gain.setValueAtTime(0.42, t); deep.gain.linearRampToValueAtTime(0.1, t + 1.6); deep.gain.linearRampToValueAtTime(0.3, t + lasts);
  tears.connect(deep).connect(env.gain); voices.push(tears);
  const air = ctx.createBufferSource(), airy = ctx.createBiquadFilter(), hush = ctx.createGain();
  air.buffer = v.noise; air.loop = true; airy.type = 'bandpass'; airy.frequency.value = 950; airy.Q.value = 0.6; hush.gain.value = 0.055;
  air.connect(airy).connect(hush).connect(env); voices.push(air);
  // The tearing must not open what the envelope has shut.
  const gate = level.gain;
  gate.setValueAtTime(0, ctx.currentTime); gate.setValueAtTime(0, t); gate.linearRampToValueAtTime(LOUD, t + 0.06);
  gate.setValueAtTime(LOUD, t + lasts - 0.3); gate.linearRampToValueAtTime(0, t + lasts);
  for (const s of voices) { s.start(t); s.stop(t + lasts + 0.02); }
  voices[0].onended = () => { level.disconnect(); send.disconnect(); };
  return () => { gate.cancelScheduledValues(ctx.currentTime); gate.setTargetAtTime(0, ctx.currentTime, 0.15); };
}
