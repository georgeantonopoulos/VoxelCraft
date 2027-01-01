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
import bronzeblade from '@assets/items/bronzeblade.webp';
import bronzeAxe from '@assets/items/bronzeaxe.webp';
import bronzePick from '@assets/items/bronzepick.webp';
import bronzeSpear from '@assets/items/bronzespear.webp';
import tinstone from '@assets/items/tinstone.webp';
import { hardest, type EdgeItem } from '@features/crafting/CraftingData';
import blade from '@assets/items/blade.webp';
import copperAxe from '@assets/items/copperaxe.webp';
import copperPick from '@assets/items/copperpick.webp';
import copperSpear from '@assets/items/copperspear.webp';
import pitch from '@assets/items/pitch.webp';
import marker from '@assets/items/marker.webp';
import chime from '@assets/items/chime.webp';
import whistle from '@assets/items/whistle.webp';
import lantern from '@assets/items/lantern.webp';
import shovel from '@assets/items/shovel.webp';
import ladder from '@assets/items/ladder.webp';
import bag from '@assets/items/bag.webp';
import glasslamp from '@assets/items/glasslamp.webp';
import hanging from '@assets/items/hanging.webp';
import antlers from '@assets/items/antlers.webp';
import bell from '@assets/items/bell.webp';
import spyglass from '@assets/items/spyglass.webp';
import suncatcher from '@assets/items/suncatcher.webp';
import nestbox from '@assets/items/nestbox.webp';
import resin from '@assets/items/resin.webp';
import feather from '@assets/items/feather.webp';
import shell from '@assets/items/shell.webp';
import antler from '@assets/items/antler.webp';
import mushroom from '@assets/items/mushroom.webp';
import berries from '@assets/items/berries.webp';
import skewer from '@assets/items/skewer.webp';
import roast from '@assets/items/roast.webp';
import rod from '@assets/items/rod.webp';
import conch from '@assets/items/conch.webp';
import acorn from '@assets/items/acorn.webp';
import pinecone from '@assets/items/pinecone.webp';
import seedpod from '@assets/items/seedpod.webp';
import gumnut from '@assets/items/gumnut.webp';
import daisy from '@assets/items/daisy.webp';
import buttercup from '@assets/items/buttercup.webp';
import poppy from '@assets/items/poppy.webp';
import cornflower from '@assets/items/cornflower.webp';
import knapweed from '@assets/items/knapweed.webp';
import bluebell from '@assets/items/bluebell.webp';
import anemone from '@assets/items/anemone.webp';
import { isHook } from '@features/rope/rope';
import type { ForageKind, MadeItem } from '@features/making/makings';

/**
 * What lies in a hotbar place: a photograph of the game's own item, taken by
 * scripts/hyperreal/item-pictures.mjs (a canvas per place would each need the
 * graphics chip). Run that again when an item's looks change.
 */

/** One set for every edge: a new one does not compile without. */
const OF_EDGE: Record<EdgeItem, { pick: string; axe: string; spear: string }> = {
  [ItemType.SHARD]: { pick: pickaxe, axe, spear },
  [ItemType.BLADE]: { pick: copperPick, axe: copperAxe, spear: copperSpear },
  [ItemType.BRONZE]: { pick: bronzePick, axe: bronzeAxe, spear: bronzeSpear },
};

/** The picture follows what the tool does (same rules as its name). */
const pictureOf = (tool: CustomTool): string => {
  const parts = Object.values(tool.attachments);
  const has = (t: ItemType) => parts.includes(t);
  const can = getToolCapabilities(tool), kind = hardest(parts), edge = OF_EDGE[kind ?? ItemType.SHARD];
  if (isHook(tool)) return hook;
  if (can.canSaw && !can.canDig && !can.canChop) return saw;
  if (can.canDig) return edge.pick;
  if (can.canChop) return edge.axe;
  if (has(ItemType.STONE)) return maul;
  if (kind) return edge.spear;
  return has(ItemType.FLORA) ? lamp : staff;
};

/** What is made of finds, and the finds themselves (they show in the sketchbook, not in the hotbar). */
export const MADE_PICTURES: Record<MadeItem | ForageKind, string> = { blade, bronzeblade, suncatcher, spyglass, tinstone, pitch, marker, chime, whistle, lantern, shovel, ladder, bag, glasslamp, hanging, antlers, nestbox, bell, berries, skewer, roast, rod, conch, acorn, pinecone, seedpod, gumnut, daisy, buttercup, poppy, cornflower, knapweed, bluebell, anemone, resin, feather, shell, antler, mushroom };

const PLAIN: Partial<Record<string, string>> = {
  ...MADE_PICTURES,
  [ItemType.STICK]: stick, [ItemType.STONE]: stone, [ItemType.SHARD]: shard, [ItemType.FLORA]: flora,
  [ItemType.TORCH]: torch, [ItemType.PICKAXE]: pickaxe, [ItemType.AXE]: axe, [ItemType.ROPE]: rope,
};

export const ItemPicture: React.FC<{ item: ItemType | string; className?: string }> = ({ item, className = '' }) => {
  const tool = useInventoryStore((s) => s.customTools[item]);
  const src = tool ? pictureOf(tool) : PLAIN[item];
  if (!src) return null;
  // Light bound into a tool shows whatever its shape.
  const lit = !!tool && Object.values(tool.attachments).includes(ItemType.FLORA);
  return <img src={src} alt="" draggable={false} data-lit={lit} className={className} />;
};
