import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ItemType } from '@/types';
import { isHook, RopeLine, ROPE, tug, type Land } from '@features/rope/rope';
import { Climber, type Asked } from '@features/rope/climber';
import { Walker, type Mover } from '@features/player/walker';

/** Solid where the ground is higher than y: densities fall off over a metre, like the game's. */
const land = (height: (x: number, z: number) => number, more: Partial<Land> = {}): Land => ({
  density: (x, y, z) => THREE.MathUtils.clamp(0.5 + height(x, z) - y, 0, 1),
  soft: () => false, loose: () => false, upright: () => false, thing: () => null, ...more,
});
const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** Ground at 0, a cliff at x = 0..0.5 up to 8, flat on top. */
const cliff = (x: number) => 8 * THREE.MathUtils.clamp(x / 0.5, 0, 1);

/** A ball of 0.4 (feet) moved through the land and pushed out of it, as the engine would. */
const moverIn = (l: Land, w: Walker): Mover => (dx, dy, dz, _stick, steep) => {
  const p = w.at.clone().add(v(dx, dy, dz));
  let grounded = false;
  for (let pass = 0; pass < 6; pass++) for (const up of [-0.4, 0.4]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, x = p.x + Math.cos(a) * 0.4, y = p.y + up + Math.sin(a) * 0.4;
      if (l.density(x, y, p.z) <= 0.5) continue;
      p.x -= Math.cos(a) * 0.012; p.y -= Math.sin(a) * 0.012;
      if (Math.sin(a) < -0.75) grounded = true;
    }
  }
  void steep;
  return { x: p.x - w.at.x, y: p.y - w.at.y, z: p.z - w.at.z, grounded };
};
const ask = (more: Partial<Asked> = {}): Asked => ({ on: 0, side: 0, leap: false, sideX: 0, sideZ: 1, aheadX: 1, aheadZ: 0, ...more });
const run = (seconds: number, w: Walker, c: Climber, l: Land, asked: Asked, seen?: () => void) => {
  const move = moverIn(l, w), dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const walk = { x: asked.on * asked.aheadX, z: 0, speed: 4, jump: false };
    w.step(dt, c.wish(dt, w.at, w.grounded, asked, walk, l), move);
    seen?.();
  }
};

describe('a hook', () => {
  it('is a stick with a flint to the side and a rope at its foot', () => {
    expect(isHook({ attachments: { side_left: ItemType.SHARD, tail: ItemType.ROPE } })).toBe(true);
    expect(isHook({ attachments: { side_left: ItemType.SHARD, side_right: ItemType.SHARD } })).toBe(false);
    expect(isHook({ attachments: { tip_center: ItemType.SHARD, tail: ItemType.ROPE } })).toBe(false);
  });

  it('thrown past the edge of a cliff is dragged back to it and holds there', () => {
    const t = tug(v(4, 8), v(-1.5, 1.6), land(cliff));
    expect(t.hold).toBe('edge');
    const at = t.path[t.path.length - 1];
    expect(at.x).toBeGreaterThan(0.3);
    expect(at.x).toBeLessThan(1.2);
  });

  it('bites into earth, but slides off smooth rock, and off a sandy edge', () => {
    const slope = (x: number) => x * 1.6; // 58 degrees
    expect(tug(v(5, 8), v(-1, 0.6), land(slope, { soft: () => true })).hold).toBe('earth');
    expect(tug(v(5, 8), v(-1, 0.6), land(slope)).hold).toBeNull();
    expect(tug(v(4, 8), v(-1.5, 1.6), land(cliff, { loose: () => true })).hold).toBeNull();
  });

  it('catches on a trunk it is dragged past', () => {
    const t = tug(v(5, 8), v(-1.5, 1.6), land(cliff, { loose: () => true, upright: (x) => Math.abs(x - 3) < 0.3 }));
    expect(t.hold).toBe('upright');
  });
});

describe('the rope', () => {
  it('bends over an edge and comes off it again', () => {
    const l = land(cliff), line = new RopeLine(v(3, 8.1));
    line.take(v(-0.6, 3), l);
    expect(line.bends.length).toBeGreaterThan(0);
    const corner = line.pivot;
    expect(Math.abs(corner.x - 0.3)).toBeLessThan(0.6);
    expect(corner.y).toBeGreaterThan(7.5);
    // Its length is the way round, not through.
    expect(line.out).toBeGreaterThan(v(3, 8.1).distanceTo(v(-0.6, 3)));
    for (let i = 0; i < 5; i++) line.follow(v(-0.4, 11), l);
    expect(line.bends.length).toBe(0);
  });
});

describe('climbing', () => {
  const start = () => {
    const w = new Walker(8), c = new Climber(), l = land(cliff);
    w.place(-0.75, 0.82, 0);
    w.grounded = true;
    c.grip(v(1.2, 8.1), w.at, l);
    return { w, c, l };
  };

  it('forward goes up the cliff and over its edge, and there the rope is let go', () => {
    const { w, c, l } = start();
    let fastest = 0, last = w.at.y;
    run(9, w, c, l, ask({ on: 1 }), () => { fastest = Math.max(fastest, (w.at.y - last) * 60); last = w.at.y; if (!c.line) return; });
    expect(w.at.y).toBeGreaterThan(8.6);
    expect(w.at.x).toBeGreaterThan(0.4);
    expect(c.line).toBeNull();
    expect(fastest).toBeLessThan(4.5);
  });

  it('hangs still when nothing is asked, comes down on back, and stands at the foot', () => {
    const { w, c, l } = start();
    run(2.4, w, c, l, ask({ on: 1 }));
    const high = w.at.y;
    expect(high).toBeGreaterThan(3);
    run(2, w, c, l, ask());
    expect(Math.abs(w.at.y - high)).toBeLessThan(0.25);
    expect(c.hanging).toBe(true);
    run(4, w, c, l, ask({ on: -1 }));
    expect(w.at.y).toBeLessThan(1.1);
    expect(c.line).not.toBeNull();
  });

  it('jump lets go with a push away from the rock', () => {
    const { w, c, l } = start();
    run(2, w, c, l, ask({ on: 1 }));
    const x = w.at.x;
    run(1 / 60, w, c, l, ask({ leap: true }));
    expect(c.line).toBeNull();
    run(0.4, w, c, l, ask());
    expect(w.at.x).toBeLessThan(x - 0.3);
  });

  it('hanging free, the body swings like a weight on a string and never gets further away than the rope is long', () => {
    const l = land(() => -50), w = new Walker(8), c = new Climber(), top = v(0, 10);
    w.place(4, 10 - 6, 0);
    c.grip(top, w.at, l);
    const free = c.line!.out;
    let far = 0, left = 0, crossings = 0, side = 1;
    run(8, w, c, l, ask(), () => {
      far = Math.max(far, c.handsAt(w.at).distanceTo(top));
      left = Math.min(left, w.at.x);
      if (Math.sign(w.at.x) === -side) { side = -side; crossings++; }
    });
    // It gives a hand's breadth before the arms have it.
    expect(far).toBeLessThan(free + 0.2);
    expect(left).toBeLessThan(-2);
    // Half a swing: pi * sqrt(length / gravity), a little longer for a wide one.
    expect(crossings).toBeGreaterThanOrEqual(3);
    expect(crossings).toBeLessThanOrEqual(5);
  });

  it('is no longer than it is: walking away on the ground ends', () => {
    const l = land(() => 0), w = new Walker(8), c = new Climber();
    w.place(0, 0.82, 0);
    w.grounded = true;
    c.grip(v(0, 0.1), w.at, l);
    run(8, w, c, l, ask({ on: 1 }));
    expect(w.at.x).toBeLessThan(ROPE.length + 0.2);
    expect(w.at.x).toBeGreaterThan(ROPE.length - 2);
  });
});
