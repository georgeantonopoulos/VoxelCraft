import type { Line } from './pen';

/** What the player draws over the map: strokes and words, in metres on the sheet. Pure rules. */

/** Colours one would find on the way. */
export const STICKS = ['charcoal', 'ochre', 'berry'] as const;
export type Stick = (typeof STICKS)[number];

export interface Stroke { readonly stick: Stick; /** Width (m). */ readonly w: number; readonly line: Line }
export interface Words { readonly stick: Stick; readonly x: number; readonly z: number; /** Height of the letters (m). */ readonly size: number; readonly text: string }
export interface Sketch { readonly strokes: readonly Stroke[]; readonly words: readonly Words[] }

export const EMPTY: Sketch = { strokes: [], words: [] };
export const WORDS_LONG = 40;
/** The most a sheet's strokes may take in the save (characters). */
export const ROOM = 150_000;
/** Points are kept to a quarter of a metre. */
const FINE = 4;

/** Leaves out the points of a line that lie within `off` metres of where the line runs without them. */
export const thin = (line: Line, off: number): Line => {
  const n = line.length / 2;
  if (n < 3) return line.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const work: [number, number][] = [[0, n - 1]];
  while (work.length) {
    const [a, b] = work.pop()!;
    const ax = line[a * 2], az = line[a * 2 + 1], dx = line[b * 2] - ax, dz = line[b * 2 + 1] - az, l2 = dx * dx + dz * dz;
    let far = off, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = line[i * 2] - ax, z = line[i * 2 + 1] - az, t = l2 > 0 ? Math.max(0, Math.min(1, (x * dx + z * dz) / l2)) : 0;
      const d = Math.hypot(x - t * dx, z - t * dz);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; work.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep[i >> 1]);
};

/** A line as text: the steps between points, small steps in one letter. */
export const pack = (line: Line): string => {
  let out = '', was = [0, 0];
  for (let i = 0; i < line.length; i += 2) {
    const to = [Math.round(line[i] * FINE), Math.round(line[i + 1] * FINE)];
    for (const k of [0, 1]) {
      const d = to[k] - was[k];
      let v = d < 0 ? -d * 2 - 1 : d * 2;
      // 45 values a letter, 45 more say "goes on"; from "#", without the backslash JSON would double.
      do { const c = (v % 45) + (v >= 45 ? 45 : 0) + 35; out += String.fromCharCode(c === 92 ? 126 : c); v = Math.floor(v / 45); } while (v > 0);
    }
    was = to;
  }
  return out;
};

export const unpack = (text: string): Line => {
  const line: Line = [], at = [0, 0];
  let k = 0, v = 0, unit = 1;
  for (let i = 0; i < text.length; i++) {
    const c = (text.charCodeAt(i) === 126 ? 92 : text.charCodeAt(i)) - 35;
    if (c < 0 || c > 89) return [];
    v += (c % 45) * unit;
    if (c >= 45) { unit *= 45; continue; }
    at[k] += v % 2 ? -(v + 1) / 2 : v / 2;
    line.push(at[k] / FINE);
    k = 1 - k; v = 0; unit = 1;
  }
  return line.length % 2 ? [] : line;
};

const packed = new WeakMap<Stroke, string>();
const packedOf = (s: Stroke): string => {
  let text = packed.get(s);
  if (text === undefined) packed.set(s, text = pack(s.line));
  return text;
};
export const sizeOf = (s: Sketch): number => s.strokes.reduce((n, k) => n + packedOf(k).length + 12, 0);

export type SavedSketch = { s: [number, number, string][]; w: [number, number, number, number, string][] };
const round = (v: number) => Math.round(v * 100) / 100;
export const saveSketch = (s: Sketch): SavedSketch => ({
  s: s.strokes.map((k) => [STICKS.indexOf(k.stick), round(k.w), packedOf(k)]),
  w: s.words.map((k) => [STICKS.indexOf(k.stick), round(k.x), round(k.z), round(k.size), k.text]),
});
export const loadSketch = (saved: Partial<SavedSketch> | null | undefined): Sketch => ({
  strokes: (Array.isArray(saved?.s) ? saved.s : []).flatMap((k) => {
    if (!Array.isArray(k) || !STICKS[k[0]] || !(k[1] > 0) || typeof k[2] !== 'string') return [];
    const line = unpack(k[2]);
    return line.length >= 2 ? [{ stick: STICKS[k[0]], w: k[1], line }] : [];
  }),
  words: (Array.isArray(saved?.w) ? saved.w : []).flatMap((k) => (Array.isArray(k) && STICKS[k[0]] && [k[1], k[2], k[3]].every(Number.isFinite) && typeof k[4] === 'string'
    ? [{ stick: STICKS[k[0]], x: k[1], z: k[2], size: k[3], text: k[4].slice(0, WORDS_LONG) }] : [])),
});

/** A sheet too full for its room: all lines a little plainer, and plainer again, before the oldest go. */
export const fitted = (s: Sketch, room = ROOM): Sketch => {
  let out = s;
  for (const off of [0.5, 1, 2]) {
    if (sizeOf(out) <= room) return out;
    out = { ...out, strokes: out.strokes.map((k) => ({ ...k, line: thin(k.line, off) })) };
  }
  let strokes = out.strokes;
  while (strokes.length && sizeOf({ strokes, words: [] }) > room) strokes = strokes.slice(Math.ceil(strokes.length / 20));
  return { ...out, strokes };
};

/** How wide words run on the sheet, near enough to touch them. */
export const wordsWide = (w: Words): number => w.text.length * w.size * 0.46;

/** Rubs out what lies within `r` of a place: strokes lose that piece, words go whole. The same sketch comes back when nothing was there. */
export const rub = (s: Sketch, x: number, z: number, r: number): Sketch => {
  let hit = false;
  const strokes = s.strokes.flatMap((k): Stroke[] => {
    const { line } = k, reach = r + k.w / 2;
    if (line.length === 2) { if (Math.hypot(line[0] - x, line[1] - z) > reach) return [k]; hit = true; return []; }
    const parts: Line[] = [];
    let part: Line = [], touched = false;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const ax = line[i], az = line[i + 1], dx = line[i + 2] - ax, dz = line[i + 3] - az, fx = ax - x, fz = az - z;
      const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - reach * reach, q = b * b - 4 * a * c;
      // The stretch of this segment inside the rubbed circle, 0..1 along it.
      let from = 2, to = -1;
      if (a === 0) { if (c < 0) { from = 0; to = 1; } } else if (q > 0) { const root = Math.sqrt(q); from = Math.max(0, (-b - root) / (2 * a)); to = Math.min(1, (-b + root) / (2 * a)); }
      if (from >= to) {
        if (!part.length) part.push(ax, az);
        part.push(ax + dx, az + dz);
        continue;
      }
      touched = true;
      if (from > 0) { if (!part.length) part.push(ax, az); part.push(ax + dx * from, az + dz * from); }
      if (part.length >= 4) parts.push(part);
      part = to < 1 ? [ax + dx * to, az + dz * to, ax + dx, az + dz] : [];
    }
    if (!touched) return [k];
    hit = true;
    if (part.length >= 4) parts.push(part);
    return parts.map((l) => ({ ...k, line: l }));
  });
  const words = s.words.filter((w) => {
    const wide = wordsWide(w), dx = Math.max(0, Math.abs(x - w.x) - wide / 2), dz = Math.max(0, Math.abs(z - w.z) - w.size / 2);
    if (Math.hypot(dx, dz) > r) return true;
    hit = true;
    return false;
  });
  return hit ? { strokes, words } : s;
};
