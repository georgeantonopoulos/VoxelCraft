import type { Agent } from '../wildlife/wildlifeSim';
import type { CreatureLook } from './creatureBody';
import type { Pose } from './pose';
import doeFile from '@assets/creatures/doe.bin?url';
import doeColours from '@assets/creatures/doe.webp?url';
import stagFile from '@assets/creatures/stag.bin?url';
import stagColours from '@assets/creatures/stag.webp?url';
import hareFile from '@assets/creatures/hare.bin?url';
import hareColours from '@assets/creatures/hare.webp?url';
import birdFile from '@assets/creatures/bird.bin?url';
import birdColours from '@assets/creatures/bird.webp?url';
import boarFile from '@assets/creatures/boar.bin?url';
import boarColours from '@assets/creatures/boar.webp?url';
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
import pikeFile from '@assets/creatures/pike.bin?url';
import pikeColours from '@assets/creatures/pike.webp?url';

/** What an animal's body needs to know to move. */
export interface Moment {
  agent: Agent;
  state: string;
  dt: number;
  time: number;
  /** Ground speed (m/s). */
  speed: number;
  /** The player, from the animal: metres away, angle from its nose (radians, + is its left), height of the eye above its back. */
  watch: { distance: number; angle: number; up: number };
}

export interface Species {
  file: string;
  colours: string;
  capacity: number;
  /** Smallest and largest size. */
  size: [number, number];
  look: CreatureLook;
  /** Walkers stand on the ground and lean with it; the others go where they please. */
  lives?: 'air' | 'water';
  move: (pose: Pose, m: Moment) => void;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const ease = (now: number, want: number, dt: number, seconds: number) => now + (want - now) * (1 - Math.exp(-dt / seconds));

/** 0 most of the time, a quick 0..1..0 now and then: ear flicks. */
const flick = (time: number, seed: number, every: number, lasts: number): number => {
  const t = (time + seed * 97) / every, turn = Math.floor(t), here = (t - turn) * every;
  const when = (Math.abs(Math.sin(turn * 12.9898 + seed * 78.233) * 43758.5453) % 1) * (every - lasts);
  const u = (here - when) / lasts;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
};

const necks = new WeakMap<Agent, { yaw: number; pitch: number }>();

/** Turn the head to the player when they matter, and let the ears live. */
const attend = (pose: Pose, m: Moment, joints: { neck: string; head: string; ears: string[] }, notices: number): void => {
  const { agent, watch, dt, time } = m;
  let n = necks.get(agent);
  if (!n) necks.set(agent, n = { yaw: 0, pitch: 0 });
  const looking = watch.distance < notices && Math.abs(watch.angle) < 2.4 && agent.head < 0.4 && m.speed < 3;
  n.yaw = ease(n.yaw, looking ? clamp(watch.angle, -1.35, 1.35) : 0, dt, 0.28);
  n.pitch = ease(n.pitch, looking ? clamp(Math.atan2(watch.up, Math.max(2, watch.distance)), -0.4, 0.22) : 0, dt, 0.35);
  pose.turn(joints.neck, 0, 1, 0, n.yaw * 0.45);
  pose.turn(joints.head, 0, 1, 0, n.yaw * 0.55);
  // Nodding turns about the axis through the ears, wherever the head points now.
  pose.turn(joints.head, Math.cos(n.yaw), 0, -Math.sin(n.yaw), -n.pitch);
  joints.ears.forEach((ear, i) => {
    const side = i ? -1 : 1;
    pose.turn(ear, 0, 1, 0, side * (0.5 * flick(time, agent.seed + i * 0.37, 3.5, 0.28) - (looking ? 0.25 : 0)));
    pose.turn(ear, 0, 0, 1, -side * 0.35 * flick(time, agent.seed + i * 0.61, 5, 0.22));
  });
};

const DEER_JOINTS = { neck: 'Backbone.002', head: 'Head', ears: ['Head_L.001', 'Head_R.001'] };
/** Metres one round of the running clip should cover, and how long it lasts. */
const DEER_RUN = { stride: 5.0, seconds: 0.54 };

const deer: Species['move'] = (pose, m) => {
  const { agent, speed, dt, time, state } = m;
  const metres = speed * dt;
  if (speed > 5.2) pose.play('run', dt, { rate: (speed * DEER_RUN.seconds) / DEER_RUN.stride, fade: 0.25 });
  else if (speed > 2.3) pose.play('trot', dt, { metres, fade: 0.25 });
  else if (speed > 0.12) pose.play('walk', dt, { metres, fade: 0.35 });
  else if (state === 'alert') pose.play('stand', dt, { fade: 0.35 });
  else if ((state === 'graze' || (state === 'drink' && agent.head > 0.3)) && Math.sin(time * 0.11 + agent.seed * 40) > -0.55) pose.play('graze', dt, { fade: 0.7, rate: 0.75, start: 0.02 });
  else pose.play(Math.sin(time * 0.07 + agent.seed * 90) > 0 ? 'look' : 'idle', dt, { fade: 0.8, start: agent.seed });
  attend(pose, m, DEER_JOINTS, state === 'alert' ? 40 : 14);
};

const stag: Species['move'] = (pose, m) => {
  deer(pose, m);
  const { time, agent, state, speed } = m;
  const first = !pose.face;
  const face = (pose.face ??= new Float32Array(4));
  face.copyWithin(2, 0, 2);
  face[0] = Math.min(1, flick(time, agent.seed, 4.6, 0.24) * 1.18);
  const breath = Math.sin(time * 2.4 + agent.seed * 31);
  const sniff = state === 'alert' && speed < 0.12 ? flick(time, agent.seed + 0.21, 3.8, 0.65) : 0;
  face[1] = 0.19 * (1 + breath) + 0.62 * sniff;
  if (first) face.set(face.subarray(0, 2), 2);
  // Lift the nose on the intake, without fighting the grazing clip.
  if (state === 'alert' && speed < 0.12) pose.turn('Head', 1, 0, 0, -0.009 * breath - 0.042 * sniff);
};

const butterfly = (colours: string): Species => ({
  file: butterflyFile, colours, capacity: 24, size: [0.8, 1.1], lives: 'air', look: { cutout: true, roughness: 0.7 },
  move: (pose, { agent, dt, time }) => {
    if (!agent.sat) pose.play('fly', dt, { rate: 3.2, fade: 0.1, start: agent.seed });
    // At rest the wings open to the sun and close again, slowly.
    else pose.play(Math.sin(time * (0.9 + agent.seed * 0.5) + agent.seed * 60) > 0.1 ? 'open' : 'shut', dt, { fade: 0.7 });
  },
});

export const SPECIES = {
  doe: { file: doeFile, colours: doeColours, capacity: 24, size: [0.86, 1.0], look: {}, move: deer },
  stag: { file: stagFile, colours: stagColours, capacity: 12, size: [0.94, 1.08], look: { hair: 0.0019, stagFace: true }, move: stag },
  hare: {
    file: hareFile, colours: hareColours, capacity: 12, size: [0.9, 1.1], look: { hair: 0.0011 },
    move: (pose, m) => {
      const { speed, dt, state, agent, time } = m;
      if (speed > 3) pose.play('run', dt, { rate: speed / 6.5, fade: 0.12 });
      else if (speed > 0.1) pose.play('hop', dt, { fade: 0.12, rate: 1.1 });
      else if (state === 'alert') pose.play('look', dt, { fade: 0.4 });
      else pose.play('idle', dt, { fade: 0.5, start: agent.seed, rate: 0.8 + 0.2 * Math.sin(time * 0.3) });
      attend(pose, m, { neck: 'Neck', head: 'Head', ears: ['Ear_L', 'Ear_R'] }, 0);
    },
  },
  boar: {
    file: boarFile, colours: boarColours, capacity: 10, size: [0.82, 1.12], look: { hair: 0.0032 },
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, metres = speed * dt;
      if (speed > 4.2) pose.play('run', dt, { metres, fade: 0.2 });
      else if (speed > 1.7) pose.play('trot', dt, { metres, fade: 0.22 });
      else if (speed > 0.1) pose.play('walk', dt, { metres, fade: 0.3 });
      else pose.play('stand', dt, { fade: 0.35 });
      attend(pose, m, { neck: 'body.002', head: 'head', ears: [] }, state === 'alert' ? 24 : 8);
      // Rooting: snout in the soil, pushing and sniffing.
      const s = time + agent.seed * 40, push = Math.sin(s * 2.1) * Math.sin(s * 0.53);
      pose.turn('body.002', 1, 0, 0, agent.head * (0.3 + 0.05 * push));
      pose.turn('head', 1, 0, 0, agent.head * (0.42 + 0.1 * push + 0.02 * Math.sin(s * 19)) + (speed > 4.2 ? 0.12 : 0));
      pose.turn('head', 0, 1, 0, agent.head * 0.22 * Math.sin(s * 1.3));
      pose.turn('tail.001', 0, 0, 1, 0.5 * Math.sin(s * 5) * flick(time, agent.seed, 4, 1.4));
    },
  },
  fox: {
    file: foxFile, colours: foxColours, capacity: 2, size: [0.92, 1.08], look: { hair: 0.0013 },
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, metres = speed * dt, up = agent.air ?? 0;
      if (up > 0.02) pose.play('stand', dt, { fade: 0.12 });
      else if (speed > 4) pose.play('run', dt, { metres, fade: 0.18 });
      else if (speed > 1.25) pose.play('trot', dt, { metres, fade: 0.25 });
      else if (speed > 0.08) pose.play('walk', dt, { metres, fade: 0.3 });
      else pose.play('stand', dt, { fade: 0.4 });
      attend(pose, m, { neck: 'b_Neck', head: 'b_Head', ears: [] }, state === 'alert' ? 34 : 12);
      const s = time + agent.seed * 40, still = speed < 0.08 && up === 0;
      // Nose to the ground, reading it; creeping, everything low; listening, the head cocked.
      const low = agent.head * 0.62 + (state === 'stalk' ? 0.3 : 0);
      pose.turn('b_Neck', 1, 0, 0, low * 0.75);
      pose.turn('b_Head', 1, 0, 0, low * 0.35 + agent.head * 0.05 * Math.sin(s * 9));
      pose.turn('b_Head', 0, 1, 0, agent.head * 0.3 * Math.sin(s * 0.9));
      if (state === 'pounce' && still) { pose.turn('b_Head', 0, 0, 1, 0.35 * Math.sin(s * 1.7)); pose.turn('b_Head', 1, 0, 0, 0.2); }
      // In the air the forelegs fold under the chest and the hind legs trail.
      const leap = Math.min(1, up * 4);
      for (const side of ['Left', 'Right']) { pose.turn(`b_${side}UpperArm`, 1, 0, 0, -0.7 * leap); pose.turn(`b_${side}ForeArm`, 1, 0, 0, 0.9 * leap); pose.turn(`b_${side}Leg01`, 1, 0, 0, 0.6 * leap); }
      // The brush balances: it swings with the stride and streams out at a run.
      const run = Math.min(1, speed / 7);
      ['b_Tail01', 'b_Tail02', 'b_Tail03'].forEach((t, i) => {
        pose.turn(t, 0, 1, 0, (0.05 + 0.07 * (1 - run)) * Math.sin(s * (still ? 0.8 : 5) - i * 0.9));
        pose.turn(t, 1, 0, 0, (i === 0 ? 0.42 : 0.05) * Math.max(run, leap));
      });
    },
  },
  wolf: {
    file: wolfFile, colours: wolfColours, capacity: 5, size: [0.9, 1.08], look: { hair: 0.003, grizzle: 0.6 },
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, metres = speed * dt;
      if (speed > 5.2) pose.play('run', dt, { metres, fade: 0.2 });
      else if (speed > 2) pose.play('trot', dt, { metres, fade: 0.28 });
      else if (speed > 0.1) pose.play('walk', dt, { metres, fade: 0.35 });
      else pose.play('stand', dt, { fade: 0.45 });
      const watches = state === 'alert' || state === 'shadow', call = agent.call;
      attend(pose, m, { neck: 'b_Neck', head: 'b_Head', ears: [] }, call !== undefined || state === 'howl' ? 0 : watches ? 75 : 16);
      const s = time + agent.seed * 40, still = speed < 0.1, run = clamp((speed - 2) / 6, 0, 1);
      // Nose to the snow; watching or creeping, the head goes low before the shoulders.
      const low = agent.head * 0.72 + (state === 'stalk' ? 0.3 : 0) + (state === 'shadow' ? 0.16 : 0);
      pose.turn('b_Neck', 1, 0, 0, low * 0.8);
      pose.turn('b_Head', 1, 0, 0, low * 0.3 - (watches ? 0.1 : 0) + agent.head * 0.05 * Math.sin(s * 8));
      pose.turn('b_Head', 0, 1, 0, agent.head * 0.25 * Math.sin(s * 0.8));
      if (call !== undefined) {
        // Head back, muzzle to the sky, the mouth a little open; it sinks as the breath runs out.
        const up = clamp(call / 0.7, 0, 1) * clamp(((agent.breath ?? 4) - call) / 0.9, 0, 1), k = up * up * (3 - 2 * up);
        pose.turn('b_Neck', 1, 0, 0, -0.42 * k);
        pose.turn('b_Head', 1, 0, 0, -0.62 * k);
        pose.turn('b_Jaw', 1, 0, 0, 0.26 * k);
      }
      // The tail hangs; it streams at a run and sways with the walk.
      ['b_Tail01', 'b_Tail02', 'b_Tail03'].forEach((t, i) => {
        pose.turn(t, 0, 1, 0, (still ? 0.05 : 0.09 * (1 - run)) * Math.sin(s * (still ? 0.9 : 4.4) - i * 0.8));
        pose.turn(t, 1, 0, 0, (i === 0 ? 0.55 : 0.08) * run);
      });
    },
  },
  // The guide. Two lights that blink, long arms that swing late, never quite still.
  rootling: {
    file: rootlingFile, colours: rootlingColours, capacity: 1, size: [0.95, 1.05], look: { hair: 0.0012 },
    move: (pose, m) => {
      const { speed, dt, agent, time, state } = m, metres = speed * dt;
      if (speed > 5.5) pose.play('run', dt, { metres, fade: 0.2 });
      else if (speed > 1.6) pose.play('trot', dt, { metres, fade: 0.25 });
      else if (speed > 0.08) pose.play('walk', dt, { metres, fade: 0.3 });
      else pose.play('stand', dt, { fade: 0.35 });
      const s = time + agent.seed * 40, run = clamp((speed - 3) / 4, 0, 1), go = clamp(speed / 1.5, 0, 1);
      const dance = state === 'arrive' ? 1 : 0, dig = state === 'burrow' || (agent.air ?? 0) < 0 ? 1 : 0;
      const idle = (1 - go) * (1 - dance) * (1 - dig);
      const at = (pose.progress(speed > 5.5 ? 'run' : speed > 1.6 ? 'trot' : 'walk') ?? 0) * Math.PI * 2;
      attend(pose, m, { neck: 'chest', head: 'head', ears: [] }, 30);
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
        pose.turn(`eye_${side}`, 1, 0, 0, 2.7 * flick(time, agent.seed, 4, 0.16));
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
  bird: {
    file: birdFile, colours: birdColours, capacity: 48, size: [0.9, 1.12], lives: 'air', look: { cutout: true, roughness: 0.62 },
    move: (pose, { state, dt, agent, time, speed }) => {
      const nap = agent.seed * 60;
      if (agent.sat || state === 'ground') {
        if (speed > 0.2 || Math.abs(agent.vy) > 0.2) pose.play('hop', dt, { fade: 0.06 });
        else if (agent.head > 0.5) pose.play('peck', dt, { fade: 0.12, start: agent.seed });
        else pose.play(Math.sin(time * 0.31 + nap) > -0.4 ? 'look' : 'stand', dt, { fade: 0.2, start: agent.seed });
      } else if (state === 'landing' && speed < 3.4) pose.play('land', dt, { fade: 0.15, start: agent.seed });
      // Small birds fly in bursts: a run of wing beats, then a short glide.
      else if (agent.amp < 0.3 || (agent.amp < 0.8 && Math.sin(time * 2.6 + nap) > 0.35)) pose.play('glide', dt, { fade: 0.12, start: agent.seed });
      else pose.play('fly', dt, { fade: 0.1, rate: 0.95 + 0.45 * agent.amp, start: agent.seed });
    },
  },
  fish: {
    file: fishFile, colours: fishColours, capacity: 48, size: [0.75, 1.3], lives: 'water', look: { cutout: true, roughness: 0.32, scales: true },
    move: (pose, { speed, dt, agent }) => pose.play('swim', dt, { rate: 0.7 + speed * 1.1, start: agent.seed }),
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
