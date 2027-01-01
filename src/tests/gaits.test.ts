import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCreature } from '@features/creatures/body/creatureFile';
import { GAITS, Round, dutyOf, strideOf } from '@features/creatures/body/gait';
import { STAMP, stampAt, type Doings } from '@features/creatures/body/doings';
import { Pose, writeBones } from '@features/creatures/body/pose';
import { SPECIES, type Species, type SpeciesName } from '@features/creatures/body/species';
import { Walker } from '@features/creatures/body/walker';
import { makeAgent, type Agent } from '@features/creatures/wildlife/wildlifeSim';

const load = (name: string) => {
  const b = readFileSync(new URL(`../assets/creatures/${name}.bin`, import.meta.url));
  return readCreature(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const WALKERS = ['doe', 'stag', 'boar', 'hare', 'fox', 'wolf', 'rootling'] as const;
const SPEEDS: Record<(typeof WALKERS)[number], number[]> = { doe: [0.5, 1.3, 3.5, 9.5], stag: [0.5, 1.3, 3.5, 9.5], boar: [0.5, 1.1, 2.8, 7.5], hare: [1.5, 5, 11], fox: [0.5, 1.5, 3, 9.6], wolf: [0.5, 1.55, 3.2, 10.2], rootling: [1.2, 3.4, 9] };
const DT = 1 / 60;

/** An animal that is led about; `each` looks at it after every frame, with the feet's bones as they are drawn. */
const lead = (name: SpeciesName, seconds: number, how: (a: Agent, t: number) => void, each: (w: Walker, a: Agent, t: number, foot: (i: number) => [number, number, number]) => void, ground = (_x: number, _z: number) => 0, state = 'walk') => {
  const file = load(name), species: Species = SPECIES[name], pose = new Pose(file), agent = makeAgent(0, 0, 0, 0, () => 0.5), walker = new Walker(file, species.frame!, 0.5);
  agent.yaw = 0; agent.seed = 0.5;
  for (let t = 0; t < seconds; t += DT) {
    how(agent, t);
    agent.x += agent.vx * DT; agent.z += agent.vz * DT; agent.y = ground(agent.x, agent.z);
    walker.step(agent, DT, 1, ground);
    species.move(pose, { agent, state, dt: DT, time: t, speed: Math.hypot(agent.vx, agent.vz), watch: { distance: 99, angle: 0, up: 0 }, walker });
    const s = walker.carry(pose), c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    expect(pose.now.every(Number.isFinite)).toBe(true);
    each(walker, agent, t, (i) => {
      const b = walker.legs[i]!.foot[0] * 7, [x, y, z] = [pose.now[b], pose.now[b + 1], pose.now[b + 2]];
      return [s.x + x * c + z * n, s.y + y, s.z + z * c - x * n];
    });
  }
  return walker;
};
const go = (a: Agent, speed: number) => { a.vx = Math.sin(a.yaw) * speed; a.vz = Math.cos(a.yaw) * speed; };

/** Degrees a second a bone turns, frame by frame. */
const turns = (pose: Pose, bone: string) => {
  const b = pose.bone(bone) * 7; let was: Float32Array | null = null;
  return (): number => { const q = pose.now.slice(b + 3, b + 7), dot = was ? Math.abs(q[0] * was[0] + q[1] * was[1] + q[2] * was[2] + q[3] * was[3]) : 1; was = q; return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI / DT; };
};

describe('heads at peace', () => {
  it.each(['doe', 'stag'] as const)('a %s that grazes lifts and turns its head, and never throws it about', (name) => {
    for (const seed of [0.2, 0.5, 0.83]) {
      const file = load(name), species: Species = SPECIES[name], pose = new Pose(file), agent = makeAgent(0, 0, 0, 0, () => seed), walker = new Walker(file, species.frame!, seed), turn = turns(pose, 'Head');
      agent.yaw = 0; agent.seed = seed;
      let peak = 0;
      for (let t = 0; t < 60; t += DT) {
        walker.step(agent, DT, 1, () => 0);
        species.move(pose, { agent, state: 'graze', dt: DT, time: t, speed: 0, watch: { distance: 16, angle: 0.8, up: 1 }, walker });
        walker.carry(pose);
        const fast = turn(); if (t > 1) peak = Math.max(peak, fast);
      }
      expect(peak, `seed ${seed}`).toBeLessThan(260);
    }
  });
});

describe('a wolf on its way', () => {
  it('carries its back level: no bob at a walk', () => {
    const file = load('wolf'), species: Species = SPECIES.wolf, pose = new Pose(file), agent = makeAgent(0, 0, 0, 0, () => 0.5), walker = new Walker(file, species.frame!, 0.5), ups: number[] = [];
    Object.assign(agent, { yaw: 0, seed: 0.5, vx: 0, vz: 1.55 });
    for (let t = 0; t < 10; t += DT) {
      agent.z += agent.vz * DT;
      walker.step(agent, DT, 1, () => 0);
      species.move(pose, { agent, state: 'walk', dt: DT, time: t, speed: 1.55, watch: { distance: 99, angle: 0, up: 0 }, walker });
      walker.carry(pose);
      if (t > 5) ups.push(pose.now[pose.bone('b_Spine03') * 7 + 1]);
    }
    expect(Math.max(...ups) - Math.min(...ups)).toBeLessThan(0.02);
  });
});

describe('gaits', () => {
  it('the faster, the longer the stride and the shorter a foot stands', () => {
    let stride = 0, duty = 1;
    for (let v = 0.4; v < 12; v += 0.2) {
      const s = strideOf(v, 0.8), d = dutyOf(v, 0.8);
      expect(s).toBeGreaterThanOrEqual(stride); expect(d).toBeLessThanOrEqual(duty);
      stride = s; duty = d;
    }
    expect(stride).toBeGreaterThan(3); expect(duty).toBeLessThan(0.36);
  });

  it('a round runs on without a jump through every change of speed', () => {
    for (const set of Object.values(GAITS)) {
      const r = new Round(set, 0.3);
      let was = [0, 1, 2, 3].map((i) => r.foot(i));
      for (let t = 0; t < 30; t += DT) {
        const v = 5 - 5 * Math.cos(t * 0.8);
        r.step(v, 0.8, DT, 0);
        const now = [0, 1, 2, 3].map((i) => r.foot(i));
        now.forEach((u, i) => { const d = u - was[i]; expect(Math.abs(d - Math.round(d))).toBeLessThan(0.2); });
        was = now;
      }
    }
  });

  /** The order in which feet come down (hind left, fore left, hind right, fore right). */
  const falls = (name: SpeciesName, speed: number): number[] => {
    const order: number[] = [], down = [true, true, true, true];
    lead(name, 6, (a) => go(a, speed), (w, _a, t) => w.feet.forEach((f, i) => { if (w.legs[i] && f.down && !down[i] && t > 4) order.push(i); down[i] = f.down; }));
    return order;
  };
  it('a wolf and a fox under way set their feet nearly on one line, a deer does not', () => {
    const wide = (name: SpeciesName) => {
      let most = 0, n = 0, own = 0;
      lead(name, 6, (a) => go(a, 1.5), (w, _a, t) => { if (t > 4) w.feet.forEach((f, i) => { if (w.legs[i] && f.down) { most += Math.abs(f.x); n++; own += Math.abs(w.legs[i]!.sole[0]); } }); });
      return most / own * (n > 0 ? 1 : NaN);
    };
    expect(wide('wolf')).toBeLessThan(0.35); expect(wide('fox')).toBeLessThan(0.35); expect(wide('doe')).toBeGreaterThan(0.8);
  });

  it('a walk goes hind, fore of the same side, then the other side', () => {
    for (const name of ['doe', 'boar', 'wolf'] as const) {
      const order = falls(name, 1.1);
      expect(order.length).toBeGreaterThan(4);
      for (let k = 1; k < order.length; k++) expect(order[k], name).toBe((order[k - 1] + 1) % 4);
    }
  });
  it('at a trot the feet across from each other come down together', () => {
    const at: Record<number, number[]> = { 0: [], 1: [], 2: [], 3: [] }, down = [true, true, true, true];
    lead('wolf', 6, (a) => go(a, 3), (w, _a, t) => w.feet.forEach((f, i) => { if (f.down && !down[i] && t > 4) at[i].push(t); down[i] = f.down; }));
    for (const t of at[0].slice(1, -1)) expect(Math.min(...at[3].map((o) => Math.abs(o - t)))).toBeLessThan(0.05);
  });
  it('at a gallop both hind feet come down, then both forefeet', () => {
    for (const name of ['doe', 'wolf', 'hare'] as const) {
      const hind = falls(name, 9.5).map((i) => i % 2 === 0), turns = hind.filter((h, k) => k > 0 && h !== hind[k - 1]).length;
      expect(turns / hind.length, name).toBeLessThan(0.65);
    }
  });
});

describe('feet', () => {
  for (const name of WALKERS) it(`${name}: a foot that stands stays where it stands, at every speed and in turns`, () => {
    for (const speed of SPEEDS[name]) {
      const last: ([number, number] | null)[] = [null, null, null, null], since = [0, 0, 0, 0];
      let slip = 0, steps = 0;
      lead(name, 5, (a, t) => { a.yaw = 0.35 * Math.sin(t * 0.9); go(a, speed); }, (w, _a, t, foot) => w.legs.forEach((l, i) => {
        if (!l) return;
        if (!w.feet[i].down) { last[i] = null; return; }
        if (!last[i]) { since[i] = t; steps++; }
        const u = w.round.foot(i) / w.round.duty, [x, , z] = foot(i);
        if (t > 1 && u < 0.6 && last[i]) slip += Math.hypot(x - last[i]![0], z - last[i]![1]);
        last[i] = [x, z];
      }));
      expect(steps).toBeGreaterThan(6);
      expect((slip / steps) * 100, `${speed} m/s, cm a step`).toBeLessThan(1);
    }
  });

  it('on a slope and over bumps every foot stands on the ground, not in it or above it', () => {
    const ground = (x: number, z: number) => 0.45 * z + 0.15 * x + 0.05 * Math.sin(z * 3);
    for (const name of WALKERS) {
      const flat: number[] = [];
      lead(name, 0.5, () => {}, (w, _a, _t, foot) => w.legs.forEach((l, i) => { if (l) flat[i] = foot(i)[1]; }));
      let off = 0, seen = 0;
      lead(name, 5, (a) => go(a, name === 'hare' ? 1.5 : 1.1), (w, _a, t, foot) => w.legs.forEach((l, i) => {
        const u = w.round.foot(i) / w.round.duty;
        if (!l || !w.feet[i].down || t < 1.5 || u > 0.55 || u < 0.1) return;
        const [x, y, z] = foot(i); off += Math.abs(y - ground(x, z) - w.legs[i]!.ankle[1]); seen++;
      }), ground);
      expect(seen).toBeGreaterThan(20);
      expect(off / seen, name).toBeLessThan(0.06);
    }
  });

  it('turning where it stands, it steps round: feet lift, and none is twisted far', () => {
    for (const name of ['doe', 'wolf', 'boar'] as const) {
      let lifts = 0; const down = [true, true, true, true];
      const w = lead(name, 4, (a, t) => { a.yaw = Math.min(2.4, t * 1.2); }, (k) => k.feet.forEach((f, i) => { if (!f.down && down[i]) lifts++; down[i] = f.down; expect(Math.abs(f.yaw - k.feet[(i + 1) % 4].yaw)).toBeLessThan(1.3); }));
      expect(lifts).toBeGreaterThanOrEqual(4);
      expect(w.feet.every((f) => f.down && Math.abs(f.yaw - 2.4) < 0.45)).toBe(true);
    }
  });

  it('left standing, all feet come to rest', () => {
    lead('doe', 9, (a, t) => go(a, t < 3 ? 1.3 : 0), (w, _a, t) => { if (t > 6 && !w.lying) expect(w.feet.every((f) => f.down)).toBe(true); });
  });

  it('it lies down in its own time, and is up at once when it must run', () => {
    let lay = 0;
    const w = lead('doe', 26, (a, t) => go(a, t > 24 ? 6 : 0), (k, _a, t) => { if (t < 24) lay = Math.max(lay, k.lying); }, undefined, 'rest');
    expect(lay).toBe(1);
    expect(w.lying).toBe(0);
  });

  it('a leap lets go of the ground, and lands on feet that are under the body', () => {
    lead('fox', 3, (a, t) => { const u = (t - 1) / 0.8; a.air = u > 0 && u < 1 ? Math.sin(u * Math.PI) : undefined; go(a, u > 0 && u < 1 ? 4 : 0); }, (w, a) => {
      w.feet.forEach((f) => expect(Math.hypot(f.x - a.x, f.z - a.z)).toBeLessThan(0.8));
    }, undefined, 'pounce');
  });
});

describe('what the simulation may ask of a body', () => {
  type Told = Agent & Doings;
  const head = (name: SpeciesName, how: (a: Told, t: number) => void, seconds: number, state = 'graze') => {
    let y = 0;
    const file = load(name), species: Species = SPECIES[name], pose = new Pose(file), agent = makeAgent(0, 0, 0, 0, () => 0.5) as Told, walker = new Walker(file, species.frame!, 0.5), bone = name === 'boar' ? 'head' : 'Head';
    agent.yaw = 0; agent.seed = 0.5; agent.head = 1;
    for (let t = 0; t < seconds; t += DT) {
      how(agent, t); walker.step(agent, DT, 1, () => 0);
      species.move(pose, { agent, state, dt: DT, time: t, speed: 0, watch: { distance: 99, angle: 0, up: 0 }, walker });
      walker.carry(pose); y = pose.place(bone)![1];
      expect(pose.now.every(Number.isFinite)).toBe(true);
    }
    return { y, walker };
  };
  it('a watch below nothing brings the head up, above it down', () => {
    for (const name of ['doe', 'boar'] as const) expect(head(name, (a) => { a.watch = -2; }, 3).y, name).toBeGreaterThan(head(name, (a) => { a.watch = 5; }, 3).y + 0.05);
  });
  it('a hare told to lie is flat within half a second, told to stand it is tall', () => {
    const sits = head('hare', () => {}, 2).y, flat = head('hare', (a, t) => { if (t > 1.5) a.down = 1; }, 2.2), tall = head('hare', (a) => { a.stand = 1; }, 2).y;
    expect(flat.walker.lying).toBe(1);
    expect(flat.y).toBeLessThan(sits * 0.8);
    expect(tall).toBeGreaterThan(sits * 1.1);
  });
  it('whoever is told to lie lies, and half-way a wolf sits', () => {
    for (const name of ['doe', 'stag', 'boar', 'fox', 'wolf'] as const) {
      const w = lead(name, 5, (a) => { (a as Told).down = name === 'wolf' ? 0.5 : 1; }, () => {});
      expect(w.lying).toBe(name === 'wolf' ? 0.5 : 1);
    }
  });
  it('a stamp goes up slowly, comes down hard and is over', () => {
    expect(stampAt(0)).toBe(0); expect(stampAt(0.3)).toBeGreaterThan(0.95); expect(stampAt(STAMP.strikes)).toBe(0);
    let high = 0;
    lead('doe', 3, (a, t) => { (a as Told).stamp = t > 2 ? t - 2 : undefined; }, (_w, _a, t, foot) => { if (t > 2) high = Math.max(high, foot(1)[1]); }, undefined, 'alert');
    expect(high).toBeGreaterThan(0.2);
  });
  it('every habit moves every walker without tearing it, and leaves nothing behind', () => {
    for (const name of WALKERS) for (const what of ['scratch', 'shake', 'groom', 'wash', 'rub', 'stretch', 'box'] as const) {
      const w = lead(name, 5, (a, t) => { (a as Told).habit = t > 1 && t < 3 ? { what, t: t - 1 } : undefined; (a as Told).watch = 3; }, () => {});
      expect([w.shake, w.roll, w.bow, w.rear].every((v) => Math.abs(v) < 0.01), `${name} ${what}`).toBe(true);
      expect(w.paws.every((p) => p.share < 0.01)).toBe(true);
    }
  });

  /** The body after `seconds` of being told something, and the lowest point of its trunk's middle. */
  const told = (name: SpeciesName, how: (a: Told) => void, seconds: number, state = 'graze') => {
    const file = load(name), species: Species = SPECIES[name], pose = new Pose(file), agent = makeAgent(0, 0, 0, 0, () => 0.5) as Told, walker = new Walker(file, species.frame!, 0.5), out = new Float32Array(file.bones.length * 12);
    agent.yaw = 0; agent.seed = 0.5; how(agent);
    for (let t = 0; t < seconds; t += DT) {
      if (agent.habit) agent.habit.t = t;
      walker.step(agent, DT, 1, () => 0);
      species.move(pose, { agent, state, dt: DT, time: t, speed: 0, watch: { distance: 99, angle: 0, up: 0 }, walker });
      writeBones(file, pose.now, walker.carry(pose), out, 0, pose.swell);
    }
    const { position, joint, weight } = file.arrays, P = position.data, hips = walker.legs[0]!, front = walker.legs[1]!, limbs = new Set(walker.legs.flatMap((l) => (l ? [...l.bones, ...l.foot] : [])));
    let low = Infinity;
    for (let v = 0; v < P.length / 3; v++) {
      if (Math.abs(P[v * 3]) > 0.03 || P[v * 3 + 2] < hips.hip[2] || P[v * 3 + 2] > front.hip[2] || limbs.has(joint.data[v * 4])) continue;
      let y = 0;
      for (let k = 0; k < 4; k++) { const b = joint.data[v * 4 + k] * 12 + 4; y += (weight.data[v * 4 + k] / 255) * (out[b] * P[v * 3] + out[b + 1] * P[v * 3 + 1] + out[b + 2] * P[v * 3 + 2] + out[b + 3]); }
      low = Math.min(low, y);
    }
    return { pose, walker, low };
  };
  it('who lies rests on a full belly: on the ground, not above it and not under it', () => {
    for (const name of ['doe', 'stag', 'boar'] as const) expect(Math.abs(told(name, (a) => { a.down = 1; }, 6).low), name).toBeLessThan(0.05);
  });
  it('on crooked ground the folded legs lie on that ground, as on flat', () => {
    for (const name of ['doe', 'stag', 'boar'] as const) {
      const over = (ground: (x: number, z: number) => number): number[] => {
        let last: number[] = [];
        lead(name, 24, (a) => go(a, 0), (w, _a, t, foot) => { if (t > 23.9) { expect(w.lying).toBe(1); last = [0, 1, 2, 3].map((i) => { const [x, y, z] = foot(i); return y - ground(x, z); }); } }, ground, 'rest');
        return last;
      };
      const flat = over(() => 0);
      for (const [land, ground] of Object.entries({ hump: (_x: number, z: number) => 0.12 * Math.cos(z * 3), 'side slope': (x: number) => x * 0.35, slope: (_x: number, z: number) => z * 0.4 })) over(ground).forEach((y, i) => expect(Math.abs(y - flat[i]), `${name}, ${land}, leg ${i}`).toBeLessThan(0.02));
    }
  });
  it('scratching, the foot comes to the head', () => {
    for (const name of ['doe', 'stag', 'hare', 'fox', 'wolf'] as const) {
      const { pose, walker } = told(name, (a) => { a.habit = { what: 'scratch', t: 0 }; }, 3), i = walker.paws.findIndex((p) => p.share > 0.9), foot = walker.legs[i]!.foot[0] * 7, head = pose.place(name === 'fox' || name === 'wolf' ? 'b_Head' : 'Head')!;
      expect(Math.hypot(pose.now[foot] - head[0], pose.now[foot + 1] - head[1], pose.now[foot + 2] - head[2]) / walker.height, name).toBeLessThan(0.45);
    }
  });
  it('a hare lays its ears back the faster it goes', () => {
    /** How the ear is turned against the head. */
    const ear = (speed: number): number[] => {
      const file = load('hare'), pose = new Pose(file), species: Species = SPECIES.hare, agent = makeAgent(0, 0, 0, 0, () => 0.5), walker = new Walker(file, species.frame!, 0.5), at = (n: string) => pose.bone(n) * 7 + 3;
      agent.yaw = 0; agent.vx = 0; agent.vz = speed;
      for (let t = 0; t < 3; t += DT) { agent.z += speed * DT; walker.step(agent, DT, 1, () => 0); species.move(pose, { agent, state: speed > 4 ? 'flee' : 'walk', dt: DT, time: t, speed, watch: { distance: 99, angle: 0, up: 0 }, walker }); }
      const h = at('Head'), q = at('Ear_L'), [a, b, c, d] = [-pose.now[h], -pose.now[h + 1], -pose.now[h + 2], pose.now[h + 3]], [x, y, z, w] = pose.now.subarray(q, q + 4);
      return [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
    };
    const sits = ear(0), back = (q: number[]) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((n, v, k) => n + v * sits[k], 0)))), hops = back(ear(1.5)), runs = back(ear(11));
    expect(hops).toBeGreaterThan(0.4); expect(runs).toBeGreaterThan(hops + 0.3);
  });
  it('the body goes down for a landing leg before it lands, never by a drop when it has, and does not creep along downhill', () => {
    const lands: [string, (z: number) => number, number][] = [['flat', () => 0, 0.022], ['downhill', (z) => -0.2 * z, 0.045]];
    for (const name of ['doe', 'stag', 'boar', 'fox', 'wolf'] as const) for (const speed of SPEEDS[name].slice(1)) for (const [land, ground, jolt] of lands) {
      const file = load(name), pose = new Pose(file), species: Species = SPECIES[name], agent = makeAgent(0, 0, 0, 0, () => 0.5), walker = new Walker(file, species.frame!, 0.5);
      agent.yaw = 0; agent.seed = 0.5; agent.vx = 0; agent.vz = speed;
      let was = NaN, most = 0, sum = 0, n = 0;
      const natural = walker.legs.reduce((s, l) => s + l!.hip[1], 0) / 4;
      for (let t = 0; t < 6; t += DT) {
        agent.z += speed * DT; agent.y = ground(agent.z); walker.step(agent, DT, 1, (_x, z) => ground(z));
        species.move(pose, { agent, state: 'walk', dt: DT, time: t, speed, watch: { distance: 99, angle: 0, up: 0 }, walker });
        const o = walker.carry(pose), up = walker.legs.map((l) => pose.now[l!.bones[0] * 7 + 1] + o.y - agent.y);
        if (t > 3) { most = Math.max(most, Math.abs(up[0] - was)); sum += (up[0] + up[1] + up[2] + up[3]) / 4; n++; }
        was = up[0];
      }
      expect(most / walker.height, `jolt: ${name} at ${speed}, ${land}`).toBeLessThan(speed > 7 ? 0.045 : jolt);
      expect(sum / n / natural, `height: ${name} at ${speed}, ${land}`).toBeGreaterThan(0.82);
    }
  });
});
