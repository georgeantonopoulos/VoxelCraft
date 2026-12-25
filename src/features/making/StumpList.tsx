import React from 'react';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { Paper, Sign } from '@ui/grove/Carved';
import { ItemPicture } from '@ui/grove/ItemPicture';
import { useCraftingStore } from '@/state/CraftingStore';
import { setAside } from '@features/crafting/craftingTransaction';
import { atHand } from './atHand';
import { MADE, MAKINGS, comesToMind, isMade, missing, type Making } from './makings';

/** On the stump: what can be made of what is in the pouch (which shows beside the hotbar). */
export const StumpList: React.FC<{ onMake: (m: Making) => void }> = ({ onMake }) => {
  useMaterialsStore();
  useInventoryStore((s) => `${s.stickCount} ${s.torchCount} ${s.shardCount} ${s.bladeCount} ${s.ropeCount}`);
  const initial = useCraftingStore((s) => s.initialAttachments), tied = useCraftingStore((s) => s.attachedItems);
  const at = atHand(setAside(initial, tied).loose), known = MAKINGS.filter((m) => comesToMind(m, at));
  if (known.length === 0) return null;
  const ready = known.filter((m) => missing(m, at).length === 0), wanting = known.filter((m) => missing(m, at).length > 0);
  return (
    <Paper plain className="work-note work-note-finds right-6 w-[312px]">
      <h2>Your finds</h2>
      {ready.map((m) => (
        <div key={m.gives}>
          <Sign className="work-note-sign" onClick={() => onMake(m)}>{m.sign}</Sign>
          <div className="flex items-center gap-2 text-[14px] leading-tight text-lichen"><ItemPicture item={m.gives} className="h-[22px] w-[22px] shrink-0" /><p>{m.does}.</p></div>
        </div>
      ))}
      {wanting.length > 0 && (
        <ul className="mt-3 space-y-1 text-[14px] leading-snug text-lichen">
          {wanting.map((m) => <li key={m.gives}><span className="text-parchment/90">{isMade(m.gives) ? MADE[m.gives].name : 'Rope'}</span>: {missing(m, at).join(', ')}{m.gives === ItemType.ROPE ? ', from long grass or bark' : ''}</li>)}
        </ul>
      )}
    </Paper>
  );
};
