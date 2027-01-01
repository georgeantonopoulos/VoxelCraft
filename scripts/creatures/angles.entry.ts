import { Pose } from '@features/creatures/body/pose';
import { SPECIES } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { loadCreature } from './draw';
// Joint angles (degrees, 180 = straight) through one round of the left legs.
const speed = Number(process.argv[2] ?? 1.4), file = loadCreature('src/assets/creatures/wolf.bin'), sp = SPECIES.wolf as any;
const a: any = makeAgent(0, 0, 0, 0, () => 0.5), pose = new Pose(file); Object.assign(a, { yaw: 0, seed: 0.5, species: 'wolf', vx: 0, vz: speed });
const w = new Walker(file, sp.frame, 0.5), idx = (n: string) => file.bones.findIndex((b: any) => b.name === n);
const S = 7, at = (n: string) => { const k = idx(n) * S; return [pose.now[k], pose.now[k + 1], pose.now[k + 2]]; };
const ang = (p: number[], q: number[], r: number[]) => { const u = [p[1] - q[1], p[2] - q[2]], v = [r[1] - q[1], r[2] - q[2]]; let d = (Math.atan2(v[0], v[1]) - Math.atan2(u[0], u[1])) * 57.3; d = ((d % 360) + 360) % 360; return d; };
if (process.argv[3] === 'bones') { pose.play('stand', 1, { fade: 0 } as any); file.bones.forEach((b: any, i: number) => console.log(i, b.name, b.parent, [0, 1, 2].map((k) => pose.now[i * S + k].toFixed(2)).join(' '))); }
const rows: string[][] = []; let last = 0, t = 0, round = 0;
console.log('height', w.height.toFixed(2), 'trunk', w.trunk.toFixed(2), 'longest', w.legs.map((l) => l!.longest.toFixed(2)).join(' '));
for (let i = 0; i < 600; i++) {
  a.z += speed / 60; t += 1 / 60; w.step(a, 1 / 60, 1, () => 0);
  sp.move(pose, { agent: a, state: 'walk', dt: 1 / 60, time: t, speed, watch: { distance: 99, angle: 0, up: 0 }, rain: 0, walker: w }); w.carry(pose);
  const u = w.round.foot(0); if (t > 4 && u < last) round++; last = u;
  if (round === 1) {
    const H = ['b_LeftLeg01', 'b_LeftLeg02', 'b_LeftFoot01', 'b_LeftFoot02'].map(at), F = ['b_LeftUpperArm', 'b_LeftForeArm', 'b_LeftHand01', 'b_LeftHand02'].map(at);
    const mt = Math.atan2(H[2][1] - H[3][1], H[3][2] - H[2][2]) * 57.3;
    rows.push([u.toFixed(2), w.feet[0].down ? 'down' : 'air ', ang(H[0], H[1], H[2]).toFixed(0), ang(H[1], H[2], H[3]).toFixed(0), mt.toFixed(0), H[0][1].toFixed(3), '|', w.feet[1].down ? 'down' : 'air ', ang(F[0], F[1], F[2]).toFixed(0), ang(F[1], F[2], F[3]).toFixed(0), F[0][1].toFixed(3), at('b_Head')[1].toFixed(3)]);
  }
}
console.log('duty', w.round.duty.toFixed(2), 'seconds', w.round.seconds.toFixed(2), 'stride', (w.round.seconds * speed).toFixed(2), 'gait', w.round.gait);
console.log('u hind stifle hock metatarsal hipY | fore elbow carpus shoulderY headY'); rows.filter((_, i) => i % 3 === 0).forEach((r) => console.log(r.join(' ')));
