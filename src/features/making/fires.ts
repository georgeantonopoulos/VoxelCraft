import { playerState } from '@core/player/PlayerState';
import { useInventoryStore } from '@state/InventoryStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { useWorldStore } from '@state/WorldStore';
import { ItemType } from '@/types';
import { alight } from '@features/kiln/kiln';
import { kilns } from '@features/kiln/kilns';
import { hasFlame } from './makings';

/** Everything that burns, for all who ask: wolves and bats, glow-worms, the map. Something new that burns is added here. */
export interface Flame { x: number; y: number; z: number; /** In the player's hand. */ held?: boolean }

export const flameInHand = (): boolean => { const { inventorySlots, selectedSlotIndex } = useInventoryStore.getState(); return hasFlame(inventorySlots[selectedSlotIndex]); };

const lying = (type: ItemType) => usePhysicsItemStore.getState().items.filter((it) => it.type === type);

/** Those that stay where they are made: campfires and kilns, cold ones too if `cold`. */
export const hearths = (cold = false): Flame[] => [
  ...lying(ItemType.FIRE).map((it) => ({ x: it.position[0], y: it.position[1] + 0.3, z: it.position[2] })),
  ...kilns.all.filter((k) => cold || alight(k.state)).map(({ at }) => ({ x: at.x, y: at.y + 0.5, z: at.z })),
];

export const flames = (): Flame[] => {
  const out = hearths();
  for (const e of useWorldStore.getState().entities.values()) if (hasFlame(e.type) && e.position) out.push({ x: e.position.x, y: e.position.y + (e.type === ItemType.GLASSLAMP ? 0 : 0.5), z: e.position.z });
  // A lamp whose beam was taken away burns on where it fell.
  for (const it of lying(ItemType.GLASSLAMP)) out.push({ x: it.position[0], y: it.position[1], z: it.position[2] });
  if (flameInHand()) out.push({ x: playerState.x, y: playerState.y + 0.6, z: playerState.z, held: true });
  return out;
};
