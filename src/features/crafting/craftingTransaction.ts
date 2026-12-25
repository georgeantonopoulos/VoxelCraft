import { ItemType } from '@/types';

/**
 * Crafting is a transaction against the inventory.
 *
 * While the crafting UI is open, attaching an item debits it from the
 * inventory and detaching refunds it, so the player sees live counts. If the
 * session is cancelled, the inventory must return exactly to its state at open
 * time; the net debit is the difference between the attachments now and the
 * attachments the session started with (non-empty when editing a tool).
 */
export type Attachments = Readonly<Record<string, ItemType>>;

const countItems = (attachments: Attachments): Map<ItemType, number> => {
  const counts = new Map<ItemType, number>();
  for (const item of Object.values(attachments)) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
};

/**
 * Items the inventory has lost (positive) or gained (negative) during the
 * session. Cancelling must add positive entries back and remove negative ones.
 */
export const netAttachmentDebit = (initial: Attachments, current: Attachments): Map<ItemType, number> => {
  const out = new Map<ItemType, number>();
  const a = countItems(initial);
  const b = countItems(current);
  for (const item of new Set([...a.keys(), ...b.keys()])) {
    const delta = (b.get(item) ?? 0) - (a.get(item) ?? 0);
    if (delta !== 0) out.set(item, delta);
  }
  return out;
};

/** Whether what sits in this slot has a binding of its own: a rope ties itself, and the middle flake of a saw is held by its neighbours'. */
export const isLashed = (slotId: string, item: ItemType): boolean => item !== ItemType.ROPE && slotId !== 'edge_2';

/** Handfuls of fibre it takes to tie on what is new: one for every binding. What was bound before stays bound. */
export const fibreToBind = (initial: Attachments, current: Attachments): number =>
  Object.entries(current).filter(([slot, item]) => initial[slot] !== item && isLashed(slot, item)).length;

/**
 * The stump is left for something else to be made: `kept` stays on the tool, `loose` goes back into the pack.
 * What was taken off stays off (put back on, the rope just untied for a ladder was missing again).
 */
export const setAside = (initial: Attachments, current: Attachments): { kept: Record<string, ItemType>; loose: ItemType[] } => {
  const kept: Record<string, ItemType> = {}, loose: ItemType[] = [];
  for (const [slot, item] of Object.entries(current)) if (initial[slot] === item) kept[slot] = item; else loose.push(item);
  // A rope alone on a stick is good for nothing, and nobody can bind one like that: the tool comes apart.
  if (Object.values(kept).every((item) => item === ItemType.ROPE)) return { kept: {}, loose: [...loose, ...Object.values(kept)] };
  return { kept, loose };
};

/** A tool that went back into the pack changed, or came apart, while nothing has been made yet: leaving the stump undoes it. */
export interface PutBack { id: string; base: ItemType; before: Attachments; after: Attachments }

/** What the pack got out of that tool, and has to give up again when it is undone. */
export const cameLoose = ({ base, before, after }: PutBack): ItemType[] => [
  ...[...netAttachmentDebit(after, before)].flatMap(([item, n]) => Array<ItemType>(Math.max(0, n)).fill(item)),
  ...(Object.keys(after).length ? [] : [base]),
];

export type FinishOutcome =
  | { kind: 'cancel' }                 // nothing to create: revert like a cancel
  | { kind: 'create'; consumeBase: ItemType }
  | { kind: 'update' }
  | { kind: 'dismantle'; refundBase: ItemType };

/** Decide what "Finish" means for the current session. */
export const resolveFinish = (
  editingToolId: string | null,
  baseItem: ItemType | null,
  current: Attachments,
  baseAvailable: number
): FinishOutcome => {
  const hasAttachments = Object.keys(current).length > 0;
  const base = baseItem ?? ItemType.STICK;
  if (editingToolId) {
    return hasAttachments ? { kind: 'update' } : { kind: 'dismantle', refundBase: base };
  }
  if (!hasAttachments || baseAvailable < 1) return { kind: 'cancel' };
  return { kind: 'create', consumeBase: base };
};
