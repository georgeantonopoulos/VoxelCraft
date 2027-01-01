import { type SprayDrop } from './splash';
import { stirs, type Stirs } from './stirs';
import { BOW, bowCrest } from './waveMath';

/**
 * Somebody in the water, as the water knows them: two legs that swing through it in turn, and the trunk of the body once
 * it is in too; swimming, arms that come down ahead and feet that kick behind. One thick post for all of it raised one
 * smooth swell, however one moved. Pure; `Player.tsx` tells it the way and the stride.
 */
export interface Wader {
  x: number; z: number;
  /** Which way they go (level, length 1), and how fast (m/s). */
  wayX: number; wayZ: number; speed: number;
  /** Water over the feet (m). */
  depth: number;
  /** Steps taken so far; a whole number is a foot coming down, left and right in turn. */
  strides: number;
  swimming: boolean;
  /** Water over the head (m), and how the body bobs treading water. */
  over: number; tread: number;
}
/** A leg and a trunk: half as thick as they are, half of how far feet swing, how far apart they go, how high a foot is lifted. */
const LEG = 0.1, TRUNK = 0.2, SWING = 0.3, APART = 0.12, LIFT = 0.2;
/** Where the legs end and the trunk begins. */
const HIPS = 0.85;

export function wade(w: Wader, into: Pick<Stirs, 'body' | 'swims'> = stirs): void {
  const sideX = w.wayZ, sideZ = -w.wayX;
  const deep = Math.exp(-w.over / 0.3);
  if (!w.swimming) for (const s of [1, -1]) {
    const turn = w.strides * Math.PI, swing = SWING * Math.min(1, w.speed / 2) * s, ahead = swing * Math.cos(turn);
    // The foot that comes forward is lifted: in the shallows clear of the water.
    const lift = LIFT * Math.min(1, w.speed / 1.5) * Math.max(0, -s * Math.sin(turn));
    // Below the knee it is not noticed above.
    into.body(s > 0 ? 'left leg' : 'right leg', w.x + w.wayX * ahead + sideX * APART * s, w.z + w.wayZ * ahead + sideZ * APART * s, Math.min(0.16, Math.max(0, w.depth - lift)) * deep, LEG);
  }
  const trunk = w.swimming ? 0.2 + w.tread : Math.min(0.24, w.depth - HIPS);
  if (trunk > 0) into.body('player', w.x, w.z, trunk * deep, TRUNK, w.swimming ? w.wayX * 0.3 * Math.min(1, w.speed) : 0, w.swimming ? w.wayZ * 0.3 * Math.min(1, w.speed) : 0);
  if (w.swimming) into.swims(w.x, w.z, w.wayX, w.wayZ, pushes(w));
}

/** How much of a bow wave a swimmer pushes: none treading water, none well under it (none at all, or the water never comes to rest). */
const pushes = (w: Pick<Wader, 'speed' | 'over'>): number => {
  const might = Math.min(1, Math.max(0, w.speed - 0.4) / 2.6) * Math.exp(-w.over / 0.12);
  return might < 0.01 ? 0 : might;
};

/** The crest of the bow wave sheds a bead now and then. */
export function bowBeads(w: Wader, y: number, dt: number, now: number, random: () => number = Math.random): SprayDrop[] {
  const out: SprayDrop[] = [], might = pushes(w);
  if (!w.swimming || random() > might * dt * 26) return out;
  const side = (random() + random() - 1) * BOW.wide * 0.8, ahead = bowCrest(side) + 0.03, high = BOW.high * Math.exp(-((side / BOW.wide) ** 2));
  for (let i = 1 + Math.floor(random() * 4); i > 0; i--) {
    const s = side + (random() - 0.5) * 0.22, keeps = w.speed * (0.8 + 0.25 * random());
    out.push({ x: w.x + w.wayX * ahead + w.wayZ * s, y: y + high * 0.8, z: w.z + w.wayZ * ahead - w.wayX * s, vx: w.wayX * keeps + w.wayZ * Math.sign(side) * 0.3 * random(), vy: 0.35 + 0.6 * random(), vz: w.wayZ * keeps - w.wayX * Math.sign(side) * 0.3 * random(), size: 0.0025 + 0.0045 * random() ** 2, at: now });
  }
  return out;
}

/**
 * Water thrown ahead by a foot or an arm (target picture: `thing-wading`): a white heart of fine drops where it struck,
 * and out of it a few threads of clear water with beads on them, the largest at the tip, that snap as they are drawn out,
 * with strays between.
 * `might` 0..1; `carried`: how fast the leg itself goes (m/s), which the drops keep.
 */
export function kick(x: number, y: number, z: number, wayX: number, wayZ: number, might: number, now: number, carried = 0, random: () => number = Math.random): SprayDrop[] {
  const out: SprayDrop[] = [], m = Math.min(1, Math.max(0, might)), way = Math.atan2(wayZ, wayX);
  const leaves = (a: number, up: number, fast: number, size: number, held: number, late: number, wide: number, froth?: boolean): void => {
    const side = (random() - 0.5) * wide, on = random() * wide;
    out.push({
      x: x + Math.cos(a) * on - wayZ * side, y, z: z + Math.sin(a) * on + wayX * side,
      vx: Math.cos(a) * Math.cos(up) * fast + wayX * carried * held, vy: Math.max(0.25, Math.sin(up) * fast), vz: Math.sin(a) * Math.cos(up) * fast + wayZ * carried * held,
      size, at: now + late, ...(froth ? { froth } : {}),
    });
  };
  // Rags of froth, where air was beaten into it: they hold the rest together, or it is a handful of dots.
  for (let i = Math.round(4 + 210 * m * m); i > 0; i--) leaves(way + (random() + random() - 1) * 2.2, 0.6 + 0.85 * random(), (0.35 + 1.9 * m) * (0.25 + 0.95 * random()), (0.010 + 0.024 * random() ** 1.6) * (0.6 + 0.6 * m), 0.85 + 0.35 * random(), random() * 0.07, 0.08 + 0.13 * m, true);
  // The heart: fine as mist, steep and short.
  for (let i = Math.round(40 + 640 * m); i > 0; i--) leaves(way + (random() - 0.5) * 4.5, 0.55 + 0.9 * random(), (0.45 + 1.15 * m) * (0.25 + 0.85 * random()), 0.001 + 0.0019 * random() ** 1.5, 0.65 + 0.4 * random(), random() * 0.09, 0.1 + 0.16 * m);
  // The threads: all of one leaves one place at one time, the faster the nearer to its tip, so water hangs between them.
  for (let k = Math.round(5 + 19 * m); k > 0; k--) {
    const a = way + (random() + random() - 1) * 1.7, up = 0.6 + 0.75 * random(), tip = (1.3 + 2.7 * m) * (0.65 + 0.55 * random()), n = Math.round(8 + 8 * m + 5 * random()), held = 0.75 + 0.35 * random(), bend = (random() - 0.5) * 0.9;
    const side = (random() - 0.5) * 0.16, px = x - wayZ * side, pz = z + wayX * side, late = random() * 0.03, turn = random() * 6.28;
    let behind: SprayDrop | null = null;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), at = a + bend * t * t + 0.05 * Math.sin(t * 5 + turn), steep = up + 0.15 * (1 - t) + 0.06 * Math.sin(t * 7 + turn * 2), fast = tip * (0.3 + 0.7 * t);
      const drop: SprayDrop = {
        x: px, y, z: pz, vx: Math.cos(at) * Math.cos(steep) * fast + wayX * carried * held, vy: Math.max(0.3, Math.sin(steep) * fast), vz: Math.sin(at) * Math.cos(steep) * fast + wayZ * carried * held,
        // A bead here and there and one at the tip; between them only the thread.
        size: (i === n - 1 ? 0.0070 + 0.0050 * random() : random() < 0.2 ? 0.0055 + 0.004 * random() : 0.0008) * (0.6 + 0.5 * m), at: now + late,
      };
      if (behind) drop.link = { vx: behind.vx, vy: behind.vy, vz: behind.vz, thick: (0.0100 - 0.0062 * t) * (0.6 + 0.5 * m) };
      out.push(drop);
      behind = drop;
    }
  }
  for (let i = Math.round(6 + 60 * m); i > 0; i--) leaves(way + (random() + random() - 1) * 1.7, 0.4 + 0.85 * random(), (0.9 + 2 * m) * (0.4 + 0.8 * random()), 0.0016 + 0.0062 * random() ** 3, 0.6 + 0.5 * random(), random() * 0.05, 0.06);
  return out;
}
/** Hands drops to the picture (`Spray.tsx`). */
export const throwSpray = (drops: readonly SprayDrop[]): void => { window.dispatchEvent(new CustomEvent('vc-spray', { detail: drops })); };

/** A foot comes down at (x, z): a hollow that closes with a little froth, and what it throws ahead when the water is shallow enough to get out of. */
export function footfall(x: number, y: number, z: number, w: Pick<Wader, 'wayX' | 'wayZ' | 'speed' | 'depth'>, now: number, into: Pick<Stirs, 'drop'> = stirs): SprayDrop[] {
  const quick = Math.min(1, w.speed / 5), shallow = 1 - Math.min(1, Math.max(0, w.depth - 0.35) / 0.7);
  const blow = (0.03 + 0.09 * quick) * (0.4 + 0.6 * shallow);
  into.drop(x, z, 0.12 + 0.05 * quick, blow);
  // The leg pulled out behind leaves a swirl.
  into.drop(x - w.wayX * 0.75, z - w.wayZ * 0.75, 0.11, blow * 0.6, 0.06);
  return shallow > 0.05 && w.speed > 0.8 ? kick(x, y, z, w.wayX, w.wayZ, (0.15 + 0.85 * quick) * shallow, now, w.speed * 0.75) : [];
}

/** One stroke: the arm goes in ahead, to its side; a moment later the feet kick behind. */
export function stroke(w: Pick<Wader, 'x' | 'z' | 'wayX' | 'wayZ'>, y: number, left: boolean, now: number, into: Pick<Stirs, 'drop'> = stirs): SprayDrop[] {
  const s = left ? 0.26 : -0.26, x = w.x + w.wayX * 0.7 + w.wayZ * s, z = w.z + w.wayZ * 0.7 - w.wayX * s;
  into.drop(x, z, 0.12, 0.04);
  for (let i = 0; i < 3; i++) into.drop(w.x - w.wayX * 0.8 + w.wayZ * (i - 1) * 0.12, w.z - w.wayZ * 0.8 - w.wayX * (i - 1) * 0.12, 0.1, 0.045, 0.18 + i * 0.2);
  return kick(x, y, z, w.wayX, w.wayZ, 0.2, now);
}
