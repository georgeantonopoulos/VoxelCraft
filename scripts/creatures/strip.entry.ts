import { Pose, writeBones } from '@features/creatures/body/pose';
import { SPECIES, type Species, type SpeciesName } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { madeYoung } from '@features/creatures/body/young';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { loadCreature, Sheet, viewFrom } from './draw';

/**
 * Strips of frames of a moving animal, without the game. Bundle with esbuild (platform node, format esm,
 * loader empty for .bin and .webp), then:
 *   node strip.mjs <kind> <out.png> speed=1.3 frames=12 every=0.1 slope=0.3 turn=0.5 state=graze view=side|front|above|three from=2 head=0 rain=0 dir=src/assets/creatures
 * The red pegs stand still in the world: a planted foot keeps its distance to them. It prints how far planted feet slip.
 */
const [kind, out, ...rest] = process.argv.slice(2);
const o = Object.fromEntries(rest.map((a) => a.split('='))) as Record<string, string>;
const num = (k: string, d: number) => (o[k] === undefined ? d : Number(o[k]));
const species = SPECIES[kind as SpeciesName] as Species, grown = loadCreature(`${o.dir ?? 'src/assets/creatures'}/${kind === 'fawn' ? 'doe' : kind === 'piglet' ? 'boar' : kind.startsWith('bird') ? 'bird' : kind}.bin`), file = species.young ? madeYoung(grown, species.young) : grown;
const speed = num('speed', 0), frames = num('frames', 12), every = num('every', 0.1), slope = num('slope', 0), turn = num('turn', 0), from = num('from', 3), cols = num('cols', 6), side = num('cross', 0);
const ground = (x: number, z: number) => slope * z + side * x + num('bumps', 0) * Math.sin(x * 2.1) * Math.cos(z * 1.7);
const agent = makeAgent(0, 0, 0, 0, () => num('seed', 0.5)), pose = new Pose(file), size = 1;
Object.assign(agent, { yaw: 0, seed: num('seed', 0.5), head: num('head', 0), species: kind });
if (o.call) Object.assign(agent, { call: 2, breath: 6 });
const walker = species.frame ? new Walker(file, species.frame, agent.seed) : undefined, bones = new Float32Array(file.bones.length * 12);
const top = Math.max(...Array.from(file.arrays.position.data).filter((_, i) => i % 3 === 1));
const W = num('w', 320), H = num('h', 260), scale = num('zoom', 1) * Math.min(W / (top * 1.55), H / (top * 1.25));
const sheet = new Sheet(W * cols, H * Math.ceil(frames / cols));
const before = num('before', speed), at = num('at', 0), dt = 1 / 60;
let shown = 0, time = 0, slip = 0, steps = 0;
const soles = walker?.legs.map((l) => {
  const { position, joint, weight } = file.arrays;
  let best = 0, low = 1e9;
  if (l) for (let v = 0; v < position.data.length / 3; v++) if (l.foot.includes(joint.data[v * 4]) && weight.data[v * 4] > 200 && position.data[v * 3 + 1] < low) { low = position.data[v * 3 + 1]; best = v; }
  return best;
}) ?? [];
const last: (null | [number, number])[] = [null, null, null, null];
while (shown < frames) {
  const v = time < from + at ? before : speed, was = Math.hypot(agent.vx, agent.vz), now = was + Math.sign(v - was) * Math.min(Math.abs(v - was), num('accel', 9) * dt);
  agent.yaw += (time > from ? turn : 0) * dt;
  agent.vx = Math.sin(agent.yaw) * now; agent.vz = Math.cos(agent.yaw) * now;
  agent.x += agent.vx * dt; agent.z += agent.vz * dt; agent.y = ground(agent.x, agent.z);
  if (o.air) agent.air = Math.max(0, num('air', 0) * Math.sin(((time - from) / (frames * every)) * Math.PI));
  // What the simulation may ask of a body (doings.ts), from `from` on: down=1 stand=1 watch=-1 stamp=1 habit=wash
  if (time >= from) Object.assign(agent, o.down && { down: num('down', 0) }, o.stand && { stand: num('stand', 0) }, o.watch && { watch: num('watch', 0) }, o.stamp && { stamp: time - from }, o.habit && { habit: { what: o.habit, t: time - from } });
  if (walker) walker.step(agent, dt, size, ground);
  species.move(pose, { agent, state: o.state ?? 'walk', dt, time, speed: now, watch: { distance: num('player', 99), angle: num('angle', 0.8), up: 0.3 }, rain: num('rain', 0), other: o.other ? { distance: 1.2, angle: num('other', 0), up: 0 } : undefined, walker });
  const stand = walker ? walker.carry(pose) : { x: agent.x, y: agent.y, z: agent.z, yaw: agent.yaw, size };
  writeBones(file, pose.now, stand, bones, 0, pose.swell);
  if (walker) walker.legs.forEach((l, i) => {
    if (!l) return;
    // One point of the sole as it is drawn, in the world, while the foot is flat on the ground.
    const v = soles[i], { joint, weight, position } = file.arrays;
    let x = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight.data[v * 4 + k] / 255, q = joint.data[v * 4 + k] * 12, [a, b, c] = [position.data[v * 3], position.data[v * 3 + 1], position.data[v * 3 + 2]];
      x += w * (bones[q] * a + bones[q + 1] * b + bones[q + 2] * c + bones[q + 3]); z += w * (bones[q + 8] * a + bones[q + 9] * b + bones[q + 10] * c + bones[q + 11]);
    }
    const u = walker.round.foot(i) / walker.round.duty;
    if (walker.feet[i].down && u > 0.05 && u < 0.6 && time > from) {
      const l0 = last[i];
      if (l0) slip += Math.hypot(x - l0[0], z - l0[1]); else steps++;
      last[i] = [x, z];
    } else last[i] = null;
  });
  if (time >= from + shown * every - 1e-6) {
    const cell: [number, number, number, number] = [(shown % cols) * W, Math.floor(shown / cols) * H, W, H], mid = [stand.x, stand.y + top * 0.5, stand.z];
    const base = o.view === 'front' ? 0 : o.view === 'three' ? -0.95 : -Math.PI / 2, down = o.view === 'above' ? 1.45 : o.view === 'three' ? 0.25 : 0.03;
    const view = viewFrom(base + (o.fixed ? 0 : agent.yaw), down, mid, scale);
    const spot = (x: number, y: number, z: number): [number, number] => {
      const d = [x - mid[0], y - mid[1], z - mid[2]], q = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
      return [cell[0] + W / 2 + q(view.right) * scale, cell[1] + H / 2 - q(view.up) * scale];
    };
    const inside = (x: number) => x > cell[0] + 2 && x < cell[0] + W - 2;
    for (let a = -3; a < 3; a += 0.05) {
      const gx = stand.x + Math.sin(agent.yaw) * a, gz = stand.z + Math.cos(agent.yaw) * a, [px, py] = spot(gx, ground(gx, gz), gz);
      if (inside(px)) sheet.dot(px, py, 0.8, [90, 90, 90]);
    }
    if (!turn) for (let k = Math.floor(agent.z) - 3; k < agent.z + 3; k += 0.5) { const [px, py] = spot(0, ground(0, k), k); if (inside(px)) sheet.line(px, py, px, py + 7, [210, 30, 30], 1); }
    sheet.creature(file, bones, view, cell, !!o.bones);
    shown++;
  }
  time += dt;
}
sheet.save(out);
console.log(`${kind} ${speed} m/s: ${steps ? ((slip / steps) * 100).toFixed(2) : '-'} cm slip a step over ${steps} steps`);
