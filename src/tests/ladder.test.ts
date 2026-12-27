import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { edgeAhead, hangs, LADDER, LadderClimber, type Hanging } from '@features/rope/ladder';
import { Walker, type Mover } from '@features/player/walker';

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
type Height = (x: number, z: number) => number;
const land = (height: Height, solid?: (x: number, y: number) => boolean) => ({ density: (x: number, y: number, z: number) => (solid?.(x, y) ? 1 : THREE.MathUtils.clamp(0.5 + height(x, z) - y, 0, 1)) });
/** Flat at 8 up to x = 0, then down to 0: the drop is towards +x. */
const cliff = (x: number) => 8 * THREE.MathUtils.clamp(1 - x / 0.3, 0, 1);

/** Two balls of 0.35 pushed out of the land, as the engine would. */
const moverIn = (l: ReturnType<typeof land>, w: Walker): Mover => (dx, dy, dz) => {
  const p = w.at.clone().add(v(dx, dy, dz));
  let grounded = false;
  for (let pass = 0; pass < 6; pass++) for (const up of [-0.45, 0.45]) for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    if (l.density(p.x + Math.cos(a) * 0.35, p.y + up + Math.sin(a) * 0.35, p.z) <= 0.5) continue;
    p.x -= Math.cos(a) * 0.012; p.y -= Math.sin(a) * 0.012;
    if (Math.sin(a) < -0.75) grounded = true;
  }
  return { x: p.x - w.at.x, y: p.y - w.at.y, z: p.z - w.at.z, grounded };
};
const hung = (l: ReturnType<typeof land>, from = v(-1, 8)): Hanging => { const edge = edgeAhead(l, from, 1, 0)!; return { edge, ...hangs(l, edge) }; };
/** `x`: the way walked, -1 towards the rock. */
const run = (seconds: number, w: Walker, c: LadderClimber, l: ReturnType<typeof land>, h: Hanging, x: number, seen?: () => void, z = 0) => {
  const move = moverIn(l, w);
  for (let t = 0; t < seconds; t += 1 / 60) { w.step(1 / 60, c.wish(1 / 60, w.at, w.velocity.y > 0.5 && !c.on, w.grounded, false, false, { x, z, speed: 4, jump: false }, [h]), move); seen?.(); }
};

describe('where a ladder hangs', () => {
  it('finds the edge ahead, and pegs behind it', () => {
    const e = edgeAhead(land(cliff), v(-1.5, 8), 1, 0)!;
    expect(e.peg.x).toBeLessThan(-0.2);
    expect(e.peg.y).toBeCloseTo(8, 1);
  });

  it('finds a rounded edge over a leaning face too, as the land makes them', () => {
    const lean = (x: number) => 9 - 9 * THREE.MathUtils.smoothstep(x, 0, 5), l = land(lean), e = edgeAhead(l, v(-1, 9), 1, 0)!;
    expect(e).not.toBeNull();
    const { line, grounded } = hangs(l, e), foot = line[line.length - 1];
    expect(grounded).toBe(true);
    expect(foot.y).toBeLessThan(1);
    for (const p of line) expect(p.y - lean(e.peg.x + p.out)).toBeLessThan(1.2); // it lies along the face
  });

  it('wants a drop: not on level ground, a step, before a wall, or away from the edge', () => {
    expect(edgeAhead(land(() => 3), v(0, 3), 1, 0)).toBeNull();
    expect(edgeAhead(land((x) => (x < 0 ? 3 : 2)), v(-1, 3), 1, 0)).toBeNull();
    expect(edgeAhead(land((x) => (x < 1 ? 3 : 9)), v(0, 3), 1, 0)).toBeNull();
    expect(edgeAhead(land(cliff), v(-1, 8), -1, 0)).toBeNull();
  });

  it('hangs to the ground, never inside the rock, and is as long as it is', () => {
    const l = land(cliff), { line, grounded } = hangs(l, edgeAhead(l, v(-1, 8), 1, 0)!), e = edgeAhead(l, v(-1, 8), 1, 0)!;
    expect(grounded).toBe(true);
    expect(line[line.length - 1].y).toBeLessThan(0.3);
    for (const p of line) expect(l.density(e.peg.x + p.out, p.y, 0)).toBeLessThanOrEqual(0.5);
    const deep = land((x) => 40 * THREE.MathUtils.clamp(1 - x / 0.3, 0, 1)), far = hangs(deep, edgeAhead(deep, v(-1, 40), 1, 0)!);
    const long = far.line.reduce((sum, p, i) => sum + (i ? Math.hypot(p.out - far.line[i - 1].out, p.y - far.line[i - 1].y) : 0), 0);
    expect(far.grounded).toBe(false);
    expect(long).toBeCloseTo(LADDER.length, 0);
  });

  it('is pushed out by a bulge and hangs straight below it', () => {
    const l = land(cliff, (x, y) => Math.hypot(x - 0.2, y - 4) < 0.8), { line } = hangs(l, edgeAhead(l, v(-1, 8), 1, 0)!);
    const low = line.filter((p) => p.y < 3);
    expect(low.length).toBeGreaterThan(5);
    expect(new Set(low.map((p) => p.out.toFixed(2))).size).toBe(1);
    expect(low[0].out).toBeGreaterThan(line.find((p) => p.y < 6)!.out + 0.3);
  });
});

describe('somebody on it', () => {
  it('walks up from the foot and stands on top', () => {
    const l = land(cliff), h = hung(l), w = new Walker(7), c = new LadderClimber();
    w.place(1.6, 0.8, 0);
    run(8, w, c, l, h, -1);
    expect(w.at.y).toBeGreaterThan(8.6);
    expect(w.at.x).toBeLessThan(0);
    expect(c.on).toBeNull();
  });

  it('steps off the edge, is caught by it and comes down without a fall', () => {
    const l = land(cliff), h = hung(l), w = new Walker(7), c = new LadderClimber();
    w.place(-1.5, 8.8, 0);
    let fastest = 0;
    run(7, w, c, l, h, 1, () => { fastest = Math.min(fastest, w.velocity.y); });
    expect(w.at.y).toBeLessThan(1.1);
    expect(fastest).toBeGreaterThan(-4);
  });

  it('stays where it is when nothing is asked, and lets go with a jump', () => {
    const l = land(cliff), h = hung(l), w = new Walker(7), c = new LadderClimber();
    w.place(0.8, 4, 0);
    run(2, w, c, l, h, 0);
    expect(c.on).not.toBeNull();
    expect(Math.abs(w.at.y - 4)).toBeLessThan(0.7);
    const wish = c.wish(1 / 60, w.at, false, false, false, true, { x: 0, z: 0, speed: 0, jump: true }, [h]);
    expect(wish.kick!.x).toBeGreaterThan(1);
    expect(c.on).toBeNull();
    run(0.3, w, c, l, h, 0);
    expect(c.on).toBeNull();
  });

  it('comes down a leaning face without sliding', () => {
    const l = land((x) => 9 - 9 * THREE.MathUtils.smoothstep(x, 0, 5)), h = hung(l, v(-1, 9)), w = new Walker(7), c = new LadderClimber();
    w.place(-1, 9.9, 0);
    let fastest = 0;
    run(8, w, c, l, h, 1, () => { fastest = Math.min(fastest, w.velocity.y); });
    expect(w.at.y).toBeLessThan(1.5);
    expect(fastest).toBeGreaterThan(-4);
  });

  it('goes up a leaning face and stands on top', () => {
    const l = land((x) => 9 - 9 * THREE.MathUtils.smoothstep(x, 0, 5)), h = hung(l, v(-1, 9)), w = new Walker(7), c = new LadderClimber();
    w.place(6, 0.9, 0);
    run(12, w, c, l, h, -1);
    expect(w.at.y).toBeGreaterThan(9.3);
    expect(c.on).toBeNull();
  });

  it('goes up past a bulge', () => {
    const l = land(cliff, (x, y) => Math.hypot(x - 0.2, y - 4) < 0.8), h = hung(l), w = new Walker(7), c = new LadderClimber();
    w.place(1.9, 0.8, 0);
    run(10, w, c, l, h, -1);
    expect(w.at.y).toBeGreaterThan(8.6);
  });

  it('walks away once down, without a jump, and steps off sideways too', () => {
    const steep = land(cliff), leaning = land((x) => 9 - 9 * THREE.MathUtils.smoothstep(x, 0, 5));
    for (const [l, top] of [[steep, 8], [leaning, 9]] as const) {
      const h = hung(l, v(-1, top)), w = new Walker(7), c = new LadderClimber();
      w.place(-1.5, top + 0.8, 0);
      run(10, w, c, l, h, 1);
      expect(c.on).toBeNull();
      expect(w.at.x).toBeGreaterThan(8);
    }
    const h = hung(steep), w = new Walker(7), c = new LadderClimber();
    w.place(1.2, 0.8, 0);
    run(0.6, w, c, steep, h, -1);
    expect(c.on).not.toBeNull();
    run(2, w, c, steep, h, 0, undefined, 1);
    expect(c.on === null || w.at.y > 1.6).toBe(true);
  });

  it('does not hold who walks along a ledge it passes, or along a rounded edge', () => {
    const ledge = land((x) => (x < 0 ? 8 : x < 0.6 ? 4 : 0)), h = hung(ledge), w = new Walker(7), c = new LadderClimber();
    w.place(0.36, 4.8, -2);
    run(1, w, c, ledge, h, 0, () => expect(c.on).toBeNull(), 1);
    const round = land((x) => (x < 0 ? 8 : x < 1.5 ? 8 - 1.5 + Math.sqrt(2.25 - x * x) : 0)), r = hung(round), y = (x: number) => 6.5 + Math.sqrt(2.25 - x * x), p = new Walker(7), d = new LadderClimber();
    p.place(0.8, y(0.8) + 0.95, -2);
    run(0.9, p, d, round, r, 0, () => { if (p.grounded) expect(d.on).toBeNull(); }, 1);
  });

  it('is taken hold of out of water, and let go into it', () => {
    const l = land(cliff), h = hung(l), c = new LadderClimber(), walk = (x: number) => ({ x, z: 0, speed: 2, jump: false });
    c.wish(1 / 60, v(0.8, 1), false, false, true, false, walk(-1), [h]);
    expect(c.on).not.toBeNull();
    c.wish(1 / 60, v(0.8, 1), false, false, true, false, walk(1), [h]);
    expect(c.on).toBeNull();
    c.wish(1, v(0.8, 3), false, false, true, false, walk(1), [h]);
    expect(c.on).toBeNull();
  });

  it('leaves alone who walks by', () => {
    const l = land(cliff), h = hung(l), w = new Walker(7), c = new LadderClimber();
    w.place(1.2, 0.8, 0);
    run(1, w, c, l, h, 1);
    expect(c.on).toBeNull();
    expect(w.at.x).toBeGreaterThan(3);
  });
});
