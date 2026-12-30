import { ItemType } from '@/types';
import { ROPE } from '@features/rope/rope';
import type { MaterialId } from '@/state/MaterialsStore';

/**
 * Small things the living world leaves lying about, and what comes of them on
 * the stump. This is the one table of both:
 *
 * - A new find is an entry in `FORAGE` (its name, what is said when it is first
 *   taken up), a rule for where it lies (`forage.ts`) and a shape (`forageShapes.ts`).
 * - A new combination is an entry in `MAKINGS`. If what comes of it is new too, it
 *   needs a name in `ItemType`, an entry in `MADE`, a mesh in `MADE_MESHES`
 *   and a picture; the pack, the save, the weight, the water, the hold, the stump,
 *   the sketchbook and the warm-up follow from here.
 *
 * `makings.test.ts` fails when an entry is left unwired.
 */

/** Finds go into the pouch (`MaterialsStore`), never into the hand. */
export const FORAGE = {
  resin: { name: 'Resin', color: '#c98a2e', first: 'Resin: the pine closes its wound with it. It burns even when wet' },
  feather: { name: 'Feather', color: '#b9ab95', first: 'A feather, dropped from the branches where birds sit' },
  shell: { name: 'Shell', color: '#9fb3b8', first: 'A mussel shell, left by the water. It rings when it knocks on another' },
  antler: { name: 'Antler', color: '#c7ab82', first: 'A stag has shed this antler. It is hard enough to carve' },
  mushroom: { name: 'Mushroom', color: '#a86a3a', first: 'A penny bun, from the foot of a tree. Good, once it has seen a fire' },
  tinstone: { name: 'Tinstone', color: '#3a3331', first: 'Tinstone, black and far too heavy for its size. In a kiln it turns copper into bronze' },
} as const satisfies Record<string, { name: string; color: string; first: string }>;
export type ForageKind = keyof typeof FORAGE;
export const FORAGE_KINDS = Object.keys(FORAGE) as ForageKind[];

/** How a made thing is used: set on the ground, hung from something, burnt like a torch, let down from an edge, or used in the hand (blown, dug with, poured out, eaten, fished with, planted), or tied to a stick. */
export type MadeUse = 'stand' | 'hang' | 'burn' | 'blow' | 'dig' | 'let' | 'pour' | 'eat' | 'fish' | 'plant' | 'tie' | 'look';

interface Made {
  name: string;
  color: string;
  use: MadeUse;
  /** Held the way this is held (HeldItemPoses). */
  heldLike: ItemType.STICK | ItemType.STONE | ItemType.SHARD;
  /** 0 (a leaf) .. 1 (as much as one hand takes). */
  weight: number;
  /** Weight for the same room taken up, against water (1). */
  water: number;
  /** Half its size when it lies about (metres). */
  body: [number, number, number];
  /** Hangs, but may also be set down. */
  stands?: boolean;
  /** Lies against the wall it hangs on, instead of from a peg. */
  flat?: boolean;
  /** Share of a full stomach, and whether it warms from within. */
  feeds?: number;
  hot?: boolean;
  /** It grows and is not made: what is said when it is first taken up. */
  found?: string;
  /** It is cut on the workbench, not laid together on the stump: what is said once it is in the hand. */
  sawn?: string;
}

/** What can be made that is carried by number. */
export const MADE = {
  [ItemType.BLADE]: { name: 'Copper blade', color: '#c9764a', use: 'tie', heldLike: ItemType.SHARD, weight: 0.45, water: 8.9, body: [0.045, 0.1, 0.008] },
  [ItemType.BRONZE]: { name: 'Bronze blade', color: '#c79a4e', use: 'tie', heldLike: ItemType.SHARD, weight: 0.45, water: 8.8, body: [0.05, 0.1, 0.01] },
  [ItemType.PITCH]: { name: 'Pitch torch', color: '#ffcf8f', use: 'burn', heldLike: ItemType.STICK, weight: 0.4, water: 0.6, body: [0.05, 0.3, 0.05] },
  [ItemType.MARKER]: { name: 'Way marker', color: '#c9b79a', use: 'stand', heldLike: ItemType.STICK, weight: 0.35, water: 0.6, body: [0.05, 0.45, 0.05] },
  [ItemType.CHIME]: { name: 'Shell chime', color: '#a9bcc0', use: 'hang', heldLike: ItemType.STONE, weight: 0.3, water: 0.9, body: [0.13, 0.12, 0.05] },
  [ItemType.WHISTLE]: { name: 'Antler whistle', color: '#d0b48b', use: 'blow', heldLike: ItemType.SHARD, weight: 0.15, water: 0.95, body: [0.02, 0.06, 0.02] },
  [ItemType.LANTERN]: { name: 'Firefly cage', color: '#cfe07a', use: 'hang', heldLike: ItemType.STONE, weight: 0.3, water: 0.5, body: [0.1, 0.13, 0.1], stands: true },
  [ItemType.SHOVEL]: { name: 'Shovel', color: '#b08d5f', use: 'dig', heldLike: ItemType.STICK, weight: 0.6, water: 0.6, body: [0.09, 0.47, 0.03] },
  [ItemType.LADDER]: { name: 'Rope ladder', color: '#b59a6c', use: 'let', heldLike: ItemType.STONE, weight: 0.85, water: 0.7, body: [0.2, 0.09, 0.09] },
  [ItemType.BAG]: { name: 'Woven bag', color: '#b59a6c', use: 'pour', heldLike: ItemType.STONE, weight: 0.5, water: 0.8, body: [0.11, 0.13, 0.1] },
  [ItemType.GLASSLAMP]: { name: 'Glass lamp', color: '#ffd79a', use: 'hang', heldLike: ItemType.STONE, weight: 0.4, water: 0.8, body: [0.07, 0.11, 0.07], stands: true },
  [ItemType.HANGING]: { name: 'Knotted hanging', color: '#c9b288', use: 'hang', heldLike: ItemType.STONE, weight: 0.3, water: 0.8, body: [0.2, 0.1, 0.05], flat: true },
  [ItemType.ANTLERS]: { name: 'Antlers', color: '#c7ab82', use: 'hang', heldLike: ItemType.STONE, weight: 0.6, water: 1.3, body: [0.2, 0.18, 0.07], flat: true },
  [ItemType.NESTBOX]: { name: 'Nest box', color: '#a98a62', use: 'hang', heldLike: ItemType.STONE, weight: 0.5, water: 0.6, body: [0.09, 0.14, 0.09], flat: true, sawn: '{use} hangs it on a trunk or a wall, higher than a fox can reach. Then keep a few steps away' },
  [ItemType.SUNCATCHER]: { name: 'Sun-catcher', color: '#b9a2e0', use: 'hang', heldLike: ItemType.STONE, weight: 0.3, water: 2.2, body: [0.13, 0.12, 0.05] },
  [ItemType.SPYGLASS]: { name: 'Spyglass', color: '#c79a4e', use: 'look', heldLike: ItemType.STONE, weight: 0.4, water: 3, body: [0.026, 0.11, 0.026] },
  [ItemType.BELL]: { name: 'Copper bell', color: '#c9764a', use: 'hang', heldLike: ItemType.STONE, weight: 0.5, water: 3, body: [0.06, 0.08, 0.045] },
  [ItemType.BERRIES]: { name: 'Blackberries', color: '#4a2a4c', use: 'eat', heldLike: ItemType.STONE, weight: 0.15, water: 0.95, body: [0.05, 0.03, 0.05], feeds: 0.2, found: 'A handful of blackberries. {use} eats them, or plants a bush where the earth is bare' },
  [ItemType.SKEWER]: { name: 'Mushroom skewer', color: '#b9803f', use: 'eat', heldLike: ItemType.STICK, weight: 0.25, water: 0.7, body: [0.05, 0.28, 0.05], feeds: 0.45, hot: true },
  [ItemType.ROAST]: { name: 'Roast fish', color: '#c08a4a', use: 'eat', heldLike: ItemType.STICK, weight: 0.35, water: 0.9, body: [0.05, 0.3, 0.05], feeds: 0.7, hot: true },
  [ItemType.ROD]: { name: 'Fishing rod', color: '#b59a6c', use: 'fish', heldLike: ItemType.STICK, weight: 0.4, water: 0.6, body: [0.04, 0.6, 0.04] },
  [ItemType.CONCH]: { name: 'Great shell', color: '#d9a877', use: 'blow', heldLike: ItemType.STONE, weight: 0.4, water: 0.97, body: [0.08, 0.16, 0.08], found: 'A great sea shell, worn open at the tip. {use} blows it. It carries far, on a clear night' },
  // What grows where it is put (features/garden).
  [ItemType.ACORN]: { name: 'Acorn', color: '#8a5a2a', use: 'plant', heldLike: ItemType.STONE, weight: 0.05, water: 0.95, body: [0.05, 0.015, 0.03], found: 'An acorn. {use} on grass or earth presses it in, and an oak grows' },
  [ItemType.CONE]: { name: 'Pine cone', color: '#8a6238', use: 'plant', heldLike: ItemType.STONE, weight: 0.08, water: 0.6, body: [0.035, 0.024, 0.026], found: 'A pine cone, open, with its seeds. {use} on the ground presses one in, and a pine grows' },
  [ItemType.POD]: { name: 'Acacia pod', color: '#7a4a28', use: 'plant', heldLike: ItemType.STONE, weight: 0.05, water: 0.7, body: [0.06, 0.012, 0.03], found: 'An acacia pod, dry and rattling. {use} on grass or earth presses it in, and an acacia grows' },
  [ItemType.GUMNUT]: { name: 'Gum nut', color: '#7d6a58', use: 'plant', heldLike: ItemType.STONE, weight: 0.05, water: 0.8, body: [0.045, 0.015, 0.035], found: 'A gum nut, from the trees by the river. {use} on grass or earth presses it in, and a gum grows' },
  [ItemType.DAISY]: { name: 'Daisy', color: '#f0efe6', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A daisy, with its root. {use} on grass or earth sets it there' },
  [ItemType.BUTTERCUP]: { name: 'Buttercup', color: '#eac22a', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A buttercup, with its root. {use} on grass or earth sets it there' },
  [ItemType.POPPY]: { name: 'Poppy', color: '#c8281e', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A poppy, with its root. {use} on grass or earth sets it there' },
  [ItemType.CORNFLOWER]: { name: 'Cornflower', color: '#4f68d8', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A cornflower, with its root. {use} on grass or earth sets it there' },
  [ItemType.KNAPWEED]: { name: 'Knapweed', color: '#b560a8', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A knapweed, with its root. {use} on grass or earth sets it there' },
  [ItemType.BLUEBELL]: { name: 'Bluebell', color: '#6f74d2', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A bluebell, with its root. {use} on grass or earth sets it there' },
  [ItemType.ANEMONE]: { name: 'Wood anemone', color: '#eceae4', use: 'plant', heldLike: ItemType.STONE, weight: 0.1, water: 0.9, body: [0.05, 0.12, 0.05], found: 'A wood anemone, with its root. {use} on grass or earth sets it there' },
} as const satisfies Partial<Record<ItemType, Made>>;
export type MadeItem = keyof typeof MADE;
export const MADE_ITEMS = Object.keys(MADE) as MadeItem[];
/** What hangs, hangs from a point this far above its middle; from a wall, this far out. The cage stands this far below it (metres). */
export const HOOK = 0.2, WALL_ROOM = 0.17, FLAT_ROOM = 0.04, CAGE_FOOT = 0.108;
export const isMade = (item: unknown): item is MadeItem => typeof item === 'string' && Object.hasOwn(MADE, item);

/** What it is to the stomach; null when it is nothing to eat. */
export const foodOf = (item: unknown): { feeds: number; hot: boolean } | null => {
  const m: Made | null = isMade(item) ? MADE[item] : null;
  return m?.feeds ? { feeds: m.feeds, hot: !!m.hot } : null;
};
/** What is said of a thing that grows, when it is first taken up. */
export const foundLine = (item: MadeItem): string | undefined => (MADE[item] as Made).found;

export const sawnLine = (item: MadeItem): string | undefined => (MADE[item] as Made).sawn;

/** Those that stand or hang in the world once used; each is an entity of the `WorldStore`, saved with the torches. */
type SetUse = 'stand' | 'hang' | 'burn';
export type SetItem = { [K in MadeItem]: (typeof MADE)[K]['use'] extends SetUse ? K : never }[MadeItem];
export const isSet = (item: unknown): item is SetItem => isMade(item) && ['stand', 'hang', 'burn'].includes(MADE[item].use);

/** Their numbers in the pack: `pitchCount`, `markerCount` ... */
export type MadeKey = `${MadeItem}Count`;
export const madeKey = <T extends MadeItem>(item: T): `${T}Count` => `${item}Count`;

/** Both light the way and keep wolves off. */
export const isTorch = (item: unknown): boolean => item === ItemType.TORCH || item === ItemType.PITCH;
/** What a glass lamp sheds, hung up, lying or carried. */
export const LAMP_LIGHT = { color: '#ffb867', intensity: 1.15, distance: 13, decay: 1.6 } as const;
/** Has a flame of its own, in the hand and where it is set. */
export const hasFlame = (item: unknown): boolean => isTorch(item) || item === ItemType.GLASSLAMP;

export interface Making {
  /** Into the pack, or into the pouch. */
  gives: ItemType | MaterialId;
  /** From the pouch. */
  of: Partial<Record<MaterialId, number>>;
  /** From the pack. */
  from?: readonly { item: ItemType; n: number }[];
  /** A cutting edge has to be at hand; it is kept. */
  carved?: boolean;
  /** Of hot copper: a stone to beat it with, which is kept, and a fire burning close by. */
  beaten?: boolean;
  /** Over a fire burning close by. */
  cooked?: boolean;
  /** Why one would want it. */
  does: string;
  /** Said once it is in the hand. `{use}` is the right click, or the touch button. */
  next?: string;
}

export const MAKINGS: readonly Making[] = [
  { gives: ItemType.ROPE, of: { fibre: ROPE.fibre }, does: 'With a flint, it climbs cliffs' },
  { gives: ItemType.SHOVEL, of: { fibre: 2 }, from: [{ item: ItemType.STICK, n: 2 }], carved: true,
    does: 'Digs earth, sand and snow twice as fast as a pickaxe', next: 'It digs earth, sand and snow. Rock needs a pickaxe. {use} puts earth back' },
  { gives: ItemType.LADDER, of: { fibre: 2 }, from: [{ item: ItemType.ROPE, n: 2 }, { item: ItemType.STICK, n: 4 }],
    does: 'Hangs from an edge, to walk up and down', next: 'Stand at an edge and look over it. {use} lets the ladder down' },
  { gives: ItemType.BAG, of: { fibre: 4 },
    does: 'Keeps the sand and earth you dig', next: 'Sand and earth you dig now go into it. {use} pours them out again' },
  { gives: ItemType.GLASSLAMP, of: { glass: 2, resin: 2, fibre: 1 },
    does: 'Lights a room, in any weather', next: '{use} hangs the lamp from a beam or a wall, or sets it down' },
  { gives: ItemType.LANTERN, of: { fibre: 3 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'Fireflies light it by night', next: '{use} hangs the cage from a beam or a trunk, or sets it down' },
  { gives: ItemType.PITCH, of: { resin: 2 }, from: [{ item: ItemType.TORCH, n: 1 }],
    does: 'Rain does not put it out', next: 'This torch burns on in the rain. {use} sets it in the ground or on a wall' },
  { gives: ItemType.MARKER, of: { feather: 3, fibre: 1 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'The compass leads back to it', next: '{use} plants it. The compass will show the way back to it' },
  { gives: ItemType.CHIME, of: { shell: 4, fibre: 1 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'It sounds with the wind, and louder before rain', next: '{use} hangs it from a beam, a wall or a trunk' },
  { gives: ItemType.SUNCATCHER, of: { crystal: 3, fibre: 1 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'Throws coloured light about when the sun is on it', next: '{use} hangs it where the sun comes in: under the eaves, or beside a window' },
  { gives: ItemType.HANGING, of: { fibre: 5, feather: 3, shell: 2 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'Makes a bare wall a home', next: '{use} hangs it on a wall, or from a beam' },
  { gives: ItemType.ANTLERS, of: { antler: 2, fibre: 1 }, from: [{ item: ItemType.STICK, n: 1 }],
    does: 'For the wall over the door or the bed', next: '{use} hangs them on a wall' },
  { gives: ItemType.WHISTLE, of: { antler: 1 }, carved: true,
    does: 'Animals answer, or come near', next: '{use} blows it. Then stand still and wait' },
  { gives: 'hinges', of: { copper: 2 }, beaten: true,
    does: 'A door hangs on them', next: 'The hinges are in your pouch. A long log on the bench makes the door' },
  { gives: ItemType.BLADE, of: { copper: 3 }, beaten: true,
    does: 'Cuts twice as well as a flint', next: 'Tie it to a stick where a flint would go: trees fall in half the blows' },
  { gives: ItemType.BRONZE, of: { bronze: 1 }, beaten: true,
    does: 'The hardest edge. It opens crystal rock', next: 'Tie it to a stick where a flint would go. A pick with bronze opens rock that rings hollow' },
  { gives: ItemType.SPYGLASS, of: { bronze: 1, crystal: 2 }, beaten: true,
    does: 'Brings far things near, and shy animals stay', next: '{use} puts it to your eye, and takes it down again. What you see through it counts for your field notes' },
  { gives: ItemType.BELL, of: { copper: 4 }, beaten: true,
    does: 'Keeps wolves away, and may call a rootling', next: '{use} hangs it from a beam, a wall or a trunk. Once more rings it' },
  { gives: ItemType.ROD, of: { feather: 1 }, from: [{ item: ItemType.STICK, n: 1 }, { item: ItemType.ROPE, n: 1 }],
    does: 'Brings fish out of river and sea', next: '{use} throws the line into deep water. When the feather goes under, pull with the same button' },
  { gives: ItemType.SKEWER, of: { mushroom: 2 }, from: [{ item: ItemType.STICK, n: 1 }], cooked: true,
    does: 'A hot meal: it fills and warms', next: '{use} eats it' },
  { gives: ItemType.ROAST, of: { fish: 1 }, from: [{ item: ItemType.STICK, n: 1 }], cooked: true,
    does: 'Nothing fills like it, and it warms', next: '{use} eats it' },
];

/** What is in the pouch and the pack, as far as making goes. */
export interface AtHand { pouch: (id: MaterialId) => number; pack: (item: ItemType) => number; edge: boolean; /** One burns close by. */ fire: boolean }

const PLURAL: Partial<Record<MaterialId, string>> = { fibre: 'fibre', resin: 'resin', feather: 'feathers', shell: 'shells', antler: 'antlers', copper: 'copper', hinges: 'hinges', sand: 'sand', earth: 'earth', glass: 'glass', crystal: 'crystals', fish: 'fish', mushroom: 'mushrooms', tinstone: 'tinstones', bronze: 'bronze' };
export const amountOf = (id: MaterialId, n: number): string => `${n} ${n === 1 ? id : PLURAL[id] ?? id}`;

/** "a stick", "2 ropes". */
export const someOf = (item: ItemType, n: number): string => (n === 1 ? `a ${item}` : `${n} ${item}s`);

/** "a rope", "an antler whistle". */
export const oneOf = (name: string): string => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;

/** What is still missing, in words; empty when it can be made now. */
export const missing = (m: Making, at: AtHand): string[] => {
  const out: string[] = [];
  for (const [id, n] of Object.entries(m.of) as [MaterialId, number][]) if (at.pouch(id) < n) out.push(`${amountOf(id, n - at.pouch(id))} more`);
  for (const { item, n } of m.from ?? []) {
    const have = at.pack(item), lack = n - have;
    if (lack > 0) out.push(have > 0 ? `${lack} more ${item}${lack > 1 ? 's' : ''}` : someOf(item, n));
  }
  if (m.carved && !at.edge) out.push('a flint to carve with');
  if (m.beaten && !at.pack(ItemType.STONE)) out.push('a stone to beat it with');
  if ((m.beaten || m.cooked) && !at.fire) out.push('a burning fire beside you');
  return out;
};
