import type { Agent } from '../wildlife/wildlifeSim';
import type { CreatureLook } from './creatureBody';
import { flicker, Manner, type Parts } from './manner';
import type { Doings } from './doings';
import type { LegBones } from './legs';
import type { Pose } from './pose';
import type { Frame, Walker } from './walker';
import type { Growth } from './young';
import doeFile from '@assets/creatures/doe.bin?url';
import doeColours from '@assets/creatures/hind.webp?url'; // painted by hind_coat.py; doe.webp is what it is painted from
import fawnColours from '@assets/creatures/fawn.webp?url';
import stagFile from '@assets/creatures/stag.bin?url';
import stagColours from '@assets/creatures/stag.webp?url';
import hareFile from '@assets/creatures/hare.bin?url';
import hareColours from '@assets/creatures/hare.webp?url';
import birdFile from '@assets/creatures/bird.bin?url';
import birdColours from '@assets/creatures/bird.webp?url';
import robinColours from '@assets/creatures/bird-robin.webp?url';
import blueTitColours from '@assets/creatures/bird-bluetit.webp?url';
import goldfinchColours from '@assets/creatures/bird-goldfinch.webp?url';
import owlFile from '@assets/creatures/owl.bin?url';
import owlColours from '@assets/creatures/owl.webp?url';
import boarFile from '@assets/creatures/boar.bin?url';
import boarColours from '@assets/creatures/boar.webp?url';
import pigletColours from '@assets/creatures/piglet.webp?url';
import foxFile from '@assets/creatures/fox.bin?url';
import foxColours from '@assets/creatures/fox.webp?url';
import wolfFile from '@assets/creatures/wolf.bin?url';
import wolfColours from '@assets/creatures/wolf.webp?url';
import rootlingFile from '@assets/creatures/rootling.bin?url';
import rootlingColours from '@assets/creatures/rootling.webp?url';
import butterflyFile from '@assets/creatures/butterfly.bin?url';
import monarchColours from '@assets/creatures/butterfly.webp?url';
import blueColours from '@assets/creatures/butterfly-blue.webp?url';
import whiteColours from '@assets/creatures/butterfly-white.webp?url';
import fishFile from '@assets/creatures/fish.bin?url';
import fishColours from '@assets/creatures/fish.webp?url';
import troutFile from '@assets/creatures/trout.bin?url';
import troutColours from '@assets/creatures/trout.webp?url';
import pikeFile from '@assets/creatures/pike.bin?url';
import pikeColours from '@assets/creatures/pike.webp?url';

/** What an animal's body needs to know to move. */
export interface Moment {
  agent: Agent & Doings;
  state: string;
  dt: number;
  time: number;
  /** Ground speed (m/s). */
  speed: number;
  /** The player, from the animal: metres away, angle from its nose (radians, + is its left), height of the eye above its back. */
  watch: { distance: number; angle: number; up: number };
  /** The nearest other animal, in the same way. */
  other?: { distance: number; angle: number; up: number };
  /** 0..1: rain or snow falling on it. */
  rain?: number;
  /** What carries it, if it has legs of its own (absent where only a pose is wanted). */
  walker?: Walker;
}

export interface Species {
  file: string;
  colours: string;
  /** Its body is made from the grown one's in `file` (`young.ts`). */
  young?: Growth;
  capacity: number;
  /** Smallest and largest size. */
  size: [number, number];
  look: CreatureLook;
  /** Walkers stand on the ground and lean with it; the others go where they please. */
  lives?: 'air' | 'water';
  /** Between its teeth, in the animal's own space at rest: where it holds what it carries. */
  mouth?: readonly [number, number, number];
  /** Its legs and back: whoever has them is carried by a `Walker`. */
  frame?: Frame;
  move: (pose: Pose, m: Moment) => void;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

const manners = new WeakMap<Agent, Manner>();
const mannerOf = (a: Agent): Manner => { let m = manners.get(a); if (!m) manners.set(a, m = new Manner(a.seed)); return m; };

// How the joints of a leg share a fold: + swings the lower end of a bone back. Behind, knee, hock and
// cannon fold as one, as their tendons have it; in front the knee is locked while the leg stands.
const hind = (...chain: string[]): LegBones => ({ chain, stands: [-0.6, 1, -0.7], swings: [-0.85, 1, -0.7] });
const fore = (...chain: string[]): LegBones => ({ chain, stands: [0.6, -0.5, -0.5], swings: [0.35, -0.8, 1.05], fore: true });
const sided = (of: (s: 'L' | 'R') => LegBones[]): LegBones[] => [...of('L'), ...of('R')];

const DEER_FRAME: Frame = {
  legs: sided((s) => [hind(`Backleg_${s}`, `Stifle_${s}`, `Backleg_${s}.001`, `Backleg_${s}.002`), fore(`Frontleg_${s}`, `Elbow_${s}`, `Frontleg_${s}.001`, `Frontleg_${s}.002`)]),
  gait: 'deer', spine: ['Backbone', 'Loin', 'Backbone.001'], chest: 'Loin', lies: 'cattle',
};
const DEER: Parts = {
  neck: ['Backbone.002', 'Neck'], head: 'Head', ears: ['Head_L.001', 'Head_R.001'], tail: ['Tail'], chest: 'Loin', breath: [0.3, 1.5], deep: 0.012,
  notices: [14, 42], scratches: true, chews: true, earsBack: 0.55,
};
const DOE: Parts = { ...DEER, jaw: 'Jaw' }, FAWN: Parts = { ...DOE, chews: false, breath: [0.5, 2.2], notices: [18, 42] };

/** The share of the clip with the muzzle in the grass. */
const GRAZES = [0.11, 0.9] as const;
const deer = (parts: Parts): Species['move'] => (pose, m) => {
  const { agent, speed, dt, time, state } = m, watch = agent.watch, lies = (m.walker?.lying ?? 0) > 0.02 || !!agent.down || !!agent.habit || agent.stamp !== undefined || state === 'rest';
  mannerOf(agent).feeds(m);
  const run = clamp((speed - 4) / 4, 0, 1), startled = state === 'alert' || state === 'lookBack' || state === 'flee';
  if (speed > 0.12 || startled) pose.play('stand', dt, { fade: startled ? 0.45 : 0.7 });
  // Only the middle of the clip: its ends throw the head from the grass to full height and back within a fifth of a second.
  else if (!lies && (state === 'graze' || (state === 'drink' && agent.head > 0.3)) && (watch === undefined ? Math.sin(time * 0.11 + agent.seed * 40) > -0.55 : watch >= 0)) pose.play('graze', dt, { fade: 1.5, rate: 0.75, start: 0.12 + 0.7 * agent.seed, between: GRAZES });
  // Where it looks is up to its manner: the clip `look` snaps the head round, and both together were a fit.
  else pose.play('idle', dt, { fade: 1.3, start: agent.seed });
  // In flight the tail goes up, and everyone behind sees the white; at a gallop the neck reaches forward.
  mannerOf(agent).live(pose, m, parts, state === 'flee' ? 1.9 : state === 'lookBack' ? 1.2 : state === 'alert' ? 0.55 : 0, 0.3 * run + 0.1 * clamp(speed, 0, 1) - ((state === 'alert' || state === 'lookBack') && speed < 0.12 ? 0.06 : 0));
};

const stagMoves = deer(DEER);
const stag: Species['move'] = (pose, m) => {
  stagMoves(pose, m);
  const { time, agent, state, speed } = m;
  const first = !pose.face;
  const face = (pose.face ??= new Float32Array(4));
  face.copyWithin(2, 0, 2);
  face[0] = Math.min(1, flicker(time, agent.seed, 4.6, 0.24) * 1.18);
  const breath = Math.sin(time * 2.4 + agent.seed * 31);
  const sniff = state === 'alert' && speed < 0.12 ? flicker(time, agent.seed + 0.21, 3.8, 0.65) : 0;
  face[1] = 0.19 * (1 + breath) + 0.62 * sniff;
  if (first) face.set(face.subarray(0, 2), 2);
  // Lift the nose on the intake, without fighting the grazing clip.
  if (state === 'alert' && speed < 0.12) pose.turn('Head', 1, 0, 0, -0.009 * breath - 0.042 * sniff);
};

const HARE: Parts = { neck: ['Neck'], head: 'Head', ears: ['Ear_L', 'Ear_R'], chest: 'Spine.001', breath: [0.9, 4], deep: 0.014, notices: [0, 0], streams: true, scratches: true };
const BOAR: Parts = { neck: ['body.002'], head: 'head', ears: ['Ear_L', 'Ear_R'], tail: ['tail.001', 'tail.002'], chest: 'body.001', breath: [0.35, 1.7], deep: 0.014, notices: [8, 24], earsBack: 0.4, rests: { head: 0.24 } };
const BOAR_FRAME: Frame = {
  legs: sided((s) => [hind(`body_${s}.001`, `body_${s}.003`, `body_${s}.002`, `body_${s}.hoof`), fore(`body.001_${s}.001`, `body.001_${s}.003`, `body.001_${s}.002`, `body.001_${s}.hoof`)]),
  gait: 'boar', reach: 0.8, spine: ['body.001'], chest: 'body.001', lies: 'cattle',
};
const boar: Species['move'] = (pose, m) => {
  const { speed, dt, agent, time, state } = m, feeds = mannerOf(agent).feeds(m);
  pose.play('stand', dt, { fade: 0.35 });
  // Tail straight up in flight; at peace it flicks.
  mannerOf(agent).live(pose, m, BOAR, state === 'flee' || state === 'charge' ? 2.2 : 0, 0.12 * clamp(speed - 3, 0, 1));
  // Rooting: snout in the soil, pushing and sniffing.
  const s = time + agent.seed * 40, push = Math.sin(s * 2.1) * Math.sin(s * 0.53);
  pose.turn('body.002', 1, 0, 0, feeds * (0.3 + 0.05 * push));
  pose.turn('head', 1, 0, 0, feeds * (0.42 + 0.1 * push + 0.02 * Math.sin(s * 19)));
  pose.turn('head', 0, 1, 0, feeds * 0.22 * Math.sin(s * 1.3));
  // Carried low as it is, its head shows in the grass only when it lifts it.
  const over = mannerOf(agent).over(m);
  pose.turn('body.002', 1, 0, 0, -0.36 * over);
  pose.turn('head', 1, 0, 0, -0.2 * over);
};
const DOG: Parts = {
  neck: ['b_Neck'], head: 'b_Head', ears: ['Ear_L', 'Ear_R'], tail: ['b_Tail01', 'b_Tail02', 'b_Tail03'], jaw: 'b_Jaw', chest: 'b_Spine03', breath: [0.4, 3], deep: 0.013,
  notices: [12, 34], scratches: true, pants: true, earsBack: 0.5, rests: { head: 0.55, tail: 1.25 },
};
const WOLF: Parts = { ...DOG, notices: [16, 75], rests: { head: 0.45, tail: 1.8 } };
const DOG_FRAME: Frame = {
  legs: (['Left', 'Right'] as const).flatMap((s) => [{ ...hind(`b_${s}Leg01`, `b_${s}Leg02`, `b_${s}Foot01`, `b_${s}Foot02`), stands: [-0.7, 1, -0.5], swings: [-1, 1, -0.3] }, { ...fore(`b_${s}UpperArm`, `b_${s}ForeArm`, `b_${s}Hand01`, `b_${s}Hand02`), stands: [0.7, -0.7, -0.2], swings: [0.5, -0.85, 0.9] }]),
  gait: 'canine', blade: 0.15, narrow: 0.8, spine: ['b_Spine01', 'b_Spine02', 'b_Spine03'], chest: 'b_Spine03', lies: 'dog',
};

const GUIDE: Parts = { neck: ['chest'], head: 'head', chest: 'chest', breath: [0.25, 0.8], deep: 0.02, notices: [30, 30] };

/** A small bird: one body in several coats. With a `bill` (its size, of the body's own heavy one) it is also rounder, with a short tail. */
const songbird = (colours: string, bill = 1, size: [number, number] = [0.9, 1.12]): Species => ({
  file: birdFile, colours, capacity: 48, size, lives: 'air', look: { cutout: true, roughness: 0.62, varies: [0.1, 0.3] },
  ...(bill < 1 ? { young: { hair: 1, bones: [['spine', 1.12], ['ribcage', 1.2], ['pelvis', 1.16], ['neck', 1.2], ['head', 1.18], ['beak', bill], ['beak.B', bill, 1 - 0.23 * (1 - bill)], ['tail_base', 0.9], ['t_feather', 0.62]] } } : {}),
  move: (pose, { state, dt, agent, time, speed }) => {
    const nap = agent.seed * 60;
    if (agent.sat || state === 'ground') {
      if (speed > 0.2 || Math.abs(agent.vy) > 0.2) pose.play('hop', dt, { fade: 0.06 });
      else if (agent.head > 0.5) pose.play('peck', dt, { fade: 0.12, start: agent.seed });
      else pose.play((agent.watch ?? 0) < 0 || Math.sin(time * 0.31 + nap) > -0.4 ? 'look' : 'stand', dt, { fade: 0.2, start: agent.seed });
    } else if (state === 'landing' && speed < 3.4) pose.play('land', dt, { fade: 0.15, start: agent.seed });
    // Small birds fly in bursts: a run of wing beats, then a short glide.
    else if (agent.amp < 0.3 || (agent.amp < 0.8 && Math.sin(time * 2.6 + nap) > 0.35)) pose.play('glide', dt, { fade: 0.12, start: agent.seed });
    else pose.play('fly', dt, { fade: 0.1, rate: 0.95 + 0.45 * agent.amp, start: agent.seed });
  },
});

const butterfly = (colours: string): Species => ({
  file: butterflyFile, colours, capacity: 24, size: [0.8, 1.1], lives: 'air', look: { cutout: true, roughness: 0.7, varies: [0.1, 0.25] },
  move: (pose, { agent, dt, time }) => {
    if (!agent.sat) pose.play('fly', dt, { rate: 3.2, fade: 0.1, start: agent.seed });
    // At rest the wings open to the sun and close again, slowly.
    else pose.play(Math.sin(time * (0.9 + agent.seed * 0.5) + agent.seed * 60) > 0.1 ? 'open' : 'shut', dt, { fade: 0.7 });
  },
});

/** Its eyes cannot turn in their sockets: the whole head does, a long way round. `head` is how far shut its eyes are. */
const gazes = new WeakMap<Agent, { turn: number; tilt: number; lids: number }>();
const owlFace = (pose: Pose, { agent, dt, time, watch }: Moment): void => {
  const g = gazes.get(agent) ?? { turn: 0, tilt: 0, lids: agent.head }; gazes.set(agent, g);
  const sees = agent.sat && agent.head < 0.7 && watch.distance < 30, slow = Math.floor(time / 5.3 + agent.seed * 9);
  // It looks at who is near, else now here, now there; asleep its head sinks between its shoulders.
  const wander = agent.sat && agent.head < 0.7 ? 2.2 * (((slow * 0.618) % 1) - 0.5) * 1.3 : 0;
  const want = !agent.sat ? 0 : sees ? clamp(watch.angle, -2.6, 2.6) : wander, k = 1 - Math.exp(-dt * 5);
  g.turn += (want - g.turn) * k;
  g.tilt += ((sees ? 0.22 * Math.sin(slow * 2.4) : 0) - g.tilt) * k;
  g.lids += ((agent.sat ? agent.head : 0) - g.lids) * (1 - Math.exp(-dt * 3));
  pose.turn('head', 0, 1, 0, g.turn);
  pose.turn('head', Math.sin(g.turn), 0, Math.cos(g.turn), g.tilt);
  if (g.lids > 0.01) pose.turn('head', Math.cos(g.turn), 0, -Math.sin(g.turn), 0.2 * g.lids);
  // The lid stands folded up behind the brow and comes down over the eye. (An axis across the head, wherever that looks.)
  const blink = agent.head < 0.7 && (time * 0.23 + agent.seed * 7) % 1 < 0.035 ? 1 : 0, shut = Math.max(g.lids, blink);
  for (const s of ['lid.L', 'lid.R']) pose.turn(s, Math.cos(g.turn), 0, -Math.sin(g.turn), -(1 - shut) * 2.5);
};

export const SPECIES = {
  doe: { file: doeFile, colours: doeColours, capacity: 24, size: [0.86, 1.0], look: { varies: [0.2, 0.8] }, frame: DEER_FRAME, move: deer(DOE) },
  stag: { file: stagFile, colours: stagColours, capacity: 12, size: [0.94, 1.08], look: { hair: 0.0019, stagFace: true, varies: [0.22, 0.8] }, frame: DEER_FRAME, move: stag },
  fawn: {
    file: doeFile, colours: fawnColours, capacity: 6, size: [0.5, 0.58], look: { hair: 0.0026, varies: [0.16, 0.7] }, frame: DEER_FRAME, move: deer(FAWN),
    young: { hair: 0.75, bones: [['Hip', 0.86], ['Backbone', 0.86], ['Loin', 0.84], ['Tail', 0.95], ['Backleg', 0.98], ['Stifle', 0.98], ['Frontleg', 0.98], ['Elbow', 0.98], ['Backbone.002', 0.82], ['Neck', 0.88], ['Head', 1.08], ['Head_', 1.2], ['Jaw', 1.0]] },
  },
  hare: {
    file: hareFile, colours: hareColours, capacity: 24, size: [0.9, 1.1], look: { hair: 0.0011, varies: [0.22, 0.8] },
    frame: {
      legs: sided((s) => [hind(`BackUpLeg_${s}`, `BackLeg_${s}`, `BackLeg_${s}.001`, `BackPaw_${s}`), { chain: [`FrontUpLeg_${s}`, `FrontLeg_${s}`, `FrontPaw_${s}`], stands: [0.8, -0.8], swings: [0.7, -1], fore: true }]),
      gait: 'hare', spine: ['Spine', 'Spine.001'], chest: 'Spine.001', sits: true, lies: 'hare',
    },
    move: (pose, m) => {
      const { speed, dt, state, agent, time } = m, up = m.walker?.settled ?? speed < 0.1;
      if (!up || agent.down || agent.stand || (agent.habit && agent.habit.what !== 'scratch' && agent.habit.what !== 'groom')) pose.play('stand', dt, { fade: 0.15 });
      else if (state === 'alert' || state === 'lookBack' || (agent.watch ?? 0) < 0) pose.play('look', dt, { fade: 0.3 });
      else pose.play('idle', dt, { fade: 0.3, start: agent.seed, rate: 0.8 + 0.2 * Math.sin(time * 0.3) });
      mannerOf(agent).live(pose, m, HARE);
    },
  },
  boar: {
    file: boarFile, colours: boarColours, capacity: 14, size: [0.82, 1.12], look: { hair: 0.0032, varies: [0.3, 0.8] },
    frame: BOAR_FRAME, move: boar,
  },
  piglet: { file: boarFile, colours: pigletColours, capacity: 12, size: [0.4, 0.46], look: { hair: 0.0048, varies: [0.2, 0.7] }, frame: BOAR_FRAME, move: boar,
    young: { hair: 0.4, bones: [['body', 0.88], ['body_', 0.95], ['body.001_', 0.95], ['head', 0.98], ['nose', 0.72], ['Ear', 0.9], ['tail', 0.9]] } },
  fox: {
    file: foxFile, colours: foxColours, capacity: 10, size: [0.92, 1.08], look: { hair: 0.0013, varies: [0.2, 0.7] }, frame: DOG_FRAME, mouth: [0, 0.47, 0.495],
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, feeds = mannerOf(agent).feeds(m), up = agent.air ?? 0;
      pose.play('stand', dt, { fade: 0.2 });
      const s = time + agent.seed * 40, still = speed < 0.08 && up === 0, run = Math.min(1, speed / 7), leap = Math.min(1, up * 4);
      // Nose to the ground, reading it; creeping, everything low. The brush streams out at a run.
      mannerOf(agent).live(pose, m, DOG, 0.42 * Math.max(run, leap), feeds * 0.68 + (state === 'stalk' ? 0.3 : 0));
      pose.turn('b_Head', 1, 0, 0, feeds * 0.05 * Math.sin(s * 9));
      pose.turn('b_Head', 0, 1, 0, feeds * 0.3 * Math.sin(s * 0.9));
      if (state === 'pounce' && still) { pose.turn('b_Head', 0, 0, 1, 0.35 * Math.sin(s * 1.7)); pose.turn('b_Head', 1, 0, 0, 0.2); }
      // It balances: it swings with the stride.
      for (let i = 0; i < 3; i++) pose.turn(DOG.tail![i], 0, 1, 0, (still ? 0.05 : 0.05 + 0.07 * (1 - run)) * Math.sin(m.walker && !still ? m.walker.round.at * Math.PI * 2 - i * 0.9 : s * 0.8 - i * 0.9));
    },
  },
  wolf: {
    file: wolfFile, colours: wolfColours, capacity: 9, size: [0.9, 1.08], look: { hair: 0.0022, grizzle: 0.35, varies: [0.55, 1] }, frame: DOG_FRAME, mouth: [0, 0.803, 0.793],
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, feeds = mannerOf(agent).feeds(m);
      pose.play('stand', dt, { fade: 0.3 });
      const watches = state === 'alert' || state === 'shadow', call = agent.call;
      const s = time + agent.seed * 40, still = speed < 0.1, run = clamp((speed - 2) / 6, 0, 1);
      // Nose to the snow; watching or creeping, the head goes low before the shoulders. The tail hangs, and streams at a run.
      mannerOf(agent).live(pose, m, WOLF, 0.55 * run - 0.3 * (1 - run), feeds * 0.8 + (state === 'stalk' ? 0.3 : 0) + (state === 'shadow' ? 0.16 : 0) + 0.12 * clamp(speed / 1.5, 0, 1));
      pose.turn('b_Head', 1, 0, 0, feeds * 0.05 * Math.sin(s * 8) - (watches ? 0.1 : 0));
      pose.turn('b_Head', 0, 1, 0, feeds * 0.25 * Math.sin(s * 0.8));
      if (call !== undefined) {
        // Head back, muzzle to the sky, the mouth a little open; it sinks as the breath runs out.
        const up = clamp(call / 0.7, 0, 1) * clamp(((agent.breath ?? 4) - call) / 0.9, 0, 1), k = up * up * (3 - 2 * up), sat = 1 - 0.45 * Math.min(1, (m.walker?.lying ?? 0) * 2);
        pose.turn('b_Neck', 1, 0, 0, -0.42 * k * sat);
        pose.turn('b_Head', 1, 0, 0, -0.62 * k * sat);
        pose.turn('b_Jaw', 1, 0, 0, 0.26 * k);
      }
      for (let i = 0; i < 3; i++) pose.turn(DOG.tail![i], 0, 1, 0, (still ? 0.04 : 0.09 * (1 - run)) * Math.sin(m.walker && !still ? m.walker.round.at * Math.PI * 2 - i * 0.8 : s * 0.9 - i * 0.8));
    },
  },
  // The guide. Two lights that blink, long arms that swing late, never quite still.
  rootling: {
    file: rootlingFile, colours: rootlingColours, capacity: 1, size: [0.95, 1.05], look: { hair: 0.0012, varies: [0, 0] },
    frame: { legs: [0, 1, 2, 3].map((i) => (i % 2 ? null : { chain: ['thigh', 'shin', 'foot'].map((n) => `${n}_${i ? 'R' : 'L'}`), stands: [-0.8, 0.9], swings: [-0.9, 1] })), gait: 'biped', spine: ['chest'], chest: 'chest' },
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m;
      pose.play('stand', dt, { fade: 0.35 });
      const s = time + agent.seed * 40, run = clamp((speed - 3) / 4, 0, 1), go = clamp(speed / 1.5, 0, 1);
      const dance = state === 'arrive' ? 1 : 0, dig = state === 'burrow' || (agent.air ?? 0) < 0 ? 1 : 0;
      const idle = (1 - go) * (1 - dance) * (1 - dig);
      const at = (m.walker?.round.at ?? 0) * Math.PI * 2;
      mannerOf(agent).live(pose, m, GUIDE);
      // Breathing, a slow sway, and the head on one side now and then: it is listening.
      pose.turn('chest', 1, 0, 0, 0.3 * run + 0.06 * go + 0.02 * Math.sin(s * 1.6));
      pose.turn('head', 1, 0, 0, -0.22 * run);
      pose.turn('chest', 0, 0, 1, idle * 0.05 * Math.sin(s * 0.7) + go * 0.06 * Math.sin(at) + dance * 0.2 * Math.sin(s * 9));
      pose.turn('head', 0, 0, 1, idle * 0.3 * Math.sin(s * 0.43) * clamp(Math.sin(s * 0.31) * 3, 0, 1));
      // Now and then, waiting, it lifts an arm: this way.
      const call = state === 'wait' ? idle * clamp(Math.sin(s * 0.9) * 4 - 2.4, 0, 1) : 0;
      for (const [side, k] of [['L', 1], ['R', -1]] as const) {
        const swing = go * (1 - run) * 0.55 * Math.sin(at - 0.5) * k + run * 0.9, up = side === 'L' ? call : 0;
        pose.turn(`arm_${side}`, 1, 0, 0, swing - 2.0 * dig + 0.04 * Math.sin(s * 1.6 + k) - 1.5 * up);
        pose.turn(`arm_${side}`, 0, 0, 1, k * (0.1 * run + 2.1 * dance + 0.3 * dance * Math.sin(s * 9) + 0.5 * up));
        pose.turn(`fore_${side}`, 1, 0, 0, -0.35 * go * (1 - run) - 0.4 * dig * Math.sin(s * 14 + k) - up * (0.5 + 0.45 * Math.sin(s * 7)));
        pose.turn(`eye_${side}`, 1, 0, 0, 2.7 * flicker(time, agent.seed, 4, 0.16));
      }
      // The sprout sways after the body.
      pose.turn('sprout', 1, 0, 0, -0.6 * run + 0.08 * Math.sin(s * 2.3) + 0.12 * go * Math.sin(at * 2 - 1));
      pose.turn('sprout', 0, 0, 1, 0.1 * Math.sin(s * 1.7) + 0.3 * dance * Math.sin(s * 9 - 1));
      for (const [leaf, k] of [['leaf1', 1], ['leaf2', -1]] as const) pose.turn(leaf, 0, 0, 1, k * (0.1 * Math.sin(s * 3.1 + k) - 0.35 * run));
    },
  },
  butterfly: butterfly(monarchColours),
  butterflyBlue: butterfly(blueColours),
  butterflyWhite: butterfly(whiteColours),
  bird: songbird(birdColours),
  birdRobin: songbird(robinColours, 0.62, [0.82, 0.96]),
  birdBlueTit: songbird(blueTitColours, 0.5, [0.8, 0.95]),
  birdGoldfinch: songbird(goldfinchColours, 0.72, [0.84, 1]),
  owl: {
    file: owlFile, colours: owlColours, capacity: 2, size: [1.08, 1.2], lives: 'air', look: { hair: 0.0021, roughness: 0.8, eyeshine: 0.04 },
    move: (pose, m) => {
      const { state, dt, agent, speed } = m;
      if (agent.sat) pose.play(agent.habit?.what === 'stretch' ? 'stretch' : 'perch', dt, { fade: 0.22 });
      else if (state === 'landing' && speed < 3) pose.play('land', dt, { fade: 0.2 });
      else if (agent.amp < 0.45) pose.play('glide', dt, { fade: 0.3, start: agent.seed });
      else pose.play('fly', dt, { fade: 0.22, rate: 0.7 + 0.4 * agent.amp });
      owlFace(pose, m);
    },
  },
  fish: {
    file: fishFile, colours: fishColours, capacity: 48, size: [0.75, 1.3], lives: 'water', look: { cutout: true, roughness: 0.32, scales: true },
    move: (pose, { speed, dt, agent }) => pose.play('swim', dt, { rate: 0.7 + speed * 1.1, start: agent.seed }),
  },
  trout: {
    file: troutFile, colours: troutColours, capacity: 6, size: [1.1, 1.6], lives: 'water', look: { cutout: true, roughness: 0.34 },
    // Its tail beats against the current also where it stands still.
    move: (pose, { speed, dt, agent }) => pose.play('swim', dt, { rate: 0.5 + agent.amp * 1.2 + speed * 0.9, start: agent.seed }),
  },
  pike: {
    file: pikeFile, colours: pikeColours, capacity: 2, size: [0.8, 1.15], lives: 'water', look: { cutout: true, roughness: 0.3, scales: true },
    move: (pose, { speed, dt, agent }) => {
      if (speed > 1.5) pose.play('dash', dt, { rate: 1.6 + speed * 0.5, fade: 0.08, start: agent.seed });
      else if (speed > 0.12) pose.play('swim', dt, { rate: 1.2 + speed * 3, fade: 0.6, start: agent.seed });
      else pose.play('still', dt, { rate: 1.3, fade: 0.9, start: agent.seed });
    },
  },
} satisfies Record<string, Species>;

export type SpeciesName = keyof typeof SPECIES;
