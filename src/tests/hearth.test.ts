import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ItemType } from '@/types';
import { playerState } from '@core/player/PlayerState';
import { resettleWorld } from '@/state/resettle';
import { useInventoryStore } from '@/state/InventoryStore';
import { hearths } from '@features/making/fires';
import { BODY, HEARTH, atMouth, burnDown, burning, chimneyFor, facing, finished, hearthsKey, keepsFor, newHearth, roomFor, smokeOf, stoke, stonesIn, type HearthState } from '@features/hearth/hearth';
import { hearthShape } from '@features/hearth/hearthShape';
import { hearthsBuilt, readHearth, type Room } from '@features/hearth/hearths';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';

vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
const kept = new Map<string, string>(), said: string[] = [];
vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: (e: CustomEvent) => { if (e.type === 'vc-hud-note') said.push(e.detail.text); return true; } });

const at = new THREE.Vector3(3, 20, 4), eye = new THREE.Vector3(3, 21.6, 7);
const room = (roof = 0, seat?: string): Room => ({ seat: (g) => seat ?? { at: g.clone(), turn: 0 }, roofOver: () => roof });
const stones = () => useInventoryStore.getState().getItemCount(ItemType.STONE);
const give = (item: ItemType, n: number) => useInventoryStore.getState().addItem(item, n);
const done = (over: Partial<HearthState> = {}): HearthState => ({ ...newHearth(), built: HEARTH.rounds, ...over });

describe('a hearth', () => {
  it('burns long enough to be laid, lives on wood from the first round on, and goes to sleep once', () => {
    const h = newHearth();
    for (let i = 0; i < 400; i++) expect(burnDown(h, 1)).toBe(false);
    expect(burning(h)).toBe(true);
    for (let i = 0; i < 400; i++) burnDown(h, 1);
    expect(burning(h), 'half a hearth is no better than a whole one').toBe(false);
    const d = done({ fuel: 10 }); let slept = 0;
    for (let i = 0; i < 40; i++) if (burnDown(d, 0.5)) slept++;
    expect([slept, burning(d), smokeOf(d)]).toEqual([1, false, 0]);
    stoke(d, HEARTH.stick);
    expect(burning(d)).toBe(true); expect(smokeOf(d)).toBeGreaterThan(0.4);
  });
  it('is fed for a good while by a log, never with what was shaped for a build, and has an end to its room', () => {
    expect(keepsFor({ kind: 'log', length: 1.5 })).toBeGreaterThan(HEARTH.stick * 2);
    expect(keepsFor({ kind: 'door', length: 2 })).toBe(0);
    const d = done({ fuel: 0 }); let n = 0;
    while (roomFor(d, HEARTH.stick)) { stoke(d, HEARTH.stick); n++; }
    expect(n).toBeGreaterThan(10); expect(d.fuel).toBeLessThanOrEqual(HEARTH.most);
  });
  it('sends its chimney over whatever roof there is', () => {
    expect(chimneyFor(0)).toBe(HEARTH.least);
    for (const roof of [2.1, 3.07, 5.5]) { expect(chimneyFor(roof)!).toBeGreaterThanOrEqual(roof + HEARTH.over); expect(chimneyFor(roof)!).toBeLessThan(roof + HEARTH.over + 0.26); }
    expect(chimneyFor(8.6)).toBeNull();
  });
  it('stands square to a wall, on the side one looks from', () => {
    expect(facing(0.3, null)).toBe(0.3);
    for (const wall of [0.2, 1.9]) for (let eye1 = -3; eye1 < 3; eye1 += 0.4) {
      const turn = facing(eye1, wall);
      expect(Math.abs(Math.sin(2 * (turn - wall)))).toBeLessThan(1e-9);
      expect(Math.cos(turn - eye1)).toBeGreaterThan(0.7);
    }
  });
  it('is built of whole numbers: stones within its walls, an open mouth, no more points than it needs', () => {
    for (const [rounds, top] of [[1, 2.6], [2, 2.6], [3, 2.6], [3, HEARTH.tallest]] as const) {
      const g = hearthShape(rounds, top), p = g.attributes.position; let high = 0, low = 0, mouth = 0;
      expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
      expect(Array.from(g.attributes.normal.array).every(Number.isFinite)).toBe(true);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i); high = Math.max(high, y);
        expect(Math.abs(x), 'what is kept free for it').toBeLessThan(BODY.wide + 0.01); expect(z).toBeGreaterThan(BODY.behind - 0.01);
        low = Math.min(low, y);
        if (Math.abs(x) < BODY.mouth - 0.06 && y > 0.1 && y < BODY.lintel - 0.06 && z > BODY.inner + 0.07 && z < BODY.front) mouth++;
      }
      expect(mouth, 'nothing in the mouth').toBe(0); expect(low).toBeLessThan(-BODY.foot + 0.03);
      expect(hearthShape(rounds, top, true).attributes.position.count, 'plain from afar').toBeLessThan(p.count / 5);
      if (rounds === 3) { expect(high).toBeGreaterThan(top - 0.1); expect(high).toBeLessThan(top + 0.2); }
      expect(p.count).toBeLessThan(90_000);
    }
  });
});

describe('hearths in the world', () => {
  let release = () => {};
  beforeEach(() => {
    release(); kept.clear(); said.length = 0;
    Object.assign(playerState, { x: 3, y: 20.9, z: 7 });
    const pack = useInventoryStore.getState(); pack.removeItem(ItemType.STONE, stones()); pack.removeItem(ItemType.STICK, pack.getItemCount(ItemType.STICK));
    release = hearthsBuilt.bind(1, 'DEFAULT');
  });
  const lay = (roof = 0) => { hearthsBuilt.begin('fire', at, eye, room(roof)); hearthsBuilt.begin('fire', at, eye, room(roof)); const h = hearthsBuilt.all[0]; for (let i = 1; i < HEARTH.rounds; i++) hearthsBuilt.use(h, ItemType.STONE, room(roof)); return h; };

  it('are only offered by the first click, and laid by the second', () => {
    give(ItemType.STONE, 12);
    hearthsBuilt.begin('a', at, eye, room());
    expect([hearthsBuilt.all.length, stones()]).toEqual([0, 12]);
    hearthsBuilt.begin('a', at, eye, room());
    expect([hearthsBuilt.all.length, stones()]).toEqual([1, 8]);
  });
  it('take nothing where there is no room, too few stones, or somebody stands in the way', () => {
    give(ItemType.STONE, 3);
    hearthsBuilt.begin('b', at, eye, room()); hearthsBuilt.begin('b', at, eye, room());
    expect([hearthsBuilt.all.length, stones()]).toEqual([0, 3]);
    give(ItemType.STONE, 5);
    hearthsBuilt.begin('b', at, eye, room(0, 'No room'));
    expect([hearthsBuilt.all.length, stones(), said.at(-1)]).toEqual([0, 8, 'No room']);
    Object.assign(playerState, { x: 3.5, z: 4.2 });
    hearthsBuilt.begin('b', at, eye, room());
    expect([hearthsBuilt.all.length, stones()]).toEqual([0, 8]);
  });
  it('get a chimney through the roof, warm and cook like a fire, and are there again after a reload', () => {
    give(ItemType.STONE, 12);
    const h = lay(3.1);
    expect(finished(h.state)).toBe(true); expect(h.state.top).toBeGreaterThan(3.8); expect(stones()).toBe(0);
    expect(hearths()).toHaveLength(1);
    h.state.fuel = 0; expect(hearths()).toHaveLength(0); expect(hearths(true)).toHaveLength(1);
    give(ItemType.STICK, 1); hearthsBuilt.use(h, ItemType.STICK, room(3.1));
    expect(hearths()).toHaveLength(1);
    release(); expect(kept.has(hearthsKey(1, 'DEFAULT'))).toBe(true);
    release = hearthsBuilt.bind(1, 'DEFAULT');
    expect(hearthsBuilt.all[0].state).toMatchObject({ built: 3, top: h.state.top, roof: 3.1 });
    expect(hearthsBuilt.all[0].state.fuel).toBeCloseTo(HEARTH.stick, 0);
  });
  it('grow through a roof that is built later, for a few stones more, and say when there is nothing to do', () => {
    give(ItemType.STONE, 12 + HEARTH.higher + 2);
    const h = lay();
    hearthsBuilt.use(h, ItemType.STONE, room());
    expect([h.state.top, stones()]).toEqual([HEARTH.least, HEARTH.higher + 2]);
    hearthsBuilt.use(h, ItemType.STONE, room(3.1));
    expect(h.state.top).toBeGreaterThan(3.8); expect(stones()).toBe(2);
  });
  it('let everything pass that is not for a fire: one eats and hangs lamps there', () => {
    give(ItemType.STONE, 12);
    const h = lay();
    for (const hand of [ItemType.ROAST, ItemType.TORCH, ItemType.GLASSLAMP, ItemType.BAG]) expect(hearthsBuilt.use(h, hand, room())).toBe(false);
    for (const hand of [null, ItemType.STONE]) expect(hearthsBuilt.use(h, hand, room())).toBe(true);
  });
  it('take a log at their mouth, and never through the chimney', () => {
    give(ItemType.STONE, 12);
    const h = lay(), log = { kind: 'log' as const, length: 1.5 }, on = (x: number, y: number, z: number) => hearthsBuilt.takes(h, log, h.at.clone().add(new THREE.Vector3(x, y, z)));
    expect(on(0, 0.4, -0.2)).toBe(true); expect(on(0.6, 0.4, 0.4)).toBe(true);
    expect(on(0, 2.2, 0.06)).toBe(false); expect(on(0.76, 0.5, 0)).toBe(false); expect(on(0, 0.5, -0.5)).toBe(false);
    expect(atMouth(0, 1.4, 0.4)).toBe(false);
  });
  it('give back every stone, those of a raised chimney too', () => {
    give(ItemType.STONE, 12 + HEARTH.higher);
    const h = lay();
    hearthsBuilt.use(h, ItemType.STONE, room(3.1));
    expect(stones()).toBe(0); expect(stonesIn(h.state)).toBe(12 + HEARTH.higher + 1);
    release(); release = hearthsBuilt.bind(1, 'DEFAULT');
    const before = usePhysicsItemStore.getState().items.length;
    hearthsBuilt.breakDown(hearthsBuilt.all[0]);
    expect(usePhysicsItemStore.getState().items.length - before).toBe(12 + HEARTH.higher + 1);
  });
  it('are read again from any save, and never as something that is none', () => {
    expect(readHearth({})).toBeNull();
    expect(readHearth({ id: 'x', p: [1, 2, NaN] })).toBeNull();
    expect(readHearth({ id: 'x', p: [1, 2, 3], built: 99, fuel: -5 })).toMatchObject({ built: 3, fuel: 0, top: HEARTH.least, turn: 0 });
  });
  it('move with the rest of a homestead when the land is another', () => {
    kept.set(hearthsKey(5, 'DEFAULT'), JSON.stringify([{ id: 'h', gen: 1, p: [10, 90, 10], turn: 0, built: 3, fuel: 5, top: 2.6, roof: 0 }]));
    resettleWorld('DEFAULT', 5, () => 30, false);
    const [h] = JSON.parse(kept.get(hearthsKey(5, 'DEFAULT'))!);
    expect(h.gen).toBeGreaterThan(1); expect(h.p[1]).toBe(30); expect(h.built).toBe(3);
  });
});
