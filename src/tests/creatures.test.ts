import { roomFor } from '@features/creatures/body/creatureBody';
import { SPECIES, type Species } from '@features/creatures/body/species';
import { madeYoung } from '@features/creatures/body/young';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCreature } from '@features/creatures/body/creatureFile';
import { Pose, writeBones } from '@features/creatures/body/pose';
import { makeAgent, TUNING, updateBoars, updateButterflies, updateHares, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';

const read = (name: string) => {
  const b = readFileSync(new URL(`../assets/creatures/${name}.bin`, import.meta.url));
  return readCreature(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
/** As the game does it: the young have their mother's file, made young. */
const OF: Record<string, string> = { fawn: 'doe', piglet: 'boar', birdRobin: 'bird', birdBlueTit: 'bird', birdGoldfinch: 'bird' };
const load = (name: string) => { const { young } = SPECIES[name as keyof typeof SPECIES] as Species ?? {}; return young ? madeYoung(read(OF[name]), young) : read(name); };
const CLIPS: Record<string, string[]> = {
  doe: ['idle', 'look', 'graze', 'run', 'stand', 'walk', 'trot'], stag: ['idle', 'look', 'graze', 'run', 'stand', 'walk', 'trot'],
  hare: ['idle', 'look', 'run', 'hop'], boar: ['stand', 'walk', 'trot', 'run'], butterfly: ['fly', 'open', 'shut'], bird: ['fly', 'glide', 'land', 'stand', 'look', 'peck', 'hop'], fish: ['swim'],
  fox: ['stand', 'walk', 'trot', 'run'], wolf: ['stand', 'walk', 'trot', 'run'], owl: ['perch', 'fly', 'glide', 'land', 'stretch'], pike: ['still', 'swim', 'dash'], rootling: ['stand', 'walk', 'trot', 'run'],
};

describe('creature bodies', () => {
  for (const [name, clips] of Object.entries(CLIPS)) {
    it(`${name} has every movement it is asked for, and stays whole through all of them`, () => {
      const file = load(name);
      for (const clip of clips) expect(file.clips[clip], clip).toBeDefined();
      const pose = new Pose(file), out = new Float32Array(file.bones.length * 12);
      for (const clip of clips) for (let i = 0; i < 40; i++) {
        pose.play(clip, 1 / 30, { metres: 0.05, fade: 0.2 });
        writeBones(file, pose.now, { x: 5, y: 2, z: -3, yaw: 1, size: 1, rise: 0.2 }, out, 0);
        for (let b = 0; b < file.bones.length; b++) {
          const o = b * 12;
          for (let k = 0; k < 12; k++) expect(Number.isFinite(out[o + k])).toBe(true);
          // Bones turn, they never stretch by more than the slope's shear.
          expect(Math.hypot(out[o], out[o + 4], out[o + 8])).toBeLessThan(1.35);
          expect(Math.hypot(pose.now[b * 7], pose.now[b * 7 + 1], pose.now[b * 7 + 2])).toBeLessThan(4);
        }
      }
    });
  }

  it('no animal moves a bone or plays a clip it does not have', () => {
    for (const [name, species] of Object.entries(SPECIES)) {
      const file = load(name.replace(/^butterfly.*/, 'butterfly')), pose = new Pose(file), bones = new Set(file.bones.map((b) => b.name));
      const turn = pose.turn.bind(pose), play = pose.play.bind(pose);
      let turned = 0;
      pose.turn = (bone, ...rest) => { turned++; expect(bones.has(bone), `${name}: bone ${bone}`).toBe(true); turn(bone, ...rest); };
      pose.play = (clip, ...rest) => { expect(file.clips[clip], `${name}: clip ${clip}`).toBeDefined(); play(clip, ...rest); };
      const agent = makeAgent(0, 0, 0, 0, () => 0.4);
      for (const state of ['graze', 'alert', 'flee', 'drink', 'rest', 'stalk', 'hunt', 'pounce', 'howl', 'shadow', 'wait', 'lead', 'arrive', 'burrow', 'fly', 'ground', 'swim']) for (const speed of [0, 0.5, 2, 4, 9]) for (let i = 0; i < 4; i++) {
        species.move(pose, { agent, state, dt: 1 / 30, time: i * 1.7, speed, watch: { distance: 6, angle: 0.4, up: 0.2 } });
      }
      expect(pose.now.every(Number.isFinite), name).toBe(true);
      if (name === 'fox' || name === 'wolf' || name === 'rootling') expect(turned).toBeGreaterThan(0);
    }
  });

  it('the young are not small copies: a bigger head on a shorter trunk, and their soles on the ground', () => {
    for (const [young, old, head, from, to] of [['fawn', 'doe', 'Head', 'Hip', 'Neck'], ['piglet', 'boar', 'head', 'body', 'head']] as const) {
      const a = load(young), b = load(old), low = (f: typeof a) => Array.from(f.arrays.position.data).reduce((n, v, i) => (i % 3 === 1 ? Math.min(n, v) : n), Infinity);
      const at = (f: typeof a, bone: string) => f.bones.find((x) => x.name === bone)!.rest, long = (f: typeof a) => Math.hypot(...[0, 1, 2].map((k) => at(f, from)[k] - at(f, to)[k]));
      const skull = (f: typeof a) => { const j = f.bones.findIndex((x) => x.name === head), { position: P, joint: J, weight: W } = f.arrays, strong = Array.from(W.data).reduce((n, w) => Math.max(n, w), 0); let r = 0; for (let v = 0; v < P.data.length / 3; v++) if ([0, 1, 2, 3].some((k) => J.data[v * 4 + k] === j && W.data[v * 4 + k] > 0.6 * strong)) r = Math.max(r, Math.hypot(...[0, 1, 2].map((k) => P.data[v * 3 + k] - f.bones[j].rest[k]))); return r; };
      expect(low(a), young).toBeCloseTo(low(b), 3);
      expect(long(a) / long(b), young).toBeLessThan(0.92);
      expect(skull(a) / skull(b) / (long(a) / long(b)), young).toBeGreaterThan(1.08);
      expect(a.arrays.position.data.every(Number.isFinite)).toBe(true);
    }
  });

  it('the nearest animal always has room for its whole coat', () => {
    for (const { capacity } of Object.values(SPECIES)) expect(roomFor(capacity)).toBeGreaterThanOrEqual(capacity + 22);
  });

  it('at rest every bone leaves the skin where it was drawn', () => {
    const file = load('doe'), pose = new Pose(file), out = new Float32Array(file.bones.length * 12);
    writeBones(file, pose.now, { x: 0, y: 0, z: 0, yaw: 0, size: 1 }, out, 0);
    const still = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    for (let i = 0; i < out.length; i++) expect(out[i]).toBeCloseTo(still[i % 12], 4);
  });

  it('turning the neck carries the head and leaves the feet', () => {
    const file = load('doe'), pose = new Pose(file);
    const head = pose.place('Head')!, before = Float32Array.from(pose.now);
    pose.turn('Backbone.002', 0, 1, 0, 0.8);
    const after = pose.place('Head')!;
    expect(Math.hypot(after[0] - head[0], after[2] - head[2])).toBeGreaterThan(0.1);
    const foot = file.bones.findIndex((b) => b.name.startsWith('Backleg'));
    expect(pose.now[foot * 7]).toBe(before[foot * 7]);
  });
});

describe('hares', () => {
  const field: WildlifeWorld = { groundAt: () => 10, waterAt: (x) => (x < -30 ? 4.5 : null), habitat: () => 1 };
  const rand = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const group = (n: number): Group => ({
    kind: 'hare', state: 'graze', timer: 1, tx: 0, ty: 10, tz: 0,
    members: Array.from({ length: n }, (_, i) => makeAgent(i * 2, 10, 0, 0, rand)),
  });
  const run = (g: Group, seconds: number, player: { x: number; y: number; z: number; speed?: number }) => {
    for (let t = 0; t < seconds; t += 1 / 60) updateHares(g, 1 / 60, player, field, rand);
  };

  it('left alone they nibble and hop, and stay together', () => {
    const g = group(3), from = g.members.map((a) => a.x);
    run(g, 90, { x: 200, y: 10, z: 200 });
    expect(['graze', 'lie']).toContain(g.state); // full, they lie down
    expect(g.members.some((a, i) => Math.abs(a.x - from[i]) + Math.abs(a.z) > 0.5)).toBe(true);
    for (const a of g.members) expect(Math.hypot(a.x - g.members[0].x, a.z - g.members[0].z)).toBeLessThan(20);
  });

  it('someone close sends them running until they are far, then they calm down', () => {
    const g = group(2), player = { x: 1, y: 10, z: 3 };
    run(g, 0.5, player);
    expect(g.state).toBe('flee');
    run(g, 8, player);
    for (const a of g.members) expect(Math.hypot(a.x - player.x, a.z - player.z)).toBeGreaterThan(30);
    run(g, 10, player);
    expect(g.state).toBe('graze');
  });

  it('they never run into the water', () => {
    const g = group(3);
    for (const a of g.members) a.x -= 26;
    run(g, 12, { x: 0, y: 10, z: 0, speed: 6 });
    for (const a of g.members) expect(a.x).toBeGreaterThan(-31);
  });
});

describe('boars and butterflies', () => {
  const field: WildlifeWorld = { groundAt: () => 10, waterAt: (x) => (x < -30 ? 4.5 : null), habitat: () => 1 };
  const rand = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const make = (kind: Group['kind'], state: Group['state'], n: number, y: number): Group => ({
    kind, state, timer: 1, tx: 0, ty: 10, tz: 0, members: Array.from({ length: n }, (_, i) => makeAgent(i * 1.5, y, 0, 0, rand)),
  });

  it('a boar that charges breaks off before it reaches you, and then the sounder runs', () => {
    let bluffs = 0;
    for (let round = 0; round < 12; round++) {
      const g = make('boar', 'graze', 3, 10), player = { x: 0, y: 10, z: 6, speed: 0 };
      let nearest = Infinity;
      for (let t = 0; t < 14; t += 1 / 60) {
        updateBoars(g, 1 / 60, player, field, rand);
        if (g.state === 'charge') bluffs++;
        nearest = Math.min(nearest, Math.hypot(g.members[0].x - player.x, g.members[0].z - player.z));
      }
      expect(nearest).toBeGreaterThan(1);
      for (const a of g.members) expect(Math.hypot(a.x - player.x, a.z - player.z)).toBeGreaterThan(TUNING.boar.calmDist * 0.8);
    }
    expect(bluffs).toBeGreaterThan(0);
  });

  it('butterflies stay low over dry land near their patch, and rest now and then', () => {
    const g = make('butterfly', 'fly', 4, 11);
    let rests = 0;
    for (let t = 0; t < 120; t += 1 / 60) {
      updateButterflies(g, 1 / 60, { x: 200, y: 10, z: 200 }, field, rand);
      for (const a of g.members) {
        if (a.sat) rests++;
        expect(a.y).toBeGreaterThan(10);
        expect(a.y).toBeLessThan(13.2);
        expect(Math.hypot(a.x, a.z)).toBeLessThan(22);
      }
    }
    expect(rests).toBeGreaterThan(60);
  });
});
