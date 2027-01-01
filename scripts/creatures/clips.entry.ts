import { Pose } from '@features/creatures/body/pose';
import { loadCreature } from './draw';
const f = loadCreature(process.argv[2]), head = process.argv[3];
// Each clip alone: how the head turns, pitch and yaw of its own axes, every 1/6 s.
for (const clip of (process.argv[4] ?? 'graze,look,idle').split(',')) { const pose = new Pose(f), b = pose.bone(head) * 7; let q: number[] | null = null, peak = 0; const line: string[] = [];
  const secs = (f.clips as any)[clip].seconds;
  for (let i = 0; i < secs * 60; i++) { pose.play(clip, 1 / 60, { fade: 0 }); const r = Array.from(pose.now.subarray(b + 3, b + 7)), p = pose.now.subarray(b, b + 3);
    let d = 0; if (q) { d = 2 * Math.acos(Math.min(1, Math.abs(r[0] * q[0] + r[1] * q[1] + r[2] * q[2] + r[3] * q[3]))) * 57.3 * 60; } peak = Math.max(peak, d); q = r;
    if (i % 6 === 0) line.push(`${(i / 60).toFixed(1)}:${p[1].toFixed(2)}/${p[0].toFixed(2)}/${d.toFixed(0)}`); }
  console.log(clip, secs, 'peak', peak.toFixed(0), '\n ', line.join(' ')); }
