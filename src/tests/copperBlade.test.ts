import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBladeGeometry } from '@core/items/ItemGeometry';
import { AGAINST_WATER } from '@features/terrain/logic/buoyancy';
import { EDGES, EDGE_ITEMS, hardest, isEdge } from '@features/crafting/CraftingData';
import { ItemType, type CustomTool } from '@/types';
import { getToolCapabilities, toolDisplayName } from '@features/interaction/logic/ToolCapabilities';

describe('a copper blade', () => {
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

  it('every edge in the table cuts, breaks and chops better than the one before it, and only bronze opens crystal rock', () => {
    const tool = (attachments: CustomTool['attachments']): CustomTool => ({ id: 'tool_x', baseType: ItemType.STICK, attachments });
    let last = { digPower: 0, woodDamage: 0, stoneDamage: 0 };
    for (const e of EDGE_ITEMS) {
      const pick = getToolCapabilities(tool({ side_left: e, side_right: e })), axe = getToolCapabilities(tool({ side_left: e, tip_center: e }));
      const now = { digPower: pick.digPower, woodDamage: axe.woodDamage, stoneDamage: pick.stoneDamage };
      expect(now.digPower, e).toBeGreaterThan(last.digPower);
      expect(now.woodDamage, e).toBeGreaterThan(last.woodDamage);
      expect(now.stoneDamage, e).toBeGreaterThan(last.stoneDamage);
      expect(toolDisplayName(tool({ side_left: e, side_right: e }))).toBe(`${EDGES[e].of} pick`);
      expect(!!pick.opens).toBe(e === ItemType.BRONZE);
      expect(AGAINST_WATER).toHaveProperty(e);
      last = now;
    }
    expect(hardest([ItemType.SHARD, ItemType.BRONZE, ItemType.BLADE])).toBe(ItemType.BRONZE);
    expect(isEdge('toString')).toBe(false);
  });

  it.each([false, true])('the blade is a closed body with its outside out (cast: %s)', (cast) => {
    const g = createBladeGeometry(cast), p = g.attributes.position, i = g.index!, at = (k: number) => new Vector3().fromBufferAttribute(p, i.getX(k));
    let volume = 0;
    for (let k = 0; k < i.count; k += 3) volume += at(k).dot(at(k + 1).cross(at(k + 2))) / 6;
    expect(volume).toBeGreaterThan(5e-5);
  });

  it('whatever a hand can throw knows whether it floats', () => {
    for (const item of [ItemType.STICK, ItemType.STONE, ItemType.SHARD, ItemType.BLADE, ItemType.FLORA]) expect(AGAINST_WATER, item).toHaveProperty(item);
  });

});
