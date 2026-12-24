import React from 'react';
import { ItemType, type CustomTool } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { getToolCapabilities } from '@features/interaction/logic/ToolCapabilities';
import stick from '@assets/items/stick.webp';
import stone from '@assets/items/stone.webp';
import shard from '@assets/items/shard.webp';
import flora from '@assets/items/flora.webp';
import torch from '@assets/items/torch.webp';
import pickaxe from '@assets/items/pickaxe.webp';
import axe from '@assets/items/axe.webp';
import saw from '@assets/items/saw.webp';
import spear from '@assets/items/spear.webp';
import maul from '@assets/items/maul.webp';
import lamp from '@assets/items/lamp.webp';
import staff from '@assets/items/staff.webp';
import rope from '@assets/items/rope.webp';
import hook from '@assets/items/hook.webp';
import blade from '@assets/items/blade.webp';
import copperAxe from '@assets/items/copperaxe.webp';
import copperPick from '@assets/items/copperpick.webp';
import copperSpear from '@assets/items/copperspear.webp';
import { isHook } from '@features/rope/rope';

/**
 * What lies in a hotbar place: a photograph of the game's own item, taken by
 * scripts/hyperreal/item-pictures.mjs (a canvas per place would each need the
 * graphics chip). Run that again when an item's looks change.
 */

/** The picture follows what the tool does (same rules as its name). */
const pictureOf = (tool: CustomTool): string => {
  const parts = Object.values(tool.attachments);
  const has = (t: ItemType) => parts.includes(t);
  const can = getToolCapabilities(tool);
  if (isHook(tool)) return hook;
  if (can.canSaw && !can.canDig && !can.canChop) return saw;
  if (can.canDig) return has(ItemType.BLADE) ? copperPick : pickaxe;
  if (can.canChop) return has(ItemType.BLADE) ? copperAxe : axe;
  if (has(ItemType.STONE)) return maul;
  if (has(ItemType.BLADE)) return copperSpear;
  if (has(ItemType.SHARD)) return spear;
  return has(ItemType.FLORA) ? lamp : staff;
};

const PLAIN: Partial<Record<string, string>> = {
  [ItemType.STICK]: stick, [ItemType.STONE]: stone, [ItemType.SHARD]: shard, [ItemType.FLORA]: flora,
  [ItemType.TORCH]: torch, [ItemType.PICKAXE]: pickaxe, [ItemType.AXE]: axe, [ItemType.ROPE]: rope, [ItemType.BLADE]: blade,
};

export const ItemPicture: React.FC<{ item: ItemType | string; className?: string }> = ({ item, className = '' }) => {
  const tool = useInventoryStore((s) => s.customTools[item]);
  const src = tool ? pictureOf(tool) : PLAIN[item];
  if (!src) return null;
  // Light bound into a tool shows whatever its shape.
  const lit = !!tool && Object.values(tool.attachments).includes(ItemType.FLORA);
  return <img src={src} alt="" draggable={false} data-lit={lit} className={className} />;
};
