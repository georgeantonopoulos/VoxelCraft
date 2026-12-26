import React, { useMemo } from 'react';
import { useCraftingStore } from '@/state/CraftingStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { useSettingsStore } from '@state/SettingsStore';
import { ItemType, type CustomTool } from '@/types';
import { Paper } from '@ui/grove/Carved';
import { nameOf, tellsItself } from '@features/making/StumpWood';
import { amountOf } from '@features/making/makings';
import type { OnTheWood } from '@features/making/stump';
import { isHook, ROPE } from '@features/rope/rope';
import { getToolCapabilities, toolDisplayName } from '@features/interaction/logic/ToolCapabilities';
import { fibreToBind } from '../craftingTransaction';

const Stat: React.FC<{ label: string; value: string; color: string }> = ({ label, value, color }) => (
  <div className="flex items-baseline gap-3">
    <span className="h-2 w-2 translate-y-[-1px] rounded-[0_70%]" style={{ background: color }} />
    <span className="text-parchment/90">{label}</span>
    <span className="grove-num ml-auto text-lichen/75">{value}</span>
  </div>
);

/** What is bound to the stick, and what it will be good for. */
const ToolNote: React.FC<{ attached: Record<string, ItemType> }> = ({ attached }) => {
  const tool: CustomTool = useMemo(() => ({ id: 'preview', baseType: ItemType.STICK, attachments: attached }), [attached]);
  const caps = useMemo(() => getToolCapabilities(tool), [tool]);
  const before = useCraftingStore((s) => s.initialAttachments), fibre = useMaterialsStore((s) => s.fibre), needed = fibreToBind(before, attached);
  const hook = isHook(tool), roped = attached.tail === ItemType.ROPE;
  return (
    <>
      <div className="mb-3 border-b border-lichen/15 pb-3"><h2>{toolDisplayName(tool)}</h2></div>
      <div className="space-y-1.5 text-[16px]">
        {hook && <Stat label="Climbing" value={`${ROPE.length} m of rope`} color="#7d5f2e" />}
        {caps.canDig && <Stat label="Mining" value={caps.digPower.toFixed(1)} color="#f2cf7c" />}
        {caps.canChop && <Stat label="Chopping" value={caps.woodDamage.toFixed(1)} color="#9dbd62" />}
        {caps.canSmash && <Stat label="Smashing" value={caps.shatterForce.toFixed(1)} color="#f0b3a3" />}
        {caps.canSaw && <Stat label="Sawing" value="felled trees" color="#d9b98a" />}
        {caps.isLuminaTool && <Stat label="Lumina" value={`×${caps.luminaCount}`} color="#a4f2e4" />}
        {caps.isLuminaTool && <p className="pl-4 font-display text-[15px] italic text-lumina">In a cave, tap three times to follow the light out.</p>}
        {!hook && !caps.canDig && !caps.canChop && !caps.canSmash && !caps.canSaw && (
          <>
            <Stat label="Against wood" value={caps.woodDamage.toFixed(1)} color="rgba(215,220,182,0.5)" />
            <Stat label="Against stone" value={caps.stoneDamage.toFixed(1)} color="rgba(215,220,182,0.5)" />
          </>
        )}
      </div>
      {roped && !hook ? (
        <p className="mt-3 font-display text-[15px] italic text-lichen">Bind a flint to the side of its head and it hooks onto ledges.</p>
      ) : !hook && !caps.canDig && !caps.canChop && Object.keys(attached).length < 2 && (
        <p className="mt-3 font-display text-[15px] italic text-lichen">Another edge will give it purpose.</p>
      )}
      {needed > 0 && (fibre >= needed
        ? <p className="mt-3 text-[15px] text-lichen">Binding it takes {amountOf('fibre', needed)} of your {fibre}.</p>
        : <p className="mt-3 text-[15px] leading-snug">Binding it takes {amountOf('fibre', needed)}, and you have {fibre || 'none'}. Take a flint in hand and cut long grass or bark.</p>)}
      <p className="mt-3 text-[14px] text-lichen">Click a bound part to take it off.</p>
    </>
  );
};

/** The sheet beside the stump: what lies there, in a few words. */
export const StumpPaper: React.FC<{ wood: OnTheWood; bareStick: boolean }> = ({ wood, bareStick }) => {
  const attached = useCraftingStore((s) => s.attachedItems), inHand = useCraftingStore((s) => s.draggedItem);
  const tap = useSettingsStore((s) => s.inputMode === 'touch') ? 'Tap' : 'Click';
  const say = (title: string, text: React.ReactNode) => <><h2>{title}</h2><p className="mt-2 text-[16.5px] leading-snug">{text}</p></>;
  if (tellsItself(wood)) return null;
  return (
    <Paper plain className="work-note left-6 w-[300px]">
      {Object.keys(attached).length > 0 ? <ToolNote attached={attached} />
        : wood.becomes.length ? wood.becomes.map((b) => (
          <div key={b.making.gives} className="mt-3 first:mt-0"><h2>{nameOf(b.making.gives)}</h2><p className="mt-1 text-[16.5px] leading-snug">{b.making.does}.</p></div>
        ))
        : bareStick ? say('A stick', inHand === ItemType.ROPE
          ? 'Tie the rope to the glowing foot of the stick for a climbing hook, or lay it on the wood beside it for a ladder.'
          : 'Bind something to a glowing point for a tool, or lay something on the wood beside it.')
        : wood.parts.length ? say('And now?', 'What goes with it is bright in your pack.')
        : say('Crafting', `${tap} something bright in your pack, then the wood to lay it down.`)}
    </Paper>
  );
};
