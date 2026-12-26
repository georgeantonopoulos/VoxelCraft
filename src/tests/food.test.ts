import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FISHING, Line, type Waters } from '@features/food/fishing';
import { berriesShape, fishShape, mushroomShape } from '@features/food/foodShapes';
import { foodOf, MADE, MADE_ITEMS, MAKINGS } from '@features/making/makings';
import { ItemType } from '@/types';

const calm: Waters = { fish: false, keen: false };
/** Steps the line until something happens, and says what and when. */
const until = (line: Line, what: string, most = 60): number => { for (let t = 0; t < most; t += 1 / 60) if (line.step(1 / 60, calm) === what) return t; return Infinity; };

describe('the line', () => {
  let line: Line;
  beforeEach(() => { line = new Line(() => 0.5); line.cast(1, 4.5, 2, true, calm); });

  it('flies, floats, is plucked at, goes under, and gives a fish only then', () => {
    expect(until(line, 'landed')).toBeCloseTo(FISHING.flies, 1);
    expect(line.state).toBe('floating');
    const pluck = until(line, 'pluck'), bite = until(line, 'bite');
    expect(pluck).toBeLessThan(FISHING.waits[1]);
    expect(bite).toBeLessThan(FISHING.plucks + 0.1);
    line.step(0.2, calm);
    expect(line.dip).toBeGreaterThan(0.1);
    expect(line.pull()).toBe('fish');
    expect(line.state).toBe('in');
  });
  it('too early there is nothing on it, too late it has let go', () => {
    until(line, 'landed');
    expect(line.pull()).toBe('early');
    line.cast(0, 4.5, 0, true, calm);
    until(line, 'bite');
    expect(until(line, 'gone')).toBeCloseTo(FISHING.under, 1);
    expect(line.state).toBe('floating');
    expect(line.wait).toBeGreaterThan(1);
  });
  it('on land nothing ever bites', () => {
    line.cast(0, 6, 0, false, calm);
    until(line, 'landed');
    expect(until(line, 'bite', 40)).toBe(Infinity);
    expect(line.pull()).toBe('dry');
  });
  it('a school close by, rain and half-light bring the bite sooner', () => {
    const wait = (w: Waters) => { line.cast(0, 0, 0, true, w); return line.wait; };
    expect(wait({ fish: true, keen: false })).toBeLessThan(wait(calm));
    expect(wait({ fish: true, keen: true })).toBeLessThan(wait({ fish: true, keen: false }));
  });
});

describe('food', () => {
  it('fills, and what comes off the fire fills more and warms', () => {
    const raw = foodOf(ItemType.BERRIES)!, hot = [ItemType.SKEWER, ItemType.ROAST].map((i) => foodOf(i)!);
    expect(raw.feeds).toBeGreaterThan(0);
    for (const h of hot) { expect(h.feeds).toBeGreaterThan(raw.feeds); expect(h.hot).toBe(true); }
    expect(foodOf(ItemType.ROD)).toBeNull();
    for (const item of MADE_ITEMS) if (MADE[item].use === 'eat') expect(foodOf(item), item).not.toBeNull();
    for (const m of MAKINGS) if (m.cooked) expect(foodOf(m.gives as ItemType), String(m.gives)).not.toBeNull();
  });
  it('the shapes are whole and of their size', () => {
    for (const [make, most] of [[mushroomShape, 0.13], [berriesShape, 0.17], [fishShape, 0.34]] as const) {
      const g = make(), size = new THREE.Vector3();
      for (const v of g.attributes.position.array) expect(Number.isFinite(v)).toBe(true);
      g.computeBoundingBox(); g.boundingBox!.getSize(size);
      expect(Math.max(size.x, size.y, size.z)).toBeLessThan(most);
      expect(Math.max(size.x, size.y, size.z)).toBeGreaterThan(most * 0.6);
    }
  });
});
