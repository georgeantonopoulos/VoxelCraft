import { describe, expect, it } from 'vitest';
import { HeldLoad, type BodyMove, type Weight } from '@features/interaction/logic/heldLoad';
import { Walker, type Mover } from '@features/player/walker';

const log: Weight = { heft: 1, length: 3 }, plank: Weight = { heft: 1 / 12, length: 1.2 };
const still: BodyMove = { yaw: 0, pitch: 0, right: 0, up: 0, forward: 0, step: 0 };
/** Runs it, and gives back the furthest it went from its place, by one reading. */
const ride = (load: HeldLoad, weight: Weight, seconds: number, move: (t: number) => Partial<BodyMove>, read: (o: HeldLoad['offset']) => number, fps = 60) => {
  let most = 0;
  for (let i = 0; i < seconds * fps; i++) most = Math.max(most, Math.abs(read(load.step(1 / fps, weight, { ...still, ...move(i / fps) }))));
  return most;
};
/** A quarter turn to the left in 0.4 s. */
const turn = (fps = 60) => (t: number) => ({ yaw: t < 0.4 ? Math.PI / 2 / (0.4 * fps) : 0 });

describe('a load in the arms', () => {
  it('stays behind in a turn, a long log far more than a short plank, and comes back', () => {
    const a = new HeldLoad(), b = new HeldLoad();
    const heavy = ride(a, log, 0.5, turn(), (o) => o.yaw), light = ride(b, plank, 0.5, turn(), (o) => o.yaw);
    expect(heavy).toBeGreaterThan(light * 2);
    expect(heavy).toBeLessThanOrEqual(0.3);
    ride(a, log, 3, () => ({}), (o) => o.yaw);
    expect(Math.abs(a.offset.yaw)).toBeLessThan(0.005);
  });

  it('turning left leaves it to the right', () => {
    const a = new HeldLoad();
    a.step(1 / 60, log, { ...still, yaw: 0.05 });
    expect(a.offset.yaw).toBeLessThan(0);
  });

  it('presses back when setting off and swings on when stopping', () => {
    const a = new HeldLoad();
    for (let i = 0; i < 6; i++) a.step(1 / 60, log, { ...still, forward: i });
    expect(a.offset.z).toBeGreaterThan(0.004);
    for (let i = 0; i < 120; i++) a.step(1 / 60, log, { ...still, forward: 5 });
    expect(Math.abs(a.offset.z)).toBeLessThan(0.002);
    for (let i = 5; i >= 0; i--) a.step(1 / 60, log, { ...still, forward: i });
    expect(a.offset.z).toBeLessThan(-0.004);
  });

  it('comes up from below when taken, a heavy one later', () => {
    const when = (weight: Weight) => {
      const a = new HeldLoad();
      a.take(false);
      for (let i = 1; i < 300; i++) if (a.step(1 / 60, weight, still).y > -0.05) return i / 60;
      return Infinity;
    };
    expect(when(plank)).toBeLessThan(0.2);
    expect(when(log)).toBeGreaterThan(when(plank) * 1.8);
    expect(when(log)).toBeLessThan(0.6);
  });

  it('rides alike at 30 and 120 frames a second, and never runs away', () => {
    const at = (fps: number) => ride(new HeldLoad(), log, 1, turn(fps), (o) => o.yaw, fps);
    expect(Math.abs(at(30) - at(120))).toBeLessThan(0.05);
    const a = new HeldLoad();
    const wild = ride(a, log, 6, (t) => ({ yaw: Math.sin(t * 40) * 0.3, pitch: 0.2, right: Math.sin(t * 31) * 8, up: Math.cos(t * 17) * 8, forward: Math.sin(t * 23) * 8, step: 1 }), (o) => Math.max(Math.abs(o.x), Math.abs(o.y), Math.abs(o.z), Math.abs(o.yaw), Math.abs(o.pitch), Math.abs(o.roll)));
    expect(wild).toBeLessThanOrEqual(0.8);
  });

  it('being set down elsewhere is not a push', () => {
    const a = new HeldLoad();
    a.step(1 / 60, log, { ...still, forward: 900 });
    expect(Math.abs(a.offset.z)).toBeLessThan(1e-6);
  });
});

describe('the body under a load', () => {
  const free: Mover = (x, y, z) => ({ x, y: Math.max(0, y), z, grounded: y <= 0 });
  const wish = { x: 1, z: 0, speed: 4, jump: false };

  it('takes longer to set off and to stop, and jumps lower', () => {
    const to = (heft: number) => {
      const w = new Walker(8);
      w.step(1 / 60, { ...wish, speed: 0, heft }, free);
      let t = 0;
      while (w.velocity.x < 3 && t < 3) { w.step(1 / 60, { ...wish, heft }, free); t += 1 / 60; }
      w.step(1 / 60, { ...wish, speed: 0, heft, jump: true }, free);
      return { t, jump: w.velocity.y };
    };
    const empty = to(0), full = to(1);
    expect(full.t).toBeGreaterThan(empty.t * 2.5);
    expect(full.t).toBeLessThan(0.6);
    expect(full.jump).toBeLessThan(empty.jump * 0.85);
    expect(full.jump).toBeGreaterThan(empty.jump * 0.6);
  });
});
