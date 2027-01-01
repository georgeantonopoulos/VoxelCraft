import { Pose } from '@features/creatures/body/pose';
import { SPECIES } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { loadCreature } from './draw';
// How high the hip and shoulder are carried (share of the leg's height) and the greatest jump in one frame.
const of: Record<string, number[]> = { doe: [1.3, 3.5, 9.5], stag: [3.5, 9.5], boar: [1.1, 2.8, 7.5], hare: [5, 11], fox: [1.5, 3, 9.6], wolf: [1.55, 3.2, 10.2], rootling: [3.4] };
const lands: Record<string, (x: number, z: number) => number> = { flat: () => 0, down20: (_x, z) => -0.2 * z, up20: (_x, z) => 0.2 * z, bumps: (x, z) => 0.12 * Math.sin(z * 1.7) + 0.08 * Math.sin(z * 4.1 + x) };
for (const [k, sp] of Object.entries(of)) for (const v of sp) {
  const s = (SPECIES as any)[k], file = loadCreature(`src/assets/creatures/${k}.bin`), row = [`${k} ${v}`.padEnd(13)];
  for (const g of Object.values(lands)) {
    const pose = new Pose(file), a: any = makeAgent(0, 0, 0, 0, () => 0.5), w = new Walker(file, s.frame, 0.5); Object.assign(a, { yaw: 0, seed: 0.5, vx: 0, vz: v });
    let sum = 0, n = 0, most = 0, was = NaN;
    for (let t = 0; t < 8; t += 1 / 60) { a.z += v / 60; a.y = g(a.x, a.z); w.step(a, 1 / 60, 1, g); s.move(pose, { agent: a, state: 'walk', dt: 1 / 60, time: t, speed: v, watch: { distance: 99, angle: 0, up: 0 }, walker: w }); const o = w.carry(pose);
      const ys = w.legs.filter(Boolean).map((l) => pose.now[l!.bones[0] * 7 + 1]), y = ys[0] + o.y - a.y; if (t > 3) { sum += (ys.reduce((p, q) => p + q, 0) / ys.length + o.y - a.y) / (w.legs.filter(Boolean).reduce((p, l) => p + l!.hip[1], 0) / ys.length); n++; most = Math.max(most, Math.abs(y - was)); } was = y; }
    row.push(`${(sum / n).toFixed(2)}/${(100 * most / w.height).toFixed(1)}`.padEnd(11));
  }
  console.log(row.join(' '));
}
