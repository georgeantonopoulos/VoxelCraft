import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { ITEM_DIMENSIONS } from '@core/items/ItemGeometry';
import { liesAt, physicsItemBodies } from '@state/physicsItemBodies';
import { ItemType } from '@/types';
import { burners } from './burners';
import { FEED, Feeding } from './feeding';
import { useInventoryStore } from '@state/InventoryStore';
import { useSettingsStore } from '@state/SettingsStore';
import { playerState } from '@core/player/PlayerState';
import { tellOnce } from '@features/making/atHand';

/** Plain sticks that lie in a campfire make it flare and burn away. Never a tool, and nothing else. */
export const FireFeeding: React.FC = () => {
  const feeding = useMemo(() => new Feeding(), []), since = useRef(0);
  useFrame(({ clock }, delta) => {
    if ((since.current += delta) < 0.3) return;
    since.current = 0;
    const { items, removeItem } = usePhysicsItemStore.getState();
    const at = (type: ItemType) => items.filter((it) => it.type === type && !it.customToolData && !it.carried).map((it) => ({ id: it.id, ...pick(liesAt(it)) }));
    const fires = at(ItemType.FIRE);
    if (!fires.length) return;
    const pack = useInventoryStore.getState();
    if (pack.inventorySlots[pack.selectedSlotIndex] === ItemType.STICK && fires.some((f) => burners.hearths.has(f.id) && Math.hypot(f.x - playerState.x, f.z - playerState.z) < 3 && Math.abs(f.y - playerState.y) < 2.5)) {
      tellOnce('feed', `Look at the fire: {use} lays the stick on it, ${useSettingsStore.getState().inputMode === 'touch' ? 'Dig' : 'left click'} lights it as a torch`);
    }
    const { caught, gone } = feeding.look(fires, at(ItemType.STICK).map((s) => {
      const b = physicsItemBodies.get(s.id)?.();
      return b?.isValid() ? { ...s, along: along(b.rotation()), half: ITEM_DIMENSIONS.stick.height / 2 } : s;
    }), clock.elapsedTime);
    for (const c of caught) { burners.strike(c.fire); burners.feed(c.fire, FEED.burns - FEED.catches); }
    for (const g of gone) { burners.strike(g.fire); removeItem(g.stick); }
  });
  return null;
};
/** Where the length of a stick (its own up) points. */
const along = (q: { x: number; y: number; z: number; w: number }) => ({ x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) });
/** A body's place is an object of the physics: only its numbers. */
const pick = ({ x, y, z }: { x: number; y: number; z: number }) => ({ x, y, z });
