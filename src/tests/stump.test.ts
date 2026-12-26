import { describe, expect, it } from 'vitest';
import { ItemType } from '@/types';
import { MAKINGS, type AtHand } from '@features/making/makings';
import { fits, goesWith, kindsOf, layOn, onlyBinds, onTheWood, towards, type Laid } from '@features/making/stump';

const { ROPE, STICK, SHARD, BLADE, BELL, STONE, LADDER, BAG, LANTERN, SHOVEL } = ItemType;
const has = (pouch: Partial<Record<string, number>>, pack: Partial<Record<string, number>> = {}, edge = false): AtHand => ({ pouch: (id) => pouch[id] ?? 0, pack: (i) => pack[i] ?? 0, edge, fire: false });
const rich: AtHand = { pouch: () => 99, pack: () => 99, edge: true, fire: true };
const made = (laid: readonly Laid[], at = rich) => onTheWood(laid, at).becomes.filter((b) => b.ready).map((b) => b.making.gives);

describe('making by hand on the stump', () => {
  it('everything can be made, laid down in any order, and one never has to choose between more than three', () => {
    for (const m of MAKINGS) {
      const kinds = [...kindsOf(m)];
      for (const order of [kinds, [...kinds].reverse()]) {
        const laid = order.reduce<Laid[]>((on, k) => layOn(on, k), []);
        expect(new Set(laid)).toEqual(new Set(kinds));
        expect(made(laid)).toContain(m.gives);
        expect(made(laid).length).toBeLessThanOrEqual(3);
      }
    }
  });

  it('a rope beside a stick could be two things; with fibre it shows the rest of the ladder, faint', () => {
    expect(onTheWood([STICK, ROPE], rich).becomes).toEqual([]);
    expect(goesWith([STICK, ROPE])).toEqual(new Set(['fibre', 'feather']));
    const wood = onTheWood([ROPE, 'fibre'], has({}, { [ROPE]: 1, [STICK]: 5 }));
    expect(wood.becomes).toMatchObject([{ making: { gives: LADDER }, ready: false }]);
    expect(wood.parts).toEqual([
      { thing: ROPE, n: 2, have: 1, laid: true }, { thing: STICK, n: 4, have: 5, laid: false }, { thing: 'fibre', n: 2, have: 0, laid: true },
    ]);
  });

  it('having enough is not enough: it has to lie there', () => {
    expect(onTheWood([ROPE, 'fibre'], rich).becomes[0].ready).toBe(false);
    expect(made([STICK, ROPE, 'fibre'])).toEqual([LADDER]);
    expect(made([STICK, ROPE, 'feather'])).toEqual([ItemType.ROD]);
  });

  it('fibre alone is a rope or a bag, whichever there is enough for', () => {
    expect(made(['fibre'], has({ fibre: 4 }))).toEqual([BAG]);
    expect(new Set(made(['fibre'], has({ fibre: 9 })))).toEqual(new Set([ROPE, BAG]));
    expect(onTheWood(['fibre'], has({ fibre: 9 })).parts).toHaveLength(1);
  });

  it('a flint beside them carves, and a copper blade does as well', () => {
    expect(made(['fibre', STICK])).toEqual([LANTERN]);
    expect(made(layOn(['fibre', STICK], BLADE))).toEqual([SHOVEL]);
    expect(made(layOn(['fibre', STICK], SHARD))).toEqual([SHOVEL]);
  });

  it('what does not go with the new thing is put back', () => {
    expect(layOn([STICK], 'glass')).toEqual(['glass']);
    expect(layOn(['fibre', STICK], 'resin')).toEqual(['fibre', 'resin']);
    expect(layOn(['fibre'], ItemType.FLORA)).toEqual(['fibre']);
    for (const a of MAKINGS) for (const k of kindsOf(a)) expect(towards(layOn([STICK, ROPE, 'fibre'], k)).length).toBeGreaterThan(0);
  });

  it('copper and a stone are hinges, a blade or a bell, beside a fire', () => {
    const at = (copper: number, fire: boolean): AtHand => ({ ...has({ copper }, { [STONE]: 1 }), fire });
    expect(made(['copper', STONE], at(2, true))).toEqual(['hinges']);
    expect(made(['copper', STONE], at(3, true))).toEqual(['hinges', BLADE]);
    expect(made(['copper', STONE], at(4, true))).toEqual(['hinges', BLADE, BELL]);
    expect(made(['copper', STONE], at(9, false))).toEqual([]);
    expect(onTheWood(['copper', STONE], at(2, false)).becomes[0].lacks).toEqual(['a burning fire beside you']);
    expect(onTheWood(['copper', STONE], at(2, true)).becomes[1].lacks).toEqual(['1 copper more']);
    expect(made(['copper'], at(9, true))).toEqual([]);
    expect(goesWith(['copper'])).toEqual(new Set([STONE]));
    // Beside a stick a stone is still for the stick: it is not taken for the hammer.
    expect(onlyBinds(STONE)).toBe(true);
    expect(onlyBinds(SHARD)).toBe(false);
  });

  it('says of everything in the pack whether it is of use', () => {
    expect(fits(STONE, [STICK], {})).toBe(true); // to bind on
    expect(fits(STONE, ['fibre'], {})).toBe(false);
    expect(fits('fibre', [ROPE], {})).toBe(true);
    expect(fits('glass', [ROPE], {})).toBe(false);
    expect(fits('fibre', [], { side_left: SHARD })).toBe(false); // a tool lies there: only its free points count
    expect(fits(SHARD, [], { side_left: SHARD })).toBe(true);
    expect(goesWith([ROPE])).toEqual(new Set([STICK, 'fibre', 'feather']));
  });

  it('a stick with a fish or mushrooms on it is a meal, beside a fire', () => {
    expect(made(['fish', STICK])).toEqual([ItemType.ROAST]);
    expect(made(['mushroom', STICK])).toEqual([ItemType.SKEWER]);
    expect(onTheWood(['fish', STICK], { ...rich, fire: false }).becomes[0].lacks).toEqual(['a burning fire beside you']);
  });
});
