import { playerState } from '@core/player/PlayerState';
import { useInventoryStore } from '@state/InventoryStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { liesAt } from '@state/physicsItemBodies';
import { useWorldStore } from '@state/WorldStore';
import { ItemType } from '@/types';
import { alight } from '@features/kiln/kiln';
import { kilns } from '@features/kiln/kilns';
import { burning } from '@features/hearth/hearth';
import { hearthsBuilt } from '@features/hearth/hearths';
import { hasFlame } from './makings';

/** Everything that burns, for all who ask: wolves and bats, glow-worms, the map. Something new that burns is added here. */
export interface Flame { x: number; y: number; z: number; /** In the player's hand. */ held?: boolean; /** The way its mouth looks, about the upright, when it has one. */ front?: number }

export const flameInHand = (): boolean => { const { inventorySlots, selectedSlotIndex } = useInventoryStore.getState(); return hasFlame(inventorySlots[selectedSlotIndex]); };

const lying = (type: ItemType) => usePhysicsItemStore.getState().items.filter((it) => it.type === type).map(liesAt);

/** Those that stay where they are made: campfires, kilns and hearths, cold ones too if `cold`. */
export const hearths = (cold = false): Flame[] => [
  ...lying(ItemType.FIRE).map(({ x, y, z }) => ({ x, y: y + 0.3, z })),
  ...kilns.all.filter((k) => cold || alight(k.state)).map(({ at, turn }) => ({ x: at.x, y: at.y + 0.5, z: at.z, front: turn })),
  ...hearthsBuilt.all.filter((h) => cold || burning(h.state)).map(({ at, turn }) => ({ x: at.x, y: at.y + 0.5, z: at.z, front: turn })),
];

export const flames = (): Flame[] => {
  const out = hearths();
  for (const e of useWorldStore.getState().entities.values()) if (hasFlame(e.type) && e.position) out.push({ x: e.position.x, y: e.position.y + (e.type === ItemType.GLASSLAMP ? 0 : 0.5), z: e.position.z });
  // A lamp whose beam was taken away burns on where it fell, rolled or drifted to.
  for (const { x, y, z } of lying(ItemType.GLASSLAMP)) out.push({ x, y, z });
  if (flameInHand()) out.push({ x: playerState.x, y: playerState.y + 0.6, z: playerState.z, held: true });
  return out;
};
