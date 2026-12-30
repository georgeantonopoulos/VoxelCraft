import { isSeed } from '@features/garden/garden';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@/constants';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useWorldStore } from '@/state/WorldStore';
import { MATERIAL_IDS, savedMaterials, useMaterialsStore } from '@/state/MaterialsStore';
import { initializeNoise } from '@core/math/noise';
import { AGAINST_WATER } from '@features/terrain/logic/buoyancy';
import { weightOf } from '@features/interaction/logic/pickup';
import { COUNT_KEYS, getItemMetadata } from '@features/interaction/logic/ItemRegistry';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { KILN } from '@features/kiln/kiln';
import { FORAGE_TUNING, placesIn, type ForageLand } from '@features/making/forage';
import { FORAGE, FORAGE_KINDS, MADE, MADE_ITEMS, MAKINGS, isSet, madeKey, missing, oneOf, type AtHand, foundLine, sawnLine } from '@features/making/makings';
import { placeOn, setThingAhead } from '@features/making/setting';
import { Wounds, WOUND } from '@features/making/resin';
import { pull } from '@features/making/wind';

const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const pouch = (has: Partial<Record<string, number>>, pack: Partial<Record<string, number>> = {}, edge = false): AtHand => ({ pouch: (id) => has[id] ?? 0, pack: (i) => pack[i] ?? 0, edge, fire: false });

describe('the table of finds and makings', () => {
  it('every find goes into the pouch, is saved, and is good for something', () => {
    for (const kind of FORAGE_KINDS) {
      expect(MATERIAL_IDS).toContain(kind);
      expect(savedMaterials(useMaterialsStore.getState())).toHaveProperty(kind);
      expect(MAKINGS.some((m) => kind in m.of) || kind in KILN.bar, `${kind} makes nothing`).toBe(true);
      expect(FORAGE[kind].first.length).toBeLessThan(90);
      expect(existsSync(new URL(`../assets/items/${kind}.webp`, import.meta.url)), `picture of ${kind}: node scripts/hyperreal/item-pictures.mjs ${kind}`).toBe(true);
    }
  });

  it('every made thing is carried, floats or sinks, weighs something, has a picture and can be made', () => {
    for (const item of MADE_ITEMS) {
      expect(COUNT_KEYS).toContain(madeKey(item));
      expect(useInventoryStore.getState()).toHaveProperty(madeKey(item));
      expect(getItemMetadata(item)?.name).toBe(MADE[item].name);
      expect(AGAINST_WATER).toHaveProperty(item);
      expect(weightOf(item)).toBe(MADE[item].weight);
      // What grows is found, everything else is made in one way, and says what to do next.
      const found = foundLine(item) ?? sawnLine(item), ways = MAKINGS.filter((m) => m.gives === item);
      expect(ways, item).toHaveLength(found ? 0 : 1);
      const next = found ?? ways[0].next;
      if (MADE[item].use === 'tie') expect(next, item).toMatch(/^Tie it to a stick/);
      else expect(next, `${item} does not say what to do next`).toContain('{use}');
      expect(existsSync(new URL(`../assets/items/${item}.webp`, import.meta.url)), `picture of ${item}: node scripts/hyperreal/item-pictures.mjs ${item}`).toBe(true);
    }
  });

  it('everything says what it is for, and the sketchbook shows all of it', () => {
    const book = src('ui/grove/Sketchbook.tsx');
    expect(book).toContain('MAKINGS');
    for (const m of MAKINGS) { expect(m.does.length).toBeGreaterThan(10); expect(Object.keys(m.of).length).toBeGreaterThan(0); }
  });

  it('what is emptied is forgotten with its world', () => {
    expect(src('state/savedWorlds.ts')).toContain('vc-forage-v1-');
  });
});

describe('making', () => {
  const chime = MAKINGS.find((m) => m.gives === ItemType.CHIME)!, whistle = MAKINGS.find((m) => m.gives === ItemType.WHISTLE)!;
  it('is named with the right little word', () => {
    const said = MADE_ITEMS.map((i) => oneOf(MADE[i].name.toLowerCase()));
    expect(said).toContain('an antler whistle');
    expect(said).toContain('a shell chime');
    for (const s of said) expect(s).not.toMatch(/^a [aeiou]|^an [^aeiou]/);
    expect(src('features/making/atHand.ts')).toContain('Enough for ${oneOf(');
  });

  it('says what is missing in plain words', () => {
    expect(missing(chime, pouch({ shell: 3 }))).toEqual(['1 shell more', '1 fibre more', 'a stick']);
    expect(missing(chime, pouch({ shell: 1, fibre: 1 }, { stick: 1 }))).toEqual(['3 shells more']);
    expect(missing(whistle, pouch({ antler: 1 }))).toEqual(['a flint to carve with']);
    expect(missing(whistle, pouch({ antler: 1 }, {}, true))).toEqual([]);
  });
});

describe('the pouch', () => {
  it('reads an old save that knows none of the finds', () => {
    useMaterialsStore.getState().load({ copper: 3, hinges: 1, fibre: 2, mined: 4 });
    const s = savedMaterials(useMaterialsStore.getState());
    expect(s).toMatchObject({ copper: 3, hinges: 1, fibre: 2, mined: 4, resin: 0, feather: 0, shell: 0, antler: 0 });
    useMaterialsStore.getState().load(null as never);
  });
});

describe('where finds lie', () => {
  beforeEach(() => initializeNoise(1234));
  const trees = Float32Array.from([
    8, 12, 8, TreeType.OAK, 1, 20, 12, 9, TreeType.PINE, 1.1, 15, 12, 25, TreeType.OAK, 0.9, 27, 12, 27, TreeType.CACTUS, 1,
  ]);
  const wood: ForageLand = { trees, height: () => 12, birds: () => 1, deer: () => 1, sea: () => 0 };
  const all = (land: ForageLand, times: (k: string) => number = () => 0) => {
    const out = [];
    for (let cx = -6; cx < 6; cx++) for (let cz = -6; cz < 6; cz++) out.push(...placesIn(cx, cz, land, times));
    return out;
  };

  it('the same land lays them in the same places', () => {
    expect(all(wood)).toEqual(all(wood));
  });
  it('feathers lie under a tree, never under a cactus; antlers are rare', () => {
    const found = all(wood), feathers = found.filter((p) => p.kind === 'feather'), antlers = found.filter((p) => p.kind === 'antler');
    expect(feathers.length).toBeGreaterThan(100);
    for (const p of [...feathers, ...antlers]) {
      const cx = Math.floor(p.x / 32) * 32, cz = Math.floor(p.z / 32) * 32;
      let near = 99;
      for (let o = 0; o < 15; o += 5) for (const dx of [-32, 0, 32]) for (const dz of [-32, 0, 32]) near = Math.min(near, Math.hypot(cx + dx + trees[o] - p.x, cz + dz + trees[o + 2] - p.z));
      expect(near).toBeLessThan(2.6);
    }
    expect(antlers.length).toBe(16); // one in each block of nine chunks
    expect(found.some((p) => p.kind === 'shell')).toBe(false);
  });
  it('nothing falls where no bird or deer lives; mushrooms and seeds ask for neither, only for a tree', () => {
    const left = all({ ...wood, birds: () => 0, deer: () => 0 });
    expect(left.length).toBeGreaterThan(5);
    expect(left.every((p) => p.kind === 'mushroom' || isSeed(p.kind))).toBe(true);
  });
  it('shells lie by the water, together', () => {
    const shore: ForageLand = { trees: undefined, height: (x) => WATER_LEVEL + (x - 5) * 0.12, birds: () => 1, deer: () => 1, sea: () => 0 };
    const found = all(shore);
    expect(found.length).toBeGreaterThan(8);
    for (const p of found) { const h = shore.height(p.x, 0) - WATER_LEVEL; expect(h).toBeGreaterThan(-0.01); expect(h).toBeLessThan(0.76); }
  });
  it('a great shell is not common, not hard to find, and only the sea gives it', () => {
    const shore: ForageLand = { trees: undefined, height: (x) => WATER_LEVEL + (((x % 32) + 32) % 32 - 5) * 0.12, birds: () => 0, deer: () => 0, sea: () => 1 };
    const great = all(shore).filter((p) => p.kind === ItemType.CONCH);
    // Of 144 pieces of shore.
    expect(great.length).toBeGreaterThan(12);
    expect(great.length).toBeLessThan(36);
    for (const p of great) { const h = shore.height(p.x, 0) - WATER_LEVEL; expect(h).toBeGreaterThan(0.19); expect(h).toBeLessThan(1.31); }
    expect(all({ ...shore, sea: () => 0 }).some((p) => p.kind === ItemType.CONCH)).toBe(false);
  });
  it('tinstones lie in the shallows of a brook, now and then by a river, never by the sea', () => {
    const shallows = [{ x: 4, z: 5 }, { x: 9, z: 7 }, { x: 14, z: 11 }], tin = (land: ForageLand) => all(land).filter((p) => p.kind === 'tinstone');
    const brook = tin({ ...wood, shallows });
    expect(brook.length).toBeGreaterThan(144);
    for (const p of brook) expect(shallows).toContainEqual({ x: p.x, z: p.z });
    expect(tin(wood)).toHaveLength(0);
    const river: ForageLand = { trees: undefined, height: (x) => WATER_LEVEL + (((x % 32) + 32) % 32 - 5) * 0.12, birds: () => 0, deer: () => 0, sea: () => 0 };
    expect(tin(river).length).toBeGreaterThan(20);
    expect(tin(river).length).toBeLessThan(brook.length / 2);
    expect(tin({ ...river, sea: () => 1 })).toHaveLength(0);
  });
  it('an emptied place gets something new, elsewhere; the others stay', () => {
    const before = all(wood), one = before.find((p) => p.kind === 'feather')!;
    const after = all(wood, (k) => (k === one.key ? 1 : 0));
    const again = after.find((p) => p.key === one.key);
    if (again) expect(Math.hypot(again.x - one.x, again.z - one.z)).toBeGreaterThan(0.1);
    expect(after.filter((p) => p.key !== one.key)).toEqual(before.filter((p) => p.key !== one.key));
    expect(FORAGE_TUNING.bare).toBeGreaterThan(5 * 60 * 1000);
  });
});

describe('resin', () => {
  it('a cut pine gives a little, and more only after its wound has closed', () => {
    const w = new Wounds();
    const got = Array.from({ length: 6 }, () => w.bleeds('a', 1000)).filter(Boolean).length;
    expect(got).toBe(WOUND.lumps);
    expect(w.bleeds('b', 1000)).toBe(true);
    // Opened again from its save, the tree is as dry as it was.
    const again = new Wounds();
    again.kept.load(JSON.parse(JSON.stringify(w.kept.all)));
    expect(again.bleeds('a', 2000)).toBe(false);
    expect(w.bleeds('a', 1000 + WOUND.closes + 1)).toBe(true);
  });
});

describe('setting things in place', () => {
  const at = new THREE.Vector3(3, 5, 2), look = new THREE.Vector3(0, 0, -1);
  const on = (item: Parameters<typeof placeOn>[0], n: [number, number, number]) => placeOn(item, at, new THREE.Vector3(...n), look);
  it('a chime hangs from below and from the side, never on the ground', () => {
    expect(on(ItemType.CHIME, [0, -1, 0])).toMatchObject({ held: 'under' });
    const side = on(ItemType.CHIME, [0, 0, 1]);
    expect(side).toMatchObject({ held: 'side' });
    // Clear of the wall, facing out of it.
    if (typeof side !== 'string') { expect(side.position.z).toBeGreaterThan(at.z + 0.1); expect(new THREE.Vector3(0, 0, 1).applyQuaternion(side.rotation).z).toBeCloseTo(1); }
    expect(typeof on(ItemType.CHIME, [0, 1, 0])).toBe('string');
  });
  it('a cage also stands; a marker only stands; a torch goes anywhere', () => {
    expect(on(ItemType.LANTERN, [0, 1, 0])).toMatchObject({ held: 'ground' });
    expect(on(ItemType.MARKER, [0, 1, 0])).toMatchObject({ held: 'ground' });
    expect(typeof on(ItemType.MARKER, [1, 0, 0])).toBe('string');
    expect(on(ItemType.PITCH, [1, 0, 0])).toMatchObject({ held: 'side' });
    expect(isSet(ItemType.WHISTLE)).toBe(false);
  });
});

describe('wind', () => {
  it('pulls harder under a dark sky, and never beyond its strength', () => {
    expect(pull(0.5, 1)).toBeGreaterThan(pull(0.5, 0) + 0.2);
    expect(pull(1, 1)).toBe(1);
    expect(pull(0, 0)).toBeLessThan(0.1);
  });
});

describe('what hangs on a wall', () => {
  it('is reached from its own side only, however thin the wall', () => {
    const q = new THREE.Quaternion(); // it faces +Z
    useWorldStore.getState().addEntity({ id: 'far-side', type: ItemType.CHIME, position: new THREE.Vector3(0, 1.5, 0), rotation: q, held: 'side' });
    const from = (z: number) => setThingAhead(new THREE.Vector3(0, 1.5, z), new THREE.Vector3(0, 0, -Math.sign(z)), 3)?.thing.id;
    expect(from(1.2)).toBe('far-side');
    expect(from(-1.2)).toBeUndefined();
    useWorldStore.getState().removeEntity('far-side');
  });
});
