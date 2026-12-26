import { ItemType } from '@/types';
import type { MaterialId } from '@/state/MaterialsStore';
import { STICK_SLOTS, isEdge } from '@features/crafting/CraftingData';
import { MAKINGS, amountOf, missing, someOf, type AtHand, type Making } from './makings';

/**
 * Making by hand: things are laid on the stump, and what lies there together says what comes of it. A thing is laid once, however
 * many of it are wanted; the stump shows how many. Pure rules (`stump.test.ts`); the picture is `StumpWood.tsx`.
 */

/** What can lie on the wood: things from the pack, finds from the pouch, and a cutting edge of whatever kind, to carve with. */
export type Laid = ItemType | MaterialId;

/** A copper blade carves as a flint does. */
export const laidAs = (thing: Laid): Laid => (isEdge(thing) ? ItemType.SHARD : thing);

export interface Part { thing: Laid; n: number; have: number }

/** Everything that has to lie there: things from the pack, finds, and what it is carved with. */
export const partsOf = (m: Making, at: AtHand): Part[] => [
  ...(m.from ?? []).map(({ item, n }) => ({ thing: item, n, have: at.pack(item) })),
  ...(Object.entries(m.of) as [MaterialId, number][]).map(([id, n]) => ({ thing: id, n, have: at.pouch(id) })),
  ...(m.carved ? [{ thing: ItemType.SHARD, n: 1, have: at.edge ? 1 : 0 }] : []),
  ...(m.beaten ? [{ thing: ItemType.STONE, n: 1, have: at.pack(ItemType.STONE) }] : []),
];

const KINDS = new Map<Making, ReadonlySet<Laid>>(MAKINGS.map((m) => [m, new Set<Laid>([
  ...(m.from ?? []).map((f) => f.item), ...(Object.keys(m.of) as MaterialId[]), ...(m.carved ? [ItemType.SHARD] : []), ...(m.beaten ? [ItemType.STONE] : []),
])]));
export const kindsOf = (m: Making): ReadonlySet<Laid> => KINDS.get(m)!;

/** Those all of this could still go into. */
export const towards = (laid: readonly Laid[]): Making[] => MAKINGS.filter((m) => laid.every((l) => kindsOf(m).has(l)));

/** One thing more on the wood. What does not go with it is put back, so that nobody has to clear the stump first. */
export const layOn = (laid: readonly Laid[], thing: Laid): Laid[] => {
  const as = laidAs(thing);
  if (!towards([as]).length) return [...laid];
  const out: Laid[] = [as];
  for (const l of [...laid].reverse()) if (l !== as && towards([...out, l]).length) out.push(l);
  return out.reverse();
};

/** What would go with what lies there. */
export const goesWith = (laid: readonly Laid[]): ReadonlySet<Laid> => new Set(towards(laid).flatMap((m) => [...kindsOf(m)]).filter((k) => !laid.includes(k)));

/** Beside a stick this is only of use bound to it. */
export const onlyBinds = (thing: Laid): boolean => STICK_SLOTS.some((s) => s.allowedItems.includes(thing as ItemType)) && !towards([ItemType.STICK, laidAs(thing)]).length;

/** Is this of any use on the stump as it is: bound to the stick, or laid beside what lies there? */
export const fits = (thing: Laid, laid: readonly Laid[], attached: Readonly<Record<string, ItemType>>): boolean => {
  const tied = Object.keys(attached).length > 0, stick = tied || (laid.length === 1 && laid[0] === ItemType.STICK);
  if (stick && STICK_SLOTS.some((s) => !attached[s.id] && s.allowedItems.includes(thing as ItemType))) return true;
  if (tied) return false;
  return laid.length ? goesWith(laid).has(laidAs(thing)) : thing === ItemType.STICK || towards([laidAs(thing)]).length > 0;
};

export interface OnTheWood {
  /** What it becomes, or would with more of it. More than one where the same things make both. */
  becomes: { making: Making; ready: boolean; lacks: string[] }[];
  /** What it takes; `laid` is false for what still has to be brought. */
  parts: (Part & { laid: boolean })[];
}

/** What lies on the wood comes to this. As long as it could still be many things, nothing is shown but itself. */
export const onTheWood = (laid: readonly Laid[], at: AtHand): OnTheWood => {
  const could = laid.length ? towards(laid) : [], whole = could.filter((m) => kindsOf(m).size === laid.length);
  const shown = whole.length ? whole : could.length === 1 ? could : [];
  const parts = new Map<Laid, Part & { laid: boolean }>();
  for (const m of shown) for (const p of partsOf(m, at)) if ((parts.get(p.thing)?.n ?? 0) < p.n) parts.set(p.thing, { ...p, laid: laid.includes(p.thing) });
  if (!shown.length) for (const thing of laid) parts.set(thing, { thing, n: 1, have: 1, laid: true });
  return {
    becomes: shown.map((making) => { const lacks = missing(making, at); return { making, lacks, ready: whole.length > 0 && !lacks.length }; }),
    parts: [...parts.values()],
  };
};

/** "3 more", for under a pile that is too small. */
export const wanting = (p: Part): string => (p.have >= p.n ? '' : p.have > 0 ? `${p.n - p.have} more`
  : Object.values(ItemType).includes(p.thing as ItemType) ? someOf(p.thing as ItemType, p.n) : amountOf(p.thing as MaterialId, p.n));
