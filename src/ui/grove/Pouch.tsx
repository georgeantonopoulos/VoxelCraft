import React from 'react';
import { MATERIAL_IDS, useMaterialsStore, type MaterialId } from '@/state/MaterialsStore';
import { FORAGE_KINDS, type ForageKind } from '@features/making/makings';
import { useCraftingStore } from '@/state/CraftingStore';
import { fits } from '@features/making/stump';
import { MADE_PICTURES } from './ItemPicture';
import copper from '@assets/items/copper.webp';
import hinges from '@assets/items/hinges.webp';
import fibre from '@assets/items/fibre.webp';
import sand from '@assets/items/sand.webp';
import earth from '@assets/items/earth.webp';
import glass from '@assets/items/glass.webp';
import bronze from '@assets/items/bronze.webp';
import crystal from '@assets/items/crystal.webp';
import fish from '@assets/items/fish.webp';

type Kept = Exclude<MaterialId, 'mined'>;

const finds = Object.fromEntries(FORAGE_KINDS.map((k) => [k, MADE_PICTURES[k]])) as Record<ForageKind, string>;
/** Everything in the pouch has a picture; a new name in it does not compile without one. */
export const POUCH_PICTURES: Record<Kept, string> = { copper, hinges, fibre, sand, earth, glass, bronze, crystal, fish, ...finds };
/** `mined` is a tally, not a thing. */
const KEPT = MATERIAL_IDS.filter((id): id is Kept => id !== 'mined');

/** What is in the pouch, small beside the hotbar: only what is there, copper and hinges first. */
export const Pouch: React.FC<{ awake: boolean }> = ({ awake }) => {
  useMaterialsStore((s) => KEPT.map((id) => s[id]).join()); // drawn again when a count changes
  const working = useCraftingStore((s) => s.isOpen), laid = useCraftingStore((s) => s.laid), attached = useCraftingStore((s) => s.attachedItems), inHand = useCraftingStore((s) => s.draggedItem);
  const pick = useCraftingStore((s) => s.setDraggedItem);
  const m = useMaterialsStore.getState(), held = KEPT.filter((id) => m[id] > 0);
  if (!held.length) return null;
  return (
    <div className="grove-pouch" data-awake={awake} data-testid="pouch">
      {held.map((id) => (
        // The count in the key: a change is a new element, and that one lights up for a moment.
        <div key={`${id}${m[id]}`} className="grove-pouch-thing" data-thing={id} data-held={inHand === id} data-fits={working ? fits(id, laid, attached) : undefined}
          draggable={working} onDragStart={() => { if (working) pick(id); }} onDragEnd={() => pick(null)} onClick={() => { if (working) pick(inHand === id ? null : id); }}>
          <img src={POUCH_PICTURES[id]} alt="" draggable={false} />
          <span className="grove-num">{m[id]}</span>
        </div>
      ))}
    </div>
  );
};
