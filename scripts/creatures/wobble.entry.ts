import { Pose } from '@features/creatures/body/pose';
import { SPECIES } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { loadCreature } from './draw';
/**
 * What a trunk does while its animal goes along on level ground: how far (peak to peak) hips, chest and head
 * go up and down, sideways (cm), roll and turn (degrees), and how much of the up and down is jerk: what a
 * smooth wave of two a round does not explain.
 * esbuild scripts/creatures/wobble.entry.ts --bundle --platform=node --format=esm --outfile=x.mjs && node x.mjs [line]
 */
const of: [string, number[], string, string, string][] = [['wolf', [0.9, 1.3, 1.55, 2.2, 3.2], 'b_Hips', 'b_Spine03', 'b_Head'], ['fox', [1.1, 3], 'b_Hips', 'b_Spine03', 'b_Head'], ['doe', [1.3], 'Hip', 'Loin', 'Head'], ['boar', [1.1], 'Hips', 'body.001', 'head']];
for (const [k, speeds, hip, chest, head] of of) for (const v of speeds) {
  const s = (SPECIES as any)[k], file = loadCreature(`src/assets/creatures/${k}.bin`), pose = new Pose(file), a: any = makeAgent(0, 0, 0, 0, () => 0.5), w = new Walker(file, s.frame, 0.5);
  Object.assign(a, { yaw: 0, seed: 0.5, vx: 0, vz: v });
  const rows: number[][] = [], at: number[] = [], rest = new Map<string, number[]>();
  const names = [pose.bone(hip) >= 0 ? hip : file.bones[1].name, chest, head];
  for (let t = 0; t < 12; t += 1 / 60) {
    a.z += v / 60; w.step(a, 1 / 60, 1, () => 0);
    s.move(pose, { agent: a, state: 'walk', dt: 1 / 60, time: t, speed: v, watch: { distance: 99, angle: 0, up: 0 }, walker: w });
    w.carry(pose);
    if (t < 6) continue;
    const row: number[] = [];
    for (const n of names) { const b = pose.bone(n) * 7, p = pose.now, r = file.bones[pose.bone(n)].rest;
      // turn since rest, as roll about z and yaw about y
      const [x, y, z, q] = [p[b + 3], p[b + 4], p[b + 5], p[b + 6]], [ax, ay, az, aw] = [-r[3], -r[4], -r[5], r[6]];
      const qx = q * ax + x * aw + y * az - z * ay, qy = q * ay - x * az + y * aw + z * ax, qz = q * az + x * ay - y * ax + z * aw, qw = q * aw - x * ax - y * ay - z * az;
      row.push(p[b + 1] * 100, p[b] * 100, 2 * Math.asin(Math.max(-1, Math.min(1, qz * Math.sign(qw)))) * 57.3, 2 * Math.asin(Math.max(-1, Math.min(1, qy * Math.sign(qw)))) * 57.3); }
    rows.push(row); at.push(w.round.at);
  }
  const range = (i: number) => { const c = rows.map((r) => r[i]); return Math.max(...c) - Math.min(...c); };
  const jerk = (i: number) => { // least squares on the first two waves of a round
    const c = rows.map((r) => r[i]), mean = c.reduce((p, q) => p + q, 0) / c.length; let left = c.map((x) => x - mean);
    for (const h of [1, 2]) for (const f of [Math.cos, Math.sin]) { const b = at.map((u) => f(2 * Math.PI * h * u)), k = left.reduce((p, q, j) => p + q * b[j], 0) / b.reduce((p, q) => p + q * q, 0); left = left.map((x, j) => x - k * b[j]); }
    return Math.sqrt(left.reduce((p, q) => p + q * q, 0) / left.length);
  };
  console.log(`${k} ${v} round ${w.round.seconds.toFixed(2)}s`);
  names.forEach((n, j) => console.log('   ', ['hips', 'chest', 'head'][j].padEnd(6), 'up', range(j * 4).toFixed(1), 'jerk', jerk(j * 4).toFixed(2), 'side', range(j * 4 + 1).toFixed(1), 'roll', range(j * 4 + 2).toFixed(1), 'yaw', range(j * 4 + 3).toFixed(1)));
  if (process.argv[2] === k && Number(process.argv[3]) === v) for (let i = 0; i < 70; i += 2) console.log(at[i].toFixed(2), rows[i].map((x) => x.toFixed(1).padStart(6)).join(''));
}
