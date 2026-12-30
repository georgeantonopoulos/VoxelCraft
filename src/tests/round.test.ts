import { describe, expect, it } from 'vitest';
import { updateFox } from '@features/creatures/wildlife/hunting';
import { dryWay } from '@features/creatures/wildlife/needs';
import { layRound } from '@features/creatures/wildlife/round';
import { WAYS } from '@features/creatures/wildlife/ways';
import { makeAgent, type Group } from '@features/creatures/wildlife/wildlifeSim';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

const R = WAYS.fox.round!;
describe("the fox's round", () => {
  it('is a ring of places on dry land, each with a way to the next and home', () => {
    let laid = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { world } = makeWood(seed, 300), o = layRound(R, 0, 0, world, dryWay, mulberry32(seed));
      if (!o) continue;
      laid++;
      o.at.forEach((p, i) => { const q = o.at[(i + 1) % o.at.length]; expect(world.waterAt(p.x, p.z)).toBeNull(); expect(dryWay(p.x, p.z, q.x, q.z, world)).toBe(true); });
    }
    expect(laid).toBeGreaterThan(6);
  });
  it('it goes it again and again, and passes where it has passed', () => {
    let rounds = 0, passed = 0, places = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { world } = makeWood(seed, 300), rand = mulberry32(seed * 5), g: Group = { kind: 'fox', state: 'graze', timer: 2, tx: 0, ty: 0, tz: 0, members: [makeAgent(0, world.groundAt(0, 0), 0, 0, rand)] }, [fox] = g.members;
      const near = new Map<number, number>(); let was = -1, at = g.needs?.round;
      for (let t = 0; t < 900; t += 1 / 30) {
        updateFox(g, 1 / 30, { x: 900, y: 0, z: 900, speed: 0 }, world, rand);
        const o = g.needs?.round;
        if (o !== at) { at = o; near.clear(); was = -1; }
        const k = o ? o.at.findIndex((p) => Math.hypot(p.x - fox.x, p.z - fox.z) < 3.2) : -1;
        if (k >= 0 && k !== was) { near.set(k, (near.get(k) ?? 0) + 1); was = k; }
      }
      rounds += at?.laps ?? 0; places += at?.at.length ?? 0; passed += [...near.values()].filter((n) => n > 1).length;
    }
    expect(rounds).toBeGreaterThanOrEqual(6); expect(passed / places).toBeGreaterThan(0.6);
  });
});
