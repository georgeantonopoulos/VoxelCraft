import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readCreature, type CreatureFile } from '@features/creatures/body/creatureFile';

/** Draws creature files without a browser: a small z-buffer painter for looking at rigs and gaits. */

export const loadCreature = (file: string): CreatureFile => {
  const b = readFileSync(file);
  return readCreature(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

/** An orthographic look: `right` and `up` of the picture in the world, where its middle is, pixels per metre. */
export interface View { right: number[]; up: number[]; at: number[]; scale: number }
export const viewFrom = (turn: number, down: number, at: number[], scale: number): View => {
  const c = Math.cos(turn), s = Math.sin(turn), cd = Math.cos(down), sd = Math.sin(down);
  return { right: [c, 0, -s], up: [-s * sd, cd, -c * sd], at, scale };
};
const dot = (a: number[], x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z;
const hue = (i: number) => { const h = (i * 0.381966) % 1 * 6; return [0, 4, 2].map((o) => 0.35 + 0.65 * Math.min(1, Math.max(0, Math.abs(((h + o) % 6) - 3) - 1))); };

export class Sheet {
  readonly px: Uint8Array;
  private readonly depth: Float32Array;
  constructor(readonly w: number, readonly h: number) { this.px = new Uint8Array(w * h * 3).fill(226); this.depth = new Float32Array(w * h).fill(-1e9); }

  dot(x: number, y: number, r: number, c: number[]): void {
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.px.set(c, (i + j * this.w) * 3);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number[], r = 0.6): void {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
    for (let i = 0; i <= n; i++) this.dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r, c);
  }

  /** The skin under these bones (12 numbers each, as `writeBones` makes them), in a cell of the sheet; `byBone` paints whose it is. */
  creature(file: CreatureFile, bones: Float32Array, view: View, cell: [number, number, number, number], byBone = false): void {
    const { position, joint, weight, index, coat } = file.arrays, P = position.data, J = joint.data, W = weight.data, n = P.length / 3;
    const [cx, cy, cw, ch] = cell, mx = cx + cw / 2, my = cy + ch / 2, out = new Float32Array(n * 3);
    const [r, u] = [view.right, view.up], f = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]];
    for (let v = 0; v < n; v++) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 4; k++) {
        const w = W[v * 4 + k] / 255; if (!w) continue;
        const o = J[v * 4 + k] * 12, a = P[v * 3], b = P[v * 3 + 1], c = P[v * 3 + 2];
        x += w * (bones[o] * a + bones[o + 1] * b + bones[o + 2] * c + bones[o + 3]);
        y += w * (bones[o + 4] * a + bones[o + 5] * b + bones[o + 6] * c + bones[o + 7]);
        z += w * (bones[o + 8] * a + bones[o + 9] * b + bones[o + 10] * c + bones[o + 11]);
      }
      x -= view.at[0]; y -= view.at[1]; z -= view.at[2];
      out[v * 3] = mx + dot(r, x, y, z) * view.scale; out[v * 3 + 1] = my - dot(u, x, y, z) * view.scale; out[v * 3 + 2] = dot(f, x, y, z) * view.scale;
    }
    const I = index.data;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = out[b] - out[a], uy = out[b + 1] - out[a + 1], uz = out[b + 2] - out[a + 2], vx = out[c] - out[a], vy = out[c + 1] - out[a + 1], vz = out[c + 2] - out[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, area = ux * vy - uy * vx;
      if (area >= 0) continue; // y runs down the picture: what faces away
      const l = Math.hypot(nx, ny, nz) || 1, light = 0.3 + 0.7 * Math.max(0, (nx * 0.35 + ny * 0.75 - nz * 0.55) / l);
      const base = byBone ? hue(J[I[t] * 4]) : coat.data[I[t] * 3 + 2] ? [0.25, 0.2, 0.16] : [0.78, 0.6, 0.42];
      const rgb = base.map((k) => Math.min(255, k * light * 300));
      const x0 = Math.max(cx, Math.floor(Math.min(out[a], out[b], out[c]))), x1 = Math.min(cx + cw - 1, Math.ceil(Math.max(out[a], out[b], out[c])));
      const y0 = Math.max(cy, Math.floor(Math.min(out[a + 1], out[b + 1], out[c + 1]))), y1 = Math.min(cy + ch - 1, Math.ceil(Math.max(out[a + 1], out[b + 1], out[c + 1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - out[a], py = y + 0.5 - out[a + 1], s = (px * vy - py * vx) / area, q = (ux * py - uy * px) / area;
        if (s < 0 || q < 0 || s + q > 1) continue;
        const d = out[a + 2] + s * uz + q * vz, i = x + y * this.w;
        if (d > this.depth[i]) { this.depth[i] = d; this.px.set(rgb, i * 3); }
      }
    }
  }

  save(path: string): void {
    writeFileSync(`${path}.ppm`, Buffer.concat([Buffer.from(`P6 ${this.w} ${this.h} 255\n`), this.px]));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${path}.ppm`, path]);
    execFileSync('rm', [`${path}.ppm`]);
  }
}
