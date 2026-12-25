import { playerState } from '@core/player/PlayerState';
import { useInventoryStore } from '@state/InventoryStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { useWorldStore } from '@state/WorldStore';
import { ItemType } from '@/types';
import { isTorch } from '@features/making/makings';

export interface Lamp { x: number; y: number; z: number; /** In the player's hand. */ held?: boolean }

export const torchInHand = (): boolean => { const { inventorySlots, selectedSlotIndex } = useInventoryStore.getState(); return isTorch(inventorySlots[selectedSlotIndex]); };

/** Fires and torches that burn within `reach` of a place, the one in the player's hand too. */
export const lampsNear = (x: number, y: number, z: number, reach: number): Lamp[] => {
  const out: Lamp[] = [], take = (l: Lamp) => { if (Math.hypot(l.x - x, l.y - y, l.z - z) < reach) out.push(l); };
  for (const it of usePhysicsItemStore.getState().items) if (it.type === ItemType.FIRE) take({ x: it.position[0], y: it.position[1] + 0.3, z: it.position[2] });
  for (const e of useWorldStore.getState().entities.values()) if (isTorch(e.type) && e.position) take({ x: e.position.x, y: e.position.y + 0.5, z: e.position.z });
  if (torchInHand()) take({ x: playerState.x, y: playerState.y + 0.6, z: playerState.z, held: true });
  return out;
};
