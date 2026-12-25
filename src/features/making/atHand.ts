import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore, type MaterialId } from '@/state/MaterialsStore';
import { useSettingsStore } from '@state/SettingsStore';
import { tellInTurn } from '@features/grove/FieldNotes';
import { FORAGE, MADE, MAKINGS, isMade, missing, oneOf, type AtHand, type Making } from './makings';

/** Pouch and pack as they are now, with what else lies ready (`also`: tied on at the stump, not yet bound). */
export const atHand = (also: readonly ItemType[] = []): AtHand => {
  const pouch = useMaterialsStore.getState(), pack = useInventoryStore.getState();
  return { pouch: (id) => pouch[id], pack: (item) => pack.getItemCount(item) + also.filter((i) => i === item).length, edge: pack.shardCount + pack.bladeCount > 0 };
};

const touch = (): boolean => useSettingsStore.getState().inputMode === 'touch';
/** `{use}` in a line is the player's own button for it. */
export const inWords = (text: string): string => {
  const said = text.replace('{use}', touch() ? 'Use' : text.startsWith('{use}') || text.includes('. {use}') ? 'Right click' : 'right click');
  return said[0].toUpperCase() + said.slice(1);
};

const TOLD = 'vc-made-told-v1';
const spoken = new Set<string>(); // asked every frame by some: the browser's store is slow to read
/** Said once per browser. */
export const tellOnce = (id: string, text: string): void => {
  if (spoken.has(id)) return;
  spoken.add(id);
  try {
    const told = (window.localStorage.getItem(TOLD) ?? '').split(' ');
    if (told.includes(id)) return;
    window.localStorage.setItem(TOLD, [...told, id].join(' ').trim());
  } catch { /* storage blocked: said again next time */ }
  tellInTurn(inWords(text));
};

const nameOf = (m: Making): string => (isMade(m.gives) ? MADE[m.gives].name.toLowerCase() : m.gives);

/** A find goes into the pouch: what it is, and what it makes possible. */
export const gain = (kind: MaterialId, n = 1): void => {
  const now = atHand(), could = MAKINGS.map((m) => missing(m, now).length === 0);
  useMaterialsStore.getState().add(kind, n);
  if (kind in FORAGE) tellOnce(kind, FORAGE[kind as keyof typeof FORAGE].first);
  const then = atHand();
  MAKINGS.forEach((m, i) => {
    if (could[i] || !(kind in m.of) || Object.entries(m.of).some(([id, k]) => then.pouch(id as MaterialId) < (k ?? 0))) return;
    const lacks = missing(m, then).filter((w) => w !== `a ${ItemType.STICK}`);
    tellOnce(`can-${m.gives}`, `Enough for ${oneOf(nameOf(m))}${lacks.length ? `, with ${lacks.join(' and ')}` : ''}. ${touch() ? 'Tap Craft' : 'Press C'} to craft, and lay them down`);
  });
};

/** It is made: everything spent, and the thing in the hand. */
export const make = (m: Making): boolean => {
  if (missing(m, atHand()).length) return false;
  const pouch = useMaterialsStore.getState();
  for (const [id, n] of Object.entries(m.of)) pouch.spend(id as MaterialId, n ?? 0);
  const pack = useInventoryStore.getState();
  for (const { item, n } of m.from ?? []) pack.removeItem(item, n);
  pack.addItem(m.gives, 1);
  const after = useInventoryStore.getState(), slot = after.inventorySlots.findIndex((s) => s === m.gives);
  if (slot !== -1) after.setSelectedSlotIndex(slot);
  if (m.carved) window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 1.7, volume: 0.4 } } }));
  else window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'rope', loudness: 1 } }));
  if (m.next) tellInTurn(inWords(m.next));
  return true;
};
