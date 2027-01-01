import { Pose } from '@features/creatures/body/pose';
import { SPECIES } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { madeYoung } from '@features/creatures/body/young';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { loadCreature } from './draw';
// How fast a head turns while the animal stands: peaks in degrees a second, and how often it changes its mind.
for (const [k, head] of [['doe', 'Head'], ['stag', 'Head'], ['fawn', 'Head'], ['boar', 'head'], ['hare', 'Head'], ['fox', 'b_Head'], ['wolf', 'b_Head']] as const) for (const state of ['graze', 'alert', 'rest']) for (const seed of [0.2, 0.5, 0.83]) {
  const s = (SPECIES as any)[k]; let file = loadCreature(`src/assets/creatures/${k === 'fawn' ? 'doe' : k}.bin`); if (s.young) file = madeYoung(file, s.young);
  const pose = new Pose(file), a: any = makeAgent(0, 0, 0, 0, () => seed); Object.assign(a, { yaw: 0, seed, vx: 0, vz: 0, head: 0 });
  const w = new Walker(file, s.frame, seed), b = pose.bone(head) * 7; let q: number[] | null = null, peak = 0, at = 0, fast = 0, n = 0;
  for (let t = 0; t < 60; t += 1 / 60) { w.step(a, 1 / 60, 1, () => 0); s.move(pose, { agent: a, state, dt: 1 / 60, time: t, speed: 0, watch: { distance: 16, angle: 0.8, up: 1 }, walker: w }); w.carry(pose);
    const r = Array.from(pose.now.subarray(b + 3, b + 7)); if (q && t > 1) { const d = 2 * Math.acos(Math.min(1, Math.abs(r[0] * q[0] + r[1] * q[1] + r[2] * q[2] + r[3] * q[3]))) * 57.3 * 60; n++; if (d > 120) fast++; if (process.argv[2] === k && process.argv[3] === state && Number(process.argv[4]) === seed && d > 200) console.log(t.toFixed(2), d.toFixed(0), JSON.stringify((w as any).shake), JSON.stringify({ paws: w.paws.map((p) => p.share.toFixed(2)), lying: w.lying, feet: w.feet.map((f) => f.down) })); if (d > peak) { peak = d; at = t; } } q = r; }
  console.log(k.padEnd(6), state.padEnd(6), seed, 'peak', peak.toFixed(0), '°/s at', at.toFixed(1), 'share over 120:', (fast / n).toFixed(3));
}
