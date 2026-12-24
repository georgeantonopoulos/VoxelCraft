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

/** What cuts: a flint, or a blade of copper. */
export const isEdge = (item: unknown): boolean => item === ItemType.SHARD || item === ItemType.BLADE;

const HEADS = [ItemType.SHARD, ItemType.BLADE, ItemType.STONE, ItemType.STICK, ItemType.FLORA];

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
