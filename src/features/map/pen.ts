import { hash01 } from '@core/math/noise';

/**
 * The hand that draws: where a place comes to lie on the sheet (never quite
 * right), and how a line of ink swells and thins. All of it depends only on
 * the place, so a line drawn today looks the same tomorrow and meets its
 * neighbour without a step.
 */

const ease = (t: number) => t * t * (3 - 2 * t);

/** Slow wandering between -1 and 1, `size` metres from knot to knot. */
export const drift = (x: number, z: number, size: number, salt: number): number => {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
  const top = hash01(i, salt, j, 9151) * (1 - a) + hash01(i + 1, salt, j, 9151) * a;
  const foot = hash01(i, salt, j + 1, 9151) * (1 - a) + hash01(i + 1, salt, j + 1, 9151) * a;
  return (top * (1 - b) + foot * b) * 2 - 1;
};

/** Where a place in the world is drawn on the sheet (metres; north, -z, is up). Drawn from memory: distances are a little off. */
export const onPaper = (x: number, z: number): [number, number] => [
  x + 13 * drift(x, z, 190, 1) + 2.4 * drift(x, z, 41, 2),
  z + 13 * drift(x, z, 190, 3) + 2.4 * drift(x, z, 41, 4),
];

/** Points of a line: x, z, x, z ... */
export type Line = number[];

/** The tremble of a hand, for a line about as large as a landscape. */
export const tremble = (line: Line, by: number, size = 9): Line => {
  const out: Line = [];
  for (let i = 0; i < line.length; i += 2) out.push(line[i] + by * drift(line[i], line[i + 1], size, 5), line[i + 1] + by * drift(line[i], line[i + 1], size, 6));
  return out;
};

/** Rounds the corners of a line; its ends stay where they are (a closed line stays closed). */
export const soften = (line: Line, times = 2): Line => {
  let pts = line;
  for (let t = 0; t < times; t++) {
    const n = pts.length;
    if (n < 6) return pts;
    const closed = pts[0] === pts[n - 2] && pts[1] === pts[n - 1], out: Line = closed ? [] : [pts[0], pts[1]];
    for (let i = 0; i + 3 < n; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      if (closed || i > 0) out.push(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25);
      if (closed || i + 4 < n) out.push(ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75);
    }
    if (closed) out.push(out[0], out[1]); else out.push(pts[n - 2], pts[n - 1]);
    pts = out;
  }
  return pts;
};

/** The same line with a point every `step` metres. */
export const evenly = (line: Line, step: number): Line => {
  if (line.length < 4) return line;
  const out: Line = [line[0], line[1]];
  let left = step;
  for (let i = 2; i < line.length; i += 2) {
    let ax = line[i - 2], az = line[i - 1];
    const bx = line[i], bz = line[i + 1];
    let d = Math.hypot(bx - ax, bz - az);
    while (d >= left) {
      ax += ((bx - ax) * left) / d; az += ((bz - az) * left) / d;
      out.push(ax, az);
      d -= left; left = step;
    }
    left -= d;
  }
  const n = out.length, ex = line[line.length - 2], ez = line[line.length - 1];
  if (n > 2 && Math.hypot(out[n - 2] - ex, out[n - 1] - ez) < step * 0.4) { out[n - 2] = ex; out[n - 1] = ez; } else out.push(ex, ez);
  return out;
};

export const lengthOf = (line: Line): number => {
  let d = 0;
  for (let i = 2; i < line.length; i += 2) d += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
  return d;
};

/** One pull of the pen. `w` its width (m), `rise` and `fall` whether the pen is set down and lifted here (the ends run thin). */
export interface Pull { line: Line; w: number; rise?: boolean; fall?: boolean }

/** The outline of a pull of the pen, up to `share` of its length: a closed polygon. Ink pools where the hand slows and starves where it hurries. */
export const inked = ({ line, w, rise = true, fall = true }: Pull, share = 1): Line => {
  const whole = lengthOf(line), stop = whole * share, side: Line = [], back: Line = [], ends = Math.min(whole * 0.3, 7 * w);
  let d = 0;
  for (let i = 0; i < line.length; i += 2) {
    let x = line[i], z = line[i + 1];
    const px = line[Math.max(0, i - 2)], pz = line[Math.max(0, i - 2) + 1], nx = line[Math.min(line.length - 2, i + 2)], nz = line[Math.min(line.length - 2, i + 2) + 1];
    const step = Math.hypot(x - px, z - pz), over = d + step > stop;
    if (over && step > 0) { const f = (stop - d) / step; x = px + (x - px) * f; z = pz + (z - pz) * f; }
    d = Math.min(stop, d + step);
    const l = Math.hypot(nx - px, nz - pz) || 1;
    let half = (w / 2) * (1 + 0.32 * drift(x, z, 5.3, 7) + 0.3 * drift(x, z, 47, 8));
    if (rise && ends > 0) half *= 0.3 + 0.7 * Math.min(1, d / ends);
    if (fall && ends > 0) half *= 0.18 + 0.82 * Math.min(1, (whole - d) / ends);
    const ox = (-(nz - pz) / l) * half, oz = ((nx - px) / l) * half;
    side.push(x + ox, z + oz);
    back.unshift(x - ox, z - oz);
    if (over) break;
  }
  return side.concat(back);
};
