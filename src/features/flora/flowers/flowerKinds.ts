/**
 * Every meadow flower, declared once: what it looks like (flowerShapes builds
 * the plant from this), where it grows and when it opens. A new flower is a new
 * entry; nothing else needs to know its name.
 */
export interface FlowerKind {
  /** How the plant is built; missing = open heads on their stems. */
  form?: 'bells' | 'fern' | 'bush' | 'tussock' | 'ribbons' | 'bramble' | 'fan' | 'laurel';
  /** Grows in the shade of trees; missing = in the open. */
  woodland?: boolean;
  /** At the edge of the wood: half in its shade. */
  edge?: boolean;
  /** Bears fruit one can pick (features/food/brambles): clusters on a bush, and the size of one berry (m). */
  fruit?: { clusters: number; radius: number; ripe: number[]; red: number[] };
  /** Grows on bare ground, where no grass does; missing = in the turf. */
  bare?: boolean;
  /** Grows at cave mouths too, on bare rock, out of the sun. */
  mouths?: boolean;
  /** Grows only on the banks of brooks and rivers: how many of the chances there become one. */
  bank?: number;
  /** Grows on the bed, under water; the current lays it over. */
  wet?: boolean;
  /** A height of its own (metres), whatever the grass does. */
  tall?: [number, number];
  /** Height of the plant above the sward around it (metres). */
  above: [number, number];
  /** Heads on one plant. */
  heads: [number, number];
  petals: {
    count: number;
    /** Rings of petals, each a little shorter and higher. */
    rings: number;
    length: number;
    width: number;
    /** Angle above level when open and when shut (radians). */
    open: number;
    shut: number;
    /** How far a petal bends back toward its tip (radians). */
    curl: number;
    /** Where it is widest: 0 at the base .. 1 at the tip; and how blunt the tip is. */
    widest: number;
    notch: number;
    base: number[];
    tip: number[];
  };
  disc: { radius: number; height: number; colour: number[]; rim: number[] };
  leaf: { count: number; length: number; width: number };
  /** Relative abundance by biome id (BiomeManager); missing = none. */
  lands: Partial<Record<string, number>>;
  /** Closes at night and in rain. */
  sleeps: number;
}

export const FLOWERS = {
  daisy: {
    above: [0.02, 0.16], heads: [1, 2],
    petals: { count: 19, rings: 1, length: 0.021, width: 0.0062, open: 0.1, shut: 1.25, curl: 0.3, widest: 0.6, notch: 0.12, base: [0.80, 0.82, 0.70], tip: [0.86, 0.86, 0.83] },
    disc: { radius: 0.0085, height: 0.0042, colour: [0.80, 0.50, 0.03], rim: [0.72, 0.36, 0.02] },
    leaf: { count: 5, length: 0.05, width: 0.009 },
    lands: { THE_GROVE: 1, PLAINS: 1, MOUNTAINS: 0.4, SKY_ISLANDS: 0.8 }, sleeps: 1,
  },
  buttercup: {
    above: [0.0, 0.13], heads: [2, 4],
    petals: { count: 5, rings: 1, length: 0.0125, width: 0.0135, open: 0.55, shut: 1.3, curl: -0.35, widest: 0.68, notch: 0, base: [0.62, 0.42, 0.01], tip: [0.87, 0.68, 0.02] },
    disc: { radius: 0.0036, height: 0.0036, colour: [0.55, 0.52, 0.06], rim: [0.80, 0.56, 0.03] },
    leaf: { count: 5, length: 0.055, width: 0.02 },
    lands: { THE_GROVE: 0.8, PLAINS: 1, JUNGLE: 0.25, MOUNTAINS: 0.5, SKY_ISLANDS: 0.6 }, sleeps: 0.8,
  },
  poppy: {
    above: [0.05, 0.2], heads: [1, 2],
    petals: { count: 4, rings: 1, length: 0.034, width: 0.045, open: 0.42, shut: 1.35, curl: -0.25, widest: 0.75, notch: 0.05, base: [0.10, 0.008, 0.012], tip: [0.56, 0.008, 0.016] },
    disc: { radius: 0.0062, height: 0.009, colour: [0.16, 0.19, 0.07], rim: [0.018, 0.012, 0.02] },
    leaf: { count: 6, length: 0.07, width: 0.012 },
    lands: { PLAINS: 0.8, SAVANNA: 0.7, THE_GROVE: 0.2, SKY_ISLANDS: 0.3 }, sleeps: 0.7,
  },
  cornflower: {
    above: [0.04, 0.2], heads: [1, 3],
    petals: { count: 10, rings: 2, length: 0.018, width: 0.0095, open: 0.45, shut: 1.05, curl: 0.35, widest: 0.86, notch: 0.4, base: [0.10, 0.075, 0.42], tip: [0.085, 0.15, 0.74] },
    disc: { radius: 0.0052, height: 0.008, colour: [0.20, 0.04, 0.34], rim: [0.09, 0.04, 0.30] },
    leaf: { count: 6, length: 0.08, width: 0.005 },
    lands: { PLAINS: 0.7, THE_GROVE: 0.7, MOUNTAINS: 0.6, SKY_ISLANDS: 1 }, sleeps: 0.35,
  },
  knapweed: {
    above: [0.0, 0.16], heads: [1, 3],
    petals: { count: 20, rings: 3, length: 0.0145, width: 0.0028, open: 0.4, shut: 1.2, curl: 0.45, widest: 0.7, notch: 0.3, base: [0.46, 0.13, 0.38], tip: [0.62, 0.20, 0.50] },
    disc: { radius: 0.006, height: 0.006, colour: [0.44, 0.12, 0.36], rim: [0.11, 0.09, 0.04] },
    leaf: { count: 5, length: 0.06, width: 0.01 },
    lands: { THE_GROVE: 0.7, PLAINS: 0.6, SAVANNA: 0.4, JUNGLE: 0.4, MOUNTAINS: 0.4 }, sleeps: 0.3,
  },
  bluebell: {
    form: 'bells', woodland: true,
    above: [0.1, 0.2], heads: [6, 10],
    petals: { count: 6, rings: 1, length: 0.025, width: 0.0072, open: 1.5, shut: 1.62, curl: 1.5, widest: 0.6, notch: 0, base: [0.12, 0.10, 0.48], tip: [0.27, 0.28, 0.80] },
    disc: { radius: 0.0052, height: 0.002, colour: [0.55, 0.55, 0.42], rim: [0.10, 0.08, 0.30] },
    leaf: { count: 6, length: 0.24, width: 0.013 },
    lands: { THE_GROVE: 1, PLAINS: 1, SKY_ISLANDS: 1 }, sleeps: 0,
  },
  anemone: {
    woodland: true,
    above: [0.02, 0.09], heads: [1, 1],
    petals: { count: 7, rings: 1, length: 0.0185, width: 0.0115, open: 0.3, shut: 1.3, curl: 0.15, widest: 0.6, notch: 0, base: [0.74, 0.76, 0.70], tip: [0.86, 0.85, 0.86] },
    disc: { radius: 0.0048, height: 0.004, colour: [0.32, 0.40, 0.06], rim: [0.82, 0.66, 0.12] },
    leaf: { count: 9, length: 0.062, width: 0.024 },
    lands: { THE_GROVE: 0.8, PLAINS: 0.7, MOUNTAINS: 0.6, SKY_ISLANDS: 0.5 }, sleeps: 1,
  },
  fern: {
    form: 'fern', woodland: true, mouths: true, tall: [0.32, 0.72],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0, 0, 0], tip: [0, 0, 0] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 9, length: 0.52, width: 0.15 },
    lands: { THE_GROVE: 0.1, PLAINS: 0.09, JUNGLE: 0.16, MOUNTAINS: 0.12, SKY_ISLANDS: 0.09 }, sleeps: 0,
  },
  brittlebush: {
    form: 'bush', bare: true, tall: [0.42, 0.85],
    above: [0, 0], heads: [7, 13],
    petals: { count: 11, rings: 1, length: 0.0165, width: 0.0085, open: 0.15, shut: 0.9, curl: 0.25, widest: 0.6, notch: 0.1, base: [0.74, 0.44, 0.012], tip: [0.84, 0.58, 0.03] },
    disc: { radius: 0.0075, height: 0.005, colour: [0.52, 0.29, 0.02], rim: [0.30, 0.13, 0.015] },
    leaf: { count: 62, length: 0.052, width: 0.024 },
    lands: { DESERT: 0.05, RED_DESERT: 0.05 }, sleeps: 0,
  },
  needlegrass: {
    form: 'tussock', bare: true, tall: [0.3, 0.62],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0.62, 0.44, 0.20], tip: [0.78, 0.64, 0.38] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 90, length: 0.24, width: 0.0034 },
    lands: { DESERT: 0.085, RED_DESERT: 0.1 }, sleeps: 0,
  },
  ribbonweed: {
    form: 'ribbons', wet: true, tall: [0.55, 2.1],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0.045, 0.085, 0.022], tip: [0.13, 0.22, 0.045] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 22, length: 0, width: 0.017 },
    lands: { THE_GROVE: 0.5, PLAINS: 0.5, JUNGLE: 0.6, SAVANNA: 0.35, MOUNTAINS: 0.3, BEACH: 0.45, DESERT: 0.25, RED_DESERT: 0.25 }, sleeps: 0,
  },
  bramble: {
    form: 'bramble', edge: true, tall: [0.75, 1.15],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0, 0, 0], tip: [0, 0, 0] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 17, length: 0.088, width: 0.066 },
    fruit: { clusters: 15, radius: 0.0125, ripe: [0.012, 0.008, 0.018], red: [0.32, 0.018, 0.022] },
    lands: { THE_GROVE: 0.0045, PLAINS: 0.004, JUNGLE: 0.004, MOUNTAINS: 0.003, SKY_ISLANDS: 0.005, SAVANNA: 0.0015 }, sleeps: 0,
  },
  sedge: {
    form: 'tussock', bank: 0.30, tall: [0.42, 0.85],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0.030, 0.062, 0.014], tip: [0.105, 0.165, 0.038] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 90, length: 0.34, width: 0.0085 },
    lands: { THE_GROVE: 1, PLAINS: 1, JUNGLE: 1, SAVANNA: 0.8, MOUNTAINS: 0.7, DESERT: 0.4, RED_DESERT: 0.4 }, sleeps: 0,
  },
  fanpalm: {
    form: 'fan', bank: 0.045, tall: [0.75, 1.55],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0.034, 0.075, 0.018], tip: [0.090, 0.165, 0.040] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 11, length: 0.62, width: 0.034 },
    lands: { THE_GROVE: 0.7, PLAINS: 0.7, JUNGLE: 1.3, SAVANNA: 1, DESERT: 0.8, RED_DESERT: 0.8 }, sleeps: 0,
  },
  laurel: {
    form: 'laurel', bank: 0.06, tall: [1.1, 2.3],
    above: [0, 0], heads: [0, 0],
    petals: { count: 0, rings: 0, length: 0, width: 0, open: 0, shut: 0, curl: 0, widest: 0.5, notch: 0, base: [0.026, 0.060, 0.020], tip: [0.085, 0.140, 0.045] },
    disc: { radius: 0, height: 0, colour: [0, 0, 0], rim: [0, 0, 0] },
    leaf: { count: 34, length: 0.105, width: 0.036 },
    lands: { THE_GROVE: 1, PLAINS: 1, JUNGLE: 1, SAVANNA: 0.6, MOUNTAINS: 0.4 }, sleeps: 0,
  },
} satisfies Record<string, FlowerKind>;

export type FlowerId = keyof typeof FLOWERS;
export const FLOWER_IDS = Object.keys(FLOWERS) as FlowerId[];
