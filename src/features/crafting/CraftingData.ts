import { ItemType } from '@/types';

export interface AttachmentSlot {
  id: string;
  position: [number, number, number];
  rotation: [number, number, number];
  allowedItems: ItemType[];
  /** Size of what is bound here, relative to a head slot (saw teeth are small). */
  scale?: number;
}

export interface CraftingRecipe {
  result: ItemType;
  ingredients: string[];
}

/**
 * What cuts, from the softest to the hardest: what a tool is called after, and what one of them bound to a stick adds to a
 * blow into the ground, into wood and on stone. A new edge is an entry here and one in `MADE` (making/makings.ts).
 */
export const EDGES = {
  [ItemType.SHARD]: { of: 'Flint', dig: 0.5, wood: 2, stone: 1.5 },
  [ItemType.BLADE]: { of: 'Copper', dig: 1.1, wood: 4.5, stone: 3 },
  [ItemType.BRONZE]: { of: 'Bronze', dig: 1.6, wood: 7, stone: 4.5 },
} as const satisfies Partial<Record<ItemType, { of: string; dig: number; wood: number; stone: number }>>;
export type EdgeItem = keyof typeof EDGES;
export const EDGE_ITEMS = Object.keys(EDGES) as EdgeItem[];
export const isEdge = (item: unknown): item is EdgeItem => typeof item === 'string' && Object.hasOwn(EDGES, item);
/** The hardest edge among the parts of a tool. */
export const hardest = (parts: readonly unknown[]): EdgeItem | null => [...EDGE_ITEMS].reverse().find((e) => parts.includes(e)) ?? null;

const HEADS = [...EDGE_ITEMS, ItemType.STONE, ItemType.STICK, ItemType.FLORA];

export const STICK_SLOTS: AttachmentSlot[] = [
  // Left Side (for Pickaxe/Axe)
  {
    id: 'side_left',
    position: [-0.12, 0.35, 0],
    rotation: [0, 0, Math.PI / 3],
    allowedItems: HEADS
  },
  // Right Side (for Pickaxe)
  {
    id: 'side_right',
    position: [0.12, 0.35, 0],
    rotation: [0, 0, -Math.PI / 3],
    allowedItems: HEADS
  },
  // Top Tip (for Spear/Axe)
  {
    id: 'tip_center',
    position: [0, 0.5, 0],
    rotation: [0, 0, 0],
    allowedItems: HEADS
  },
  // Saw edge: three small flakes set point-out along one side of the shaft, like teeth.
  { id: 'edge_1', position: [-0.07, 0.15, 0], rotation: [0, 0, 1.22], allowedItems: [ItemType.SHARD], scale: 0.55 },
  { id: 'edge_2', position: [-0.07, 0.01, 0], rotation: [0, 0, 1.22], allowedItems: [ItemType.SHARD], scale: 0.55 },
  { id: 'edge_3', position: [-0.07, -0.13, 0], rotation: [0, 0, 1.22], allowedItems: [ItemType.SHARD], scale: 0.55 },
  // The foot of the shaft: a rope is tied here.
  { id: 'tail', position: [0, -0.42, 0], rotation: [0, 0, 0], allowedItems: [ItemType.ROPE] },
];

/** How a thing sits in its slot: on a stick with a rope the side flints are bound pointing back, to hook with. */
export const slotTurn = (slot: AttachmentSlot, attachments: Readonly<Record<string, ItemType>>): [number, number, number] =>
  attachments.tail === ItemType.ROPE && isEdge(attachments[slot.id]) && slot.id.startsWith('side_')
    ? [0, 0, Math.sign(slot.rotation[2]) * 2.25] : slot.rotation;

export const SAW_EDGE_SLOTS = ['edge_1', 'edge_2', 'edge_3'] as const;

export const RECIPES: CraftingRecipe[] = [
  {
    result: ItemType.PICKAXE,
    ingredients: ['side_left', 'side_right'] // T-Shape
  },
  {
    result: ItemType.AXE,
    ingredients: ['side_left', 'tip_center'] // L-Shape
  }
];
