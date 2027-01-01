import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import { lyingQuat } from '@features/building/logic/pieceFrame';

/**
 * A raft: logs side by side, a pole across them near each end, all lashed with one rope. Pure rules.
 * In its own frame the logs run along +Y, X is across, +Z up, and the middle of the logs is the middle of the raft.
 */
export const RAFT = {
  logs: 4,
  /** The shortest log that will do, and how near one another they have to lie (m). */
  shortest: 1.8, near: 3.4,
  /** Room between two logs (m): the lashing goes down there. */
  gap: 0.025,
  /** How far the poles across lie from the ends, and how thick they are (m). */
  cross: 0.42, pole: 0.042,
  /** The pole one pushes with (m). */
  long: 4.5,
  /** Shorter by the pole than this, the bed is out of reach, and it only paddles (m). */
  reach: 3.6,
  /** Seconds of one push. */
  stroke: 1.7,
  /** The pull of a push, and how fast it turns to where one wants to go (m/s2, rad/s). */
  push: 2.6, turn: 0.75,
  /** A raft lies lower with somebody on it: their weight against the logs' (a log of 3 m is 0.38). */
  rider: 0.12,
  /** The share of the water's drag it feels going along its logs. */
  glide: 0.13,
} as const;

export const raftsKey = (seed: number, worldType: string): string => `vc-rafts-v1-${seed}:${worldType}`;

/** What is left of a log in a raft: enough to give it back. */
/** `look` keeps each log's own face (seedOf) when it is lashed; rafts from before have none. */
export type RaftLog = Pick<LogData, 'length' | 'radius' | 'bark' | 'notches'> & { look?: number };

const usable = (l: LogData): boolean => (l.kind ?? 'log') === 'log' && l.state === 'loose' && !l.onBench && l.length >= RAFT.shortest;

/** The log looked at and its nearest neighbours: as many as a raft takes, or as many as there are. */
export const logsFor = (aimed: LogData, all: readonly LogData[], at: (l: LogData) => readonly number[] = (l) => l.position): LogData[] => {
  if (!usable(aimed)) return [];
  const a = at(aimed), far = (l: LogData) => { const p = at(l); return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]); };
  return [aimed, ...all.filter((l) => l.id !== aimed.id && usable(l) && far(l) <= RAFT.near).sort((p, q) => far(p) - far(q))].slice(0, RAFT.logs);
};

/** Where each log lies across the raft. */
export const across = (logs: readonly RaftLog[]): number[] => {
  const wide = logs.reduce((s, l) => s + l.radius * 2, 0) + RAFT.gap * (logs.length - 1);
  let x = -wide / 2;
  return logs.map((l) => { const mid = x + l.radius; x += l.radius * 2 + RAFT.gap; return mid; });
};

export const sizeOf = (logs: readonly RaftLog[]): { half: number; long: number; deck: number } => ({
  half: across(logs).reduce((m, x, i) => Math.max(m, Math.abs(x) + logs[i].radius), 0),
  long: Math.max(...logs.map((l) => l.length)),
  deck: Math.max(...logs.map((l) => l.radius)),
});

/** The corner of a raft that is held by its pole, stuck in the bed there. */
export const cornerOf = (size: ReturnType<typeof sizeOf>): [number, number] => [size.half + 0.05, size.long / 2 - 0.35];
/** The pull of the pole on that corner (m/s2, flat): `dx, dz` to the pole, `vx, vz` how fast the corner goes. */
export const heldBy = (dx: number, dz: number, vx: number, vz: number): { x: number; z: number } => {
  const x = dx * 22 - vx * 5, z = dz * 22 - vz * 5, far = Math.hypot(x, z), most = 9;
  return far > most ? { x: (x / far) * most, z: (z / far) * most } : { x, z };
};

/** Which way a raft lies that is made where these logs lie: along the one looked at. */
export const wayOf = (axis: THREE.Vector3): THREE.Quaternion => {
  const flat = axis.clone().setY(0);
  return lyingQuat(flat.lengthSq() > 0.04 ? flat.normalize() : new THREE.Vector3(1, 0, 0));
};

/** How hard one pushes at a moment of the stroke (0..1 of it): the pole finds the bed, bears on it, and comes up again. Its mean is 0.5. */
export const pushAt = (phase: number): number => { const p = phase - Math.floor(phase); return p < 0.15 || p > 0.85 ? 0 : (1 - Math.cos(((p - 0.15) / 0.7) * Math.PI * 2)) / 1.4; };

/** What the pole does this moment: the push along the raft and to its side (m/s2), and how fast it should turn (rad/s). `axis` is the way of its logs, `x, z` the way wanted (length up to 1). */
export const poling = (axis: { x: number; z: number }, x: number, z: number, phase: number, deep: boolean): { x: number; z: number; turn: number } => {
  const want = Math.hypot(x, z), flat = Math.hypot(axis.x, axis.z);
  if (want < 0.05 || flat < 0.2) return { x: 0, z: 0, turn: 0 };
  // Either end can go first: the nearer one turns there.
  let ax = axis.x / flat, az = axis.z / flat;
  const nx = x / want, nz = z / want;
  if (ax * nx + az * nz < 0) { ax = -ax; az = -az; }
  const along = ax * nx + az * nz, side = az * nx - ax * nz; // sine of the angle left, about +Y
  const force = RAFT.push * pushAt(phase) * 2 * Math.min(1, want) * (deep ? 0.55 : 1);
  return { x: ax * force * along * along + nx * force * 0.12, z: az * force * along * along + nz * force * 0.12, turn: Math.max(-1, Math.min(1, side * 1.8)) * RAFT.turn * (deep ? 0.7 : 1) };
};
