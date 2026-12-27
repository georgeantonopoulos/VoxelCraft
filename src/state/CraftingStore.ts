import { create } from 'zustand';
import { ItemType } from '@/types';
import type { Laid } from '@features/making/stump';

interface CraftingState {
  isOpen: boolean;
  baseItem: ItemType | null;
  attachedItems: Record<string, ItemType>; // slotId -> itemType
  /** Attachments when the session opened (for transactional cancel). */
  initialAttachments: Record<string, ItemType>;
  editingToolId: string | null;
  /** Picked up from pack or pouch, not yet put anywhere. */
  draggedItem: Laid | null;
  /** What lies on the wood (a bare stick too). Nothing of it has left the pack: that happens when the finished thing is taken up. */
  laid: Laid[];

  openCrafting: (base: ItemType, existingToolId?: string, attachments?: Record<string, ItemType>, laid?: Laid[]) => void;
  setLaid: (laid: Laid[]) => void;
  /** The tool is gone from the stump; this lies there instead. */
  startAfresh: (laid: Laid[]) => void;
  closeCrafting: () => void;
  attach: (slotId: string, item: ItemType) => void;
  detach: (slotId: string) => void;
  clearAttachments: () => void;
  setDraggedItem: (item: Laid | null) => void;
}

export const useCraftingStore = create<CraftingState>((set) => ({
  isOpen: false,
  baseItem: null,
  attachedItems: {},
  initialAttachments: {},
  editingToolId: null,
  draggedItem: null,
  laid: [],

  openCrafting: (base, existingToolId, attachments, laid) => set({
    laid: laid ?? (attachments && Object.keys(attachments).length ? [] : [ItemType.STICK]),
    isOpen: true,
    baseItem: base,
    editingToolId: existingToolId || null,
    attachedItems: attachments ? { ...attachments } : {},
    initialAttachments: attachments ? { ...attachments } : {},
    draggedItem: null
  }),

  setLaid: (laid) => set({ laid }),
  startAfresh: (laid) => set({ baseItem: ItemType.STICK, editingToolId: null, attachedItems: {}, initialAttachments: {}, laid }),

  closeCrafting: () => set({
    laid: [],
    isOpen: false,
    baseItem: null,
    editingToolId: null,
    attachedItems: {},
    initialAttachments: {},
    draggedItem: null
  }),

  attach: (slotId, item) => set((state) => ({
    attachedItems: { ...state.attachedItems, [slotId]: item }, laid: []
  })),

  detach: (slotId) => set((state) => {
    const next = { ...state.attachedItems };
    delete next[slotId];
    // Everything taken off: a bare stick lies there again.
    return { attachedItems: next, laid: Object.keys(next).length ? [] : [ItemType.STICK] };
  }),

  clearAttachments: () => set({ attachedItems: {} }),
  setDraggedItem: (item) => set({ draggedItem: item })
}));
