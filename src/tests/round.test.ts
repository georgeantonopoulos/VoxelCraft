import { describe, expect, it } from 'vitest';
import { updateFox } from '@features/creatures/wildlife/hunting';
import type { Solid } from '@features/creatures/wildlife/going';
import { dryWay } from '@features/creatures/wildlife/needs';
import { endLeg, layRound, type Round } from '@features/creatures/wildlife/round';
import { WAYS } from '@features/creatures/wildlife/ways';
import { makeAgent, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { makeWood } from './goingWood';
import { mulberry32 } from './random';

const R = WAYS.fox.round!, FAR: PlayerInfo = { x: 900, y: 0, z: 900, speed: 0 };
interface Told { round: Round | undefined; order: number[]; early: boolean }
/** One fox for so long. Where it has been is measured here, by where it stands, not asked of the round. */
const live = (seed: number, seconds: number, world: WildlifeWorld, who: (r: Round | undefined, fox: { x: number; z: number }) => PlayerInfo = () => FAR): Told => {
  const rand = mulberry32(seed * 5), g: Group = { kind: 'fox', state: 'graze', timer: 2, tx: 0, ty: 0, tz: 0, members: [makeAgent(0, world.groundAt(0, 0), 0, 0, rand)] }, [fox] = g.members;
  let at = g.needs?.round, order: number[] = [], early = false;
  for (let t = 0; t < seconds; t += 1 / 30) {
    updateFox(g, 1 / 30, who(at, fox), world, rand);
    const o = g.needs?.round;
    if (o !== at) { at = o; order = []; }
    const k = o ? o.at.findIndex((p) => Math.hypot(p.x - fox.x, p.z - fox.z) < 3.2) : -1;
    if (k >= 0 && k !== order[order.length - 1]) order.push(k);
    if (o?.laps && new Set(order).size < o.at.length / 2) early = true;
  }
  return { round: at, order, early };
};

describe("the fox's round", () => {
  it('is a ring on dry land with a way home, away from who stands there', () => {
    let laid = 0;
    const free = (p: { x: number; z: number }) => Math.hypot(p.x - 20, p.z - 20) > 12;
    for (let seed = 1; seed <= 12; seed++) {
      const { world } = makeWood(seed, 300), o = layRound(R, 0, 0, free, world, dryWay, mulberry32(seed));
      if (!o) continue;
      laid++;
      o.at.forEach((p, i) => { const q = o.at[(i + 1) % o.at.length]; expect(world.waterAt(p.x, p.z)).toBeNull(); expect(free(p)).toBe(true); expect(dryWay(p.x, p.z, q.x, q.z, world)).toBe(true); });
    }
    expect(laid).toBeGreaterThan(6);
  });
  it('keeps to the edge of the wood', () => {
    // Against the same lands where nobody tells it how thick the trees stand.
    const wooded = (x: number): number => Math.min(1, Math.max(0, 0.5 + x / 30)), off = (told: boolean): number => {
      let sum = 0, n = 0;
      for (let seed = 1; seed <= 40; seed++) { const { world } = makeWood(seed, 300); if (told) world.wooded = wooded; for (const p of layRound(R, 0, 0, () => true, world, dryWay, mulberry32(seed))?.at ?? []) { n++; sum += Math.abs(wooded(p.x) - 0.4); } }
      return sum / n;
    };
    expect(off(true)).toBeLessThan(off(false) * 0.92);
  });
  it('it goes from place to place in turn, and comes round again', () => {
    let steps = 0, inTurn = 0, again = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { round, order, early } = live(seed, 1200, makeWood(seed, 300).world), n = round?.at.length ?? 1;
      for (let i = 1; i < order.length; i++) { steps++; if ((order[i] - order[i - 1] + n) % n === 1) inTurn++; }
      if (order.length > n) again++;
      expect(early, `seed ${seed}`).toBe(false);
    }
    expect(inTurn / steps).toBeGreaterThan(0.75); expect(again).toBeGreaterThanOrEqual(4);
  });
  it('with somebody standing by one of the places it does not go to and fro between two others', () => {
    for (let seed = 1; seed <= 8; seed++) {
      let p: PlayerInfo | undefined;
      const { order, early } = live(seed, 1200, makeWood(seed, 300).world, (r) => (p ??= r && { x: r.at[2].x, y: 0, z: r.at[2].z, speed: 0 }) ?? FAR);
      let toAndFro = 0, most = 0;
      for (let i = 2; i < order.length; i++) most = Math.max(most, toAndFro = order[i] === order[i - 2] ? toAndFro + 1 : 0);
      expect(most, `seed ${seed}: ${order.join(' ')}`).toBeLessThan(4); expect(early, `seed ${seed}`).toBe(false);
    }
  });
  it('counts a round when it has gone one, whatever the number of places', () => {
    for (const n of [4, 5, 6]) {
      const o: Round = { at: Array.from({ length: n }, (_, k) => ({ x: k * 10, z: 0 })), next: 1, been: Array.from({ length: n }, (_, k) => !k), missed: Array(n).fill(0), legs: 1, laps: 0, vain: 0 };
      for (let leg = 1; leg <= n * 4; leg++) { endLeg(o, true); expect(o.laps, `${n} places, ${leg} legs`).toBe(Math.floor((leg + 1) / n)); }
    }
  });
  it('gives up a place that has been walled in', () => {
    let walled = 0, tries = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { world } = makeWood(seed, 300), open = world.solids!, walls: Solid[] = [];
      let last = 0, now: Round | undefined, house: { x: number; z: number } | undefined;
      world.solids = (x, z, reach, out) => { open(x, z, reach, out); out.push(...walls); return out; };
      live(seed, 2400, world, (r) => {
        now = r;
        if (!house && r && r.next === 1) {
          house = r.at[3]; walled++;
          const { x, z } = house, y = world.groundAt(x, z), c = [[-4, -4], [4, -4], [4, 4], [-4, 4]];
          c.forEach(([a, b], i) => { const [p, q] = c[(i + 1) % 4]; walls.push({ ax: x + a, az: z + b, bx: x + p, bz: z + q, r: 0.2, low: y - 2, top: y + 3 }); });
        }
        const k = house && now ? now.at.indexOf(house as Round['at'][number]) : -1, missed = k >= 0 ? now!.missed[k] : 0;
        if (missed > last) tries++;
        last = missed;
        return FAR;
      });
    }
    expect(walled).toBeGreaterThan(3); expect(tries).toBeGreaterThan(0); expect(tries).toBeLessThanOrEqual(walled * 2);
  });
});
