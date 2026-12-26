import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createBladeGeometry } from '@core/items/ItemGeometry';
import { beatCopper, layCopper, smithing } from '@features/building/smithy';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { AGAINST_WATER } from '@features/terrain/logic/buoyancy';
import { ItemType, type CustomTool } from '@/types';
import { getToolCapabilities, toolDisplayName } from '@features/interaction/logic/ToolCapabilities';
import { SMITHING, Smithing, WORKS } from '@features/building/logic/smithing';

describe('hinges from copper in a campfire', () => {
  it('two nuggets, a few seconds of heat, a few blows', () => {
    const s = new Smithing();
    expect(s.lay('a', 1)).toBe('few');
    expect(s.lay('a', 2)).toBe('laid');
    expect(s.strike()).toBe('cold');
    let glowed = 0;
    for (let t = 0; t < SMITHING.heatSeconds + 2; t += 0.1) if (s.warm(0.1)) glowed++;
    expect(glowed).toBe(1); // said once
    for (let i = 1; i < WORKS.hinges.blows; i++) expect(s.strike()).toBe('beaten');
    expect(s.strike()).toBe('done');
    expect(s.fire).toBeNull();
    expect(s.lay('a', 2)).toBe('laid'); // and the next pair starts cold
    expect(s.strike()).toBe('cold');
  });

  it('a third nugget makes it a blade, and can be taken out again until the first blow', () => {
    const s = new Smithing();
    expect(s.lay('a', 3)).toBe('laid');
    expect(s.work).toBe('hinges');
    s.warm(100);
    expect(s.lay('a', 3)).toBe('added');
    expect(s.soft).toBe(false); // the cold one cools the rest
    expect(s.lay('a', 3)).toBe('taken');
    expect(s.lay('a', 3)).toBe('added');
    expect(s.copper).toBe(3);
    s.warm(100);
    for (let i = 1; i < WORKS.blade.blows; i++) expect(s.strike()).toBe('beaten');
    expect(s.lay('a', 3)).toBe('already');
    expect(s.strike()).toBe('done');
    expect(s.lay('a', 3)).toBe('laid');
    expect(s.work).toBe('hinges');
  });

  it('with four nuggets the next step is a bell, and then it begins again', () => {
    const s = new Smithing();
    expect(s.lay('a', 40)).toBe('laid');
    expect([s.lay('a', 40), s.work, s.copper]).toEqual(['added', 'blade', 3]);
    expect([s.lay('a', 40), s.work, s.copper]).toEqual(['added', 'bell', 4]);
    expect([s.lay('a', 40), s.work, s.copper]).toEqual(['taken', 'hinges', 2]);
    s.lay('a', 40); s.lay('a', 40); s.warm(100);
    for (let i = 1; i < WORKS.bell.blows; i++) expect(s.strike()).toBe('beaten');
    expect(s.strike()).toBe('done');
    const few = new Smithing();
    few.lay('a', 2);
    expect(few.lay('a', 2)).toBe('already');
  });

  it('a blade does what a flint does in every place but a saw, and better', () => {
    const tool = (attachments: CustomTool['attachments']): CustomTool => ({ id: 'tool_x', baseType: ItemType.STICK, attachments });
    const F = ItemType.SHARD, C = ItemType.BLADE;
    const flint = getToolCapabilities(tool({ side_left: F, tip_center: F })), copper = getToolCapabilities(tool({ side_left: C, tip_center: C })), mixed = getToolCapabilities(tool({ side_left: F, tip_center: C }));
    expect(copper.canChop && mixed.canChop).toBe(true);
    expect(copper.woodDamage).toBeGreaterThan(mixed.woodDamage);
    expect(mixed.woodDamage).toBeGreaterThan(flint.woodDamage);
    expect(getToolCapabilities(tool({ side_left: C, side_right: C })).digPower).toBeGreaterThan(2 * getToolCapabilities(tool({ side_left: F, side_right: F })).digPower);
    expect(toolDisplayName(tool({ side_left: C, side_right: F }))).toBe('Copper pick');
    expect(toolDisplayName(tool({ tip_center: C }))).toBe('Copper spear');
    expect(toolDisplayName(tool({ side_left: C, tail: ItemType.ROPE }))).toBe('Climbing hook');
    expect(toolDisplayName(tool({ edge_1: F, edge_2: F, edge_3: F, tip_center: C }))).toBe('Flint saw');
  });

  it('the blade is a closed body with its outside out', () => {
    const g = createBladeGeometry(), p = g.attributes.position, i = g.index!, at = (k: number) => new Vector3().fromBufferAttribute(p, i.getX(k));
    let volume = 0;
    for (let k = 0; k < i.count; k += 3) volume += at(k).dot(at(k + 1).cross(at(k + 2))) / 6;
    expect(volume).toBeGreaterThan(5e-5);
  });

  it('two nuggets become one pair of hinges, three one blade, and an old pack takes it', () => {
    vi.stubGlobal('window', { dispatchEvent: () => true, matchMedia: undefined });
    const { bladeCount: _none, ...old } = useInventoryStore.getState();
    useInventoryStore.getState().loadInventory({ ...old, stickCount: 2 } as never);
    const mats = useMaterialsStore.getState();
    mats.load({ copper: 5 });
    const work = (lays: number, blows: number) => {
      for (let k = 0; k < lays; k++) layCopper('a', 0, true);
      smithing.warm(100);
      for (let k = 0; k < blows; k++) beatCopper(true);
    };
    work(1, WORKS.hinges.blows);
    expect(useMaterialsStore.getState()).toMatchObject({ copper: 3, hinges: 1 });
    work(2, WORKS.blade.blows);
    expect(useMaterialsStore.getState()).toMatchObject({ copper: 0, hinges: 1 });
    expect(useInventoryStore.getState().getItemCount(ItemType.BLADE)).toBe(1);
    expect(useInventoryStore.getState().inventorySlots).toContain(ItemType.BLADE);
    vi.unstubAllGlobals();
  });

  it('whatever a hand can throw knows whether it floats', () => {
    for (const item of [ItemType.STICK, ItemType.STONE, ItemType.SHARD, ItemType.BLADE, ItemType.FLORA]) expect(AGAINST_WATER, item).toHaveProperty(item);
  });

  it('a fire put out ends the work; another fire going out does not', () => {
    const s = new Smithing();
    s.lay('a', 2);
    s.leave('b');
    expect(s.lay('a', 2)).toBe('already');
    s.leave('a');
    expect(s.warm(100)).toBe(false);
    expect(s.lay('b', 2)).toBe('laid');
  });
});
