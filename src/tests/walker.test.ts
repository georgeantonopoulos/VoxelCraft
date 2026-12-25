import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Eye, Walker, type Mover, type Wish } from '@features/player/walker';

/** Flat ground at y = 0 up to `edge`, nothing beyond it; a wall at x = `wall`. */
const land = (walker: Walker, { edge = Infinity, wall = Infinity } = {}): Mover => (dx, dy, dz) => {
  const x = Math.min(walker.at.x + dx, wall), floor = x < edge ? 0 : -Infinity;
  const y = Math.max(walker.at.y + dy, floor);
  return { x: x - walker.at.x, y: y - walker.at.y, z: dz, grounded: y <= floor + 1e-6 };
};
const go = (walker: Walker, move: Mover, seconds: number, wish: Partial<Wish>, fps = 60, each?: (t: number) => void) => {
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    walker.step(1 / fps, { x: 0, z: 0, speed: 5, jump: false, ...wish }, move);
    each?.((i + 1) / fps);
  }
};
const standing = () => { const w = new Walker(9); w.place(0, 0, 0); go(w, land(w), 0.2, {}); return w; };

describe('walking', () => {
  it('covers the same ground at any frame rate, evenly', () => {
    const far = [30, 47, 60, 120].map((fps) => {
      const w = standing(), steps: number[] = [];
      go(w, land(w), 1, { x: 1 }, fps);
      const from = w.at.x;
      let last = from;
      go(w, land(w), 2, { x: 1 }, fps, () => { steps.push(w.at.x - last); last = w.at.x; });
      expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
      return (w.at.x - from) / (Math.round(2 * fps) / fps);
    });
    for (const f of far) expect(f).toBeCloseTo(5, 3);
  });

  it('gets going and stops quickly, but not in one frame', () => {
    const w = standing();
    go(w, land(w), 1 / 60, { x: 1 });
    expect(w.velocity.x).toBeGreaterThan(0.5);
    expect(w.velocity.x).toBeLessThan(3);
    go(w, land(w), 0.5, { x: 1 });
    const at = w.at.x;
    go(w, land(w), 0.5, {});
    expect(w.velocity.x).toBe(0);
    expect(w.at.x - at).toBeLessThan(0.4);
  });

  it('jumps equally high at any frame rate', () => {
    const tops = [30, 60, 144].map((fps) => {
      const w = standing();
      let top = 0;
      w.step(1 / fps, { x: 0, z: 0, speed: 5, jump: true }, land(w));
      go(w, land(w), 1.2, {}, fps, () => { top = Math.max(top, w.at.y); });
      expect(w.grounded).toBe(true);
      return top;
    });
    for (const top of tops) expect(Math.abs(top - tops[1])).toBeLessThan(0.05);
    expect(tops[1]).toBeCloseTo(81 / 40, 1);
  });

  it('a press just after the edge, or just before landing, still jumps; one in mid-air does not', () => {
    const late = standing();
    const cliff = land(late, { edge: 1 });
    while (late.at.x < 1) go(late, cliff, 1 / 60, { x: 1 });
    go(late, cliff, 0.05, { x: 1 });
    go(late, cliff, 1 / 60, { x: 1, jump: true });
    expect(late.velocity.y).toBeGreaterThan(7);

    const early = standing();
    early.place(0, 0.4, 0);
    early.velocity.y = -5;
    go(early, land(early), 1 / 60, { jump: true });
    go(early, land(early), 0.1, {});
    expect(early.velocity.y).toBeGreaterThan(4);

    const mid = standing();
    mid.place(0, 30, 0);
    go(mid, land(mid), 0.3, {});
    go(mid, land(mid), 1 / 60, { jump: true });
    expect(mid.velocity.y).toBeLessThan(0);
  });

  it('a wall leaves no speed behind it', () => {
    const w = standing();
    go(w, land(w, { wall: 2 }), 2, { x: 1 });
    expect(w.at.x).toBe(2);
    expect(Math.abs(w.velocity.x)).toBeLessThan(0.6);
  });
});

describe('the eye', () => {
  it('follows a step in the ground smoothly and ends level', () => {
    const eye = new Eye();
    eye.shift(0.4);
    const heights = Array.from({ length: 60 }, () => eye.step(1 / 60, 0, true, 0, 1, 0).y);
    expect(heights[0]).toBeLessThan(-0.25);
    for (let i = 1; i < heights.length; i++) expect(heights[i] - heights[i - 1]).toBeLessThan(0.1);
    expect(Math.abs(heights[59])).toBeLessThan(0.005);
  });

  it('climbing, goes at an even pace however uneven the frames and the body are', () => {
    const eye = new Eye(), back = new THREE.Vector3(), frames = [1 / 60, 1 / 20, 1 / 60, 1 / 12, 1 / 30];
    let body = 0, last = 0, slowest = 9, fastest = 0;
    for (let i = 0; i < 120; i++) {
      const dt = frames[i % 5], up = 1.7 * dt;
      body += up;
      eye.follow(back.set(0, -up, 0));
      const now = body + eye.step(dt, 0, false, 0, 1, 0).y, speed = (now - last) / dt;
      last = now;
      if (i > 40) { slowest = Math.min(slowest, speed); fastest = Math.max(fastest, speed); }
    }
    expect(slowest).toBeGreaterThan(1.6);
    expect(fastest).toBeLessThan(1.8);
  });

  it('dips on landing and comes back', () => {
    const eye = new Eye();
    eye.land(9);
    const heights = Array.from({ length: 90 }, () => eye.step(1 / 60, 0, true, 0, 1, 0).y);
    expect(Math.min(...heights)).toBeLessThan(-0.02);
    expect(Math.min(...heights)).toBeGreaterThan(-0.15);
    expect(Math.abs(heights[89])).toBeLessThan(0.005);
  });
});
