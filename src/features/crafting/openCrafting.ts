import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { MATERIAL_IDS, useMaterialsStore } from '@/state/MaterialsStore';
import { tellInTurn } from '@features/grove/FieldNotes';
import { towards, type Laid } from '@features/making/stump';
import { isEdge } from './CraftingData';

/** Is there anything to work with: a stick, a tool, or something others can be made of? */
export const canCraft = (): boolean => {
  const inv = useInventoryStore.getState(), pouch = useMaterialsStore.getState();
  return inv.stickCount > 0 || inv.customToolIds.length > 0 || inv.ropeCount > 0 || MATERIAL_IDS.some((id) => id !== 'mined' && pouch[id] > 0 && towards([id]).length > 0);
};

/** Opens the stump (key C, or the touch Craft button). A stick, a tool or a rope in the hand lies on it already. */
export const openStump = (): boolean => {
  const inv = useInventoryStore.getState(), item = inv.inventorySlots[inv.selectedSlotIndex], crafting = useCraftingStore.getState();
  if (crafting.isOpen) return false;
  if (!canCraft()) {
    tellInTurn('Nothing to work with yet. Pick up a stick, or cut fibre from long grass with a flint');
    return false;
  }
  document.exitPointerLock?.();
  const tool = item ? inv.customTools[item] : undefined;
  if (tool) crafting.openCrafting(tool.baseType, tool.id, { ...tool.attachments });
  else if (item === ItemType.STICK) crafting.openCrafting(ItemType.STICK);
  else crafting.openCrafting(ItemType.STICK, undefined, undefined, item && !isEdge(item) && towards([item as Laid]).length ? [item as Laid] : []);
  return true;
};
