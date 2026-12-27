import * as THREE from 'three';
import type { FlowerKind } from './flowerKinds';

/**
 * Builds one plant of a kind. Everything is placed relative to the stem, which
 * is one unit tall and is stretched and bent in the shader:
 *   position / aShut  metres away from the stem's centre line, open and shut
 *   aPart             x place up the stem, y across (-1..1), z along, w 0 green 1 petal 2 disc 3 fruit
 */
const GREEN = [0.085, 0.155, 0.035], PALE = [0.14, 0.20, 0.06];
type V3 = [number, number, number];

class Mesh {
  p: number[] = []; s: number[] = []; n: number[] = []; c: number[] = []; a: number[] = []; i: number[] = [];
  vertex(p: V3, shut: V3, part: V3 | [number, number, number, number], colour: number[]): number {
    this.p.push(...p); this.s.push(...shut); this.a.push(part[0], part[1], part[2], part[3] ?? 0); this.c.push(colour[0], colour[1], colour[2]); this.n.push(0, 0, 0);
    return this.p.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, b, d, c); }
}

const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const lerp = (a: number[], b: number[], t: number) => a.map((v, k) => v + (b[k] - v) * t);

/** Fronds arching out of one crown, each a rib with leaflets down both sides. `detail` 0 at your feet .. 2 far off. */
function buildFern(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 5413 + 29), { leaf } = kind;
  const deep = [0.042, 0.082, 0.020], fresh = [0.115, 0.170, 0.044];
  for (let f = 0; f < leaf.count; f++) {
    const a = (f / leaf.count) * Math.PI * 2 + rand() * 0.6, ca = Math.cos(a), sa = Math.sin(a);
    const reach = leaf.length * (0.75 + rand() * 0.45), lift = 0.72 + rand() * 0.28, sag = 0.25 + rand() * 0.35, turn = (rand() - 0.5) * 0.5;
    // Along the rib: out from the middle, how high (share of the plant's height).
    const rib = (v: number) => {
      const r = reach * Math.pow(v, 1.25), side = turn * reach * v * v * 0.5;
      return { x: ca * r - sa * side, z: sa * r + ca * side, t: lift * (Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.5) - sag * v * v * v) };
    };
    const wide = (v: number) => leaf.width * reach / leaf.length * Math.pow(Math.sin(Math.PI * Math.min(1, 0.16 + v * 0.84)), 0.8);
    const point = (v: number, across: number, out: number, along: number, droop: number) => {
      const p = rib(v), at: V3 = [p.x - sa * out * across + ca * along, -droop, p.z + ca * out * across + sa * along];
      return m.vertex(at, at, [Math.max(0, p.t), across, v, 0], lerp(deep, fresh, 0.25 + v * 0.55 + (across === 0 ? 0.2 : 0)));
    };
    if (detail === 2) {
      let last: number[] = [];
      for (let r = 0; r <= 3; r++) { const v = 0.12 + 0.88 * r / 3, w = r === 3 ? 0.002 : wide(v) * 0.6, row = [point(v, -1, w, 0, 0), point(v, 1, w, 0, 0)]; if (last.length) m.quad(last[0], last[1], row[0], row[1]); last = row; }
      continue;
    }
    const steps = detail === 0 ? 8 : 4;
    let last: number[] = [];
    for (let r = 0; r <= steps; r++) { const v = r / steps, row = [point(v, -1, 0.0022 * (1.2 - v), 0, 0), point(v, 1, 0.0022 * (1.2 - v), 0, 0)]; if (last.length) m.quad(last[0], last[1], row[0], row[1]); last = row; }
    const pairs = detail === 0 ? 20 : 10;
    for (let k = 0; k < pairs; k++) for (const side of [-1, 1]) {
      const v = 0.13 + 0.86 * (k + (side > 0 ? 0.35 : 0)) / pairs, w = wide(v) * (0.92 + rand() * 0.16), root = reach * 0.86 / pairs * (detail === 0 ? 0.40 : 0.44);
      // A leaflet: broad at the rib, pointed, toothed when seen close, swept a little to the tip of the frond.
      const segs = detail === 0 ? 7 : 2;
      let was: number[] = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs, tooth = detail === 0 && s % 2 === 1 ? 0.62 : 1, half = s === segs ? 0.0005 : root * (1 - u * u * 0.85) * tooth;
        const mid = w * 0.22 * u, droop = w * 0.3 * u * u;
        const row = [point(v, side, w * u, mid - half, droop), point(v, side, w * u, mid + half, droop)];
        if (was.length) m.quad(was[0], was[1], row[0], row[1]);
        was = row;
      }
    }
  }
  return finish(m);
}

/**
 * A bush of the dry lands: a dome of small felted leaves on bare grey wood. `detail` 0 at your feet .. 2 far off.
 * Its yellow heads are put on by buildFlower.
 */
function bushLeaves(m: Mesh, kind: FlowerKind, seed: number, detail: number): void {
  const rand = rng(seed * 6151 + 41), { leaf } = kind, wide = 0.36;
  const dead = [0.105, 0.085, 0.062], felt = [0.265, 0.262, 0.150], light = [0.430, 0.425, 0.290];
  const shoots = detail === 0 ? leaf.count : detail === 1 ? 46 : 26;
  for (let k = 0; k < shoots; k++) {
    // Evenly over a dome, the lowest shoots nearly lying down.
    const up = 1 - ((k + 0.5) / shoots) * 0.93, a = k * 2.39996 + rand() * 0.5, out = Math.sqrt(1 - up * up);
    const reach = 0.82 + rand() * 0.26, ca = Math.cos(a), sa = Math.sin(a);
    const tip = { x: ca * out * wide * reach, z: sa * out * wide * reach, t: Math.max(0.05, up * 0.9 * reach) };
    if (detail < 2) {
      const w = 0.0022, row = (v: number) => [-1, 1].map((s) => { const at: V3 = [tip.x * v - sa * w * s, 0, tip.z * v + ca * w * s]; return m.vertex(at, at, [tip.t * v ** 1.3, s, v, 0], dead); });
      const low = row(0.02), high = row(0.8);
      m.quad(low[0], low[1], high[0], high[1]);
    }
    const leaves = detail === 0 ? 12 : detail === 1 ? 7 : 3, big = detail === 0 ? 1.1 : detail === 1 ? 1.85 : 3.6;
    for (let l = 0; l < leaves; l++) {
      const b = a + l * 2.4 + rand(), v = 0.62 + 0.4 * (l / leaves), long = leaf.length * big * (0.7 + rand() * 0.5), half = leaf.width * big * 0.5;
      const cb = Math.cos(b), sb = Math.sin(b), lift = 0.35 + rand() * 0.7, shade = lerp(felt, light, rand() * 0.7 + (l / leaves) * 0.3);
      const point = (u: number, across: number) => {
        const r = Math.cos(lift) * long * u, at: V3 = [tip.x * v + cb * r - sb * half * across, Math.sin(lift) * long * u - u * u * long * 0.25, tip.z * v + sb * r + cb * half * across];
        return m.vertex(at, at, [tip.t * v, across, 0.3 + u * 0.7, 0], shade);
      };
      const root = point(0, 0), end = point(1, 0);
      if (detail > 0) { m.quad(root, point(0.55, 1), point(0.55, -1), end); continue; }
      const [a1, b1, a2, b2] = [point(0.28, -0.8), point(0.28, 0.8), point(0.68, -0.86), point(0.68, 0.86)];
      m.i.push(root, b1, a1); m.quad(a1, b1, a2, b2); m.i.push(a2, b2, end);
    }
  }
}

/** A tussock of dry grass: stiff blades leaning out from one foot. */
function buildTussock(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 4357 + 17), { leaf, petals } = kind;
  const blades = detail === 0 ? leaf.count : detail === 1 ? 44 : 14, thick = leaf.width * (detail === 0 ? 1 : detail === 1 ? 1.7 : 4.5), rows = detail === 0 ? 4 : detail === 1 ? 2 : 1;
  for (let k = 0; k < blades; k++) {
    const a = k * 2.39996 + rand(), ca = Math.cos(a), sa = Math.sin(a), foot = 0.035 * Math.sqrt(rand());
    const tall = 0.5 + rand() * 0.5, out = leaf.length * (0.25 + rand() * 0.75) * (1.25 - tall * 0.5), turn = rand() * Math.PI, dry = rand();
    let last: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, reach = foot + out * v * v, half = thick * 0.5 * (r === rows ? 0.12 : 1 - v * 0.45);
      const row = [-1, 1].map((s) => {
        const at: V3 = [ca * reach + Math.cos(turn) * half * s, 0, sa * reach + Math.sin(turn) * half * s];
        return m.vertex(at, at, [tall * (v - 0.22 * v * v * v * (out / leaf.length)), s, v, 0], lerp(lerp(petals.base, [0.36, 0.30, 0.12], dry * 0.4), petals.tip, v * (0.6 + dry * 0.4)));
      });
      if (last.length) m.quad(last[0], last[1], row[0], row[1]);
      last = row;
    }
  }
  return finish(m);
}

/**
 * A dwarf fan palm: from one foot, stalks that arch out, each with a round fan of folded blades split nearly to its
 * heart, their tips hanging; the lowest ones old and brown. `detail` 0 at your feet .. 2 far off.
 */
function buildFan(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 2903 + 53), { leaf, petals } = kind, straw = [0.30, 0.22, 0.115];
  const fans = detail === 2 ? 7 : leaf.count, blades = detail === 0 ? 23 : detail === 1 ? 13 : 7;
  for (let f = 0; f < fans; f++) {
    const age = f / (fans - 1), a = f * 2.39996 + rand() * 0.5, ca = Math.cos(a), sa = Math.sin(a), dead = age > 0.86 ? 1 : age > 0.7 ? 0.35 * rand() : 0;
    // Young ones upright in the middle, old ones leaning out and down.
    const lean = 0.18 + age * 1.05 + (rand() - 0.5) * 0.2, reach = 0.10 + 0.42 * Math.sin(lean), top = Math.max(0.16, 0.80 * Math.cos(lean * 0.86) - 0.1 * rand());
    const stalk = (v: number) => ({ r: reach * v ** 1.3, t: top * v });
    let last: number[] = [];
    if (detail < 2) for (let r = 0; r <= 4; r++) {
      const v = r / 4, p = stalk(v), w = 0.007 * (1.3 - v * 0.6), row = [-1, 1].map((s) => { const at: V3 = [ca * p.r - sa * w * s, 0, sa * p.r + ca * w * s]; return m.vertex(at, at, [p.t, s, v * 0.4, 0], lerp(lerp(petals.base, petals.tip, 0.6), straw, dead)); });
      if (last.length) m.quad(last[0], last[1], row[0], row[1]);
      last = row;
    }
    const heart = stalk(1), tilt = 0.55 - age * 0.95 + (rand() - 0.5) * 0.4, long = leaf.length * (0.78 + rand() * 0.35) * (1 - age * 0.12);
    for (let b = 0; b < blades; b++) {
      // Spread over most of a circle, the middle ones longest.
      const spread = ((b + 0.5) / blades - 0.5) * 2, way = spread * 2.25 + (rand() - 0.5) * 0.05, l = long * (1 - 0.30 * spread * spread) * (0.93 + rand() * 0.12), half = leaf.width * (detail === 0 ? 0.62 : detail === 1 ? 1.05 : 2.0) * 0.5;
      const out = Math.cos(way), side = Math.sin(way), hang = 0.16 + rand() * 0.22 + dead * 0.8;
      const point = (u: number, across: number): number => {
        const fold = detail === 0 ? (across === 0 ? -half * 0.55 : 0) : 0, d = l * u, droop = hang * l * Math.max(0, u - 0.35) ** 2 * 1.9;
        const fo = out * d - side * half * across, fs = side * d + out * half * across, y = fo * Math.sin(tilt) - droop + fold - Math.abs(fs) * 0.12, r = heart.r + fo * Math.cos(tilt);
        const at: V3 = [ca * r - sa * fs, y, sa * r + ca * fs];
        return m.vertex(at, at, [heart.t, across, 0.35 + u * 0.65, 0], lerp(lerp(petals.base, petals.tip, 0.15 + u * 0.55 + (across === 0 ? 0.25 : 0)), straw, Math.max(dead, u > 0.93 ? 0.6 : 0)));
      };
      const root = point(0.04, 0), end = point(1, 0);
      if (detail > 0) { m.quad(root, point(0.5, 1), point(0.5, -1), end); continue; }
      const rows = [0.34, 0.74].map((u) => [-1, 0, 1].map((s) => point(u, s * (u > 0.5 ? 0.8 : 1))));
      m.i.push(root, rows[0][1], rows[0][0], root, rows[0][2], rows[0][1]);
      m.quad(rows[0][0], rows[0][1], rows[1][0], rows[1][1]); m.quad(rows[0][1], rows[0][2], rows[1][1], rows[1][2]);
      m.i.push(rows[1][0], rows[1][1], end, rows[1][1], rows[1][2], end);
    }
  }
  return finish(m);
}

/** A laurel: many bare shoots from one foot, each with a tuft of long stiff leaves, dark, the youngest lighter, here and there one gone yellow. */
function buildLaurel(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 7237 + 19), { leaf, petals } = kind, wood = [0.085, 0.066, 0.050], yellow = [0.34, 0.25, 0.030];
  const shoots = detail === 2 ? 20 : leaf.count, big = detail === 0 ? 1.08 : detail === 1 ? 1.75 : 3.2, leaves = detail === 0 ? 20 : detail === 1 ? 8 : 4;
  for (let k = 0; k < shoots; k++) {
    // Tips all through an egg of leaves, more of them at its skin.
    const up = 0.16 + 0.80 * ((k + 0.5) / shoots), a = k * 2.39996 + rand() * 0.6, wide = 0.62 * Math.sin(Math.PI * Math.min(1, 0.22 + up * 0.72)) ** 0.7 * (0.55 + 0.45 * Math.sqrt(rand()));
    const ca = Math.cos(a), sa = Math.sin(a), shoot = (v: number) => ({ r: 0.05 + wide * v ** 1.35, t: up * (1 - (1 - v) ** 1.4) });
    let last: number[] = [];
    if (detail < 2) for (let r = 0; r <= 3; r++) {
      const v = r / 3, p = shoot(v), w = 0.006 * (1.25 - v), row = [-1, 1].map((s) => { const at: V3 = [ca * p.r - sa * w * s, 0, sa * p.r + ca * w * s]; return m.vertex(at, at, [p.t, s, v, 0], wood); });
      if (last.length) m.quad(last[0], last[1], row[0], row[1]);
      last = row;
    }
    for (let l = 0; l < leaves; l++) {
      const v = 0.42 + 0.58 * (l + rand() * 0.5) / leaves, p = shoot(v), b = a + l * 2.4 + rand() * 0.6, long = leaf.length * big * (0.75 + rand() * 0.5), half = leaf.width * big * 0.5, lift = 0.15 + rand() * 0.8, cb = Math.cos(b), sb = Math.sin(b);
      const shade = rand() < 0.025 ? yellow : lerp(petals.base, petals.tip, Math.min(1, rand() * 0.45 + (l / leaves) * 0.35 + up * 0.2));
      const point = (u: number, across: number) => {
        const r = Math.cos(lift) * long * u, at: V3 = [ca * p.r + cb * r - sb * half * across, Math.sin(lift) * long * u - u * u * long * 0.32 + Math.abs(across) * half * 0.35, sa * p.r + sb * r + cb * half * across];
        return m.vertex(at, at, [p.t, across, 0.3 + u * 0.7, 0], across === 0 ? lerp(shade, petals.tip, 0.35) : shade);
      };
      const root = point(0, 0), end = point(1, 0);
      if (detail > 0) { m.quad(root, point(0.5, 1), point(0.5, -1), end); continue; }
      const rib = point(0.5, 0), [l1, r1, l2, r2] = [point(0.3, -0.85), point(0.3, 0.85), point(0.68, -0.8), point(0.68, 0.8)];
      m.i.push(root, rib, l1, root, r1, rib, l1, rib, l2, r1, r2, rib, l2, rib, end, r2, end, rib);
    }
  }
  return finish(m);
}

/** Ribbon weed: long flat leaves from one foot. The water shapes them (`WET` in FlowerField); here they only stand. */
function buildRibbons(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 3571 + 29), { leaf, petals } = kind;
  const blades = detail === 0 ? leaf.count : detail === 1 ? 11 : 5, wide = leaf.width * (detail === 0 ? 1 : detail === 1 ? 1.5 : 3), rows = detail === 0 ? 12 : detail === 1 ? 7 : 4;
  for (let k = 0; k < blades; k++) {
    const a = k * 2.39996 + rand(), r = 0.16 * Math.sqrt(rand()), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const long = 0.45 + rand() * 0.55, turn = rand() * Math.PI, twist = (rand() - 0.5) * 2.6, own = rand(), old = rand() ** 3;
    let last: number[] = [];
    for (let row = 0; row <= rows; row++) {
      const v = row / rows, half = wide * 0.5 * Math.min(1, 0.55 + v * 2) * (v > 0.85 ? 1 - ((v - 0.85) / 0.15) ** 2 * 0.85 : 1), ca = Math.cos(turn + twist * v), sa = Math.sin(turn + twist * v);
      const next = [-1, 1].map((s) => {
        const at: V3 = [x + ca * half * s, 0, z + sa * half * s];
        return m.vertex(at, at, [v * long, s, own, 0], lerp(lerp(petals.base, petals.tip, v), [0.16, 0.12, 0.035], old * (0.4 + v * 0.6)));
      });
      if (last.length) m.quad(last[0], last[1], next[0], next[1]);
      last = next;
    }
  }
  return finish(m);
}

/**
 * A bramble: canes that rise, arch over and come down again, leaves in threes along them, and where they arch the
 * fruit, some of it still red. `aShut` of a berry is its own middle: picked, it goes back into that.
 */
function buildBramble(kind: FlowerKind, seed: number, detail: number): THREE.BufferGeometry {
  const m = new Mesh(), rand = rng(seed * 8231 + 61), { leaf, fruit } = kind;
  const old = [0.014, 0.036, 0.009], fresh = [0.042, 0.082, 0.018], wood = [0.115, 0.050, 0.038];
  const canes = detail === 2 ? 9 : leaf.count, tips: { x: number; z: number; t: number }[] = [];
  for (let c = 0; c < canes; c++) {
    const a = c * 2.39996 + rand() * 0.7, reach = 0.22 + rand() * 0.4, high = 0.55 + rand() * 0.45, over = 0.35 + rand() * 0.4, turn = (rand() - 0.5) * 0.9;
    const cane = (v: number) => { const b = a + turn * v, r = 0.05 + reach * v ** 1.2; return { x: Math.cos(b) * r, z: Math.sin(b) * r, t: Math.max(0.02, high * (Math.sin(Math.min(1, v * 1.35) * Math.PI / 2) - over * v ** 3)) }; };
    if (detail < 2) {
      let last: number[] = [];
      const rows = detail === 0 ? 9 : 4;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows, p = cane(v), w = 0.0034 * (1.2 - v * 0.8), row = [-1, 1].map((s) => { const at: V3 = [p.x - Math.sin(a) * w * s, 0, p.z + Math.cos(a) * w * s]; return m.vertex(at, at, [p.t, s, v, 0], wood); });
        if (last.length) m.quad(last[0], last[1], row[0], row[1]);
        last = row;
      }
    }
    const nodes = detail === 0 ? 9 : detail === 1 ? 7 : 5, big = detail === 0 ? 1 : detail === 1 ? 1.35 : 2.9;
    for (let n = 0; n < nodes; n++) {
      const v = 0.12 + 0.88 * (n + rand() * 0.6) / nodes, p = cane(v), side = a + turn * v + (n % 2 ? 1 : -1) * (0.7 + rand() * 0.8), shade = lerp(old, fresh, Math.min(1, rand() * 0.6 + p.t * 0.45));
      const three = detail === 2 ? [0] : [0, -1, 1];
      for (const f of three) {
        const b = side + f * 1.05, long = leaf.length * big * (f ? 0.82 : 1) * (0.8 + rand() * 0.45), half = leaf.width * big * 0.5 * (f ? 0.85 : 1), lift = 0.25 + rand() * 0.45, cb = Math.cos(b), sb = Math.sin(b);
        const stalk = f ? 0.018 : 0.03;
        const point = (u: number, across: number, fold = 0) => {
          const r = Math.cos(lift) * long * u + stalk, at: V3 = [p.x + cb * r - sb * half * across, Math.sin(lift) * long * u - u * u * long * 0.4 + fold, p.z + sb * r + cb * half * across];
          return m.vertex(at, at, [p.t, across, 0.25 + u * 0.75, 0], across === 0 ? lerp(shade, fresh, 0.5) : shade);
        };
        const root = point(0, 0), end = point(1, 0);
        if (detail > 0) { m.quad(root, point(0.42, 1, 0.004), point(0.42, -1, 0.004), end); continue; }
        // Both halves lifted from the middle rib, their edge in teeth.
        const steps = 4, rib = [root, ...Array.from({ length: steps - 1 }, (_, k) => point((k + 1) / steps, 0)), end];
        for (const s of [-1, 1]) for (let k = 0, before = -1; k < steps; k++) {
          const u = (k + 0.55) / steps, w = Math.sin(Math.PI * Math.min(1, 0.18 + u * 0.8)) ** 0.8, edge = point(u, s * w, half * 0.2 * w);
          const next = k + 1 < steps ? point((k + 1.02) / steps, s * Math.sin(Math.PI * Math.min(1, 0.18 + (k + 1) / steps * 0.8)) ** 0.8 * 0.93, half * 0.18) : end;
          if (s > 0) m.i.push(rib[k], rib[k + 1], edge, rib[k + 1], next, edge); else m.i.push(rib[k], edge, rib[k + 1], rib[k + 1], edge, next);
          // And what lies between the last notch and this tooth.
          if (before >= 0) { if (s > 0) m.i.push(rib[k], edge, before); else m.i.push(rib[k], before, edge); }
          before = next;
        }
      }
    }
    tips.push(cane(0.62), cane(0.86), cane(1));
  }
  if (fruit) for (let k = 0; k < fruit.clusters; k++) {
    const tip = tips[(k * 7 + Math.floor(rand() * 3)) % tips.length], many = detail === 2 ? 1 : 4 + Math.floor(rand() * 4), ripe = rand() < 0.72;
    for (let b = 0; b < many; b++) {
      const a = b * 2.4 + rand(), out = detail === 2 ? 0 : 0.02 + rand() * 0.022, y = 0.028 - b * 0.011, colour = lerp(fruit.red, fruit.ripe, ripe ? 1 - 0.8 * +(rand() < 0.12) : 0.1 + rand() * 0.4);
      const size = fruit.radius * (detail === 2 ? 2.6 : detail === 1 ? 1.25 : 1) * (0.85 + rand() * 0.35), mid: V3 = [tip.x * 1.04 + Math.cos(a) * out, y, tip.z * 1.04 + Math.sin(a) * out];
      berry(m, mid, size, Math.min(1, tip.t + 0.03), colour, detail);
    }
  }
  return finish(m);
}

/** Beads round a core; from further off only the core. */
function berry(m: Mesh, mid: V3, r: number, t: number, colour: number[], detail: number): void {
  const ball = (c: V3, r: number, around: number, rings: number) => {
    const rows: number[][] = [];
    for (let i = 0; i <= rings; i++) { const p = (i / rings) * Math.PI, row: number[] = []; for (let k = 0; k < around; k++) { const a = (k / around) * Math.PI * 2; row.push(m.vertex([c[0] + Math.sin(p) * Math.cos(a) * r, c[1] + Math.cos(p) * r * 1.1, c[2] + Math.sin(p) * Math.sin(a) * r], mid, [t, 0, 0.6, 3], colour)); } rows.push(row); }
    for (let i = 0; i < rings; i++) for (let k = 0; k < around; k++) { const n = (k + 1) % around; m.quad(rows[i][k], rows[i][n], rows[i + 1][k], rows[i + 1][n]); }
  };
  if (detail > 0) { ball(mid, r, 5, 3); return; }
  // Each bead eight faces, rounded by its light: there are over a thousand of them on a bush.
  const bead = (c: V3, r: number) => {
    const [px, nx, py, ny, pz, nz] = ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as V3[]).map(([x, y, z]) => m.vertex([c[0] + x * r, c[1] + y * r, c[2] + z * r], mid, [t, 0, 0.6, 3], colour));
    m.i.push(py, pz, px, py, px, nz, py, nz, nx, py, nx, pz, ny, px, pz, ny, nz, px, ny, nx, nz, ny, pz, nx);
  };
  for (let k = 0; k < 12; k++) { const up = 1 - ((k + 0.5) / 12) * 2, a = k * 2.39996, out = Math.sqrt(1 - up * up); bead([mid[0] + Math.cos(a) * out * r * 0.68, mid[1] + up * r * 0.82, mid[2] + Math.sin(a) * out * r * 0.68], r * 0.5); }
}

/** The plant from across the meadow: a stalk and a coloured head with its eye. */
export function buildSpeck(kind: FlowerKind): THREE.BufferGeometry {
  if (kind.form === 'fern') return buildFern(kind, 1, 2);
  if (kind.form === 'tussock') return buildTussock(kind, 1, 2);
  if (kind.form === 'ribbons') return buildRibbons(kind, 1, 2);
  if (kind.form === 'bramble') return buildBramble(kind, 1, 2);
  if (kind.form === 'fan') return buildFan(kind, 1, 2);
  if (kind.form === 'laurel') return buildLaurel(kind, 1, 2);
  if (kind.form === 'bush') {
    const m = new Mesh(), rand = rng(77);
    bushLeaves(m, kind, 1, 2);
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4, r = 0.3 * Math.sqrt(rand()), x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.018;
      const v = (dx: number, dz: number) => { const at: V3 = [x + dx * w, -dz * w * 0.4, z + dz * w]; return m.vertex(at, at, [1 - r * r * 1.2, 0, 0.6, 1], kind.petals.tip); };
      m.quad(v(-1, 1), v(1, 1), v(-1, -1), v(1, -1));
    }
    return finish(m);
  }
  const m = new Mesh(), { petals, disc } = kind, sides = 6;
  const ring = (reach: (angle: number) => [number, number], part: number, colour: number[]) => Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    const at = (angle: number): V3 => { const [r, y] = reach(angle); return [Math.cos(a) * r, y * 0.9 - Math.sin(a) * r * 0.4, Math.sin(a) * r]; };
    return m.vertex(at(petals.open), at(petals.shut), [1, 0, 0.6, part], colour);
  });
  const eye = ring(() => [disc.radius, disc.height * 0.5], 2, disc.colour), inner = ring(() => [disc.radius, 0], 1, petals.base), outer = ring((e) => [disc.radius + Math.cos(e) * petals.length * 0.86, Math.sin(e) * petals.length], 1, petals.tip);
  for (let k = 0; k < sides; k++) m.quad(inner[k], inner[(k + 1) % sides], outer[k], outer[(k + 1) % sides]);
  for (let k = 1; k < sides - 1; k++) m.i.push(eye[0], eye[k], eye[k + 1]);
  if (kind.form === 'bells') {
    // Bells down one side of the stem: from here a few slips of colour.
    m.p.length = m.s.length = m.n.length = m.c.length = m.a.length = m.i.length = 0;
    for (let k = 0; k < 4; k++) {
      const t = 0.98 - k * 0.1, x = 0.022 - k * 0.006, z = (k % 2 ? 1 : -1) * 0.007, v = (dx: number, y: number, c: number[]) => { const at: V3 = [x + dx, y, z + dx * 0.6]; return m.vertex(at, at, [t, 0, 0.6, 1], c); };
      m.quad(v(-0.005, -0.004, petals.base), v(0.005, -0.004, petals.base), v(-0.0075, -0.024, petals.tip), v(0.0075, -0.024, petals.tip));
    }
  }
  const at = (x: number, t: number) => m.vertex([x, 0, 0], [x, 0, 0], [t, 0, t, 0], lerp(GREEN, PALE, t));
  m.i.push(at(-0.003, 0), at(0.003, 0), at(0, 1));
  return finish(m);
}

/** `fine` is the plant at your feet; the other is the same plant from a few steps away. */
export function buildFlower(kind: FlowerKind, seed: number, fine: boolean): THREE.BufferGeometry {
  if (kind.form === 'fern') return buildFern(kind, seed, fine ? 0 : 1);
  if (kind.form === 'tussock') return buildTussock(kind, seed, fine ? 0 : 1);
  if (kind.form === 'ribbons') return buildRibbons(kind, seed, fine ? 0 : 1);
  if (kind.form === 'bramble') return buildBramble(kind, seed, fine ? 0 : 1);
  if (kind.form === 'fan') return buildFan(kind, seed, fine ? 0 : 1);
  if (kind.form === 'laurel') return buildLaurel(kind, seed, fine ? 0 : 1);
  const m = new Mesh(), rand = rng(seed * 7919 + 13);
  const { petals, disc, leaf } = kind;
  const heads = kind.heads[0] + Math.round(rand() * (kind.heads[1] - kind.heads[0]));

  const tube = (from: V3, t0: number, to: V3, t1: number, r0: number, r1: number, rows: number, sides: number) => {
    let last: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows, e = t * t * (3 - 2 * t), rad = r0 + (r1 - r0) * t;
      const ring: number[] = [];
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const at: V3 = [from[0] + (to[0] - from[0]) * e + Math.cos(a) * rad, 0, from[2] + (to[2] - from[2]) * e + Math.sin(a) * rad];
        ring.push(m.vertex(at, at, [t0 + (t1 - t0) * t, 0, t], lerp(GREEN, PALE, t)));
      }
      if (last.length) for (let k = 0; k < sides; k++) m.quad(last[k], last[(k + 1) % sides], ring[k], ring[(k + 1) % sides]);
      last = ring;
    }
  };

  const head = (x: number, z: number, t: number, size: number) => {
    // It leans a little toward the light (+z).
    const lean = 0.25 + rand() * 0.45, side = (rand() - 0.5) * 0.5, cl = Math.cos(lean), sl = Math.sin(lean);
    const place = (px: number, py: number, pz: number): V3 => {
      const y = py * cl - pz * sl, zz = py * sl + pz * cl;
      return [x + (px + y * side) * size, y * size, z + zz * size];
    };
    const perRing = fine ? petals.count : Math.min(petals.count, petals.count > 8 ? 8 : 5);
    const rows = fine ? 4 : 1, cols = fine ? 2 : 1, broad = Math.min(2.4, petals.count / perRing);
    const rings = fine ? petals.rings : 1;
    for (let ring = 0; ring < rings; ring++) for (let k = 0; k < perRing; k++) {
      const a = ((k + ring * 0.5 + (rand() - 0.5) * 0.3) / perRing) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const long = petals.length * (1 - ring * 0.2) * (0.9 + rand() * 0.2), raise = ring * 0.32 + (rand() - 0.5) * 0.16;
      const ripple = rand() * 6, twist = (rand() - 0.5) * 0.35;
      const shape = (angle: number, u: number, v: number): V3 => {
        // Along: an arc that starts at `angle` and bends by `curl`.
        let r = disc.radius * 0.75, y = 0;
        const n = 6;
        for (let q = 0; q < n; q++) { const e = angle + raise - petals.curl * ((q + 0.5) / n) * v; r += Math.cos(e) * long * v / n; y += Math.sin(e) * long * v / n; }
        const swell = v < petals.widest ? Math.pow(v / petals.widest, 0.75) : Math.sqrt(Math.max(0, 1 - ((v - petals.widest) / (1.04 - petals.widest)) ** 2));
        const w = petals.width * broad * 0.5 * Math.max(0.12, swell) * u;
        const cup = Math.abs(u) ** 2 * petals.width * 0.16 + Math.sin(v * 5 + ripple + u * 2.4) * petals.width * 0.05 * v + u * twist * petals.width * 0.4 * v;
        return place(ca * r - sa * w, y + cup, sa * r + ca * w);
      };
      let last: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const row: number[] = [];
        for (let c = 0; c <= cols; c++) {
          const u = cols === 1 ? c * 2 - 1 : c - 1;
          const v = fine ? r / rows : 0.08 + 0.86 * r;
          const at = v * (1 - petals.notch * (v > 0.9 && Math.abs(u) < 0.5 ? 0.35 : 0));
          row.push(m.vertex(shape(petals.open, u, at), shape(petals.shut, u, at), [t, u, v, 1], lerp(petals.base, petals.tip, Math.min(1, v * 1.7))));
        }
        for (let c = 0; c < cols && last.length; c++) m.quad(last[c], last[c + 1], row[c], row[c + 1]);
        last = row;
      }
    }
    // The disc: a dome of florets, and the green cup under it.
    const sides = fine ? 12 : 6, drows = fine ? 4 : 2;
    for (const under of [false, true]) {
      let last: number[] = [];
      for (let r = 0; r <= drows; r++) {
        const v = r / drows, row: number[] = [];
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2, rad = disc.radius * (under ? 0.95 : 1) * Math.sin(v * Math.PI / 2);
          const bump = under ? 0 : fine ? ((k + r) % 2) * disc.radius * 0.1 : 0;
          const at = place(Math.cos(a) * rad, under ? -disc.radius * 0.9 * Math.cos(v * Math.PI / 2) : disc.height * Math.cos(v * Math.PI / 2) + bump, Math.sin(a) * rad);
          row.push(m.vertex(at, at, [t, 0, v, under ? 0 : 2], under ? GREEN : lerp(disc.colour, disc.rim, v * v)));
        }
        for (let k = 0; k < sides && last.length; k++) {
          const a = last[k], b = last[(k + 1) % sides], c = row[k], d = row[(k + 1) % sides];
          if (under) m.quad(b, a, d, c); else m.quad(a, b, c, d);
        }
        last = row;
      }
    }
  };

  /** A hanging bell: six petals joined in a tube, their tips rolled back. */
  const bell = (x: number, z: number, t: number, out: number, size: number, open: number) => {
    const ca = Math.cos(out), sa = Math.sin(out), rows = fine ? 5 : 2, sides = fine ? 12 : 6, long = petals.length * size, wide = disc.radius * size;
    const arm = 0.009 * size, px = x + ca * arm, pz = z + sa * arm, tilt = 0.35;
    if (fine) { // the short stalk it hangs from
      const s = (r: number, w: number) => { const at: V3 = [x + ca * arm * r - sa * w, 0.003 * Math.sin(r * 3), z + sa * arm * r + ca * w]; return m.vertex(at, at, [t, 0, 1, 0], petals.base); };
      m.quad(s(0, -0.0005), s(0, 0.0005), s(1, -0.0005), s(1, 0.0005));
    }
    let last: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, row: number[] = [], roll = Math.max(0, v - 0.72) / 0.28;
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2, petal = fine ? Math.abs(Math.cos(a * 3)) : 1;
        const rad = wide * (0.35 + 0.75 * Math.min(1, v * 3.2) + 0.12 * v) + roll * roll * open * 0.0062 * size * petal;
        const down = long * (v - roll * roll * open * 0.22 - (fine ? (1 - petal) * roll * 0.22 : 0));
        const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad, lean = down * tilt;
        const at: V3 = [px + cx + ca * lean, -down + 0.002 - (cx * ca + cz * sa) * -tilt * 0.4, pz + cz + sa * lean];
        row.push(m.vertex(at, at, [t, Math.cos(a * 3), v, 1], lerp(petals.base, petals.tip, Math.min(1, v * 1.2))));
      }
      for (let k = 0; k < sides && last.length; k++) m.quad(last[k], last[k + 1], row[k], row[k + 1]);
      last = row;
    }
  };

  const sides = fine ? 5 : 3;
  if (kind.form === 'bells') {
    // The stem nods over at the top, and the bells hang from that side; the last ones are still buds.
    const nod = (t: number) => 0.07 * Math.max(0, (t - 0.55) / 0.45) ** 2;
    let last: number[] = [];
    for (let r = 0; r <= (fine ? 9 : 4); r++) {
      const t = r / (fine ? 9 : 4), rad = 0.0021 - 0.0011 * t, row = Array.from({ length: sides }, (_, k) => {
        const a = (k / sides) * Math.PI * 2, at: V3 = [nod(t) + Math.cos(a) * rad, 0, Math.sin(a) * rad];
        return m.vertex(at, at, [t, 0, t, 0], lerp(GREEN, petals.base, Math.max(0, t - 0.6) * 1.6));
      });
      if (last.length) for (let k = 0; k < sides; k++) m.quad(last[k], last[(k + 1) % sides], row[k], row[(k + 1) % sides]);
      last = row;
    }
    for (let h = 0; h < heads; h++) { const up = h / (heads - 1), t = 0.6 + 0.4 * up; bell(nod(t), 0, t, (h % 2 ? 0.75 : -0.75) * (1 - up * 0.6) + (rand() - 0.5) * 0.5, 1.12 - up * 0.42, up > 0.85 ? 0.15 : 1); }
  } else if (kind.form === 'bush') {
    // Heads on bare stalks, well clear of the leaves.
    bushLeaves(m, kind, seed, fine ? 0 : 1);
    for (let h = 0; h < heads; h++) {
      const a = h * 2.39996 + rand() * 0.8, r = h === 0 ? 0 : 0.34 * Math.sqrt(rand()), x = Math.cos(a) * r, z = Math.sin(a) * r, t = h === 0 ? 1 : 1 - r * r * 1.6 + rand() * 0.06;
      tube([x * 0.7, 0, z * 0.7], t * 0.6, [x, 0, z], t, 0.0016, 0.001, fine ? 4 : 1, sides);
      head(x, z, t, 0.95 + rand() * 0.35);
    }
    return finish(m);
  } else {
    tube([0, 0, 0], 0, [0, 0, 0], 1, 0.0022, 0.0013, fine ? 8 : 3, sides);
    head(0, 0, 1, 1);
  }
  for (let h = 1; h < heads && !kind.form; h++) {
    const a = rand() * Math.PI * 2, out = 0.035 + rand() * 0.05, from = 0.4 + rand() * 0.25, to = 0.78 + rand() * 0.2;
    const x = Math.cos(a) * out, z = Math.sin(a) * out;
    tube([0, 0, 0], from, [x, 0, z], to, 0.0014, 0.001, fine ? 5 : 2, sides);
    head(x, z, to, 0.72 + rand() * 0.25);
  }
  for (let l = 0; l < leaf.count; l++) {
    const a = l * 2.4 + rand(), low = l < leaf.count * 0.6, t = low ? 0.03 + rand() * 0.06 : 0.2 + rand() * 0.4, size = (low ? 1.15 : 0.65) * (0.8 + rand() * 0.4);
    const ca = Math.cos(a), sa = Math.sin(a), rise = 0.5 + rand() * 0.6, rows = fine ? 5 : 2;
    let last: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, w = leaf.width * size * 0.5 * (Math.sin(Math.PI * Math.min(1, v * 0.92 + 0.08)) + 0.05), len = leaf.length * size * v;
      const y = len * Math.sin(rise) - v * v * leaf.length * size * 0.45;
      const row = [-1, 0, 1].map((u) => {
        const at: V3 = [ca * len - sa * w * u, y + Math.abs(u) * w * 0.4, sa * len + ca * w * u];
        return m.vertex(at, at, [t, u, v, 0], lerp(GREEN, PALE, u === 0 ? 0.8 : 0.25));
      });
      if (last.length) { m.quad(last[0], last[1], row[0], row[1]); m.quad(last[1], last[2], row[1], row[2]); }
      last = row;
    }
  }

  return finish(m);
}

/** Normals from the open flower, with the stem at a usual height. */
function finish(m: Mesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), tall = 0.45;
  const lifted = new Float32Array(m.p.length);
  for (let v = 0; v < m.p.length / 3; v++) { lifted[v * 3] = m.p[v * 3]; lifted[v * 3 + 1] = m.p[v * 3 + 1] + m.a[v * 4] * tall; lifted[v * 3 + 2] = m.p[v * 3 + 2]; }
  g.setAttribute('position', new THREE.BufferAttribute(lifted, 3));
  g.setIndex(m.i);
  g.computeVertexNormals();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.p, 3));
  g.setAttribute('aShut', new THREE.Float32BufferAttribute(m.s, 3));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(m.c, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(m.a, 4));
  return g;
}
