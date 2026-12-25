import { ItemType, MaterialType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { gain, tellOnce } from '@features/making/atHand';
import { BAG_HOLDS, KILN, pourOf, scoopOf } from './kiln';

/** The bag at work: what is dug goes in, and is poured out again. */

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
let toldFull = -1e9;

/** A blow has taken soft ground away: a scoop of it goes into the bag, if there is one. */
export const intoBag = (dug: MaterialType): void => {
  const what = scoopOf(dug);
  if (!what) return;
  const bags = useInventoryStore.getState().getItemCount(ItemType.BAG), { sand, earth } = useMaterialsStore.getState();
  if (!bags) { if (what === 'sand') tellOnce('bag', 'A bag would carry this sand home: weave one of four handfuls of fibre, on the stump'); return; }
  if (sand + earth >= bags * BAG_HOLDS) {
    if (performance.now() - toldFull > 30000) { toldFull = performance.now(); note('The bag is full'); }
    return;
  }
  gain(what);
  if (what === 'earth' && earth + 1 >= KILN.rounds * KILN.earth) tellOnce('earth-kiln', 'Enough earth for a clay kiln, which melts sand to glass. Light a campfire, take the bag in hand and {use} the fire');
};

/** What a bag in the hand pours out on this ground, or null (and why) when it is empty. */
export const outOfBag = (under: MaterialType): MaterialType | null => {
  const what = pourOf(under, useMaterialsStore.getState());
  if (!what) { note('The bag is empty. Dig sand or earth, and it goes in'); return null; }
  return what === 'earth' ? MaterialType.DIRT : under === MaterialType.RED_SAND ? MaterialType.RED_SAND : MaterialType.SAND;
};
/** It lies on the ground now. */
export const poured = (what: MaterialType): void => { const s = scoopOf(what); if (s) useMaterialsStore.getState().spend(s); };
