import { create } from 'zustand';
import { ItemType, CustomTool } from '@/types';
import { MADE_ITEMS, madeKey } from '@features/making/makings';
import { COUNT_KEYS, ITEM_REGISTRY, type CountKey } from '@features/interaction/logic/ItemRegistry';

export type InventoryItemId = ItemType | string | null;

// Stackables: items that exist as counts and can appear/disappear from slots based on count.
export type StackableInventoryItemId = Exclude<InventoryItemId, 'pickaxe' | 'axe' | string | null>;
export type AnyNonNullInventoryItemId = Exclude<InventoryItemId, null>;

// Stable slot layout:
// 1: empty/none (hands)
// 2: pickaxe (if hasPickaxe)
// 3: axe (if hasAxe)
// 4: torch (if torchCount > 0)
// 5: flora (if inventoryCount > 0)
// 6: sticks (if stickCount > 0)
// 7: stones (if stoneCount > 0)
// 8: shards (if shardCount > 0)
// 9+: Custom Tools, then rope, copper blades and what is made of finds, if there are any
const FIXED_SLOT_COUNT = 8;
const PICKAXE_SLOT_INDEX = 1;
const AXE_SLOT_INDEX = 2;
const TORCH_SLOT_INDEX = 3;
const FLORA_SLOT_INDEX = 4;
const STICK_SLOT_INDEX = 5;
const STONE_SLOT_INDEX = 6;
const SHARD_SLOT_INDEX = 7;

const getDebugModeEnabled = (): boolean => {
  try {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');
  } catch {
    return false;
  }
};

const INITIAL_FLORA_COUNT = getDebugModeEnabled() ? 10 : 0;

type Counts = Record<CountKey, number>;
const countsOf = (state: Counts): Counts => Object.fromEntries(COUNT_KEYS.map((k) => [k, state[k]])) as Counts;
const EMPTY_COUNTS: Counts = { ...(Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])) as Counts), inventoryCount: INITIAL_FLORA_COUNT };

const computeSlots = (state: Counts & {
  hasPickaxe: boolean;
  hasAxe: boolean;
  customToolIds: string[];
}): InventoryItemId[] => {
  const slots: InventoryItemId[] = new Array(FIXED_SLOT_COUNT).fill(null);
  if (state.hasPickaxe) slots[PICKAXE_SLOT_INDEX] = ItemType.PICKAXE;
  if (state.hasAxe) slots[AXE_SLOT_INDEX] = ItemType.AXE;
  if (state.torchCount > 0) slots[TORCH_SLOT_INDEX] = ItemType.TORCH;
  if (state.inventoryCount > 0) slots[FLORA_SLOT_INDEX] = ItemType.FLORA;
  if (state.stickCount > 0) slots[STICK_SLOT_INDEX] = ItemType.STICK;
  if (state.stoneCount > 0) slots[STONE_SLOT_INDEX] = ItemType.STONE;
  if (state.shardCount > 0) slots[SHARD_SLOT_INDEX] = ItemType.SHARD;

  // Keep every documented hotkey stable even while its item is unavailable.
  // Custom tools always start at slot 9, so gathering cannot silently move them; rope and blades come after them.
  return [...slots, ...state.customToolIds, ...(state.ropeCount > 0 ? [ItemType.ROPE] : []), ...(state.bladeCount > 0 ? [ItemType.BLADE] : []),
    ...MADE_ITEMS.filter((i) => state[madeKey(i)] > 0)];
};

const isSlotSelectable = (index: number, item: InventoryItemId | undefined): boolean => {
  if (index === 0) return true;
  return item != null;
};

const preserveSelectedItem = (
  previousSlots: InventoryItemId[],
  previousIndex: number,
  nextSlots: InventoryItemId[]
): number => {
  const previousItem = previousSlots[previousIndex];
  if (previousItem == null) {
    // A player may preselect an empty fixed hotkey before acquiring its first item.
    return isSlotSelectable(previousIndex, nextSlots[previousIndex]) ? previousIndex : 0;
  }
  const nextIndex = nextSlots.indexOf(previousItem);
  return nextIndex >= 0 ? nextIndex : 0;
};

interface GameState extends Counts {
  luminousFloraCount: number;
  hasPickaxe: boolean;
  hasAxe: boolean;
  currentTool: ItemType.PICKAXE | ItemType.AXE;

  // Custom Tools
  customTools: Record<string, CustomTool>;
  customToolIds: string[];

  // Slots
  inventorySlots: InventoryItemId[];
  selectedSlotIndex: number;

  addItem: (item: ItemType, amount?: number) => void;
  removeItem: (item: ItemType, amount?: number) => void;
  addCustomTool: (tool: CustomTool) => void;
  updateCustomTool: (id: string, updates: Partial<CustomTool>) => void;
  removeCustomTool: (id: string) => void;
  getItemCount: (item: InventoryItemId) => number;

  addFlora: () => void;
  removeFlora: () => void;
  harvestFlora: () => void;
  setHasPickaxe: (has: boolean) => void;
  setHasAxe: (has: boolean) => void;
  setCurrentTool: (tool: ItemType.PICKAXE | ItemType.AXE) => void;

  setSelectedSlotIndex: (index: number) => void;
  /** Replace the whole inventory (a world's saved one, or empty for a new world). */
  loadInventory: (saved: SavedInventory | null) => void;
  cycleSlot: (direction: 1 | -1) => void;
}

/** The parts of the inventory that belong to a world (saved per world, restored on Continue). */
export interface SavedInventory extends Counts {
  luminousFloraCount: number;
  hasPickaxe: boolean;
  hasAxe: boolean;
  customTools: Record<string, CustomTool>;
  customToolIds: string[];
}

const EMPTY_INVENTORY: SavedInventory = {
  ...EMPTY_COUNTS,
  luminousFloraCount: 0,
  hasPickaxe: false,
  hasAxe: false,
  customTools: {},
  customToolIds: [],
};

export const useInventoryStore = create<GameState>((set, get) => ({
  ...EMPTY_COUNTS,
  luminousFloraCount: 0,
  hasPickaxe: false,
  hasAxe: false,
  currentTool: ItemType.PICKAXE,

  customTools: {},
  customToolIds: [],

  inventorySlots: computeSlots({
    ...EMPTY_COUNTS,
    hasPickaxe: false,
    hasAxe: false,
    customToolIds: []
  }),
  selectedSlotIndex: 0,

  loadInventory: (saved) => {
    const inv = { ...EMPTY_INVENTORY, ...(saved ?? {}) };
    // Drop ids whose tool data is missing (corrupt save).
    inv.customToolIds = inv.customToolIds.filter((id) => inv.customTools[id]);
    set({ ...inv, currentTool: ItemType.PICKAXE, inventorySlots: computeSlots(inv), selectedSlotIndex: 0 });
  },

  addItem: (item, amount = 1) => set((state) => {
    const amt = Math.max(0, Math.floor(amount));
    if (amt === 0) return state;

    const metadata = ITEM_REGISTRY[item];
    if (!metadata?.stateKey) return state;

    const nextCounts = countsOf(state);

    nextCounts[metadata.stateKey] += amt;

    const inventorySlots = computeSlots({ ...state, ...nextCounts });
    const selectedSlotIndex = preserveSelectedItem(state.inventorySlots, state.selectedSlotIndex, inventorySlots);
    return { ...nextCounts, inventorySlots, selectedSlotIndex };
  }),

  removeItem: (item, amount = 1) => set((state) => {
    const amt = Math.max(0, Math.floor(amount));
    if (amt === 0) return state;

    const metadata = ITEM_REGISTRY[item as ItemType];
    if (!metadata?.stateKey) return state;

    const nextCounts = countsOf(state);

    nextCounts[metadata.stateKey] = Math.max(0, nextCounts[metadata.stateKey] - amt);

    const inventorySlots = computeSlots({ ...state, ...nextCounts });

    const selectedSlotIndex = preserveSelectedItem(state.inventorySlots, state.selectedSlotIndex, inventorySlots);

    return { ...nextCounts, inventorySlots, selectedSlotIndex };
  }),

  addCustomTool: (tool: CustomTool) => set((state) => {
    const customTools = { ...state.customTools, [tool.id]: tool };
    const customToolIds = [...state.customToolIds, tool.id];
    const inventorySlots = computeSlots({ ...state, customToolIds });
    const selectedSlotIndex = inventorySlots.findIndex(s => s === tool.id);
    return { customTools, customToolIds, inventorySlots, selectedSlotIndex: selectedSlotIndex !== -1 ? selectedSlotIndex : state.selectedSlotIndex };
  }),

  updateCustomTool: (id: string, updates: Partial<CustomTool>) => set((state) => {
    if (!state.customTools[id]) return state;
    const customTools = {
      ...state.customTools,
      [id]: { ...state.customTools[id], ...updates }
    };
    return { customTools };
  }),

  removeCustomTool: (id: string) => set((state) => {
    const { [id]: _, ...customTools } = state.customTools;
    const customToolIds = state.customToolIds.filter(cid => cid !== id);
    const inventorySlots = computeSlots({ ...state, customToolIds });

    const selectedSlotIndex = preserveSelectedItem(state.inventorySlots, state.selectedSlotIndex, inventorySlots);

    return { customTools, customToolIds, inventorySlots, selectedSlotIndex };
  }),

  getItemCount: (item: InventoryItemId) => {
    if (!item) return 0;
    const state = get();
    if (typeof item === 'string' && state.customTools[item]) return 1;

    const key = ITEM_REGISTRY[item as ItemType]?.stateKey;
    return key ? state[key] : 0;
  },

  // Legacy flora actions route through the canonical mutation path so slots stay synchronized.
  addFlora: () => get().addItem(ItemType.FLORA, 1),
  removeFlora: () => get().removeItem(ItemType.FLORA, 1),
  harvestFlora: () => get().addItem(ItemType.FLORA, 1),

  setHasPickaxe: (has: boolean) => set((state) => {
    const inventorySlots = computeSlots({ ...state, hasPickaxe: has });
    const selectedSlotIndex = preserveSelectedItem(state.inventorySlots, state.selectedSlotIndex, inventorySlots);
    return { hasPickaxe: has, inventorySlots, selectedSlotIndex };
  }),

  setHasAxe: (has: boolean) => set((state) => {
    const nextTool = !has && state.currentTool === ItemType.AXE ? ItemType.PICKAXE : state.currentTool;
    const inventorySlots = computeSlots({ ...state, hasAxe: has });
    const selectedSlotIndex = preserveSelectedItem(state.inventorySlots, state.selectedSlotIndex, inventorySlots);
    return { hasAxe: has, currentTool: nextTool, inventorySlots, selectedSlotIndex };
  }),

  setCurrentTool: (tool) => set({ currentTool: tool }),

  setSelectedSlotIndex: (index) => set((state) => {
    const total = state.inventorySlots.length;
    const nextIndex = ((index % total) + total) % total;
    const selectedItem = state.inventorySlots[nextIndex];

    const nextTool: GameState['currentTool'] =
      selectedItem === ItemType.AXE && state.hasAxe ? ItemType.AXE : ItemType.PICKAXE;

    return { selectedSlotIndex: nextIndex, currentTool: nextTool };
  }),

  cycleSlot: (direction) => set((state) => {
    const total = state.inventorySlots.length;
    let nextIndex = state.selectedSlotIndex;
    for (let i = 0; i < total; i++) {
      nextIndex = (nextIndex + direction + total) % total;
      if (isSlotSelectable(nextIndex, state.inventorySlots[nextIndex])) break;
    }
    const selectedItem = state.inventorySlots[nextIndex];
    const nextTool: GameState['currentTool'] =
      selectedItem === ItemType.AXE && state.hasAxe ? ItemType.AXE : ItemType.PICKAXE;
    return { selectedSlotIndex: nextIndex, currentTool: nextTool };
  }),
}));

if (typeof window !== 'undefined') {
  (window as unknown as { __inventoryStore?: typeof useInventoryStore }).__inventoryStore = useInventoryStore;
}
