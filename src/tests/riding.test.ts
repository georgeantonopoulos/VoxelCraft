import { describe, expect, it } from 'vitest';
import { Mount, RIDE, wayRound } from '@features/riding/riding';

const ride = (m: Mount, seconds: number, x: number, z: number, fast = false, clear = 99, grounded = true) => { for (let t = 0; t < seconds; t += 1 / 60) m.step(1 / 60, x, z, fast, clear, grounded); };
describe('riding', () => {
  const on = () => { const m = new Mount(); m.begin('a', 0); return m; };
  it('gathers way, gallops, and stops when nothing is asked', () => {
    const m = on(); ride(m, 0.3, 0, 1); expect(m.speed).toBeLessThan(2); ride(m, 2, 0, 1); expect(m.speed).toBeCloseTo(RIDE.trot, 1);
    ride(m, 3, 0, 1, true); expect(m.speed).toBeCloseTo(RIDE.gallop, 1); ride(m, 2, 0, 0); expect(m.speed).toBe(0);
  });
  it('comes round on the spot, and in a wide bend at a gallop', () => {
    const m = on(); ride(m, 1.6, 0, -1); expect(Math.abs(m.yaw)).toBeGreaterThan(3);
    const n = on(); ride(n, 4, 0, 1, true); ride(n, 0.3, 1, 0, true); expect(n.yaw).toBeLessThan(0.7); ride(n, 2, 1, 0, true); expect(n.yaw).toBeCloseTo(Math.PI / 2, 1);
  });
  it('stops before what stands in its way', () => { const m = on(); let clear = 30; for (let t = 0; t < 12; t += 1 / 60) { const see = RIDE.sees + m.speed * RIDE.foresees; clear -= m.step(1 / 60, 0, 1, true, clear < see ? clear : 99, true).speed / 60; } expect(clear).toBeGreaterThan(1.2); expect(m.speed).toBeLessThan(0.3); });
  it('goes round a trunk at a gallop, and back to the way it was sent', () => {
    // A trunk of 0.5 m, 30 m ahead, a hand's breadth off the line.
    const m = on(), at = { x: 0, z: 0 }, trunk = { x: 0.1, z: 30, r: 0.5 }; let least = 99;
    const free = (h: number) => { const dx = trunk.x - at.x, dz = trunk.z - at.z, t = dx * Math.sin(h) + dz * Math.cos(h), off = Math.abs(dx * Math.cos(h) - dz * Math.sin(h)); return t > 0 && off < trunk.r + RIDE.half ? t - trunk.r : 99; };
    for (let t = 0; t < 7; t += 1 / 60) {
      const see = RIDE.sees + m.speed * RIDE.foresees, r = wayRound(0, see, m.swerve || Math.sin(m.yaw), free), w = m.step(1 / 60, 0, 1, true, r.clear, true, r.by);
      at.x += w.x * w.speed / 60; at.z += w.z * w.speed / 60; least = Math.min(least, Math.hypot(at.x - trunk.x, at.z - trunk.z) - trunk.r);
    }
    expect(least).toBeGreaterThan(0.25); expect(at.z).toBeGreaterThan(50); expect(Math.abs(m.yaw)).toBeLessThan(0.1);
  });
  it('keeps its way in a leap, and gives the seat back', () => {
    const m = on(); ride(m, 4, 0, 1, true); ride(m, 0.8, 0, 0, false, 99, false); expect(m.speed).toBeGreaterThan(10);
    for (let i = 0; i < 90; i++) m.seat(1 / 60, false); expect(m.up).toBeGreaterThan(0.99);
    m.end('asked'); for (let i = 0; i < 120; i++) m.seat(1 / 60, true); expect(m.up).toBe(0); expect(m.on).toBe(false);
  });
});
