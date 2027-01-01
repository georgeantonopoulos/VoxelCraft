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

/**
 * The wave a swimmer pushes ahead: a smooth lip across the way, rounded before the chest, that runs off to both sides and
 * back. It goes with the body and so is laid on the water, not worked out in it. Where its crest lies: metres ahead of the
 * body, `aside` metres from its middle line.
 */
export const BOW = { ahead: 1.05, round: 0.6, back: 0.55, high: 0.066, wide: 2.0 } as const;
export const bowCrest = (aside: number): number => BOW.ahead - BOW.back * (Math.sqrt(aside * aside + BOW.round ** 2) - BOW.round);
export const BOW_GLSL = /* glsl */ `
  // d: from the body, way: where it goes, t: seconds.
  float bowLift(vec2 d, vec2 way, float t) {
    float a = dot(d, way), b = dot(d, vec2(way.y, -way.x)), root = sqrt(b * b + ${(BOW.round ** 2).toFixed(4)});
    // No ruler drew it: it wavers, and is higher here and lower there.
    float wavers = 0.05 * sin(b * 3.1 + t * 1.7) + 0.025 * sin(b * 7.3 - t * 2.9);
    float n = (a - ${BOW.ahead.toFixed(3)} + ${BOW.back.toFixed(3)} * (root - ${BOW.round.toFixed(3)}) + wavers * min(abs(b) * 1.5, 1.0)) / sqrt(1.0 + ${(BOW.back ** 2).toFixed(4)} * b * b / (root * root));
    float s = n > 0.0 ? n / 0.12 : n / 0.27, hollow = (n + 0.45) / 0.25, after = (n + 0.85) / 0.2;
    float high = 1.0 + 0.22 * sin(b * 4.3 + t * 2.3) + 0.12 * sin(b * 9.7 - t * 3.7);
    return ${BOW.high.toFixed(4)} * exp(-b * b / ${(BOW.wide ** 2).toFixed(4)}) * (high * exp(-s * s) - 0.42 * exp(-hollow * hollow) + 0.22 * high * exp(-after * after));
  }
`;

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
