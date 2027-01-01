import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { ANIMAL_PAGES, CAVE_PAGES, FLOWER_PAGES, PLACE_PAGES, inView, journal, newsOf, pagesIn, PAGES, readPrint } from '@features/grove/journal';
import { GAITS } from '@features/terrain/logic/tracks';
import { FLOWER_IDS } from '@features/flora/flowers/flowerKinds';
import { type Group, makeAgent, updateFish } from '@features/creatures/wildlife/wildlifeSim';

const animal = (over = {}) => Object.assign(makeAgent(0, 10, 0, 0, () => 0.5), over);

describe('field notes', () => {
  beforeEach(() => journal.kept.load(null));

  it('has a page and a picture for every animal and every flower', () => {
    const manager = readFileSync('src/features/creatures/wildlife/WildlifeManager.tsx', 'utf8');
    const kinds = [...manager.slice(manager.indexOf('const KINDS'), manager.indexOf('const KIND_LIST')).matchAll(/^ {2}(\w+): \{$/gm)].map((m) => m[1]);
    expect(kinds.length).toBeGreaterThan(5);
    expect(Object.keys(ANIMAL_PAGES).sort()).toEqual([...kinds, 'rootling'].sort());
    expect(Object.keys(FLOWER_PAGES).sort()).toEqual([...FLOWER_IDS].sort());
    for (const id of Object.keys(PAGES)) expect(existsSync(`src/assets/journal/${id}.webp`), id).toBe(true);
  });

  it('asks only for states the animals really have', () => {
    const dir = 'src/features/creatures/wildlife/';
    const sim = readdirSync(dir).map((f) => readFileSync(dir + f, 'utf8')).join('\n');
    const table = readFileSync('src/features/grove/journal.ts', 'utf8');
    const asked = [...table.slice(0, table.indexOf('PLACE_PAGES')).matchAll(/inState\(('[^)]*)\)/g)].flatMap((m) => m[1].match(/\w+/g) ?? []);
    expect(asked.length).toBeGreaterThan(8);
    for (const state of asked) expect(new RegExp(`(state|mode|acts) = [^;]*'${state}'|goes\\('${state}'`).test(sim), state).toBe(true);
  });

  it('asks only for what bats and glow-worms really do', () => {
    const bats = readFileSync('src/features/caves/bats.ts', 'utf8') + readFileSync('src/features/caves/CaveLife.tsx', 'utf8');
    for (const page of Object.values(CAVE_PAGES)) for (const d of page.deeds) {
      expect(bats, d.id).toContain(`'${d.id}'`);
      expect(d.when({ state: d.id, agent: animal() })).toBe(true);
    }
  });

  it('notes the meeting first, then each deed once', () => {
    const stalking = { state: 'stalk', agent: animal() };
    expect(newsOf('fox', stalking)).toEqual({});
    expect(journal.write({ page: 'fox', at: 1 })).toBe(true);
    expect(journal.write({ page: 'fox', at: 2 })).toBe(false);
    expect(newsOf('fox', stalking)?.deed?.id).toBe('stalk');
    journal.write({ page: 'fox', deed: 'stalk', at: 3 });
    expect(newsOf('fox', stalking)).toBeNull();
    expect(newsOf('fox', { state: 'pounce', agent: animal() })).toBeNull(); // still listening
    expect(newsOf('fox', { state: 'pounce', agent: animal({ air: 0.4 }) })?.deed?.id).toBe('pounce');
  });

  it('reads every animal off its tracks, met or not, and never a boot', () => {
    const walkers = Object.values(GAITS).map((g) => g.print);
    expect(new Set(walkers).size).toBe(walkers.length);
    for (const [page, g] of Object.entries(GAITS)) expect(readPrint(g.print)?.page).toBe(page);
    expect(readPrint('boot')).toBeNull();
    journal.write({ page: 'wolf', deed: 'track', at: 1 });
    expect(readPrint('wolf')).toBeNull();
    expect(journal.met('wolf')).toBeUndefined();
    expect(newsOf('wolf', { state: 'walk', agent: animal() })).toEqual({});
  });

  it('keeps what it knows and drops what no longer exists', () => {
    journal.kept.load([{ page: 'deer', at: 1 }, { page: 'dodo', at: 2 }, { page: 'deer', deed: 'sings', at: 3 }, { page: 'deer', deed: 'flee', at: 4 }, { page: 'constructor', at: 5 }, null]);
    expect(journal.kept.all.map((n) => [n.page, n.deed])).toEqual([['deer', undefined], ['deer', 'flee']]);
  });

  it('sees what is near and ahead only', () => {
    const eye = { x: 0, y: 0, z: 0 }, dir = { x: 0, y: 0, z: 1 };
    expect(inView(eye, dir, { x: 0.5, y: 0, z: 5 }, 10)).toBe(true);
    expect(inView(eye, dir, { x: 0, y: 0, z: 12 }, 10)).toBe(false);
    expect(inView(eye, dir, { x: 0, y: 0, z: -5 }, 10)).toBe(false);
    expect(inView(eye, dir, { x: 5, y: 0, z: 5 }, 10)).toBe(false);
  });

  it('every leap of a fish clears the water, and only then is it noted', () => {
    let n = 7;
    const rand = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const a = animal({ y: 3, seed: 0.9 }), g: Group = { kind: 'fish', state: 'swim', timer: 5, tx: 5, ty: 3, tz: 5, members: [a] };
    const lake = { groundAt: () => -4, waterAt: () => 4.5, habitat: () => 1 };
    const leap = PAGES.fish.deeds.find((d) => d.id === 'leap');
    let leaps = 0, noted = 0, up = false, told = false;
    for (let i = 0; i < 60000; i++) {
      updateFish(g, 1 / 60, { x: 500, y: 10, z: 500 }, lake, rand);
      const seen = !!leap?.when({ state: 'swim', agent: a });
      if (seen) expect(a.y).toBeGreaterThan(4.5);
      if (a.vy !== 0 && !up) { up = true; told = false; leaps++; }
      if (up && seen && !told) { told = true; noted++; }
      if (a.vy === 0) up = false;
    }
    expect(leaps).toBeGreaterThan(20);
    expect(noted).toBeGreaterThanOrEqual(leaps - 1);
  });

  it('has no page for what a world does not hold', () => {
    expect(pagesIn('SKY_ISLANDS')).not.toContain('fish');
    expect(pagesIn('SKY_ISLANDS')).not.toContain('knapweed');
    expect(pagesIn('DEFAULT').length).toBe(Object.keys(PAGES).length);
  });
});
