import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GEN_VERSION } from '@/constants';
import { ItemType, MaterialType } from '@/types';
import { playerState } from '@core/player/PlayerState';
import { resettle } from '@/state/resettle';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { getToolCapabilities } from '@features/interaction/logic/ToolCapabilities';
import { KILN, alight, barsFrom, blowTo, charge, burn, burnsFor, closed, feed, fill, hot, kilnsKey, newKiln, pourOf, raise, roomForWood, scoopOf, strength, type KilnState } from '@features/kiln/kiln';
import { clayAt } from '@features/kiln/kilnShape';
import { kilns, readKiln } from '@features/kiln/kilns';
import { intoBag, outOfBag, poured } from '@features/kiln/bag';

const kept = new Map<string, string>();
vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true });

const pouch = () => useMaterialsStore.getState();
const holds = (what: 'sand' | 'earth' | 'glass', n: number) => useMaterialsStore.setState({ [what]: n });
const shut = (over: Partial<KilnState> = {}): KilnState => ({ ...newKiln(), built: KILN.rounds, ...over });
const pass = (k: KilnState, seconds: number) => { const said: string[] = []; for (let t = 0; t < seconds; t += 0.25) { const w = burn(k, 0.25); if (w) said.push(w); } return said; };
const at = new THREE.Vector3(3, 20, 4), eye = new THREE.Vector3(3, 21.6, 7);

describe('a kiln', () => {
  it('is closed after three rounds, and only then gets hot', () => {
    const k = newKiln();
    expect(pass(k, 60)).toEqual([]);
    expect(alight(k)).toBe(true);
    raise(k); expect(closed(k)).toBe(false);
    raise(k); expect(closed(k)).toBe(true);
  });
  it('melts sand once it is white hot, and never cold', () => {
    const cold = shut({ fuel: 0, heat: 0, sand: 4 });
    pass(cold, 300);
    expect(cold.glass).toBe(0);
    const k = shut({ sand: 0 });
    fill(k, 9); feed(k, 200);
    expect(k.sand).toBe(KILN.sand);
    expect(pass(k, 120)).toEqual(['hot', 'glass']);
    expect([k.sand, k.glass]).toEqual([0, KILN.sand]);
    expect(fill(k, 3)).toBe(0); // The glass is in the way.
  });
  it('melts copper and tinstone into bronze, never together with sand', () => {
    const k = shut();
    expect(barsFrom(k, 2, 5)).toBe(0);
    expect(barsFrom(k, 9, 0)).toBe(0);
    expect(barsFrom(k, 99, 99)).toBe(KILN.bars);
    charge(k, 2); feed(k, 200);
    expect(fill(k, 4)).toBe(0);
    expect(pass(k, 120)).toEqual(['hot', 'bronze']);
    expect([k.ore, k.bronze, k.glass]).toEqual([0, 2, 0]);
    expect(barsFrom(k, 99, 99)).toBe(0); // What is ready is in the way.
    expect(barsFrom(shut({ sand: 1 }), 99, 99)).toBe(0);
    expect(barsFrom(shut({ glass: 1 }), 99, 99)).toBe(0);
  });
  it('is worth its wood: two sticks are enough for the first glass', () => {
    const k = shut({ sand: 4 });
    feed(k, 2 * KILN.stick);
    pass(k, 200);
    expect(k.glass).toBe(4);
  });
  it('goes out, cools, and burns no doors', () => {
    const k = shut({ heat: 1, fuel: 5 });
    expect(pass(k, 10)).toEqual(['out']);
    expect(hot(k)).toBe(true);
    pass(k, KILN.cools);
    expect(k.heat).toBe(0);
    for (const shaped of [{ kind: 'door' }, { kind: 'post' }, { kind: 'roof' }, { kind: 'log', notches: 'one' }] as const) expect(burnsFor({ ...shaped, length: 2 })).toBe(0);
    expect(roomForWood(shut({ fuel: KILN.most - 60 }), burnsFor({ length: 3 }))).toBe(false);
    expect(burnsFor({ length: 3 })).toBeGreaterThan(burnsFor({ kind: 'plank', length: 3 }));
  });
  it('has a way in at the mouth and a way out at the top, and a wall everywhere else', () => {
    const wall = (x: number, y: number, z: number, r = 3) => { for (let t = 0.05; t < 1; t += 0.01) if (clayAt(x * t, y, z * t, r) < 0) return true; return false; };
    expect(wall(0, 0.35, 1)).toBe(false);
    for (const [x, z] of [[1, 0], [-1, 0], [0, -1], [0.7, -0.7]]) expect(wall(x, 0.3, z)).toBe(true);
    for (let y = 0.5; y < 1.3; y += 0.02) expect(clayAt(0, y, 0, 3)).toBeGreaterThan(0);
    expect(wall(1, 0.7, 0, 1)).toBe(false);
  });
});

describe('the bag', () => {
  beforeEach(() => { useInventoryStore.getState().removeItem(ItemType.BAG, 99); holds('sand', 0); holds('earth', 0); });
  it('takes what is dug, while there is a bag and room in it', () => {
    intoBag(MaterialType.SAND);
    expect(pouch().sand).toBe(0);
    useInventoryStore.getState().addItem(ItemType.BAG, 1);
    intoBag(MaterialType.SAND); intoBag(MaterialType.GRASS); intoBag(MaterialType.STONE);
    expect([pouch().sand, pouch().earth]).toEqual([1, 1]);
    for (let i = 0; i < 30; i++) intoBag(MaterialType.DIRT);
    expect(pouch().sand + pouch().earth).toBe(12);
  });
  it('pours like to like, then what is left, then nothing', () => {
    expect(pourOf(MaterialType.SAND, { sand: 1, earth: 1 })).toBe('sand');
    expect(pourOf(MaterialType.STONE, { sand: 1, earth: 1 })).toBe('earth');
    expect(scoopOf(MaterialType.SNOW)).toBeNull();
    holds('sand', 1);
    expect(outOfBag(MaterialType.GRASS)).toBe(MaterialType.SAND);
    poured(MaterialType.SAND);
    expect(outOfBag(MaterialType.GRASS)).toBeNull();
  });
});

describe('kilns in the world', () => {
  let release = () => {};
  beforeEach(() => { release(); kept.clear(); release = kilns.bind(1, 'DEFAULT'); holds('sand', 0); holds('earth', 0); holds('glass', 0); });
  it('are built, fed, filled and emptied with one button', () => {
    kilns.begin('fire', at, eye);
    expect(kilns.all).toHaveLength(0); // No earth.
    holds('earth', 6); holds('sand', 5);
    kilns.begin('fire', at, eye);
    const [k] = kilns.all;
    expect(k.turn).toBeCloseTo(0); // Its mouth looks at whoever built it.
    kilns.use(k, ItemType.STICK);
    expect(k.state.built).toBe(1);
    kilns.use(k, ItemType.BAG); kilns.use(k, ItemType.BAG);
    expect([k.state.built, pouch().earth]).toEqual([3, 0]);
    useInventoryStore.getState().addItem(ItemType.STICK, 2);
    kilns.use(k, ItemType.STICK); kilns.use(k, ItemType.STICK);
    kilns.use(k, ItemType.BAG);
    expect([k.state.sand, pouch().sand]).toEqual([4, 1]);
    for (let i = 0; i < 100; i++) kilns.step(1);
    kilns.use(k, null);
    expect([k.state.glass, pouch().glass]).toEqual([0, 4]);
  });
  it('are there again after a reload, and give back what was in them when they fall', () => {
    holds('earth', 6); holds('sand', 4);
    kilns.begin('fire', at, eye);
    kilns.use(kilns.all[0], ItemType.BAG); kilns.use(kilns.all[0], ItemType.BAG); kilns.use(kilns.all[0], ItemType.BAG);
    release();
    expect(kept.has(kilnsKey(1, 'DEFAULT'))).toBe(true);
    release = kilns.bind(1, 'DEFAULT');
    expect(kilns.all[0].state).toMatchObject({ built: 3, sand: 4 });
    expect(pouch().sand).toBe(0);
    kilns.breakDown(kilns.all[0]);
    expect([kilns.all.length, pouch().sand]).toEqual([0, 4]);
  });
  it('take copper and tinstone, keep them over a reload, and give bronze or what went in', () => {
    const metal = () => { const { copper, tinstone, bronze } = pouch(); return [copper, tinstone, bronze]; };
    holds('earth', 6); useMaterialsStore.setState({ copper: 7, tinstone: 2, bronze: 0 });
    kilns.begin('fire', at, eye);
    for (let i = 0; i < 2; i++) kilns.use(kilns.all[0], ItemType.BAG);
    kilns.use(kilns.all[0], null);
    // The first click only says what would go in.
    expect([kilns.all[0].state.ore, ...metal()]).toEqual([0, 7, 2, 0]);
    kilns.use(kilns.all[0], null);
    expect([kilns.all[0].state.ore, ...metal()]).toEqual([2, 1, 0, 0]);
    release(); release = kilns.bind(1, 'DEFAULT');
    expect(kilns.all[0].state.ore).toBe(2);
    useInventoryStore.getState().addItem(ItemType.STICK, 2);
    kilns.use(kilns.all[0], ItemType.STICK); kilns.use(kilns.all[0], ItemType.STICK);
    for (let i = 0; i < 100; i++) kilns.step(1);
    kilns.use(kilns.all[0], null);
    expect([kilns.all[0].state.bronze, ...metal()]).toEqual([0, 1, 0, 2]);
    useMaterialsStore.setState({ copper: 3, tinstone: 1 });
    kilns.use(kilns.all[0], null);
    kilns.use(kilns.all[0], null);
    expect(metal()).toEqual([0, 0, 2]);
    kilns.breakDown(kilns.all[0]);
    expect(metal()).toEqual([3, 1, 2]);
  });
  it('wall nobody in', () => {
    holds('earth', 6);
    Object.assign(playerState, { x: at.x + 0.5, y: at.y + 0.9, z: at.z });
    kilns.begin('fire', at, eye);
    expect([kilns.all.length, pouch().earth]).toEqual([0, 6]);
    Object.assign(playerState, { x: 0, y: 0, z: 0 });
  });
  it('move with the homestead they belong to when the land changes', () => {
    const kiln = { id: 'k', gen: GEN_VERSION - 1, p: [42, 23, 0] as [number, number, number], turn: 1, built: 3 };
    const out = resettle({ logs: [], objects: { items: [], entities: [{ id: 't', type: ItemType.TORCH, p: [40, 23, 0] }] } as never, place: null, kilns: [kiln] }, (x) => (x < 60 ? 0 : 30));
    const [k] = out.kilns!;
    expect(k).toMatchObject({ gen: GEN_VERSION, built: 3 });
    expect(k.p[1]).toBe(30);
    expect(k.p[0] - out.objects.entities![0].p[0]).toBeCloseTo(2);
  });
  it('are not read from rubbish', () => {
    expect(readKiln({ id: 'a', p: [1, NaN, 2] })).toBeNull();
    expect(readKiln({ id: 'a', p: [1, 2, 3], ore: 99, bronze: -1 })).toMatchObject({ ore: KILN.bars, bronze: 0 });
    expect(readKiln({ id: 'a', p: [1, 2, 3], built: 99, fuel: -4, sand: 1e9 })).toMatchObject({ built: 3, fuel: 0, sand: 4 });
  });
});

describe('knocking a kiln down', () => {
  const blow = (item: ItemType) => blowTo(getToolCapabilities(item));
  it('goes by what is in the hand', () => {
    expect(blow(ItemType.SHOVEL)).toBe(0);
    expect(blowTo(getToolCapabilities(null))).toBe(0);
    expect(blow(ItemType.SHARD)).toBeLessThan(blow(ItemType.PICKAXE));
    expect(Math.ceil(strength(shut()) / blow(ItemType.PICKAXE))).toBe(6);
  });
  it('and no tool brings it down in a stroke or two, a saw of three flakes neither', () => {
    const saw = blowTo({ stoneDamage: 4.5, shatterForce: 1.5 });
    expect(Math.ceil(strength(shut()) / saw)).toBeGreaterThan(4);
    expect(strength(newKiln())).toBeGreaterThan(saw);
  });
  it('and by how much of the wall stands', () => { expect(strength(newKiln())).toBeLessThan(strength(shut())); });
});
