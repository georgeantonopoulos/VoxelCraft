import { COUNT_KEYS } from '@features/interaction/logic/ItemRegistry';
import { useInventoryStore } from './InventoryStore';
import { useMaterialsStore } from './MaterialsStore';

/** Everything carried, short, for the game's diary: what there is some of, and every tool as it is bound. */
export const inThePack = (): Record<string, unknown> => {
  const pack = useInventoryStore.getState(), pouch = useMaterialsStore.getState();
  return {
    pack: Object.fromEntries(COUNT_KEYS.filter((k) => pack[k] > 0).map((k) => [k.replace(/Count$/, ''), pack[k]])),
    tools: pack.customToolIds.map((id) => pack.customTools[id]?.attachments),
    pouch: Object.fromEntries(Object.entries(pouch).filter(([, n]) => typeof n === 'number' && n > 0)),
  };
};
