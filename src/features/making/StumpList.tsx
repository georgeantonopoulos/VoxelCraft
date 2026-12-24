import React from 'react';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore, type MaterialId } from '@/state/MaterialsStore';
import { Sign } from '@ui/grove/Carved';
import { atHand } from './atHand';
import { FORAGE, MADE, MAKINGS, comesToMind, isMade, missing, type ForageKind, type Making } from './makings';

const COLOURS: Partial<Record<MaterialId, string>> = { fibre: '#7d5f2e' };
const swatch = (id: MaterialId): string => (id in FORAGE ? FORAGE[id as ForageKind].color : COLOURS[id] ?? '#7d5f2e');
/** Pouch names on the paper, in the order they are found. */
const LISTED: [MaterialId, string][] = [['fibre', 'Fibre'], ...Object.entries(FORAGE).map(([k, f]): [MaterialId, string] => [k as ForageKind, f.name])];

/** On the stump: what is in the pouch, and what can be made of it. */
export const StumpList: React.FC<{ onMake: (m: Making) => void }> = ({ onMake }) => {
  const pouch = useMaterialsStore();
  useInventoryStore((s) => `${s.stickCount} ${s.torchCount} ${s.shardCount} ${s.bladeCount}`);
  const at = atHand(), known = MAKINGS.filter((m) => comesToMind(m, at));
  if (known.length === 0) return null;
  const ready = known.filter((m) => missing(m, at).length === 0), wanting = known.filter((m) => missing(m, at).length > 0);
  return (
    <div className="mt-3 border-t border-lichen/15 pt-3 text-[16px]">
      <div className="flex flex-wrap gap-x-4">
        {LISTED.filter(([id]) => pouch[id] > 0).map(([id, name]) => (
          <span key={id} className="flex items-baseline gap-2">
            <span className="h-2 w-2 translate-y-[-1px] rounded-[0_70%]" style={{ background: swatch(id) }} />
            <span className="text-parchment/90">{name}</span>
            <span className="grove-num text-lichen/75">{pouch[id]}</span>
          </span>
        ))}
      </div>
      {ready.map((m) => (
        <div key={m.gives}>
          <Sign className="work-note-sign" onClick={() => onMake(m)}>{m.sign}</Sign>
          <p className="mt-0.5 text-[14px] leading-snug text-lichen">{m.does}.</p>
        </div>
      ))}
      {wanting.length > 0 && (
        <ul className="mt-2 space-y-1 text-[14px] leading-snug text-lichen">
          {wanting.map((m) => <li key={m.gives}><span className="text-parchment/90">{isMade(m.gives) ? MADE[m.gives].name : 'Rope'}</span>: {missing(m, at).join(', ')}{m.gives === ItemType.ROPE ? ', from long grass or bark' : ''}</li>)}
        </ul>
      )}
    </div>
  );
};
