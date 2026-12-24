import { hash01 } from '@core/math/noise';
import type { Tone } from './glyphs';
import { TILE, type Placed, type Stretch, type Tile } from './land';
import { drift, inked, lengthOf, type Line } from './pen';
import type { SeenLand } from './seen';
import type { Sketch, Stick, Stroke, Words } from './sketch';

/**
 * Puts the map on a canvas. The land is painted once for where one looks and
 * kept; dragging only moves that picture, and it is painted afresh when the
 * sheet comes to rest, a little at a time, so that the hand never waits.
 */

/** Where one looks: the middle of the picture in metres on the sheet, and pixels to the metre. */
export interface View { x: number; z: number; zoom: number }

const PAPER = '#e4d5b1', INK = '#38281a';
const TONES: Record<Tone, string> = { water: '#5f8794', leaf: '#76873f', pine: '#557352', sand: '#cb9a4b', red: '#b2603a', rock: '#806a52', snow: '#87a3b8', fire: '#cc5423', glow: '#37a893', thatch: '#a96f31' };
export const STICK_COLOURS: Record<Stick, string> = { charcoal: '#2a2623', ochre: '#b3701c', berry: '#9c2440' };
/** More picture than the window shows, so that a short drag has something to show at its edge. */
const SPARE = 1.3;
/** Milliseconds a frame may spend on painting. */
const PATIENCE = 9;

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
};
const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Fibres and grain of the paper: a tile that repeats without a seam and without a feature to give it away. */
const paperGrain = (): HTMLCanvasElement => {
  const S = 256, [c, ctx] = canvasOf(S, S), img = ctx.createImageData(S, S), [r, g, b] = rgb(PAPER);
  const knot = (x: number, y: number, n: number, salt: number) => hash01(((x % n) + n) % n, salt, ((y % n) + n) % n, 9301);
  const soft = (x: number, y: number, n: number, salt: number) => {
    const u = (x / S) * n, v = (y / S) * n, i = Math.floor(u), j = Math.floor(v), a = u - i, d = v - j;
    return (knot(i, j, n, salt) * (1 - a) + knot(i + 1, j, n, salt) * a) * (1 - d) + (knot(i, j + 1, n, salt) * (1 - a) + knot(i + 1, j + 1, n, salt) * a) * d;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (x + y * S) * 4, v = (soft(x, y, 64, 1) - 0.5) * 9 + (soft(x, y, 24, 2) - 0.5) * 6 + (hash01(x, 3, y, 9301) - 0.5) * 9;
    img.data[k] = r + v; img.data[k + 1] = g + v; img.data[k + 2] = b + v * 0.8; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(96,70,38,0.10)'; ctx.lineWidth = 0.7;
  for (let i = 0; i < 46; i++) { const x = 10 + hash01(i, 4, 0, 9301) * (S - 20), y = 10 + hash01(i, 5, 0, 9301) * (S - 20), a = hash01(i, 6, 0, 9301) * 7; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5, x + Math.cos(a + 0.7) * 9, y + Math.sin(a + 0.7) * 9); ctx.stroke(); }
  return c;
};

/** One wet dab of colour: ragged, and a little darker where it dried at the rim. */
const wetDab = (colour: string, salt: number): HTMLCanvasElement => {
  const S = 96, [c, ctx] = canvasOf(S, S), img = ctx.createImageData(S, S), [r, g, b] = rgb(colour);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, d = Math.hypot(u, v) + 0.2 * drift(x, y, 26, salt) + 0.08 * drift(x, y, 9, salt);
    const inside = Math.max(0, Math.min(1, (0.7 - d) / 0.24)), rim = Math.exp(-(((d - 0.5) / 0.1) ** 2)), grain = 0.84 + 0.16 * drift(x, y, 3, salt + 1);
    const k = (x + y * S) * 4;
    img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255 * inside * grain * Math.min(1, 0.62 + 0.3 * rim);
  }
  ctx.putImageData(img, 0, 0);
  return c;
};

/** The tooth of the paper under charcoal, ochre and berry. */
const toothOf = (colour: string, salt: number, gaps: number): HTMLCanvasElement => {
  const S = 128, [c, ctx] = canvasOf(S, S), img = ctx.createImageData(S, S), [r, g, b] = rgb(colour);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = 0.55 * hash01(x, salt, y, 9311) + 0.45 * hash01(x >> 1, salt + 9, y >> 1, 9311), k = (x + y * S) * 4;
    img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255 * Math.max(0.08, Math.min(0.95, (n - gaps) * 3.2 + 0.55));
  }
  ctx.putImageData(img, 0, 0);
  return c;
};

const trace = (to: Path2D, line: Line, dx = 0, dz = 0): Path2D => {
  to.moveTo(line[0] + dx, line[1] + dz);
  for (let i = 2; i < line.length; i += 2) to.lineTo(line[i] + dx, line[i + 1] + dz);
  to.closePath();
  return to;
};
/** The outline of a stroke of the player's hand, rounded through its points. */
const strokePath = (s: Stroke): Path2D => {
  const p = new Path2D(), { line, w } = s;
  if (line.length < 4) { p.arc(line[0], line[1], w * 0.6, 0, 7); return p; }
  // Thinned lines are rounded again through the middles of their segments.
  const pts: Line = [line[0], line[1]];
  for (let i = 2; i + 3 < line.length; i += 2) {
    const ax = (line[i - 2] + line[i]) / 2, az = (line[i - 1] + line[i + 1]) / 2, bx = (line[i] + line[i + 2]) / 2, bz = (line[i + 1] + line[i + 3]) / 2;
    const fx = i === 2 ? line[0] : ax, fz = i === 2 ? line[1] : az, tx = i + 5 > line.length ? line[i + 2] : bx, tz = i + 5 > line.length ? line[i + 3] : bz;
    const n = Math.max(2, Math.min(12, Math.ceil(Math.hypot(tx - fx, tz - fz) / (w * 1.2))));
    for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; pts.push(u * u * fx + 2 * u * t * line[i] + t * t * tx, u * u * fz + 2 * u * t * line[i + 1] + t * t * tz); }
  }
  if (line.length === 4) { const n = Math.max(1, Math.ceil(Math.hypot(line[2] - line[0], line[3] - line[1]) / (w * 1.5))); for (let k = 1; k <= n; k++) pts.push(line[0] + ((line[2] - line[0]) * k) / n, line[1] + ((line[3] - line[1]) * k) / n); }
  // The outline of a tight turn crosses itself: laid down in short pieces it stays whole.
  const step = 12;
  for (let i = 0; i + 3 < pts.length; i += step) trace(p, inked({ line: pts.slice(i, i + step + 2), w, rise: false, fall: false }));
  for (const e of [0, pts.length - 2]) { p.moveTo(pts[e] + w * 0.42, pts[e + 1]); p.arc(pts[e], pts[e + 1], w * 0.42, 0, Math.PI * 2, true); }
  return p;
};

export class Painter {
  view: View = { x: 0, z: 0, zoom: 2 };
  tiles = new Map<string, Tile>();
  seen: SeenLand;
  /** Pictures of what stands on the land: stones, hollows, fires, roofs. */
  marks: Placed[] = [];
  sketch: Sketch = { strokes: [], words: [] };
  /** The stroke being drawn, and the player's own place. */
  now: Stroke | null = null;
  me: [number, number] | null = null;
  /** Squares that are only now being drawn: how much of each is there. */
  arriving = new Map<number, number>();
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1; private h = 1; private dpr = 1;
  private land: { canvas: HTMLCanvasElement; view: View } | null = null;
  private over: { canvas: HTMLCanvasElement; view: View; of: Sketch } | null = null;
  /** Two sheets that are used again and again: the next picture, and the bare paper under it. */
  private next: HTMLCanvasElement | null = null; private bare: HTMLCanvasElement | null = null;
  private work: Generator<void, void, void> | null = null;
  private stale = true;
  private rested = 0;
  private readonly grain: CanvasPattern;
  private readonly dabs: Record<Tone, HTMLCanvasElement[]>;
  private readonly teeth: Record<Stick, CanvasPattern>;
  private readonly inks = new WeakMap<Stretch | Placed, Path2D[]>();
  private readonly covers = new WeakMap<Placed, Path2D>();
  private readonly strokes = new WeakMap<Stroke, Path2D>();

  constructor(private readonly canvas: HTMLCanvasElement, seen: SeenLand) {
    this.seen = seen;
    this.ctx = canvas.getContext('2d')!;
    this.grain = this.ctx.createPattern(paperGrain(), 'repeat')!;
    this.dabs = Object.fromEntries(Object.entries(TONES).map(([t, c], i) => [t, [0, 1, 2].map((k) => wetDab(c, 40 + i * 5 + k * 101))])) as Record<Tone, HTMLCanvasElement[]>;
    const tooth = (c: string, salt: number, gaps: number) => { const p = this.ctx.createPattern(toothOf(c, salt, gaps), 'repeat')!; p.setTransform(new DOMMatrix().scale(0.16)); return p; };
    this.teeth = { charcoal: tooth(STICK_COLOURS.charcoal, 1, 0.42), ochre: tooth(STICK_COLOURS.ochre, 2, 0.38), berry: tooth(STICK_COLOURS.berry, 3, 0.2) };
  }

  size(w: number, h: number, dpr: number): void {
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.land = this.over = this.work = this.next = this.bare = null;
    this.stale = true;
  }
  /** Something of the land has changed: paint it again. */
  again(): void { this.stale = true; this.work = null; }

  toSheet(px: number, py: number): [number, number] { return [this.view.x + (px - this.w / 2) / this.view.zoom, this.view.z + (py - this.h / 2) / this.view.zoom]; }
  toWindow(x: number, z: number): [number, number] { return [(x - this.view.x) * this.view.zoom + this.w / 2, (z - this.view.z) * this.view.zoom + this.h / 2]; }

  /** The tiles the picture needs, the nearest to its middle first. A place is drawn a little off, so one looks a little further. */
  needed(): [number, number][] {
    const { x, z, zoom } = this.view, a = (this.w / 2 / zoom) * SPARE + 40, b = (this.h / 2 / zoom) * SPARE + 40, out: [number, number, number][] = [];
    for (let j = Math.floor((z - b) / TILE); j * TILE < z + b; j++) for (let i = Math.floor((x - a) / TILE); i * TILE < x + a; i++) {
      if (this.seen.any(i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE)) out.push([i, j, Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z)]);
    }
    return out.sort((p, q) => p[2] - q[2]).map(([i, j]) => [i, j]);
  }

  private set(ctx: CanvasRenderingContext2D, view: View, w: number, h: number): void {
    const s = view.zoom * this.dpr;
    ctx.setTransform(s, 0, 0, s, w / 2 - view.x * s, h / 2 - view.z * s);
  }

  /** Bare paper, with the stains and creases that belong to the sheet. */
  private paper(ctx: CanvasRenderingContext2D, view: View, w: number, h: number): void {
    const s = view.zoom * this.dpr, ox = w / 2 - view.x * s, oy = h / 2 - view.z * s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.grain.setTransform(new DOMMatrix().translate(ox % (256 * this.dpr), oy % (256 * this.dpr)).scale(this.dpr));
    ctx.fillStyle = this.grain;
    ctx.fillRect(0, 0, w, h);
    this.set(ctx, view, w, h);
    const S = 420, a = w / 2 / s, b = h / 2 / s;
    for (let j = Math.floor((view.z - b) / S) - 1; j * S < view.z + b; j++) for (let i = Math.floor((view.x - a) / S) - 1; i * S < view.x + a; i++) for (let k = 0; k < 3; k++) {
      const x = (i + hash01(i, k, j, 9321)) * S, z = (j + hash01(i, k, j, 9322)) * S, r = 50 + 150 * hash01(i, k, j, 9323), g = ctx.createRadialGradient(x, z, 0, x, z, r), much = 0.05 + 0.08 * hash01(i, k, j, 9324);
      g.addColorStop(0, `rgba(134,92,44,${much})`); g.addColorStop(0.8, `rgba(134,92,44,${much * 0.55})`); g.addColorStop(1, 'rgba(134,92,44,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, z - r, r * 2, r * 2);
    }
    // Carried folded: a crease every so many hands' breadths.
    const F = 560, fold = (x0: number, z0: number, x1: number, z1: number, off: number) => {
      for (const [d, c] of [[0, 'rgba(92,64,34,0.13)'], [0.9, 'rgba(255,249,229,0.26)']] as const) { ctx.strokeStyle = c; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(x0 + (off ? d : 0), z0 + (off ? 0 : d)); ctx.lineTo(x1 + (off ? d : 0), z1 + (off ? 0 : d)); ctx.stroke(); }
    };
    for (let i = Math.floor((view.x - a) / F); i * F < view.x + a; i++) fold(i * F + 170, view.z - b, i * F + 173, view.z + b, 1);
    for (let j = Math.floor((view.z - b) / F); j * F < view.z + b; j++) fold(view.x - a, j * F + 210, view.x + a, j * F + 207, 0);
  }

  private inkOf(s: Stretch): Path2D {
    // The pen is lifted where the next square is still blank, and now and then for no reason.
    const lift = (to: number) => (!this.seen.has(to) && to !== s.cell) || (to !== s.cell && hash01(Math.min(to, s.cell) % 65536, 1, Math.max(to, s.cell) % 65521, 9331) < 0.12);
    const rise = s.before < 0 || lift(s.before), fall = s.after < 0 || lift(s.after), which = (rise ? 1 : 0) + (fall ? 2 : 0);
    let all = this.inks.get(s);
    if (!all) this.inks.set(s, all = []);
    return (all[which] ??= trace(new Path2D(), inked({ line: s.line, w: s.w, rise, fall })));
  }
  private pictureInk(p: Placed): Path2D {
    let all = this.inks.get(p);
    if (!all) { const path = new Path2D(); for (const q of p.pulls) trace(path, inked(q), p.x, p.z); this.inks.set(p, all = [path]); }
    return all[0];
  }
  private coverOf(p: Placed): Path2D | null {
    if (!p.cover) return null;
    let c = this.covers.get(p);
    if (!c) this.covers.set(p, c = trace(new Path2D(), p.cover, p.x, p.z));
    return c;
  }
  /** `x`, `z`: where the pen was; now and then it was running dry. */
  private ink(ctx: CanvasRenderingContext2D, path: Path2D, zoom: number, x: number, z: number): void {
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.82 + 0.17 * drift(x, z, 26, 31);
    ctx.fill(path);
    // From afar the finest lines would vanish between the pixels.
    if (zoom < 1.3) { ctx.strokeStyle = INK; ctx.lineWidth = 0.45 / zoom; ctx.stroke(path); }
    ctx.globalAlpha = 1;
  }
  private dab(ctx: CanvasRenderingContext2D, tone: Tone, x: number, z: number, r: number, much: number): void {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = much * 0.62;
    const s = r * 1.42;
    ctx.drawImage(this.dabs[tone][Math.abs(Math.round(x * 7 + z * 3)) % 3], x - s, z - s, s * 2, s * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** Everything within the picture, back to front. `only` picks the squares. */
  private gather(view: View, w: number, h: number, only: (cell: number) => boolean): { lines: Stretch[]; pictures: Placed[]; dabs: Tile['dabs'] } {
    const a = w / 2 / view.zoom / this.dpr, b = h / 2 / view.zoom / this.dpr, m = 30, lines: Stretch[] = [], pictures: Placed[] = [], dabs: Tile['dabs'] = [];
    const inside = (x: number, z: number) => Math.abs(x - view.x) < a + m && Math.abs(z - view.z) < b + m * 1.6;
    for (const [key, tile] of this.tiles) {
      const [i, j] = key.split(',').map(Number);
      if (!((i + 1) * TILE > view.x - a - 60 && i * TILE < view.x + a + 60 && (j + 1) * TILE > view.z - b - 60 && j * TILE < view.z + b + 60)) continue;
      for (const l of tile.lines) if (only(l.cell) && inside(l.line[0], l.line[1])) lines.push(l);
      for (const p of tile.pictures) if (only(p.cell) && inside(p.x, p.z) && !(p.cover && this.marks.some((m) => Math.abs(p.x - m.x) < (m.room ?? 0) && Math.abs(p.z - m.z + 2) < (m.room ?? 0) * 0.9))) pictures.push(p);
      for (const d of tile.dabs) if (only(d.cell) && inside(d.x, d.z)) dabs.push(d);
    }
    for (const p of this.marks) if (only(p.cell) && inside(p.x, p.z)) pictures.push(p);
    pictures.sort((p, q) => p.z - q.z);
    return { lines, pictures, dabs };
  }

  private *paint(): Generator<void, void, void> {
    const w = Math.round(this.canvas.width * SPARE), h = Math.round(this.canvas.height * SPARE), view = { ...this.view }, canvas = (this.next ??= canvasOf(w, h)[0]), ctx = canvas.getContext('2d')!;
    this.paper(ctx, view, w, h);
    yield;
    // What a picture hides is covered with the very paper it stands on, stains and all.
    const bare = (this.bare ??= canvasOf(w, h)[0]);
    bare.getContext('2d')!.drawImage(canvas, 0, 0);
    this.set(ctx, view, w, h);
    const clean = ctx.createPattern(bare, 'no-repeat')!;
    clean.setTransform(ctx.getTransform().inverse());
    yield;
    const { lines, pictures, dabs } = this.gather(view, w, h, (c) => this.seen.has(c) && !this.arriving.has(c));
    let n = 0;
    for (const l of lines) { this.ink(ctx, this.inkOf(l), view.zoom, l.line[0], l.line[1]); if (++n % 60 === 0) yield; }
    for (const p of pictures) {
      const cover = this.coverOf(p);
      if (cover) { ctx.fillStyle = clean; ctx.fill(cover); }
      this.ink(ctx, this.pictureInk(p), view.zoom, p.x, p.z);
      if (++n % 60 === 0) yield;
    }
    for (const d of dabs) { this.dab(ctx, d.tone, d.x, d.z, d.r, d.much); if (++n % 200 === 0) yield; }
    for (const p of pictures) for (const d of p.dabs ?? []) { this.dab(ctx, d.tone, p.x + d.x, p.z + d.z, d.r, d.much); if (++n % 200 === 0) yield; }
    this.next = this.land?.canvas ?? null;
    this.land = { canvas, view };
  }

  /** Squares on their way: each line up to where the pen has come. */
  private paintArriving(ctx: CanvasRenderingContext2D): void {
    if (!this.arriving.size) return;
    const { lines, pictures, dabs } = this.gather(this.view, this.canvas.width, this.canvas.height, (c) => (this.arriving.get(c) ?? 0) > 0), at = (c: number) => this.arriving.get(c) ?? 0, zoom = this.view.zoom;
    for (const l of lines) this.ink(ctx, at(l.cell) >= 1 ? this.inkOf(l) : trace(new Path2D(), inked({ line: l.line, w: l.w, rise: false }, at(l.cell))), zoom, l.line[0], l.line[1]);
    for (const p of pictures) {
      const share = at(p.cell), cover = this.coverOf(p);
      if (cover && share > 0.5) { ctx.globalAlpha = Math.min(1, share * 2 - 1); ctx.fillStyle = PAPER; ctx.fill(cover); ctx.globalAlpha = 1; }
      if (share >= 1) { this.ink(ctx, this.pictureInk(p), zoom, p.x, p.z); continue; }
      let left = p.pulls.reduce((s, q) => s + lengthOf(q.line), 0) * share;
      const path = new Path2D();
      for (const q of p.pulls) { const l = lengthOf(q.line); if (left <= 0) break; trace(path, inked(q, Math.min(1, left / l)), p.x, p.z); left -= l; }
      this.ink(ctx, path, zoom, p.x, p.z);
    }
    const dry = (c: number) => Math.max(0, at(c) * 1.6 - 0.6);
    for (const d of dabs) this.dab(ctx, d.tone, d.x, d.z, d.r, d.much * dry(d.cell));
    for (const p of pictures) for (const d of p.dabs ?? []) this.dab(ctx, d.tone, p.x + d.x, p.z + d.z, d.r, d.much * dry(p.cell));
  }

  private stroke(ctx: CanvasRenderingContext2D, s: Stroke, kept = true): void {
    let path = kept ? this.strokes.get(s) : undefined;
    if (!path) { path = strokePath(s); if (kept) this.strokes.set(s, path); }
    ctx.fillStyle = this.teeth[s.stick];
    ctx.fill(path);
  }
  private write(ctx: CanvasRenderingContext2D, { x, z, size, text, stick }: Words): void {
    ctx.font = `italic 500 ${size}px Alegreya, Georgia, serif`;
    ctx.fillStyle = this.teeth[stick];
    const wide = [...text].reduce((s, c) => s + ctx.measureText(c).width, 0), slant = (hash01(x, 1, z, 9341) - 0.6) * 0.09;
    ctx.save();
    ctx.translate(x, z); ctx.rotate(slant); ctx.translate(-wide / 2, size * 0.3);
    [...text].forEach((c, i) => {
      const a = hash01(x + i, 2, z, 9341) - 0.5, b = hash01(x + i, 3, z, 9341) - 0.5;
      ctx.save(); ctx.translate(0, a * size * 0.1); ctx.rotate(b * 0.1); ctx.fillText(c, 0, 0); ctx.restore();
      ctx.translate(ctx.measureText(c).width, 0);
    });
    ctx.restore();
  }
  private paintSketch(): void {
    const w = Math.round(this.canvas.width * SPARE), h = Math.round(this.canvas.height * SPARE), was = this.over, still = was && was.view.x === this.view.x && was.view.z === this.view.z && was.view.zoom === this.view.zoom && was.canvas.width === w;
    // A stroke added to the rest is drawn on top; anything else starts afresh.
    const from = still && was.of.words === this.sketch.words && this.sketch.strokes.length > was.of.strokes.length && was.of.strokes.every((s, i) => s === this.sketch.strokes[i]) ? was.of.strokes.length : 0;
    const canvas = still ? was.canvas : canvasOf(w, h)[0], ctx = canvas.getContext('2d')!;
    if (!from) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); }
    this.set(ctx, this.view, w, h);
    for (const s of this.sketch.strokes.slice(from)) this.stroke(ctx, s);
    if (!from) for (const s of this.sketch.words) this.write(ctx, s);
    this.over = { canvas, view: { ...this.view }, of: this.sketch };
  }

  /** The kept picture, moved to where one looks now. */
  private lay(ctx: CanvasRenderingContext2D, { canvas, view }: { canvas: HTMLCanvasElement; view: View }): void {
    const k = this.view.zoom / view.zoom, s = this.view.zoom * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(canvas, this.canvas.width / 2 + (view.x - this.view.x) * s - (canvas.width * k) / 2, this.canvas.height / 2 + (view.z - this.view.z) * s - (canvas.height * k) / 2, canvas.width * k, canvas.height * k);
  }

  /** Whether a picture painted for `view` still fills the whole window. */
  private fills({ x, z, zoom }: View): boolean {
    const k = SPARE / 2 / zoom, m = 0.5 / this.view.zoom;
    return Math.abs(x - this.view.x) + this.w * m < this.w * k && Math.abs(z - this.view.z) + this.h * m < this.h * k;
  }

  /** One frame. `busy`: a hand is moving the sheet. Returns whether another is needed. */
  frame(now: number, busy: boolean): boolean {
    const { ctx } = this, at = this.land?.view, moved = !at || at.x !== this.view.x || at.z !== this.view.z || at.zoom !== this.view.zoom;
    if (busy) { this.rested = now; if (moved) this.work = null; }
    if (!this.work && (this.stale || moved) && (!this.land || (!busy && now - this.rested > 90))) { this.stale = false; this.work = this.paint(); }
    const until = performance.now() + PATIENCE;
    while (this.work && performance.now() < until) if (this.work.next().done) this.work = null;
    if (!busy || !this.over) { if (!this.over || this.over.of !== this.sketch || (now - this.rested > 90 && (this.over.view.x !== this.view.x || this.over.view.z !== this.view.z || this.over.view.zoom !== this.view.zoom))) this.paintSketch(); }

    const { width: w, height: h } = this.canvas;
    if (!this.land || (moved && !this.fills(this.land.view))) this.paper(ctx, this.view, w, h);
    if (this.land) this.lay(ctx, this.land);
    this.set(ctx, this.view, w, h);
    this.paintArriving(ctx);
    ctx.globalCompositeOperation = 'multiply';
    if (this.over) this.lay(ctx, this.over);
    this.set(ctx, this.view, w, h);
    if (this.now) this.stroke(ctx, this.now, false);
    if (this.me) this.paintMe(ctx);
    ctx.globalCompositeOperation = 'source-over';
    return !!this.work || this.stale || moved || (!!this.over && (this.over.of !== this.sketch || this.over.view.x !== this.view.x || this.over.view.zoom !== this.view.zoom));
  }

  /** A loose ring in berry juice: somewhere about here. */
  private paintMe(ctx: CanvasRenderingContext2D): void {
    const [x, z] = this.me!, s = Math.max(0.75, 1.5 / this.view.zoom), ring: Line = [];
    for (let i = 0; i <= 18; i++) { const a = -1.2 + (i / 18) * 7, r = (5.6 + 1.3 * drift(i * 3, 1, 11, 21) + i * 0.09) * s; ring.push(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.86); }
    ctx.fillStyle = STICK_COLOURS.berry;
    ctx.fill(trace(new Path2D(), inked({ line: ring, w: 1.35 * s })));
  }
}
