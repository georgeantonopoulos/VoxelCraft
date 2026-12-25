/**
 * The foot of a trunk: where it swells and runs out into roots, as one surface
 * (radius by direction and height), so there is no joint between trunk and
 * root. The standing tree and the stump it leaves use the same function.
 *
 * Units are the tree's own (before instance scale); height 0 is the ground.
 */

export interface TrunkFootSpec {
  /** Trunk radius (m). */
  radius: number;
  /** 0 = plain swelling, 1 = big spreading roots. */
  buttress: number;
  /** How many roots. */
  roots: number;
}

/** Where the curve of the roots would run flat, and what they do instead: below the ground they dive. */
const FLAT = -0.45;
/** How far a root still runs out for each metre it goes down. */
const DIVE = 0.45;
/** Deepest ring: the roots must reach the earth on the downhill side of the steepest slope trees stand on. */
export const footBottom = ({ buttress }: TrunkFootSpec): number => -(0.75 + buttress * 1.6);

/** Height above which the trunk is round again. */
export const footTop = ({ buttress }: TrunkFootSpec): number => 0.45 + buttress * 0.75;

const TAU = Math.PI * 2;
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

/** Trunk radius toward `angle` (atan2(z, x)) at height h. */
export function footRadius(spec: TrunkFootSpec, angle: number, h: number): number {
  const { radius: R, buttress: b, roots } = spec;
  const top = footTop(spec);
  // Even swelling all round, fading out at the top of the foot.
  const swell = 1 + (0.12 + 0.2 * b) * smooth(1 - h / top) ** 1.5;
  if (b <= 0) return R * swell;
  let reach = 0;
  for (let i = 0; i < roots; i++) {
    // Uneven spacing, length and height: no two roots alike.
    const at = (i / roots) * TAU + Math.sin(i * 2.3 + 0.7) * 0.28;
    const size = 0.72 + 0.28 * Math.sin(i * 4.1 + 1.9);
    const crest = top * (0.72 + 0.28 * size);
    const down = Math.min(1, (Math.max(h, 0) - FLAT) / (crest - FLAT));
    // Distance out at this height: steep under the trunk, running flatter toward the
    // ground, then down into it. Roots that ran on flat stood out of every hillside like blades.
    const out = (0.6 + 1.5 * b) * size * (1 - Math.pow(down, 0.36)) + DIVE * Math.max(-h, 0);
    // Roots bend sideways as they run out, and are broad where they join.
    const d = wrap(angle - at - 0.35 * Math.sin(i * 1.7) * out);
    const width = 0.15 + 0.4 * down;
    reach = Math.max(reach, out * Math.exp(-((d / width) ** 2)));
  }
  return R * swell + reach;
}

/** Heights of the rings the foot needs, bottom to top. */
export function footRings(spec: TrunkFootSpec, detail: number): number[] {
  const top = footTop(spec);
  const deep = footBottom(spec), out = [deep, deep * 0.62, deep * 0.3, 0];
  // Closer together near the ground, where the surface runs out fastest.
  for (let i = 1; i <= detail; i++) out.push(top * Math.pow(i / detail, 1.9));
  return out;
}
