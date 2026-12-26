import type { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { body } from '@features/body/body';
import { foodOf, type MadeItem } from '@features/making/makings';

/** Seconds from the hand going up to the first bite, and until it can go up again. */
export const BITE = 0.42, MOUTHFUL = 1.1;
let last = -1e9;

/** What is in the hand goes to the mouth. No number says how full one is: the step gets longer again. */
export const eatInHand = (item: ItemType): void => {
  const food = foodOf(item), now = performance.now();
  if (!food || now - last < MOUTHFUL * 1000) return;
  last = now;
  window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'EAT' } }));
  window.setTimeout(() => {
    const pack = useInventoryStore.getState();
    if (pack.getItemCount(item) < 1) return;
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'bite', loudness: 1 } }));
    pack.removeItem(item as MadeItem, 1);
    body.eat(food.feeds, food.hot);
  }, BITE * 1000);
};
