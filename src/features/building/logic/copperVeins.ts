import { noise } from '@core/math/noise';
import { MaterialType } from '@/types';

/**
 * Native copper, hidden in the rock. Veins are thin winding sheets (the zero
 * set of a stretched 3D noise field, like cracks that mineral water filled)
 * and begin below the topsoil. Where a cave, a cliff or a dig cuts through one
 * it shows as a green crust with threads of metal in it (baked per vertex by
 * the mesher, drawn by TriplanarShader). Digging through vein rock knocks nuggets
 * out; rock close to a vein has the green in its chips. Pure function of world position and seed (the
 * noise permutation is seeded per world in App).
 */

/** Rock that can carry copper. */
export const COPPER_ROCK = new Set<MaterialType>([
  MaterialType.STONE, MaterialType.MOSSY_STONE, MaterialType.TERRACOTTA,
]);

/** How deep under the land veins begin (m); `surfaceY` below is `TerrainService.landOver`, so the face of a cliff counts as deep. */
export const VEIN_MIN_DEPTH = 1.5;

/** 0 far from a vein .. 1 on its centre sheet. */
export const veinStrength = (x: number, y: number, z: number): number => {
  // Stretched sideways: veins run more along the ground than up and down.
  const n = noise(x * 0.07 + 311.7, y * 0.13 - 57.3, z * 0.07 + 91.1);
  // Second field breaks sheets into patches (not endless planes), leaving no wide land without any.
  const patch = noise(x * 0.03 - 17.9, y * 0.03 + 203.1, z * 0.03 + 44.4);
  const ridge = 1 - Math.min(1, Math.abs(n) / 0.12);
  return patch > -0.22 ? ridge : 0;
};

/** Offsets sampled around a dig (a strike breaks out a fist-sized volume, not a point). */
const DIG_SAMPLES: [number, number, number][] = [
  [0, 0, 0], [0.7, 0, 0], [-0.7, 0, 0], [0, 0.7, 0], [0, -0.7, 0], [0, 0, 0.7], [0, 0, -0.7],
];

/** Strongest vein within a dig at (x, y, z). */
export const veinStrengthInDig = (x: number, y: number, z: number): number => {
  let v = 0;
  for (const [dx, dy, dz] of DIG_SAMPLES) v = Math.max(v, veinStrength(x + dx, y + dy, z + dz));
  return v;
};

/** From this strength on the rock wears its green crust (`copperVein` in TriplanarShader): what looks like copper has to give copper. */
export const VEIN_SEEN = 0.4;
/** So many blows into the green, and on after it while the chips are green, give a nugget at the latest. */
export const GREEN_BLOWS = 3;

export type CopperFind = 'none' | 'trace' | 'nugget';

/**
 * What a blow that strikes the rock at (x, y, z) turns up. `roll` is a uniform random
 * number (a vein does not give a nugget on every strike).
 */
export const copperFind = (x: number, y: number, z: number, material: MaterialType, surfaceY: number, roll: number): CopperFind => {
  if (!COPPER_ROCK.has(material) || y > surfaceY - VEIN_MIN_DEPTH) return 'none';
  const v = veinStrengthInDig(x, y, z);
  if (roll < (v > 0.7 ? 0.65 : v > VEIN_SEEN ? 0.4 : 0)) return 'nugget';
  if (v > 0) return 'trace';
  return 'none';
};

/** So many blows into deep rock with nothing to show for it, and the next one opens a pocket: no honest hole is for nothing. */
export const DRY_SPELL = 25;
/** Half way there it is said where to look. */
export const DRY_HINT = 12;

/** What a miner turns up blow after blow: chance, but never bad luck without end. */
export class Prospect {
  /** Blows into copper's rock since the last nugget, and since green was last seen. */
  private dry = 0;
  private green = 0;
  /** Where the last green was struck: chips count on only there. */
  private vein = [0, 0, 0];
  private plain = 0;
  private seen = false;

  strike(x: number, y: number, z: number, material: MaterialType, surfaceY: number, roll: number): { find: CopperFind; hint: 'near' | 'look' | null } {
    if (!COPPER_ROCK.has(material) || y > surfaceY - VEIN_MIN_DEPTH) return { find: 'none', hint: null };
    let find = copperFind(x, y, z, material, surfaceY, roll);
    // A thin vein is mostly gone after the first blow into it: what still has green in its chips counts on.
    if (find !== 'none' && (veinStrengthInDig(x, y, z) > VEIN_SEEN || (this.green > 0 && Math.hypot(x - this.vein[0], y - this.vein[1], z - this.vein[2]) < 2))) {
      this.green++;
      this.vein = [x, y, z];
    }
    if (++this.dry > DRY_SPELL || this.green >= GREEN_BLOWS) find = 'nugget';
    if (find === 'nugget') { this.dry = 0; this.plain = 0; this.green = 0; return { find, hint: null }; }
    if (find === 'none') return { find, hint: ++this.plain === DRY_HINT ? 'look' : null };
    const again = this.seen && this.plain < DRY_HINT;
    this.seen = true;
    this.plain = 0;
    return { find, hint: again ? null : 'near' };
  }
}

/** Colour of a nugget and of the flecks in vein rock. */
export const COPPER_COLOR = '#c47a45';
export const COPPER_TRACE_COLOR = '#5f9a82';
