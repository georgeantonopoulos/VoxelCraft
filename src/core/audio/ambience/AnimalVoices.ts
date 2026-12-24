/**
 * Voices of animals, synthesised (no samples), each coming from where the animal is.
 *
 * A wolf's howl is nearly a pure tone: it leaps up, holds, and slides down at
 * the end, with a few weak overtones, a slow waver and some breath. In a pack
 * no two hold the same note, and each lets its note slip when another meets it:
 * that is why a few wolves sound like many. Far off, the overtones go first.
 */
export interface AnimalVoice {
  ctx: AudioContext;
  /** Dry output (ProceduralAmbience's underwater muffle), and the room or valley it rings in. */
  out: AudioNode;
  reverb: AudioNode;
  noise: AudioBuffer;
  rand: () => number;
}

export interface Howl { x: number; y: number; z: number; /** The wolf's own: 0..1, high or low. */ seed: number; /** How long it lasts (s). */ seconds: number; /** Metres from the listener. */ away: number; loudness: number }

/** Pitch (Hz) through one howl, `n` steps: up, held with a waver, a slip to another note, and down. */
export const howlPitch = (seed: number, rand: () => number, n = 96): Float32Array => {
  const base = 330 + 210 * seed, slip = rand() < 0.6 ? 0.45 + rand() * 0.25 : 2, to = rand() < 0.5 ? 0.84 : 1.12, rate = 3.2 + rand() * 2, end = 0.62 + rand() * 0.15;
  const s = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  let shake = 0;
  return Float32Array.from({ length: n }, (_, i) => {
    shake = shake * 0.7 + (rand() - 0.5) * 0.006; // no throat holds a note quite still
    const u = i / (n - 1);
    const rise = 0.58 + 0.42 * s(0, 0.16, u), over = 1 + 0.05 * s(0.08, 0.17, u) * (1 - s(0.18, 0.36, u));
    const hold = 1 + (to - 1) * s(slip, slip + 0.05, u), fall = 1 - (1 - end) * s(0.78, 1, u);
    return base * rise * over * hold * fall * (1 + 0.007 * Math.sin(u * rate * Math.PI * 2 * 2) * s(0.2, 0.4, u) + shake);
  });
};

export function playHowl(v: AnimalVoice, h: Howl): void {
  const { ctx, rand } = v, t = ctx.currentTime + 0.02, far = Math.min(1, h.away / 160);
  const voice = ctx.createOscillator();
  voice.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0, 0, 0]), new Float32Array([0, 1, 0.24, 0.12, 0.035, 0.015])));
  voice.frequency.setValueCurveAtTime(howlPitch(h.seed, rand), t, h.seconds);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.55, t + h.seconds * 0.1);
  env.gain.linearRampToValueAtTime(1, t + h.seconds * 0.3);
  env.gain.linearRampToValueAtTime(0.8, t + h.seconds * 0.72);
  env.gain.linearRampToValueAtTime(0.0001, t + h.seconds);
  // Breath, only heard close by.
  const breath = ctx.createBufferSource(), airy = ctx.createBiquadFilter(), hush = ctx.createGain();
  breath.buffer = v.noise; breath.loop = true;
  airy.type = 'bandpass'; airy.frequency.value = 900 + 500 * h.seed; airy.Q.value = 1.2;
  hush.gain.value = 0.05 * (1 - far);
  // The air between takes the high notes away.
  const air = ctx.createBiquadFilter();
  air.type = 'lowpass'; air.frequency.value = 3600 - 2700 * far; air.Q.value = 0.3;
  const from = ctx.createPanner();
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = 18; from.rolloffFactor = 0.8; from.maxDistance = 400;
  from.positionX.value = h.x; from.positionY.value = h.y + 0.9; from.positionZ.value = h.z;
  const level = ctx.createGain(), ring = ctx.createGain();
  level.gain.value = 0.095 * h.loudness;
  ring.gain.value = 4 + 6 * far; // out here it is the hills that answer
  voice.connect(env);
  breath.connect(airy).connect(hush).connect(env);
  env.connect(air).connect(level).connect(from).connect(v.out);
  from.connect(ring).connect(v.reverb);
  voice.start(t); voice.stop(t + h.seconds + 0.05);
  breath.start(t, rand() * 0.2); breath.stop(t + h.seconds + 0.05);
  voice.onended = () => { from.disconnect(); ring.disconnect(); };
}
