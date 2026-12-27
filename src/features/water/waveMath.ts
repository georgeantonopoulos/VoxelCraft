/**
 * How fast waves of each length run in water of each depth, in a form a graphics chip can do in one step.
 *
 * Real water: a wave with k radians per metre in water H deep swings at w^2 = g k tanh(k H). Long waves outrun short
 * ones, and all of them slow down in the shallows; that alone makes the V behind a swimmer, the train of rings after a
 * stone, and waves that bend toward a beach. The plain wave equation (one speed for all) has none of it.
 *
 * `k tanh(k H)` is no local operation, but it is close to a sum of a few "how much do I differ from my surroundings",
 * each over surroundings twice as wide: sum of c * (f - blur(f)). The blurs are the steps of an image pyramid, which
 * cost next to nothing. A blur much wider than the water is deep is left out (`felt`), and what remains is the slower,
 * all-alike speed of the shallows. The shares below were fitted once against the formula (`waveMath.test.ts`).
 *
 * Kin: Tessendorf's iWave (the same operator as one 13 x 13 kernel, one depth), Ottosson's water for Frostbite (a wave
 * equation with its own speed on every level of a pyramid). Here the levels share one field, so nothing is taken apart
 * and put together, and depth may change from cell to cell.
 */
export const GRAVITY = 9.81;
/** Metres per cell: the shortest wave that can be told is about four of them. */
export const CELL = 0.0625;
/** Steps of the pyramid, each half as fine as the one before. */
export const LEVELS = 6;
/** Which of them are asked, and how much each counts. */
export const SHARES: readonly { level: number; share: number }[] = [
  { level: 1, share: 1.629 }, { level: 3, share: 0.18 }, { level: 4, share: 0.858 }, { level: 6, share: 0.902 },
];
const FEELS_BED = 2.2;

/** Size (m) that level's surroundings go by. */
export const reachOf = (level: number): number => CELL * 2 ** (level - 1);
/** How much of a level is left in water `depth` deep. */
export const felt = (level: number, depth: number): number => Math.tanh(depth / (FEELS_BED * reachOf(level)));

/** What is left of a wave of k radians per metre after blurring down to a level and reading that back smoothly. */
const blurred = (level: number, k: number): number => {
  let left = 1;
  for (let j = 0; j < level; j++) left *= Math.cos(Math.min(k * CELL * 2 ** j / 2, Math.PI / 2)) ** 3;
  const x = Math.min(k * CELL * 2 ** level, 2 * Math.PI) / 2;
  return left * (x < 1e-6 ? 1 : Math.sin(x) / x) ** 4;
};

/** Metres per second of a wave of k radians per metre here, and in nature. */
export const speedHere = (k: number, depth: number): number =>
  Math.sqrt(GRAVITY * SHARES.reduce((sum, { level, share }) => sum + (share / reachOf(level)) * felt(level, depth) * (1 - blurred(level, k)), 0)) / k;
export const speedInNature = (k: number, depth: number): number => Math.sqrt((GRAVITY * Math.tanh(k * depth)) / k);

/** The same for the shader: `rise(phi, H, uv)`, how fast the surface climbs. Needs `soft(sampler, uv)` and uL1.. of the pyramid (r: field x water, g: water). */
export const RISE_GLSL = /* glsl */ `
  float differs(vec2 blur, float phi) { return phi - blur.x / max(blur.y, 0.001); }
  float rise(float phi, float H, vec2 uv) {
    return ${SHARES.map(({ level, share }) => `${(share / reachOf(level)).toFixed(4)} * tanh(H * ${(1 / (FEELS_BED * reachOf(level))).toFixed(4)}) * differs(soft(uL${level}, uv).xy, phi)`).join('\n      + ')};
  }
`;
