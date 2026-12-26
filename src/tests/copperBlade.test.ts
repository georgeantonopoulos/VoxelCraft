import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBladeGeometry } from '@core/items/ItemGeometry';
import { AGAINST_WATER } from '@features/terrain/logic/buoyancy';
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

  it('the blade is a closed body with its outside out', () => {
    const g = createBladeGeometry(), p = g.attributes.position, i = g.index!, at = (k: number) => new Vector3().fromBufferAttribute(p, i.getX(k));
    let volume = 0;
    for (let k = 0; k < i.count; k += 3) volume += at(k).dot(at(k + 1).cross(at(k + 2))) / 6;
    expect(volume).toBeGreaterThan(5e-5);
  });

  it('whatever a hand can throw knows whether it floats', () => {
    for (const item of [ItemType.STICK, ItemType.STONE, ItemType.SHARD, ItemType.BLADE, ItemType.FLORA]) expect(AGAINST_WATER, item).toHaveProperty(item);
  });

});
