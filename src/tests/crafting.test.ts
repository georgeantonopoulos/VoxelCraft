import { describe, it, expect } from 'vitest';
import { ItemType } from '@/types';
import { cameLoose, fibreToBind, netAttachmentDebit, resolveFinish, setAside } from '@features/crafting/craftingTransaction';

describe('Crafting transaction', () => {
  it('cancelling a new tool refunds everything attached', () => {
    const debit = netAttachmentDebit({}, { tip: ItemType.SHARD, side: ItemType.STONE });
    expect(debit.get(ItemType.SHARD)).toBe(1);
    expect(debit.get(ItemType.STONE)).toBe(1);
  });

  it('detach-then-cancel while editing re-debits the refunded item (no duplication)', () => {
    const initial = { tip: ItemType.SHARD };
    const debit = netAttachmentDebit(initial, {});
    expect(debit.get(ItemType.SHARD)).toBe(-1);
  });

  it('swapping attachments nets out per item type', () => {
    const debit = netAttachmentDebit({ a: ItemType.SHARD, b: ItemType.STONE }, { a: ItemType.STONE, b: ItemType.SHARD });
    expect(debit.size).toBe(0);
  });

  it('finish decides create / update / dismantle / cancel', () => {
    expect(resolveFinish(null, ItemType.STICK, { tip: ItemType.SHARD }, 1)).toEqual({ kind: 'create', consumeBase: ItemType.STICK });
    expect(resolveFinish(null, ItemType.STICK, { tip: ItemType.SHARD }, 0)).toEqual({ kind: 'cancel' });
    expect(resolveFinish(null, ItemType.STICK, {}, 3)).toEqual({ kind: 'cancel' });
    expect(resolveFinish('tool_1', ItemType.STICK, { tip: ItemType.SHARD }, 0)).toEqual({ kind: 'update' });
    expect(resolveFinish('tool_1', ItemType.STICK, {}, 0)).toEqual({ kind: 'dismantle', refundBase: ItemType.STICK });
  });
});

describe('fibre binds tools', () => {
  const S = ItemType.SHARD;
  it('takes a handful for every binding, and a rope ties itself', () => {
    expect(fibreToBind({}, {})).toBe(0);
    expect(fibreToBind({}, { side_left: S, side_right: S })).toBe(2);
    expect(fibreToBind({}, { side_left: S, tail: ItemType.ROPE })).toBe(1);
    expect(fibreToBind({}, { edge_1: S, edge_2: S, edge_3: S })).toBe(2); // bound once at each end
  });
  it('what was bound before stays bound; what is new or changed is not', () => {
    const pick = { side_left: S, side_right: S };
    expect(fibreToBind(pick, pick)).toBe(0);
    expect(fibreToBind(pick, { side_left: S })).toBe(0);
    expect(fibreToBind(pick, { ...pick, side_right: ItemType.BLADE })).toBe(1);
  });
});

describe('leaving the stump for something else', () => {
  it('leaves what was taken off a tool off, and gives back what was only tied on', () => {
    const hook = { tail: ItemType.ROPE, side_right: ItemType.SHARD };
    expect(setAside(hook, { side_right: ItemType.SHARD })).toEqual({ kept: { side_right: ItemType.SHARD }, loose: [] });
    expect(setAside(hook, { ...hook, tip_center: ItemType.STONE })).toEqual({ kept: hook, loose: [ItemType.STONE] });
    expect(setAside(hook, { tail: ItemType.ROPE, side_right: ItemType.BLADE })).toEqual({ kept: {}, loose: [ItemType.BLADE, ItemType.ROPE] }); // a rope alone is no tool
    expect(setAside({}, { tail: ItemType.ROPE })).toEqual({ kept: {}, loose: [ItemType.ROPE] });
  });

  it('gives a tool back whole when one leaves without having made anything', () => {
    // What the player had, what came off by hand (refunded at once), what is set aside, and what the undoing takes back.
    const { SHARD, STONE, ROPE, STICK } = ItemType;
    for (const [before, now] of [
      [{ side_left: SHARD }, { side_left: STONE }], [{ tail: ROPE, side_right: SHARD }, { tail: ROPE }],
      [{ tail: ROPE, side_right: SHARD }, { side_right: SHARD, tip_center: STONE }], [{ tail: ROPE }, { tail: ROPE }],
    ] as Record<string, ItemType>[][]) {
      const pack = new Map<ItemType, number>(), add = (i: ItemType, n: number) => pack.set(i, (pack.get(i) ?? 0) + n);
      for (const [item, n] of netAttachmentDebit(before, now)) add(item, -n);
      const { kept, loose } = setAside(before, now);
      for (const item of loose) add(item, 1);
      if (!Object.keys(kept).length) add(STICK, 1);
      for (const item of cameLoose({ id: 't', base: STICK, before, after: kept })) add(item, -1);
      expect([...pack.values()].every((n) => n === 0), JSON.stringify([before, now])).toBe(true);
    }
  });
});
