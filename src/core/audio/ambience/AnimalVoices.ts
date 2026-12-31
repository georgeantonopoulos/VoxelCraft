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

/** Bats near by: how many wings are let loose or go past, and how many of them have something to say. */
export interface BatsHeard { x: number; y: number; z: number; wings: number; voices: number }

/** Leathery wings, a flutter of soft beats; and their quarrels, high and thin (the calls they hunt by nobody can hear). */
export function playBats(v: AnimalVoice, h: BatsHeard): void {
  const { ctx, rand } = v, t = ctx.currentTime + 0.01;
  const from = ctx.createPanner(), ring = ctx.createGain();
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = 2.2; from.rolloffFactor = 1.3; from.maxDistance = 60;
  from.positionX.value = h.x; from.positionY.value = h.y; from.positionZ.value = h.z;
  ring.gain.value = 1.2;
  from.connect(v.out); from.connect(ring).connect(v.reverb);
  let last: AudioScheduledSourceNode | null = null, end = 0;
  const keep = (n: AudioScheduledSourceNode, stop: number): void => { n.stop(stop); if (stop > end) { end = stop; last = n; } };
  for (let i = 0; i < Math.min(3, h.wings); i++) {
    const skin = ctx.createBufferSource(), body = ctx.createBiquadFilter(), beat = ctx.createGain(), at = t + rand() * 0.12, gap = 0.075 + rand() * 0.03, beats = 4 + Math.floor(rand() * 5);
    skin.buffer = v.noise; skin.loop = true;
    body.type = 'bandpass'; body.frequency.value = 420 + rand() * 380; body.Q.value = 0.8;
    beat.gain.setValueAtTime(0.0001, at);
    for (let k = 0; k < beats; k++) {
      const loud = 0.085 * Math.sin(((k + 0.7) / beats) * Math.PI) * (0.7 + 0.5 * rand()) + 0.001;
      beat.gain.linearRampToValueAtTime(loud, at + k * gap + 0.016);
      beat.gain.exponentialRampToValueAtTime(0.0008, at + (k + 0.86) * gap);
    }
    skin.connect(body).connect(beat).connect(from);
    skin.start(at, rand() * 0.2); keep(skin, at + beats * gap + 0.03);
  }
  for (let i = 0; i < Math.min(3, h.voices); i++) {
    let at = t + rand() * 0.3;
    for (let k = 1 + Math.floor(rand() * 4); k > 0; k--) {
      const o = ctx.createOscillator(), g = ctx.createGain(), high = 6200 + rand() * 2600, long = 0.018 + rand() * 0.03;
      o.type = 'triangle';
      o.frequency.setValueAtTime(high, at); o.frequency.exponentialRampToValueAtTime(high * (0.62 + rand() * 0.2), at + long);
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.010 + rand() * 0.008, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0002, at + long);
      o.connect(g).connect(from);
      o.start(at); keep(o, at + long + 0.01);
      at += long + 0.02 + rand() * 0.05;
    }
  }
  if (last) (last as AudioScheduledSourceNode).onended = () => { from.disconnect(); ring.disconnect(); };
  else { from.disconnect(); ring.disconnect(); }
}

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

/** A short call near by: a deer's bark, a boar's huff, the thin note of a small bird that has seen you; and what is only said to friends: a deer's mew, a boar's low grunt, a dog's whine. */
export interface Cry { what: 'bark' | 'huff' | 'seep' | 'cheep' | 'mew' | 'grunt' | 'whine' | 'chink' | 'hoot' | 'kewick' | 'croak'; x: number; y: number; z: number; /** The animal's own: 0..1, high or low. */ seed: number }

/** Each as it is made: `tone` from one pitch to another (Hz) with its wave, `breath` through a band (Hz), how long (s) and how loud. */
const CRIES = {
  // Rough, from the chest, over before one knows where it came from; it rings in the wood.
  bark: { wave: 'sawtooth', from: 500, to: 300, tone: 0.34, band: 780, breath: 0.6, q: 1.1, rough: 62, rise: 0.012, lasts: 0.21, loud: 0.2, near: 9, ring: 1.6 },
  // Hardly a voice: air pushed hard through a wide snout.
  huff: { wave: 'sawtooth', from: 105, to: 66, tone: 0.3, band: 430, breath: 1.5, q: 0.7, rough: 31, rise: 0.03, lasts: 0.36, loud: 0.1, near: 7, ring: 0.5 },
  seep: { wave: 'sine', from: 7650, to: 7350, tone: 0.1, band: 7500, breath: 0, q: 6, rough: 0, rise: 0.05, lasts: 0.3, loud: 1.2, near: 8, ring: 0.6 },
  /** The young in the nest, all at once, for whoever brings something. */
  cheep: { wave: 'sine', from: 5900, to: 4300, tone: 0.1, band: 5000, breath: 0, q: 6, rough: 0, rise: 0.012, lasts: 0.085, loud: 0.8, near: 4, ring: 0.3 },
  /** Small birds that have found an owl: short, hard, again and again. */
  chink: { wave: 'sine', from: 3500, to: 4600, tone: 0.1, band: 4000, breath: 0, q: 6, rough: 0, rise: 0.004, lasts: 0.075, loud: 0.55, near: 9, ring: 0.5 },
  mew: { wave: 'triangle', from: 640, to: 455, tone: 0.5, band: 1100, breath: 0.12, q: 1.2, rough: 0, rise: 0.06, lasts: 0.42, loud: 0.07, near: 4, ring: 0.4 },
  grunt: { wave: 'sawtooth', from: 92, to: 74, tone: 0.32, band: 380, breath: 0.5, q: 0.8, rough: 24, rise: 0.04, lasts: 0.3, loud: 0.07, near: 4, ring: 0.3 },
  whine: { wave: 'triangle', from: 1180, to: 760, tone: 0.42, band: 1900, breath: 0.1, q: 1.4, rough: 0, rise: 0.09, lasts: 0.5, loud: 0.045, near: 4, ring: 0.4 },
} as const;

/** A tawny owl: a long note, a wait, then a short one and a long one that trembles; or the sharp two notes of the other of a pair. Seconds, length, pitch at both ends, how much it trembles, how loud. */
const OWL_CALLS = {
  hoot: [[0, 0.85, 770, 725, 0, 0.9], [2.35, 0.09, 700, 705, 0, 0.35], [2.62, 1.35, 735, 700, 1, 1]],
  kewick: [[0, 0.1, 900, 1250, 0, 0.45], [0.12, 0.3, 1500, 1050, 0, 0.7]],
} as const;
export function playOwl(v: AnimalVoice, h: Cry & { what: 'hoot' | 'kewick' }): void {
  const { ctx, rand } = v, t0 = ctx.currentTime + 0.02, own = 0.94 + 0.12 * h.seed;
  const level = ctx.createGain(), from = ctx.createPanner(), ring = ctx.createGain(), mouth = ctx.createBiquadFilter();
  level.gain.value = h.what === 'hoot' ? 0.034 : 0.055; mouth.type = 'lowpass'; mouth.frequency.value = h.what === 'hoot' ? 1150 : 3400;
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = 14; from.rolloffFactor = 0.9; from.maxDistance = 300;
  from.positionX.value = h.x; from.positionY.value = h.y + 0.3; from.positionZ.value = h.z; ring.gain.value = 1.8;
  mouth.connect(level).connect(from).connect(v.out); from.connect(ring).connect(v.reverb);
  let last: OscillatorNode | undefined;
  for (const [at, lasts, a, b, shakes, loud] of OWL_CALLS[h.what]) {
    const t = t0 + at * (0.95 + rand() * 0.1), end = t + lasts, env = ctx.createGain(), voice = ctx.createOscillator(), upper = ctx.createOscillator(), low = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(loud, t + Math.min(0.12, lasts * 0.3)); env.gain.setValueAtTime(loud, end - lasts * 0.4); env.gain.linearRampToValueAtTime(0.0001, end);
    for (const [o, k] of [[voice, 1], [upper, 2]] as const) { o.type = 'sine'; o.frequency.setValueAtTime(a * own * k, t); o.frequency.linearRampToValueAtTime(b * own * k, end); o.start(t); o.stop(end + 0.02); }
    low.gain.value = 0.1; voice.connect(env); upper.connect(low).connect(env); env.connect(mouth);
    if (shakes) { // it trembles, more at first, and steadies
      const shake = ctx.createOscillator(), by = ctx.createGain();
      shake.frequency.value = 13; by.gain.setValueAtTime(loud * 0.42, t); by.gain.linearRampToValueAtTime(0, end - lasts * 0.3);
      shake.connect(by).connect(env.gain); shake.start(t); shake.stop(end);
    }
    last = voice;
  }
  if (last) last.onended = () => { from.disconnect(); ring.disconnect(); mouth.disconnect(); };
}

/** A frog: its throat snaps open and shut some thirty times a second, each snap a short ring of the bubble under its chin. It starts low and closed, and opens. */
export function playCroak(v: AnimalVoice, h: Cry): void {
  const { ctx, rand } = v, own = 0.82 + 0.4 * h.seed, rate = (24 + 8 * h.seed) * (0.96 + rand() * 0.08), snaps = 11 + Math.floor(rand() * 6), t = ctx.currentTime + 0.01, end = t + snaps / rate + 0.05;
  const env = ctx.createGain(), level = ctx.createGain(), from = ctx.createPanner(), ring = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < snaps; i++) {
    const at = t + i / rate, loud = Math.sin(((i + 1.2) / (snaps + 1.4)) * Math.PI) ** 0.6 * (0.85 + rand() * 0.3);
    env.gain.setValueAtTime(0.02, at); env.gain.linearRampToValueAtTime(loud, at + 0.004); env.gain.exponentialRampToValueAtTime(0.02, at + 0.9 / rate);
  }
  env.gain.setValueAtTime(0.02, end - 0.02); env.gain.linearRampToValueAtTime(0.0001, end);
  level.gain.value = 0.055;
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = 5; from.rolloffFactor = 1.1; from.maxDistance = 120;
  from.positionX.value = h.x; from.positionY.value = h.y; from.positionZ.value = h.z; ring.gain.value = 0.7;
  env.connect(level).connect(from).connect(v.out); from.connect(ring).connect(v.reverb);
  let last: OscillatorNode | undefined;
  for (const [wave, hz, rise, loud] of [['triangle', 560, 1.22, 0.8], ['sine', 1180, 1.3, 0.55], ['sine', 1950, 1.2, 0.16]] as const) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = wave; o.frequency.setValueAtTime(hz * own, t); o.frequency.linearRampToValueAtTime(hz * own * rise, end); g.gain.value = loud;
    o.connect(g).connect(env); o.start(t); o.stop(end + 0.02); last = o;
  }
  if (last) last.onended = () => { from.disconnect(); ring.disconnect(); };
}

export function playCry(v: AnimalVoice, h: Cry): void {
  if (h.what === 'croak') { playCroak(v, h); return; }
  if (h.what === 'hoot' || h.what === 'kewick') { playOwl(v, { ...h, what: h.what }); return; }
  const { ctx, rand } = v, c = CRIES[h.what], t = ctx.currentTime + 0.01, own = 0.9 + 0.2 * h.seed + (rand() - 0.5) * 0.04, end = t + c.lasts;
  const env = ctx.createGain(), level = ctx.createGain(), from = ctx.createPanner(), ring = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + c.rise);
  env.gain.setValueAtTime(1, t + c.lasts * 0.35); env.gain.exponentialRampToValueAtTime(0.001, end);
  level.gain.value = c.loud;
  from.panningModel = 'HRTF'; from.distanceModel = 'inverse'; from.refDistance = c.near; from.rolloffFactor = 1; from.maxDistance = 200;
  from.positionX.value = h.x; from.positionY.value = h.y + (c.wave === 'sine' ? 0.1 : 0.9); from.positionZ.value = h.z;
  ring.gain.value = c.ring;
  env.connect(level).connect(from).connect(v.out);
  from.connect(ring).connect(v.reverb);
  const voice = ctx.createOscillator(), tone = ctx.createGain();
  voice.type = c.wave;
  voice.frequency.setValueAtTime(c.from * own * 0.9, t); voice.frequency.linearRampToValueAtTime(c.from * own, t + c.rise * 1.5); voice.frequency.exponentialRampToValueAtTime(c.to * own, end);
  tone.gain.value = c.tone;
  if (c.wave === 'sine') voice.connect(tone).connect(env);
  else { const mouth = ctx.createBiquadFilter(); mouth.type = 'lowpass'; mouth.frequency.value = c.band * 2; mouth.Q.value = 0.8; voice.connect(mouth).connect(tone).connect(env); }
  if (c.rough) { // a throat that rattles: the loudness shakes too fast to be heard as a beat
    const shake = ctx.createOscillator(), by = ctx.createGain();
    shake.type = 'triangle'; shake.frequency.value = c.rough * (0.9 + rand() * 0.2); by.gain.value = c.tone * 0.7;
    shake.connect(by).connect(tone.gain); shake.start(t); shake.stop(end);
  }
  if (c.breath) {
    const air = ctx.createBufferSource(), band = ctx.createBiquadFilter(), hush = ctx.createGain();
    air.buffer = v.noise; air.loop = true; band.type = 'bandpass'; band.Q.value = c.q; hush.gain.value = c.breath;
    band.frequency.setValueAtTime(c.band * 1.3 * own, t); band.frequency.exponentialRampToValueAtTime(c.band * 0.75 * own, end);
    air.connect(band).connect(hush).connect(env); air.start(t, rand() * 0.2); air.stop(end);
  }
  voice.start(t); voice.stop(end + 0.02);
  voice.onended = () => { from.disconnect(); ring.disconnect(); };
}
