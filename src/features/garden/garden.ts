import { ItemType } from '@/types';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import type { FlowerId } from '@features/flora/flowers/flowerKinds';

/**
 * A garden and a wood of one's own. Pure rules and the one table of what can be
 * put into the ground: tree seeds lie under their trees, meadow flowers come up
 * with the root, berries go into bare earth. What grows afterwards is a young
 * tree (`youngTrees`) or a sown flower (`sownFlowers`) like any other, only that
 * a hand set it there: it may stand close to a house, feet and deer never end it.
 */

/** Which tree comes of which seed, and the cold and heat it bears (as `BiomeManager.getGround` tells them). */
export const SEEDS = {
  [ItemType.ACORN]: { tree: TreeType.OAK, grows: 'An oak', from: -0.3, to: 0.5 },
  [ItemType.CONE]: { tree: TreeType.PINE, grows: 'A pine', from: -1, to: 0.4 },
  [ItemType.POD]: { tree: TreeType.ACACIA, grows: 'An acacia', from: 0.05, to: 1 },
  [ItemType.GUMNUT]: { tree: TreeType.GUM, grows: 'A river gum', from: 0, to: 0.7 },
} as const;
export type SeedItem = keyof typeof SEEDS;
export const isSeed = (item: unknown): item is SeedItem => typeof item === 'string' && Object.hasOwn(SEEDS, item);
export const seedOf = (tree: number): SeedItem | null => (Object.keys(SEEDS) as SeedItem[]).find((s) => SEEDS[s].tree === tree) ?? null;

/** Flowers that let themselves be moved: item and flower go by one name. */
export const LIFTED = {
  [ItemType.DAISY]: 'daisy', [ItemType.BUTTERCUP]: 'buttercup', [ItemType.POPPY]: 'poppy', [ItemType.CORNFLOWER]: 'cornflower',
  [ItemType.KNAPWEED]: 'knapweed', [ItemType.BLUEBELL]: 'bluebell', [ItemType.ANEMONE]: 'anemone',
} as const satisfies Partial<Record<ItemType, FlowerId>>;
export type FlowerItem = keyof typeof LIFTED;
export const isFlowerItem = (item: unknown): item is FlowerItem => typeof item === 'string' && Object.hasOwn(LIFTED, item);
export const itemOf = (kind: string): FlowerItem | null => (isFlowerItem(kind) ? kind : null);

/** What the ground is made of where one looks. */
export type Soil = 'turf' | 'earth' | 'snow' | 'hard';

const SECOND = 1000, MINUTE = 60 * SECOND;
export const GARDEN = {
  /** How far a hand reaches down (m), and how level the ground must be there (its normal's height). */
  reach: 3.2, level: 0.6,
  /** A tree keeps this far from what is built; once it stands, only something set right on top of it ends it (m). */
  fromWall: 1.1, under: 0.25,
  /** Room round a flower and round a bush (m). */
  flowerRoom: 0.14, bushRoom: 0.8,
  /** A berry's way to a bush that bears (ms). */
  bush: 12 * MINUTE,
  /** Rain counts as so many times its own length, told every so often (ms). */
  rain: 8, everyRain: 10 * SECOND,
  /** Loose earth over a seed settles in this time (ms). */
  settles: 8 * MINUTE,
  /** The grass is kept short this far round a planted tree until it is tall enough by itself (m). */
  weeded: 0.75, tall: 0.95,
  /** The same round a flower and a bush, for as long as they stand (m). */
  bed: 0.42, underBush: 0.7,
};

export type Refusal = 'hard' | 'steep' | 'cold' | 'hot' | 'tree' | 'young' | 'built' | 'wet' | 'burnt' | 'dark' | 'full' | 'crowded' | 'bare';
export const REFUSED: Record<Refusal, string> = {
  hard: 'Nothing takes root here. It wants grass or earth',
  steep: 'Too steep here. It wants more level ground',
  cold: 'Too cold here for this one',
  hot: 'Too hot and dry here for this one',
  tree: 'Too close to a tree. Give it a few steps of room',
  young: 'Something is growing here already',
  built: 'Too close to what stands here. One step away it has room to grow',
  wet: 'Too wet here. Go up from the water a little',
  burnt: 'Nothing grows in the ashes yet',
  dark: 'It wants to stand under the open sky',
  full: 'This land holds as many trees as it can',
  crowded: 'Something is growing here already',
  bare: 'It wants bare earth. Dig away the grass first',
};

/** What a seed says to the climate; null when it is content. */
export const climateRefuses = (seed: SeedItem, temp: number): Refusal | null => (temp < SEEDS[seed].from ? 'cold' : temp > SEEDS[seed].to ? 'hot' : null);

/** What the ground says to a seed or a root. Pines take thin soil under snow; nothing else does. */
export const soilRefuses = (soil: Soil, pine = false): Refusal | null => (soil === 'turf' || soil === 'earth' || (pine && soil === 'snow') ? null : 'hard');

/** The one rule for berries: into bare earth they are planted, anywhere else they are eaten. */
export const plantsBerries = (soil: Soil | null): boolean => soil === 'earth';

/** So much older everything that grows gets from `ms` of rain this heavy (0..1), beside the time itself. */
export const rainGives = (rain: number, ms: number): number => (rain > 0.05 ? Math.min(1, rain * 1.5) * (GARDEN.rain - 1) * ms : 0);

/** The heap of loose earth over what was planted `since` ms ago: 1 fresh .. 0 settled. */
export const heapLeft = (since: number): number => { const t = Math.min(1, Math.max(0, since / GARDEN.settles)); return 1 - t * t * (3 - 2 * t); };
