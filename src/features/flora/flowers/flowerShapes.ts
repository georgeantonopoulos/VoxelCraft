import * as THREE from 'three';
import type { FlowerKind } from './flowerKinds';

/**
 * Builds one plant of a kind. Everything is placed relative to the stem, which
 * is one unit tall and is stretched and bent in the shader:
 *   position / aShut  metres away from the stem's centre line, open and shut
 *   aPart             x place up the stem, y across (-1..1), z along, w 0 green 1 petal 2 disc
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

/** The plant from across the meadow: a stalk and a coloured head with its eye. */
export function buildSpeck(kind: FlowerKind): THREE.BufferGeometry {
  const m = new Mesh(), { petals, disc } = kind, sides = 6;
  const ring = (reach: (angle: number) => [number, number], part: number, colour: number[]) => Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    const at = (angle: number): V3 => { const [r, y] = reach(angle); return [Math.cos(a) * r, y * 0.9 - Math.sin(a) * r * 0.4, Math.sin(a) * r]; };
    return m.vertex(at(petals.open), at(petals.shut), [1, 0, 0.6, part], colour);
  });
  const eye = ring(() => [disc.radius, disc.height * 0.5], 2, disc.colour), inner = ring(() => [disc.radius, 0], 1, petals.base), outer = ring((e) => [disc.radius + Math.cos(e) * petals.length * 0.86, Math.sin(e) * petals.length], 1, petals.tip);
  for (let k = 0; k < sides; k++) m.quad(inner[k], inner[(k + 1) % sides], outer[k], outer[(k + 1) % sides]);
  for (let k = 1; k < sides - 1; k++) m.i.push(eye[0], eye[k], eye[k + 1]);
  const at = (x: number, t: number) => m.vertex([x, 0, 0], [x, 0, 0], [t, 0, t, 0], lerp(GREEN, PALE, t));
  m.i.push(at(-0.003, 0), at(0.003, 0), at(0, 1));
  return finish(m);
}

/** `fine` is the plant at your feet; the other is the same plant from a few steps away. */
export function buildFlower(kind: FlowerKind, seed: number, fine: boolean): THREE.BufferGeometry {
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

  const sides = fine ? 5 : 3;
  tube([0, 0, 0], 0, [0, 0, 0], 1, 0.0022, 0.0013, fine ? 8 : 3, sides);
  head(0, 0, 1, 1);
  for (let h = 1; h < heads; h++) {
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
