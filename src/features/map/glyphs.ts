import { hash01 } from '@core/math/noise';
import { drift, type Line, type Pull } from './pen';

/**
 * The little pictures a hand-drawn map is made of. Each is drawn about its own
 * foot in metres on the sheet, x to the right and z down, from pulls of the pen
 * in the order a hand would make them. `cover` is the paper it hides behind it.
 */

export type Tone = 'water' | 'leaf' | 'pine' | 'sand' | 'red' | 'rock' | 'snow' | 'fire' | 'glow' | 'thatch';
/** A dab of watered colour. */
export interface Dab { tone: Tone; x: number; z: number; r: number; much: number }
export interface Picture { pulls: Pull[]; cover?: Line; dabs?: Dab[] }

/** A run of numbers for one picture, the same each time. */
export const luck = (x: number, z: number, salt: number): (() => number) => {
  let i = 0;
  return () => hash01(x, i++, z, salt);
};
type Luck = () => number;

const W = 0.85;
const pull = (line: Line, w = W): Pull => ({ line, w });
/** Points along a curve f(t), t from 0 to 1. */
const curve = (f: (t: number) => [number, number], n: number): Line => Array.from({ length: n + 1 }, (_, i) => f(i / n)).flat();
/** A pull from a to b that bows by `bow` metres. */
const bowed = (ax: number, az: number, bx: number, bz: number, bow: number, w = W): Pull => {
  const l = Math.hypot(bx - ax, bz - az) || 1, ox = -(bz - az) / l, oz = (bx - ax) / l;
  return pull(curve((t) => { const s = Math.sin(t * Math.PI) * bow; return [ax + (bx - ax) * t + ox * s, az + (bz - az) * t + oz * s]; }, 6), w);
};
/** An edge of leaves: a ring of small bumps that does not quite close. */
const crown = (r: Luck, x: number, z: number, rx: number, rz: number, bumps: number): Line => {
  const from = 0.62 + r() * 0.2, run = 0.95 + r() * 0.07;
  return curve((t) => {
    const a = (from + t * run) * Math.PI * 2, bump = Math.abs(Math.sin(t * run * Math.PI * bumps)), k = 0.84 + 0.24 * bump;
    return [x + Math.cos(a) * rx * k, z + Math.sin(a) * rz * k];
  }, bumps * (rx > 8 ? 11 : 5));
};

/** Colour goes on after the ink, with a big brush, and never quite where the line is. */
const loose = (r: Luck, tone: Tone, z: number, wide: number, much: number): Dab => ({ tone, x: (r() - 0.4) * wide * 0.9, z: z + (r() - 0.3) * wide * 0.7, r: wide * (0.8 + r() * 0.7), much: much * (0.45 + r() * 0.75) });

const oak = (r: Luck, s: number): Picture => {
  const h = (9.2 + r() * 2.8) * s, rx = 4.7 * s * (0.78 + r() * 0.5), rz = 3.9 * s * (0.85 + r() * 0.3), top = -h + rz * 0.6, line = crown(r, (r() - 0.5) * 1.4, top, rx, rz, 5 + Math.floor(r() * 4));
  return {
    cover: line,
    pulls: [pull(line), bowed(-0.45 * s, top + rz * 0.8, -0.75 * s, 0, 0.25, 0.7), bowed(0.4 * s, top + rz * 0.8, 0.7 * s, 0.1, -0.25, 0.7), bowed(-1.7 * s, 0.1, 2 * s, 0.2, -0.2, 0.55),
      bowed(rx * 0.15, top + rz * 0.5, rx * 0.72, top - rz * 0.1, 0.8, 0.6), bowed(rx * 0.05, top + rz * 0.05, rx * 0.5, top - rz * 0.42, 0.6, 0.5)],
    dabs: [loose(r, 'leaf', top, rx * 1.35, 0.6)],
  };
};
const jungle = (r: Luck, s: number): Picture => {
  const a = oak(r, s * 1.1), low = crown(r, 3.6 * s, -4.4 * s, 3.4 * s, 2.7 * s, 6);
  return { cover: a.cover, pulls: [...a.pulls, pull(low), bowed(3.6 * s, -1.8 * s, 3.8 * s, 0.2, 0.2)], dabs: [{ tone: 'leaf', x: 1.5, z: -5.5 * s, r: 8 * s, much: 0.9 }] };
};
const pine = (r: Luck, s: number): Picture => {
  const h = 12.5 * s * (0.85 + r() * 0.3), w = 3.5 * s, lean = (r() - 0.5) * 1.2, pulls: Pull[] = [bowed(lean, -h, 0, 0.3, 0.15, 0.7)];
  const rows = 4;
  for (let i = 1; i <= rows; i++) {
    const t = i / (rows + 0.6), z = -h * (1 - t), x = lean * (1 - t), out = w * (0.25 + 0.75 * t);
    pulls.push(bowed(x, z - 1.3, x - out * (0.85 + r() * 0.3), z + 1.2, 0.35), bowed(x, z - 1.3, x + out * (0.85 + r() * 0.3), z + 1.2, -0.35));
  }
  return { cover: [lean, -h, -w, -1.4, w, -1.4], pulls, dabs: [loose(r, 'pine', -h * 0.42, 5.6 * s, 0.7)] };
};
const palm = (r: Luck, s: number): Picture => {
  const h = 9 * s, lean = (r() - 0.5) * 5, pulls: Pull[] = [bowed(0, 0.2, lean, -h, lean > 0 ? 0.9 : -0.9, 0.9)];
  for (let i = 0; i < 6; i++) { const a = Math.PI * (1.02 + (i / 5) * 0.96), l = (3.6 + r()) * s, x = lean + Math.cos(a) * l, z = -h + Math.sin(a) * l * 0.55 + 1.6; pulls.push(bowed(lean, -h, x, z, Math.cos(a) > 0 ? -0.9 : 0.9, 0.7)); }
  return { pulls, dabs: [{ tone: 'leaf', x: lean, z: -h + 0.5, r: 4.5 * s, much: 0.5 }] };
};
const acacia = (r: Luck, s: number): Picture => {
  const h = 8.5 * s, rx = 6.2 * s * (0.85 + r() * 0.3), line = crown(r, 0, -h, rx, 1.9 * s, 7);
  return { cover: line, pulls: [pull(line), bowed(0, 0.2, -0.3, -h * 0.55, 0.3, 1), bowed(-0.3, -h * 0.5, -rx * 0.5, -h + 1.4 * s, 0.4, 0.7), bowed(-0.3, -h * 0.5, rx * 0.45, -h + 1.4 * s, -0.4, 0.7)], dabs: [{ tone: 'sand', x: 0, z: -h, r: rx, much: 0.5 }, { tone: 'leaf', x: 0.5, z: -h, r: rx * 0.9, much: 0.35 }] };
};
/** A column with rounded top, open at the foot. */
const column = (x: number, foot: number, top: number, w: number): Line => curve((t) => (t < 0.35 ? [x - w, foot + (top + w - foot) * (t / 0.35)] : t > 0.65 ? [x + w, top + w + (foot - top - w) * ((t - 0.65) / 0.35)] : [x - Math.cos(((t - 0.35) / 0.3) * Math.PI) * w, top + w - Math.sin(((t - 0.35) / 0.3) * Math.PI) * w]), 12);
const cactus = (r: Luck, s: number): Picture => {
  const h = 9.5 * s, w = 1.15 * s, side = r() < 0.5 ? -1 : 1, arm = (d: number, z: number, up: number): Pull => pull([d * w, z, d * (w + 1.9 * s), z + 0.2, d * (w + 2.3 * s), z - 0.6, d * (w + 2.3 * s), z - up], 1.25);
  return { cover: column(0, 0, -h, w), pulls: [pull(column(0, 0.2, -h, w)), bowed(0.1, -h + 1.8, 0.1, -1.2, 0.1, 0.45), arm(side, -h * 0.42, 2.8 * s), ...(r() < 0.6 ? [arm(-side, -h * 0.58, 2 * s)] : [])], dabs: [{ tone: 'leaf', x: 0, z: -h * 0.5, r: 3.4 * s, much: 0.45 }] };
};

/** Tall and open: a leaning stem that forks, and leaves in loose hanging clouds. */
const gum = (r: Luck, s: number): Picture => {
  const h = 11 * s, d = r() < 0.5 ? -1 : 1, clouds = [[d * 2.6, -h, 2.7], [-d * 1.9, -h * 0.86, 2.2], [d * 4.1, -h * 0.68, 1.8]].map(([x, z, w]) => crown(r, x * s, z, w * s, w * 0.62 * s, 5));
  return { cover: clouds[0], pulls: [...clouds.map((c) => pull(c)), bowed(0, 0.2, d * 1.6 * s, -h * 0.8, d * 0.5, 1), bowed(d * 0.6 * s, -h * 0.45, -d * 1.6 * s, -h * 0.72, -0.3, 0.6)], dabs: [{ tone: 'leaf', x: d * s, z: -h * 0.86, r: 4 * s, much: 0.45 }] };
};

/** The same picture drawn larger, with the same pen. */
export const larger = ({ pulls, cover, dabs }: Picture, by: number): Picture => ({
  pulls: pulls.map((p) => ({ ...p, line: p.line.map((v) => v * by), w: p.w * Math.sqrt(by) })),
  cover: cover?.map((v) => v * by),
  dabs: dabs?.map((d) => ({ ...d, x: d.x * by, z: d.z * by, r: d.r * by })),
});

/** Trees by the numbers of `TreeType`. */
export const treePicture = (kind: number, r: Luck, size: number): Picture => [oak, pine, palm, jungle, acacia, cactus, gum][kind](r, size);

/** A mountain as one draws it from the valley: a broken ridge, one side in shade. `rise` 0..1 from hill to peak. */
export const mountain = (r: Luck, wide: number, rise: number, white: boolean): Picture => {
  const h = wide * (0.42 + 0.42 * rise), left = -wide * (0.5 + r() * 0.12), right = wide * (0.48 + r() * 0.14), top = (r() - 0.5) * wide * 0.22, salt = Math.floor(r() * 1e4);
  const n = 9, rough = 1.6 + 1.8 * rise;
  // Steep under the summit and running out at the foot.
  const flank = (x: number): Line => curve((t) => {
    const fall = Math.pow(t, 0.8), jag = t > 0.06 && t < 0.97 ? rough * drift(t * 40, salt + x, 5, 11) : 0;
    return [top + (x - top) * t + jag * 0.4, -h + h * fall + jag * (1 - t * 0.6)];
  }, n);
  const l = flank(left), g = flank(right);
  const up: Line = [];
  for (let i = l.length - 2; i >= 0; i -= 2) up.push(l[i], l[i + 1]);
  // The spine that comes down toward us, and the shade behind it.
  const spine = curve((t) => [top + wide * 0.13 * Math.sin(t * 5 + salt) * t + wide * 0.05 * t, -h + h * 0.72 * t], 6);
  const pulls: Pull[] = [pull([...up, ...g.slice(2)], 1.15), pull(spine, 0.8)];
  const strokes = Math.round(4 + wide / 7);
  for (let i = 0; i < strokes; i++) {
    const t = 0.1 + (0.78 * i) / strokes + r() * 0.04, k = t * n, a = Math.min(n - 1, Math.floor(k)) * 2, f = k - a / 2;
    const x = g[a] + (g[a + 2] - g[a]) * f, z = g[a + 1] + (g[a + 3] - g[a + 1]) * f, long = wide * (0.1 + 0.14 * t + 0.05 * r());
    pulls.push(bowed(x - 0.6, z + 0.8, x - long * 0.62, z + long * 0.95, -0.5, 0.6));
  }
  for (let i = 0; i < 2; i++) { const t = 0.35 + 0.3 * i + r() * 0.1, x = left * t + top * (1 - t); pulls.push(bowed(x + 2, -h * (1 - Math.pow(t, 0.8)) + 3, x + 0.4, -h * (1 - Math.pow(t, 0.8)) + 3 + wide * 0.13, 0.4, 0.5)); }
  return {
    cover: [...up, ...g.slice(2)], pulls,
    dabs: [{ tone: white ? 'snow' : 'rock', x: wide * 0.2, z: -h * 0.36, r: wide * 0.36, much: 0.75 }, { tone: white ? 'snow' : 'rock', x: wide * 0.08, z: -h * 0.12, r: wide * 0.4, much: 0.3 }],
  };
};
/** A rise in the ground. */
export const hill = (r: Luck, wide: number): Picture => {
  const h = wide * 0.27, a = -wide * 0.5, b = wide * 0.5, line = curve((t) => [a + (b - a) * t, -h * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * t)), 0.9)], 10), pulls = [pull(line, 0.95)];
  for (let i = 0; i < 4; i++) { const t = 0.6 + 0.1 * i, x = a + (b - a) * t, z = -h * Math.sin(Math.PI * t) + 1.2; pulls.push(bowed(x, z, x + 1.6 + i * 0.3, z + 2.2 + r() * 1.6, -0.3, 0.5)); }
  return { cover: line, pulls };
};

export const tuft = (r: Luck): Picture => ({ pulls: [bowed(-0.4, 0, -1.7 - r(), -2, 0.3, 0.55), bowed(0, 0, 0.1, -2.7 - r() * 0.6, 0.1, 0.55), bowed(0.4, 0, 1.6 + r(), -1.9, -0.3, 0.55)] });
/** A scatter of sand. */
export const dots = (r: Luck, many: number, tone: Tone | null): Picture => {
  const pulls: Pull[] = [];
  for (let i = 0; i < many; i++) { const x = (r() - 0.5) * 13, z = (r() - 0.5) * 13; const l = 0.32 + r() * 0.22; pulls.push({ line: [x - l * 1.3, z, x - l * 0.5, z + 0.05, x + l * 0.6, z + 0.12, x + l * 1.5, z + 0.2], w: 1.05 + r() * 0.4 }); }
  return { pulls, dabs: tone ? [{ tone, x: 0, z: 0, r: 13, much: 0.35 }] : [] };
};
/** The lee of a dune. */
export const dune = (r: Luck): Picture => { const w = 7 + r() * 5; return { pulls: [pull(curve((t) => [(t - 0.5) * w * 2, -2.6 * Math.sin(Math.PI * Math.pow(t, 1.5))], 9), 0.75), ...[0.62, 0.72, 0.82].map((t) => bowed((t - 0.5) * w * 2, -2.6 * Math.sin(Math.PI * Math.pow(t, 1.5)) + 0.9, (t - 0.5) * w * 2 - 1, 1.2, 0.2, 0.4))] }; };
/** Snow lies here: a few flat strokes of the pen. */
export const drifted = (r: Luck): Picture => ({ pulls: [bowed(-4 - r() * 2, 0, 2 + r() * 3, -0.2, -0.9, 0.6), ...(r() < 0.6 ? [bowed(0, 2, 5 + r() * 2, 1.8, -0.6, 0.5)] : [])], dabs: r() < 0.5 ? [{ tone: 'snow', x: (r() - 0.5) * 9, z: (r() - 0.5) * 7, r: 13 + r() * 9, much: 0.2 + r() * 0.12 }] : [] });

/** Old stones on their hill. */
export const stones = (r: Luck): Picture => {
  const pulls: Pull[] = [], spots = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * Math.PI * 2 + 0.4; return [Math.cos(a) * 9, Math.sin(a) * 4.6 - 1]; }).sort((a, b) => a[1] - b[1]);
  for (const [x, z] of spots) { const h = 4.4 + r() * 2.6, w = 1 + r() * 0.5; const lean = (r() - 0.5) * 1.1;
    pulls.push(pull([x - w, z, x - w * 0.8 + lean, z - h * 0.85, x - w * 0.2 + lean, z - h, x + w * 0.75 + lean, z - h * 0.88, x + w, z - 0.1, x - w * 0.9, z + 0.2], 0.9), bowed(x + w * 0.35 + lean * 0.7, z - h + 1.5, x + w * 0.5, z - 0.8, 0.1, 0.55), bowed(x + w * 0.1 + lean * 0.5, z - h * 0.6, x + w * 0.1, z - 0.9, 0.1, 0.45)); }
  return { cover: curve((t) => [Math.cos(t * Math.PI * 2) * 11.5, Math.sin(t * Math.PI * 2) * 7.5 - 3], 14), pulls, dabs: [{ tone: 'rock', x: 1, z: -2, r: 10, much: 0.5 }] };
};
/** A hollow oak: a broken shell while it sleeps, a great tree when it is awake. */
export const hollow = (r: Luck, awake: boolean): Picture => {
  const h = awake ? 7 : 8.5, base = 4.6, neck = 3;
  const side = (d: number): Pull => pull(curve((t) => [d * (neck + (base - neck) * Math.pow(t, 2.2) * 1.6), -h + h * t], 6), 1.2);
  const mouth = pull(curve((t) => { const a = Math.PI * (1 + t); return [Math.cos(a) * 1.5, Math.sin(a) * 2.6 - 0.6]; }, 8), 1.3), dark = [-0.8, -0.2, 0.8].map((x) => bowed(x, -0.6, x, -2.7 + Math.abs(x), 0.1, 0.9));
  if (!awake) {
    const rim = pull([-neck, -h, -2.1, -h - 2.2, -1.3, -h - 0.4, -0.2, -h - 3.1, 0.8, -h - 0.7, 1.7, -h - 1.8, neck, -h], 1.1);
    return { cover: [-neck, -h, -0.2, -h - 3.1, neck, -h, base * 1.4, 0, -base * 1.4, 0], pulls: [side(-1), rim, side(1), mouth, ...dark], dabs: [{ tone: 'red', x: 0, z: -2, r: 10, much: 0.4 }] };
  }
  const line = crown(r, 0, -h - 6, 10.5, 7.6, 10), pulls = [side(-1), side(1), mouth, ...dark, pull(line, 1.2), pull(crown(r, -3, -h - 6.5, 4, 3, 5), 0.6), pull(crown(r, 4, -h - 5, 3.6, 2.7, 5), 0.6)];
  for (let i = 0; i < 7; i++) { const a = Math.PI * (1.06 + (i / 6) * 0.88), c = Math.cos(a), s = Math.sin(a); pulls.push(bowed(c * 12.6, -h - 6 + s * 9.8, c * (15 + r()), -h - 6 + s * (12.2 + r()), 0.1, 0.7)); }
  return { cover: line, pulls, dabs: [{ tone: 'glow', x: 0, z: -h - 5, r: 15, much: 1 }] };
};
/** The great tree at the end of the way: bare, or in leaf. */
export const heart = (r: Luck, awake: boolean): Picture => {
  const h = 9, pulls: Pull[] = [bowed(-5.4, 0.4, -2.4, -h, 1.5, 1.4), bowed(5.4, 0.4, 2.4, -h, -1.5, 1.4), bowed(-0.8, -0.4, -0.5, -h + 2, 0.4, 0.7), bowed(1.4, 0, 1, -h + 1.4, -0.4, 0.7)];
  const line = crown(r, 0, -h - 6.5, 15, 9, 13);
  if (awake) return { cover: line, pulls: [...pulls, pull(line, 1.3), pull(crown(r, -5, -h - 7, 5, 3.4, 5), 0.6), pull(crown(r, 5.5, -h - 6, 4.6, 3, 5), 0.6), pull(crown(r, 0.6, -h - 11, 4.4, 2.6, 5), 0.6)], dabs: [{ tone: 'glow', x: 0, z: -h - 6, r: 20, much: 1 }] };
  // Seven limbs, each with an elbow and a few bare twigs.
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (1.03 + (i / 6) * 0.94), long = 10.5 + r() * 3.5, x0 = Math.cos(a) * 2.2, x = x0 + Math.cos(a) * long * 0.55, z = -h + Math.sin(a) * long * 0.4 - r() * 1.4, x1 = Math.cos(a) * (long + 2.5), z1 = -h - 1 + Math.sin(a) * long;
    pulls.push(pull([x0, -h + 0.6, x, z, x1, z1], 1.15), bowed(x, z, x + Math.cos(a + 0.7) * 4.4, z + Math.sin(a + 0.7) * 4.4, 0.4, 0.7), bowed((x + x1) / 2, (z + z1) / 2, (x + x1) / 2 + Math.cos(a - 0.6) * 3.6, (z + z1) / 2 + Math.sin(a - 0.6) * 3.6, -0.3, 0.6));
  }
  return { cover: [-5, 0, -2.4, -h, 2.4, -h, 5, 0], pulls };
};
/** Something the player built. */
export const roof = (r: Luck): Picture => {
  const t = r() * 0.6;
  return {
    cover: [-6.4, -4.2, -2.6, -9.6, 5.4, -9.4 - t, 8, -4.3, 7, 0, -4.8, 0.3],
    pulls: [pull([-6.6, -3.9, -2.6, -9.8, 0.4, -3.4], 1.2), pull([-2.9, -9.6, 5.5, -9.3 - t, 8.2, -4], 1.2), pull([0.2, -3.6, 8.4, -4.2], 1), bowed(-5, -5.4, -4.8, 0.2, 0.1, 1), bowed(-0.3, -4.2, -0.2, 0.4, 0.1, 1), bowed(7.2, -4, 7, 0, 0.1, 1), pull([-5.2, 0.2, -0.2, 0.3, 7.4, -0.1], 1),
      pull([-3.4, 0.2, -3.3, -2.8, -1.8, -2.9, -1.8, 0.2], 0.8), ...[0.6, 2.2, 3.8].map((x) => bowed(x - 1.2, -8.8, x + 1.4, -4.8, 0.1, 0.45))],
    dabs: [{ tone: 'thatch', x: 2.5, z: -6.5, r: 7, much: 1 }],
  };
};
export const fire = (r: Luck): Picture => ({
  pulls: [bowed(-3.2, 0.6, 2.8, -1.2, 0.2, 1.1), bowed(3.2, 0.6, -2.8, -1.2, -0.2, 1.1), pull(curve((t) => [Math.sin(t * Math.PI) * -2.1 * (1 - t * 0.4), -1.4 - 5.8 * t], 6), 0.9), pull(curve((t) => [Math.sin(t * Math.PI) * 2.1 * (1 - t * 0.3), -1.4 - 5.8 * t], 6), 0.9), bowed(0, -1.8, 0.2 + r() * 0.4, -4.4, 0.5, 0.6)],
  dabs: [{ tone: 'fire', x: 0, z: -3.6, r: 5.5, much: 1 }],
});
/** Where it all began. */
export const beginning = (): Picture => ({ pulls: [bowed(-3, -3, 3.2, 2.8, 0.4, 1.5), bowed(3.1, -3.2, -2.9, 3, 0.3, 1.5)] });
